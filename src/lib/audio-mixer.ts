/**
 * Unified Web Audio Output Mixer & Ducking Bus for Observatory OS.
 *
 * Strictly zero macOS `say` / `window.speechSynthesis` fallback.
 * All spoken sub-agent & autonomous alert audio routes through `alertGain`
 * (fed by local Kyutai Pocket TTS via `POST http://127.0.0.1:8765/tts`
 * or an explicitly configured neural TTS endpoint), while Master OS
 * Pipecat full-duplex streaming audio routes through a dedicated
 * `pcm-24k-playback-processor` AudioWorklet ring buffer into `duplexGain`
 * for silky-smooth, zero-chop playback.
 *
 * Both buses feed real-time multi-band FFT analysers driving the Floating
 * Master OS Head's 52 ARKit blendshapes.
 */

import { toSpokenText } from "./graph-ir";
import { int16ToFloat, StreamResampler } from "./voice/resample";

export const DEFAULT_LOCAL_TTS_URL = "http://127.0.0.1:8765/tts";

/** All 15 English voices supported by Kyutai Pocket TTS (local CPU). */
export const POCKET_VOICES = [
	"alba",
	"anna",
	"azelma",
	"charles",
	"eponine",
	"eve",
	"fantine",
	"george",
	"jane",
	"javert",
	"marius",
	"mary",
	"michael",
	"paul",
	"vera",
] as const;

export type PocketVoice = (typeof POCKET_VOICES)[number];

/** Distinct Kyutai Pocket TTS presets per Observatory agent/role. */
export const POCKET_ROLE_PRESETS: Record<string, PocketVoice> = {
	biscuit: "charles",
	"graph-builder": "charles",
	architect: "charles",
	warden: "george",
	"warden-guard": "george",
	alert: "eve",
	critical: "eve",
	seismic: "eve",
	"audio-output": "eve",
	vesper: "jane",
	pathfinder: "jane",
	sparky: "michael",
	zeta: "michael",
	kestrel: "michael",
	paladin: "michael",
	subagent: "jane",
	os: "alba",
	default: "alba",
};

const LEGACY_KOKORO_TO_POCKET: Record<string, PocketVoice> = {
	af_heart: "alba",
	am_adam: "charles",
	bm_george: "george",
	bf_emma: "eve",
	af_sky: "jane",
	am_michael: "michael",
};

/** Backwards-compatible alias pointing to Pocket TTS role presets. */
export const KOKORO_ROLE_PRESETS: Record<string, string> = POCKET_ROLE_PRESETS;

export function resolvePocketVoice(
	role?: string,
	explicitVoice?: string,
): PocketVoice {
	const raw = (explicitVoice ?? "").trim().toLowerCase();
	if (raw) {
		if ((POCKET_VOICES as readonly string[]).includes(raw)) {
			return raw as PocketVoice;
		}
		if (LEGACY_KOKORO_TO_POCKET[raw]) {
			return LEGACY_KOKORO_TO_POCKET[raw];
		}
	}
	const key = (role ?? "").trim().toLowerCase();
	if (key && POCKET_ROLE_PRESETS[key]) return POCKET_ROLE_PRESETS[key];
	for (const [k, v] of Object.entries(POCKET_ROLE_PRESETS)) {
		if (key.includes(k)) return v;
	}
	return POCKET_ROLE_PRESETS.default;
}

/** Backwards-compatible alias delegating to `resolvePocketVoice`. */
export function resolveKokoroVoice(
	role?: string,
	explicitVoice?: string,
): string {
	return resolvePocketVoice(role, explicitVoice);
}

export interface LipSyncMetrics {
	/** Overall smoothed RMS speech energy (0..1) */
	rms: number;
	/** Low band energy (fundamental/vowel jaw openness, 80-360 Hz, 0..1) */
	low: number;
	/** Mid band energy (formants/openness, 360-1800 Hz, 0..1) */
	mid: number;
	/** High band energy (fricatives/sibilants, 1800-5200 Hz, 0..1) */
	high: number;
	/** True while duplex or alert speech output is active */
	speaking: boolean;
	/** True while an autonomous alert is ducking duplex playback */
	alertSpeaking: boolean;
	/** Current normalized mic input energy (0..1) */
	micLevel: number;
}

