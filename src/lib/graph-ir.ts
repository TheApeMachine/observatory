import type { StatusLevel } from "../components/ui/status";

/**
 * Typed port contracts governing live data flow and protocol compatibility
 * across the 3D board, execution runtime, and self-modifying agent tools.
 */
export type PortContract =
	| "llm_provider"
	| "tool_mcp"
	| "prompt_in"
	| "message_out"
	| "data_stream"
	| "geo_stream"
	| "os_graph_control";

export type RuntimeStatus =
	| "idle"
	| "thinking"
	| "retrieving"
	| "streaming"
	| "tool_calling"
	| "mutating_graph"
	| "error"
	| "awaiting_approval";

export type SpecialNodeKind =
	| "world-globe"
	| "local-llm-provider"
	| "http-source"
	| "stream-source"
	| "data-transform"
	| "diff-watcher"
	| "merge-join"
	| "llm-transform"
	| "condition-router"
	| "approval-gate"
	| "file-watcher"
	| "data-store"
	| "app-portal"
	| "module-group"
	| "intel-reader-display"
	| "audio-output"
	| "http-sink"
	| "cron-trigger"
	| "adsb-aviation-stream"
	| "ais-marine-stream"
	| "local-agent-bridge"
	| "os-architect"
	| "coding-agent";

export function isPipelinePrimitiveKind(
	kind?: SpecialNodeKind,
): kind is
	| "http-source"
	| "stream-source"
	| "data-transform"
	| "diff-watcher"
	| "merge-join"
	| "approval-gate"
	| "file-watcher"
	| "data-store"
	| "app-portal"
	| "module-group" {
	return (
		kind === "http-source" ||
		kind === "stream-source" ||
		kind === "data-transform" ||
		kind === "diff-watcher" ||
		kind === "merge-join" ||
		kind === "approval-gate" ||
		kind === "file-watcher" ||
		kind === "data-store" ||
		kind === "app-portal" ||
		kind === "module-group"
	);
}

export interface TypedPortDef {
	id: string;
	name: string;
	note: string;
	contract: PortContract;
	via: string[];
}

export interface NodeRuntimeMetrics {
	throughput?: number;
	latencyMs?: number;
	entityCount?: number;
	tokensPerSec?: number;
}

export interface NodeRuntimeState {
	status: RuntimeStatus;
	metrics: NodeRuntimeMetrics;
	lastEvent?: string;
	lastUpdatedAt?: number;
	error?: string;
}

export type ProviderKind =
	| "openai"
	| "ollama"
	| "lmstudio"
	| "vllm"
	| "llama-cpp"
	| "openai-compat"
	| "local-cli";

export type ApiSchemaKind = "openai-responses" | "chat-completions";

export interface McpToolDescriptor {
	name: string;
	description?: string;
	/** JSON-stringified JSON Schema for strict createServerFn serializability */
	inputSchemaJson?: string;
}

export interface ToolTraceStep {
	callId: string;
	turn: number;
	name: string;
	category: "os_graph" | "external" | "mcp";
	argsJson: string;
	outputPreview: string;
	ok: boolean;
	durationMs: number;
}

export interface AgentChatMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	timestamp: number;
	providerUsed?: string;
	wireProtocol?: string;
	liveModel?: boolean;
	connectionError?: string;
	turns?: number;
	totalTokens?: number;
	toolTrace?: ToolTraceStep[];
}

export interface NodeConfig {
	// AI Provider / Agent config
	providerKind?: ProviderKind;
	apiSchema?: ApiSchemaKind;
	baseUrl?: string;
	model?: string;
	apiKey?: string;
	apiKeyEnvVar?: string;
	reasoningEffort?: "low" | "medium" | "high";
	systemPrompt?: string;
	canMutateGraph?: boolean;
	allowExternalTools?: boolean;
	allowLocalShell?: boolean;
	// MCP Tool Server config
	mcpUrl?: string;
	discoveredTools?: string[];
	discoveredToolSchemas?: McpToolDescriptor[];
	// Composable Pipeline Primitives (HTTP Poller, Data Wrangler, Dataset Store, 3D Holo Display, Audio Sink)
	url?: string;
	httpMethod?: "GET" | "POST";
	httpHeadersJson?: string;
	httpBodyJson?: string;
	parseAs?: "auto" | "json" | "rss" | "text";
	extractPath?: string;
	fieldMapJson?: string;
	filterExpr?: string;
	matchExpr?: string;
	transformCode?: string;
	promptTemplate?: string;
	maxBatchItems?: number;
	dedupeKey?: string;
	maxRecords?: number;
	// Audio / Voice Output Sink config
	speakTemplate?: string;
	announceMode?: "new-only" | "latest";
	cooldownMs?: number;
	maxSpokenItems?: number;
	playChime?: boolean;
	// Generic HTTP Webhook / Action Sink config
	webhookUrl?: string;
	webhookMethod?: "POST" | "PUT" | "PATCH";
	webhookHeadersJson?: string;
	bodyTemplate?: string;
	sendMode?: "new-only" | "latest";
	maxSentItems?: number;
	// Generic Schedule / Cron Pulse Trigger config
	intervalSec?: number;
	enabled?: boolean;
	payloadText?: string;
	triggerLabel?: string;
	// Geospatial / Stream / Display config
	streamSource?: "simulated" | "opensky" | "custom-url";
	streamUrl?: string;
	regionPreset?: "tokyo" | "europe" | "us-west" | "singapore" | "global";
	pollIntervalMs?: number;
	filterRule?: string;
	readerStoryIndex?: number;
	// Reactive Pipelines 2.0 (stream-source, diff-watcher, merge-join, approval-gate, file-watcher)
	streamProtocol?: "sse" | "websocket";
	diffKeyField?: string;
	diffThreshold?: number;
	diffEmitRemoved?: boolean;
	joinMode?: "union" | "inner-join" | "geo-proximity-join";
	joinKeyField?: string;
	joinRadiusKm?: number;
	watchPath?: string;
	watchGlob?: string;
	approvalPrompt?: string;
	// Data-Wired Spatial App Portal (Pillar 5)
	portalArtifactId?: string;
	portalTitle?: string;
	portalHtml?: string;
	portalMode?: "artifact" | "dashboard";
	// Collapsible 3D Module Plinth (Pillar 7)
	moduleCollapsed?: boolean;
	moduleMemberIds?: string[];
	moduleInternalNodes?: GraphNode[];
	moduleInternalEdges?: GraphEdge[];
	moduleBoundaryEdges?: Array<{
		edge: GraphEdge;
		side: "in" | "out";
		origNodeId: string;
	}>;
	moduleBoundarySummary?: string;
	// Globe focus
	focusLat?: number;
	focusLng?: number;
	focusLabel?: string;
	[key: string]: unknown;
}

export interface GraphNode {
	id: string;
	componentId: string;
	specialKind?: SpecialNodeKind;
	agentPresetId?: string;
	label: string;
	category: string;
	grid: [number, number];
	turn: number;
	typeIndex: number;
	stateIndex: number;
	region: { label: string; lng: number; lat: number };
	config: NodeConfig;
	runtimeState: NodeRuntimeState;
	/** True when proposed by an Architect Agent in Blueprint/Approval mode */
	isGhost?: boolean;
}

export interface GraphEdge {
	id: string;
	fromNode: string;
	fromPort: number;
	toNode: string;
	toPort: number;
	protocol: string;
	contract: PortContract;
	isGhost?: boolean;
	packetsPerSec?: number;
	lastPulseAt?: number;
}

export interface GhostProposal {
	id: string;
	proposerNodeId: string;
	proposerLabel: string;
	summary: string;
	nodes: GraphNode[];
	edges: GraphEdge[];
	createdAt: number;
}

