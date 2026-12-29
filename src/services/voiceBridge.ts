/**
 * SolidJS Collaborative Voice Bridge powered by Pipecat + Kyutai Pocket TTS +
 * faster-whisper + Silero VAD + Smart Turn v3.2 + native OpenAI tool calling.
 *
 * Connects to the local CPU voice sidecar (`http://127.0.0.1:8765`):
 *   - GET  /health    -> polls sidecar state (`loading` | `ready` | `standby` | `error`)
 *   - POST /session   -> creates a one-use WebSocket ticket for `/ws`
 *   - WS   /ws        -> RTVI protobuf transport via `@pipecat-ai/websocket-transport`
 *   - POST /sample    -> plays a preview sentence for any of the 15 Pocket TTS voices
 *
 * Preserves Observatory's `ObservatoryAudioMixer` playback ring buffer,
 * 52-blendshape lip-sync, alert ducking, Room Tone ducking, and Even G2 mic.
 */

import { LogLevel, PipecatClient, RTVIEvent } from "@pipecat-ai/client-js";
import { WebSocketTransport } from "@pipecat-ai/websocket-transport";
import type { ObservatoryAudioMixer } from "../lib/audio-mixer";
import { resolvePocketVoice } from "../lib/audio-mixer";
import type {
	CognitiveLens,
	CuriosityThread,
	EpistemicClaim,
	HolodeckSimulation,
	IdeaShard,
	SpatialAttentionContext,
} from "../lib/graph-ir";
import { AnswerGate } from "../lib/voice/answer-gate";
import { buildObservatoryVoicePrompt } from "../lib/voice/voice-prompt";
import {
	ObservatoryVoiceMediaManager,
	type VoiceInputSource,
} from "./voiceMediaManager";
import {
	LONG_RUNNING_VOICE_TOOLS,
	OBSERVATORY_VOICE_TOOLS,
	ObservatoryVoiceToolBridge,
	type VoiceToolBridgeEvent,
	type VoiceToolExecutor,
} from "./voiceToolRegistry";

export type { VoiceInputSource, VoiceToolBridgeEvent, VoiceToolExecutor };

export type SidecarMode =
	| "disconnected"
	| "loading"
	| "duplex_cascade"
	| "standby"
	| "error";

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
	incidents: Array<{
		id: string;
		title: string;
		message?: string;
		severity?: string;
		nodeId?: string;
		nodeLabel?: string;
	}>;
	headlines: Array<{
		title: string;
		source?: string;
		summary?: string;
		category?: string;
	}>;
	intel?: Array<{
		title: string;
		source?: string;
		summary?: string;
		category?: string;
	}>;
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
	spatialAttention?: SpatialAttentionContext;
	ideaShards?: Array<{
		id: string;
		title: string;
		summary: string;
		stage: string;
		evidenceCount?: number;
	}>;
	threads?: Array<{
		id: string;
		title: string;
		summary: string;
		lifecycle: string;
		nextQuestion?: string;
	}>;
	plates?: Array<{ id: string; name: string }>;
	activePlateName?: string;
	cognitiveLens?: CognitiveLens;
	holodeck?: HolodeckSimulation | null;
	epistemicClaims?: Array<{
		id: string;
		statement: string;
		source: string;
		status: EpistemicClaim["status"];
		contradictsIds?: string[];
	}>;
	forecasts?: Array<{
		id: string;
		question: string;
		horizon: string;
		status: string;
		baseRate: number;
		probability: number;
		delta: number;
		independentSourceCount: number;
		independentDomains: string[];
		missingSignals?: string[];
		wardenCounterCase?: string;
		resolvesAt: number;
		outcome?: 0 | 1;
		brierScore?: number;
	}>;
	forecastStats?: {
		resolvedCount: number;
		activeCount: number;
		meanBrier: number | null;
		meanBaseRateBrier: number | null;
		brierSkillScore: number | null;
		wellCalibratedCount: number;
		overconfidentCount: number;
		marketLeadWins: number;
		marketLeadTotal: number;
	};
	pilotCadence?: string;
	salience?: string;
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
	onConnectionChange?: (
		connected: boolean,
		mode: SidecarMode,
		detail?: string,
	) => void;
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
	onIdeaShards?: (shards: IdeaShard[]) => void;
	onThreadUpdates?: (
		threads: Array<{
			title: string;
			summary: string;
			lifecycle: CuriosityThread["lifecycle"];
			nextQuestion?: string;
		}>,
	) => void;
	onTurnMetrics?: (metrics: {
		turnId?: number;
		asrMs: number;
		llmTtftMs: number;
		ttsTtfaMs: number;
	}) => void;
	onToolEvent?: (ev: VoiceToolBridgeEvent) => void;
	onThought?: (ev: {
		phase: "start" | "text" | "end";
		text?: string;
		secs?: number;
		cut?: boolean;
	}) => void;
	onVoiceAnswer?: (ev: { id: string; answer: "yes" | "no" }) => void;
	onVoiceStop?: () => void;
	onBriefingItem?: (ev: {
		index: number;
		total: number;
		item: Record<string, unknown>;
	}) => void;
	onWarm?: (ev: { ok: boolean; secs: number }) => void;
	onError?: (message: string) => void;
}

