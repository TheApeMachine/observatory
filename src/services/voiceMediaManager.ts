/**
 * Dual-source MediaManager for `@pipecat-ai/websocket-transport`.
 *
 * - Local Mac Mic: opens `AudioContext` + `getUserMedia` synchronously inside
 *   the click gesture, plays a 6s 20 Hz -36 dBFS AEC settle tone, captures via
 *   `/audio/capture-worklet.js` (with ScriptProcessor fallback), resamples to
 *   16 kHz Int16 512-sample frames, and buffers pre-connect audio in HeldAudio.
 * - Even Realities G2 Glasses Mic: consumes `/api/voice/stream` SSE from the
 *   relay, resamples PCM to 16 kHz Int16 512-sample frames, and emits to Pipecat.
 * - Playback: forwards incoming 24 kHz Int16 bot audio straight into
 *   `ObservatoryAudioMixer.enqueueDuplexPcm()` so the 3D Master OS Head
 *   52-blendshape lip-sync, `pcm-playback.worklet.js`, and alert/room-tone
 *   ducking continue working seamlessly.
 */

import type { PipecatClientOptions, Tracks } from "@pipecat-ai/client-js";
import type { ObservatoryAudioMixer } from "../lib/audio-mixer";
import {
	armGlassesVoice,
	cancelGlassesVoice,
	glassesRelayUrl,
} from "../lib/glasses-voice";
import {
	FirstSpeechGuard,
	HELD_MIC_SECS,
	HeldAudio,
	heldChunksDue,
	SETTLE_TONE_FADE_SECS,
	SETTLE_TONE_GAIN,
	SETTLE_TONE_HZ,
	SETTLE_TONE_SECS,
} from "../lib/voice/mic-start";
import {
	floatToInt16,
	Int16Chunker,
	int16ToFloat,
	rms,
	StreamResampler,
} from "../lib/voice/resample";

export type VoiceInputSource = "mac" | "glasses";

const CAPTURE_PROCESSOR = "observatory-voice-capture";
const HELD_STEP_MS = 20;

function base64ToInt16(b64: string): Int16Array {
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
}

export class ObservatoryVoiceMediaManager {
	private readonly mixer: ObservatoryAudioMixer;
	private readonly inputRate = 16_000;
	private readonly outputRate = 24_000;
	private readonly chunkSamples = 512;

	private inputSource: VoiceInputSource = "mac";
	private callbacks: NonNullable<PipecatClientOptions["callbacks"]> = {};
	private userAudio: ((data: ArrayBuffer) => void) | null = null;
	private micEnabled = true;
	private micId: string | null = null;
	private clientOptionsSet = false;
	private onLevel?: (level: number, source: VoiceInputSource) => void;

	private ready: Promise<void> | null = null;
	private ctx: AudioContext | null = null;
	private stream: MediaStream | null = null;
	private source: MediaStreamAudioSourceNode | null = null;
	private stopCapture: (() => void) | null = null;
	private workletLoaded = false;
	private workletFailed = false;
	private settlingStop: (() => void) | null = null;

	private g2EventSource: EventSource | null = null;
	private down: StreamResampler | null = null;
	private g2Down: StreamResampler | null = null;
	private g2DownRate = 0;
	private chunker = new Int16Chunker(512);
	private held: HeldAudio;
	private sending = false;
	private catchUpTimer: number | null = null;
	private readonly firstSpeechGuard = new FirstSpeechGuard();
	private micLevel = 0;
	private botAudioStartedForTurn = false;

	readonly supportsScreenShare = false;

	constructor(opts: {
		mixer: ObservatoryAudioMixer;
		inputSource?: VoiceInputSource;
		micId?: string | null;
		micEnabled?: boolean;
		onLevel?: (level: number, source: VoiceInputSource) => void;
	}) {
		this.mixer = opts.mixer;
		this.inputSource = opts.inputSource ?? "mac";
		this.micId = opts.micId ?? null;
		this.micEnabled = opts.micEnabled ?? true;
		this.onLevel = opts.onLevel;
		this.held = HeldAudio.forSeconds(
			HELD_MIC_SECS,
			this.inputRate,
			this.chunkSamples,
		);
	}