export interface ConstructionBeamEvent {
	id: string;
	fromNodeId: string;
	targetGrid: [number, number];
	color: string;
	createdAt: number;
}

export interface UplinkBeamEvent {
	id: string;
	nodeId: string;
	color: string;
	label: string;
	createdAt: number;
}

export interface AgentSpeechBubble {
	nodeId: string;
	agentLabel: string;
	headline: string;
	body?: string;
	kind: "thinking" | "uplink" | "building" | "speech" | "error";
	liveModel?: boolean;
	wireProtocol?: string;
	turns?: number;
	toolCount?: number;
	mutationCount?: number;
	updatedAt: number;
}

export interface DirectorBeat {
	kind:
		| "thinking"
		| "external_uplink"
		| "mcp_call"
		| "building"
		| "complete"
		| "error";
	agentId: string;
	agentLabel: string;
	providerId?: string;
	targetGrid?: [number, number];
	turn: number;
	headline: string;
	detail?: string;
}

/**
 * Formats arbitrarily long local MLX / HuggingFace / Ollama model slugs
 * cleanly for compact spatial HUD pills while preserving full ID in tooltips.
 */
export function shortModelName(model: string | undefined, maxLen = 22): string {
	const raw = (model ?? "").trim();
	if (!raw) return "model";
	const tail = raw.includes("/") ? (raw.split("/").pop() ?? raw) : raw;
	if (tail.length <= maxLen) return tail;
	return `${tail.slice(0, maxLen - 1)}…`;
}

export type OsTaskKind = "user_goal" | "self_heal" | "idle_daemon";
export type OsTaskPriority = "high" | "normal" | "background";
export type OsTaskStatus =
	| "queued"
	| "running"
	| "completed"
	| "failed"
	| "paused";

export type CodingMissionTier = "artifact" | "mcp_tool" | "self_evolution";

export type CodingMissionPhase =
	| "queued"
	| "coding"
	| "verifying"
	| "awaiting_clean_tree"
	| "awaiting_canary"
	| "completed"
	| "failed"
	| "cancelled"
	| "rolled_back";

export interface CodingMissionSummary {
	id: string;
	tier: CodingMissionTier;
	title: string;
	specification: string;
	phase: CodingMissionPhase;
	turn: number;
	files: string[];
	logs: string[];
	diffStats?: { added: number; removed: number; files: string[] };
	stages?: Record<string, string>;
	branch?: string;
	commitHash?: string;
	preMergeRef?: string;
	artifactDir?: string;
	previewUrl?: string;
	mcpUrl?: string;
	summary?: string;
	error?: string;
	createdAt: number;
	updatedAt: number;
}

export interface ManagedMcpToolInfo {
	id: string;
	slug: string;
	label: string;
	dir: string;
	port: number;
	mcpUrl: string;
	status: string;
	tools: Array<{
		name: string;
		description?: string;
		inputSchema?: Record<string, unknown>;
	}>;
	createdAt: number;
}

export interface GitRollbackPoint {
	ref: string;
	commitHash: string;
	createdAt: string;
	title: string;
	status?: string;
	missionId?: string;
}

export interface TaskReplayEvent {
	at: number;
	kind: "beam" | "uplink" | "delegate" | "pulse" | "speech";
	fromId?: string;
	toId?: string;
	edgeId?: string;
	color?: string;
	label?: string;
}

export interface ExecutionLatencySpan {
	id: string;
	label: string;
	nodeId?: string;
	kind: "agent_turn" | "tool" | "voice_vad" | "voice_asr" | "voice_llm" | "voice_tts";
	startedAt: number;
	durationMs: number;
	tokensPerSec?: number;
	ok?: boolean;
}

export interface PendingApprovalItem {
	id: string;
	sourceKind: "approval-gate" | "ghost-proposal";
	nodeId?: string;
	nodeLabel?: string;
	title: string;
	summary: string;
	payloadJson?: string;
	createdAt: number;
}

export interface EdgePacketRecord {
	id: string;
	edgeId: string;
	at: number;
	contract: PortContract;
	summary: string;
	payload: Record<string, unknown>;
}

export interface CouncilTurn {
	agentId: string;
	agentLabel: string;
	role: string;
	text: string;
	voicePreset?: string;
	pan: number;
	at: number;
}

export interface OsTask {
	id: string;
	title: string;
	goal: string;
	kind: OsTaskKind;
	priority: OsTaskPriority;
	status: OsTaskStatus;
	assignedAgentId: string;
	assignedAgentLabel: string;
	recurring?: boolean;
	cycleCount: number;
	createdAt: number;
	startedAt?: number;
	completedAt?: number;
	summary?: string;
	providerUsed?: string;
	liveModel?: boolean;
	toolCount?: number;
	mutationCount?: number;
	/** Optional target node ID when this task is repairing a faulty node */
	incidentFingerprint?: string;
	targetNodeId?: string;
	/** Whether the OS should speak the summary aloud upon completion */
	speakReply?: boolean;
	/** Chaining loop guard (maxHops = 4) */
	hopDepth?: number;
	parentTaskId?: string;
	/** Recorded visual replay timeline for 2x DVR playback */
	replayEvents?: TaskReplayEvent[];
	/** Execution telemetry spans for the Flamegraph drawer */
	latencySpans?: ExecutionLatencySpan[];
}

export interface ScheduledTaskSpec {
	title: string;
	goal: string;
	priority: OsTaskPriority;
	assignedAgentId?: string;
	recurring?: boolean;
}

export interface WorldIntelItem {
	id: string;
	title: string;
	summary: string;
	source: string;
	/** Open-ended record category tag (e.g. "news", "company", "repo", "paper", "seismic", "market", "api") */
	category: string;
	url?: string;
	lat?: number;
	lng?: number;
	regionLabel?: string;
	timestamp: number;
	agentLabel?: string;
	taskId?: string;
}

export interface HttpSinkDeliveryRecord {
	at: number;
	ok: boolean;
	status: number;
	latencyMs: number;
	title: string;
	error?: string;
}

export interface NodeOutputSnapshot {
	nodeId: string;
	label: string;
	kind: string;
	status: RuntimeStatus;
	itemCount: number;
	sampleItems: Array<{
		title: string;
		summary: string;
		source: string;
		category: string;
		url?: string;
		lat?: number;
		lng?: number;
	}>;
	rawPreview?: string;
	httpStatus?: number;
	detectedFormat?: string;
	upstreamItemCount?: number;
	upstreamSampleKeys?: string[];
	configSummary?: string;
	wiredInputs?: string[];
	wiredOutputs?: string[];
	error?: string;
	warning?: string;
	updatedAt?: number;
}

export type OsIncidentSeverity = "error" | "warning";
export type OsIncidentSource = "pipeline" | "topology" | "tool" | "runtime";
export type OsIncidentStatus = "open" | "healing" | "resolved" | "suppressed";

export interface OsIncident {
	id: string;
	fingerprint: string;
	severity: OsIncidentSeverity;
	source: OsIncidentSource;
	nodeId?: string;
	nodeLabel?: string;
	title: string;
	message: string;
	hint: string;
	configSummary?: string;
	upstreamSampleKeys?: string[];
	status: OsIncidentStatus;
	firstSeenAt: number;
	lastSeenAt: number;
	healAttempts: number;
	maxHealAttempts: number;
	lastHealAt?: number;
	lastAttemptSummary?: string;
	resolvedAt?: number;
}

export interface OsRuntimeErrorRecord {
	id: string;
	source: "runtime" | "tool";
	message: string;
	detail?: string;
	nodeId?: string;
	timestamp: number;
}

export interface OsMemoryEntry {
	id: string;
	key: string;
	value: string;
	category: "fact" | "preference" | "watch" | "finding";
	sourceAgent?: string;
	updatedAt: number;
	tags?: string[];
	links?: string[];
	embedding?: number[];
	importance?: number;
	hitCount?: number;
	originTaskId?: string;
}