const DEFAULT_SIDECAR_HTTP = "http://127.0.0.1:8765";

export class VoiceBridge {
	private readonly baseUrl: string;
	private readonly mixer: ObservatoryAudioMixer;
	private cb: VoiceBridgeCallbacks = {};
	private toolExecutor: VoiceToolExecutor | null = null;

	private connected = false;
	private mode: SidecarMode = "disconnected";
	private active = false;
	private inputSource: VoiceInputSource = "mac";
	private selectedVoice = "alba";
	private thinkingEnabled = false;
	private thinkingBudget = 512;
	private toolsEnabled = true;

	private cachedOsContext: ObservatoryOsContext | null = null;
	private cachedLlmConfig: VoiceLlmConfig | null = null;

	private client: PipecatClient | null = null;
	private media: ObservatoryVoiceMediaManager | null = null;
	private toolBridge: ObservatoryVoiceToolBridge | null = null;
	private answerGate = new AnswerGate();

	private healthTimer: number | null = null;
	private disposed = false;
	private lastSpeakingEmit = false;
	private userMicEnabled = true;
	private isDucked = false;
	private assistantTurnBuf = "";

	constructor(mixer: ObservatoryAudioMixer, baseUrl = DEFAULT_SIDECAR_HTTP) {
		this.mixer = mixer;
		this.baseUrl = baseUrl.replace(/\/+$/, "").replace(/^ws:/, "http:");
		this.mixer.setOnDuckChange((ducked) => {
			this.isDucked = ducked;
			if (this.media) {
				this.media.enableMic(this.userMicEnabled && !ducked);
			}
		});
		this.mixer.setOnDuplexStateChange((st) => {
			if (st.speaking !== this.lastSpeakingEmit) {
				this.lastSpeakingEmit = st.speaking;
				this.cb.onSpeakingChange?.(st.speaking);
			}
		});
	}

	setMicEnabled(enabled: boolean): void {
		this.userMicEnabled = enabled;
		if (this.media) {
			this.media.enableMic(this.userMicEnabled && !this.isDucked);
		}
	}

	setCallbacks(cb: VoiceBridgeCallbacks): void {
		this.cb = cb;
	}