export interface DuplexPlaybackState {
	speaking: boolean;
	bufferedMs: number;
	playedMs: number;
}

export class ObservatoryAudioMixer {
	private ctx: AudioContext | null = null;
	private masterGain: GainNode | null = null;
	private duplexGain: GainNode | null = null;
	private duplexAnalyser: AnalyserNode | null = null;
	private alertGain: GainNode | null = null;
	private alertPanner: StereoPannerNode | null = null;
	private alertAnalyser: AnalyserNode | null = null;

	// Direct AudioBufferSourceNode playback on shared interactive AudioContext
	// (matches locally-uncensored's 40ms jitter lead-in and instant 0ms barge-in)
	private up: StreamResampler | null = null;
	private upSrcRate = 0;
	private playHead = 0;
	private playing = new Set<AudioBufferSourceNode>();
	private turnStartedAt = 0;
	private duplexSpeaking = false;
	private duplexBufferedMs = 0;
	private duplexPlayedMs = 0;
	private onDuplexStateChange?: (state: DuplexPlaybackState) => void;

	private activeAlertSource: AudioBufferSourceNode | null = null;
	private activeAlertAudio: HTMLAudioElement | null = null;
	private alertQueueCount = 0;
	private alertChain: Promise<void> = Promise.resolve();
	private recentAlertSpoken = new Map<string, number>();
	private ducked = false;
	private micLevel = 0;
	private onDuckChange?: (ducked: boolean) => void;

	private freqBuf = new Uint8Array(256);
	private timeBuf = new Float32Array(512);
	private smoothRms = 0;
	private smoothLow = 0;
	private smoothMid = 0;
	private smoothHigh = 0;

	constructor(opts?: {
		onDuckChange?: (ducked: boolean) => void;
		onDuplexStateChange?: (state: DuplexPlaybackState) => void;
	}) {
		this.onDuckChange = opts?.onDuckChange;
		this.onDuplexStateChange = opts?.onDuplexStateChange;
	}

	setOnDuckChange(cb?: (ducked: boolean) => void) {
		this.onDuckChange = cb;
	}

	setOnDuplexStateChange(cb?: (state: DuplexPlaybackState) => void) {
		this.onDuplexStateChange = cb;
	}

	setMicLevel(level: number) {
		this.micLevel = Math.max(0, Math.min(1, level));
	}

	/** Camera-relative stereo pan (-1 left .. +1 right) for sub-agent Kokoro voices. */
	setAlertPan(pan: number) {
		if (this.alertPanner && this.ctx) {
			this.alertPanner.pan.setTargetAtTime(
				Math.max(-1, Math.min(1, pan)),
				this.ctx.currentTime,
				0.06,
			);
		}
	}

	get isDucked(): boolean {
		return this.ducked;
	}

	get isDuplexSpeaking(): boolean {
		return this.duplexSpeaking || this.duplexBufferedMs > 0;
	}

	get isAlertSpeaking(): boolean {
		return this.alertQueueCount > 0;
	}

	getLastPlayedMs(): number {
		if (this.ctx && this.duplexSpeaking && this.turnStartedAt > 0) {
			return Math.max(0, Math.round((this.ctx.currentTime - this.turnStartedAt) * 1000));
		}
		return this.duplexPlayedMs;
	}

	/**
	 * Return the single shared interactive AudioContext (creating and resuming it
	 * synchronously inside a user gesture if needed) so mic capture and duplex
	 * playback share one AudioContext for lowest latency and reliable browser AEC.
	 */
	getAudioContext(): AudioContext | null {
		return this.ensureGraph();
	}