	setInputSource(source: VoiceInputSource): void {
		this.inputSource = source;
	}

	setUserAudioCallback(cb: (data: ArrayBuffer) => void): void {
		this.userAudio = cb;
	}

	setClientOptions(options: PipecatClientOptions, override = false): void {
		if (this.clientOptionsSet && !override) return;
		this.clientOptionsSet = true;
		this.callbacks = options.callbacks ?? {};
		this.micEnabled = options.enableMic ?? true;
	}

	/** Open AudioContext + active input synchronously inside the user gesture. */
	initialize(): Promise<void> {
		this.ready ??= this.open().catch((err) => {
			this.ready = null;
			this.release();
			throw err;
		});
		return this.ready;
	}

	async connect(): Promise<void> {
		await this.initialize();
		if (this.ctx?.state === "suspended") {
			void this.ctx.resume().catch(() => {});
		}
		this.applyMicEnabled();
	}

	/** Drain buffered pre-connect microphone audio smoothly once WS is live. */
	sendHeld(): void {
		if (this.sending || this.catchUpTimer !== null) return;
		let last = performance.now();
		const step = () => {
			this.catchUpTimer = null;
			const now = performance.now();
			const due = heldChunksDue(
				(now - last) / 1000,
				this.inputRate,
				this.chunkSamples,
			);
			last = now;
			for (const chunk of this.held.take(due)) {
				this.userAudio?.(
					chunk.buffer.slice(
						chunk.byteOffset,
						chunk.byteOffset + chunk.byteLength,
					) as ArrayBuffer,
				);
			}
			if (this.held.length === 0) {
				this.sending = true;
			} else {
				this.catchUpTimer = window.setTimeout(step, HELD_STEP_MS);
			}
		};
		step();
	}

	async disconnect(): Promise<void> {
		this.sending = false;
		this.ready = null;
		this.release();
	}

	async userStartedSpeaking(): Promise<void> {
		this.interrupt();
	}

