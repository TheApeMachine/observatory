/**
 * Unified Web Audio Output Mixer & Ducking Bus for Observatory OS.
 *
 * Strictly zero macOS `say` / `window.speechSynthesis` fallback.
 * All spoken sub-agent & autonomous alert audio routes through `alertGain`
 * (fed by local Kokoro-82M `mlx-audio` via `POST http://127.0.0.1:8765/tts`
 * or an explicitly configured neural TTS endpoint), while Master OS
 * full-duplex `moshi_mlx` (8-bit) audio routes through `duplexGain`.
 *
 * Both buses feed real-time multi-band FFT analysers driving the Floating
 * Master OS Head's 52 ARKit blendshapes.
 */

import { toSpokenText } from "./graph-ir";

export const DEFAULT_LOCAL_TTS_URL = "http://127.0.0.1:8765/tts";

/** Distinct Kokoro-82M presets per sub-agent/role (distinct from Master OS moshiko-mlx-q8). */
export const KOKORO_ROLE_PRESETS: Record<string, string> = {
	biscuit: "am_adam", // Graph Builder — warm energetic male engineer
	"graph-builder": "am_adam",
	architect: "am_adam",
	warden: "bm_george", // Policy Guard — authoritative British guard
	"warden-guard": "bm_george",
	alert: "bf_emma", // Critical / autonomous alerts — crisp British announcer
	critical: "bf_emma",
	seismic: "bf_emma",
	"audio-output": "bf_emma",
	vesper: "af_sky",
	pathfinder: "af_sky",
	sparky: "am_michael",
	zeta: "am_michael",
	kestrel: "am_michael",
	paladin: "am_michael",
	subagent: "af_sky",
	os: "af_heart",
	default: "af_heart",
};