	private ensureGraph(): AudioContext | null {
		if (typeof window === "undefined") return null;
		if (!this.ctx) {
			const Ctor =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext })
					.webkitAudioContext;
			if (!Ctor) return null;
			this.ctx = new Ctor({ latencyHint: "interactive" });
			this.masterGain = this.ctx.createGain();
			this.masterGain.gain.value = 1.0;
			this.masterGain.connect(this.ctx.destination);

			this.duplexGain = this.ctx.createGain();
			this.duplexGain.gain.value = 1.0;
			this.duplexAnalyser = this.ctx.createAnalyser();
			this.duplexAnalyser.fftSize = 512;
			this.duplexAnalyser.smoothingTimeConstant = 0.65;
			this.duplexGain.connect(this.duplexAnalyser);
			this.duplexAnalyser.connect(this.masterGain);

			this.alertGain = this.ctx.createGain();
			this.alertGain.gain.value = 1.0;
			this.alertAnalyser = this.ctx.createAnalyser();
			this.alertAnalyser.fftSize = 512;
			this.alertAnalyser.smoothingTimeConstant = 0.65;
			if (typeof this.ctx.createStereoPanner === "function") {
				this.alertPanner = this.ctx.createStereoPanner();
				this.alertGain.connect(this.alertAnalyser);
				this.alertAnalyser.connect(this.alertPanner);
				this.alertPanner.connect(this.masterGain);
			} else {
				this.alertGain.connect(this.alertAnalyser);
				this.alertAnalyser.connect(this.masterGain);
			}