	bufferBotAudio(data: ArrayBuffer | Int16Array): void {
		const buf =
			data instanceof Int16Array
				? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
				: data;
		if (buf.byteLength === 0) return;
		if (!this.botAudioStartedForTurn) {
			this.botAudioStartedForTurn = true;
			if (this.ctx) {
				const latency =
					(this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
				this.firstSpeechGuard.speechStarts(this.ctx.currentTime, latency);
			}
		}
		this.mixer.enqueueDuplexPcm(buf as ArrayBuffer, this.outputRate);
	}

	interrupt(): void {
		this.botAudioStartedForTurn = false;
		this.mixer.clearDuplexPlayback();
	}

	get queuedSeconds(): number {
		return 0;
	}

	async getAllMics(): Promise<MediaDeviceInfo[]> {
		if (!navigator.mediaDevices?.enumerateDevices) return [];
		const list = await navigator.mediaDevices.enumerateDevices();
		return list.filter((d) => d.kind === "audioinput");
	}

	getAllCams(): Promise<MediaDeviceInfo[]> {
		return Promise.resolve([]);
	}

	getAllSpeakers(): Promise<MediaDeviceInfo[]> {
		return Promise.resolve([]);
	}

	async updateMic(micId: string): Promise<void> {
		this.micId = micId || null;
		if (this.inputSource !== "mac" || !this.ctx || !this.ready) return;
		const prev = this.stream;
		const next = await this.openMacStream(this.micId);
		this.detachMacCapture();
		prev?.getTracks().forEach((t) => {
			t.stop();
		});
		await this.attachMacStream(next);
		this.applyMicEnabled();
	}

	updateCam(): void {}
	updateSpeaker(): void {}

	get selectedMic(): MediaDeviceInfo | Record<string, never> {
		const track = this.stream?.getAudioTracks()[0];
		if (!track) return {};
		const s = track.getSettings();
		return {
			deviceId: s.deviceId ?? this.micId ?? "",
			groupId: s.groupId ?? "",
			kind: "audioinput",
			label: track.label,
			toJSON() {
				return {
					deviceId: this.deviceId,
					groupId: this.groupId,
					kind: this.kind,
					label: this.label,
				};
			},
		} as MediaDeviceInfo;
	}

	get selectedCam(): Record<string, never> {
		return {};
	}

	get selectedSpeaker(): Record<string, never> {
		return {};
	}

	enableMic(enable: boolean): void {
		this.micEnabled = enable;
		this.applyMicEnabled();
	}

	enableCam(): void {}
	enableScreenShare(): void {}

	get isMicEnabled(): boolean {
		return this.micEnabled;
	}

	get isCamEnabled(): boolean {
		return false;
	}

	get isSharingScreen(): boolean {
		return false;
	}

	tracks(): Tracks {
		const audio = this.stream?.getAudioTracks()[0];
		return { local: audio ? { audio } : {} };
	}

	get currentMicLevel(): number {
		return this.micEnabled ? this.micLevel : 0;
	}

	private async open(): Promise<void> {
		// Create and resume AudioContext synchronously inside the click gesture
		// BEFORE any async worklet/device awaits so Chromium never leaves it suspended.
		const Ctor =
			window.AudioContext ??
			(window as unknown as { webkitAudioContext?: typeof AudioContext })
				.webkitAudioContext;
		if (!Ctor) throw new Error("Web Audio API unavailable in this browser.");
		const ctx = new Ctor({ latencyHint: "interactive" });
		this.ctx = ctx;
		const resumePromise =
			ctx.state === "suspended" ? ctx.resume().catch(() => {}) : null;
		this.down = new StreamResampler(ctx.sampleRate, this.inputRate);
		this.chunker.reset();

		await this.mixer.ensurePlaybackWorklet();
		if (resumePromise) await resumePromise;
		if (this.ctx !== ctx) {
			void ctx.close().catch(() => {});
			throw new Error("Voice session was stopped.");
		}

		if (this.inputSource === "glasses") {
			await this.openGlassesStream();
			return;
		}
		if (!navigator.mediaDevices?.getUserMedia) {
			throw new Error("Microphone API unavailable in this browser.");
		}
		const stream = await this.openMacStream(this.micId);
		if (this.ctx !== ctx) {
			stream.getTracks().forEach((t) => {
				t.stop();
			});
			throw new Error("Voice session was stopped.");
		}
		await this.attachMacStream(stream);
		void this.callbacks;
	}

	private openMacStream(micId: string | null): Promise<MediaStream> {
		const audio: MediaTrackConstraints = {
			channelCount: { ideal: 1 },
			echoCancellation: true,
			noiseSuppression: true,
			autoGainControl: true,
		};
		if (micId) audio.deviceId = { ideal: micId };
		return navigator.mediaDevices.getUserMedia({ audio });
	}

	private async attachMacStream(stream: MediaStream): Promise<void> {
		const ctx = this.ctx;
		if (!ctx) return;
		if (ctx.state === "suspended") {
			await ctx.resume().catch(() => {});
		}
		this.stream = stream;
		this.source = ctx.createMediaStreamSource(stream);
		this.down?.reset();
		this.chunker.reset();
		this.stopCapture =
			(await this.startWorkletCapture(ctx, this.source)) ??
			this.startScriptCapture(ctx, this.source);
		this.playSettleTone(ctx);
	}

	private async startWorkletCapture(
		ctx: AudioContext,
		source: MediaStreamAudioSourceNode,
	): Promise<(() => void) | null> {
		if (
			this.workletFailed ||
			!ctx.audioWorklet ||
			typeof AudioWorkletNode === "undefined"
		) {
			return null;
		}
		try {
			if (!this.workletLoaded) {
				await ctx.audioWorklet.addModule("/audio/capture-worklet.js");
				this.workletLoaded = true;
			}
			// Connect through a silent 0-gain sink to ctx.destination so Chromium
			// always pulls the AudioWorkletNode render quantum.
			const node = new AudioWorkletNode(ctx, CAPTURE_PROCESSOR, {
				numberOfInputs: 1,
				numberOfOutputs: 1,
				outputChannelCount: [1],
				channelCount: 1,
				channelCountMode: "explicit",
			});
			const silent = ctx.createGain();
			silent.gain.value = 0;
			let receivedAny = false;
			let fallbackStop: (() => void) | null = null;
			node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
				receivedAny = true;
				this.handleMacSamples(ev.data);
			};
			source.connect(node);
			node.connect(silent);
			silent.connect(ctx.destination);

			// Safety watchdog: if the worklet never emits within 800ms while the
			// AudioContext is running, seamlessly switch to ScriptProcessor capture.
			const watchdog = window.setTimeout(() => {
				if (!receivedAny && this.ctx === ctx && this.source === source) {
					this.workletFailed = true;
					node.port.onmessage = null;
					try {
						source.disconnect(node);
						node.disconnect();
						silent.disconnect();
					} catch {
						// ignore
					}
					fallbackStop = this.startScriptCapture(ctx, source);
				}
			}, 800);

			return () => {
				window.clearTimeout(watchdog);
				fallbackStop?.();
				fallbackStop = null;
				node.port.onmessage = null;
				try {
					source.disconnect(node);
				} catch {
					// ignore
				}
				try {
					node.disconnect();
					silent.disconnect();
				} catch {
					// ignore
				}
			};
		} catch {
			this.workletFailed = true;
			return null;
		}
	}

