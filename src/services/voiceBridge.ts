/**
 * SolidJS Collaborative Voice Bridge (`voiceBridge.ts`).
 *
 * Connects the pure SolidJS Observatory frontend to the local Python
 * `duplex_cascade` WebSocket sidecar (`ws://127.0.0.1:8765`: Parakeet v3 +
 * Silero VAD + Smart Turn v3.2 + Qwen3-TTS/Kokoro + Two-Layer MTPLX Mind)
 * while normalizing BOTH hot-swappable input sources to 24 kHz mono signed
 * 16-bit LE PCM:
 *   - "mac":     Browser AudioWorklet (`pcm-24k-processor`, 40ms frames)
 *   - "glasses": Even Realities G2 mic streamed live via the G2 LINK relay
 *                SSE endpoint (`/api/voice/stream`), resampled to 24 kHz PCM
 */

import type { ObservatoryAudioMixer } from "../lib/audio-mixer";
import {
	armGlassesVoice,
	cancelGlassesVoice,
	glassesRelayUrl,
} from "../lib/glasses-voice";

export type VoiceInputSource = "mac" | "glasses";

export type SidecarMode =
	| "disconnected"
	| "loading"
	| "duplex_cascade"
	| "standby"
	| "error";

export interface SidecarReadyEvent {
	type: "ready";
	mode: SidecarMode;
	model: string;
	sampleRate: number;
	frameSize?: number;
	vad?: string;
	smartTurn?: string;
	asr?: string;
	masterTts?: string;
	detail?: string;
}

export interface UserTranscriptEvent {
	type: "user_transcript";
	text: string;
	isFinal: boolean;
	source: VoiceInputSource;
	engine: string;
	latencyMs?: number;
	timestamp: number;
}

export interface VoiceLlmConfig {
	baseUrl: string;
	model: string;
	apiKey?: string;
	providerKind?: string;
	apiSchema?: string;
}

export interface ObservatoryOsContext {
	nodes: Array<{ id: string; label: string; kind: string; status: string }>;
	edges: Array<{ from: string; to: string }>;
	tasks: Array<{ id: string; title: string; status: string }>;
	incidents: Array<{ id: string; title: string; message?: string; severity?: string; nodeId?: string; nodeLabel?: string }>;
	headlines: Array<{ title: string; source?: string; summary?: string; category?: string }>;
	intel?: Array<{ title: string; source?: string; summary?: string; category?: string }>;
	memories: Array<{ key: string; value: string; category?: string }>;
	forgeMissions?: Array<{
		id: string;
		tier: string;
		title: string;
		phase: string;
	}>;
	managedTools?: Array<{ slug: string; mcpUrl: string; status: string }>;
	lastRollbackPoint?: string | null;
	dreamStatus?: {
		enabled: boolean;
		phase: string;
		quietVoiceActive: boolean;
		promoted: number;
	};
	dreamJournal?: Array<{
		title: string;
		cycleType: string;
		status: string;
		visualScore?: number | null;
	}>;
	selectedNode?: string | null;
	governanceMode: "autonomous" | "approval";
}

export interface VoiceOsActionEvent {
	turnId: number;
	title: string;
	goal: string;
}

export interface VoiceImplicitActionEvent {
	mode: "execute" | "suggest";
	title: string;
	goal: string;
	rationale: string;
	confidence?: number;
}

export interface VoiceMemoryEntry {
	id: string;
	key: string;
	value: string;
	category: "preference" | "watch" | "fact" | "finding";
	sourceAgent: string;
	updatedAt: number;
}

export interface VoiceBridgeCallbacks {
	onConnectionChange?: (connected: boolean, mode: SidecarMode, detail?: string) => void;
	onLevel?: (level: number, source: VoiceInputSource) => void;
	onAssistantToken?: (token: string, turnId?: number) => void;
	onAssistantDone?: (text: string, turnId?: number) => void;
	onUserTranscript?: (ev: UserTranscriptEvent) => void;
	onSpeechStart?: (source: VoiceInputSource) => void;
	onSpeakingChange?: (speaking: boolean) => void;
	onBargeIn?: (turnId?: number, heardRatio?: number) => void;
	onOsAction?: (ev: VoiceOsActionEvent) => void;
	onImplicitAction?: (ev: VoiceImplicitActionEvent) => void;
	onImplicitMemories?: (entries: VoiceMemoryEntry[]) => void;
	onTurnMetrics?: (metrics: { turnId?: number; asrMs: number; llmTtftMs: number; ttsTtfaMs: number }) => void;
	onError?: (message: string) => void;
}