export function resolveKokoroVoice(role?: string, explicitVoice?: string): string {
	if (explicitVoice?.trim()) return explicitVoice.trim();
	const key = (role ?? "").trim().toLowerCase();
	if (key && KOKORO_ROLE_PRESETS[key]) return KOKORO_ROLE_PRESETS[key];
	for (const [k, v] of Object.entries(KOKORO_ROLE_PRESETS)) {
		if (key.includes(k)) return v;
	}
	return KOKORO_ROLE_PRESETS.default;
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

export class ObservatoryAudioMixer {
	private ctx: AudioContext | null = null;
	private masterGain: GainNode | null = null;
	private duplexGain: GainNode | null = null;
	private duplexAnalyser: AnalyserNode | null = null;
	private alertGain: GainNode | null = null;
	private alertAnalyser: AnalyserNode | null = null;

	private duplexNextTime = 0;
	private activeDuplexSources = new Set<AudioBufferSourceNode>();
	private activeAlertSource: AudioBufferSourceNode | null = null;
	private activeAlertAudio: HTMLAudioElement | null = null;
	private alertQueueCount = 0;
	private ducked = false;
	private micLevel = 0;
	private onDuckChange?: (ducked: boolean) => void;

	private freqBuf = new Uint8Array(256);
	private timeBuf = new Float32Array(512);
	private smoothRms = 0;
	private smoothLow = 0;
	private smoothMid = 0;
	private smoothHigh = 0;

	constructor(opts?: { onDuckChange?: (ducked: boolean) => void }) {
		this.onDuckChange = opts?.onDuckChange;
	}

	setOnDuckChange(cb?: (ducked: boolean) => void) {
		this.onDuckChange = cb;
	}

	setMicLevel(level: number) {
		this.micLevel = Math.max(0, Math.min(1, level));
	}

	get isDucked(): boolean {
		return this.ducked;
	}

	get isDuplexSpeaking(): boolean {
		return this.activeDuplexSources.size > 0;
	}

	get isAlertSpeaking(): boolean {
		return this.alertQueueCount > 0;
	}

	private ensureGraph(): AudioContext | null {
		if (typeof window === "undefined") return null;
		if (!this.ctx) {
			const Ctor =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext })
					.webkitAudioContext;
			if (!Ctor) return null;
			try {
				this.ctx = new Ctor({ sampleRate: 24000 });
			} catch {
				this.ctx = new Ctor();
			}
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
			this.alertGain.connect(this.alertAnalyser);
			this.alertAnalyser.connect(this.masterGain);

			this.freqBuf = new Uint8Array(this.duplexAnalyser.frequencyBinCount);
			this.timeBuf = new Float32Array(this.duplexAnalyser.fftSize);
		}
		if (this.ctx.state === "suspended") {
			void this.ctx.resume().catch(() => {});
		}
		return this.ctx;
	}

	/**
	 * Schedule a raw 24 kHz mono signed 16-bit LE PCM chunk from moshi_mlx
	 * onto the duplex bus with tight jitter buffering.
	 */
	enqueueDuplexPcm(pcmBuffer: ArrayBuffer, sampleRate = 24000): void {
		const ctx = this.ensureGraph();
		if (!ctx || !this.duplexGain) return;
		if (this.ducked) return;

		const int16 = new Int16Array(pcmBuffer);
		if (int16.length === 0) return;

		const audioBuf = ctx.createBuffer(1, int16.length, sampleRate);
		const channel = audioBuf.getChannelData(0);
		for (let i = 0; i < int16.length; i++) {
			channel[i] = int16[i] / 32768.0;
		}

		const src = ctx.createBufferSource();
		src.buffer = audioBuf;
		src.connect(this.duplexGain);

		const now = ctx.currentTime;
		const minLead = 0.04;
		if (this.duplexNextTime < now + 0.005) {
			this.duplexNextTime = now + minLead;
		}
		if (this.duplexNextTime - now > 0.6) {
			this.duplexNextTime = now + minLead;
		}

		src.start(this.duplexNextTime);
		this.duplexNextTime += audioBuf.duration;
		this.activeDuplexSources.add(src);
		src.onended = () => {
			this.activeDuplexSources.delete(src);
		};
	}

	/** Immediate barge-in cut of Moshi playback queue. */
	clearDuplexPlayback(): void {
		for (const src of this.activeDuplexSources) {
			try {
				src.stop();
				src.disconnect();
			} catch {
				// ignore already-stopped sources
			}
		}
		this.activeDuplexSources.clear();
		if (this.ctx) {
			this.duplexNextTime = this.ctx.currentTime;
		}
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
		const ctx = this.ensureGraph();
		const spoken = toSpokenText(opts.text, 520);
		if (!spoken && !opts.neuralAudioDataUrl) return false;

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
				// Fall through to local Kokoro sidecar
			}
		}

		// 2. Local Kokoro-82M (mlx-audio) sidecar POST /tts
		if (!playedNeural && spoken && ctx && this.alertGain) {
			const ttsUrl = (opts.ttsUrl ?? DEFAULT_LOCAL_TTS_URL).trim();
			const voice = resolveKokoroVoice(opts.role, opts.voice);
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
		return playedNeural;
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
		const analyser = alertActive ? this.alertAnalyser : this.duplexAnalyser;
		const ctx = this.ctx;

		let rawRms = 0;
		let rawLow = 0;
		let rawMid = 0;
		let rawHigh = 0;

		if (analyser && ctx && (this.activeDuplexSources.size > 0 || alertActive)) {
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
			speaking:
				this.activeDuplexSources.size > 0 || alertActive || this.smoothRms > 0.04,
			alertSpeaking: alertActive,
			micLevel: this.micLevel,
		};
	}

	dispose(): void {
		this.clearDuplexPlayback();
		this.stopAlerts();
		if (this.ctx) {
			void this.ctx.close().catch(() => {});
			this.ctx = null;
		}
		this.masterGain = null;
		this.duplexGain = null;
		this.duplexAnalyser = null;
		this.alertGain = null;
		this.alertAnalyser = null;
	}
}