	private startScriptCapture(
		ctx: AudioContext,
		source: MediaStreamAudioSourceNode,
	): () => void {
		const node = ctx.createScriptProcessor(2048, 1, 1);
		const silent = ctx.createGain();
		silent.gain.value = 0;
		node.onaudioprocess = (ev) =>
			this.handleMacSamples(ev.inputBuffer.getChannelData(0));
		source.connect(node);
		node.connect(silent);
		silent.connect(ctx.destination);
		return () => {
			node.onaudioprocess = null;
			try {
				source.disconnect(node);
			} catch {
				// ignore
			}
			node.disconnect();
			silent.disconnect();
		};
	}

	private playSettleTone(ctx: AudioContext): void {
		this.settlingStop?.();
		this.settlingStop = null;
		if (typeof ctx.createOscillator !== "function") return;
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		const t0 = ctx.currentTime;
		const t1 = t0 + SETTLE_TONE_SECS;
		osc.frequency.value = SETTLE_TONE_HZ;
		gain.gain.setValueAtTime(0, t0);
		gain.gain.linearRampToValueAtTime(
			SETTLE_TONE_GAIN,
			t0 + SETTLE_TONE_FADE_SECS,
		);
		gain.gain.setValueAtTime(SETTLE_TONE_GAIN, t1 - SETTLE_TONE_FADE_SECS);
		gain.gain.linearRampToValueAtTime(0, t1);
		osc.connect(gain);
		gain.connect(ctx.destination);
		const stop = () => {
			osc.onended = null;
			try {
				osc.stop();
			} catch {
				// ignore
			}
			osc.disconnect();
			gain.disconnect();
		};
		osc.onended = () => {
			stop();
			if (this.settlingStop === stop) this.settlingStop = null;
		};
		osc.start(t0);
		osc.stop(t1);
		this.settlingStop = stop;
		this.firstSpeechGuard.arm();
	}

	private handleMacSamples(block: Float32Array): void {
		if (!this.down) return;
		const gated =
			this.ctx && this.firstSpeechGuard.silences(this.ctx.currentTime)
				? new Float32Array(block.length)
				: block;
		const level = rms(gated);
		this.micLevel = level;
		this.mixer.setMicLevel(this.micEnabled ? level : 0);
		this.onLevel?.(this.micEnabled ? level : 0, "mac");
		if (!this.micEnabled) return;
		const chunks = this.chunker.push(floatToInt16(this.down.push(gated)));
		this.emitChunks(chunks);
	}

