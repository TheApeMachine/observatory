import { toSpokenText, type VoiceSettings } from "./graph-ir";

interface SpeechRecognitionAlternativeLike {
	transcript: string;
	confidence: number;
}

interface SpeechRecognitionResultLike {
	isFinal: boolean;
	length: number;
	[index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
	resultIndex: number;
	results: {
		length: number;
		[index: number]: SpeechRecognitionResultLike;
	};
}

interface SpeechRecognitionErrorEventLike {
	error: string;
}

interface SpeechRecognitionLike {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	maxAlternatives: number;
	onstart: (() => void) | null;
	onend: (() => void) | null;
	onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
	onresult: ((e: SpeechRecognitionEventLike) => void) | null;
	start: () => void;
	stop: () => void;
	abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
	if (typeof window === "undefined") return null;
	const w = window as unknown as {
		SpeechRecognition?: SpeechRecognitionCtor;
		webkitSpeechRecognition?: SpeechRecognitionCtor;
	};
	return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(): boolean {
	return getSpeechRecognitionCtor() !== null;
}

export function isVoiceOutputSupported(): boolean {
	return typeof window !== "undefined" && "speechSynthesis" in window;
}

export interface ListenCallbacks {
	onStart?: () => void;
	onInterim?: (text: string) => void;
	onFinal: (text: string) => void;
	onLevel?: (level: number) => void;
	onError?: (reason: string) => void;
	onEnd?: () => void;
}

export interface SpeakCallbacks {
	onStart?: () => void;
	onEnd?: () => void;
	rate?: number;
	pitch?: number;
	voiceName?: string;
	neuralAudioDataUrl?: string;
}

export function listAvailableVoices(): string[] {
	if (!isVoiceOutputSupported()) return [];
	return window.speechSynthesis
		.getVoices()
		.filter((v) => v.lang.startsWith("en"))
		.map((v) => v.name);
}

export function buildVoiceSpeakOptions(
	settings?: VoiceSettings,
): Pick<SpeakCallbacks, "voiceName" | "rate"> {
	return {
		voiceName: settings?.voiceName,
		rate: settings?.rate ?? 1.04,
	};
}

/**
 * Bidirectional Voice Comms Engine for Observatory OS:
 * - Speech-to-Text via Web Speech API with live interim transcripts + Web Audio mic waveform meter
 * - Natural Text-to-Speech with smart voice selection & instant barge-in cancellation
 */
export class ObservatoryVoiceEngine {
	private recognition: SpeechRecognitionLike | null = null;
	private audioCtx: AudioContext | null = null;
	private mediaStream: MediaStream | null = null;
	private levelRaf = 0;
	private speaking = false;
	private listening = false;
	private preferredVoice: SpeechSynthesisVoice | null = null;
	private activeAudio: HTMLAudioElement | null = null;

	get isListening() {
		return this.listening;
	}

	get isSpeaking() {
		return this.speaking;
	}

	private pickNaturalVoice(
		requestedName?: string,
	): SpeechSynthesisVoice | null {
		if (!isVoiceOutputSupported()) return null;
		const voices = window.speechSynthesis.getVoices();
		if (voices.length === 0) return this.preferredVoice;

		if (requestedName) {
			const exact = voices.find((v) => v.name === requestedName);
			if (exact) {
				this.preferredVoice = exact;
				return exact;
			}
		}

		const preferredNames = [
			"Samantha",
			"Daniel",
			"Karen",
			"Moira",
			"Google US English",
			"Google UK English Female",
			"Alex",
			"Ava",
			"Zoe",
		];
		for (const name of preferredNames) {
			const hit = voices.find((v) => v.name.includes(name));
			if (hit) {
				this.preferredVoice = hit;
				return hit;
			}
		}
		const en =
			voices.find((v) => v.lang.startsWith("en") && v.localService) ??
			voices.find((v) => v.lang.startsWith("en")) ??
			voices[0] ??
			null;
		this.preferredVoice = en;
		return en;
	}

	private stopAudioMeter() {
		if (this.levelRaf) {
			cancelAnimationFrame(this.levelRaf);
			this.levelRaf = 0;
		}
		if (this.mediaStream) {
			for (const track of this.mediaStream.getTracks()) track.stop();
			this.mediaStream = null;
		}
		if (this.audioCtx) {
			void this.audioCtx.close().catch(() => {});
			this.audioCtx = null;
		}
	}

	private async startAudioMeter(onLevel?: (level: number) => void) {
		if (
			!onLevel ||
			typeof navigator === "undefined" ||
			!navigator.mediaDevices?.getUserMedia
		) {
			return;
		}
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			this.mediaStream = stream;
			const ctx = new AudioContext();
			this.audioCtx = ctx;
			const src = ctx.createMediaStreamSource(stream);
			const analyser = ctx.createAnalyser();
			analyser.fftSize = 128;
			src.connect(analyser);
			const buf = new Uint8Array(analyser.frequencyBinCount);
			const tick = () => {
				if (!this.listening) {
					onLevel(0);
					return;
				}
				analyser.getByteFrequencyData(buf);
				let sum = 0;
				for (let i = 0; i < buf.length; i++) sum += buf[i];
				const avg = sum / Math.max(1, buf.length) / 140;
				onLevel(Math.min(1, avg));
				this.levelRaf = requestAnimationFrame(tick);
			};
			this.levelRaf = requestAnimationFrame(tick);
		} catch {
			// Meter is optional — SpeechRecognition still works without explicit getUserMedia
		}
	}