			this.freqBuf = new Uint8Array(this.duplexAnalyser.frequencyBinCount);
			this.timeBuf = new Float32Array(this.duplexAnalyser.fftSize);
		}
		if (this.ctx.state === "suspended") {
			void this.ctx.resume().catch(() => {});
		}
		return this.ctx;
	}

	/**
	 * Kept for API compatibility; duplex playback now schedules AudioBufferSourceNodes
	 * directly on the shared interactive AudioContext (no 120ms worklet hop).
	 */
	async ensurePlaybackWorklet(): Promise<AudioWorkletNode | null> {
		this.ensureGraph();
		return null;
	}

	/**
	 * Queue a raw 24 kHz mono signed 16-bit LE PCM chunk directly onto the shared
	 * AudioContext clock with a 40ms jitter lead-in (matching locally-uncensored),
	 * routed through `duplexGain -> duplexAnalyser` for 3D lip-sync and alert ducking.
	 */
	enqueueDuplexPcm(pcmBuffer: ArrayBuffer, sampleRate = 24000): void {
		if (this.ducked || pcmBuffer.byteLength < 2) return;
		const ctx = this.ensureGraph();
		if (!ctx || !this.duplexGain) return;

		const usable = pcmBuffer.byteLength - (pcmBuffer.byteLength % 2);
		const int16 = new Int16Array(pcmBuffer, 0, usable / 2);
		const srcFloats = int16ToFloat(int16);
		if (!this.up || this.upSrcRate !== sampleRate) {
			this.up = new StreamResampler(sampleRate, ctx.sampleRate);
			this.upSrcRate = sampleRate;
		}
		const floats = this.up.push(srcFloats);
		if (floats.length === 0) return;

		const buffer = ctx.createBuffer(1, floats.length, ctx.sampleRate);
		buffer.getChannelData(0).set(floats);

		const src = ctx.createBufferSource();
		src.buffer = buffer;
		src.connect(this.duplexGain);

		const now = ctx.currentTime;
		if (this.playHead < now + 0.01) {
			this.playHead = now + 0.04;
			if (!this.duplexSpeaking) {
				this.turnStartedAt = this.playHead;
			}
		}
		const startAt = this.playHead;
		this.playHead = startAt + buffer.duration;

		this.playing.add(src);
		const wasSpeaking = this.duplexSpeaking;
		this.duplexSpeaking = true;
		this.duplexBufferedMs = Math.max(0, Math.round((this.playHead - now) * 1000));
		this.duplexPlayedMs =
			this.turnStartedAt > 0
				? Math.max(0, Math.round((now - this.turnStartedAt) * 1000))
				: 0;
		if (!wasSpeaking) {
			this.onDuplexStateChange?.({
				speaking: true,
				bufferedMs: this.duplexBufferedMs,
				playedMs: this.duplexPlayedMs,
			});
		}

		src.onended = () => {
			this.playing.delete(src);
			try {
				src.disconnect();
			} catch {
				// ignore
			}
			if (this.playing.size === 0) {
				const endNow = this.ctx?.currentTime ?? 0;
				this.duplexPlayedMs =
					this.turnStartedAt > 0
						? Math.max(0, Math.round((endNow - this.turnStartedAt) * 1000))
						: 0;
				this.duplexSpeaking = false;
				this.duplexBufferedMs = 0;
				this.turnStartedAt = 0;
				this.onDuplexStateChange?.({
					speaking: false,
					bufferedMs: 0,
					playedMs: this.duplexPlayedMs,
				});
			}
		};

		src.start(startAt);
	}

	/** No-op: direct AudioBufferSourceNode scheduling never holds back short replies. */
	markDuplexEndOfStream(): void {}

	/**
	 * Immediate 0ms barge-in stop: cancels and disconnects all scheduled
	 * AudioBufferSourceNodes and resets playHead & upsampler state.
	 */
	clearDuplexPlayback(): number {
		const playedMs = this.getLastPlayedMs();
		for (const src of this.playing) {
			src.onended = null;
			try {
				src.stop();
			} catch {
				// ignore
			}
			try {
				src.disconnect();
			} catch {
				// ignore
			}
		}
		this.playing.clear();
		this.playHead = 0;
		this.turnStartedAt = 0;
		this.up?.reset();
		const wasSpeaking = this.duplexSpeaking;
		this.duplexSpeaking = false;
		this.duplexBufferedMs = 0;
		this.duplexPlayedMs = 0;
		if (wasSpeaking) {
			this.onDuplexStateChange?.({
				speaking: false,
				bufferedMs: 0,
				playedMs: 0,
			});
		}
		return playedMs;
	}

	private setDuckState(next: boolean) {
		if (this.ducked === next) return;
		this.ducked = next;
		const ctx = this.ctx;
		if (ctx && this.duplexGain) {
			const now = ctx.currentTime;
			this.duplexGain.gain.cancelScheduledValues(now);
			this.duplexGain.gain.setValueAtTime(this.duplexGain.gain.value, now);
			if (next) {
				this.duplexGain.gain.linearRampToValueAtTime(0.12, now + 0.12);
			} else {
				this.duplexGain.gain.linearRampToValueAtTime(1.0, now + 0.35);
			}
		}
		this.onDuckChange?.(next);
	}

	private async decodeAndPlayOnAlertBus(
		ctx: AudioContext,
		rawAudio: ArrayBuffer,
		rate: number,
	): Promise<void> {
		const decoded = await ctx.decodeAudioData(rawAudio.slice(0));
		await new Promise<void>((resolve) => {
			const src = ctx.createBufferSource();
			src.buffer = decoded;
			src.playbackRate.value = rate;
			src.connect(this.alertGain as GainNode);
			this.activeAlertSource = src;
			src.onended = () => {
				if (this.activeAlertSource === src) this.activeAlertSource = null;
				resolve();
			};
			src.start();
		});
	}

	/**
	 * Play sub-agent or autonomous node speech strictly via Web Audio `alertGain`
	 * (zero macOS `say` / `window.speechSynthesis` fallback!):
	 *   1. Custom `neuralAudioDataUrl` (if provided)
	 *   2. Local Kokoro-82M `mlx-audio` sidecar (`POST http://127.0.0.1:8765/tts`)
	 *   3. Soft Web Audio chime only if TTS is unreachable (never OS TTS)
	 */
	async playAlertAudio(opts: {
		text: string;
		neuralAudioDataUrl?: string;
		ttsUrl?: string;
		role?: string;
		voice?: string;
		rate?: number;
		onStart?: () => void;
		onEnd?: () => void;
	}): Promise<boolean> {
		const spoken = toSpokenText(opts.text, 520);
		if (!spoken && !opts.neuralAudioDataUrl) return false;

		// Deduplicate identical alerts fired within 10s so two voices never echo the same event
		if (spoken && !opts.neuralAudioDataUrl) {
			const normKey = spoken
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, " ")
				.trim();
			const now = Date.now();
			const lastAt = this.recentAlertSpoken.get(normKey) ?? 0;
			if (now - lastAt < 10_000) {
				return false;
			}
			this.recentAlertSpoken.set(normKey, now);
			if (this.recentAlertSpoken.size > 40) {
				for (const [k, ts] of this.recentAlertSpoken) {
					if (now - ts > 30_000) this.recentAlertSpoken.delete(k);
				}
			}
		}

		// Serialize alert playback through a single queue so two voices can never talk over each other
		let result = false;
		const run = async () => {
			const ctx = this.ensureGraph();
			this.alertQueueCount++;
			this.setDuckState(true);
			opts.onStart?.();

			let playedNeural = false;
			const finish = () => {
				this.alertQueueCount = Math.max(0, this.alertQueueCount - 1);
				if (this.alertQueueCount === 0) {
					this.setDuckState(false);
				}
				opts.onEnd?.();
			};

			// 1. Explicit neural audio data URL
			if (opts.neuralAudioDataUrl && ctx && this.alertGain) {
				try {
					const res = await fetch(opts.neuralAudioDataUrl);
					const arr = await res.arrayBuffer();
					await this.decodeAndPlayOnAlertBus(ctx, arr, opts.rate ?? 1.0);
					playedNeural = true;
				} catch {
					// Fall through to local Pocket TTS sidecar
				}
			}

			// 2. Local Kyutai Pocket TTS sidecar POST /tts
			if (!playedNeural && spoken && ctx && this.alertGain) {
				const ttsUrl = (opts.ttsUrl ?? DEFAULT_LOCAL_TTS_URL).trim();
				const voice = resolvePocketVoice(opts.role, opts.voice);
				const ctrl = new AbortController();
				const timer = window.setTimeout(() => ctrl.abort(), 25_000);
				try {
					const res = await fetch(ttsUrl, {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						signal: ctrl.signal,
						body: JSON.stringify({
							text: spoken,
							voice,
							role: opts.role,
							speed: opts.rate ?? 1.04,
						}),
					});
					if (res.ok) {
						const wavBytes = await res.arrayBuffer();
						await this.decodeAndPlayOnAlertBus(ctx, wavBytes, 1.0);
						playedNeural = true;
					}
				} catch {
					// Sidecar temporarily unavailable — play chime only, NEVER macOS speechSynthesis
				} finally {
					window.clearTimeout(timer);
				}
			}

			// 3. Minimal chime fallback when local neural TTS is offline (NO OS TTS)
			if (!playedNeural) {
				this.playSoftAlertChime();
				await new Promise<void>((r) => window.setTimeout(r, 260));
			}

			finish();
			result = playedNeural;
		};

		const next = this.alertChain.then(run, run);
		this.alertChain = next.catch(() => {});
		await next;
		return result;
	}

	private playSoftAlertChime(): void {
		const ctx = this.ctx;
		if (!ctx || !this.alertGain) return;
		const now = ctx.currentTime;
		const freqs = [587.33, 880];
		for (let i = 0; i < freqs.length; i++) {
			const osc = ctx.createOscillator();
			const g = ctx.createGain();
			osc.type = "triangle";
			osc.frequency.setValueAtTime(freqs[i], now + i * 0.09);
			g.gain.setValueAtTime(0.0001, now + i * 0.09);
			g.gain.exponentialRampToValueAtTime(0.075, now + i * 0.09 + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.24);
			osc.connect(g).connect(this.alertGain);
			osc.start(now + i * 0.09);
			osc.stop(now + i * 0.09 + 0.26);
		}
	}

	stopAlerts(): void {
		if (this.activeAlertSource) {
			try {
				this.activeAlertSource.stop();
			} catch {
				// ignore
			}
			this.activeAlertSource = null;
		}
		if (this.activeAlertAudio) {
			try {
				this.activeAlertAudio.pause();
				this.activeAlertAudio.currentTime = 0;
			} catch {
				// ignore
			}
			this.activeAlertAudio = null;
		}
		this.alertQueueCount = 0;
		this.setDuckState(false);
	}

	/**
	 * Sample multi-band FFT + RMS envelope at 60fps for real-time facecap.glb
	 * lip-sync (`jawOpen`, `mouthFunnel`, `mouthPucker`, `mouthSmile_L/R`,
	 * `mouthStretch_L/R`).
	 */
	getLipSyncMetrics(): LipSyncMetrics {
		const alertActive = this.alertQueueCount > 0;
		const duplexActive = this.duplexSpeaking;
		const analyser = alertActive ? this.alertAnalyser : this.duplexAnalyser;
		const ctx = this.ctx;

		let rawRms = 0;
		let rawLow = 0;
		let rawMid = 0;
		let rawHigh = 0;

		if (analyser && ctx && (duplexActive || alertActive)) {
			analyser.getFloatTimeDomainData(this.timeBuf);
			let sumSq = 0;
			for (let i = 0; i < this.timeBuf.length; i++) {
				const v = this.timeBuf[i];
				sumSq += v * v;
			}
			rawRms = Math.min(1, Math.sqrt(sumSq / this.timeBuf.length) / 0.16);

			analyser.getByteFrequencyData(this.freqBuf);
			const nyquist = ctx.sampleRate / 2;
			const binHz = nyquist / this.freqBuf.length;
			let lSum = 0;
			let lCnt = 0;
			let mSum = 0;
			let mCnt = 0;
			let hSum = 0;
			let hCnt = 0;
			for (let i = 1; i < this.freqBuf.length; i++) {
				const hz = i * binHz;
				const v = this.freqBuf[i] / 255;
				if (hz >= 80 && hz < 360) {
					lSum += v;
					lCnt++;
				} else if (hz >= 360 && hz < 1800) {
					mSum += v;
					mCnt++;
				} else if (hz >= 1800 && hz < 5200) {
					hSum += v;
					hCnt++;
				}
			}
			rawLow = lCnt > 0 ? Math.min(1, (lSum / lCnt) * 1.45) : 0;
			rawMid = mCnt > 0 ? Math.min(1, (mSum / mCnt) * 1.55) : 0;
			rawHigh = hCnt > 0 ? Math.min(1, (hSum / hCnt) * 1.8) : 0;
		}

		const attack = 0.42;
		const release = 0.18;
		this.smoothRms +=
			(rawRms - this.smoothRms) * (rawRms > this.smoothRms ? attack : release);
		this.smoothLow +=
			(rawLow - this.smoothLow) * (rawLow > this.smoothLow ? attack : release);
		this.smoothMid +=
			(rawMid - this.smoothMid) * (rawMid > this.smoothMid ? attack : release);
		this.smoothHigh +=
			(rawHigh - this.smoothHigh) *
			(rawHigh > this.smoothHigh ? attack : release);

		return {
			rms: this.smoothRms,
			low: this.smoothLow,
			mid: this.smoothMid,
			high: this.smoothHigh,
			speaking: duplexActive || alertActive || this.smoothRms > 0.04,
			alertSpeaking: alertActive,
			micLevel: this.micLevel,
		};
	}

	dispose(): void {
		this.clearDuplexPlayback();
		this.stopAlerts();
		this.up = null;
		this.upSrcRate = 0;
		if (this.ctx) {
			void this.ctx.close().catch(() => {});
			this.ctx = null;
		}
		this.masterGain = null;
		this.duplexGain = null;
		this.duplexAnalyser = null;
		this.alertGain = null;
		this.alertPanner = null;
		this.alertAnalyser = null;
	}
}