	private async openGlassesStream(): Promise<void> {
		this.closeGlassesStream();
		const relayUrl = glassesRelayUrl().replace(/\/+$/, "");
		const es = new EventSource(`${relayUrl}/api/voice/stream`);
		this.g2EventSource = es;
		es.onmessage = (ev) => {
			if (!this.micEnabled) return;
			try {
				const payload = JSON.parse(ev.data) as {
					type?: string;
					pcm?: string;
					sampleRate?: number;
					level?: number;
				};
				if (payload.type === "pcm" && payload.pcm) {
					const int16 = base64ToInt16(payload.pcm);
					const sr = Number(payload.sampleRate ?? 16000);
					if (!this.g2Down || this.g2DownRate !== sr) {
						this.g2Down = new StreamResampler(sr, this.inputRate);
						this.g2DownRate = sr;
					}
					const resampled = floatToInt16(this.g2Down.push(int16ToFloat(int16)));
					this.emitChunks(this.chunker.push(resampled));
					const lvl = Math.max(0, Math.min(1, Number(payload.level ?? 0)));
					this.micLevel = lvl;
					this.mixer.setMicLevel(lvl);
					this.onLevel?.(lvl, "glasses");
				} else if (payload.type === "end") {
					this.micLevel = 0;
					this.mixer.setMicLevel(0);
					this.onLevel?.(0, "glasses");
				}
			} catch {
				// ignore malformed SSE chunk
			}
		};
		const arm = await armGlassesVoice();
		if (!arm.ok) {
			this.closeGlassesStream();
			throw new Error(arm.error ?? "Failed to arm Even G2 glasses microphone.");
		}
	}

	private closeGlassesStream(): void {
		if (this.g2EventSource) {
			this.g2EventSource.close();
			this.g2EventSource = null;
		}
	}

	private emitChunks(chunks: Int16Array[]): void {
		for (const c of chunks) {
			if (this.sending && this.userAudio) {
				this.userAudio(
					c.buffer.slice(
						c.byteOffset,
						c.byteOffset + c.byteLength,
					) as ArrayBuffer,
				);
			} else {
				this.held.push(c);
			}
		}
	}

	private applyMicEnabled(): void {
		this.stream?.getAudioTracks().forEach((t) => {
			t.enabled = this.micEnabled;
		});
		if (!this.micEnabled) {
			this.chunker.reset();
			this.held.clear();
			this.micLevel = 0;
			this.mixer.setMicLevel(0);
			this.onLevel?.(0, this.inputSource);
		}
	}

	private detachMacCapture(): void {
		this.stopCapture?.();
		this.stopCapture = null;
		try {
			this.source?.disconnect();
		} catch {
			// ignore
		}
		this.source = null;
	}

	private release(): void {
		this.settlingStop?.();
		this.settlingStop = null;
		this.firstSpeechGuard.reset();
		this.botAudioStartedForTurn = false;
		if (this.catchUpTimer !== null) {
			window.clearTimeout(this.catchUpTimer);
			this.catchUpTimer = null;
		}
		this.held.clear();
		this.detachMacCapture();
		if (this.inputSource === "glasses" && this.g2EventSource) {
			void cancelGlassesVoice();
		}
		this.closeGlassesStream();
		this.stream?.getTracks().forEach((t) => {
			t.stop();
		});
		this.stream = null;
		const ctx = this.ctx;
		this.ctx = null;
		this.down = null;
		this.g2Down = null;
		this.workletLoaded = false;
		this.micLevel = 0;
		this.mixer.setMicLevel(0);
		if (ctx && ctx.state !== "closed") {
			void ctx.close().catch(() => {});
		}
	}
}