	setToolExecutor(executor: VoiceToolExecutor): void {
		this.toolExecutor = executor;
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

	/** Poll `/health` to track sidecar lifecycle (`loading` / `duplex_cascade` / `standby`). */
	connect(): void {
		if (this.disposed || typeof window === "undefined") return;
		if (this.healthTimer !== null) return;
		void this.pollHealth();
	}

	private async pollHealth(): Promise<void> {
		if (this.disposed) return;
		let nextDelayMs = 4000;
		try {
			const res = await fetch(`${this.baseUrl}/health`, {
				method: "GET",
				cache: "no-store",
			});
			if (res.ok) {
				const data = (await res.json()) as {
					state?: string;
					mode?: string;
					engine?: string;
					voices?: string[];
				};
				const mode =
					data.state === "ready" || data.mode === "duplex_cascade"
						? "duplex_cascade"
						: data.state === "loading" || data.mode === "loading"
							? "loading"
							: data.state === "error"
								? "error"
								: "standby";
				const changed = !this.connected || this.mode !== mode;
				this.connected = true;
				this.mode = mode;
				if (changed) {
					const detail =
						mode === "duplex_cascade"
							? "Pipecat + faster-whisper + Kyutai Pocket TTS + Tool Calling"
							: mode === "loading"
								? "Loading faster-whisper & Kyutai Pocket TTS…"
								: "Voice sidecar standby";
					this.cb.onConnectionChange?.(true, mode, detail);
				}
				nextDelayMs = mode === "loading" ? 2000 : 12_000;
			} else {
				this.markOffline();
			}
		} catch {
			this.markOffline();
		}
		if (!this.disposed) {
			this.healthTimer = window.setTimeout(() => {
				this.healthTimer = null;
				void this.pollHealth();
			}, nextDelayMs);
		}
	}

	private markOffline(): void {
		if (this.connected || this.mode !== "disconnected") {
			this.connected = false;
			this.mode = "disconnected";
			this.cb.onConnectionChange?.(false, "disconnected", "Voice sidecar offline");
		}
	}

	sendOsContext(context: ObservatoryOsContext): void {
		this.cachedOsContext = context;
		this.sendClientMessage("os-context", { context });
	}

	sendLlmConfig(config: VoiceLlmConfig): void {
		this.cachedLlmConfig = config;
	}

	sendOsEvent(ev: { kind: string; summary: string; nodeId?: string }): void {
		this.sendClientMessage("os-event", ev);
	}

	setVoice(voice?: string): void {
		this.selectedVoice = resolvePocketVoice("os", voice);
	}

	setThinking(enabled: boolean, budgetTokens = 512): void {
		this.thinkingEnabled = enabled;
		this.thinkingBudget = budgetTokens;
		this.sendClientMessage("thinking", {
			wanted: enabled,
			budget_tokens: budgetTokens,
		});
	}

	setToolsEnabled(enabled: boolean): void {
		this.toolsEnabled = enabled;
		const names = enabled
			? OBSERVATORY_VOICE_TOOLS.map((t) => t.function.name)
			: [];
		this.sendClientMessage("session-tools", {
			names,
			system_prompt: buildObservatoryVoicePrompt({ toolsEnabled: enabled }),
		});
	}

	sendQuestionState(id: string, text: string, voiceOk: boolean): void {
		this.sendClientMessage("question", { id, text, voice: voiceOk });
	}

	closeQuestionState(id?: string): void {
		this.sendClientMessage("question-closed", { id });
	}

	sendBriefingCommand(cue: "start" | "next" | "skip" | "fix"): void {
		if (cue === "start") {
			this.sendClientMessage("start-briefing", {});
		} else {
			this.sendClientMessage("briefing-cue", { cue });
		}
	}

	private sendClientMessage(type: string, data: Record<string, unknown>): void {
		if (!this.client?.connected) return;
		try {
			this.client.sendClientMessage(type, data);
		} catch {
			// session shutting down
		}
	}

	async setInputSource(source: VoiceInputSource): Promise<void> {
		if (this.inputSource === source) return;
		const wasActive = this.active;
		if (wasActive) {
			await this.stopInput();
		}
		this.inputSource = source;
		if (wasActive) {
			await this.startInput();
		}
	}

	async sampleVoice(voice: string): Promise<boolean> {
		const resolved = resolvePocketVoice("os", voice);
		try {
			const res = await fetch(`${this.baseUrl}/sample`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ voice: resolved }),
			});
			if (!res.ok) return false;
			const buf = await res.arrayBuffer();
			const blob = new Blob([buf], { type: "audio/wav" });
			const url = URL.createObjectURL(blob);
			try {
				await this.mixer.playAlertAudio({
					text: "",
					neuralAudioDataUrl: url,
					role: "os",
					voice: resolved,
				});
			} finally {
				URL.revokeObjectURL(url);
			}
			return true;
		} catch {
			return false;
		}
	}

	async startInput(): Promise<{ ok: boolean; error?: string }> {
		if (this.active) return { ok: true };
		if (!this.cachedLlmConfig?.baseUrl || !this.cachedLlmConfig?.model) {
			return {
				ok: false,
				error: "No LLM configured yet — connect Ollama, LM Studio, or MTPLX first.",
			};
		}

		this.active = true;
		const media = new ObservatoryVoiceMediaManager({
			mixer: this.mixer,
			inputSource: this.inputSource,
			micEnabled: true,
			onLevel: (lvl, src) => this.cb.onLevel?.(lvl, src),
		});
		this.media = media;

		try {
			// 1. Open mic & AEC settle tone immediately inside click gesture
			await media.initialize();

			// 2. Request one-use Pipecat session ticket
			const activeNames = this.toolsEnabled
				? OBSERVATORY_VOICE_TOOLS.map((t) => t.function.name)
				: [];
			const sessionRes = await fetch(`${this.baseUrl}/session`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					llm: {
						base_url: this.cachedLlmConfig.baseUrl,
						model: this.cachedLlmConfig.model,
						...(this.cachedLlmConfig.apiKey
							? { api_key: this.cachedLlmConfig.apiKey }
							: {}),
					},
					system_prompt: buildObservatoryVoicePrompt({
						toolsEnabled: this.toolsEnabled,
					}),
					tools: OBSERVATORY_VOICE_TOOLS,
					active_tools: activeNames,
					long_running_tools: LONG_RUNNING_VOICE_TOOLS,
					voice: this.selectedVoice,
					prewarm: true,
					context_limit_tokens: 16384,
					thinking: {
						wanted: this.thinkingEnabled,
						budget_tokens: this.thinkingBudget,
					},
				}),
			});

			const ticket = (await sessionRes.json().catch(() => null)) as {
				wsUrl?: string;
				token?: string;
				error?: string;
			} | null;
			if (!sessionRes.ok || !ticket?.wsUrl || !ticket.token) {
				throw new Error(
					ticket?.error ?? `Voice sidecar refused session (HTTP ${sessionRes.status}).`,
				);
			}

			// 3. Connect Pipecat RTVI WebSocket transport
			const transport = new WebSocketTransport({
				mediaManager: media,
				recorderSampleRate: 16_000,
			});
			const client = new PipecatClient({
				transport,
				enableMic: true,
				enableCam: false,
			});
			client.setLogLevel(LogLevel.WARN);
			this.client = client;
			this.wireClientEvents(client);

			if (this.toolExecutor) {
				this.toolBridge = new ObservatoryVoiceToolBridge({
					client,
					executor: this.toolExecutor,
					onEvent: (ev) => this.cb.onToolEvent?.(ev),
				});
			}

			await client.connect({ wsUrl: ticket.wsUrl, token: ticket.token });
			media.sendHeld();

			if (this.cachedOsContext) {
				this.sendClientMessage("os-context", { context: this.cachedOsContext });
			}
			return { ok: true };
		} catch (err) {
			const msg =
				err instanceof Error ? err.message : "Could not start Pipecat voice session.";
			this.cb.onError?.(msg);
			await this.stopInput();
			return { ok: false, error: msg };
		}
	}

	private wireClientEvents(client: PipecatClient): void {
		client.on(RTVIEvent.UserStartedSpeaking, () => {
			this.media?.interrupt();
			this.answerGate.userStarted();
			this.cb.onSpeechStart?.(this.inputSource);
			this.cb.onBargeIn?.();
		});
		client.on(RTVIEvent.UserTranscript, (data) => {
			if (!data?.final || !data.text?.trim()) return;
			this.cb.onUserTranscript?.({
				type: "user_transcript",
				text: data.text.trim(),
				isFinal: true,
				source: this.inputSource,
				engine: "faster-whisper",
				timestamp: Date.now(),
			});
		});
		client.on(RTVIEvent.BotLlmStarted, () => {
			this.answerGate.responseStarted();
			this.assistantTurnBuf = "";
		});
		client.on(RTVIEvent.BotLlmText, (data) => {
			if (!this.answerGate.accepts() || !data?.text) return;
			this.assistantTurnBuf += data.text;
			this.cb.onAssistantToken?.(data.text);
		});
		client.on(RTVIEvent.BotStartedSpeaking, () => {
			if (!this.lastSpeakingEmit) {
				this.lastSpeakingEmit = true;
				this.cb.onSpeakingChange?.(true);
			}
		});
		client.on(RTVIEvent.BotStoppedSpeaking, () => {
			this.mixer.markDuplexEndOfStream();
			if (this.assistantTurnBuf.trim()) {
				this.cb.onAssistantDone?.(this.assistantTurnBuf.trim());
				this.assistantTurnBuf = "";
			}
			if (this.lastSpeakingEmit) {
				this.lastSpeakingEmit = false;
				this.cb.onSpeakingChange?.(false);
			}
		});
		client.on(RTVIEvent.ServerMessage, (raw: unknown) => {
			const msg = raw as Record<string, unknown> | null;
			if (!msg || typeof msg !== "object") return;
			const type = msg.type;
			if (type === "turn_metrics") {
				this.cb.onTurnMetrics?.({
					asrMs: Number(msg.asrMs ?? 0),
					llmTtftMs: Number(msg.llmTtftMs ?? 0),
					ttsTtfaMs: Number(msg.ttsTtfaMs ?? 0),
				});
			} else if (type === "thought") {
				const phase = msg.phase;
				if (phase === "start" || phase === "text" || phase === "end") {
					this.cb.onThought?.({
						phase,
						text: typeof msg.text === "string" ? msg.text : undefined,
						secs: typeof msg.secs === "number" ? msg.secs : undefined,
						cut: msg.cut === true,
					});
				}
			} else if (type === "os_memory" && Array.isArray(msg.entries)) {
				this.cb.onImplicitMemories?.(msg.entries as VoiceMemoryEntry[]);
			} else if (type === "os_idea_shard" && Array.isArray(msg.shards)) {
				this.cb.onIdeaShards?.(msg.shards as IdeaShard[]);
			} else if (type === "os_thread_update" && Array.isArray(msg.threads)) {
				this.cb.onThreadUpdates?.(
					msg.threads as Array<{
						title: string;
						summary: string;
						lifecycle: CuriosityThread["lifecycle"];
						nextQuestion?: string;
					}>,
				);
			} else if (type === "os_implicit_action" && typeof msg.goal === "string") {
				this.cb.onImplicitAction?.({
					mode: msg.mode === "execute" ? "execute" : "suggest",
					title: String(msg.title ?? msg.goal.slice(0, 40)),
					goal: msg.goal,
					rationale: String(msg.rationale ?? ""),
					confidence:
						typeof msg.confidence === "number" ? msg.confidence : undefined,
				});
			} else if (type === "os_action" && typeof msg.goal === "string") {
				this.cb.onOsAction?.({
					turnId: 0,
					title: String(msg.title ?? msg.goal.slice(0, 40)),
					goal: msg.goal,
				});
			} else if (
				type === "voice-answer" &&
				typeof msg.id === "string" &&
				(msg.answer === "yes" || msg.answer === "no")
			) {
				this.cb.onVoiceAnswer?.({ id: msg.id, answer: msg.answer });
			} else if (type === "voice-stop") {
				this.cb.onVoiceStop?.();
			} else if (type === "briefing_item" && typeof msg.item === "object" && msg.item) {
				this.cb.onBriefingItem?.({
					index: Number(msg.index ?? 0),
					total: Number(msg.total ?? 0),
					item: msg.item as Record<string, unknown>,
				});
			} else if (type === "warm") {
				this.cb.onWarm?.({
					ok: msg.ok === true,
					secs: Number(msg.secs ?? 0),
				});
			}
		});
		client.on(RTVIEvent.Error, (err) => {
			const detail =
				typeof err?.data === "object" && err?.data && "error" in err.data
					? String((err.data as { error?: unknown }).error ?? "Voice error")
					: "Voice session error.";
			this.cb.onError?.(detail);
		});
		client.on(RTVIEvent.Disconnected, () => {
			if (this.active) {
				void this.stopInput();
			}
		});
	}

	async stopInput(): Promise<void> {
		this.active = false;
		this.mixer.setMicLevel(0);
		this.cb.onLevel?.(0, this.inputSource);
		this.toolBridge?.dispose();
		this.toolBridge = null;
		const client = this.client;
		const media = this.media;
		this.client = null;
		this.media = null;
		if (client) {
			try {
				await client.disconnect();
			} catch {
				// ignore
			}
		}
		await media?.disconnect().catch(() => {});
		if (this.lastSpeakingEmit) {
			this.lastSpeakingEmit = false;
			this.cb.onSpeakingChange?.(false);
		}
	}

	bargeIn(): void {
		this.media?.interrupt();
		this.mixer.clearDuplexPlayback();
		this.mixer.stopAlerts();
		if (this.lastSpeakingEmit) {
			this.lastSpeakingEmit = false;
			this.cb.onSpeakingChange?.(false);
		}
	}

	resetConversation(): void {
		void this.stopInput();
	}

	dispose(): void {
		this.disposed = true;
		if (this.healthTimer !== null) {
			window.clearTimeout(this.healthTimer);
			this.healthTimer = null;
		}
		void this.stopInput();
	}
}