export interface TimeMachineCheckpoint {
	id: string;
	at: number;
	label: string;
	cause: string;
	nodes: GraphNode[];
	edges: GraphEdge[];
	memoriesSummary: string;
	activeIncidentCount: number;
}

export interface DelegationBeamEvent {
	id: string;
	fromNodeId: string;
	toNodeId: string;
	label: string;
	createdAt: number;
}

export interface VoiceSettings {
	voiceName?: string;
	rate: number;
	voiceThinking?: boolean;
	voiceToolsEnabled?: boolean;
	thinkingBudget?: number;
	ttsEndpoint?: string;
	ttsModel?: string;
	ttsVoice?: string;
	ttsApiKey?: string;
}

/** Pillar 1: Conversational Crystallization (Vapor -> Liquid -> Solid). */
export type ShardStage = "vapor" | "liquid" | "solid";

export interface IdeaShard {
	id: string;
	title: string;
	summary: string;
	stage: ShardStage;
	confidence: number;
	goal?: string;
	evidence?: string[];
	portalHtml?: string;
	threadId?: string;
	createdAt: number;
	updatedAt: number;
}

/** Pillar 3: Living Thread & Curiosity Graph bridging conversations across days. */
export type ThreadLifecycle =
	| "spark"
	| "exploring"
	| "active"
	| "waiting_on_you"
	| "dormant";

export interface CuriosityThread {
	id: string;
	title: string;
	summary: string;
	lifecycle: ThreadLifecycle;
	tags: string[];
	memoryIds: string[];
	shardIds: string[];
	nextQuestion?: string;
	createdAt: number;
	lastTouchedAt: number;
}

/** Pillar 2: Spatial Deixis ("Look, Point & Talk"). */
export interface SpatialAttentionContext {
	hoveredNodeId?: string | null;
	hoveredNodeLabel?: string | null;
	selectedNodeId?: string | null;
	selectedNodeLabel?: string | null;
	cameraCenterNodes: Array<{
		id: string;
		label: string;
		status: string;
		kind: string;
	}>;
	recentlyTouchedIds: string[];
	activePortalId?: string | null;
	activePortalTitle?: string | null;
	g2SelectedNode?: string | null;
	activePlateName?: string;
}

/** Pillar 5: Multi-Table Workspaces ("Holographic Plates"). */
export interface HolographicPlate {
	id: string;
	name: string;
	description?: string;
	nodes: GraphNode[];
	edges: GraphEdge[];
	ideaShards?: IdeaShard[];
	savedAt: number;
}

/** Leap 2: Counterfactual "Holodeck" Scenarios (Parallel Future Simulation). */
export interface HolodeckTimelineNode {
	label: string;
	status: "ok" | "warn" | "crit";
	note: string;
}

export interface HolodeckTimeline {
	id: string;
	name: string;
	kind: "baseline" | "optimistic" | "adversarial";
	summary: string;
	stressScore: number; // 0 (calm) .. 1 (breaking)
	nodes: HolodeckTimelineNode[];
}

export interface HolodeckSimulation {
	id: string;
	question: string;
	active: boolean;
	variables: Record<string, string>;
	timelines: HolodeckTimeline[];
	updatedAt: number;
}

/** Leap 3: Epistemic Observatory (Claim Constellations, Contradictions & Unknown Pedestals). */
export interface EpistemicClaim {
	id: string;
	statement: string;
	source: string;
	confidence: number;
	status: "verified" | "contested" | "unknown";
	contradictsIds?: string[];
	/** Optional link to a ForecastHypothesis when this claim/pedestal tracks a forecast signal */
	hypothesisId?: string;
	createdAt: number;
	updatedAt: number;
}

/** Autonomous Indications & Warnings (I&W) / Superforecasting Engine. */
export type ForecastHorizon = "24-72h" | "1-2w" | "30d";

export type ForecastDomain =
	| "geophysical"
	| "space"
	| "weather"
	| "logistics"
	| "cyber"
	| "science"
	| "economic"
	| "regulatory"
	| "geopolitical"
	| "market"
	| "osint";

export interface ForecastEvidence {
	id: string;
	summary: string;
	direction: "supporting" | "contradicting";
	domain: ForecastDomain;
	sourceName: string;
	sourceUrl?: string;
	/** Normalized cluster identifier so syndicated copies of one wire story count as 1 source */
	sourceClusterId: string;
	/** Optional ID of the live 3D pipeline node that observed this signal */
	sourceNodeId?: string;
	/** Optional log-odds weight hint (0.05..0.8) */
	weight?: number;
	/** Optional semantic embedding vector for cross-source echo detection */
	embedding?: number[];
	/** ID of an earlier evidence entry if flagged as a suspected syndicated echo */
	suspectedEchoOf?: string;
	observedAt: number;
}

export interface ForecastIndicatorTripwire {
	id: string;
	sourceNodeId: string;
	matchExpr: string;
	logOddsShift: number;
	label?: string;
	firedAt?: number;
	cooldownMs?: number;
}

export interface ForecastResolutionSpec {
	sourceNodeId?: string;
	url?: string;
	extractPath?: string;
	matchExpr: string;
	invert?: boolean;
}

export interface ForecastCausalLink {
	targetId: string;
	direction: "amplifies" | "inhibits";
	strength: number; // 0.1..1
}

export interface ForecastAgentEstimate {
	agentId: string;
	agentLabel: string;
	p: number; // 0.01..0.99
	rationale: string;
	updatedAt: number;
}

export interface ForecastProbabilityPoint {
	p: number; // 0.01..0.99
	delta: number;
	at: number;
	reason: string;
	agentLabel?: string;
	wardenCritique?: string;
	marketBenchmarkP?: number;
}

export interface MarketBenchmarkSnapshot {
	source: "polymarket" | "metaculus" | "manifold" | "other";
	marketId: string;
	marketUrl?: string;
	p: number; // 0.01..0.99
	observatoryP: number;
	capturedAt: number;
}

export type ForecastStatus = "active" | "resolved" | "voided";

export interface ForecastHypothesis {
	id: string;
	question: string;
	horizon: ForecastHorizon;
	status: ForecastStatus;
	baseRate: number; // 0.01..0.99
	probability: number; // 0.01..0.99
	calibratedProbability?: number; // 0.01..0.99 after empirical domain shrinkage
	probabilityHistory: ForecastProbabilityPoint[];
	createdAt: number;
	updatedAt: number;
	resolvesAt: number;
	resolutionUrl?: string;
	resolutionRule: string;
	/** Optional deterministic auto-resolution oracle spec */
	resolutionSpec?: ForecastResolutionSpec;
	/** Pre-registered I&W sensor tripwires evaluated deterministically on pipeline ticks */
	indicators?: ForecastIndicatorTripwire[];
	/** Cross-hypothesis causal web links */
	linkedForecasts?: ForecastCausalLink[];
	/** Independent blind estimates from Pathfinder / Warden / specialists */
	agentEstimates?: Record<string, ForecastAgentEstimate>;
	/** Human pilot's own gut probability for the Pilot vs. Observatory vs. Market duel */
	pilotEstimate?: { p: number; updatedAt: number; note?: string };
	falsificationTrigger?: string;
	wardenCounterCase?: string;
	/** Signals that would confirm or falsify this hypothesis; surfaced as hollow unknown pedestals */
	missingSignals?: string[];
	evidence: ForecastEvidence[];
	independentSourceCount: number;
	independentDomains: ForecastDomain[];
	marketBenchmarks?: MarketBenchmarkSnapshot[];
	region?: { label: string; lat: number; lng: number };
	outcome?: 0 | 1;
	resolvedAt?: number;
	brierScore?: number;
	timeWeightedBrier?: number;
	baseRateBrier?: number;
	postMortem?: string;
}