const DEFAULT_SIDECAR_WS = "ws://127.0.0.1:8765";
const TARGET_SR = 24000;

function resampleInt16To24k(srcBytes: Uint8Array, srcRate: number): ArrayBuffer {
	const view = new DataView(
		srcBytes.buffer,
		srcBytes.byteOffset,
		Math.floor(srcBytes.byteLength / 2) * 2,
	);
	const inLen = view.byteLength / 2;
	if (inLen === 0) return new ArrayBuffer(0);
	if (srcRate === TARGET_SR) {
		const copy = new Uint8Array(view.byteLength);
		copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
		return copy.buffer;
	}
	const outLen = Math.max(1, Math.round((inLen * TARGET_SR) / srcRate));
	const out = new Int16Array(outLen);
	const step = (inLen - 1) / Math.max(1, outLen - 1);
	for (let i = 0; i < outLen; i++) {
		const pos = i * step;
		const i0 = Math.floor(pos);
		const i1 = Math.min(inLen - 1, i0 + 1);
		const frac = pos - i0;
		const s0 = view.getInt16(i0 * 2, true);
		const s1 = view.getInt16(i1 * 2, true);
		out[i] = Math.round(s0 + (s1 - s0) * frac);
	}
	return out.buffer;
}

function base64ToBytes(b64: string): Uint8Array {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

export class VoiceBridge {
	private wsUrl: string;
	private mixer: ObservatoryAudioMixer;
	private cb: VoiceBridgeCallbacks = {};

	private ws: WebSocket | null = null;
	private connected = false;
	private mode: SidecarMode = "disconnected";
	private active = false;
	private inputSource: VoiceInputSource = "mac";
	private reconnectTimer: number | null = null;
	private reconnectDelayMs = 1200;
	private disposed = false;

	// Cached configs re-sent automatically on WS reconnect
	private cachedOsContext: ObservatoryOsContext | null = null;
	private cachedLlmConfig: VoiceLlmConfig | null = null;

	// Local Mac mic AudioWorklet capture
	private captureCtx: AudioContext | null = null;
	private mediaStream: MediaStream | null = null;
	private workletNode: AudioWorkletNode | null = null;
	private sourceNode: MediaStreamAudioSourceNode | null = null;

	// Even Realities G2 relay SSE live PCM stream
	private g2EventSource: EventSource | null = null;
	private currentTtsTurnId = 0;
	private lastSpeakingEmit = false;

	constructor(mixer: ObservatoryAudioMixer, wsUrl = DEFAULT_SIDECAR_WS) {
		this.mixer = mixer;
		this.wsUrl = wsUrl;
		this.mixer.setOnDuckChange((ducked) => {
			this.sendJson({ type: "duck", ducked });
			// Mute STT tap while Kokoro alerts play over speakers so alerts aren't transcribed back!
			this.sendJson({ type: "mute", muted: ducked });
		});
		this.mixer.setOnDuplexStateChange((st) => {
			if (st.speaking !== this.lastSpeakingEmit) {
				this.lastSpeakingEmit = st.speaking;
				this.cb.onSpeakingChange?.(st.speaking);
			}
		});
	}

	setCallbacks(cb: VoiceBridgeCallbacks) {
		this.cb = cb;
	}

	get isConnected(): boolean {
		return this.connected;
	}

	get sidecarMode(): SidecarMode {
		return this.mode;
	}

	get isActive(): boolean {
		return this.active;
	}

	get currentSource(): VoiceInputSource {
		return this.inputSource;
	}

	connect(): void {
		if (this.disposed || typeof window === "undefined") return;
		if (
			this.ws &&
			(this.ws.readyState === WebSocket.OPEN ||
				this.ws.readyState === WebSocket.CONNECTING)
		) {
			return;
		}
		try {
			const ws = new WebSocket(this.wsUrl);
			ws.binaryType = "arraybuffer";
			this.ws = ws;

			ws.onopen = () => {
				this.connected = true;
				this.reconnectDelayMs = 1200;
				this.sendJson({
					type: "config",
					inputSource: this.inputSource,
					sampleRate: TARGET_SR,
					format: "pcm_s16le",
				});
				if (this.cachedLlmConfig) {
					this.sendJson({ type: "llm_config", config: this.cachedLlmConfig });
				}
				if (this.cachedOsContext) {
					this.sendJson({ type: "os_context", context: this.cachedOsContext });
				}
				this.cb.onConnectionChange?.(
					true,
					this.mode,
					"Connected to voice sidecar",
				);
			};

			ws.onmessage = (ev) => {
				if (ev.data instanceof ArrayBuffer) {
					this.mixer.enqueueDuplexPcm(ev.data, TARGET_SR);
					return;
				}
				if (typeof ev.data !== "string") return;
				try {
					const msg = JSON.parse(ev.data) as Record<string, unknown>;
					this.handleJsonEvent(msg);
				} catch {
					// ignore malformed frame
				}
			};

			ws.onclose = () => {
				this.connected = false;
				this.mode = "disconnected";
				this.cb.onConnectionChange?.(
					false,
					"disconnected",
					"Voice sidecar offline",
				);
				this.scheduleReconnect();
			};

			ws.onerror = () => {
				this.connected = false;
			};
		} catch {
			this.scheduleReconnect();
		}
	}

	private scheduleReconnect(): void {
		if (this.disposed || this.reconnectTimer !== null) return;
		const delay = this.reconnectDelayMs;
		this.reconnectDelayMs = Math.min(10_000, this.reconnectDelayMs * 1.6);
		this.reconnectTimer = window.setTimeout(() => {
			this.reconnectTimer = null;
			this.connect();
		}, delay);
	}

	private handleJsonEvent(msg: Record<string, unknown>): void {
		const type = msg.type;
		if (type === "ready") {
			const ev = msg as unknown as SidecarReadyEvent;
			this.mode = ev.mode;
			this.cb.onConnectionChange?.(true, ev.mode, ev.detail);
			return;
		}
		if (type === "status") {
			const state = String(msg.state ?? "standby") as SidecarMode;
			if (
				state === "loading" ||
				state === "duplex_cascade" ||
				state === "standby" ||
				state === "error"
			) {
				this.mode = state;
			}
			this.cb.onConnectionChange?.(
				this.connected,
				this.mode,
				typeof msg.detail === "string" ? msg.detail : undefined,
			);
			return;
		}
		if (type === "speech_start") {
			this.cb.onSpeechStart?.(msg.source === "glasses" ? "glasses" : "mac");
			return;
		}
		if (type === "tts_start") {
			this.currentTtsTurnId = Number(msg.turnId ?? 0);
			if (!this.lastSpeakingEmit) {
				this.lastSpeakingEmit = true;
				this.cb.onSpeakingChange?.(true);
			}
			return;
		}
		if (type === "tts_end") {
			this.mixer.markDuplexEndOfStream();
			return;
		}
		if (type === "barge_in_ack") {
			const turnId = Number(msg.turnId ?? this.currentTtsTurnId);
			const playedMs = this.mixer.clearDuplexPlayback();
			this.sendJson({ type: "playback_heard", turnId, playedMs });
			if (this.lastSpeakingEmit) {
				this.lastSpeakingEmit = false;
				this.cb.onSpeakingChange?.(false);
			}
			this.cb.onBargeIn?.(
				turnId,
				typeof msg.heardRatio === "number" ? msg.heardRatio : undefined,
			);
			return;
		}
		if (type === "assistant_token" && typeof msg.text === "string") {
			this.cb.onAssistantToken?.(
				msg.text,
				typeof msg.turnId === "number" ? msg.turnId : undefined,
			);
			return;
		}
		if (type === "assistant_done" && typeof msg.text === "string") {
			this.cb.onAssistantDone?.(
				msg.text,
				typeof msg.turnId === "number" ? msg.turnId : undefined,
			);
			return;
		}
		if (type === "user_transcript" && typeof msg.text === "string") {
			this.cb.onUserTranscript?.(msg as unknown as UserTranscriptEvent);
			return;
		}
		if (type === "turn_metrics") {
			this.cb.onTurnMetrics?.({
				turnId: typeof msg.turnId === "number" ? msg.turnId : undefined,
				asrMs: Number(msg.asrMs ?? 0),
				llmTtftMs: Number(msg.llmTtftMs ?? 0),
				ttsTtfaMs: Number(msg.ttsTtfaMs ?? 0),
			});
			return;
		}
		if (type === "os_action" && typeof msg.goal === "string") {
			this.cb.onOsAction?.({
				turnId: Number(msg.turnId ?? 0),
				title: String(msg.title ?? msg.goal.slice(0, 40)),
				goal: msg.goal,
			});
			return;
		}
		if (type === "os_implicit_action" && typeof msg.goal === "string") {
			this.cb.onImplicitAction?.({
				mode: msg.mode === "execute" ? "execute" : "suggest",
				title: String(msg.title ?? msg.goal.slice(0, 40)),
				goal: msg.goal,
				rationale: String(msg.rationale ?? ""),
				confidence: typeof msg.confidence === "number" ? msg.confidence : undefined,
			});
			return;
		}
		if (type === "os_memory" && Array.isArray(msg.entries)) {
			this.cb.onImplicitMemories?.(msg.entries as VoiceMemoryEntry[]);
			return;
		}
		if (type === "g2_level" && typeof msg.level === "number") {
			this.mixer.setMicLevel(msg.level);
			this.cb.onLevel?.(msg.level, "glasses");
		}
	}

	private sendJson(obj: Record<string, unknown>): void {
		if (this.ws && this.ws.readyState === WebSocket.OPEN) {
			this.ws.send(JSON.stringify(obj));
		}
	}

	private sendPcmFrame(buf: ArrayBuffer): void {
		if (buf.byteLength === 0) return;
		if (this.ws && this.ws.readyState === WebSocket.OPEN) {
			this.ws.send(buf);
		}
	}

	/** Push sanitized live workspace context (cached & re-sent on reconnect). */
	sendOsContext(context: ObservatoryOsContext): void {
		this.cachedOsContext = context;
		this.sendJson({ type: "os_context", context });
	}

	/** Push primary LLM server config (e.g. MTPLX Qwen 4 35B-A3B). */
	sendLlmConfig(config: VoiceLlmConfig): void {
		this.cachedLlmConfig = config;
		this.sendJson({ type: "llm_config", config });
	}

	/** Push live OS event so Master Core knows about task completions & heals. */
	sendOsEvent(ev: { kind: string; summary: string; nodeId?: string }): void {
		this.sendJson({ type: "os_event", ...ev });
	}

	/** Hot-swap between Local Mac Mic (AudioWorklet) and Even Realities G2 Mic. */
	async setInputSource(source: VoiceInputSource): Promise<void> {
		if (this.inputSource === source && !this.active) return;
		const wasActive = this.active;
		if (wasActive) {
			await this.stopInput();
		}
		this.inputSource = source;
		this.sendJson({
			type: "config",
			inputSource: source,
			sampleRate: TARGET_SR,
			format: "pcm_s16le",
		});
		if (wasActive) {
			await this.startInput();
		}
	}

	async startInput(): Promise<{ ok: boolean; error?: string }> {
		this.connect();
		this.bargeIn();
		this.active = true;

		if (this.inputSource === "glasses") {
			await this.mixer.ensurePlaybackWorklet();
			return this.startGlassesStream();
		}
		return this.startMacWorklet();
	}

	async stopInput(): Promise<void> {
		this.active = false;
		this.mixer.setMicLevel(0);
		this.cb.onLevel?.(0, this.inputSource);
		this.stopMacWorklet();
		await this.stopGlassesStream();
	}

	bargeIn(): void {
		const playedMs = this.mixer.clearDuplexPlayback();
		this.mixer.stopAlerts();
		if (playedMs > 0) {
			this.sendJson({
				type: "playback_heard",
				turnId: this.currentTtsTurnId,
				playedMs,
			});
		}
		this.sendJson({ type: "barge_in" });
		if (this.lastSpeakingEmit) {
			this.lastSpeakingEmit = false;
			this.cb.onSpeakingChange?.(false);
		}
	}

	resetConversation(): void {
		this.bargeIn();
		this.sendJson({ type: "reset" });
	}

	private async startMacWorklet(): Promise<{ ok: boolean; error?: string }> {
		if (
			typeof navigator === "undefined" ||
			!navigator.mediaDevices?.getUserMedia
		) {
			this.active = false;
			return { ok: false, error: "Microphone API unavailable in this browser." };
		}
		try {
			await this.mixer.ensurePlaybackWorklet();
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					echoCancellation: true,
					noiseSuppression: true,
					autoGainControl: true,
					channelCount: 1,
				},
			});
			this.mediaStream = stream;

			const Ctor =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext })
					.webkitAudioContext;
			let ctx: AudioContext;
			try {
				ctx = new Ctor({ sampleRate: TARGET_SR });
			} catch {
				ctx = new Ctor();
			}
			this.captureCtx = ctx;
			if (ctx.state === "suspended") await ctx.resume();

			await ctx.audioWorklet.addModule("/audio/pcm-processor.worklet.js");
			const source = ctx.createMediaStreamSource(stream);
			const node = new AudioWorkletNode(ctx, "pcm-24k-processor");
			node.port.onmessage = (
				ev: MessageEvent<{ pcm: ArrayBuffer; level: number }>,
			) => {
				if (!this.active || this.inputSource !== "mac") return;
				const { pcm, level } = ev.data;
				this.mixer.setMicLevel(level);
				this.cb.onLevel?.(level, "mac");
				this.sendPcmFrame(pcm);
			};

			// Keep graph alive without feeding mic back to speakers
			const silentGain = ctx.createGain();
			silentGain.gain.value = 0;
			source.connect(node);
			node.connect(silentGain);
			silentGain.connect(ctx.destination);

			this.sourceNode = source;
			this.workletNode = node;
			return { ok: true };
		} catch (err) {
			this.stopMacWorklet();
			this.active = false;
			const msg =
				err instanceof Error ? err.message : "Could not open Mac microphone.";
			this.cb.onError?.(msg);
			return { ok: false, error: msg };
		}
	}

	private stopMacWorklet(): void {
		if (this.workletNode) {
			try {
				this.workletNode.port.onmessage = null;
				this.workletNode.disconnect();
			} catch {
				// ignore
			}
			this.workletNode = null;
		}
		if (this.sourceNode) {
			try {
				this.sourceNode.disconnect();
			} catch {
				// ignore
			}
			this.sourceNode = null;
		}
		if (this.mediaStream) {
			for (const t of this.mediaStream.getTracks()) t.stop();
			this.mediaStream = null;
		}
		if (this.captureCtx) {
			void this.captureCtx.close().catch(() => {});
			this.captureCtx = null;
		}
	}

	private async startGlassesStream(): Promise<{ ok: boolean; error?: string }> {
		const relayUrl = glassesRelayUrl().replace(/\/+$/, "");
		this.closeG2EventSource();

		try {
			const es = new EventSource(`${relayUrl}/api/voice/stream`);
			this.g2EventSource = es;
			es.onmessage = (ev) => {
				if (!this.active || this.inputSource !== "glasses") return;
				try {
					const payload = JSON.parse(ev.data) as {
						type?: string;
						pcm?: string;
						sampleRate?: number;
						level?: number;
					};
					if (payload.type === "pcm" && payload.pcm) {
						const raw = base64ToBytes(payload.pcm);
						const sr = Number(payload.sampleRate ?? 16000);
						const pcm24k = resampleInt16To24k(raw, sr);
						this.sendPcmFrame(pcm24k);
						const lvl = Math.max(0, Math.min(1, Number(payload.level ?? 0)));
						this.mixer.setMicLevel(lvl);
						this.cb.onLevel?.(lvl, "glasses");
					} else if (payload.type === "end") {
						this.mixer.setMicLevel(0);
						this.cb.onLevel?.(0, "glasses");
					}
				} catch {
					// ignore malformed SSE event
				}
			};
			es.onerror = () => {
				// Keep waiting for reconnect; relay may still answer arm command
			};
		} catch {
			// Fall back to arm command check below
		}

		const arm = await armGlassesVoice();
		if (!arm.ok) {
			this.closeG2EventSource();
			this.active = false;
			return { ok: false, error: arm.error ?? "Failed to arm G2 glasses mic." };
		}
		return { ok: true };
	}

	private async stopGlassesStream(): Promise<void> {
		this.closeG2EventSource();
		if (this.inputSource === "glasses") {
			await cancelGlassesVoice();
		}
	}

	private closeG2EventSource(): void {
		if (this.g2EventSource) {
			this.g2EventSource.close();
			this.g2EventSource = null;
		}
	}

	dispose(): void {
		this.disposed = true;
		if (this.reconnectTimer !== null) {
			window.clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		this.stopMacWorklet();
		this.closeG2EventSource();
		if (this.ws) {
			try {
				this.ws.close();
			} catch {
				// ignore
			}
			this.ws = null;
		}
		this.connected = false;
	}
}