	startListening(cb: ListenCallbacks): boolean {
		const Ctor = getSpeechRecognitionCtor();
		if (!Ctor) {
			cb.onError?.(
				"Voice input requires Chrome, Edge, or Safari SpeechRecognition.",
			);
			return false;
		}

		// Barge-in: interrupt OS speech immediately when user starts talking!
		this.stopSpeaking();
		this.stopListening();

		const rec = new Ctor();
		rec.lang = "en-US";
		rec.continuous = false;
		rec.interimResults = true;
		rec.maxAlternatives = 1;

		let finalBuffer = "";
		let dispatched = false;

		rec.onstart = () => {
			this.listening = true;
			cb.onStart?.();
			void this.startAudioMeter(cb.onLevel);
		};

		rec.onresult = (e) => {
			let interim = "";
			for (let i = e.resultIndex; i < e.results.length; i++) {
				const res = e.results[i];
				const chunk = res[0]?.transcript ?? "";
				if (res.isFinal) {
					finalBuffer += `${chunk} `;
				} else {
					interim += chunk;
				}
			}
			const combined = `${finalBuffer}${interim}`.trim();
			if (combined) cb.onInterim?.(combined);
			if (finalBuffer.trim() && !interim) {
				dispatched = true;
				const text = finalBuffer.trim();
				finalBuffer = "";
				cb.onFinal(text);
			}
		};

		rec.onerror = (e) => {
			if (e.error !== "no-speech" && e.error !== "aborted") {
				cb.onError?.(`Mic error: ${e.error}`);
			}
		};

		rec.onend = () => {
			this.listening = false;
			this.stopAudioMeter();
			cb.onLevel?.(0);
			if (!dispatched && finalBuffer.trim()) {
				cb.onFinal(finalBuffer.trim());
			}
			cb.onEnd?.();
		};

		this.recognition = rec;
		try {
			rec.start();
			return true;
		} catch {
			this.listening = false;
			cb.onError?.("Could not start microphone recognition.");
			return false;
		}
	}

	stopListening() {
		this.listening = false;
		this.stopAudioMeter();
		if (this.recognition) {
			try {
				this.recognition.stop();
			} catch {
				// Ignore
			}
			this.recognition = null;
		}
	}

	speak(rawText: string, cb?: SpeakCallbacks): boolean {
		this.stopSpeaking();

		// Optional local/cloud OpenAI-compatible neural TTS audio playback
		if (cb?.neuralAudioDataUrl && typeof Audio !== "undefined") {
			try {
				const audio = new Audio(cb.neuralAudioDataUrl);
				audio.playbackRate = cb.rate ?? 1.0;
				this.activeAudio = audio;
				audio.onplay = () => {
					this.speaking = true;
					cb.onStart?.();
				};
				audio.onended = () => {
					this.speaking = false;
					this.activeAudio = null;
					cb.onEnd?.();
				};
				audio.onerror = () => {
					this.speaking = false;
					this.activeAudio = null;
					// Gracefully fall back to native Web Speech Synthesis
					this.speakNative(rawText, cb);
				};
				void audio.play().catch(() => {
					this.activeAudio = null;
					this.speakNative(rawText, cb);
				});
				return true;
			} catch {
				// Fall through to Web Speech Synthesis
			}
		}

		return this.speakNative(rawText, cb);
	}

	private speakNative(rawText: string, cb?: SpeakCallbacks): boolean {
		if (!isVoiceOutputSupported()) return false;
		const spoken = toSpokenText(rawText, 420);
		if (!spoken) return false;

		const utt = new SpeechSynthesisUtterance(spoken);
		const voice = this.pickNaturalVoice(cb?.voiceName);
		if (voice) utt.voice = voice;
		utt.rate = cb?.rate ?? 1.04;
		utt.pitch = cb?.pitch ?? 1.02;

		utt.onstart = () => {
			this.speaking = true;
			cb?.onStart?.();
		};
		utt.onend = () => {
			this.speaking = false;
			cb?.onEnd?.();
		};
		utt.onerror = () => {
			this.speaking = false;
			cb?.onEnd?.();
		};

		try {
			window.speechSynthesis.speak(utt);
			return true;
		} catch {
			this.speaking = false;
			cb?.onEnd?.();
			return false;
		}
	}

	stopSpeaking() {
		if (this.activeAudio) {
			try {
				this.activeAudio.pause();
				this.activeAudio.currentTime = 0;
			} catch {
				// Ignore
			}
			this.activeAudio = null;
		}
		if (isVoiceOutputSupported()) {
			try {
				window.speechSynthesis.cancel();
			} catch {
				// Ignore
			}
		}
		this.speaking = false;
	}

	dispose() {
		this.stopListening();
		this.stopSpeaking();
	}
}