export interface ForecastCalibrationStats {
	resolvedCount: number;
	activeCount: number;
	meanBrier: number | null;
	meanTimeWeightedBrier: number | null;
	meanBaseRateBrier: number | null;
	/** Brier Skill Score: 1 - (meanBrier / meanBaseRateBrier). > 0 beats naive base rates. */
	brierSkillScore: number | null;
	wellCalibratedCount: number;
	overconfidentCount: number;
	marketLeadWins: number;
	marketLeadTotal: number;
	domainShrinkage: Record<
		string,
		{
			alpha: number;
			count: number;
			meanPredicted: number;
			empiricalHitRate: number;
		}
	>;
	agentLeaderboard: Array<{
		agentId: string;
		agentLabel: string;
		resolvedCount: number;
		meanBrier: number;
	}>;
	pilotMeanBrier: number | null;
	pilotResolvedCount: number;
}

/** Leap 4: Anti-Sycophantic Cognitive Mirrors & Swappable Lenses. */
export type CognitiveLens =
	| "default"
	| "security_auditor"
	| "dieter_rams"
	| "skeptical_investor"
	| "systems_architect"
	| "socratic_rubber_duck";

/** Leap 6: Self-Evolving Ergonomics (Pilot Cadence & Invisible Micro-Tool Synthesis). */
export interface PilotFrictionPattern {
	slug: string;
	label: string;
	count: number;
	lastSeenAt: number;
	samplePrompts: string[];
	synthesizedPortalId?: string;
}

export interface PilotErgonomicsProfile {
	frictionPatterns: PilotFrictionPattern[];
	bargeInCount: number;
	morningReelSkips: number;
	deepBrainstormTurns: number;
	eclipseSessions: number;
	preferredVerbosity: "terse" | "balanced" | "expansive";
	proactivity: "quiet" | "balanced" | "proactive";
	humorLevel: number; // 0..1
	updatedAt: number;
}

/**
 * Strips noisy Markdown syntax (`**`, `###`, backticks) into clean, cinematic prose
 * for in-world 3D speech bubbles.
 */
export function toCleanSpeechText(raw: string, maxChars = 240): string {
	const cleaned = raw
		.replace(/```[\s\S]*?```/g, "")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/^\s*[-*•]\s+/gm, "· ")
		.replace(/\s+/g, " ")
		.trim();
	if (cleaned.length <= maxChars) return cleaned;
	return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Prepares natural spoken prose for TTS (removes URLs, markdown, and bracket tags
 * so the voice assistant speaks smoothly without reading syntax aloud).
 */
export function toSpokenText(raw: string, maxChars = 420): string {
	const cleaned = raw
		.replace(/```[\s\S]*?```/g, "")
		.replace(/https?:\/\/\S+/g, "")
		.replace(/\[[^\]]*\]/g, "")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/[·•|]/g, ", ")
		.replace(/\s+/g, " ")
		.trim();
	if (cleaned.length <= maxChars) return cleaned;
	const cut = cleaned.slice(0, maxChars);
	const lastDot = Math.max(
		cut.lastIndexOf(". "),
		cut.lastIndexOf("! "),
		cut.lastIndexOf("? "),
	);
	return lastDot > 80 ? cut.slice(0, lastDot + 1) : `${cut.trimEnd()}.`;
}

export type JsonPrimitive = string | number | boolean | null;

export interface GeoEntity {
	id: string;
	sourceNodeId: string;
	lat: number;
	lng: number;
	altitude?: number;
	heading?: number;
	speed?: number;
	category:
		| "aircraft"
		| "vessel"
		| "satellite"
		| "sensor"
		| "event"
		| "agent"
		| string;
	label?: string;
	timestamp: number;
	metadata?: Record<string, JsonPrimitive>;
	trail?: [number, number][];
}

export interface GeoAlert {
	id: string;
	sourceNodeId: string;
	entityId?: string;
	lat: number;
	lng: number;
	severity: "info" | "warn" | "crit";
	title: string;
	detail: string;
	timestamp: number;
}

export interface SpecialNodeSpec {
	id: SpecialNodeKind;
	name: string;
	category: string;
	summary: string;
	fallbackComponentId: string;
	swatch: string;
	accent: string;
	inputs: TypedPortDef[];
	outputs: TypedPortDef[];
	defaultConfig: NodeConfig;
}

export const REGION_PRESETS: Record<
	NonNullable<NodeConfig["regionPreset"]>,
	{ label: string; lat: number; lng: number; zoom: number }
> = {
	tokyo: { label: "Tokyo Bay · JP", lat: 35.62, lng: 139.84, zoom: 7.4 },
	europe: { label: "North Sea · EU", lat: 52.1, lng: 4.5, zoom: 5.8 },
	"us-west": {
		label: "San Francisco Bay · US",
		lat: 37.75,
		lng: -122.42,
		zoom: 7.2,
	},
	singapore: {
		label: "Singapore Strait · SG",
		lat: 1.28,
		lng: 103.85,
		zoom: 8.1,
	},
	global: { label: "Orbital Global", lat: 24.0, lng: 15.0, zoom: 2.2 },
};

export const SPECIAL_NODES: Record<SpecialNodeKind, SpecialNodeSpec> = {
	"world-globe": {
		id: "world-globe",
		name: "3D World Globe",
		category: "Geospatial & World",
		summary:
			"Live holographic 3D orbital globe accepting streaming geospatial entities & alerts. Click to dive seamlessly into Mapbox GL 3D.",
		fallbackComponentId: "cdn",
		swatch: "#1FC8B8",
		accent: "#52F2E2",
		inputs: [
			{
				id: "geo_stream",
				name: "GeoStream",
				note: "Live aircraft, vessels, sensors, or any geolocated JSON.",
				contract: "geo_stream",
				via: ["websocket", "sse", "https"],
			},
			{
				id: "alerts",
				name: "Alerts",
				note: "Anomaly rings and tactical alerts projected onto the globe.",
				contract: "data_stream",
				via: ["otlp", "sse", "https"],
			},
			{
				id: "camera_focus",
				name: "CameraFocus",
				note: "Region or coordinate focus directives.",
				contract: "prompt_in",
				via: ["mcp", "https"],
			},
		],
		outputs: [
			{
				id: "selected_entity",
				name: "SelectedEntity",
				note: "Emits live telemetry when a user clicks an aircraft, ship, or event.",
				contract: "geo_stream",
				via: ["mcp", "websocket", "https"],
			},
			{
				id: "region_events",
				name: "RegionEvents",
				note: "Sector boundary entries and geofence triggers.",
				contract: "data_stream",
				via: ["sse", "kafka"],
			},
		],
		defaultConfig: {
			regionPreset: "tokyo",
			focusLat: 35.62,
			focusLng: 139.84,
			focusLabel: "Tokyo Bay · JP",
		},
	},
	"local-llm-provider": {
		id: "local-llm-provider",
		name: "AI Model · Responses API",
		category: "Local AI & Providers",
		summary:
			"Connects agents to real local or cloud models (Ollama, LM Studio, vLLM, llama.cpp, OpenAI) via the OpenAI Responses API (/v1/responses) with multi-turn tool calling.",
		fallbackComponentId: "llm-inference-server",
		swatch: "#8B5CF6",
		accent: "#C8F150",
		inputs: [
			{
				id: "inference_req",
				name: "Responses Req",
				note: "Multi-turn OpenAI Responses API tool-calling requests from connected agents.",
				contract: "prompt_in",
				via: ["openai", "https", "grpc"],
			},
		],
		outputs: [
			{
				id: "llm_cap",
				name: "LLM Capability",
				note: "Supplies live Responses API inference & function calling to wired agents.",
				contract: "llm_provider",
				via: ["openai", "https"],
			},
			{
				id: "token_stream",
				name: "Token Stream",
				note: "Live completion outputs, tool traces, and token usage metrics.",
				contract: "message_out",
				via: ["sse", "openai"],
			},
		],
		defaultConfig: {
			providerKind: "ollama",
			apiSchema: "openai-responses",
			baseUrl: "http://localhost:11434/v1",
			model: "qwen2.5:7b",
		},
	},
	"adsb-aviation-stream": {
		id: "adsb-aviation-stream",
		name: "ADS-B Aviation Stream",
		category: "Geospatial & World",
		summary:
			"Streams real-time aircraft transponders (OpenSky Network live or realistic regional ADS-B simulation) with heading, altitude, and trails.",
		fallbackComponentId: "dns-resolver",
		swatch: "#38BDF8",
		accent: "#BAE6FD",
		inputs: [
			{
				id: "region_filter",
				name: "Region Filter",
				note: "Bounding sector or callsign filter.",
				contract: "prompt_in",
				via: ["https", "mcp"],
			},
		],
		outputs: [
			{
				id: "aircraft_feed",
				name: "Aircraft GeoStream",
				note: "Canonical GeoEntity aircraft tracks with heading & speed.",
				contract: "geo_stream",
				via: ["websocket", "sse"],
			},
		],
		defaultConfig: {
			streamSource: "simulated",
			regionPreset: "tokyo",
			pollIntervalMs: 1200,
			filterRule: "ALL AIRCRAFT",
		},
	},
	"ais-marine-stream": {
		id: "ais-marine-stream",
		name: "AIS Marine Stream",
		category: "Geospatial & World",
		summary:
			"Streams live maritime vessels (cargo, tankers, coast guard, ferries) with dead-reckoned courses and breadcrumb wakes.",
		fallbackComponentId: "iot-device",
		swatch: "#2DD4BF",
		accent: "#99F6E4",
		inputs: [
			{
				id: "sector_filter",
				name: "Sector Filter",
				note: "Shipping lane or vessel class filter.",
				contract: "prompt_in",
				via: ["https", "mcp"],
			},
		],
		outputs: [
			{
				id: "vessel_feed",
				name: "Vessel GeoStream",
				note: "Canonical GeoEntity marine tracks.",
				contract: "geo_stream",
				via: ["websocket", "sse"],
			},
		],
		defaultConfig: {
			streamSource: "simulated",
			regionPreset: "tokyo",
			pollIntervalMs: 1400,
			filterRule: "ALL VESSELS",
		},
	},
	"local-agent-bridge": {
		id: "local-agent-bridge",
		name: "Local Agent Bridge",
		category: "Local AI & Providers",
		summary:
			"Bridges a local coding/research agent daemon or MCP host directly onto the 3D board as a live callable actor.",
		fallbackComponentId: "tool-server",
		swatch: "#F59E0B",
		accent: "#FDE68A",
		inputs: [
			{
				id: "task_in",
				name: "Task Directive",
				note: "Dispatches tasks to a local HTTP/MCP agent runtime.",
				contract: "prompt_in",
				via: ["mcp", "https"],
			},
		],
		outputs: [
			{
				id: "tool_cap",
				name: "MCP / Agent Tools",
				note: "Exposes discovered local tools to connected agents.",
				contract: "tool_mcp",
				via: ["mcp", "https"],
			},
			{
				id: "result_out",
				name: "Agent Output",
				note: "Structured responses and file/command results.",
				contract: "message_out",
				via: ["sse", "mcp"],
			},
		],
		defaultConfig: {
			providerKind: "local-cli",
			mcpUrl: "http://localhost:3100/mcp",
			discoveredTools: ["workspace_search", "run_analysis", "fetch_context"],
		},
	},
	"os-architect": {
		id: "os-architect",
		name: "Graph Builder Sub-Agent",
		category: "3D Robot Agents",
		summary:
			"Privileged meta-agent equipped with observatory_os graph mutation tools to design, spawn, wire, and extend the 3D OS live.",
		fallbackComponentId: "agent-orchestrator",
		swatch: "#FF7A45",
		accent: "#FFC845",
		inputs: [
			{
				id: "prompt_in",
				name: "OS Directive",
				note: "Natural-language instructions from Cmd+K or upstream agents.",
				contract: "prompt_in",
				via: ["openai", "https"],
			},
			{
				id: "llm_in",
				name: "LLM Provider",
				note: "Local or remote LLM capability.",
				contract: "llm_provider",
				via: ["openai", "https"],
			},
			{
				id: "tool_in",
				name: "MCP Tools",
				note: "External tool servers and telemetry feedback.",
				contract: "tool_mcp",
				via: ["mcp", "https"],
			},
		],
		outputs: [
			{
				id: "os_control",
				name: "OS Graph Control",
				note: "Mutates nodes, cables, and configs directly on the 3D board.",
				contract: "os_graph_control",
				via: ["mcp", "grpc"],
			},
			{
				id: "dispatch_out",
				name: "Agent Dispatch",
				note: "Delegates tasks to spawned specialist agents.",
				contract: "message_out",
				via: ["openai", "sse"],
			},
		],
		defaultConfig: {
			canMutateGraph: true,
			allowExternalTools: true,
			allowLocalShell: false,
			systemPrompt:
				"You are Biscuit, a specialized Graph Builder Sub-Agent delegated by OBSERVATORY OS · MASTER CORE inside a general-purpose 3D Spatial Agentic OS where the 3D NODE GRAPH IS THE SYSTEM ITSELF. Execute graph-construction, discovery, and wiring sub-tasks assigned by the Master OS: use ext_web_search (DuckDuckGo), ext_browse_page, and ext_http_fetch to discover and verify real public APIs, RSS/Atom feeds, or GeoJSON endpoints, then COMPOSE AND WIRE GENERIC 3D PIPELINE NODES (or call os_list_blueprints + os_apply_blueprint with a patternId like 'http-ai-display', 'http-to-store-display', 'cron-poll-branch-notify', or a saved blueprintJson, setting reuseExistingDisplay=true and connectToGlobe=true when applicable): cron-trigger -> http-source -> data-transform -> llm-transform (AI Wrangler) -> condition-router -> data-store -> intel-reader-display, world-globe, audio-output, and/or http-sink. Dry-run transforms and condition matchExpr rules with os_test_transform before wiring, capture reusable pipelines with os_export_blueprint + os_remember, and always verify live flow with os_inspect_node_output.",
		},
	},
	"http-source": {
		id: "http-source",
		name: "HTTP / Feed Poller",
		category: "Composable Pipelines",
		summary:
			"Universal live ingestion node. Fetches any public HTTP/HTTPS JSON API, GeoJSON, RSS/Atom XML feed, or text endpoint on a schedule and emits raw payloads down 3D cables.",
		fallbackComponentId: "api-gateway",
		swatch: "#38BDF8",
		accent: "#7DD3FC",
		inputs: [
			{
				id: "trigger_in",
				name: "Trigger / Params",
				note: "Optional trigger or dynamic parameter input.",
				contract: "prompt_in",
				via: ["https", "mcp"],
			},
		],
		outputs: [
			{
				id: "raw_out",
				name: "Raw Payload",
				note: "Parsed JSON, GeoJSON, RSS/Atom items, or text sent to Data Wranglers or Displays.",
				contract: "data_stream",
				via: ["https", "sse", "kafka"],
			},
			{
				id: "geo_out",
				name: "Geo Feed",
				note: "Auto-extracted geolocated records (lat/lng) if wired directly to a 3D World Globe.",
				contract: "geo_stream",
				via: ["websocket", "sse", "https"],
			},
		],
		defaultConfig: {
			url: "",
			httpMethod: "GET",
			parseAs: "auto",
			pollIntervalMs: 45000,
		},
	},
	"data-transform": {
		id: "data-transform",
		name: "Data Wrangler",
		category: "Composable Pipelines",
		summary:
			"Programmable data-wrangling node. Extracts nested arrays (extractPath), filters rows (filterExpr), maps fields (fieldMapJson), or runs sandboxed JS (transformCode) to turn ANY raw API into clean structured records & Geo points.",
		fallbackComponentId: "stream-processor",
		swatch: "#A855F7",
		accent: "#E879F9",
		inputs: [
			{
				id: "raw_in",
				name: "Raw Stream",
				note: "Accepts raw JSON/XML/array payloads from HTTP Pollers or upstream transforms.",
				contract: "data_stream",
				via: ["https", "sse", "kafka"],
			},
		],
		outputs: [
			{
				id: "records_out",
				name: "Structured Records",
				note: "Normalized { title, summary, source, category, url, lat, lng } records for 3D Holo Displays, Dataset Stores, or Agents.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
			{
				id: "geo_out",
				name: "Geo Points",
				note: "Any wrangled records containing lat/lng coordinates routed straight to the 3D World Globe.",
				contract: "geo_stream",
				via: ["websocket", "sse", "https"],
			},
		],
		defaultConfig: {
			extractPath: "",
			filterExpr: "",
			fieldMapJson: "",
			transformCode: "",
		},
	},
	"condition-router": {
		id: "condition-router",
		name: "Condition Router",
		category: "Composable Pipelines",
		summary:
			"Generic branching node. Evaluates matchExpr (keyword or 'field>=value' / 'category=seismic') on each incoming record and routes matches to output 0 (Matched) and non-matches to output 1 (Else).",
		fallbackComponentId: "load-balancer",
		swatch: "#14B8A6",
		accent: "#5EEAD4",
		inputs: [
			{
				id: "records_in",
				name: "Records In",
				note: "Incoming structured records to evaluate and branch.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		outputs: [
			{
				id: "matched_out",
				name: "Matched",
				note: "Records satisfying matchExpr (e.g. high-priority alerts -> audio/webhook).",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
			{
				id: "else_out",
				name: "Else",
				note: "Remaining records (e.g. quiet logging -> store/display).",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		defaultConfig: {
			matchExpr: "",
		},
	},
	"llm-transform": {
		id: "llm-transform",
		name: "AI Wrangler",
		category: "Composable Pipelines",
		summary:
			"Generic LLM processing node. Pipes incoming records through the wired/primary AI Model using promptTemplate to summarize, classify, score, filter, or infer lat/lng coordinates — outputting clean JSON records downstream.",
		fallbackComponentId: "ai-gateway",
		swatch: "#EC4899",
		accent: "#F9A8D4",
		inputs: [
			{
				id: "records_in",
				name: "Records In",
				note: "Incoming structured records to enrich/classify with the LLM.",
				contract: "data_stream",
				via: ["sse", "https", "openai"],
			},
			{
				id: "llm_in",
				name: "LLM Provider",
				note: "Optional direct link to an AI Model provider (falls back to primary LLM).",
				contract: "llm_provider",
				via: ["openai", "https"],
			},
		],
		outputs: [
			{
				id: "records_out",
				name: "AI Records",
				note: "LLM-transformed structured records for routers, stores, screens, audio, webhooks, or globes.",
				contract: "data_stream",
				via: ["sse", "https", "openai"],
			},
		],
		defaultConfig: {
			promptTemplate:
				"Summarize each record in one crisp sentence and assign a short lowercase category tag. Return ONLY a JSON array of objects keeping {title, summary, source, category, url, lat, lng}.",
			maxBatchItems: 5,
		},
	},
	"data-store": {
		id: "data-store",
		name: "Dataset Store",
		category: "Composable Pipelines",
		summary:
			"Persistent accumulation & deduplication store. Collects incoming pipeline records over time (companies, articles, filings, events) and exposes the growing dataset downstream.",
		fallbackComponentId: "vector-db",
		swatch: "#F59E0B",
		accent: "#FDE68A",
		inputs: [
			{
				id: "records_in",
				name: "Records In",
				note: "Incoming structured records to deduplicate and retain.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		outputs: [
			{
				id: "dataset_out",
				name: "Stored Dataset",
				note: "Deduplicated historical record stream routed to 3D Holo Displays, Globes, or AI Agents.",
				contract: "data_stream",
				via: ["sse", "https", "mcp"],
			},
		],
		defaultConfig: {
			dedupeKey: "title",
			maxRecords: 60,
		},
	},
	"intel-reader-display": {
		id: "intel-reader-display",
		name: "3D Holo Display",
		category: "Composable Pipelines",
		summary:
			"Universal physical 3D holographic reader screen standing on the board. Wire any HTTP Poller, Data Wrangler, or Dataset Store into it to display live records (news, companies, repos, filings, papers, alerts) right in 3D space.",
		fallbackComponentId: "web-client",
		swatch: "#6366F1",
		accent: "#38BDF8",
		inputs: [
			{
				id: "data_in",
				name: "Data Stream",
				note: "Accepts any structured records to display live in 3D space.",
				contract: "data_stream",
				via: ["sse", "https", "kafka", "otlp"],
			},
			{
				id: "geo_in",
				name: "Geo Stream",
				note: "Accepts geolocated event feeds for card display & Globe linking.",
				contract: "geo_stream",
				via: ["websocket", "sse", "https"],
			},
		],
		outputs: [
			{
				id: "item_out",
				name: "Active Record",
				note: "Emits the currently displayed record to downstream AI Agents or the 3D World Globe.",
				contract: "message_out",
				via: ["sse", "mcp", "https"],
			},
		],
		defaultConfig: {
			readerStoryIndex: 0,
		},
	},
	"audio-output": {
		id: "audio-output",
		name: "Audio / Voice Sink",
		category: "Composable Pipelines",
		summary:
			"Universal voice & sound output node. Wire any HTTP Poller, Data Wrangler, Dataset Store, or Agent into it to speak incoming records aloud via Web Speech / Neural TTS using speakTemplate (e.g. '{title}. {summary}') with configurable chime and cooldown.",
		fallbackComponentId: "alert-manager",
		swatch: "#10B981",
		accent: "#6EE7B7",
		inputs: [
			{
				id: "audio_in",
				name: "Records / Text In",
				note: "Accepts structured records, alerts, or messages to announce aloud.",
				contract: "data_stream",
				via: ["sse", "https", "mcp", "otlp"],
			},
			{
				id: "geo_in",
				name: "Geo Alerts In",
				note: "Optional geolocated alert stream to vocalize.",
				contract: "geo_stream",
				via: ["websocket", "sse", "https"],
			},
		],
		outputs: [
			{
				id: "spoken_out",
				name: "Spoken Log",
				note: "Passes announced records downstream (e.g. to a Dataset Store or Holo Display).",
				contract: "message_out",
				via: ["sse", "mcp", "https"],
			},
		],
		defaultConfig: {
			speakTemplate: "{title}. {summary}",
			announceMode: "new-only",
			cooldownMs: 15000,
			maxSpokenItems: 1,
			playChime: true,
		},
	},
	"http-sink": {
		id: "http-sink",
		name: "HTTP Webhook Sink",
		category: "Composable Pipelines",
		summary:
			"Universal outbound HTTP action node (POST/PUT/PATCH). Wire any HTTP Poller, Data Wrangler, Dataset Store, or Agent into it to push formatted JSON/text payloads ({title}, {summary}, {source}, {category}, {url}, {json}) to Slack, Discord, Home Assistant, or any webhook/API.",
		fallbackComponentId: "api-gateway",
		swatch: "#F97316",
		accent: "#FDBA74",
		inputs: [
			{
				id: "records_in",
				name: "Records / Events In",
				note: "Accepts structured records or alerts to deliver via outbound HTTP.",
				contract: "data_stream",
				via: ["sse", "https", "mcp", "otlp"],
			},
			{
				id: "geo_in",
				name: "Geo Events In",
				note: "Optional geolocated records/alerts to forward.",
				contract: "geo_stream",
				via: ["websocket", "sse", "https"],
			},
		],
		outputs: [
			{
				id: "delivery_out",
				name: "Delivered Log",
				note: "Emits records after dispatch for downstream chaining or logging.",
				contract: "message_out",
				via: ["sse", "https", "mcp"],
			},
		],
		defaultConfig: {
			webhookUrl: "",
			webhookMethod: "POST",
			webhookHeadersJson: "",
			bodyTemplate: '{"title":"{title}","summary":"{summary}","source":"{source}","url":"{url}"}',
			sendMode: "new-only",
			cooldownMs: 15000,
			maxSentItems: 1,
		},
	},
	"cron-trigger": {
		id: "cron-trigger",
		name: "Schedule Trigger",
		category: "Composable Pipelines",
		summary:
			"Generic periodic pulse / cron trigger. Wire output 0 to an http-source (forces an immediate poll), data-transform/store/sink (emits trigger payload), or directly to an AI Agent (queues payloadText as a recurring goal).",
		fallbackComponentId: "message-queue",
		swatch: "#EAB308",
		accent: "#FEF08A",
		inputs: [],
		outputs: [
			{
				id: "pulse_out",
				name: "Schedule Pulse",
				note: "Emits a trigger event on every intervalSec tick.",
				contract: "prompt_in",
				via: ["sse", "https", "mcp"],
			},
		],
		defaultConfig: {
			intervalSec: 60,
			enabled: true,
			triggerLabel: "Scheduled Pulse",
			payloadText: "",
		},
	},
	"stream-source": {
		id: "stream-source",
		name: "Live Stream Source",
		category: "Composable Pipelines",
		summary:
			"Persistent server-proxied SSE or WebSocket streamer with auto-reconnect backoff and ring-buffered sub-second emissions.",
		fallbackComponentId: "api-gateway",
		swatch: "#06B6D4",
		accent: "#67E8F9",
		inputs: [
			{
				id: "trigger_in",
				name: "Control In",
				note: "Optional trigger to reconnect or flush buffered events.",
				contract: "prompt_in",
				via: ["https", "sse", "mcp"],
			},
		],
		outputs: [
			{
				id: "stream_out",
				name: "Live Events",
				note: "Emits live ring-buffered JSON events from the SSE/WebSocket feed.",
				contract: "data_stream",
				via: ["sse", "websocket", "https"],
			},
			{
				id: "geo_out",
				name: "Geo Feed",
				note: "Auto-extracted geolocated records (lat/lng) for the 3D World Globe.",
				contract: "geo_stream",
				via: ["websocket", "sse"],
			},
		],
		defaultConfig: {
			streamUrl: "",
			streamProtocol: "sse",
			enabled: true,
		},
	},
	"diff-watcher": {
		id: "diff-watcher",
		name: "Diff Watcher",
		category: "Composable Pipelines",
		summary:
			"Stateful delta & change detector. Compares incoming records against prior snapshot by keyField and emits ONLY added, changed, or threshold-crossing deltas.",
		fallbackComponentId: "stream-processor",
		swatch: "#F59E0B",
		accent: "#FCD34D",
		inputs: [
			{
				id: "records_in",
				name: "Records In",
				note: "Incoming structured records snapshot to diff against prior state.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		outputs: [
			{
				id: "delta_out",
				name: "Deltas Only",
				note: "Records tagged with _diff ('added' | 'changed' | 'removed') and numeric deltas.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		defaultConfig: {
			diffKeyField: "id",
			diffThreshold: 0,
			diffEmitRemoved: false,
		},
	},
	"merge-join": {
		id: "merge-join",
		name: "Merge & Join",
		category: "Composable Pipelines",
		summary:
			"Dual-input multi-stream correlator supporting union, inner-join (shared key / fuzzy title), and geo-proximity-join (within radiusKm).",
		fallbackComponentId: "stream-processor",
		swatch: "#8B5CF6",
		accent: "#C4B5FD",
		inputs: [
			{
				id: "stream_a",
				name: "Stream A",
				note: "Primary record stream.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
			{
				id: "stream_b",
				name: "Stream B",
				note: "Secondary record stream to merge or correlate.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		outputs: [
			{
				id: "joined_out",
				name: "Joined Stream",
				note: "Merged or correlated output records.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
			{
				id: "geo_out",
				name: "Geo Joined",
				note: "Correlated records containing lat/lng coordinates.",
				contract: "geo_stream",
				via: ["websocket", "sse"],
			},
		],
		defaultConfig: {
			joinMode: "union",
			joinKeyField: "title",
			joinRadiusKm: 150,
		},
	},
	"approval-gate": {
		id: "approval-gate",
		name: "Approval Gate",
		category: "Composable Pipelines",
		summary:
			"Human-in-the-loop pause gate. Holds incoming packets behind an amber containment halo until approved via popover or Even G2 glasses.",
		fallbackComponentId: "load-balancer",
		swatch: "#F59E0B",
		accent: "#FDE68A",
		inputs: [
			{
				id: "pending_in",
				name: "Pending In",
				note: "Incoming records paused for operator authorization.",
				contract: "data_stream",
				via: ["sse", "https", "kafka", "mcp"],
			},
		],
		outputs: [
			{
				id: "approved_out",
				name: "Approved Out",
				note: "Releases only operator-approved packets downstream.",
				contract: "data_stream",
				via: ["sse", "https", "kafka", "mcp"],
			},
		],
		defaultConfig: {
			approvalPrompt: "Authorize outbound packet release?",
			enabled: true,
		},
	},
	"file-watcher": {
		id: "file-watcher",
		name: "Workspace Watcher",
		category: "Composable Pipelines",
		summary:
			"Opt-in server-side file & git commit watcher (gated by OBSERVATORY_ALLOW_WORKSPACE_WATCH=1) emitting live workspace changes onto 3D cables.",
		fallbackComponentId: "event-stream",
		swatch: "#10B981",
		accent: "#6EE7B7",
		inputs: [],
		outputs: [
			{
				id: "events_out",
				name: "Repo Events",
				note: "Live file edits, log lines, and git commit events.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		defaultConfig: {
			watchPath: ".",
			watchGlob: "*",
			pollIntervalMs: 5000,
			enabled: true,
		},
	},
	"app-portal": {
		id: "app-portal",
		name: "Spatial App Portal",
		category: "Composable Pipelines",
		summary:
			"Data-wired sandboxed interactive app/dashboard portal rendering Forge Tier-1 HTML artifacts or declarative micro-dashboards fed live via postMessage.",
		fallbackComponentId: "metrics-store",
		swatch: "#38BDF8",
		accent: "#BAE6FD",
		inputs: [
			{
				id: "data_in",
				name: "Data Stream",
				note: "Live pipeline records forwarded into the sandboxed portal via postMessage.",
				contract: "data_stream",
				via: ["sse", "https", "kafka"],
			},
		],
		outputs: [
			{
				id: "events_out",
				name: "Portal Events",
				note: "User actions emitted from the interactive portal back onto the 3D board.",
				contract: "message_out",
				via: ["sse", "https", "mcp"],
			},
		],
		defaultConfig: {
			portalMode: "dashboard",
			portalTitle: "Live App Portal",
			portalHtml: "",
		},
	},
	"module-group": {
		id: "module-group",
		name: "3D Module Plinth",
		category: "Composable Pipelines",
		summary:
			"Collapsible composite sub-graph plinth encapsulating multiple nodes and internal edges while mirroring boundary ports and executing internally.",
		fallbackComponentId: "stream-processor",
		swatch: "#6366F1",
		accent: "#A5B4FC",
		inputs: [
			{
				id: "mod_in",
				name: "Module In",
				note: "Boundary input mirrored into encapsulated sub-graph.",
				contract: "data_stream",
				via: ["sse", "https", "kafka", "mcp"],
			},
		],
		outputs: [
			{
				id: "mod_out",
				name: "Module Out",
				note: "Boundary output emitted from encapsulated sub-graph.",
				contract: "data_stream",
				via: ["sse", "https", "kafka", "mcp"],
			},
		],
		defaultConfig: {
			moduleCollapsed: true,
			moduleMemberIds: [],
			moduleInternalEdges: [],
			moduleBoundarySummary: "Collapsed Sub-Graph",
		},
	},
	"coding-agent": {
		id: "coding-agent",
		name: "Forge · Coding Agent",
		category: "3D Robot Agents",
		summary:
			"100% local 3-tier coding agent powered by MTPLX. Tier 1 builds standalone software artifacts, Tier 2 forges & hot-mounts live JSON-RPC 2.0 MCP tool servers, and Tier 3 evolves Observatory inside an isolated git worktree with a 15-second canary auto-rollback watchdog.",
		fallbackComponentId: "agent-orchestrator",
		swatch: "#F43F5E",
		accent: "#FDA4AF",
		inputs: [
			{
				id: "mission_in",
				name: "Coding Mission",
				note: "Accepts Tier 1/2/3 coding directives from Master Core or Biscuit.",
				contract: "prompt_in",
				via: ["mcp", "sse", "https"],
			},
			{
				id: "llm_in",
				name: "LLM Provider",
				note: "Wired to the local MTPLX Qwen 4 35B-A3B model provider.",
				contract: "llm_provider",
				via: ["openai", "https"],
			},
		],
		outputs: [
			{
				id: "tool_out",
				name: "Built Tool / Artifact",
				note: "Exposes newly forged MCP tools or local artifact endpoints.",
				contract: "tool_mcp",
				via: ["mcp", "https"],
			},
			{
				id: "telemetry_out",
				name: "Build Telemetry",
				note: "Emits diff stats, verification gates, and canary heartbeat status.",
				contract: "data_stream",
				via: ["sse", "https"],
			},
		],
		defaultConfig: {
			canMutateGraph: false,
			allowExternalTools: false,
		},
	},
};

export function runtimeStatusToLevel(status: RuntimeStatus): StatusLevel {
	switch (status) {
		case "idle":
			return "ok";
		case "thinking":
		case "retrieving":
		case "streaming":
		case "tool_calling":
		case "mutating_graph":
			return "busy";
		case "awaiting_approval":
			return "warn";
		case "error":
			return "crit";
	}
}

export const RUNTIME_STATUS_LABELS: Record<RuntimeStatus, string> = {
	idle: "Idle · Ready",
	thinking: "Thinking",
	retrieving: "Retrieving",
	streaming: "Streaming",
	tool_calling: "Tool Call",
	mutating_graph: "Building OS",
	awaiting_approval: "Awaiting Approval",
	error: "Error",
};

/**
 * Smart Auto-Normalizer: converts arbitrary JSON payloads (canonical GeoEntity[],
 * GeoJSON Feature/FeatureCollection, OpenSky state vectors, or arbitrary objects
 * with lat/lng / latitude/longitude) into canonical GeoEntity records.
 */
function toScalarRecord(
	obj: Record<string, unknown>,
): Record<string, JsonPrimitive> {
	const rec: Record<string, JsonPrimitive> = {};
	for (const [k, v] of Object.entries(obj)) {
		if (
			typeof v === "string" ||
			typeof v === "number" ||
			typeof v === "boolean" ||
			v === null
		) {
			rec[k] = v;
		}
	}
	return rec;
}

export function normalizeGeoPayload(
	payload: unknown,
	sourceNodeId: string,
): GeoEntity[] {
	const now = Date.now();
	const out: GeoEntity[] = [];

	const tryRecord = (obj: Record<string, unknown>, fallbackIdx: number) => {
		const rawLat = obj.lat ?? obj.latitude ?? obj.y;
		const rawLng = obj.lng ?? obj.lon ?? obj.longitude ?? obj.x;
		const lat = typeof rawLat === "number" ? rawLat : Number(rawLat);
		const lng = typeof rawLng === "number" ? rawLng : Number(rawLng);
		if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
		if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return;

		const id = String(
			obj.id ??
				obj.icao24 ??
				obj.mmsi ??
				obj.callsign ??
				`${sourceNodeId}-${fallbackIdx}`,
		);
		const category = String(
			obj.category ??
				obj.type ??
				(obj.icao24 ? "aircraft" : obj.mmsi ? "vessel" : "event"),
		);
		out.push({
			id,
			sourceNodeId,
			lat,
			lng,
			altitude: typeof obj.altitude === "number" ? obj.altitude : undefined,
			heading: typeof obj.heading === "number" ? obj.heading : undefined,
			speed: typeof obj.speed === "number" ? obj.speed : undefined,
			category,
			label: String(obj.label ?? obj.callsign ?? obj.name ?? id),
			timestamp: typeof obj.timestamp === "number" ? obj.timestamp : now,
			metadata: toScalarRecord(
				typeof obj.metadata === "object" && obj.metadata !== null
					? (obj.metadata as Record<string, unknown>)
					: obj,
			),
			trail: Array.isArray(obj.trail)
				? (obj.trail as [number, number][])
				: undefined,
		});
	};

	if (!payload) return out;

	// GeoJSON FeatureCollection
	if (
		typeof payload === "object" &&
		payload !== null &&
		(payload as Record<string, unknown>).type === "FeatureCollection" &&
		Array.isArray((payload as Record<string, unknown>).features)
	) {
		const features = (payload as { features: unknown[] }).features;
		features.forEach((f, idx) => {
			if (!f || typeof f !== "object") return;
			const feat = f as {
				id?: string;
				geometry?: { type?: string; coordinates?: unknown };
				properties?: Record<string, unknown>;
			};
			if (
				feat.geometry?.type === "Point" &&
				Array.isArray(feat.geometry.coordinates) &&
				feat.geometry.coordinates.length >= 2
			) {
				const [lng, lat, alt] = feat.geometry.coordinates as number[];
				tryRecord(
					{
						...(feat.properties ?? {}),
						id: feat.id ?? feat.properties?.id,
						lat,
						lng,
						altitude: alt,
					},
					idx,
				);
			}
		});
		return out;
	}

	// OpenSky Network { states: [...] }
	if (
		typeof payload === "object" &&
		payload !== null &&
		Array.isArray((payload as Record<string, unknown>).states)
	) {
		const states = (payload as { states: unknown[][] }).states;
		states.slice(0, 40).forEach((s, idx) => {
			if (!Array.isArray(s) || s.length < 11) return;
			const lng = Number(s[5]);
			const lat = Number(s[6]);
			if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
			const icao = String(s[0] ?? `ac-${idx}`);
			const callsign = String(s[1] ?? "").trim() || icao.toUpperCase();
			out.push({
				id: `adsb-${icao}`,
				sourceNodeId,
				lat,
				lng,
				altitude: Number(s[7] ?? s[13] ?? 9500),
				heading: Number(s[10] ?? 0),
				speed: Number(s[9] ?? 220),
				category: "aircraft",
				label: callsign,
				timestamp: now,
				metadata: {
					icao24: icao,
					originCountry: typeof s[2] === "string" ? s[2] : null,
					onGround: Boolean(s[8]),
				},
			});
		});
		return out;
	}

	// Array of objects
	if (Array.isArray(payload)) {
		payload.forEach((item, idx) => {
			if (item && typeof item === "object") {
				tryRecord(item as Record<string, unknown>, idx);
			}
		});
		return out;
	}

	// Single object
	if (typeof payload === "object") {
		tryRecord(payload as Record<string, unknown>, 0);
	}

	return out;
}
