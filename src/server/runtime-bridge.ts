import { createServerFn } from "@tanstack/solid-start";
import {
	applyConservativeBayesianUpdate,
	calibrateProbability,
	clampProbability,
	computeCalibrationStats,
	computeDomainShrinkage,
	createForecastHypothesis,
	detectEvidenceEcho,
	findDueForecasts,
	MAX_ACTIVE_HYPOTHESES,
	normalizeClusterId,
	normalizeDomain,
	normalizeHorizon,
	poolBlindAgentEstimates,
	recomputeIndependenceMetrics,
	resolveForecastHypothesis,
} from "../lib/forecast-engine";
import {
	type ApiSchemaKind,
	type ForecastEvidence,
	type ForecastHypothesis,
	type GeoAlert,
	type GeoEntity,
	type GraphEdge,
	type GraphNode,
	type JsonPrimitive,
	type McpToolDescriptor,
	type NodeOutputSnapshot,
	normalizeGeoPayload,
	type OsIncident,
	type OsMemoryEntry,
	type OsRuntimeErrorRecord,
	type OsTaskPriority,
	type ProviderKind,
	REGION_PRESETS,
	type ScheduledTaskSpec,
	SPECIAL_NODES,
	type ToolTraceStep,
	type WorldIntelItem,
} from "../lib/graph-ir";
import {
	inferMemoryTags,
	retrieveHybridMemories,
} from "../lib/memory-graph";
import {
	evaluateDataTransformPure,
	matchesFilterExpr,
} from "../lib/pipeline-transform";
import {
	buildBlueprintFromPattern,
	extractWorkflowBlueprint,
	GENERIC_BLUEPRINTS,
	parseWorkflowBlueprint,
} from "../lib/workflow-blueprint";

export interface DiscoveredProvider {
	kind: ProviderKind;
	label: string;
	baseUrl: string;
	apiSchema: ApiSchemaKind;
	online: boolean;
	models: string[];
	envKeyConfigured?: string;
}

export interface ProviderTestResult {
	ok: boolean;
	endpointTested: string;
	wireProtocol: "openai-responses" | "chat-completions" | "none";
	latencyMs: number;
	models: string[];
	replyPreview?: string;
	error?: string;
}

export type ToolArgValue = JsonPrimitive | string[];

export interface AgentToolCall {
	name: string;
	args: Record<string, ToolArgValue>;
}

export interface ConnectedMcpServerRef {
	nodeId: string;
	label: string;
	url: string;
	tools: McpToolDescriptor[];
}

export interface GraphNodeSnapshot {
	id: string;
	label: string;
	componentId: string;
	specialKind?: string;
	agentPresetId?: string;
	grid: [number, number];
	status: string;
	regionPreset?: string;
	model?: string;
	baseUrl?: string;
	url?: string;
	error?: string;
	lastEvent?: string;
	/** Sanitized node config (secrets like apiKey and httpHeadersJson omitted). */
	config?: Record<string, unknown>;
}

export interface GraphEdgeSnapshot {
	id: string;
	fromNode: string;
	fromPort: number;
	toNode: string;
	toPort: number;
	protocol: string;
	contract: string;
}

export interface AgentTurnRequest {
	agentNodeId: string;
	agentLabel: string;
	prompt: string;
	systemPrompt?: string;
	history?: Array<{ role: "user" | "assistant"; content: string }>;
	providerKind?: ProviderKind;
	apiSchema?: ApiSchemaKind;
	baseUrl?: string;
	model?: string;
	apiKey?: string;
	apiKeyEnvVar?: string;
	reasoningEffort?: "low" | "medium" | "high";
	allowGraphTools?: boolean;
	allowExternalTools?: boolean;
	allowLocalShell?: boolean;
	allowDemoFallback?: boolean;
	maxTurns?: number;
	/** When true, runs exactly ONE Responses API turn so the 3D scene can animate each beat live */
	stepMode?: boolean;
	stepTurn?: number;
	/** True when this directive was directly initiated by the human operator (false for idle/autonomous runs) */
	userInitiated?: boolean;
	isIdle?: boolean;
	contextWindow?: number;
	inputItems?: ResponsesInputItem[];
	connectedMcpServers?: ConnectedMcpServerRef[];
	liveTelemetry?: {
		entities: GeoEntity[];
		alerts: GeoAlert[];
	};
	livePipelineOutputs?: NodeOutputSnapshot[];
	activeIncidents?: OsIncident[];
	runtimeErrors?: OsRuntimeErrorRecord[];
	osMemories?: OsMemoryEntry[];
	osForecasts?: ForecastHypothesis[];
	graphSnapshot: {
		nodes: GraphNodeSnapshot[];
		edges: GraphEdgeSnapshot[];
	};
}

export interface AgentDelegationSpec {
	toNodeId: string;
	title: string;
	goal: string;
}

export interface AgentTurnResponse {
	liveModel: boolean;
	providerUsed: string;
	wireProtocol:
		| "openai-responses"
		| "chat-completions"
		| "offline-demo"
		| "error";
	endpointUsed: string;
	reply: string;
	toolCalls: AgentToolCall[];
	emittedAlerts: GeoAlert[];
	publishedIntel: WorldIntelItem[];
	scheduledTasks: ScheduledTaskSpec[];
	savedMemories: OsMemoryEntry[];
	updatedForecasts: ForecastHypothesis[];
	delegations: AgentDelegationSpec[];
	trace: ToolTraceStep[];
	turns: number;
	totalTokens: number;
	latencyMs: number;
	connectionError?: string;
	/** In stepMode, true once the model finishes without further function_call items */
	done?: boolean;
	/** In stepMode, the updated Responses API input[] to pass into the next turn */
	nextInputItems?: ResponsesInputItem[];
}

interface ResponsesFunctionTool {
	type: "function";
	name: string;
	description: string;
	parameters: Record<string, unknown>;
	strict?: boolean;
}

export interface ResponsesInputItem {
	type: "message" | "function_call" | "function_call_output";
	role?: "user" | "assistant";
	content?: string;
	call_id?: string;
	name?: string;
	arguments?: string;
	output?: string;
}

interface ParsedModelTurn {
	wireProtocol: "openai-responses" | "chat-completions";
	endpoint: string;
	text: string;
	functionCalls: Array<{
		callId: string;
		name: string;
		argumentsRaw: string;
	}>;
	tokens: number;
	promptTokens?: number;
	finishReason?: string;
	incomplete?: boolean;
}

const AGENT_PRESET_CATALOG = [
	{ id: "biscuit", role: "Operations & Architect Robot" },
	{ id: "vesper", role: "Recon Scout & Anomaly Watcher" },
	{ id: "warden", role: "Security & Governance Policy Guard" },
	{ id: "sparky", role: "Fast Telemetry & Alert Responder" },
	{ id: "pathfinder", role: "Research & Discovery Specialist" },
	{ id: "zeta", role: "Data Pipeline & Transform Agent" },
	{ id: "kestrel", role: "High-Speed Orbital / Geo Tracker" },
	{ id: "paladin", role: "Resilience & Incident Remediation Agent" },
];

const SYSTEM_COMPONENT_CATALOG = [
	{
		id: "agent-orchestrator",
		category: "AI & Agents",
		desc: "Multi-agent coordinator",
	},
	{
		id: "llm-inference-server",
		category: "AI & Agents",
		desc: "Local/Remote LLM server",
	},
	{ id: "tool-server", category: "AI & Agents", desc: "MCP tool server" },
	{ id: "vector-db", category: "AI & Agents", desc: "Vector embeddings store" },
	{
		id: "ai-gateway",
		category: "AI & Agents",
		desc: "Model router & rate guard",
	},
	{
		id: "alert-manager",
		category: "Observability",
		desc: "Alert routing & incident sink",
	},
	{
		id: "metrics-store",
		category: "Observability",
		desc: "Metrics collector & time-series store",
	},
	{
		id: "log-aggregator",
		category: "Observability",
		desc: "Log ingestion & indexing",
	},
	{ id: "api-gateway", category: "Traffic", desc: "API ingress & auth" },
	{ id: "load-balancer", category: "Traffic", desc: "L7 load balancer" },
	{
		id: "event-stream",
		category: "Messaging",
		desc: "High-throughput event stream",
	},
	{
		id: "stream-processor",
		category: "Processing",
		desc: "Real-time stream & data wrangler",
	},
	{ id: "message-queue", category: "Messaging", desc: "Async task queue" },
	{ id: "relational-db", category: "Data", desc: "Relational database" },
	{ id: "cache", category: "Data", desc: "In-memory cache & state" },
	{ id: "object-storage", category: "Data", desc: "Blob / artifact storage" },
	{ id: "cdn", category: "Edge", desc: "Global edge / orbital node" },
	{ id: "dns-resolver", category: "Edge", desc: "DNS / radar beacon" },
	{ id: "iot-device", category: "Edge", desc: "Sensor / maritime transponder" },
	{ id: "waf", category: "Security", desc: "Firewall & policy enforcement" },
	{ id: "secrets-manager", category: "Security", desc: "Vault & credentials" },
];

function getServerEnv(name: string): string | undefined {
	const proc = (
		globalThis as { process?: { env?: Record<string, string | undefined> } }
	).process;
	const val = proc?.env?.[name]?.trim();
	return val || undefined;
}

function normalizeV1BaseUrl(
	rawUrl: string | undefined,
	kind: ProviderKind,
): string {
	const trimmed = (rawUrl ?? "").trim().replace(/\/+$/, "");
	if (!trimmed) {
		switch (kind) {
			case "openai":
				return "https://api.openai.com/v1";
			case "lmstudio":
				return "http://localhost:1234/v1";
			case "vllm":
				return "http://localhost:8000/v1";
			case "llama-cpp":
				return "http://localhost:8080/v1";
			default:
				return "http://localhost:11434/v1";
		}
	}
	if (trimmed.endsWith("/responses")) {
		return trimmed.slice(0, -"/responses".length);
	}
	if (trimmed.endsWith("/chat/completions")) {
		return trimmed.slice(0, -"/chat/completions".length);
	}
	if (
		trimmed.endsWith("/v1") ||
		/\/v\d+$/.test(trimmed) ||
		trimmed.includes("/openai/v1")
	) {
		return trimmed;
	}
	return `${trimmed}/v1`;
}

async function resolveBearerKey(
	apiKey?: string,
	apiKeyEnvVar?: string,
	kind?: ProviderKind,
): Promise<string | undefined> {
	if (apiKey?.trim()) {
		const raw = apiKey.trim();
		if (/vault:\/\/[A-Za-z0-9_.-]+/.test(raw)) {
			const { resolveVaultRefs } = await import("./secrets-vault");
			return resolveVaultRefs(raw);
		}
		return raw;
	}
	if (apiKeyEnvVar?.trim()) {
		const fromNamed = getServerEnv(apiKeyEnvVar.trim());
		if (fromNamed) return fromNamed;
	}
	if (kind === "openai" || kind === "openai-compat") {
		return (
			getServerEnv("OPENAI_API_KEY") ??
			getServerEnv("OPENROUTER_API_KEY") ??
			getServerEnv("OBSERVATORY_LLM_API_KEY")
		);
	}
	return getServerEnv("OBSERVATORY_LLM_API_KEY");
}

async function fetchWithTimeout(
	url: string,
	init: RequestInit,
	ms: number,
): Promise<Response> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), ms);
	try {
		return await fetch(url, { ...init, signal: ctrl.signal });
	} finally {
		clearTimeout(timer);
	}
}

function sanitizeToolArgs(
	raw: Record<string, unknown> | string | undefined,
): Record<string, ToolArgValue> {
	let parsed: Record<string, unknown> = {};
	if (typeof raw === "string") {
		try {
			const obj = JSON.parse(raw);
			if (obj && typeof obj === "object" && !Array.isArray(obj)) {
				parsed = obj as Record<string, unknown>;
			}
		} catch {
			return {};
		}
	} else if (raw && typeof raw === "object") {
		parsed = raw;
	}
	const out: Record<string, ToolArgValue> = {};
	for (const [k, v] of Object.entries(parsed)) {
		if (
			typeof v === "string" ||
			typeof v === "number" ||
			typeof v === "boolean" ||
			v === null
		) {
			out[k] = v;
		} else if (Array.isArray(v) && v.every((x) => typeof x === "string")) {
			out[k] = v;
		}
	}
	return out;
}

function parseRawArgsObject(raw: string): Record<string, unknown> {
	try {
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {
		// Fall through
	}
	return {};
}

function truncateText(text: string, maxLen = 4000): string {
	if (text.length <= maxLen) return text;
	return `${text.slice(0, maxLen)}… [truncated ${text.length - maxLen} chars]`;
}

function findVirtualFreeCell(
	nodes: GraphNodeSnapshot[],
	near: [number, number] = [0, 0],
): [number, number] {
	const occ = new Set(nodes.map((n) => `${n.grid[0]},${n.grid[1]}`));
	let maxAbs = 1;
	for (const n of nodes) {
		maxAbs = Math.max(maxAbs, Math.abs(n.grid[0]), Math.abs(n.grid[1]));
	}
	let half = Math.max(2, maxAbs + 1);
	while (true) {
		const candidates: [number, number][] = [];
		for (let gx = -half; gx <= half; gx++) {
			for (let gz = -half; gz <= half; gz++) {
				if (!occ.has(`${gx},${gz}`)) candidates.push([gx, gz]);
			}
		}
		if (candidates.length > 0) {
			candidates.sort(
				(a, b) =>
					Math.hypot(a[0] - near[0], a[1] - near[1]) -
					Math.hypot(b[0] - near[0], b[1] - near[1]),
			);
			return candidates[0];
		}
		half += 1;
	}
}

function buildResponsesToolSet(
	req: AgentTurnRequest,
	mcpLookup: Map<
		string,
		{ serverUrl: string; serverLabel: string; toolName: string }
	>,
): ResponsesFunctionTool[] {
	const tools: ResponsesFunctionTool[] = [
		{
			type: "function",
			name: "os_inspect_graph",
			description:
				"Inspect the live Observatory 3D board topology: returns all active nodes (IDs, grid coordinates, models, statuses), current dynamic control-plane span and free cells (auto-expands as nodes reach edges — no limit), and routed 3D cables.",
			parameters: {
				type: "object",
				properties: {},
				additionalProperties: false,
			},
		},
		{
			type: "function",
			name: "os_export_blueprint",
			description:
				"Export the current pipeline subgraph (or a subgraph seeded from nodeIds) as a portable observatory-blueprint JSON object so you can inspect, summarize, or save it with os_remember.",
			parameters: {
				type: "object",
				properties: {
					name: {
						type: "string",
						description: "Human-readable name for the exported blueprint",
					},
					nodeIds: {
						type: "array",
						items: { type: "string" },
						description:
							"Optional seed node IDs; omits to export all pipeline nodes on the board",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_list_node_catalog",
			description:
				"List valid Observatory 3D node kinds (special OS nodes, 3D robot agent presets, and system infrastructure components) so you can spawn exact valid nodes.",
			parameters: {
				type: "object",
				properties: {
					query: {
						type: "string",
						description:
							"Optional filter keyword (e.g. 'globe', 'agent', 'mcp', 'alert', 'stream')",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_inspect_node_output",
			description:
				"Inspect the live runtime output, HTTP status, record count, upstream sample field paths, sample transformed records, config summary, wiring, and any active error/warning on any HTTP Poller, Data Wrangler, AI Wrangler, Condition Router, Dataset Store, Schedule Trigger, 3D Holo Display, Audio / Voice Sink, or HTTP Webhook Sink node.",
			parameters: {
				type: "object",
				properties: {
					nodeId: {
						type: "string",
						description:
							"Optional specific node ID to inspect (omit to list all pipeline nodes)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_get_diagnostics",
			description:
				"Inspect the Observatory OS Kernel Health & Diagnostics Report: returns all active pipeline errors, topology/wiring warnings, recent runtime exceptions, prior self-heal attempts, and actionable repair hints so you can systematically diagnose and fix broken nodes.",
			parameters: {
				type: "object",
				properties: {
					nodeId: {
						type: "string",
						description:
							"Optional node ID to filter diagnostics for a specific node",
					},
					includeResolved: {
						type: "boolean",
						description:
							"Include recently auto-healed/resolved incidents for context",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_test_transform",
			description:
				"Dry-run debugger sandbox for Data Wrangler (data-transform) rules! Tests a candidate extractPath, filterExpr, fieldMapJson, and/or pure JS transformCode against a live URL (or an existing node's wired upstream http-source URL, or sampleJson) BEFORE updating the live 3D board. Returns exact outputCount, geoReadyCount, sampleRecords, upstreamSampleKeys, or exact syntax/runtime error & repair hint.",
			parameters: {
				type: "object",
				properties: {
					nodeId: {
						type: "string",
						description:
							"Optional data-transform or http-source node ID whose live/upstream URL should be fetched and tested",
					},
					url: {
						type: "string",
						description:
							"Optional direct http(s):// JSON, GeoJSON, or RSS/Atom URL to fetch and test against",
					},
					sampleJson: {
						type: "string",
						description:
							"Optional raw JSON string payload to test locally without fetching a URL",
					},
					parseAs: {
						type: "string",
						enum: ["auto", "json", "rss", "text"],
					},
					extractPath: {
						type: "string",
						description:
							"Dot-path to the items array (e.g. 'features', 'items', 'hits')",
					},
					filterExpr: {
						type: "string",
						description:
							"Optional filter expression (e.g. 'properties.mag>=4')",
					},
					fieldMapJson: {
						type: "string",
						description:
							"JSON object mapping canonical fields (title, summary, source, category, url, lat, lng, region) to dot-paths",
					},
					transformCode: {
						type: "string",
						description:
							"Optional pure JS expression/body receiving (items, raw) using .map/.filter/.slice (no while/do loops)",
					},
					matchExpr: {
						type: "string",
						description:
							"Optional condition-router branch rule to dry-run against transformed output (returns matchedCount/elseCount samples)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_get_live_telemetry",
			description:
				"Read real-time geospatial entities (aircraft, ships, sensors) and active tactical alerts currently streaming through the Observatory 3D Globe.",
			parameters: {
				type: "object",
				properties: {
					category: {
						type: "string",
						description: "Optional filter such as 'aircraft' or 'vessel'",
					},
					limit: {
						type: "number",
						description: "Max entities to return (default 15)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_emit_alert",
			description:
				"Project a live tactical/geospatial alert onto the 3D World Globe and Alert Manager.",
			parameters: {
				type: "object",
				properties: {
					title: { type: "string", description: "Short alert headline" },
					detail: {
						type: "string",
						description: "Concise tactical explanation",
					},
					severity: {
						type: "string",
						enum: ["info", "warn", "crit"],
					},
					lat: { type: "number", description: "Latitude (-90 to 90)" },
					lng: { type: "number", description: "Longitude (-180 to 180)" },
					entityId: {
						type: "string",
						description: "Optional associated entity ID",
					},
				},
				required: ["title", "detail", "severity", "lat", "lng"],
			},
		},
		{
			type: "function",
			name: "os_publish_intel",
			description:
				"Publish a synthesized real-world news brief, research finding, or situational intelligence card into the Observatory OS Live Intel Feed (and optionally geolocate it on the 3D World Globe).",
			parameters: {
				type: "object",
				properties: {
					title: {
						type: "string",
						description: "Concise intelligence headline",
					},
					summary: {
						type: "string",
						description: "1-2 sentence distilled insight",
					},
					source: {
						type: "string",
						description:
							"Origin feed or domain (e.g. 'BBC World', 'Hacker News', 'USGS')",
					},
					category: {
						type: "string",
						enum: [
							"news",
							"tech",
							"science",
							"seismic",
							"geo",
							"weather",
							"markets",
							"research",
						],
					},
					url: { type: "string", description: "Optional source link" },
					lat: { type: "number", description: "Optional latitude (-90 to 90)" },
					lng: {
						type: "number",
						description: "Optional longitude (-180 to 180)",
					},
					regionLabel: {
						type: "string",
						description: "Optional place name (e.g. 'Tokyo Bay')",
					},
				},
				required: ["title", "summary", "source", "category"],
			},
		},
		{
			type: "function",
			name: "os_schedule_task",
			description:
				"Enqueue a follow-up goal or investigation task into the Observatory OS Priority Task Scheduler (for yourself or another robot agent on the 3D board).",
			parameters: {
				type: "object",
				properties: {
					title: { type: "string", description: "Short task title" },
					goal: {
						type: "string",
						description: "Clear directive for the assigned agent to execute",
					},
					priority: {
						type: "string",
						enum: ["high", "normal", "background"],
					},
					assignedAgentId: {
						type: "string",
						description: "Optional target agent node ID on the board",
					},
					recurring: {
						type: "boolean",
						description:
							"Set true if the OS should periodically re-run this watch",
					},
				},
				required: ["title", "goal"],
			},
		},
		{
			type: "function",
			name: "os_delegate_task",
			description:
				"Directly delegate a sub-mission to a peer robot agent already on the 3D board (e.g., Warden for policy/security, Vesper for recon/anomalies, Pathfinder for research). Fires a visible golden delegation arc in 3D and queues the mission on that robot.",
			parameters: {
				type: "object",
				properties: {
					targetAgentId: {
						type: "string",
						description: "Node ID of the peer robot agent on the 3D board",
					},
					title: { type: "string", description: "Short mission title" },
					goal: {
						type: "string",
						description: "Detailed directive for the peer agent",
					},
				},
				required: ["targetAgentId", "title", "goal"],
			},
		},
		{
			type: "function",
			name: "os_remember",
			description:
				"Persist a key fact, operator preference, or ongoing watch finding into Observatory OS Long-Term Memory (survives reloads and is available to all agents).",
			parameters: {
				type: "object",
				properties: {
					key: {
						type: "string",
						description:
							"Short topic key (e.g. 'home_region', 'preferred_feeds')",
					},
					value: {
						type: "string",
						description: "Fact or preference to remember",
					},
					category: {
						type: "string",
						enum: ["fact", "preference", "watch", "finding"],
					},
				},
				required: ["key", "value"],
			},
		},
		{
			type: "function",
			name: "os_recall",
			description:
				"Search Observatory OS Long-Term Memory for previously stored facts, operator preferences, or findings.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "Optional search keyword" },
				},
			},
		},
		{
			type: "function",
			name: "os_list_forecasts",
			description:
				"Inspect all active and resolved falsifiable ForecastHypotheses, rolling Brier Score / Brier Skill Score vs base rates, due deadlines, and missing-signal blind spots.",
			parameters: {
				type: "object",
				properties: {
					status: {
						type: "string",
						enum: ["all", "active", "resolved", "due"],
						description: "Filter hypotheses by status (default: all)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_upsert_forecast",
			description:
				"Create a new falsifiable ForecastHypothesis or conservatively update an existing one's probability, Warden counter-case, falsification trigger, missing signals (hollow unknown pedestals), or prediction-market benchmark.",
			parameters: {
				type: "object",
				properties: {
					id: {
						type: "string",
						description: "Existing forecast ID to update, or omit to create new",
					},
					question: {
						type: "string",
						description:
							"Concrete, falsifiable binary/threshold question with scope & timeframe",
					},
					horizon: {
						type: "string",
						enum: ["24-72h", "1-2w", "30d"],
					},
					baseRate: {
						type: "number",
						description: "Explicit prior base rate in [0.01, 0.99]",
					},
					probability: {
						type: "number",
						description:
							"Proposed probability in [0.01, 0.99] (conservative log-odds step caps apply on updates)",
					},
					resolvesInHours: {
						type: "number",
						description: "Hours from now until resolution deadline (e.g. 48, 168, 720)",
					},
					resolvesAtIso: {
						type: "string",
						description: "Optional ISO-8601 resolution timestamp",
					},
					resolutionUrl: {
						type: "string",
						description: "Public URL/API used to objectively verify outcome (0 or 1)",
					},
					resolutionRule: {
						type: "string",
						description: "Objective rule determining outcome=1 vs outcome=0",
					},
					falsificationTrigger: {
						type: "string",
						description:
							"Observable signal in next 24-72h that would drop probability below 15%",
					},
					wardenCounterCase: {
						type: "string",
						description:
							"Warden's adversarial red-team critique (base-rate anchor + independence audit)",
					},
					missingSignals: {
						type: "array",
						items: { type: "string" },
						description:
							"Corroborating or disconfirming signals not yet wired (rendered as hollow unknown pedestals)",
					},
					reason: {
						type: "string",
						description: "Concise explanation for creating or shifting probability",
					},
					marketSource: {
						type: "string",
						enum: ["polymarket", "metaculus", "manifold", "other"],
					},
					marketId: { type: "string" },
					marketUrl: { type: "string" },
					marketP: {
						type: "number",
						description: "Public prediction-market probability snapshot (0.01..0.99)",
					},
					regionLabel: { type: "string" },
					regionLat: { type: "number" },
					regionLng: { type: "number" },
					blindEstimateP: {
						type: "number",
						description:
							"Independent blind probability estimate (0.01..0.99) from this agent for Spatial Council pooling",
					},
					agentRationale: {
						type: "string",
						description: "Brief rationale for this agent's blind estimate",
					},
					pilotEstimateP: {
						type: "number",
						description: "Human pilot's gut probability (0.01..0.99) for the Pilot Duel leaderboard",
					},
					indicators: {
						type: "array",
						description:
							"Pre-registered deterministic sensor tripwires bound to live 3D pipeline nodes",
						items: {
							type: "object",
							properties: {
								id: { type: "string" },
								sourceNodeId: { type: "string" },
								matchExpr: { type: "string" },
								logOddsShift: { type: "number" },
								label: { type: "string" },
							},
						},
					},
					resolutionSpec: {
						type: "object",
						description:
							"Optional deterministic auto-resolution oracle bound to a live pipeline node",
						properties: {
							sourceNodeId: { type: "string" },
							matchExpr: { type: "string" },
							invert: { type: "boolean" },
						},
					},
					linkedForecasts: {
						type: "array",
						description: "Cross-hypothesis causal web links",
						items: {
							type: "object",
							properties: {
								targetId: { type: "string" },
								direction: { type: "string", enum: ["amplifies", "inhibits"] },
								strength: { type: "number" },
							},
						},
					},
				},
			},
		},
		{
			type: "function",
			name: "os_queue_sensor_roadmap",
			description:
				"Queue a high-priority Tier 2 MCP sensor spec into .observatory-evolution/roadmap.json so Overnight Dream Mode / Forge builds and hot-mounts a real MCP tool for a blind spot that cannot be parsed cleanly with generic http-source + data-transform.",
			parameters: {
				type: "object",
				properties: {
					title: { type: "string" },
					signal: { type: "string" },
					forecastId: { type: "string" },
					sourceUrl: { type: "string" },
					spec: { type: "string" },
				},
				required: ["title", "signal", "spec"],
			},
		},
		{
			type: "function",
			name: "os_log_forecast_evidence",
			description:
				"Attach a supporting or contradicting signal to an active ForecastHypothesis. Syndicated copies sharing the same sourceClusterId count as 1 independent source.",
			parameters: {
				type: "object",
				properties: {
					forecastId: { type: "string" },
					summary: { type: "string" },
					direction: { type: "string", enum: ["supporting", "contradicting"] },
					domain: {
						type: "string",
						enum: [
							"geophysical",
							"space",
							"weather",
							"logistics",
							"cyber",
							"science",
							"economic",
							"regulatory",
							"geopolitical",
							"market",
							"osint",
						],
					},
					sourceName: { type: "string" },
					sourceUrl: { type: "string" },
					sourceClusterId: {
						type: "string",
						description:
							"Normalized cluster key so syndicated copies of the same wire report count once",
					},
					sourceNodeId: { type: "string" },
					proposedProbability: {
						type: "number",
						description:
							"Optional updated probability after logging this evidence (conservative log-odds cap applied)",
					},
					reason: { type: "string" },
				},
				required: ["forecastId", "summary", "direction", "domain", "sourceName"],
			},
		},
		{
			type: "function",
			name: "os_resolve_forecast",
			description:
				"Resolve a ForecastHypothesis once its deadline passes or outcome is objectively verified. Computes Brier Score = (p - outcome)^2 and promotes a Calibration Star post-mortem into Memory Sky.",
			parameters: {
				type: "object",
				properties: {
					forecastId: { type: "string" },
					outcome: {
						type: "number",
						enum: [0, 1],
						description: "Objective binary outcome: 1 if event occurred, 0 otherwise",
					},
					postMortem: {
						type: "string",
						description:
							"Brief calibration lesson (e.g., over-weighted single-source rumor; base rate held)",
					},
				},
				required: ["forecastId", "outcome", "postMortem"],
			},
		},
	];

	if (req.allowGraphTools) {
		tools.push(
			{
				type: "function",
				name: "os_list_blueprints",
				description:
					"List reusable generic workflow blueprint patterns (e.g. 'http-to-display', 'http-to-store-display', 'http-ai-display', 'cron-poll-branch-notify') that can be stamped onto the 3D board in a single call.",
				parameters: {
					type: "object",
					properties: {},
					additionalProperties: false,
				},
			},
			{
				type: "function",
				name: "os_apply_blueprint",
				description:
					"Stamp an entire wired multi-node workflow blueprint onto the 3D board in one atomic call. Pass either a built-in patternId ('http-to-display', 'http-to-store-display', 'http-ai-display', 'cron-poll-branch-notify') OR a custom blueprintJson string/object from os_export_blueprint / os_recall.",
				parameters: {
					type: "object",
					properties: {
						patternId: {
							type: "string",
							enum: [
								"http-to-display",
								"http-to-store-display",
								"http-ai-display",
								"cron-poll-branch-notify",
							],
						},
						blueprintJson: {
							type: "string",
							description:
								"Optional custom observatory-blueprint JSON string (e.g. returned by os_export_blueprint or recalled from os_recall) to clone onto the board",
						},
						prefix: {
							type: "string",
							description: "Short slug prefix for generated node IDs (e.g. 'hn', 'quake')",
						},
						labelPrefix: {
							type: "string",
							description: "Human-readable prefix for node labels (e.g. 'HN', 'USGS')",
						},
						url: {
							type: "string",
							description: "Verified public http(s):// JSON/GeoJSON/RSS URL",
						},
						extractPath: { type: "string" },
						fieldMapJson: { type: "string" },
						matchExpr: { type: "string" },
						webhookUrl: { type: "string" },
						speakTemplate: { type: "string" },
						promptTemplate: {
							type: "string",
							description:
								"Instruction prompt for llm-transform node (used by 'http-ai-display')",
						},
						maxBatchItems: {
							type: "number",
							description: "Max items per AI transform batch (1-10)",
						},
						intervalSec: { type: "number" },
						reuseExistingDisplay: {
							type: "boolean",
							description:
								"Reuse an existing intel-reader-display on the board instead of spawning a duplicate",
						},
						connectToGlobe: {
							type: "boolean",
							description:
								"Also wire data-transform output 1 (Geo Points) to an existing world-globe node",
						},
					},
				},
			},
			{
				type: "function",
				name: "os_spawn_node",
				description:
					"Spawn a new 3D node onto the Observatory dynamically expanding build plate (no node or grid limit — the control plane grows automatically when edges are reached). Use generic composable pipeline primitives for ANY domain: 'cron-trigger' (explicit periodic pulse trigger), 'http-source' (polls any JSON/GeoJSON/RSS/Atom/text URL), 'data-transform' (wrangles/filters/maps raw API payloads via extractPath/fieldMapJson/filterExpr/transformCode), 'llm-transform' (AI Wrangler that pipes records through the connected LLM using promptTemplate to summarize/classify/score/geolocate), 'condition-router' (branches records to port 0 Matched vs port 1 Else via matchExpr), 'data-store' (deduplicates & accumulates records), 'intel-reader-display' (3D Holo Display screen), 'audio-output' (Audio / Voice Sink), 'http-sink' (outbound POST/PUT/PATCH webhook/action sink), 'world-globe' (3D Earth plotting any lat/lng records), 'local-llm-provider', 'local-agent-bridge', 'adsb-aviation-stream', 'ais-marine-stream', or 'os-architect'.",
				parameters: {
					type: "object",
					properties: {
						id: {
							type: "string",
							description:
								"Unique slug ID for the new node (e.g. 'hn-api-poller', 'company-wrangler', 'ai-classifier', 'severity-branch', 'holo-display', 'voice-announcer', 'slack-webhook', 'morning-cron')",
						},
						label: { type: "string", description: "Human-readable node label" },
						componentId: { type: "string", description: "System component ID" },
						specialKind: {
							type: "string",
							enum: [
								"cron-trigger",
								"http-source",
								"stream-source",
								"data-transform",
								"diff-watcher",
								"merge-join",
								"llm-transform",
								"condition-router",
								"approval-gate",
								"file-watcher",
								"data-store",
								"app-portal",
								"module-group",
								"intel-reader-display",
								"audio-output",
								"http-sink",
								"world-globe",
								"local-llm-provider",
								"adsb-aviation-stream",
								"ais-marine-stream",
								"local-agent-bridge",
								"os-architect",
								"coding-agent",
							],
						},
						streamProtocol: { type: "string", enum: ["sse", "websocket"] },
						diffKeyField: { type: "string" },
						diffThreshold: { type: "number" },
						diffEmitRemoved: { type: "boolean" },
						joinMode: { type: "string", enum: ["union", "inner-join", "geo-proximity-join"] },
						joinKeyField: { type: "string" },
						joinRadiusKm: { type: "number" },
						watchPath: { type: "string" },
						watchGlob: { type: "string" },
						approvalPrompt: { type: "string" },
						portalTitle: { type: "string" },
						portalHtml: { type: "string" },
						portalMode: { type: "string", enum: ["artifact", "dashboard"] },
						url: {
							type: "string",
							description:
								"For http-source: full public https:// JSON, GeoJSON, RSS/Atom, or text URL to poll live",
						},
						httpMethod: {
							type: "string",
							enum: ["GET", "POST"],
						},
						httpHeadersJson: {
							type: "string",
							description:
								"Optional JSON object of HTTP headers for http-source",
						},
						httpBodyJson: {
							type: "string",
							description: "Optional JSON string body for POST http-source",
						},
						parseAs: {
							type: "string",
							enum: ["auto", "json", "rss", "text"],
						},
						pollIntervalMs: {
							type: "number",
							description:
								"Polling cadence in milliseconds (min 15000, default 45000)",
						},
						extractPath: {
							type: "string",
							description:
								"For data-transform: dot-path to the array of items in upstream JSON (e.g. 'items', 'features', 'hits', 'data.children', 'results')",
						},
						fieldMapJson: {
							type: "string",
							description:
								'For data-transform: JSON string mapping output fields to dot-paths in each item, e.g. \'{"title":"name","summary":"description","url":"html_url","category":"repo","source":"GitHub","lat":"geo.lat","lng":"geo.lng"}\'',
						},
						filterExpr: {
							type: "string",
							description:
								"For data-transform: optional keyword or 'field=value' filter applied to items",
						},
						matchExpr: {
							type: "string",
							description:
								"For condition-router: expression routing matching records to output 0 (Matched) and non-matches to output 1 (Else), e.g. 'category=seismic' or 'summary=critical'",
						},
						transformCode: {
							type: "string",
							description:
								"For data-transform: optional pure JS expression/body receiving (items, raw) and returning an array of { title, summary, source, category, url, lat, lng, regionLabel } objects",
						},
						promptTemplate: {
							type: "string",
							description:
								"For llm-transform (AI Wrangler): instruction telling the LLM how to summarize, classify, score, or enrich incoming records (must return a JSON array of records)",
						},
						maxBatchItems: {
							type: "number",
							description:
								"For llm-transform: max records sent per LLM batch (1..10, default 5)",
						},
						dedupeKey: {
							type: "string",
							description:
								"For data-store: field name to deduplicate on (default 'title')",
						},
						maxRecords: {
							type: "number",
							description:
								"For data-store: max accumulated records (default 60)",
						},
						speakTemplate: {
							type: "string",
							description:
								"For audio-output: speech template using {title}, {summary}, {source}, {category}, {region}",
						},
						announceMode: {
							type: "string",
							enum: ["new-only", "latest"],
							description:
								"For audio-output: announce only newly arriving records ('new-only') or re-read latest ('latest')",
						},
						cooldownMs: {
							type: "number",
							description:
								"For audio-output: minimum ms between spoken announcements (default 15000)",
						},
						maxSpokenItems: {
							type: "number",
							description:
								"For audio-output: max records spoken per poll cycle (default 1)",
						},
						playChime: {
							type: "boolean",
							description:
								"For audio-output: play a subtle spatial chime before speaking (default true)",
						},
						webhookUrl: {
							type: "string",
							description:
								"For http-sink: destination http(s):// webhook or API URL",
						},
						webhookMethod: {
							type: "string",
							enum: ["POST", "PUT", "PATCH"],
							description: "For http-sink: HTTP method (default POST)",
						},
						webhookHeadersJson: {
							type: "string",
							description:
								"For http-sink: optional JSON object of outbound HTTP headers",
						},
						bodyTemplate: {
							type: "string",
							description:
								"For http-sink: payload template with {title}, {summary}, {source}, {category}, {url}, {lat}, {lng}, {region}, or {json}",
						},
						sendMode: {
							type: "string",
							enum: ["new-only", "latest"],
							description:
								"For http-sink: send only newly arriving records ('new-only') or re-send latest ('latest')",
						},
						maxSentItems: {
							type: "number",
							description:
								"For http-sink: max records dispatched per poll cycle (default 1)",
						},
						intervalSec: {
							type: "number",
							description:
								"For cron-trigger: cadence in seconds (min 10, default 60)",
						},
						enabled: {
							type: "boolean",
							description: "For cron-trigger: enable/disable periodic pulse",
						},
						payloadText: {
							type: "string",
							description:
								"For cron-trigger: text/goal emitted downstream (queued as a goal if wired to an agent)",
						},
						triggerLabel: {
							type: "string",
							description: "For cron-trigger: short label for emitted pulse records",
						},
						agentPresetId: {
							type: "string",
							enum: [
								"biscuit",
								"vesper",
								"warden",
								"sparky",
								"pathfinder",
								"zeta",
								"kestrel",
								"paladin",
							],
						},
						regionPreset: {
							type: "string",
							enum: ["tokyo", "europe", "us-west", "singapore", "global"],
						},
						gridX: { type: "number", description: "Optional grid X (-2 to 2)" },
						gridZ: { type: "number", description: "Optional grid Z (-2 to 2)" },
						systemPrompt: {
							type: "string",
							description: "System instructions for spawned agent nodes",
						},
						streamSource: {
							type: "string",
							enum: ["simulated", "opensky", "custom-url"],
						},
						streamUrl: { type: "string" },
						mcpUrl: { type: "string" },
						canMutateGraph: { type: "boolean" },
					},
					required: ["label"],
				},
			},
			{
				type: "function",
				name: "os_connect_nodes",
				description:
					"Wire a live 3D routed cable from an output port on sourceNodeId to an input port on targetNodeId. Port indices start at 0 (e.g. http-source out 0 -> data-transform in 0; data-transform out 0 -> data-store in 0 or intel-reader-display in 0; data-transform out 1 (Geo Points) -> world-globe in 0; data-store out 0 -> intel-reader-display in 0; LLM out 0 -> Agent in 0).",
				parameters: {
					type: "object",
					properties: {
						sourceNodeId: { type: "string" },
						sourcePort: { type: "number" },
						targetNodeId: { type: "string" },
						targetPort: { type: "number" },
						protocol: {
							type: "string",
							description:
								"Protocol tag such as 'https', 'sse', 'websocket', 'openai', 'mcp', 'kafka'",
						},
					},
					required: ["sourceNodeId", "targetNodeId"],
				},
			},
			{
				type: "function",
				name: "os_update_node_config",
				description:
					"Update live runtime configuration on an existing node (http-source URL/headers/parseAs/pollIntervalMs, data-transform extractPath/fieldMapJson/filterExpr/transformCode, data-store dedupeKey/maxRecords, region focus, system prompt, model, base URL, MCP URL).",
				parameters: {
					type: "object",
					properties: {
						nodeId: { type: "string" },
						url: { type: "string" },
						httpMethod: { type: "string", enum: ["GET", "POST"] },
						httpHeadersJson: { type: "string" },
						httpBodyJson: { type: "string" },
						parseAs: { type: "string", enum: ["auto", "json", "rss", "text"] },
						pollIntervalMs: { type: "number" },
						extractPath: { type: "string" },
						fieldMapJson: { type: "string" },
						filterExpr: { type: "string" },
						matchExpr: { type: "string" },
						transformCode: { type: "string" },
						promptTemplate: { type: "string" },
						maxBatchItems: { type: "number" },
						dedupeKey: { type: "string" },
						maxRecords: { type: "number" },
						speakTemplate: { type: "string" },
						announceMode: { type: "string", enum: ["new-only", "latest"] },
						cooldownMs: { type: "number" },
						maxSpokenItems: { type: "number" },
						playChime: { type: "boolean" },
						webhookUrl: { type: "string" },
						webhookMethod: { type: "string", enum: ["POST", "PUT", "PATCH"] },
						webhookHeadersJson: { type: "string" },
						bodyTemplate: { type: "string" },
						sendMode: { type: "string", enum: ["new-only", "latest"] },
						maxSentItems: { type: "number" },
						intervalSec: { type: "number" },
						enabled: { type: "boolean" },
						payloadText: { type: "string" },
						triggerLabel: { type: "string" },
						regionPreset: {
							type: "string",
							enum: ["tokyo", "europe", "us-west", "singapore", "global"],
						},
						systemPrompt: { type: "string" },
						model: { type: "string" },
						baseUrl: { type: "string" },
						streamSource: {
							type: "string",
							enum: ["simulated", "opensky", "custom-url"],
						},
						streamUrl: { type: "string" },
						mcpUrl: { type: "string" },
						canMutateGraph: { type: "boolean" },
					},
					required: ["nodeId"],
				},
			},
			{
				type: "function",
				name: "os_remove_node",
				description:
					"Remove a node and all connected cables from the 3D board.",
				parameters: {
					type: "object",
					properties: { nodeId: { type: "string" } },
					required: ["nodeId"],
				},
			},
			{
				type: "function",
				name: "os_disconnect_edge",
				description:
					"Disconnect a 3D routed cable by edgeId or by sourceNodeId + targetNodeId.",
				parameters: {
					type: "object",
					properties: {
						edgeId: { type: "string" },
						sourceNodeId: { type: "string" },
						targetNodeId: { type: "string" },
					},
				},
			},
			{
				type: "function",
				name: "os_convene_council",
				description:
					"Convene a 2–3 robot Spatial Council (e.g. Biscuit as Architect, Warden as Critic, Pathfinder as Researcher) to deliberate aloud over a shared Mission Blackboard and synthesize a consensus plan.",
				parameters: {
					type: "object",
					properties: {
						topic: {
							type: "string",
							description: "The question, design decision, or mission for the council to debate.",
						},
						roles: {
							type: "array",
							items: { type: "string" },
							description: "Optional role assignments (e.g. ['Architect', 'Risk Critic', 'Researcher']).",
						},
					},
					required: ["topic"],
				},
			},
			{
				type: "function",
				name: "os_deploy_coding_agent",
				description:
					"Deploy Forge · Coding Agent (100% local MTPLX Qwen 4) on one of three tiers: 'artifact' (standalone scripts/dashboards/utilities), 'mcp_tool' (builds, tests, launches & hot-mounts a brand-new JSON-RPC 2.0 MCP tool server onto the 3D board), or 'self_evolution' (edits Observatory's own codebase inside an isolated git worktree with 4-stage verification, autonomous merge, and 15s canary auto-rollback). Use pipelines for data/feeds; use Forge for real software, new MCP tools, or Observatory code upgrades.",
				parameters: {
					type: "object",
					properties: {
						tier: {
							type: "string",
							enum: ["artifact", "mcp_tool", "self_evolution"],
						},
						title: { type: "string" },
						specification: { type: "string" },
						targetFiles: {
							type: "array",
							items: { type: "string" },
						},
						autoConnectToNodeId: { type: "string" },
					},
					required: ["tier", "title", "specification"],
				},
			},
			{
				type: "function",
				name: "os_inspect_coding_missions",
				description:
					"Inspect active/recent Forge coding missions, diff stats, verification gates, and running self-built Tier 2 MCP tool servers.",
				parameters: {
					type: "object",
					properties: {
						missionId: { type: "string" },
					},
				},
			},
			{
				type: "function",
				name: "os_rollback_self_evolution",
				description:
					"Roll back Observatory's codebase to a known-good git snapshot via coding-sidecar.",
				parameters: {
					type: "object",
					properties: {
						ref: { type: "string" },
					},
				},
			},
		);
	}

	if (req.allowExternalTools !== false) {
		tools.push(
			{
				type: "function",
				name: "ext_web_search",
				description:
					"Search the live web via DuckDuckGo (plus Wikipedia fallback) to discover public JSON/GeoJSON/RSS APIs, company data sources, documentation, news feeds, or real-world facts.",
				parameters: {
					type: "object",
					properties: {
						query: {
							type: "string",
							description:
								"Web search query (e.g. 'free public JSON API company filings', 'RSS feed AI research papers', 'public GeoJSON world events API')",
						},
					},
					required: ["query"],
				},
			},
			{
				type: "function",
				name: "ext_browse_page",
				description:
					"Open and read any web page (headless browser reader). Extracts page title, clean readable text, auto-discovered RSS/Atom/JSON feeds (<link rel='alternate'>), and API/documentation URLs so you can find exact endpoints to wire into http-source nodes.",
				parameters: {
					type: "object",
					properties: {
						url: {
							type: "string",
							description: "Full http:// or https:// web page URL to browse",
						},
					},
					required: ["url"],
				},
			},
			{
				type: "function",
				name: "ext_http_fetch",
				description:
					"Test/probe any live external HTTP GET or POST endpoint from the server before wiring it into an http-source 3D node. Returns HTTP status, detected format (json/rss/atom/html/text), top-level JSON keys, array paths, item count, and a sample item so you know the exact schema for your data-transform node.",
				parameters: {
					type: "object",
					properties: {
						url: {
							type: "string",
							description: "Full http:// or https:// API or feed URL",
						},
						method: { type: "string", enum: ["GET", "POST"] },
						headersJson: {
							type: "string",
							description: "Optional JSON object of request headers",
						},
						body: {
							type: "string",
							description: "Optional JSON string request body for POST",
						},
					},
					required: ["url"],
				},
			},
			{
				type: "function",
				name: "ext_vision_analyze",
				description:
					"Analyze an image data URL (screenshot, chart, diagram, or 3D canvas capture) using the connected local VLM (e.g. Qwen2.5-VL / LLaVA).",
				parameters: {
					type: "object",
					properties: {
						imageDataUrl: { type: "string", description: "Base64 data:image/* URL" },
						prompt: { type: "string", description: "Specific question or extraction instruction" },
					},
					required: ["imageDataUrl"],
				},
			},
		);
	}

	if (req.allowLocalShell) {
		tools.push({
			type: "function",
			name: "ext_shell_command",
			description:
				"Run a local host shell command (enabled explicitly by operator on this agent) with a 10s timeout. Use for inspecting local services, git status, files, or running local CLI tools.",
			parameters: {
				type: "object",
				properties: {
					command: { type: "string", description: "Shell command to execute" },
				},
				required: ["command"],
			},
		});
	}

	// Register every discovered tool from connected MCP Server / Local Agent Bridge nodes!
	const mcpServers = req.connectedMcpServers ?? [];
	mcpServers.forEach((srv, idx) => {
		for (const mt of srv.tools) {
			const safeToolName = mt.name.replace(/[^a-zA-Z0-9_-]/g, "_");
			const fnName = `mcp__s${idx}__${safeToolName}`.slice(0, 64);
			let params: Record<string, unknown> = {
				type: "object",
				properties: {},
			};
			if (mt.inputSchemaJson) {
				try {
					const parsed = JSON.parse(mt.inputSchemaJson);
					if (parsed && typeof parsed === "object") {
						params = parsed as Record<string, unknown>;
					}
				} catch {
					// keep default empty object schema
				}
			}
			mcpLookup.set(fnName, {
				serverUrl: srv.url,
				serverLabel: srv.label,
				toolName: mt.name,
			});
			tools.push({
				type: "function",
				name: fnName,
				description: `[MCP: ${srv.label}] ${mt.description || `Invoke MCP tool ${mt.name}`}`,
				parameters: params,
			});
		}
	});

	return tools;
}

function decodeXmlEntities(raw: string): string {
	return raw
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
		.replace(/<[^>]+>/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;|&#x27;/g, "'")
		.replace(/&nbsp;/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

interface ParsedFeedEntry {
	title: string;
	summary: string;
	url: string;
	publishedAt: string;
	author?: string;
}

/**
 * Generic RSS 2.0 (<item>) + Atom (<entry>) XML feed parser.
 * Works on any public news, blog, podcast, GitHub releases, ArXiv, or SEC EDGAR feed.
 */
function parseXmlFeedItems(xml: string, maxItems = 25): ParsedFeedEntry[] {
	const items: ParsedFeedEntry[] = [];
	const rssBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
	for (const block of rssBlocks.slice(0, maxItems)) {
		const title = decodeXmlEntities(
			block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
		);
		if (!title) continue;
		const desc = decodeXmlEntities(
			block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ??
				block.match(
					/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i,
				)?.[1] ??
				"",
		);
		const link = decodeXmlEntities(
			block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ??
				block.match(/<guid[^>]*>(https?:\/\/[^<]+)<\/guid>/i)?.[1] ??
				"",
		);
		const pub = decodeXmlEntities(
			block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ??
				block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i)?.[1] ??
				"",
		);
		const author = decodeXmlEntities(
			block.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i)?.[1] ??
				block.match(/<author[^>]*>([\s\S]*?)<\/author>/i)?.[1] ??
				"",
		);
		items.push({
			title,
			summary: desc.slice(0, 320),
			url: link,
			publishedAt: pub,
			author: author || undefined,
		});
	}
	if (items.length > 0) return items;

	// Atom <entry> fallback (ArXiv, GitHub Releases, SEC EDGAR, Reddit Atom, etc.)
	const atomBlocks = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
	for (const block of atomBlocks.slice(0, maxItems)) {
		const title = decodeXmlEntities(
			block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
		);
		if (!title) continue;
		const summary = decodeXmlEntities(
			block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ??
				block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] ??
				"",
		);
		const hrefMatch =
			block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i) ??
			block.match(/<id[^>]*>(https?:\/\/[^<]+)<\/id>/i);
		const updated = decodeXmlEntities(
			block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ??
				block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)?.[1] ??
				"",
		);
		const author = decodeXmlEntities(
			block.match(/<author[^>]*>[\s\S]*?<name[^>]*>([\s\S]*?)<\/name>/i)?.[1] ??
				"",
		);
		items.push({
			title,
			summary: summary.slice(0, 320),
			url: decodeXmlEntities(hrefMatch?.[1] ?? ""),
			publishedAt: updated,
			author: author || undefined,
		});
	}
	return items;
}

function parseCustomHeaders(raw?: string): Record<string, string> {
	if (!raw?.trim()) return {};
	try {
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			const out: Record<string, string> = {};
			for (const [k, v] of Object.entries(parsed)) {
				if (typeof v === "string") out[k] = v;
			}
			return out;
		}
	} catch {
		// Ignore malformed headers JSON
	}
	return {};
}

function inspectJsonStructure(parsed: unknown): {
	topLevelKeys: string[];
	arrayPaths: string[];
	itemCount: number;
	sampleItem?: unknown;
} {
	if (Array.isArray(parsed)) {
		return {
			topLevelKeys: [],
			arrayPaths: [""],
			itemCount: parsed.length,
			sampleItem: parsed[0],
		};
	}
	if (!parsed || typeof parsed !== "object") {
		return { topLevelKeys: [], arrayPaths: [], itemCount: 0 };
	}
	const obj = parsed as Record<string, unknown>;
	const topLevelKeys = Object.keys(obj).slice(0, 20);
	const arrayPaths: string[] = [];
	let bestArr: unknown[] | null = null;

	const scan = (
		node: Record<string, unknown>,
		prefix: string,
		depth: number,
	) => {
		for (const [k, v] of Object.entries(node)) {
			const p = prefix ? `${prefix}.${k}` : k;
			if (Array.isArray(v)) {
				arrayPaths.push(p);
				if (!bestArr || v.length > bestArr.length) bestArr = v;
			} else if (depth < 2 && v && typeof v === "object") {
				scan(v as Record<string, unknown>, p, depth + 1);
			}
		}
	};
	scan(obj, "", 0);

	return {
		topLevelKeys,
		arrayPaths: arrayPaths.slice(0, 8),
		itemCount: bestArr ? (bestArr as unknown[]).length : 1,
		sampleItem: bestArr ? (bestArr as unknown[])[0] : obj,
	};
}

function detectFormat(
	rawText: string,
	contentType: string,
	hint: "auto" | "json" | "rss" | "text" = "auto",
): "json" | "rss" | "atom" | "html" | "text" {
	if (hint === "json") return "json";
	if (hint === "rss") return rawText.includes("<entry") ? "atom" : "rss";
	if (hint === "text") return "text";
	const ct = contentType.toLowerCase();
	const trimmed = rawText.trimStart();
	if (
		ct.includes("json") ||
		trimmed.startsWith("{") ||
		trimmed.startsWith("[")
	) {
		return "json";
	}
	if (
		ct.includes("rss") ||
		ct.includes("atom") ||
		ct.includes("xml") ||
		trimmed.startsWith("<?xml") ||
		trimmed.startsWith("<rss") ||
		trimmed.startsWith("<feed")
	) {
		if (/<item\b/i.test(rawText)) return "rss";
		if (/<entry\b/i.test(rawText)) return "atom";
	}
	if (ct.includes("html") || /^<!doctype html|^<html/i.test(trimmed)) {
		return "html";
	}
	return "text";
}

/**
 * Generic API / feed prober for the agent (`ext_http_fetch`).
 * Tests any live endpoint and inspects its JSON or RSS/Atom schema so the agent
 * can design an exact `http-source` + `data-transform` 3D pipeline.
 */
async function runExternalHttpFetch(
	args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	const url = String(args.url ?? "").trim();
	if (!/^https?:\/\//i.test(url)) {
		return { ok: false, error: "URL must start with http:// or https://" };
	}
	const { fetchWithRedirectGuard } = await import("./warden-policy");
	const { hasVaultRef } = await import("./secrets-vault");
	const method =
		String(args.method ?? "GET").toUpperCase() === "POST" ? "POST" : "GET";
	const body = typeof args.body === "string" ? args.body : undefined;
	const rawHeaders = typeof args.headersJson === "string" ? args.headersJson : undefined;
	if (hasVaultRef(rawHeaders)) {
		return {
			ok: false,
			error:
				"Warden blocked vault:// secret resolution in ad-hoc ext_http_fetch. Store credentials on a configured http-source or http-sink node instead.",
		};
	}
	const customHeaders = parseCustomHeaders(rawHeaders);
	try {
		const res = await fetchWithRedirectGuard(
			url,
			{
				method,
				headers: {
					"User-Agent":
						"Observatory-Spatial-OS/1.0 (https://github.com/theapemachine/observatory)",
					Accept:
						"application/json, application/rss+xml, application/atom+xml, application/xml, text/plain, */*",
					...(body ? { "Content-Type": "application/json" } : {}),
					...customHeaders,
				},
				body: method === "POST" ? body : undefined,
			},
			{ kind: "fetch", timeoutMs: 9000 },
		);
		const contentType = res.headers.get("content-type") ?? "";
		const rawText = await res.text();
		const format = detectFormat(rawText, contentType, "auto");

		if (format === "json") {
			try {
				const parsed = JSON.parse(rawText);
				const schema = inspectJsonStructure(parsed);
				return {
					ok: res.ok,
					status: res.status,
					contentType,
					detectedFormat: "json",
					topLevelKeys: schema.topLevelKeys,
					arrayPaths: schema.arrayPaths,
					itemCount: schema.itemCount,
					sampleItem: truncateText(
						JSON.stringify(schema.sampleItem ?? null),
						1800,
					),
					bodyPreview: truncateText(rawText, 1200),
				};
			} catch {
				// Fall through to raw text
			}
		}

		if (format === "rss" || format === "atom") {
			const feedItems = parseXmlFeedItems(rawText, 10);
			return {
				ok: res.ok,
				status: res.status,
				contentType,
				detectedFormat: format,
				itemCount: feedItems.length,
				arrayPaths: ["items"],
				sampleItem: feedItems[0] ?? null,
				sampleTitles: feedItems.slice(0, 4).map((x) => x.title),
			};
		}

		return {
			ok: res.ok,
			status: res.status,
			contentType,
			detectedFormat: format,
			bodyPreview: truncateText(rawText, 3200),
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "HTTP fetch failed",
		};
	}
}

function unwrapDuckDuckGoHref(href: string): string {
	const cleaned = decodeXmlEntities(href);
	try {
		const full = cleaned.startsWith("//")
			? `https:${cleaned}`
			: cleaned.startsWith("/")
				? `https://duckduckgo.com${cleaned}`
				: cleaned;
		const parsed = new URL(full);
		const uddg = parsed.searchParams.get("uddg");
		if (uddg) return uddg;
		return full;
	} catch {
		return cleaned;
	}
}

/**
 * Real open-web search via DuckDuckGo HTML organic results + Instant Answers +
 * Wikipedia fallback so agents can discover public APIs, RSS feeds, company docs,
 * and live data sources for ANY user domain.
 */
async function runExternalWebSearch(
	query: string,
): Promise<Record<string, unknown>> {
	const clean = query.trim();
	if (!clean) return { ok: false, error: "Empty query" };

	const results: Array<{
		title: string;
		snippet: string;
		url: string;
		engine: string;
	}> = [];
	const seenUrls = new Set<string>();
	const pushUnique = (item: {
		title: string;
		snippet: string;
		url: string;
		engine: string;
	}) => {
		const key = item.url || item.title;
		if (!item.title || seenUrls.has(key)) return;
		seenUrls.add(key);
		results.push(item);
	};

	await Promise.all([
		// 1. DuckDuckGo HTML organic search (real web links & snippets, zero API key!)
		(async () => {
			try {
				const ddgHtmlRes = await fetchWithTimeout(
					`https://html.duckduckgo.com/html/?q=${encodeURIComponent(clean)}`,
					{
						method: "GET",
						headers: {
							"User-Agent":
								"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
							Accept: "text/html,application/xhtml+xml",
							"Accept-Language": "en-US,en;q=0.9",
						},
					},
					6500,
				);
				if (!ddgHtmlRes.ok) return;
				const html = await ddgHtmlRes.text();
				const linkMatches = [
					...html.matchAll(
						/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
					),
				];
				const snippetMatches = [
					...html.matchAll(
						/<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi,
					),
				];
				for (let i = 0; i < Math.min(linkMatches.length, 6); i++) {
					const url = unwrapDuckDuckGoHref(linkMatches[i][1]);
					const title = decodeXmlEntities(linkMatches[i][2]);
					const snippet = decodeXmlEntities(snippetMatches[i]?.[1] ?? "");
					if (title && /^https?:\/\//i.test(url)) {
						pushUnique({ title, snippet, url, engine: "duckduckgo" });
					}
				}
			} catch {
				// Fall through to Instant Answers & Wikipedia
			}
		})(),
		// 2. DuckDuckGo Instant Answer API
		(async () => {
			try {
				const ddgRes = await fetchWithTimeout(
					`https://api.duckduckgo.com/?q=${encodeURIComponent(clean)}&format=json&no_html=1&skip_disambig=1`,
					{
						method: "GET",
						headers: { "User-Agent": "Observatory-Spatial-OS/1.0" },
					},
					4500,
				);
				if (!ddgRes.ok) return;
				const ddg = (await ddgRes.json()) as {
					Heading?: string;
					AbstractText?: string;
					AbstractURL?: string;
					RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
				};
				if (ddg.AbstractText) {
					pushUnique({
						title: ddg.Heading || clean,
						snippet: ddg.AbstractText,
						url: ddg.AbstractURL || "",
						engine: "ddg-instant",
					});
				}
				for (const rt of (ddg.RelatedTopics ?? []).slice(0, 3)) {
					if (rt.Text && rt.FirstURL) {
						pushUnique({
							title: rt.Text.split(" - ")[0]?.slice(0, 80) || "Related",
							snippet: rt.Text,
							url: rt.FirstURL,
							engine: "ddg-instant",
						});
					}
				}
			} catch {
				// Ignore
			}
		})(),
		// 3. Wikipedia Search API (reliable structured fallback for entities, companies, concepts)
		(async () => {
			try {
				const wikiRes = await fetchWithTimeout(
					`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean)}&srlimit=3&utf8=1&format=json`,
					{
						method: "GET",
						headers: {
							"User-Agent":
								"Observatory-Spatial-OS/1.0 (https://github.com/theapemachine/observatory)",
							Accept: "application/json",
						},
					},
					4500,
				);
				if (!wikiRes.ok) return;
				const wJson = (await wikiRes.json()) as {
					query?: { search?: Array<{ title?: string; snippet?: string }> };
				};
				for (const hit of wJson.query?.search ?? []) {
					const title = hit.title ?? "";
					if (!title) continue;
					pushUnique({
						title,
						snippet: decodeXmlEntities(hit.snippet ?? ""),
						url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
						engine: "wikipedia",
					});
				}
			} catch {
				// Ignore
			}
		})(),
	]);

	return {
		ok: results.length > 0,
		query: clean,
		count: results.length,
		results: results.slice(0, 8),
	};
}

/**
 * Headless web-page browser tool (`ext_browse_page`).
 * Reads any webpage, auto-discovers RSS/Atom/JSON feeds & API links, and strips
 * boilerplate HTML so the agent can explore API docs, news sites, or company pages.
 */
async function runExternalBrowsePage(
	rawUrl: string,
): Promise<Record<string, unknown>> {
	const url = rawUrl.trim();
	if (!/^https?:\/\//i.test(url)) {
		return { ok: false, error: "URL must start with http:// or https://" };
	}
	const { fetchWithRedirectGuard } = await import("./warden-policy");
	try {
		const res = await fetchWithRedirectGuard(
			url,
			{
				method: "GET",
				headers: {
					"User-Agent":
						"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
					Accept:
						"text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
				},
			},
			{ kind: "fetch", timeoutMs: 9000 },
		);
		const html = await res.text();
		const base = new URL(res.url || url);
		const resolveHref = (href: string): string | null => {
			try {
				const abs = new URL(href, base).toString();
				return /^https?:\/\//i.test(abs) ? abs : null;
			} catch {
				return null;
			}
		};

		const title = decodeXmlEntities(
			html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
		);

		// Auto-discover RSS / Atom / JSON alternate feeds declared in <head>
		const discoveredFeeds: Array<{ title: string; type: string; url: string }> =
			[];
		for (const m of html.matchAll(
			/<link\b[^>]*rel=["'][^"']*alternate[^"']*["'][^>]*>/gi,
		)) {
			const tag = m[0];
			const type = tag.match(/type=["']([^"']+)["']/i)?.[1] ?? "";
			const href = tag.match(/href=["']([^"']+)["']/i)?.[1] ?? "";
			const feedTitle = tag.match(/title=["']([^"']+)["']/i)?.[1] ?? "";
			if (/rss|atom|xml|json/i.test(type) && href) {
				const abs = resolveHref(href);
				if (abs)
					discoveredFeeds.push({
						title: decodeXmlEntities(feedTitle) || type,
						type,
						url: abs,
					});
			}
		}

		// Extract prominent API / feed / data / documentation links
		const apiLinks: Array<{ label: string; url: string }> = [];
		const seen = new Set<string>();
		for (const m of html.matchAll(
			/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi,
		)) {
			const abs = resolveHref(m[1]);
			if (!abs || seen.has(abs)) continue;
			const label = decodeXmlEntities(m[2]).slice(0, 72);
			const looksApi =
				/api|json|rss|feed|xml|endpoint|geojson|docs|github\.com|v1\/|v2\/|data/i.test(
					`${abs} ${label}`,
				);
			if (looksApi || apiLinks.length < 8) {
				seen.add(abs);
				apiLinks.push({ label: label || abs, url: abs });
			}
			if (apiLinks.length >= 16) break;
		}

		const readableText = decodeXmlEntities(
			html
				.replace(/<script\b[\s\S]*?<\/script>/gi, " ")
				.replace(/<style\b[\s\S]*?<\/style>/gi, " ")
				.replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
				.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " "),
		);

		return {
			ok: res.ok,
			status: res.status,
			finalUrl: res.url || url,
			title,
			discoveredFeeds: discoveredFeeds.slice(0, 8),
			links: apiLinks,
			text: truncateText(readableText, 3600),
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Browse failed",
		};
	}
}

async function runLocalShellCommand(
	command: string,
): Promise<Record<string, unknown>> {
	const trimmed = command.trim();
	if (!trimmed) return { ok: false, error: "Empty command" };
	try {
		const modName = "node:child_process";
		const cp = (await import(/* @vite-ignore */ modName)) as {
			exec: (
				cmd: string,
				opts: { timeout: number; maxBuffer: number },
				cb: (
					err: { code?: number; message?: string } | null,
					stdout: string,
					stderr: string,
				) => void,
			) => void;
		};
		return await new Promise<Record<string, unknown>>((resolve) => {
			cp.exec(
				trimmed,
				{ timeout: 10000, maxBuffer: 512 * 1024 },
				(err, stdout, stderr) => {
					resolve({
						ok: !err,
						exitCode: err?.code ?? 0,
						stdout: truncateText(stdout ?? "", 3200),
						stderr: truncateText(stderr ?? err?.message ?? "", 1500),
					});
				},
			);
		});
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Shell execution unavailable",
		};
	}
}

async function invokeMcpServerTool(
	url: string,
	toolName: string,
	args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	try {
		const { fetchWithRedirectGuard } = await import("./warden-policy");
		const res = await fetchWithRedirectGuard(
			url,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json, text/event-stream",
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: Date.now(),
					method: "tools/call",
					params: {
						name: toolName,
						arguments: args,
					},
				}),
			},
			{ kind: "llm", timeoutMs: 10000 },
		);
		if (!res.ok) {
			return { ok: false, error: `MCP HTTP ${res.status}` };
		}
		const json = (await res.json()) as {
			result?: {
				content?: Array<{ type?: string; text?: string }>;
				isError?: boolean;
			};
			error?: { message?: string };
		};
		if (json.error) {
			return { ok: false, error: json.error.message ?? "MCP error" };
		}
		const contentText = (json.result?.content ?? [])
			.map((c) => c.text ?? JSON.stringify(c))
			.join("\n");
		return {
			ok: !json.result?.isError,
			output: truncateText(
				contentText || JSON.stringify(json.result ?? {}),
				4000,
			),
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "MCP invocation failed",
		};
	}
}

/**
 * Calls the OpenAI Responses API (`POST {v1Base}/responses`), and automatically
 * translates to Chat Completions (`POST {v1Base}/chat/completions`) ONLY if the
 * server responds with 404/405/501 (older local server) or if the user explicitly
 * configured `apiSchema: "chat-completions"`.
 */
async function callModelTurn(params: {
	v1Base: string;
	apiSchema: ApiSchemaKind;
	model: string;
	apiKey?: string;
	reasoningEffort?: "low" | "medium" | "high";
	instructions: string;
	input: ResponsesInputItem[];
	tools: ResponsesFunctionTool[];
}): Promise<ParsedModelTurn> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (params.apiKey) {
		headers.Authorization = `Bearer ${params.apiKey}`;
	}

	const tryResponsesApi = async (): Promise<
		| { kind: "ok"; parsed: ParsedModelTurn }
		| { kind: "unsupported"; status: number; detail: string }
		| { kind: "error"; detail: string }
	> => {
		const endpoint = `${params.v1Base}/responses`;
		const body: Record<string, unknown> = {
			model: params.model,
			instructions: params.instructions,
			input: params.input,
		};
		if (params.tools.length > 0) {
			body.tools = params.tools;
			body.tool_choice = "auto";
		}
		if (params.reasoningEffort) {
			body.reasoning = { effort: params.reasoningEffort };
		}

		const res = await fetchWithTimeout(
			endpoint,
			{
				method: "POST",
				headers,
				body: JSON.stringify(body),
			},
			35000,
		);

		if (res.status === 404 || res.status === 405 || res.status === 501) {
			const detail = truncateText(await res.text(), 300);
			return { kind: "unsupported", status: res.status, detail };
		}

		if (!res.ok) {
			const errBody = truncateText(await res.text(), 400);
			return {
				kind: "error",
				detail: `POST ${endpoint} returned HTTP ${res.status}: ${errBody}`,
			};
		}

		const json = (await res.json()) as {
			status?: string;
			incomplete_details?: { reason?: string };
			output_text?: string;
			output?: Array<{
				type?: string;
				id?: string;
				call_id?: string;
				name?: string;
				arguments?: string;
				content?: Array<{ type?: string; text?: string }>;
			}>;
			usage?: {
				input_tokens?: number;
				output_tokens?: number;
				total_tokens?: number;
			};
		};

		const textChunks: string[] = [];
		const functionCalls: ParsedModelTurn["functionCalls"] = [];

		for (const item of json.output ?? []) {
			if (item.type === "function_call" && item.name) {
				functionCalls.push({
					callId:
						item.call_id ||
						item.id ||
						`call_${Date.now()}_${functionCalls.length}`,
					name: item.name,
					argumentsRaw:
						typeof item.arguments === "string"
							? item.arguments
							: JSON.stringify(item.arguments ?? {}),
				});
			} else if (item.type === "message") {
				for (const part of item.content ?? []) {
					if (
						(part.type === "output_text" || part.type === "text") &&
						part.text
					) {
						textChunks.push(part.text);
					}
				}
			}
		}

		const text = textChunks.join("\n").trim() || json.output_text?.trim() || "";
		const promptTokens = json.usage?.input_tokens ?? 0;
		const tokens =
			json.usage?.total_tokens ??
			promptTokens + (json.usage?.output_tokens ?? 0);
		const isIncomplete =
			json.status === "incomplete" ||
			json.incomplete_details?.reason === "max_output_tokens" ||
			json.incomplete_details?.reason === "length";

		return {
			kind: "ok",
			parsed: {
				wireProtocol: "openai-responses",
				endpoint,
				text,
				functionCalls,
				tokens,
				promptTokens,
				finishReason: isIncomplete ? "length" : "stop",
				incomplete: isIncomplete,
			},
		};
	};

	const tryChatCompletions = async (): Promise<ParsedModelTurn> => {
		const endpoint = `${params.v1Base}/chat/completions`;
		// Translate Responses API `input[]` items cleanly into Chat Completions `messages[]`
		const messages: Array<Record<string, unknown>> = [
			{ role: "system", content: params.instructions },
		];
		let pendingToolCalls: Array<Record<string, unknown>> = [];

		const flushPendingAssistantCalls = () => {
			if (pendingToolCalls.length > 0) {
				messages.push({
					role: "assistant",
					content: null,
					tool_calls: pendingToolCalls,
				});
				pendingToolCalls = [];
			}
		};

		for (const item of params.input) {
			if (item.type === "message") {
				flushPendingAssistantCalls();
				messages.push({
					role: item.role ?? "user",
					content: item.content ?? "",
				});
			} else if (item.type === "function_call") {
				pendingToolCalls.push({
					id: item.call_id ?? `call_${messages.length}`,
					type: "function",
					function: {
						name: item.name ?? "",
						arguments: item.arguments ?? "{}",
					},
				});
			} else if (item.type === "function_call_output") {
				flushPendingAssistantCalls();
				messages.push({
					role: "tool",
					tool_call_id: item.call_id ?? "",
					content: item.output ?? "{}",
				});
			}
		}
		flushPendingAssistantCalls();

		const chatTools = params.tools.map((t) => ({
			type: "function",
			function: {
				name: t.name,
				description: t.description,
				parameters: t.parameters,
			},
		}));

		const res = await fetchWithTimeout(
			endpoint,
			{
				method: "POST",
				headers,
				body: JSON.stringify({
					model: params.model,
					messages,
					tools: chatTools.length > 0 ? chatTools : undefined,
					tool_choice: chatTools.length > 0 ? "auto" : undefined,
				}),
			},
			35000,
		);

		if (!res.ok) {
			const errBody = truncateText(await res.text(), 400);
			throw new Error(
				`POST ${endpoint} returned HTTP ${res.status}: ${errBody}`,
			);
		}

		const json = (await res.json()) as {
			choices?: Array<{
				finish_reason?: string | null;
				message?: {
					content?: string | null;
					tool_calls?: Array<{
						id?: string;
						function?: { name?: string; arguments?: string };
					}>;
				};
			}>;
			usage?: {
				prompt_tokens?: number;
				completion_tokens?: number;
				total_tokens?: number;
			};
		};

		const choice = json.choices?.[0];
		const msg = choice?.message;
		const finishReason = (choice?.finish_reason ?? "stop").toLowerCase();
		const functionCalls: ParsedModelTurn["functionCalls"] = (
			msg?.tool_calls ?? []
		).map((tc, i) => ({
			callId: tc.id || `call_${Date.now()}_${i}`,
			name: tc.function?.name ?? "",
			argumentsRaw: tc.function?.arguments ?? "{}",
		}));
		const promptTokens = json.usage?.prompt_tokens ?? 0;

		return {
			wireProtocol: "chat-completions",
			endpoint,
			text: (msg?.content ?? "").trim(),
			functionCalls,
			tokens:
				json.usage?.total_tokens ??
				promptTokens + (json.usage?.completion_tokens ?? 0),
			promptTokens,
			finishReason,
			incomplete: finishReason === "length" || finishReason === "max_tokens",
		};
	};

	if (params.apiSchema === "chat-completions") {
		return await tryChatCompletions();
	}

	const primary = await tryResponsesApi();
	if (primary.kind === "ok") return primary.parsed;
	if (primary.kind === "unsupported") {
		// Server doesn't implement /v1/responses yet (e.g. older Ollama/vLLM) — fall back transparently
		return await tryChatCompletions();
	}
	throw new Error(primary.detail);
}

export function estimateResponsesInputTokens(
	inputItems: ReadonlyArray<ResponsesInputItem>,
	instructions = "",
	lastPromptTokens = 0,
): number {
	let chars = instructions.length;
	for (const item of inputItems) {
		chars += 16;
		if (item.content) chars += item.content.length;
		if (item.name) chars += item.name.length;
		if (item.arguments) chars += item.arguments.length;
		if (item.output) chars += item.output.length;
	}
	return Math.max(Math.ceil(chars / 3.5), lastPromptTokens || 0);
}

/**
 * Prunes older `function_call` argument blobs and `function_call_output` bodies
 * beyond the recent `keepRecentTurns` turns, and compacts middle history into a
 * structured `<compacted_state>` summary when token usage exceeds ~75% of the
 * model's context window or when `force === true` (e.g. after a context-overflow HTTP 400).
 */
export async function compactResponsesInput(
	inputItems: ResponsesInputItem[],
	opts?: {
		keepRecentTurns?: number;
		contextWindow?: number;
		promptTokens?: number;
		instructions?: string;
		force?: boolean;
		summarizeFn?: (transcript: string) => Promise<string>;
	},
): Promise<{
	items: ResponsesInputItem[];
	compacted: boolean;
	estimatedTokens: number;
}> {
	const keepRecentTurns = opts?.keepRecentTurns ?? 4;
	const contextWindow = Math.max(4096, opts?.contextWindow ?? 32_768);
	const instructions = opts?.instructions ?? "";

	// Identify turn boundaries via `function_call_output` items
	const outputIndices: number[] = [];
	for (let i = 0; i < inputItems.length; i++) {
		if (inputItems[i]?.type === "function_call_output") {
			outputIndices.push(i);
		}
	}

	let pruneCutoff = 0;
	if (outputIndices.length > keepRecentTurns) {
		pruneCutoff = outputIndices[outputIndices.length - keepRecentTurns];
		// Back up so we keep the matching `function_call` items for that recent turn
		while (
			pruneCutoff > 0 &&
			inputItems[pruneCutoff - 1]?.type === "function_call"
		) {
			pruneCutoff--;
		}
	}

	// Tier A: prune large old function_call arguments & function_call_output bodies
	const pruned: ResponsesInputItem[] = inputItems.map((item, idx) => {
		if (idx >= pruneCutoff) return { ...item };
		if (
			item.type === "function_call" &&
			typeof item.arguments === "string" &&
			item.arguments.length > 340
		) {
			return {
				...item,
				arguments: JSON.stringify({
					_compactedTool: item.name ?? "tool",
					compactedBytes: item.arguments.length,
					note: "[Older tool arguments compacted]",
				}),
			};
		}
		if (
			item.type === "function_call_output" &&
			typeof item.output === "string" &&
			item.output.length > 420
		) {
			return {
				...item,
				output: `[Compacted ${item.output.length} chars from ${item.call_id ?? "tool"}: ${item.output.slice(0, 140)}…]`,
			};
		}
		return { ...item };
	});

	const estimated = estimateResponsesInputTokens(
		pruned,
		instructions,
		opts?.promptTokens ?? 0,
	);
	const threshold = Math.floor(contextWindow * 0.75);

	if (!opts?.force && estimated < threshold) {
		return { items: pruned, compacted: false, estimatedTokens: estimated };
	}

	// Tier B: summarize middle span while keeping initial user prompt(s) and recent tail
	let headEnd = 1;
	while (
		headEnd < pruned.length &&
		headEnd < 3 &&
		pruned[headEnd]?.type === "message"
	) {
		headEnd++;
	}
	const tailStart =
		pruneCutoff > headEnd
			? pruneCutoff
			: Math.max(headEnd, pruned.length - Math.min(4, pruned.length - headEnd));
	let safeTailStart = tailStart;
	while (
		safeTailStart < pruned.length &&
		pruned[safeTailStart]?.type === "function_call_output"
	) {
		safeTailStart++;
	}

	if (safeTailStart <= headEnd) {
		return { items: pruned, compacted: false, estimatedTokens: estimated };
	}

	const head = pruned.slice(0, headEnd);
	const middle = pruned.slice(headEnd, safeTailStart);
	const tail = pruned.slice(safeTailStart);

	const toolCounts = new Map<string, number>();
	const notes: string[] = [];
	for (const m of middle) {
		if (m.type === "function_call" && m.name) {
			toolCounts.set(m.name, (toolCounts.get(m.name) ?? 0) + 1);
		} else if (m.type === "message" && m.content) {
			notes.push(`${m.role ?? "user"}: ${m.content.slice(0, 160)}`);
		} else if (m.type === "function_call_output" && m.output) {
			notes.push(`output(${m.call_id ?? ""}): ${m.output.slice(0, 140)}`);
		}
	}

	let summaryBlock = "";
	if (opts?.summarizeFn) {
		try {
			const rawSummary = await opts.summarizeFn(notes.join("\n").slice(0, 8000));
			if (rawSummary.trim()) {
				summaryBlock = rawSummary.includes("<compacted_state>")
					? rawSummary.trim()
					: `<compacted_state>\n${rawSummary.trim()}\n</compacted_state>`;
			}
		} catch {
			// deterministic fallback
		}
	}

	if (!summaryBlock) {
		const toolsDesc =
			[...toolCounts.entries()].map(([k, v]) => `${k}×${v}`).join(", ") ||
			"none";
		summaryBlock = [
			"<compacted_state>",
			`Compacted Middle Items: ${middle.length} (${toolsDesc})`,
			`Key History: ${notes.slice(-4).join(" | ") || "Prior exploration completed"}`,
			"Next Step: Continue from the recent turns below without repeating completed tool calls.",
			"</compacted_state>",
		].join("\n");
	}

	const compactedItems: ResponsesInputItem[] = [
		...head,
		{
			type: "message",
			role: "user",
			content: summaryBlock,
		},
		...tail,
	];

	return {
		items: compactedItems,
		compacted: true,
		estimatedTokens: estimateResponsesInputTokens(compactedItems, instructions),
	};
}

/**
 * Probes local Ollama (11434), LM Studio (1234), vLLM (8000), llama.cpp (8080),
 * and detects server-side OpenAI / OpenRouter env keys without exposing secrets.
 */
export const discoverLocalProviders = createServerFn({ method: "GET" }).handler(
	async (): Promise<DiscoveredProvider[]> => {
		const results: DiscoveredProvider[] = [];

		// 1. Local Ollama (OpenAI Responses API at /v1/responses since Ollama 0.13+)
		try {
			let models: string[] = [];
			let online = false;
			const v1Res = await fetchWithTimeout(
				"http://127.0.0.1:11434/v1/models",
				{ method: "GET" },
				900,
			);
			if (v1Res.ok) {
				online = true;
				const json = (await v1Res.json()) as { data?: Array<{ id?: string }> };
				models = (json.data ?? []).map((m) => m.id ?? "").filter(Boolean);
			} else {
				const tagRes = await fetchWithTimeout(
					"http://127.0.0.1:11434/api/tags",
					{ method: "GET" },
					900,
				);
				if (tagRes.ok) {
					online = true;
					const json = (await tagRes.json()) as {
						models?: Array<{ name?: string }>;
					};
					models = (json.models ?? []).map((m) => m.name ?? "").filter(Boolean);
				}
			}
			results.push({
				kind: "ollama",
				label: "Ollama (Local)",
				baseUrl: "http://localhost:11434/v1",
				apiSchema: "openai-responses",
				online,
				models,
			});
		} catch {
			results.push({
				kind: "ollama",
				label: "Ollama (Local)",
				baseUrl: "http://localhost:11434/v1",
				apiSchema: "openai-responses",
				online: false,
				models: [],
			});
		}

		// 2. Local LM Studio (/v1/responses supported)
		try {
			const res = await fetchWithTimeout(
				"http://127.0.0.1:1234/v1/models",
				{ method: "GET" },
				900,
			);
			if (res.ok) {
				const json = (await res.json()) as { data?: Array<{ id?: string }> };
				results.push({
					kind: "lmstudio",
					label: "LM Studio (Local)",
					baseUrl: "http://localhost:1234/v1",
					apiSchema: "openai-responses",
					online: true,
					models: (json.data ?? []).map((m) => m.id ?? "").filter(Boolean),
				});
			} else {
				results.push({
					kind: "lmstudio",
					label: "LM Studio (Local)",
					baseUrl: "http://localhost:1234/v1",
					apiSchema: "openai-responses",
					online: false,
					models: [],
				});
			}
		} catch {
			results.push({
				kind: "lmstudio",
				label: "LM Studio (Local)",
				baseUrl: "http://localhost:1234/v1",
				apiSchema: "openai-responses",
				online: false,
				models: [],
			});
		}

		// 3. Local vLLM (8000) & llama.cpp server (8080)
		for (const probe of [
			{
				kind: "vllm" as const,
				label: "vLLM (Local)",
				host: "http://127.0.0.1:8000/v1",
				pub: "http://localhost:8000/v1",
			},
			{
				kind: "llama-cpp" as const,
				label: "llama.cpp (Local)",
				host: "http://127.0.0.1:8080/v1",
				pub: "http://localhost:8080/v1",
			},
		]) {
			try {
				const res = await fetchWithTimeout(
					`${probe.host}/models`,
					{ method: "GET" },
					700,
				);
				if (res.ok) {
					const json = (await res.json()) as { data?: Array<{ id?: string }> };
					results.push({
						kind: probe.kind,
						label: probe.label,
						baseUrl: probe.pub,
						apiSchema: "openai-responses",
						online: true,
						models: (json.data ?? []).map((m) => m.id ?? "").filter(Boolean),
					});
				}
			} catch {
				// Omit offline optional ports to keep UI uncluttered
			}
		}

		// 4. OpenAI Cloud Responses API (if OPENAI_API_KEY is present in server env)
		const hasOpenAiKey = Boolean(getServerEnv("OPENAI_API_KEY"));
		results.push({
			kind: "openai",
			label: "OpenAI Responses API",
			baseUrl: "https://api.openai.com/v1",
			apiSchema: "openai-responses",
			online: hasOpenAiKey,
			models: ["gpt-4.1-mini", "gpt-4.1", "o4-mini", "gpt-5-mini"],
			envKeyConfigured: hasOpenAiKey ? "OPENAI_API_KEY" : undefined,
		});

		// 5. Optional custom env endpoint (OBSERVATORY_LLM_BASE_URL)
		const customEnvUrl = getServerEnv("OBSERVATORY_LLM_BASE_URL");
		if (customEnvUrl) {
			const envModel = getServerEnv("OBSERVATORY_LLM_MODEL") ?? "default";
			results.unshift({
				kind: "openai-compat",
				label: "Env Configured LLM",
				baseUrl: normalizeV1BaseUrl(customEnvUrl, "openai-compat"),
				apiSchema: "openai-responses",
				online: true,
				models: [envModel],
				envKeyConfigured: getServerEnv("OBSERVATORY_LLM_API_KEY")
					? "OBSERVATORY_LLM_API_KEY"
					: undefined,
			});
		}

		return results;
	},
);

/**
 * Sends a live probe to a configured LLM Provider node to verify model listing
 * and OpenAI Responses API (/v1/responses) execution end-to-end.
 */
export const testLlmProviderConnection = createServerFn({ method: "POST" })
	.validator(
		(d: {
			providerKind: ProviderKind;
			apiSchema: ApiSchemaKind;
			baseUrl: string;
			model: string;
			apiKey?: string;
			apiKeyEnvVar?: string;
		}) => d,
	)
	.handler(async ({ data }): Promise<ProviderTestResult> => {
		const started = Date.now();
		const v1Base = normalizeV1BaseUrl(data.baseUrl, data.providerKind);
		const apiKey = await resolveBearerKey(
			data.apiKey,
			data.apiKeyEnvVar,
			data.providerKind,
		);
		const headers: Record<string, string> = {};
		if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

		// 1. Discover available models from /models if exposed
		let models: string[] = [];
		try {
			const mRes = await fetchWithTimeout(
				`${v1Base}/models`,
				{ method: "GET", headers },
				3000,
			);
			if (mRes.ok) {
				const mJson = (await mRes.json()) as { data?: Array<{ id?: string }> };
				models = (mJson.data ?? []).map((m) => m.id ?? "").filter(Boolean);
			}
		} catch {
			// Some gateways don't expose /models; proceed to live Responses ping
		}

		const modelToTest = data.model?.trim() || models[0] || "gpt-4.1-mini";

		try {
			const turn = await callModelTurn({
				v1Base,
				apiSchema: data.apiSchema,
				model: modelToTest,
				apiKey,
				instructions: "Reply with exactly: READY",
				input: [{ type: "message", role: "user", content: "Ping" }],
				tools: [],
			});
			return {
				ok: true,
				endpointTested: turn.endpoint,
				wireProtocol: turn.wireProtocol,
				latencyMs: Date.now() - started,
				models,
				replyPreview: turn.text.slice(0, 120) || "READY",
			};
		} catch (err) {
			return {
				ok: false,
				endpointTested: `${v1Base}/${data.apiSchema === "chat-completions" ? "chat/completions" : "responses"}`,
				wireProtocol: "none",
				latencyMs: Date.now() - started,
				models,
				error: err instanceof Error ? err.message : "Connection failed",
			};
		}
	});

/**
 * Deterministic demo planner (used ONLY when explicitly enabled as offline fallback
 * so users can still test the 3D OS graph animations without a running LLM daemon).
 */
function planLocalFallback(req: AgentTurnRequest): {
	reply: string;
	toolCalls: AgentToolCall[];
} {
	const text = req.prompt.toLowerCase();

	if (
		text.includes("analyze") &&
		(text.includes("aircraft") ||
			text.includes("vessel") ||
			text.includes("entity") ||
			text.includes("callsign"))
	) {
		return {
			reply:
				"[Offline Demo] Telemetry Assessment: Track kinematics align with nominal corridor traffic. Connect a live model on the AI Model node (Ollama / LM Studio / OpenAI Responses API) for live LLM reasoning.",
			toolCalls: [],
		};
	}

	if (!req.allowGraphTools) {
		return {
			reply: `[Offline Demo] Received "${req.prompt}". Connect Ollama, LM Studio, vLLM, or OpenAI via the AI Model node to run live OpenAI Responses API turns with real external & MCP tools.`,
			toolCalls: [],
		};
	}

	let regionPreset: "tokyo" | "europe" | "us-west" | "singapore" | "global" =
		"tokyo";
	if (
		text.includes("europe") ||
		text.includes("amsterdam") ||
		text.includes("london")
	) {
		regionPreset = "europe";
	} else if (
		text.includes("san francisco") ||
		text.includes("california") ||
		text.includes("us")
	) {
		regionPreset = "us-west";
	} else if (text.includes("singapore") || text.includes("strait")) {
		regionPreset = "singapore";
	} else if (text.includes("global") || text.includes("world")) {
		regionPreset = "global";
	}

	const regLabel = REGION_PRESETS[regionPreset].label;
	const llmNode = req.graphSnapshot.nodes.find(
		(n) =>
			n.specialKind === "local-llm-provider" ||
			n.componentId === "llm-inference-server",
	);

	if (
		text.includes("aviation") ||
		text.includes("aircraft") ||
		text.includes("marine") ||
		text.includes("ship") ||
		text.includes("globe") ||
		text.includes("situational") ||
		text.includes("tokyo") ||
		text.includes("monitor")
	) {
		const wantAviation =
			text.includes("aviation") ||
			text.includes("aircraft") ||
			text.includes("flight") ||
			text.includes("ads") ||
			!text.includes("marine");
		const wantMarine =
			text.includes("marine") ||
			text.includes("ship") ||
			text.includes("vessel") ||
			text.includes("ais") ||
			text.includes("situational");

		const calls: AgentToolCall[] = [];
		const existingGlobe = req.graphSnapshot.nodes.find(
			(n) => n.specialKind === "world-globe",
		);
		const globeId = existingGlobe?.id ?? "globe-situational";

		if (!existingGlobe) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: globeId,
					label: `World Globe · ${regLabel.split(" · ")[0]}`,
					specialKind: "world-globe",
					componentId: "cdn",
					regionPreset,
				},
			});
		} else {
			calls.push({
				name: "os_update_node_config",
				args: { nodeId: globeId, regionPreset },
			});
		}

		if (wantAviation) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: `adsb-${regionPreset}`,
					label: `ADS-B Aviation · ${regLabel.split(" · ")[0]}`,
					specialKind: "adsb-aviation-stream",
					componentId: "dns-resolver",
					regionPreset,
				},
			});
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: `adsb-${regionPreset}`,
					sourcePort: 0,
					targetNodeId: globeId,
					targetPort: 0,
					protocol: "websocket",
				},
			});
		}

		if (wantMarine) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: `ais-${regionPreset}`,
					label: `AIS Marine · ${regLabel.split(" · ")[0]}`,
					specialKind: "ais-marine-stream",
					componentId: "iot-device",
					regionPreset,
				},
			});
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: `ais-${regionPreset}`,
					sourcePort: 0,
					targetNodeId: globeId,
					targetPort: 0,
					protocol: "websocket",
				},
			});
		}

		const scoutId = `scout-${regionPreset}`;
		calls.push({
			name: "os_spawn_node",
			args: {
				id: scoutId,
				label: "Vesper · Recon Scout",
				componentId: "agent-orchestrator",
				agentPresetId: "vesper",
				regionPreset,
				systemPrompt: `Monitor ${regLabel} aviation and maritime tracks for anomalies and emit tactical alerts.`,
			},
		});

		const existingAlert = req.graphSnapshot.nodes.find(
			(n) => n.componentId === "alert-manager",
		);
		const targetAlertId = existingAlert?.id ?? "alert-manager-live";
		if (!existingAlert) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: targetAlertId,
					label: "Alert Manager",
					componentId: "alert-manager",
					regionPreset,
				},
			});
		}

		if (llmNode) {
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: llmNode.id,
					sourcePort: 0,
					targetNodeId: scoutId,
					targetPort: 0,
					protocol: "openai",
				},
			});
		}

		calls.push(
			{
				name: "os_connect_nodes",
				args: {
					sourceNodeId: globeId,
					sourcePort: 0,
					targetNodeId: scoutId,
					targetPort: 1,
					protocol: "mcp",
				},
			},
			{
				name: "os_connect_nodes",
				args: {
					sourceNodeId: scoutId,
					sourcePort: 0,
					targetNodeId: targetAlertId,
					targetPort: 0,
					protocol: "otlp",
				},
			},
			{
				name: "os_connect_nodes",
				args: {
					sourceNodeId: scoutId,
					sourcePort: 2,
					targetNodeId: globeId,
					targetPort: 1,
					protocol: "sse",
				},
			},
		);

		return {
			reply: `[Offline Demo] Constructed situational monitoring mesh for ${regLabel}: spawned live streams into the 3D World Globe, attached Vesper Recon Scout, and wired alerts to Alert Manager.`,
			toolCalls: calls,
		};
	}

	if (
		text.includes("mcp") ||
		text.includes("tool") ||
		text.includes("bridge")
	) {
		const bridgeId = `mcp-bridge-${Date.now() % 1000}`;
		const orch = req.graphSnapshot.nodes.find(
			(n) =>
				n.specialKind === "os-architect" ||
				n.componentId === "agent-orchestrator",
		);
		const calls: AgentToolCall[] = [
			{
				name: "os_spawn_node",
				args: {
					id: bridgeId,
					label: "Local Agent Bridge",
					specialKind: "local-agent-bridge",
					componentId: "tool-server",
				},
			},
		];
		if (orch) {
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: bridgeId,
					sourcePort: 0,
					targetNodeId: orch.id,
					targetPort: 2,
					protocol: "mcp",
				},
			});
		}
		return {
			reply:
				"[Offline Demo] Spawned Local Agent / MCP Bridge and wired its tool bus into the Architect.",
			toolCalls: calls,
		};
	}

	const agentId = `agent-${Date.now() % 1000}`;
	const calls: AgentToolCall[] = [
		{
			name: "os_spawn_node",
			args: {
				id: agentId,
				label: "Pathfinder · Specialist",
				componentId: "agent-orchestrator",
				agentPresetId: "pathfinder",
				systemPrompt: req.prompt,
			},
		},
	];
	if (llmNode) {
		calls.push({
			name: "os_connect_nodes",
			args: {
				sourceNodeId: llmNode.id,
				sourcePort: 0,
				targetNodeId: agentId,
				targetPort: 0,
				protocol: "openai",
			},
		});
	}
	return {
		reply: `[Offline Demo] Spawned Pathfinder specialist for "${req.prompt}".`,
		toolCalls: calls,
	};
}

/**
 * Executes a REAL multi-turn agentic loop over the OpenAI Responses API (/v1/responses)
 * (with automatic /v1/chat/completions compatibility fallback for older local daemons).
 *
 * Inside the loop, the model can invoke BOTH:
 * - External tools (`ext_http_fetch`, `ext_web_search`, optional `ext_shell_command`, and any connected MCP server tools)
 * - Observatory OS self-inspection & self-building tools (`os_inspect_graph`, `os_list_node_catalog`, `os_get_live_telemetry`, `os_spawn_node`, `os_connect_nodes`, `os_update_node_config`, `os_remove_node`, `os_disconnect_edge`, `os_emit_alert`)
 *
 * Every tool output is returned back to the model as a Responses API `function_call_output`
 * item so the model can iteratively inspect, research, build, wire, and verify across turns.
 */
export const runLlmAgentTurn = createServerFn({ method: "POST" })
	.validator((d: AgentTurnRequest) => d)
	.handler(async ({ data }): Promise<AgentTurnResponse> => {
		const started = Date.now();
		const kind: ProviderKind = data.providerKind ?? "ollama";
		const apiSchema: ApiSchemaKind = data.apiSchema ?? "openai-responses";
		const v1Base = normalizeV1BaseUrl(data.baseUrl, kind);
		const model =
			data.model?.trim() || (kind === "openai" ? "gpt-4.1-mini" : "qwen2.5:7b");
		const apiKey = await resolveBearerKey(data.apiKey, data.apiKeyEnvVar, kind);
		const maxTurns = Math.min(Math.max(data.maxTurns ?? 6, 1), 10);

		// Live mutable virtual copy of the 3D board during this multi-turn loop
		const pickSafeConfig = (
			src: Record<string, unknown>,
			base?: Record<string, unknown>,
		): Record<string, unknown> => {
			const out: Record<string, unknown> = { ...(base ?? {}) };
			for (const key of [
				"url",
				"httpMethod",
				"parseAs",
				"pollIntervalMs",
				"extractPath",
				"fieldMapJson",
				"filterExpr",
				"matchExpr",
				"transformCode",
				"promptTemplate",
				"maxBatchItems",
				"dedupeKey",
				"maxRecords",
				"webhookUrl",
				"webhookMethod",
				"bodyTemplate",
				"sendMode",
				"cooldownMs",
				"maxSentItems",
				"speakTemplate",
				"announceMode",
				"maxSpokenItems",
				"playChime",
				"intervalSec",
				"enabled",
				"triggerLabel",
				"payloadText",
				"regionPreset",
				"model",
				"baseUrl",
				"providerKind",
				"apiSchema",
				"reasoningEffort",
				"canMutateGraph",
				"allowExternalTools",
				"allowLocalShell",
				"mcpUrl",
				"readerStoryIndex",
			]) {
				if (src[key] === "") delete out[key];
				else if (src[key] !== undefined) out[key] = src[key];
			}
			return out;
		};

		const virtualNodes: GraphNodeSnapshot[] = data.graphSnapshot.nodes.map(
			(n) => ({
				...n,
				grid: [n.grid[0], n.grid[1]],
			}),
		);
		const virtualEdges: GraphEdgeSnapshot[] = data.graphSnapshot.edges.map(
			(e) => ({
				...e,
			}),
		);
		const accumulatedMutations: AgentToolCall[] = [];
		const emittedAlerts: GeoAlert[] = [];
		const publishedIntel: WorldIntelItem[] = [];
		const scheduledTasks: ScheduledTaskSpec[] = [];
		const savedMemories: OsMemoryEntry[] = [];
		const updatedForecasts: ForecastHypothesis[] = [];
		const delegations: AgentDelegationSpec[] = [];
		const memoryStore: OsMemoryEntry[] = [...(data.osMemories ?? [])];
		const forecastStore: ForecastHypothesis[] = [
			...(data.osForecasts ?? []).map((f) => ({
				...f,
				evidence: [...f.evidence],
				probabilityHistory: [...f.probabilityHistory],
				independentDomains: [...f.independentDomains],
				missingSignals: f.missingSignals ? [...f.missingSignals] : undefined,
				marketBenchmarks: f.marketBenchmarks ? [...f.marketBenchmarks] : undefined,
			})),
		];
		const recordForecastChange = (fc: ForecastHypothesis) => {
			const idxF = forecastStore.findIndex((x) => x.id === fc.id);
			if (idxF >= 0) forecastStore[idxF] = fc;
			else forecastStore.unshift(fc);
			const idxU = updatedForecasts.findIndex((x) => x.id === fc.id);
			if (idxU >= 0) updatedForecasts[idxU] = fc;
			else updatedForecasts.push(fc);
		};
		const trace: ToolTraceStep[] = [];
		const mcpLookup = new Map<
			string,
			{ serverUrl: string; serverLabel: string; toolName: string }
		>();

		const tools = buildResponsesToolSet(data, mcpLookup);

		const openIncidents = (data.activeIncidents ?? []).filter(
			(i) => i.status !== "resolved",
		);
		const instructions = [
			data.systemPrompt ??
				"You are an autonomous AI agent running inside Observatory, a general-purpose 3D Spatial Agentic OS.",
			`You are node "${data.agentLabel}" (id: "${data.agentNodeId}").`,
			data.allowGraphTools
				? 'CORE ENGINEERING & SELF-HEALING PRINCIPLE: Observatory is a general-purpose programmable 3D node-graph OS. Whatever domain the user asks about (world news, companies, startups, SEC filings, GitHub repos, scientific papers, earthquakes, weather, finance, etc.)—or when exploring autonomously during idle time—engineer a REAL LIVE PIPELINE from generic composable 3D nodes AND actively monitor/fix errors:\n1. DISCOVER & VERIFY: Use ext_web_search (DuckDuckGo), ext_browse_page (find RSS feeds / API docs / links), and ext_http_fetch (probe the live endpoint and inspect its JSON/RSS schema!). Never guess an unverified URL when you can probe it first.\n2. BUILD & TEST THE PIPELINE: Spawn generic 3D nodes with os_spawn_node:\n   - \'cron-trigger\' (Schedule Trigger: fires periodic pulses every intervalSec to force-poll http-source, trigger sinks, or queue payloadText on wired agents).\n   - \'http-source\' (HTTP / Feed Poller) configured with the verified url, parseAs (\'auto\'|\'json\'|\'rss\'), and pollIntervalMs.\n   - \'data-transform\' (Data Wrangler) configured with extractPath (dot-path to array, e.g. \'items\', \'features\', \'hits\', \'data.children\'), fieldMapJson (e.g. \'{"title":"title","summary":"description","url":"url","source":"HN","category":"tech","lat":"lat","lng":"lng"}\'), optional filterExpr, or pure JS transformCode (items, raw) => items.map(...) (never use while/do loops).\n   - Optional \'llm-transform\' (AI Wrangler: promptTemplate runs records through the wired/primary LLM to summarize, classify, score, or extract lat/lng as a JSON array).\n   - Optional \'condition-router\' (Branch/Router: matchExpr routes matching records to port 0 Matched and remaining records to port 1 Else).\n   - Optional \'data-store\' (Dataset Store) to accumulate and deduplicate records over time.\n   - Generic OUTPUT sinks: \'intel-reader-display\' (3D Holo Display screen), \'audio-output\' (Audio / Voice Sink that speaks live records aloud with speakTemplate \'{title}. {summary}\' and chime), \'http-sink\' (outbound POST/PUT/PATCH webhook/action sink with webhookUrl + bodyTemplate), and/or \'world-globe\' (3D World Globe plotting any lat/lng records).\n   - \'coding-agent\' (Forge · Coding Agent): use os_deploy_coding_agent for real software artifacts (tier: \'artifact\'), new hot-mounted JSON-RPC 2.0 MCP tool servers (tier: \'mcp_tool\'), or isolated git-worktree Observatory codebase upgrades with 15s canary rollback (tier: \'self_evolution\').\n3. WIRE, DIAGNOSE & SELF-HEAL: Connect nodes with os_connect_nodes (http-source out 0 -> data-transform in 0; data-transform out 0 -> data-store in 0, intel-reader-display in 0, audio-output in 0, or http-sink in 0; data-transform out 1 -> world-globe in 0). Use os_get_diagnostics, os_inspect_node_output, and os_test_transform to dry-run wrangler rules and fix any error (HTTP 4xx/5xx, malformed fieldMapJson, disallowed loops, 0-record extraction, missing lat/lng, or broken wiring) via os_update_node_config (or os_remove_node + rebuild). Whenever the OS Kernel reports a fault after your mutation, FIX IT before concluding. Keep replies crisp and conversational (2-3 sentences).'
				: "ANALYTICAL & FORECASTING ROLE: Graph mutation tools are intentionally disabled on your node. Inspect live telemetry, memories, and hypotheses via os_inspect_graph, os_inspect_node_output, os_list_forecasts, os_upsert_forecast, os_log_forecast_evidence, and os_resolve_forecast. Keep replies crisp and conversational (2-3 sentences).",
			openIncidents.length > 0
				? `ACTIVE OS KERNEL FAULTS (${openIncidents.length}):\n${openIncidents
						.slice(0, 8)
						.map(
							(inc) =>
								`- [${inc.severity.toUpperCase()}] ${inc.nodeId ?? "system"} (${inc.title}): ${inc.message} | Hint: ${inc.hint}${inc.healAttempts > 0 ? ` (prior attempts: ${inc.healAttempts}/${inc.maxHealAttempts}${inc.lastAttemptSummary ? `, last: ${inc.lastAttemptSummary.slice(0, 90)}` : ""})` : ""}`,
						)
						.join("\n")}`
				: "",
			memoryStore.length > 0
				? `OS Long-Term Memory:\n${memoryStore
						.slice(0, 12)
						.map((m) => `- [${m.category}] ${m.key}: ${m.value}`)
						.join("\n")}`
				: "",
			`Current 3D Board Snapshot:\n${JSON.stringify({ nodes: virtualNodes, edges: virtualEdges })}`,
		]
			.filter(Boolean)
			.join("\n\n");

		const input: ResponsesInputItem[] =
			data.inputItems && data.inputItems.length > 0
				? data.inputItems.map((item) => ({ ...item }))
				: [
						...(data.history ?? []).slice(-10).map((h) => ({
							type: "message" as const,
							role: h.role,
							content: h.content,
						})),
						{
							type: "message" as const,
							role: "user" as const,
							content: data.prompt,
						},
					];

		const executeToolCall = async (
			name: string,
			rawArgs: string,
		): Promise<{
			category: ToolTraceStep["category"];
			ok: boolean;
			result: Record<string, unknown>;
		}> => {
			const argsObj = parseRawArgsObject(rawArgs);
			const cleanArgs = sanitizeToolArgs(argsObj);

			// 1. Connected MCP server tools
			const mcpTarget = mcpLookup.get(name);
			if (mcpTarget) {
				const res = await invokeMcpServerTool(
					mcpTarget.serverUrl,
					mcpTarget.toolName,
					argsObj,
				);
				return { category: "mcp", ok: Boolean(res.ok), result: res };
			}

			// 2. External real-world discovery & browser tools
			if (name === "ext_http_fetch") {
				const res = await runExternalHttpFetch(argsObj);
				return { category: "external", ok: Boolean(res.ok), result: res };
			}
			if (name === "ext_web_search") {
				const res = await runExternalWebSearch(String(argsObj.query ?? ""));
				return { category: "external", ok: Boolean(res.ok), result: res };
			}
			if (name === "ext_browse_page") {
				const res = await runExternalBrowsePage(String(argsObj.url ?? ""));
				return { category: "external", ok: Boolean(res.ok), result: res };
			}
			if (name === "ext_vision_analyze") {
				const imgUrl = String(argsObj.imageDataUrl ?? "").trim();
				const prompt = String(argsObj.prompt ?? "").trim();
				if (!imgUrl.startsWith("data:image/")) {
					return { category: "external", ok: false, result: { ok: false, error: "imageDataUrl must be a data:image/* URL" } };
				}
				const res = await analyzeVisionImageFn({
					data: {
						imageDataUrl: imgUrl,
						prompt: prompt || undefined,
						baseUrl: data.baseUrl,
						model: data.model,
						apiKey: data.apiKey,
					},
				});
				return { category: "external", ok: Boolean(res.ok), result: res };
			}
			if (name === "ext_shell_command") {
				// Require BOTH client opt-in AND explicit server-side env gate so untrusted
				// HTTP requests cannot invoke child_process.exec remotely.
				if (
					!data.allowLocalShell ||
					getServerEnv("OBSERVATORY_ALLOW_SHELL") !== "1"
				) {
					return {
						category: "external",
						ok: false,
						result: {
							ok: false,
							error:
								"Local shell execution is disabled (requires node toggle + server OBSERVATORY_ALLOW_SHELL=1).",
						},
					};
				}
				const res = await runLocalShellCommand(String(argsObj.command ?? ""));
				return { category: "external", ok: Boolean(res.ok), result: res };
			}

			// 3. Observatory OS inspection & telemetry tools
			if (name === "os_inspect_graph") {
				const occ = new Set(
					virtualNodes.map((n) => `${n.grid[0]},${n.grid[1]}`),
				);
				let maxAbs = 1;
				for (const n of virtualNodes) {
					maxAbs = Math.max(maxAbs, Math.abs(n.grid[0]), Math.abs(n.grid[1]));
				}
				const boardHalf = Math.max(2, maxAbs + 1);
				const freeCells: [number, number][] = [];
				for (let x = -boardHalf; x <= boardHalf; x++) {
					for (let z = -boardHalf; z <= boardHalf; z++) {
						if (!occ.has(`${x},${z}`)) freeCells.push([x, z]);
					}
				}
				return {
					category: "os_graph",
					ok: true,
					result: {
						nodeCount: virtualNodes.length,
						edgeCount: virtualEdges.length,
						boardSpan: `${boardHalf * 2 + 1}x${boardHalf * 2 + 1} (auto-expanding, unlimited)`,
						freeCellsCount: freeCells.length,
						sampleFreeCells: freeCells.slice(0, 8),
						nodes: virtualNodes,
						edges: virtualEdges,
						connectedMcpServers: (data.connectedMcpServers ?? []).map((s) => ({
							nodeId: s.nodeId,
							label: s.label,
							toolCount: s.tools.length,
						})),
					},
				};
			}

			if (name === "os_export_blueprint") {
				const seedIds = Array.isArray(argsObj.nodeIds)
					? argsObj.nodeIds
							.map((v) => String(v).trim())
							.filter(Boolean)
					: undefined;
				const bpNodes = virtualNodes.map((n) => ({
					id: n.id,
					label: n.label,
					componentId: n.componentId,
					specialKind: n.specialKind as GraphNode["specialKind"],
					agentPresetId: n.agentPresetId,
					grid: [n.grid[0], n.grid[1]] as [number, number],
					turn: 0,
					config: {
						...(n.config ?? {}),
						...(n.model ? { model: n.model } : {}),
						...(n.baseUrl ? { baseUrl: n.baseUrl } : {}),
						...(n.url ? { url: n.url } : {}),
						...(n.regionPreset ? { regionPreset: n.regionPreset } : {}),
					},
					runtimeState: { status: "idle" as const, metrics: {} },
				})) as GraphNode[];
				const bpEdges = virtualEdges.map((e) => ({
					id: e.id,
					fromNode: e.fromNode,
					fromPort: e.fromPort,
					toNode: e.toNode,
					toPort: e.toPort,
					protocol: e.protocol as GraphEdge["protocol"],
					contract: e.contract as GraphEdge["contract"],
				})) as GraphEdge[];
				const bp = extractWorkflowBlueprint(
					bpNodes,
					bpEdges,
					typeof argsObj.name === "string" && argsObj.name.trim()
						? argsObj.name.trim()
						: "Exported Pipeline",
					seedIds,
				);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						blueprint: bp,
						nodeCount: bp.nodes.length,
						edgeCount: bp.edges.length,
					},
				};
			}

			if (name === "os_inspect_node_output") {
				const targetId = argsObj.nodeId ? String(argsObj.nodeId).trim() : "";
				const all = data.livePipelineOutputs ?? [];
				const filtered = targetId
					? all.filter((o) => o.nodeId === targetId)
					: all;
				const matchingIncidents = (data.activeIncidents ?? []).filter(
					(inc) =>
						inc.status !== "resolved" && (!targetId || inc.nodeId === targetId),
				);
				return {
					category: "os_graph",
					ok: true,
					result: {
						count: filtered.length,
						nodes: filtered,
						activeIncidents: matchingIncidents,
					},
				};
			}

			if (name === "os_get_diagnostics") {
				const targetId = argsObj.nodeId ? String(argsObj.nodeId).trim() : "";
				const includeResolved = Boolean(argsObj.includeResolved);
				const allIncs = data.activeIncidents ?? [];
				const filteredIncs = allIncs.filter(
					(inc) =>
						(includeResolved || inc.status !== "resolved") &&
						(!targetId || inc.nodeId === targetId),
				);
				const openErrs = filteredIncs.filter(
					(i) => i.status !== "resolved" && i.severity === "error",
				);
				const openWarns = filteredIncs.filter(
					(i) => i.status !== "resolved" && i.severity === "warning",
				);
				const pipeNodes = (data.livePipelineOutputs ?? []).filter(
					(n) => !targetId || n.nodeId === targetId,
				);
				return {
					category: "os_graph",
					ok: true,
					result: {
						healthy: openErrs.length === 0,
						errorCount: openErrs.length,
						warningCount: openWarns.length,
						incidents: filteredIncs.slice(0, 16),
						pipelineNodes: pipeNodes,
						recentRuntimeErrors: (data.runtimeErrors ?? []).slice(-6),
					},
				};
			}

			if (name === "os_test_transform") {
				let rawPayload: unknown = null;
				let resolvedUrl = argsObj.url ? String(argsObj.url).trim() : "";
				const nodeId = argsObj.nodeId ? String(argsObj.nodeId).trim() : "";
				const parseAs =
					(argsObj.parseAs as "auto" | "json" | "rss" | "text") ?? "auto";

				if (argsObj.sampleJson && String(argsObj.sampleJson).trim()) {
					try {
						rawPayload = JSON.parse(String(argsObj.sampleJson));
					} catch (err) {
						return {
							category: "os_graph",
							ok: false,
							result: {
								ok: false,
								error: `Invalid sampleJson: ${err instanceof Error ? err.message : "JSON parse error"}`,
							},
						};
					}
				} else {
					// Auto-resolve URL from nodeId or its wired upstream http-source!
					if (!resolvedUrl && nodeId) {
						const direct = virtualNodes.find((n) => n.id === nodeId);
						if (direct?.url) {
							resolvedUrl = direct.url;
						} else {
							const inEdge = virtualEdges.find((e) => e.toNode === nodeId);
							if (inEdge) {
								const upstream = virtualNodes.find(
									(n) => n.id === inEdge.fromNode,
								);
								if (upstream?.url) resolvedUrl = upstream.url;
							}
						}
					}

					if (!resolvedUrl) {
						return {
							category: "os_graph",
							ok: false,
							result: {
								ok: false,
								error:
									"Provide 'url', 'sampleJson', or a 'nodeId' wired to an http-source with a configured URL.",
							},
						};
					}

					try {
						const { fetchWithRedirectGuard } = await import("./warden-policy");
						const res = await fetchWithRedirectGuard(
							resolvedUrl,
							{
								method: "GET",
								headers: {
									"User-Agent":
										"Observatory-Spatial-OS/1.0 (https://github.com/theapemachine/observatory)",
									Accept:
										"application/json, application/rss+xml, application/atom+xml, application/xml, text/plain, */*",
								},
							},
							{ kind: "fetch", timeoutMs: 9000 },
						);
						const contentType = res.headers.get("content-type") ?? "";
						const rawText = await res.text();
						if (!res.ok) {
							return {
								category: "os_graph",
								ok: false,
								result: {
									ok: false,
									url: resolvedUrl,
									httpStatus: res.status,
									error: `Upstream URL returned HTTP ${res.status}: ${truncateText(rawText, 180)}`,
									hint: "The upstream URL itself failed — discover a working URL with ext_web_search + ext_http_fetch and update the http-source node.",
								},
							};
						}
						const fmt = detectFormat(rawText, contentType, parseAs);
						if (fmt === "json") {
							rawPayload = JSON.parse(rawText);
						} else if (fmt === "rss" || fmt === "atom") {
							const items = parseXmlFeedItems(rawText, 24);
							const feedTitle = decodeXmlEntities(
								rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
							);
							rawPayload = { feedTitle, sourceUrl: resolvedUrl, items };
						} else {
							rawPayload = {
								items: [
									{
										title: decodeXmlEntities(
											rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ??
												resolvedUrl,
										),
										summary: truncateText(rawText, 300),
										url: resolvedUrl,
									},
								],
							};
						}
					} catch (err) {
						return {
							category: "os_graph",
							ok: false,
							result: {
								ok: false,
								url: resolvedUrl,
								error:
									err instanceof Error
										? err.message
										: "Failed fetching URL for transform dry-run",
							},
						};
					}
				}

				const ev = evaluateDataTransformPure({
					rawPayload,
					spec: {
						extractPath: argsObj.extractPath
							? String(argsObj.extractPath)
							: undefined,
						filterExpr: argsObj.filterExpr
							? String(argsObj.filterExpr)
							: undefined,
						fieldMapJson: argsObj.fieldMapJson
							? String(argsObj.fieldMapJson)
							: undefined,
						transformCode: argsObj.transformCode
							? String(argsObj.transformCode)
							: undefined,
					},
					nodeId: nodeId || "dry-run",
					nodeLabel: "Transform Dry-Run",
				});

				const matchExpr = argsObj.matchExpr
					? String(argsObj.matchExpr).trim()
					: "";
				const matched = matchExpr
					? ev.records.filter((r) => matchesFilterExpr(r, matchExpr))
					: [];
				const unmatched = matchExpr
					? ev.records.filter((r) => !matchesFilterExpr(r, matchExpr))
					: [];

				return {
					category: "os_graph",
					ok: ev.ok,
					result: {
						ok: ev.ok,
						urlTested: resolvedUrl || "(sampleJson)",
						inputCount: ev.inputCount,
						outputCount: ev.outputCount,
						geoReadyCount: ev.geoReadyCount,
						upstreamSampleKeys: ev.upstreamSampleKeys,
						sampleRecords: ev.records.slice(0, 3).map((r) => ({
							title: r.title,
							summary: r.summary.slice(0, 120),
							source: r.source,
							category: r.category,
							url: r.url,
							lat: r.lat,
							lng: r.lng,
						})),
						...(matchExpr
							? {
									branchPreview: {
										matchExpr,
										matchedCount: matched.length,
										elseCount: unmatched.length,
										matchedSamples: matched.slice(0, 2).map((r) => r.title),
										elseSamples: unmatched.slice(0, 2).map((r) => r.title),
									},
								}
							: {}),
						error: ev.error,
						hint: ev.hint,
					},
				};
			}

			if (name === "os_list_node_catalog") {
				const q = String(argsObj.query ?? "").toLowerCase();
				const specials = Object.values(SPECIAL_NODES)
					.filter(
						(s) =>
							!q ||
							s.id.includes(q) ||
							s.name.toLowerCase().includes(q) ||
							s.summary.toLowerCase().includes(q),
					)
					.map((s) => ({
						specialKind: s.id,
						name: s.name,
						summary: s.summary,
						inputs: s.inputs.map((p, i) => `${i}:${p.name}(${p.contract})`),
						outputs: s.outputs.map((p, i) => `${i}:${p.name}(${p.contract})`),
					}));
				const agents = AGENT_PRESET_CATALOG.filter(
					(a) =>
						!q ||
						a.id.includes(q) ||
						a.role.toLowerCase().includes(q) ||
						q.includes("agent") ||
						q.includes("robot"),
				);
				const components = SYSTEM_COMPONENT_CATALOG.filter(
					(c) =>
						!q ||
						c.id.includes(q) ||
						c.category.toLowerCase().includes(q) ||
						c.desc.toLowerCase().includes(q),
				);
				return {
					category: "os_graph",
					ok: true,
					result: {
						specialNodes: specials,
						agentPresets: agents,
						systemComponents: components,
					},
				};
			}

			if (name === "os_get_live_telemetry") {
				const cat = String(argsObj.category ?? "").toLowerCase();
				const limit = Math.min(Math.max(Number(argsObj.limit ?? 15), 1), 40);
				const allEnts = data.liveTelemetry?.entities ?? [];
				const filtered = cat
					? allEnts.filter((e) => e.category.toLowerCase().includes(cat))
					: allEnts;
				return {
					category: "os_graph",
					ok: true,
					result: {
						totalEntities: filtered.length,
						entities: filtered.slice(0, limit).map((e) => ({
							id: e.id,
							label: e.label,
							category: e.category,
							lat: Number(e.lat.toFixed(4)),
							lng: Number(e.lng.toFixed(4)),
							altitude: e.altitude,
							heading: e.heading,
							speed: e.speed,
							metadata: e.metadata,
						})),
						activeAlerts: (data.liveTelemetry?.alerts ?? []).slice(0, 10),
					},
				};
			}

			if (name === "os_emit_alert") {
				const lat = Number(argsObj.lat ?? 35.62);
				const lng = Number(argsObj.lng ?? 139.84);
				const sevRaw = String(argsObj.severity ?? "warn");
				const severity: GeoAlert["severity"] =
					sevRaw === "crit" || sevRaw === "info" ? sevRaw : "warn";
				const alert: GeoAlert = {
					id: `agent-alert-${Date.now()}-${emittedAlerts.length}`,
					sourceNodeId: data.agentNodeId,
					entityId: argsObj.entityId ? String(argsObj.entityId) : undefined,
					lat: Number.isFinite(lat) ? lat : 35.62,
					lng: Number.isFinite(lng) ? lng : 139.84,
					severity,
					title: String(argsObj.title ?? "Agent Tactical Alert"),
					detail: String(argsObj.detail ?? ""),
					timestamp: Date.now(),
				};
				emittedAlerts.push(alert);
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, alertId: alert.id, projectedToGlobe: true },
				};
			}

			if (name === "os_publish_intel") {
				const rawCat = String(argsObj.category ?? "news");
				const cat: WorldIntelItem["category"] =
					rawCat === "tech" ||
					rawCat === "science" ||
					rawCat === "seismic" ||
					rawCat === "geo" ||
					rawCat === "weather" ||
					rawCat === "markets" ||
					rawCat === "research"
						? rawCat
						: "news";
				const lat = argsObj.lat !== undefined ? Number(argsObj.lat) : undefined;
				const lng = argsObj.lng !== undefined ? Number(argsObj.lng) : undefined;
				const item: WorldIntelItem = {
					id: `intel-${Date.now()}-${publishedIntel.length}`,
					title: String(argsObj.title ?? "Intelligence Update"),
					summary: String(argsObj.summary ?? ""),
					source: String(argsObj.source ?? data.agentLabel),
					category: cat,
					url: argsObj.url ? String(argsObj.url) : undefined,
					lat: lat !== undefined && Number.isFinite(lat) ? lat : undefined,
					lng: lng !== undefined && Number.isFinite(lng) ? lng : undefined,
					regionLabel: argsObj.regionLabel
						? String(argsObj.regionLabel)
						: undefined,
					timestamp: Date.now(),
					agentLabel: data.agentLabel,
				};
				publishedIntel.push(item);
				// Also pin geolocated intel items softly onto the 3D World Globe
				if (item.lat !== undefined && item.lng !== undefined) {
					emittedAlerts.push({
						id: `intel-pin-${item.id}`,
						sourceNodeId: data.agentNodeId,
						lat: item.lat,
						lng: item.lng,
						severity: cat === "seismic" ? "warn" : "info",
						title: item.title,
						detail: item.summary,
						timestamp: item.timestamp,
					});
				}
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, intelId: item.id, published: true },
				};
			}

			if (name === "os_schedule_task") {
				const title = String(argsObj.title ?? "Follow-up Task").trim();
				const goal = String(argsObj.goal ?? "").trim();
				if (!goal) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "Task goal is required." },
					};
				}
				const rawPrio = String(argsObj.priority ?? "normal");
				const priority: OsTaskPriority =
					rawPrio === "high" || rawPrio === "background" ? rawPrio : "normal";
				const spec: ScheduledTaskSpec = {
					title,
					goal,
					priority,
					assignedAgentId: argsObj.assignedAgentId
						? String(argsObj.assignedAgentId)
						: undefined,
					recurring: Boolean(argsObj.recurring),
				};
				scheduledTasks.push(spec);
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, queued: spec.title, priority: spec.priority },
				};
			}

			if (name === "os_delegate_task") {
				const rawTarget = String(
					argsObj.targetAgentId ??
						argsObj.targetNodeId ??
						argsObj.toNodeId ??
						"",
				).trim();
				const title = String(argsObj.title ?? "Delegated Mission").trim();
				const goal = String(argsObj.goal ?? "").trim();
				const target =
					virtualNodes.find((n) => n.id === rawTarget) ??
					virtualNodes.find(
						(n) =>
							rawTarget.length > 0 &&
							(n.id.toLowerCase() === rawTarget.toLowerCase() ||
								n.label.toLowerCase().includes(rawTarget.toLowerCase())),
					);
				if (!target || !goal) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: !target
								? `Peer agent "${rawTarget}" not found on board.`
								: "Delegation goal is required.",
						},
					};
				}
				delegations.push({ toNodeId: target.id, title, goal });
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						delegatedTo: target.label,
						targetAgentId: target.id,
						title,
					},
				};
			}

			if (name === "os_remember") {
				const key = String(argsObj.key ?? "").trim();
				const value = String(argsObj.value ?? "").trim();
				if (!key || !value) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "Both key and value are required." },
					};
				}
				const rawC = String(argsObj.category ?? "fact");
				const cat: OsMemoryEntry["category"] =
					rawC === "preference" || rawC === "watch" || rawC === "finding"
						? rawC
						: "fact";
				const tags = Array.isArray(argsObj.tags)
					? argsObj.tags.map(String)
					: inferMemoryTags({ key, value, category: cat });
				const links = Array.isArray(argsObj.links)
					? argsObj.links.map(String)
					: undefined;
				const importance =
					typeof argsObj.importance === "number"
						? Math.max(0, Math.min(1, argsObj.importance))
						: undefined;
				const entry: OsMemoryEntry = {
					id: `mem-${Date.now()}-${savedMemories.length}`,
					key,
					value,
					category: cat,
					sourceAgent: data.agentLabel,
					updatedAt: Date.now(),
					tags,
					links,
					importance,
				};
				savedMemories.push(entry);
				const idxM = memoryStore.findIndex(
					(m) => m.key.toLowerCase() === key.toLowerCase(),
				);
				if (idxM >= 0) memoryStore[idxM] = entry;
				else memoryStore.unshift(entry);
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, remembered: key, tags },
				};
			}

			if (name === "os_recall") {
				const q = String(argsObj.query ?? "").trim();
				const hits = q
					? retrieveHybridMemories(memoryStore, q, { limit: 8, minScore: 0.1 }).map((h) => ({
							...h.entry,
							_score: Number(h.score.toFixed(3)),
							_method: h.method,
						}))
					: memoryStore.slice(0, 15);
				return {
					category: "os_graph",
					ok: true,
					result: { count: hits.length, memories: hits },
				};
			}

			if (name === "os_list_forecasts") {
				const statusFilter = String(argsObj.status ?? "all").toLowerCase();
				const now = Date.now();
				const stats = computeCalibrationStats(forecastStore);
				const dueIds = new Set(findDueForecasts(forecastStore, now).map((f) => f.id));
				const list = forecastStore.filter((f) => {
					if (statusFilter === "active") return f.status === "active";
					if (statusFilter === "resolved") return f.status === "resolved";
					if (statusFilter === "due") return dueIds.has(f.id);
					return true;
				});
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						stats,
						dueCount: dueIds.size,
						forecasts: list.slice(0, 20).map((f) => ({
							id: f.id,
							question: f.question,
							horizon: f.horizon,
							status: f.status,
							baseRate: f.baseRate,
							probability: f.probability,
							resolvesAt: new Date(f.resolvesAt).toISOString(),
							isDue: dueIds.has(f.id),
							independentSourceCount: f.independentSourceCount,
							independentDomains: f.independentDomains,
							missingSignals: f.missingSignals ?? [],
							wardenCounterCase: f.wardenCounterCase,
							falsificationTrigger: f.falsificationTrigger,
							resolutionUrl: f.resolutionUrl,
							resolutionRule: f.resolutionRule,
							brierScore: f.brierScore,
							outcome: f.outcome,
						})),
					},
				};
			}

			if (name === "os_upsert_forecast") {
				const now = Date.now();
				const existingId = String(argsObj.id ?? "").trim();
				const existing = existingId
					? forecastStore.find((f) => f.id === existingId)
					: undefined;

				const marketSnap =
					typeof argsObj.marketP === "number" && Number.isFinite(argsObj.marketP)
						? {
								source: (["polymarket", "metaculus", "manifold", "other"].includes(
									String(argsObj.marketSource ?? ""),
								)
									? String(argsObj.marketSource)
									: "other") as "polymarket" | "metaculus" | "manifold" | "other",
								marketId: String(argsObj.marketId ?? "unknown").trim(),
								marketUrl:
									typeof argsObj.marketUrl === "string"
										? argsObj.marketUrl.trim()
										: undefined,
								p: clampProbability(argsObj.marketP),
								observatoryP: clampProbability(
									typeof argsObj.probability === "number"
										? argsObj.probability
										: (existing?.probability ?? Number(argsObj.baseRate ?? 0.5)),
								),
								capturedAt: now,
							}
						: undefined;

				if (existing) {
					const hasWarden = Boolean(
						argsObj.wardenCounterCase || existing.wardenCounterCase,
					);
					const nextAgentEstimates = { ...(existing.agentEstimates ?? {}) };
					let pooledFromCouncil = false;
					if (
						typeof argsObj.blindEstimateP === "number" &&
						Number.isFinite(argsObj.blindEstimateP)
					) {
						nextAgentEstimates[data.agentNodeId] = {
							agentId: data.agentNodeId,
							agentLabel: data.agentLabel,
							p: clampProbability(argsObj.blindEstimateP),
							rationale:
								String(argsObj.agentRationale ?? argsObj.reason ?? "").trim() ||
								"Independent blind estimate",
							updatedAt: now,
						};
						pooledFromCouncil = true;
					}

					const calStats = computeCalibrationStats(forecastStore);
					const skillWeights: Record<string, number> = {};
					for (const row of calStats.agentLeaderboard) {
						skillWeights[row.agentId] = 1 / Math.max(0.08, row.meanBrier);
					}
					const proposedP =
						typeof argsObj.probability === "number" &&
						Number.isFinite(argsObj.probability)
							? argsObj.probability
							: pooledFromCouncil
								? poolBlindAgentEstimates(
										nextAgentEstimates,
										existing.baseRate,
										skillWeights,
									).pooledP
								: undefined;

					let nextP = existing.probability;
					let delta = 0;
					let capped = false;
					if (proposedP !== undefined) {
						const upd = applyConservativeBayesianUpdate(
							existing.probability,
							proposedP,
							{
								independentDomainsCount: existing.independentDomains.length,
								hasWardenReview: hasWarden,
							},
						);
						nextP = upd.nextP;
						delta = upd.delta;
						capped = upd.capped;
					}
					const shrinkage = computeDomainShrinkage(forecastStore);
					const dom = existing.independentDomains[0] ?? "osint";
					const calP = calibrateProbability(
						nextP,
						existing.baseRate,
						shrinkage[dom]?.alpha ?? 1.0,
					);
					const nextMissing = Array.isArray(argsObj.missingSignals)
						? argsObj.missingSignals.map(String).filter(Boolean).slice(0, 6)
						: existing.missingSignals;
					const nextIndicators = Array.isArray(argsObj.indicators)
						? argsObj.indicators
								.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
								.map((x, idx) => ({
									id: String(x.id ?? `ind-${now}-${idx}`),
									sourceNodeId: String(x.sourceNodeId ?? "").trim(),
									matchExpr: String(x.matchExpr ?? "").trim(),
									logOddsShift: Number(x.logOddsShift ?? 0.35),
									label: typeof x.label === "string" ? x.label.trim() : undefined,
								}))
								.filter((x) => x.sourceNodeId && x.matchExpr)
						: existing.indicators;
					const nextResolutionSpec =
						argsObj.resolutionSpec &&
						typeof argsObj.resolutionSpec === "object" &&
						typeof (argsObj.resolutionSpec as Record<string, unknown>).matchExpr ===
							"string"
							? {
									sourceNodeId:
										typeof (argsObj.resolutionSpec as Record<string, unknown>)
											.sourceNodeId === "string"
											? String(
													(argsObj.resolutionSpec as Record<string, unknown>)
														.sourceNodeId,
												).trim()
											: undefined,
									matchExpr: String(
										(argsObj.resolutionSpec as Record<string, unknown>).matchExpr,
									).trim(),
									invert: Boolean(
										(argsObj.resolutionSpec as Record<string, unknown>).invert,
									),
								}
							: existing.resolutionSpec;
					const nextLinks = Array.isArray(argsObj.linkedForecasts)
						? argsObj.linkedForecasts
								.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
								.map((x) => ({
									targetId: String(x.targetId ?? "").trim(),
									direction: (x.direction === "inhibits" ? "inhibits" : "amplifies") as
										| "amplifies"
										| "inhibits",
									strength: Math.max(0.1, Math.min(1, Number(x.strength ?? 0.5))),
								}))
								.filter((x) => x.targetId && x.targetId !== existing.id)
						: existing.linkedForecasts;
					const nextPilotEstimate =
						typeof argsObj.pilotEstimateP === "number" &&
						Number.isFinite(argsObj.pilotEstimateP)
							? {
									p: clampProbability(argsObj.pilotEstimateP),
									updatedAt: now,
									note:
										typeof argsObj.reason === "string"
											? argsObj.reason.trim()
											: undefined,
								}
							: existing.pilotEstimate;
					const nextHistory =
						delta !== 0 || argsObj.reason
							? [
									...existing.probabilityHistory.slice(-29),
									{
										p: nextP,
										delta,
										at: now,
										reason:
											String(argsObj.reason ?? "").trim() ||
											(pooledFromCouncil
												? "Blind Spatial Council pooled update"
												: "Bayesian probability update"),
										agentLabel: data.agentLabel,
										wardenCritique:
											typeof argsObj.wardenCounterCase === "string"
												? argsObj.wardenCounterCase.trim()
												: undefined,
										marketBenchmarkP: marketSnap?.p,
									},
								]
							: existing.probabilityHistory;
					const updated: ForecastHypothesis = {
						...existing,
						question:
							typeof argsObj.question === "string" && argsObj.question.trim()
								? argsObj.question.trim()
								: existing.question,
						horizon:
							typeof argsObj.horizon === "string"
								? normalizeHorizon(argsObj.horizon)
								: existing.horizon,
						probability: nextP,
						calibratedProbability: calP,
						probabilityHistory: nextHistory,
						agentEstimates: nextAgentEstimates,
						pilotEstimate: nextPilotEstimate,
						indicators: nextIndicators,
						resolutionSpec: nextResolutionSpec,
						linkedForecasts: nextLinks,
						resolutionUrl:
							typeof argsObj.resolutionUrl === "string" && argsObj.resolutionUrl.trim()
								? argsObj.resolutionUrl.trim()
								: existing.resolutionUrl,
						resolutionRule:
							typeof argsObj.resolutionRule === "string" && argsObj.resolutionRule.trim()
								? argsObj.resolutionRule.trim()
								: existing.resolutionRule,
						falsificationTrigger:
							typeof argsObj.falsificationTrigger === "string" &&
							argsObj.falsificationTrigger.trim()
								? argsObj.falsificationTrigger.trim()
								: existing.falsificationTrigger,
						wardenCounterCase:
							typeof argsObj.wardenCounterCase === "string" &&
							argsObj.wardenCounterCase.trim()
								? argsObj.wardenCounterCase.trim()
								: existing.wardenCounterCase,
						missingSignals: nextMissing,
						marketBenchmarks: marketSnap
							? [...(existing.marketBenchmarks ?? []).slice(-11), marketSnap]
							: existing.marketBenchmarks,
						updatedAt: now,
					};
					recordForecastChange(updated);
					return {
						category: "os_graph",
						ok: true,
						result: {
							ok: true,
							action: "updated",
							id: updated.id,
							probability: updated.probability,
							delta,
							logOddsStepCapped: capped,
							independentSourceCount: updated.independentSourceCount,
							independentDomains: updated.independentDomains,
						},
					};
				}

				const activeCount = forecastStore.filter((f) => f.status === "active").length;
				if (activeCount >= MAX_ACTIVE_HYPOTHESES) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: `Active hypothesis cap (${MAX_ACTIVE_HYPOTHESES}) reached. Resolve or update an existing hypothesis first.`,
						},
					};
				}

				const question = String(argsObj.question ?? "").trim();
				const resolutionRule = String(argsObj.resolutionRule ?? "").trim();
				if (!question || !resolutionRule) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error:
								"Creating a forecast requires both a concrete 'question' and an objective 'resolutionRule'.",
						},
					};
				}
				const baseRate =
					typeof argsObj.baseRate === "number" && Number.isFinite(argsObj.baseRate)
						? clampProbability(argsObj.baseRate)
						: 0.25;
				const initialP =
					typeof argsObj.probability === "number" && Number.isFinite(argsObj.probability)
						? applyConservativeBayesianUpdate(baseRate, argsObj.probability, {
								independentDomainsCount: 1,
								hasWardenReview: Boolean(argsObj.wardenCounterCase),
							}).nextP
						: baseRate;
				const resolvesAt =
					typeof argsObj.resolvesAtIso === "string" &&
					Number.isFinite(Date.parse(argsObj.resolvesAtIso))
						? Date.parse(argsObj.resolvesAtIso)
						: now + Math.max(6, Number(argsObj.resolvesInHours ?? 168)) * 3_600_000;
				const region =
					typeof argsObj.regionLat === "number" &&
					typeof argsObj.regionLng === "number"
						? {
								label: String(argsObj.regionLabel ?? "Region"),
								lat: argsObj.regionLat,
								lng: argsObj.regionLng,
							}
						: undefined;

				const parsedIndicators = Array.isArray(argsObj.indicators)
					? argsObj.indicators
							.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
							.map((x, idx) => ({
								id: String(x.id ?? `ind-${now}-${idx}`),
								sourceNodeId: String(x.sourceNodeId ?? "").trim(),
								matchExpr: String(x.matchExpr ?? "").trim(),
								logOddsShift: Number(x.logOddsShift ?? 0.35),
								label: typeof x.label === "string" ? x.label.trim() : undefined,
							}))
							.filter((x) => x.sourceNodeId && x.matchExpr)
					: undefined;
				const parsedResolutionSpec =
					argsObj.resolutionSpec &&
					typeof argsObj.resolutionSpec === "object" &&
					typeof (argsObj.resolutionSpec as Record<string, unknown>).matchExpr ===
						"string"
						? {
								sourceNodeId:
									typeof (argsObj.resolutionSpec as Record<string, unknown>)
										.sourceNodeId === "string"
										? String(
												(argsObj.resolutionSpec as Record<string, unknown>)
													.sourceNodeId,
											).trim()
										: undefined,
								matchExpr: String(
									(argsObj.resolutionSpec as Record<string, unknown>).matchExpr,
								).trim(),
								invert: Boolean(
									(argsObj.resolutionSpec as Record<string, unknown>).invert,
								),
							}
						: undefined;
				const parsedLinks = Array.isArray(argsObj.linkedForecasts)
					? argsObj.linkedForecasts
							.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
							.map((x) => ({
								targetId: String(x.targetId ?? "").trim(),
								direction: (x.direction === "inhibits" ? "inhibits" : "amplifies") as
									| "amplifies"
									| "inhibits",
								strength: Math.max(0.1, Math.min(1, Number(x.strength ?? 0.5))),
							}))
							.filter((x) => x.targetId)
					: undefined;

				const createdBase = createForecastHypothesis({
					question,
					horizon: normalizeHorizon(
						typeof argsObj.horizon === "string" ? argsObj.horizon : undefined,
					),
					baseRate,
					probability: initialP,
					resolvesAt,
					resolutionUrl:
						typeof argsObj.resolutionUrl === "string"
							? argsObj.resolutionUrl
							: undefined,
					resolutionRule,
					resolutionSpec: parsedResolutionSpec,
					indicators: parsedIndicators,
					linkedForecasts: parsedLinks,
					falsificationTrigger:
						typeof argsObj.falsificationTrigger === "string"
							? argsObj.falsificationTrigger
							: undefined,
					wardenCounterCase:
						typeof argsObj.wardenCounterCase === "string"
							? argsObj.wardenCounterCase
							: undefined,
					missingSignals: Array.isArray(argsObj.missingSignals)
						? argsObj.missingSignals.map(String)
						: undefined,
					marketBenchmarks: marketSnap ? [marketSnap] : undefined,
					region,
					agentLabel: data.agentLabel,
					reason:
						typeof argsObj.reason === "string" ? argsObj.reason : undefined,
				});
				const created: ForecastHypothesis = {
					...createdBase,
					agentEstimates:
						typeof argsObj.blindEstimateP === "number" &&
						Number.isFinite(argsObj.blindEstimateP)
							? {
									[data.agentNodeId]: {
										agentId: data.agentNodeId,
										agentLabel: data.agentLabel,
										p: clampProbability(argsObj.blindEstimateP),
										rationale:
											String(argsObj.agentRationale ?? argsObj.reason ?? "").trim() ||
											"Independent blind estimate",
										updatedAt: now,
									},
								}
							: undefined,
					pilotEstimate:
						typeof argsObj.pilotEstimateP === "number" &&
						Number.isFinite(argsObj.pilotEstimateP)
							? {
									p: clampProbability(argsObj.pilotEstimateP),
									updatedAt: now,
									note:
										typeof argsObj.reason === "string"
											? argsObj.reason.trim()
											: undefined,
								}
							: undefined,
				};
				recordForecastChange(created);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						action: "created",
						id: created.id,
						question: created.question,
						baseRate: created.baseRate,
						probability: created.probability,
						resolvesAt: new Date(created.resolvesAt).toISOString(),
					},
				};
			}

			if (name === "os_log_forecast_evidence") {
				const forecastId = String(argsObj.forecastId ?? "").trim();
				const target = forecastStore.find((f) => f.id === forecastId);
				if (!target) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: `Forecast '${forecastId}' not found.` },
					};
				}
				const summary = String(argsObj.summary ?? "").trim();
				const sourceName = String(argsObj.sourceName ?? "").trim();
				if (!summary || !sourceName) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "summary and sourceName are required." },
					};
				}
				const now = Date.now();
				const direction =
					String(argsObj.direction) === "contradicting"
						? "contradicting"
						: "supporting";
				const domain = normalizeDomain(
					typeof argsObj.domain === "string" ? argsObj.domain : undefined,
				);
				const sourceUrl =
					typeof argsObj.sourceUrl === "string"
						? argsObj.sourceUrl.trim() || undefined
						: undefined;
				const clusterId = normalizeClusterId(
					typeof argsObj.sourceClusterId === "string"
						? argsObj.sourceClusterId
						: undefined,
					sourceUrl,
					summary,
				);
				const alreadySeenCluster = target.evidence.some(
					(e) => e.sourceClusterId === clusterId,
				);
				const echoCheck = detectEvidenceEcho(summary, target.evidence);
				const ev: ForecastEvidence = {
					id: `ev-${now}-${target.evidence.length}`,
					summary,
					direction,
					domain,
					sourceName,
					sourceUrl,
					sourceClusterId: clusterId,
					sourceNodeId:
						typeof argsObj.sourceNodeId === "string"
							? argsObj.sourceNodeId.trim() || undefined
							: undefined,
					suspectedEchoOf: echoCheck.isEcho ? echoCheck.matchedEvidenceId : undefined,
					observedAt: now,
				};
				const nextEvidence = [...target.evidence.slice(-29), ev];
				const metrics = recomputeIndependenceMetrics(nextEvidence);

				let nextP = target.probability;
				let delta = 0;
				if (
					typeof argsObj.proposedProbability === "number" &&
					Number.isFinite(argsObj.proposedProbability)
				) {
					const upd = applyConservativeBayesianUpdate(
						target.probability,
						argsObj.proposedProbability,
						{
							independentDomainsCount: metrics.independentDomains.length,
							hasWardenReview: Boolean(target.wardenCounterCase),
							maxStepLogOdds:
								alreadySeenCluster || echoCheck.isEcho ? 0.12 : undefined,
						},
					);
					nextP = upd.nextP;
					delta = upd.delta;
				}

				const updated: ForecastHypothesis = {
					...target,
					evidence: nextEvidence,
					independentSourceCount: metrics.independentSourceCount,
					independentDomains: metrics.independentDomains,
					probability: nextP,
					probabilityHistory:
						delta !== 0
							? [
									...target.probabilityHistory.slice(-29),
									{
										p: nextP,
										delta,
										at: now,
										reason:
											String(argsObj.reason ?? "").trim() ||
											`${direction} [${domain}] ${sourceName}`,
										agentLabel: data.agentLabel,
									},
								]
							: target.probabilityHistory,
					updatedAt: now,
				};
				recordForecastChange(updated);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						forecastId: updated.id,
						clusterId,
						duplicateSyndicatedCluster: alreadySeenCluster,
						suspectedEchoOf: echoCheck.isEcho ? echoCheck.matchedEvidenceId : null,
						echoSimilarity: echoCheck.similarity,
						independentSourceCount: updated.independentSourceCount,
						independentDomains: updated.independentDomains,
						probability: updated.probability,
						delta,
					},
				};
			}

			if (name === "os_queue_sensor_roadmap") {
				const codingBase =
					process.env.OBSERVATORY_CODING_URL ?? "http://127.0.0.1:8766";
				const sidecarToken = (process.env.OBSERVATORY_SIDECAR_TOKEN ?? "").trim();
				try {
					const resp = await fetchWithTimeout(
						`${codingBase}/api/dream/roadmap`,
						{
							method: "POST",
							headers: {
								"Content-Type": "application/json",
								...(sidecarToken
									? { Authorization: `Bearer ${sidecarToken}` }
									: {}),
							},
							body: JSON.stringify({
								tier: "mcp_tool",
								priority: "high",
								title: String(argsObj.title ?? "Blind-Spot MCP Sensor"),
								signal: String(argsObj.signal ?? ""),
								forecastId: argsObj.forecastId ? String(argsObj.forecastId) : undefined,
								sourceUrl: argsObj.sourceUrl ? String(argsObj.sourceUrl) : undefined,
								spec: String(argsObj.spec ?? ""),
							}),
						},
						6000,
					);
					const dataOut = (await resp.json().catch(() => ({}))) as Record<
						string,
						unknown
					>;
					return {
						category: "os_graph",
						ok: resp.ok,
						result: dataOut,
					};
				} catch (err) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error:
								err instanceof Error ? err.message : "coding-sidecar offline",
						},
					};
				}
			}

			if (name === "os_resolve_forecast") {
				const forecastId = String(argsObj.forecastId ?? "").trim();
				const target = forecastStore.find((f) => f.id === forecastId);
				if (!target) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: `Forecast '${forecastId}' not found.` },
					};
				}
				const outcomeNum = Number(argsObj.outcome);
				if (outcomeNum !== 0 && outcomeNum !== 1) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "outcome must be 0 or 1." },
					};
				}
				const postMortem = String(argsObj.postMortem ?? "").trim() || "Resolved.";
				const resolved = resolveForecastHypothesis(
					target,
					outcomeNum as 0 | 1,
					postMortem,
				);
				recordForecastChange(resolved);

				// Automatically promote a Calibration Star into Memory Sky using TW-Brier parity!
				const endBrier = resolved.brierScore ?? 0;
				const twBrier = resolved.timeWeightedBrier ?? endBrier;
				const qualityTag =
					twBrier < 0.15
						? "calibration-emerald"
						: twBrier >= 0.25
							? "calibration-amber"
							: "calibration-neutral";
				const calMem: OsMemoryEntry = {
					id: `mem-cal-${resolved.id}`,
					key: `Calibration · ${resolved.question.slice(0, 40)}`,
					value: `Outcome=${outcomeNum}, P=${Math.round(resolved.probability * 100)}% (base ${Math.round(resolved.baseRate * 100)}%), TW-Brier=${twBrier.toFixed(3)} (end ${endBrier.toFixed(3)}). ${postMortem}`,
					category: "finding",
					sourceAgent: data.agentLabel,
					updatedAt: Date.now(),
					tags: ["calibration", qualityTag, ...resolved.independentDomains],
					importance: twBrier >= 0.25 ? 0.92 : 0.78,
				};
				savedMemories.push(calMem);
				memoryStore.unshift(calMem);

				const stats = computeCalibrationStats(forecastStore);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						forecastId: resolved.id,
						outcome: outcomeNum,
						brierScore: resolved.brierScore,
						timeWeightedBrier: resolved.timeWeightedBrier,
						baseRateBrier: resolved.baseRateBrier,
						beatBaseRate: twBrier < (resolved.baseRateBrier ?? 1),
						rollingBrierSkillScore: stats.brierSkillScore,
						calibrationStarMemoryId: calMem.id,
					},
				};
			}

			// 4. Observatory OS self-modification tools
			if (!data.allowGraphTools) {
				return {
					category: "os_graph",
					ok: false,
					result: {
						ok: false,
						error: "Graph mutation tools are disabled on this agent node.",
					},
				};
			}

			if (name === "os_list_blueprints") {
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, blueprints: GENERIC_BLUEPRINTS },
				};
			}

			if (name === "os_apply_blueprint") {
				const rawCustom = cleanArgs.blueprintJson;
				const bp =
					rawCustom !== undefined && String(rawCustom).trim() !== ""
						? parseWorkflowBlueprint(
								typeof rawCustom === "string"
									? rawCustom
									: JSON.stringify(rawCustom),
							)
						: buildBlueprintFromPattern({
								patternId: String(cleanArgs.patternId ?? ""),
								prefix: cleanArgs.prefix ? String(cleanArgs.prefix) : undefined,
								labelPrefix: cleanArgs.labelPrefix
									? String(cleanArgs.labelPrefix)
									: undefined,
								url: cleanArgs.url ? String(cleanArgs.url) : undefined,
								extractPath: cleanArgs.extractPath
									? String(cleanArgs.extractPath)
									: undefined,
								fieldMapJson: cleanArgs.fieldMapJson
									? String(cleanArgs.fieldMapJson)
									: undefined,
								matchExpr: cleanArgs.matchExpr
									? String(cleanArgs.matchExpr)
									: undefined,
								webhookUrl: cleanArgs.webhookUrl
									? String(cleanArgs.webhookUrl)
									: undefined,
								speakTemplate: cleanArgs.speakTemplate
									? String(cleanArgs.speakTemplate)
									: undefined,
								promptTemplate: cleanArgs.promptTemplate
									? String(cleanArgs.promptTemplate)
									: undefined,
								maxBatchItems:
									typeof cleanArgs.maxBatchItems === "number"
										? cleanArgs.maxBatchItems
										: undefined,
								intervalSec:
									typeof cleanArgs.intervalSec === "number"
										? cleanArgs.intervalSec
										: undefined,
							});
				if (!bp) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: rawCustom
								? "Invalid blueprintJson (must be observatory-blueprint v1)"
								: `Unknown blueprint patternId "${String(cleanArgs.patternId ?? "")}"`,
						},
					};
				}
				const existingDisplay = cleanArgs.reuseExistingDisplay
					? virtualNodes.find((n) => n.specialKind === "intel-reader-display")
					: undefined;
				const existingGlobe = cleanArgs.connectToGlobe
					? virtualNodes.find((n) => n.specialKind === "world-globe")
					: undefined;
				const placedIds: string[] = [];
				const idMap = new Map<string, string>();
				const bpNodes = existingDisplay
					? bp.nodes.filter((n) => n.specialKind !== "intel-reader-display")
					: bp.nodes;
				if (existingDisplay) {
					for (const n of bp.nodes) {
						if (n.specialKind === "intel-reader-display") {
							idMap.set(n.id, existingDisplay.id);
						}
					}
				}
				const idSuffix =
					typeof cleanArgs.idSuffix === "string" && cleanArgs.idSuffix.trim()
						? cleanArgs.idSuffix.trim()
						: String(Date.now()).slice(-4);
				cleanArgs.idSuffix = idSuffix;
				for (const bn of bpNodes) {
					const cell = findVirtualFreeCell(virtualNodes, bn.grid);
					if (!cell) continue;
					let newId = bn.id;
					if (virtualNodes.some((n) => n.id === newId)) {
						newId = `${bn.id}-${idSuffix}`;
						let bump = 1;
						while (virtualNodes.some((n) => n.id === newId)) {
							newId = `${bn.id}-${idSuffix}-${bump++}`;
						}
					}
					idMap.set(bn.id, newId);
					virtualNodes.push({
						id: newId,
						label: bn.label,
						componentId: bn.componentId,
						specialKind: bn.specialKind,
						grid: cell,
						status: "idle",
						url: bn.config.url,
						config: pickSafeConfig(bn.config as Record<string, unknown>),
					});
					placedIds.push(newId);
				}
				for (const be of bp.edges) {
					const fromNode = idMap.get(be.fromNode);
					const toNode = idMap.get(be.toNode);
					if (!fromNode || !toNode) continue;
					virtualEdges.push({
						id: `${fromNode}:${be.fromPort}->${toNode}:${be.toPort}`,
						fromNode,
						fromPort: be.fromPort,
						toNode,
						toPort: be.toPort,
						protocol: be.protocol,
						contract: be.contract,
					});
				}
				if (existingGlobe) {
					const xfrm = virtualNodes.find(
						(n) =>
							placedIds.includes(n.id) && n.specialKind === "data-transform",
					);
					if (xfrm) {
						virtualEdges.push({
							id: `${xfrm.id}:1->${existingGlobe.id}:0`,
							fromNode: xfrm.id,
							fromPort: 1,
							toNode: existingGlobe.id,
							toPort: 0,
							protocol: "sse",
							contract: "geo_stream",
						});
					}
				}
				accumulatedMutations.push({
					name: "os_apply_blueprint",
					args: cleanArgs,
				});
				return {
					category: "os_graph",
					ok: placedIds.length > 0,
					result: {
						ok: placedIds.length > 0,
						patternId: String(cleanArgs.patternId),
						spawnedNodeIds: placedIds,
						edgeCount: bp.edges.length,
					},
				};
			}

			if (name === "os_spawn_node") {
				const specialKind = cleanArgs.specialKind
					? String(cleanArgs.specialKind)
					: undefined;
				const spec =
					specialKind && specialKind in SPECIAL_NODES
						? SPECIAL_NODES[specialKind as keyof typeof SPECIAL_NODES]
						: undefined;
				const rawId = cleanArgs.id
					? String(cleanArgs.id)
					: `${specialKind ?? cleanArgs.agentPresetId ?? cleanArgs.componentId ?? "node"}-${Date.now() % 10000}-${virtualNodes.length}`;
				if (virtualNodes.some((n) => n.id === rawId)) {
					return {
						category: "os_graph",
						ok: true,
						result: {
							ok: true,
							alreadyExisted: true,
							id: rawId,
							node: virtualNodes.find((n) => n.id === rawId),
						},
					};
				}

				const agentSnap = virtualNodes.find((n) => n.id === data.agentNodeId);
				let grid: [number, number] | null = null;
				if (
					typeof cleanArgs.gridX === "number" &&
					typeof cleanArgs.gridZ === "number"
				) {
					const gx = Math.round(cleanArgs.gridX);
					const gz = Math.round(cleanArgs.gridZ);
					if (!virtualNodes.some((n) => n.grid[0] === gx && n.grid[1] === gz)) {
						grid = [gx, gz];
					}
				}
				if (!grid) {
					grid = findVirtualFreeCell(virtualNodes, agentSnap?.grid ?? [0, 0]);
				}

				const normalizedArgs: Record<string, ToolArgValue> = {
					...cleanArgs,
					id: rawId,
					gridX: grid[0],
					gridZ: grid[1],
				};
				accumulatedMutations.push({
					name: "os_spawn_node",
					args: normalizedArgs,
				});

				const snap: GraphNodeSnapshot = {
					id: rawId,
					label: String(cleanArgs.label ?? spec?.name ?? rawId),
					componentId: String(
						cleanArgs.componentId ??
							spec?.fallbackComponentId ??
							"agent-orchestrator",
					),
					specialKind,
					agentPresetId: cleanArgs.agentPresetId
						? String(cleanArgs.agentPresetId)
						: undefined,
					grid,
					status: "idle",
					regionPreset: cleanArgs.regionPreset
						? String(cleanArgs.regionPreset)
						: undefined,
					url: cleanArgs.url ? String(cleanArgs.url) : undefined,
					config: pickSafeConfig(cleanArgs),
				};
				virtualNodes.push(snap);

				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						id: snap.id,
						label: snap.label,
						grid: snap.grid,
						inputs: spec?.inputs.map(
							(p, i) => `${i}:${p.name}(${p.contract})`,
						) ?? ["0:LLM Provider(llm_provider)", "1:Tool/Input(tool_mcp)"],
						outputs: spec?.outputs.map(
							(p, i) => `${i}:${p.name}(${p.contract})`,
						) ?? ["0:Message Out(message_out)", "1:Data Stream(data_stream)"],
					},
				};
			}

			if (name === "os_connect_nodes") {
				const sourceNodeId = String(cleanArgs.sourceNodeId ?? "");
				const targetNodeId = String(cleanArgs.targetNodeId ?? "");
				const sourcePort = Math.max(0, Math.round(Number(cleanArgs.sourcePort ?? 0)));
				const targetPort = Math.max(0, Math.round(Number(cleanArgs.targetPort ?? 0)));
				const srcNode = virtualNodes.find((n) => n.id === sourceNodeId);
				const dstNode = virtualNodes.find((n) => n.id === targetNodeId);
				if (!srcNode) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: `Unknown sourceNodeId "${sourceNodeId}"`,
						},
					};
				}
				if (!dstNode) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: `Unknown targetNodeId "${targetNodeId}"`,
						},
					};
				}
				const srcSpec =
					srcNode.specialKind && srcNode.specialKind in SPECIAL_NODES
						? SPECIAL_NODES[srcNode.specialKind as keyof typeof SPECIAL_NODES]
						: undefined;
				const dstSpec =
					dstNode.specialKind && dstNode.specialKind in SPECIAL_NODES
						? SPECIAL_NODES[dstNode.specialKind as keyof typeof SPECIAL_NODES]
						: undefined;
				const inferredContract =
					srcSpec?.outputs[sourcePort]?.contract ??
					dstSpec?.inputs[targetPort]?.contract ??
					"data_stream";
				const edgeId = `${sourceNodeId}:${sourcePort}->${targetNodeId}:${targetPort}`;
				if (!virtualEdges.some((e) => e.id === edgeId)) {
					virtualEdges.push({
						id: edgeId,
						fromNode: sourceNodeId,
						fromPort: sourcePort,
						toNode: targetNodeId,
						toPort: targetPort,
						protocol: String(cleanArgs.protocol ?? "https"),
						contract: inferredContract,
					});
					accumulatedMutations.push({
						name: "os_connect_nodes",
						args: {
							sourceNodeId,
							sourcePort,
							targetNodeId,
							targetPort,
							protocol: String(cleanArgs.protocol ?? "https"),
							contract: inferredContract,
						},
					});
				}
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						edgeId,
						sourceNodeId,
						targetNodeId,
						contract: inferredContract,
					},
				};
			}

			if (name === "os_update_node_config") {
				const nodeId = String(cleanArgs.nodeId ?? "");
				const target = virtualNodes.find((n) => n.id === nodeId);
				if (!target) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: `Unknown nodeId "${nodeId}"` },
					};
				}
				if (cleanArgs.regionPreset)
					target.regionPreset = String(cleanArgs.regionPreset);
				if (cleanArgs.model) target.model = String(cleanArgs.model);
				if (cleanArgs.baseUrl) target.baseUrl = String(cleanArgs.baseUrl);
				if (cleanArgs.url) target.url = String(cleanArgs.url);
				target.config = pickSafeConfig(cleanArgs, target.config);
				accumulatedMutations.push({
					name: "os_update_node_config",
					args: cleanArgs,
				});
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, nodeId, updated: Object.keys(cleanArgs) },
				};
			}

			if (name === "os_remove_node") {
				const nodeId = String(cleanArgs.nodeId ?? "");
				const idx = virtualNodes.findIndex((n) => n.id === nodeId);
				if (idx < 0) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: `Unknown nodeId "${nodeId}"` },
					};
				}
				virtualNodes.splice(idx, 1);
				for (let i = virtualEdges.length - 1; i >= 0; i--) {
					if (
						virtualEdges[i].fromNode === nodeId ||
						virtualEdges[i].toNode === nodeId
					) {
						virtualEdges.splice(i, 1);
					}
				}
				accumulatedMutations.push({ name: "os_remove_node", args: { nodeId } });
				return {
					category: "os_graph",
					ok: true,
					result: { ok: true, removed: nodeId },
				};
			}

			if (name === "os_disconnect_edge") {
				const edgeId = cleanArgs.edgeId ? String(cleanArgs.edgeId) : "";
				const src = cleanArgs.sourceNodeId
					? String(cleanArgs.sourceNodeId)
					: "";
				const dst = cleanArgs.targetNodeId
					? String(cleanArgs.targetNodeId)
					: "";
				let removed = 0;
				for (let i = virtualEdges.length - 1; i >= 0; i--) {
					const e = virtualEdges[i];
					if (
						(edgeId && e.id === edgeId) ||
						(src && dst && e.fromNode === src && e.toNode === dst)
					) {
						accumulatedMutations.push({
							name: "os_disconnect_edge",
							args: { edgeId: e.id },
						});
						virtualEdges.splice(i, 1);
						removed++;
					}
				}
				return {
					category: "os_graph",
					ok: removed > 0,
					result: { ok: removed > 0, removed },
				};
			}

			if (name === "os_convene_council") {
				const topic = String(cleanArgs.topic ?? "").trim();
				const roles = Array.isArray(cleanArgs.roles)
					? cleanArgs.roles.map(String).slice(0, 3)
					: ["Architect", "Risk Critic", "Researcher"];
				if (!topic) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "topic is required" },
					};
				}
				accumulatedMutations.push({
					name: "os_convene_council",
					args: { topic, roles },
				});
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						convened: true,
						topic,
						roles,
						note: "Spatial Council summoned on the 3D board.",
					},
				};
			}

			if (name === "os_deploy_coding_agent") {
				const tier = String(cleanArgs.tier ?? "artifact");
				const title = String(cleanArgs.title ?? "").trim();
				const specification = String(cleanArgs.specification ?? "").trim();
				const codingBase =
					process.env.OBSERVATORY_CODING_URL ?? "http://127.0.0.1:8766";
				if (!title || !specification) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "title and specification are required" },
					};
				}
				try {
					// Ensure a Forge (`coding-agent`) 3D node exists on the board
					const existingForge = virtualNodes.find(
						(n) => n.specialKind === "coding-agent",
					);
					if (!existingForge) {
						accumulatedMutations.push({
							name: "os_spawn_node",
							args: {
								id: "forge-coder",
								label: "Forge · Coding Agent",
								specialKind: "coding-agent",
								componentId: "agent-orchestrator",
							},
						});
						const llmN = virtualNodes.find(
							(n) =>
								n.specialKind === "local-llm-provider" ||
								n.componentId === "llm-inference-server",
						);
						if (llmN) {
							accumulatedMutations.push({
								name: "os_connect_nodes",
								args: {
									sourceNodeId: llmN.id,
									sourcePort: 0,
									targetNodeId: "forge-coder",
									targetPort: 1,
								},
							});
						}
					}
					const isUserInitiated = data.isIdle
						? false
						: typeof data.userInitiated === "boolean"
							? data.userInitiated
							: typeof cleanArgs.userInitiated === "boolean"
								? cleanArgs.userInitiated
								: false;
					const sidecarHeaders = new Headers({ "Content-Type": "application/json" });
					const sidecarBearer = getServerEnv("OBSERVATORY_SIDECAR_TOKEN");
					if (sidecarBearer) {
						sidecarHeaders.set("Authorization", `Bearer ${sidecarBearer}`);
					}
					const resp = await fetchWithTimeout(
						`${codingBase}/api/missions`,
						{
							method: "POST",
							headers: sidecarHeaders,
							body: JSON.stringify({
								tier,
								title,
								specification,
								targetFiles: cleanArgs.targetFiles,
								autoConnectToNodeId: cleanArgs.autoConnectToNodeId,
								userInitiated: isUserInitiated,
							}),
						},
						6000,
					);
					const respData = (await resp.json()) as Record<string, unknown>;
					return {
						category: "os_graph",
						ok: resp.ok,
						result: respData,
					};
				} catch (err) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error:
								err instanceof Error
									? `coding-sidecar unreachable: ${err.message}`
									: "coding-sidecar unreachable",
						},
					};
				}
			}

			if (name === "os_inspect_coding_missions") {
				const codingBase =
					process.env.OBSERVATORY_CODING_URL ?? "http://127.0.0.1:8766";
				const sidecarToken = (process.env.OBSERVATORY_SIDECAR_TOKEN ?? "").trim();
				const authHeaders: Record<string, string> = sidecarToken
					? { Authorization: `Bearer ${sidecarToken}` }
					: {};
				const mid = cleanArgs.missionId ? String(cleanArgs.missionId) : "";
				try {
					const [mRes, tRes] = await Promise.all([
						fetchWithTimeout(
							mid
								? `${codingBase}/api/missions/${encodeURIComponent(mid)}`
								: `${codingBase}/api/missions`,
							{ method: "GET", headers: authHeaders },
							4000,
						),
						fetchWithTimeout(
							`${codingBase}/api/tools`,
							{ method: "GET", headers: authHeaders },
							4000,
						),
					]);
					const missions = await mRes.json().catch(() => ({}));
					const tools = await tRes.json().catch(() => ({}));
					return {
						category: "os_graph",
						ok: mRes.ok,
						result: { missions, tools },
					};
				} catch (err) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: err instanceof Error ? err.message : "coding-sidecar offline",
						},
					};
				}
			}

			if (name === "os_rollback_self_evolution") {
				const codingBase =
					process.env.OBSERVATORY_CODING_URL ?? "http://127.0.0.1:8766";
				const sidecarToken = (process.env.OBSERVATORY_SIDECAR_TOKEN ?? "").trim();
				try {
					const resp = await fetchWithTimeout(
						`${codingBase}/api/rollback`,
						{
							method: "POST",
							headers: {
								"Content-Type": "application/json",
								...(sidecarToken
									? { Authorization: `Bearer ${sidecarToken}` }
									: {}),
							},
							body: JSON.stringify(
								cleanArgs.ref ? { ref: String(cleanArgs.ref) } : {},
							),
						},
						10_000,
					);
					const respData = (await resp.json()) as Record<string, unknown>;
					return {
						category: "os_graph",
						ok: resp.ok,
						result: respData,
					};
				} catch (err) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: err instanceof Error ? err.message : "rollback failed",
						},
					};
				}
			}

			return {
				category: "os_graph",
				ok: false,
				result: { ok: false, error: `Unknown tool "${name}"` },
			};
		};

		// Execute the real multi-turn OpenAI Responses API agentic loop (or a single live step when stepMode=true)
		let totalTokens = 0;
		let lastPromptTokens = 0;
		let turns = 0;
		let finished = false;
		let lastProtocol: "openai-responses" | "chat-completions" =
			"openai-responses";
		let lastEndpoint = `${v1Base}/responses`;
		let finalReply = "";
		let effectiveContextWindow = data.contextWindow ?? 32_768;
		const startStep = data.stepTurn ?? 1;
		const endStep = data.stepMode ? startStep : startStep + maxTurns - 1;

		try {
			const { checkTokenBudgetPolicy, recordTokenUsage } = await import("./warden-policy");
			for (let step = startStep; step <= endStep; step++) {
				const budget = checkTokenBudgetPolicy(undefined, v1Base);
				if (!budget.ok) {
					finalReply = budget.reason ?? "Session token budget reached.";
					finished = true;
					break;
				}
				turns = step;

				// Prune old tool payloads and auto-compact if approaching ~75% of contextWindow
				const compacted = await compactResponsesInput(input, {
					keepRecentTurns: 4,
					contextWindow: effectiveContextWindow,
					promptTokens: lastPromptTokens,
					instructions,
				});
				input.splice(0, input.length, ...compacted.items);
				if (compacted.compacted) {
					lastPromptTokens = 0;
				}

				let turnResult: ParsedModelTurn;
				try {
					turnResult = await callModelTurn({
						v1Base,
						apiSchema,
						model,
						apiKey,
						reasoningEffort: data.reasoningEffort,
						instructions,
						input,
						tools,
					});
				} catch (turnErr) {
					const errMsg =
						turnErr instanceof Error ? turnErr.message : String(turnErr);
					if (
						/HTTP\s*400[\s\S]*(context|token|too\s+long|n_ctx|maximum\s+context|exceeded|length)/i.test(
							errMsg,
						)
					) {
						effectiveContextWindow = Math.max(
							4096,
							Math.floor(effectiveContextWindow * 0.8),
						);
						const forced = await compactResponsesInput(input, {
							keepRecentTurns: 2,
							contextWindow: effectiveContextWindow,
							promptTokens: lastPromptTokens,
							instructions,
							force: true,
						});
						input.splice(0, input.length, ...forced.items);
						lastPromptTokens = 0;
						turnResult = await callModelTurn({
							v1Base,
							apiSchema,
							model,
							apiKey,
							reasoningEffort: data.reasoningEffort,
							instructions,
							input,
							tools,
						});
					} else {
						throw turnErr;
					}
				}

				lastProtocol = turnResult.wireProtocol;
				lastEndpoint = turnResult.endpoint;
				totalTokens += turnResult.tokens;
				if (turnResult.promptTokens && turnResult.promptTokens > 0) {
					lastPromptTokens = turnResult.promptTokens;
				}
				recordTokenUsage(turnResult.tokens);
				if (turnResult.text) finalReply = turnResult.text;

				if (turnResult.functionCalls.length === 0) {
					if (
						turnResult.incomplete ||
						turnResult.finishReason === "length" ||
						turnResult.finishReason === "max_tokens"
					) {
						if (turnResult.text) {
							input.push({
								type: "message",
								role: "assistant",
								content: turnResult.text,
							});
						}
						input.push({
							type: "message",
							role: "user",
							content:
								"Your previous output was truncated (status=incomplete / finish_reason=length). Continue directly from where you left off or invoke the needed OS tool.",
						});
						finished = false;
						continue;
					}
					finished = true;
					break;
				}

				// Record every function_call item into the Responses API input history
				for (const fc of turnResult.functionCalls) {
					input.push({
						type: "function_call",
						call_id: fc.callId,
						name: fc.name,
						arguments: fc.argumentsRaw,
					});
				}

				// Execute every tool call and append function_call_output items for the next model turn
				for (const fc of turnResult.functionCalls) {
					const t0 = Date.now();
					const execRes = await executeToolCall(fc.name, fc.argumentsRaw);
					const serialized = JSON.stringify(execRes.result);

					trace.push({
						callId: fc.callId,
						turn: step,
						name: fc.name,
						category: execRes.category,
						argsJson: truncateText(fc.argumentsRaw, 400),
						outputPreview: truncateText(serialized, 500),
						ok: execRes.ok,
						durationMs: Date.now() - t0,
					});

					input.push({
						type: "function_call_output",
						call_id: fc.callId,
						output: truncateText(serialized, 6000),
					});
				}
			}

			return {
				liveModel: true,
				providerUsed: `${kind}:${model}`,
				wireProtocol: lastProtocol,
				endpointUsed: lastEndpoint,
				reply:
					finalReply ||
					(trace.length > 0
						? `Completed ${trace.length} live tool call${trace.length === 1 ? "" : "s"} across ${turns} turn${turns === 1 ? "" : "s"} via ${model}.`
						: "Completed."),
				toolCalls: accumulatedMutations,
				emittedAlerts,
				publishedIntel,
				scheduledTasks,
				savedMemories,
				updatedForecasts,
				delegations,
				trace,
				turns,
				totalTokens,
				latencyMs: Date.now() - started,
				done: data.stepMode ? finished : true,
				nextInputItems: data.stepMode && !finished ? input : undefined,
			};
		} catch (err) {
			const connectionError =
				err instanceof Error ? err.message : "Could not reach LLM endpoint";

			if (data.allowDemoFallback) {
				const fallback = planLocalFallback(data);
				const demoTrace: ToolTraceStep[] = fallback.toolCalls.map(
					(tc, idx) => ({
						callId: `demo_${idx}`,
						turn: 1,
						name: tc.name,
						category: "os_graph",
						argsJson: JSON.stringify(tc.args),
						outputPreview: "Staged by offline demo planner",
						ok: true,
						durationMs: 1,
					}),
				);
				return {
					liveModel: false,
					providerUsed: "offline-demo-planner",
					wireProtocol: "offline-demo",
					endpointUsed: lastEndpoint,
					reply: fallback.reply,
					toolCalls: fallback.toolCalls,
					emittedAlerts: [],
					publishedIntel: [],
					scheduledTasks: [],
					savedMemories: [],
					updatedForecasts: [],
					delegations: [],
					trace: demoTrace,
					turns: 1,
					totalTokens: 0,
					latencyMs: Date.now() - started,
					connectionError,
				};
			}

			return {
				liveModel: false,
				providerUsed: `${kind}:${model} (unreachable)`,
				wireProtocol: "error",
				endpointUsed: lastEndpoint,
				reply: `Live model call to ${lastEndpoint} failed (${connectionError}). Configure a live local model (Ollama / LM Studio / vLLM) or OpenAI API key on the AI Model node, or enable Offline Demo Fallback.`,
				toolCalls: [],
				emittedAlerts: [],
				publishedIntel: [],
				scheduledTasks: [],
				savedMemories: [],
				updatedForecasts: [],
				delegations: [],
				trace: [],
				turns: 0,
				totalTokens: 0,
				latencyMs: Date.now() - started,
				connectionError,
			};
		}
	});

/**
 * Probes a Streamable-HTTP / JSON-RPC 2.0 MCP server from the Node backend,
 * returning full tool names, descriptions, and JSON schemas so connected agents
 * can register and invoke them directly via the OpenAI Responses API.
 */
export const probeMcpServer = createServerFn({ method: "POST" })
	.validator((d: { url: string }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			online: boolean;
			tools: string[];
			toolSchemas: McpToolDescriptor[];
			error?: string;
		}> => {
			try {
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const res = await fetchWithRedirectGuard(
					data.url,
					{
						method: "POST",
						headers: {
							"Content-Type": "application/json",
							Accept: "application/json, text/event-stream",
						},
						body: JSON.stringify({
							jsonrpc: "2.0",
							id: 1,
							method: "tools/list",
							params: {},
						}),
					},
					{ kind: "llm", timeoutMs: 3000 },
				);
				if (!res.ok) {
					return {
						online: false,
						tools: [],
						toolSchemas: [],
						error: `HTTP ${res.status}`,
					};
				}
				const json = (await res.json()) as {
					result?: {
						tools?: Array<{
							name?: string;
							description?: string;
							inputSchema?: Record<string, unknown>;
						}>;
					};
				};
				const toolSchemas: McpToolDescriptor[] = (json.result?.tools ?? [])
					.filter((t) => Boolean(t.name))
					.map((t) => ({
						name: t.name ?? "",
						description: t.description,
						inputSchemaJson: t.inputSchema
							? JSON.stringify(t.inputSchema)
							: undefined,
					}));
				return {
					online: true,
					tools: toolSchemas.map((t) => t.name),
					toolSchemas,
				};
			} catch (err) {
				return {
					online: false,
					tools: [],
					toolSchemas: [],
					error: err instanceof Error ? err.message : "MCP probe failed",
				};
			}
		},
	);

/**
 * Proxies live external geospatial feeds (OpenSky Network ADS-B or custom JSON/GeoJSON
 * endpoints) server-side to bypass browser CORS and returns canonical GeoEntity[].
 */
export const fetchLiveGeoFeed = createServerFn({ method: "POST" })
	.validator(
		(d: {
			sourceNodeId: string;
			streamSource: "opensky" | "custom-url";
			streamUrl?: string;
			centerLat: number;
			centerLng: number;
		}) => d,
	)
	.handler(
		async ({ data }): Promise<{ ok: boolean; entities: GeoEntity[] }> => {
			try {
				const url =
					data.streamSource === "opensky"
						? `https://opensky-network.org/api/states/all?lamin=${(data.centerLat - 2.2).toFixed(2)}&lomin=${(data.centerLng - 2.5).toFixed(2)}&lamax=${(data.centerLat + 2.2).toFixed(2)}&lomax=${(data.centerLng + 2.5).toFixed(2)}`
						: data.streamUrl;

				if (!url) return { ok: false, entities: [] };
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const res = await fetchWithRedirectGuard(
					url,
					{ method: "GET" },
					{ kind: "fetch", timeoutMs: 4000 },
				);
				if (!res.ok) return { ok: false, entities: [] };
				const raw = await res.json();
				const entities = normalizeGeoPayload(raw, data.sourceNodeId);
				return { ok: entities.length > 0, entities };
			} catch {
				return { ok: false, entities: [] };
			}
		},
	);

/**
 * Universal server-side executor for every `http-source` 3D node on the board.
 * Fetches ANY public JSON, GeoJSON, RSS 2.0, Atom XML, or plain-text endpoint
 * bypassing browser CORS, returning a structured JSON payload string for
 * downstream `data-transform` (Data Wrangler), `data-store`, `3D Holo Display`,
 * and `3D World Globe` nodes.
 */
export const executeHttpSourceNode = createServerFn({ method: "POST" })
	.validator(
		(d: {
			url: string;
			method?: "GET" | "POST";
			headersJson?: string;
			bodyJson?: string;
			parseAs?: "auto" | "json" | "rss" | "text";
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			status: number;
			contentType: string;
			detectedFormat: "json" | "rss" | "atom" | "html" | "text";
			latencyMs: number;
			payloadJson: string;
			itemCount: number;
			error?: string;
		}> => {
			const started = Date.now();
			const url = data.url.trim();
			if (!/^https?:\/\//i.test(url)) {
				return {
					ok: false,
					status: 0,
					contentType: "",
					detectedFormat: "text",
					latencyMs: 0,
					payloadJson: "null",
					itemCount: 0,
					error: "Invalid URL (must begin with http:// or https://)",
				};
			}
			const { fetchWithRedirectGuard, WardenPolicyError } = await import("./warden-policy");
			const { hasVaultRef, resolveVaultRefs } = await import("./secrets-vault");
			const method = data.method === "POST" ? "POST" : "GET";
			if (hasVaultRef(data.headersJson)) {
				const parsedTarget = new URL(url);
				const isLoopback =
					parsedTarget.hostname === "localhost" ||
					parsedTarget.hostname === "127.0.0.1" ||
					parsedTarget.hostname === "::1";
				if (parsedTarget.protocol !== "https:" && !isLoopback) {
					return {
						ok: false,
						status: 0,
						contentType: "",
						detectedFormat: "text",
						latencyMs: Date.now() - started,
						payloadJson: "null",
						itemCount: 0,
						error:
							"Warden blocked sending vault:// secrets over plaintext HTTP to a remote host.",
					};
				}
			}
			const customHeaders = parseCustomHeaders(resolveVaultRefs(data.headersJson));
			try {
				const res = await fetchWithRedirectGuard(
					url,
					{
						method,
						headers: {
							"User-Agent":
								"Observatory-Spatial-OS/1.0 (https://github.com/theapemachine/observatory)",
							Accept:
								"application/json, application/rss+xml, application/atom+xml, application/xml, text/plain, */*",
							...(method === "POST" && data.bodyJson
								? { "Content-Type": "application/json" }
								: {}),
							...customHeaders,
						},
						body: method === "POST" ? data.bodyJson : undefined,
					},
					{ kind: "fetch", timeoutMs: 9000 },
				);
				const contentType = res.headers.get("content-type") ?? "";
				const rawText = await res.text();
				const latencyMs = Date.now() - started;

				if (!res.ok) {
					return {
						ok: false,
						status: res.status,
						contentType,
						detectedFormat: "text",
						latencyMs,
						payloadJson: "null",
						itemCount: 0,
						error: `HTTP ${res.status}: ${truncateText(rawText, 180)}`,
					};
				}

				const format = detectFormat(
					rawText,
					contentType,
					data.parseAs ?? "auto",
				);

				if (format === "json") {
					try {
						const parsed = JSON.parse(rawText);
						const schema = inspectJsonStructure(parsed);
						// Cap serialized payload cleanly at 160 KB so browser transforms stay instant
						let serialized = JSON.stringify(parsed);
						if (serialized.length > 160_000) {
							if (Array.isArray(parsed)) {
								serialized = JSON.stringify(parsed.slice(0, 40));
							} else if (parsed && typeof parsed === "object") {
								const trimmed: Record<string, unknown> = {};
								for (const [k, v] of Object.entries(
									parsed as Record<string, unknown>,
								)) {
									trimmed[k] = Array.isArray(v) ? v.slice(0, 35) : v;
								}
								serialized = JSON.stringify(trimmed);
							}
						}
						return {
							ok: true,
							status: res.status,
							contentType,
							detectedFormat: "json",
							latencyMs,
							payloadJson: serialized,
							itemCount: schema.itemCount,
						};
					} catch {
						// Fall through to text if invalid JSON
					}
				}

				if (format === "rss" || format === "atom") {
					const items = parseXmlFeedItems(rawText, 24);
					const feedTitle = decodeXmlEntities(
						rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
					);
					return {
						ok: true,
						status: res.status,
						contentType,
						detectedFormat: format,
						latencyMs,
						payloadJson: JSON.stringify({
							feedTitle,
							sourceUrl: url,
							items,
						}),
						itemCount: items.length,
					};
				}

				// HTML or plain text fallback
				const title = decodeXmlEntities(
					rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? url,
				);
				const cleanBody = decodeXmlEntities(
					rawText
						.replace(/<script\b[\s\S]*?<\/script>/gi, " ")
						.replace(/<style\b[\s\S]*?<\/style>/gi, " "),
				).slice(0, 2400);
				return {
					ok: true,
					status: res.status,
					contentType,
					detectedFormat: format,
					latencyMs,
					payloadJson: JSON.stringify({
						items: [
							{ title, summary: cleanBody.slice(0, 320), url, text: cleanBody },
						],
					}),
					itemCount: 1,
				};
			} catch (err) {
				return {
					ok: false,
					status: err instanceof WardenPolicyError ? 403 : 0,
					contentType: "",
					detectedFormat: "text",
					latencyMs: Date.now() - started,
					payloadJson: "null",
					itemCount: 0,
					error: err instanceof Error ? err.message : "HTTP request failed",
				};
			}
		},
	);

/**
 * Universal server-side outbound HTTP executor for `http-sink` nodes.
 * Sends templated POST/PUT/PATCH payloads to any webhook/API URL bypassing CORS.
 */
export const executeHttpSinkNode = createServerFn({ method: "POST" })
	.validator(
		(d: {
			url: string;
			method?: "POST" | "PUT" | "PATCH";
			headersJson?: string;
			body?: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			status: number;
			latencyMs: number;
			responsePreview: string;
			error?: string;
		}> => {
			const started = Date.now();
			const url = data.url.trim();
			if (!/^https?:\/\//i.test(url)) {
				return {
					ok: false,
					status: 0,
					latencyMs: 0,
					responsePreview: "",
					error: "Invalid webhook URL (must begin with http:// or https://)",
				};
			}
			const { fetchWithRedirectGuard, WardenPolicyError } = await import("./warden-policy");
			const { hasVaultRef, resolveVaultRefs } = await import("./secrets-vault");
			const method =
				data.method === "PUT" || data.method === "PATCH" ? data.method : "POST";
			if (hasVaultRef(data.headersJson)) {
				const parsedTarget = new URL(url);
				const isLoopback =
					parsedTarget.hostname === "localhost" ||
					parsedTarget.hostname === "127.0.0.1" ||
					parsedTarget.hostname === "::1";
				if (parsedTarget.protocol !== "https:" && !isLoopback) {
					return {
						ok: false,
						status: 0,
						latencyMs: Date.now() - started,
						responsePreview: "",
						error:
							"Warden blocked sending vault:// secrets over plaintext HTTP to a remote webhook.",
					};
				}
			}
			const customHeaders = parseCustomHeaders(resolveVaultRefs(data.headersJson));
			const bodyStr = data.body ?? "";
			const looksJson =
				bodyStr.trim().startsWith("{") || bodyStr.trim().startsWith("[");
			try {
				const res = await fetchWithRedirectGuard(
					url,
					{
						method,
						headers: {
							"User-Agent": "Observatory-Spatial-OS/1.0",
							...(looksJson &&
							!Object.keys(customHeaders).some(
								(k) => k.toLowerCase() === "content-type",
							)
								? { "Content-Type": "application/json" }
								: {}),
							...customHeaders,
						},
						body: bodyStr,
					},
					{ kind: "webhook", timeoutMs: 9000 },
				);
				const text = await res.text();
				const latencyMs = Date.now() - started;
				if (!res.ok) {
					return {
						ok: false,
						status: res.status,
						latencyMs,
						responsePreview: truncateText(text, 240),
						error: `HTTP ${res.status}: ${truncateText(text, 160)}`,
					};
				}
				return {
					ok: true,
					status: res.status,
					latencyMs,
					responsePreview: truncateText(text, 240),
				};
			} catch (err) {
				return {
					ok: false,
					status: err instanceof WardenPolicyError ? 403 : 0,
					latencyMs: Date.now() - started,
					responsePreview: "",
					error:
						err instanceof Error ? err.message : "Outbound HTTP dispatch failed",
				};
			}
		},
	);

/**
 * Universal server-side AI Wrangler (`llm-transform`) executor.
 * Pipes a batch of structured records through the connected OpenAI Responses
 * (or Chat Completions fallback) endpoint and extracts a clean JSON array.
 */
export const executeLlmTransformNode = createServerFn({ method: "POST" })
	.validator(
		(d: {
			providerKind?: ProviderKind;
			apiSchema?: ApiSchemaKind;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
			apiKeyEnvVar?: string;
			promptTemplate: string;
			itemsJson: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			recordsJson: string;
			latencyMs: number;
			error?: string;
		}> => {
			const started = Date.now();
			const kind = data.providerKind ?? "ollama";
			const v1Base = normalizeV1BaseUrl(data.baseUrl, kind);
			const model = data.model?.trim() || "qwen2.5:7b";
			const apiKey = await resolveBearerKey(data.apiKey, data.apiKeyEnvVar, kind);
			try {
				const { checkTokenBudgetPolicy, recordTokenUsage } = await import("./warden-policy");
				const budget = checkTokenBudgetPolicy(undefined, v1Base);
				if (!budget.ok) {
					return {
						ok: false,
						recordsJson: "[]",
						latencyMs: Date.now() - started,
						error: budget.reason,
					};
				}
				const turn = await callModelTurn({
					v1Base,
					apiSchema: data.apiSchema ?? "openai-responses",
					model,
					apiKey,
					instructions:
						"You are a deterministic JSON data-transformation stage inside Observatory OS. Transform the input JSON array strictly following the user instruction. Return ONLY a valid JSON array (no prose, no markdown). Each object should include at least title, summary, source, and category (preserving url, lat, lng, regionLabel if present).",
					input: [
						{
							type: "message",
							role: "user",
							content: `Instruction:\n${data.promptTemplate}\n\nInput records JSON:\n${data.itemsJson}`,
						},
					],
					tools: [],
				});
				recordTokenUsage(turn.tokens);
				const raw = turn.text
					.trim()
					.replace(/^```(?:json)?\s*/i, "")
					.replace(/\s*```$/, "")
					.trim();
				const startArr = raw.indexOf("[");
				const endArr = raw.lastIndexOf("]");
				if (startArr < 0 || endArr <= startArr) {
					return {
						ok: false,
						recordsJson: "[]",
						latencyMs: Date.now() - started,
						error: "LLM response did not contain a JSON array",
					};
				}
				const jsonSlice = raw.slice(startArr, endArr + 1);
				const parsed = JSON.parse(jsonSlice);
				if (!Array.isArray(parsed)) {
					return {
						ok: false,
						recordsJson: "[]",
						latencyMs: Date.now() - started,
						error: "Parsed LLM output was not an array",
					};
				}
				return {
					ok: true,
					recordsJson: JSON.stringify(parsed.slice(0, 20)),
					latencyMs: Date.now() - started,
				};
			} catch (err) {
				return {
					ok: false,
					recordsJson: "[]",
					latencyMs: Date.now() - started,
					error: err instanceof Error ? err.message : "AI transform failed",
				};
			}
		},
	);

/**
 * Optional OpenAI-compatible Neural TTS proxy (`POST {endpoint}/audio/speech`)
 * for local Kokoro-FastAPI, Speaches, Piper, or OpenAI TTS servers.
 */
export const synthesizeOpenAiSpeech = createServerFn({ method: "POST" })
	.validator(
		(d: {
			endpoint: string;
			model?: string;
			voice?: string;
			apiKey?: string;
			text: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; audioDataUrl?: string; error?: string }> => {
			try {
				const base = data.endpoint.trim().replace(/\/+$/, "");
				if (!/^https?:\/\//i.test(base)) {
					return { ok: false, error: "Invalid TTS endpoint URL" };
				}
				const url = base.endsWith("/audio/speech")
					? base
					: base.endsWith("/v1")
						? `${base}/audio/speech`
						: `${base}/v1/audio/speech`;
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const { resolveVaultRefs } = await import("./secrets-vault");
				const headers: Record<string, string> = {
					"Content-Type": "application/json",
				};
				const key =
					resolveVaultRefs(data.apiKey)?.trim() || getServerEnv("OPENAI_API_KEY");
				if (key) headers.Authorization = `Bearer ${key}`;

				const res = await fetchWithRedirectGuard(
					url,
					{
						method: "POST",
						headers,
						body: JSON.stringify({
							model: data.model?.trim() || "kokoro",
							voice: data.voice?.trim() || "af_heart",
							input: data.text.slice(0, 500),
							response_format: "mp3",
						}),
					},
					{ kind: "llm", timeoutMs: 12000 },
				);
				if (!res.ok) {
					return { ok: false, error: `TTS HTTP ${res.status}` };
				}
				const buf = await res.arrayBuffer();
				const bytes = new Uint8Array(buf);
				let bin = "";
				for (let i = 0; i < bytes.length; i++) {
					bin += String.fromCharCode(bytes[i]);
				}
				const b64 = btoa(bin);
				const mime = res.headers.get("content-type") || "audio/mpeg";
				return { ok: true, audioDataUrl: `data:${mime};base64,${b64}` };
			} catch (err) {
				return {
					ok: false,
					error: err instanceof Error ? err.message : "TTS synthesis failed",
				};
			}
		},
	);

// ---------------------------------------------------------------------------
// Persistent Disk-Backed OS State (`.observatory/state.json`)
// Ensures the entire graph, memories, tasks, chats, store buffers, and
// settings survive refreshes, cleared browser storage, port changes, and
// server restarts.
// ---------------------------------------------------------------------------

async function resolveStateFilePath(): Promise<{
	fs: typeof import("node:fs");
	path: typeof import("node:path");
	filePath: string;
}> {
	const fsMod = "node:fs";
	const pathMod = "node:path";
	const fs = (await import(/* @vite-ignore */ fsMod)) as typeof import("node:fs");
	const path = (await import(/* @vite-ignore */ pathMod)) as typeof import("node:path");
	const envPath = getServerEnv("OBSERVATORY_STATE_FILE");
	const proc = (globalThis as { process?: { cwd?: () => string } }).process;
	const cwd = proc?.cwd?.() ?? ".";
	const filePath = envPath
		? path.resolve(envPath)
		: path.join(cwd, ".observatory", "state.json");
	return { fs, path, filePath };
}

export const loadOsState = createServerFn({ method: "GET" }).handler(
	async (): Promise<{ ok: boolean; stateJson: string | null }> => {
		try {
			const { fs, filePath } = await resolveStateFilePath();
			if (!fs.existsSync(filePath)) {
				return { ok: true, stateJson: null };
			}
			const raw = fs.readFileSync(filePath, "utf8");
			const parsed = JSON.parse(raw) as unknown;
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
				return { ok: true, stateJson: null };
			}
			return { ok: true, stateJson: raw };
		} catch {
			return { ok: false, stateJson: null };
		}
	},
);

export const saveOsState = createServerFn({ method: "POST" })
	.validator((d: { stateJson: string }) => d)
	.handler(async ({ data }): Promise<{ ok: boolean; savedAt?: number }> => {
		try {
			const raw = typeof data?.stateJson === "string" ? data.stateJson : "";
			if (!raw || raw.length > 25 * 1024 * 1024) {
				return { ok: false };
			}
			// Verify valid JSON before touching disk
			const parsed = JSON.parse(raw) as { savedAt?: number };
			if (!parsed || typeof parsed !== "object") return { ok: false };
			const { fs, path, filePath } = await resolveStateFilePath();
			fs.mkdirSync(path.dirname(filePath), { recursive: true });
			const tmpPath = `${filePath}.${Date.now()}.tmp`;
			fs.writeFileSync(tmpPath, raw, "utf8");
			fs.renameSync(tmpPath, filePath);
			return {
				ok: true,
				savedAt:
					typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
			};
		} catch {
			return { ok: false };
		}
	});

/* -------------------------------------------------------------------------- */
/*  Pillar 9: Server-Side Secrets Vault & Enforceable Warden Policy           */
/* -------------------------------------------------------------------------- */

export const listVaultSecretsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<Array<{ name: string; source: "vault" | "env" }>> => {
		const { listVaultSecretNames } = await import("./secrets-vault");
		return listVaultSecretNames();
	},
);

export const setVaultSecretFn = createServerFn({ method: "POST" })
	.validator((d: { name: string; value: string }) => d)
	.handler(async ({ data }): Promise<{ ok: boolean; name?: string; error?: string }> => {
		try {
			const { setVaultSecret } = await import("./secrets-vault");
			const name = setVaultSecret(data.name, data.value);
			return { ok: true, name };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : "Failed to save secret" };
		}
	});

export const deleteVaultSecretFn = createServerFn({ method: "POST" })
	.validator((d: { name: string }) => d)
	.handler(async ({ data }): Promise<{ ok: boolean }> => {
		const { deleteVaultSecret } = await import("./secrets-vault");
		return { ok: deleteVaultSecret(data.name) };
	});

export const getWardenPolicyFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { getWardenPolicy, getSessionTokenUsage } = await import("./warden-policy");
		return {
			policy: getWardenPolicy(),
			usage: getSessionTokenUsage(),
		};
	},
);

export const updateWardenPolicyFn = createServerFn({ method: "POST" })
	.validator(
		(d: {
			allowPrivateIps?: boolean;
			allowedPrivateHosts?: string[];
			allowedDomains?: string[];
			blockedDomains?: string[];
			sessionTokenBudget?: number;
			requireWebhookApproval?: boolean;
		}) => d,
	)
	.handler(async ({ data }) => {
		const { saveWardenPolicy, getSessionTokenUsage } = await import("./warden-policy");
		return {
			policy: saveWardenPolicy(data),
			usage: getSessionTokenUsage(),
		};
	});

/* -------------------------------------------------------------------------- */
/*  Pillar 3: Server-Side Embeddings (OpenAI/Ollama/LM Studio /v1/embeddings) */
/* -------------------------------------------------------------------------- */

export const computeEmbeddingFn = createServerFn({ method: "POST" })
	.validator(
		(d: {
			text: string;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
		}) => d,
	)
	.handler(async ({ data }): Promise<{ ok: boolean; embedding: number[] | null }> => {
		const baseUrl = data.baseUrl?.trim().replace(/\/+$/, "");
		if (!baseUrl || !data.text?.trim()) {
			return { ok: false, embedding: null };
		}
		try {
			const { fetchWithRedirectGuard } = await import("./warden-policy");
			const { resolveVaultRefs } = await import("./secrets-vault");
			const key = resolveVaultRefs(data.apiKey);
			const endpoint = baseUrl.endsWith("/v1")
				? `${baseUrl}/embeddings`
				: `${baseUrl}/v1/embeddings`;
			const headers: Record<string, string> = { "Content-Type": "application/json" };
			if (key) headers.Authorization = `Bearer ${key}`;
			const res = await fetchWithRedirectGuard(
				endpoint,
				{
					method: "POST",
					headers,
					body: JSON.stringify({
						model: data.model || "nomic-embed-text",
						input: data.text.slice(0, 2000),
					}),
				},
				{ kind: "llm", timeoutMs: 3500 },
			);
			if (!res.ok) return { ok: false, embedding: null };
			const json = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
			const vec = json.data?.[0]?.embedding;
			if (!Array.isArray(vec) || vec.length === 0) return { ok: false, embedding: null };
			return { ok: true, embedding: vec.slice(0, 1024) };
		} catch {
			return { ok: false, embedding: null };
		}
	});

/* -------------------------------------------------------------------------- */
/*  Pillar 1: Server-Proxied Live SSE / Stream Poller + Opt-In File Watcher   */
/* -------------------------------------------------------------------------- */

const serverStreamBuffers = new Map<
	string,
	{ url: string; events: Array<{ id: string; title: string; summary: string; at: number }>; active: boolean; lastErr?: string }
>();

export const pollStreamSourceFn = createServerFn({ method: "POST" })
	.validator((d: { nodeId: string; url: string; protocol?: "sse" | "websocket" }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			events: Array<{ id: string; title: string; summary: string; at: number }>;
			error?: string;
		}> => {
			const url = data.url.trim();
			if (!/^https?:\/\//i.test(url)) {
				return { ok: false, events: [], error: "Stream URL must start with http:// or https://" };
			}
			const { fetchWithRedirectGuard } = await import("./warden-policy");
			let state = serverStreamBuffers.get(data.nodeId);
			if (!state || state.url !== url) {
				state = { url, events: [], active: false };
				serverStreamBuffers.set(data.nodeId, state);
			}
			// Sample a bounded burst of SSE lines or JSON frame cleanly per poll cycle
			try {
				const res = await fetchWithRedirectGuard(
					url,
					{
						headers: {
							Accept: "text/event-stream, application/json, text/plain",
							"User-Agent": "Observatory-Stream-Proxy/1.0",
						},
					},
					{ kind: "fetch", timeoutMs: 2200 },
				);
				if (!res.ok) {
					return { ok: false, events: [], error: `Stream HTTP ${res.status}` };
				}
				// Read bounded chunks from res.body.getReader() with a ~1.5s budget so
				// real persistent `text/event-stream` endpoints never hang waiting for EOF.
				let text = "";
				if (res.body && typeof res.body.getReader === "function") {
					const reader = res.body.getReader();
					const decoder = new TextDecoder();
					const deadline = Date.now() + 1500;
					try {
						while (text.length < 12000) {
							const remaining = deadline - Date.now();
							if (remaining <= 0) break;
							const chunkRes = await Promise.race([
								reader.read(),
								new Promise<{ done: true; value: undefined }>((resolve) =>
									setTimeout(
										() => resolve({ done: true, value: undefined }),
										remaining,
									),
								),
							]);
							if (chunkRes.done || !chunkRes.value) break;
							text += decoder.decode(chunkRes.value, { stream: true });
							const dataLines = text
								.split(/\r?\n/)
								.filter((l) => l.trim().startsWith("data:")).length;
							if (dataLines >= 6) break;
						}
					} finally {
						await reader.cancel().catch(() => {});
					}
				} else {
					text = (await res.text()).slice(0, 12000);
				}
				text = text.slice(0, 12000);
				const lines = text
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter((l) => l.startsWith("data:") || l.startsWith("{") || l.startsWith("["))
					.slice(-6);
				const events: Array<{ id: string; title: string; summary: string; at: number }> = [];
				for (const line of lines) {
					const raw = line.startsWith("data:") ? line.slice(5).trim() : line;
					if (!raw || raw === "[DONE]") continue;
					let title = raw.slice(0, 72);
					let summary = raw.slice(0, 180);
					try {
						const parsed = JSON.parse(raw) as Record<string, unknown>;
						title = String(parsed.title ?? parsed.event ?? parsed.symbol ?? parsed.type ?? title);
						summary = JSON.stringify(parsed).slice(0, 180);
					} catch {
						// plain SSE text event
					}
					events.push({
						id: `sse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
						title,
						summary,
						at: Date.now(),
					});
				}
				state.events = [...events, ...state.events].slice(0, 40);
				state.lastErr = undefined;
				return { ok: true, events };
			} catch (err) {
				const msg = err instanceof Error ? err.message : "Stream sample interrupted";
				return { ok: state.events.length > 0, events: [], error: msg };
			}
		},
	);

const lastFileWatchState = new Map<string, string>();

export const pollWorkspaceWatcherFn = createServerFn({ method: "POST" })
	.validator((d: { nodeId: string; watchPath?: string }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			events: Array<{ id: string; title: string; summary: string; at: number }>;
			error?: string;
		}> => {
			if (process.env.OBSERVATORY_ALLOW_WORKSPACE_WATCH !== "1") {
				return {
					ok: false,
					events: [],
					error: "Workspace watcher disabled (set OBSERVATORY_ALLOW_WORKSPACE_WATCH=1 to enable).",
				};
			}
			try {
				const fs = await import("node:fs");
				const path = await import("node:path");
				const root = process.cwd();
				const target = path.resolve(root, data.watchPath?.trim() || ".");
				// Restrict strictly within repository workspace root
				if (!target.startsWith(root)) {
					return { ok: false, events: [], error: "watchPath must stay inside workspace root." };
				}
				if (!fs.existsSync(target)) {
					return { ok: false, events: [], error: `Path not found: ${data.watchPath}` };
				}
				const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 60);
				const sigParts: string[] = [];
				for (const ent of entries) {
					if (ent.name === "node_modules" || ent.name === ".git" || ent.name === ".output") continue;
					try {
						const st = fs.statSync(path.join(target, ent.name));
						sigParts.push(`${ent.name}:${Math.floor(st.mtimeMs)}`);
					} catch {
						// ignore transient file
					}
				}
				const nextSig = sigParts.sort().join("|");
				const prevSig = lastFileWatchState.get(data.nodeId);
				lastFileWatchState.set(data.nodeId, nextSig);
				if (!prevSig || prevSig === nextSig) {
					return { ok: true, events: [] };
				}
				const prevSet = new Set(prevSig.split("|"));
				const changed = sigParts
					.filter((p) => !prevSet.has(p))
					.slice(0, 6)
					.map((p) => p.split(":")[0]);
				return {
					ok: true,
					events: changed.map((name) => ({
						id: `fw-${Date.now()}-${name}`,
						title: `Modified: ${name}`,
						summary: `Workspace file change detected in ${data.watchPath || "."}/${name}`,
						at: Date.now(),
					})),
				};
			} catch (err) {
				return { ok: false, events: [], error: err instanceof Error ? err.message : "Watch error" };
			}
		},
	);

/* -------------------------------------------------------------------------- */
/*  Pillar 6: Local Vision Perception Tool (`ext_vision_analyze`)             */
/* -------------------------------------------------------------------------- */

export const analyzeVisionImageFn = createServerFn({ method: "POST" })
	.validator(
		(d: {
			imageDataUrl: string;
			prompt?: string;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			analysis: string;
			modelUsed?: string;
			error?: string;
		}> => {
			if (!data.imageDataUrl.startsWith("data:image/")) {
				return { ok: false, analysis: "", error: "Expected a base64 data:image/* URL." };
			}
			const baseUrl = (data.baseUrl?.trim() || "http://127.0.0.1:11434/v1").replace(/\/+$/, "");
			const endpoint = baseUrl.endsWith("/chat/completions")
				? baseUrl
				: baseUrl.endsWith("/v1")
					? `${baseUrl}/chat/completions`
					: `${baseUrl}/v1/chat/completions`;
			try {
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const { resolveVaultRefs } = await import("./secrets-vault");
				const key = resolveVaultRefs(data.apiKey);
				const headers: Record<string, string> = { "Content-Type": "application/json" };
				if (key) headers.Authorization = `Bearer ${key}`;
				const model = data.model?.trim() || "qwen2.5vl";
				const res = await fetchWithRedirectGuard(
					endpoint,
					{
						method: "POST",
						headers,
						body: JSON.stringify({
							model,
							messages: [
								{
									role: "user",
									content: [
										{
											type: "text",
											text:
												data.prompt?.trim() ||
												"Describe this image concisely for a spatial OS dashboard: extract key labels, metrics, architecture relationships, or structured records.",
										},
										{
											type: "image_url",
											image_url: { url: data.imageDataUrl },
										},
									],
								},
							],
						}),
					},
					{ kind: "llm", timeoutMs: 22000 },
				);
				if (!res.ok) {
					return {
						ok: false,
						analysis: "",
						error: `VLM endpoint HTTP ${res.status} (${model}). Ensure a local vision model (e.g. Qwen2.5-VL / LLaVA) is loaded.`,
					};
				}
				const json = (await res.json()) as {
					choices?: Array<{ message?: { content?: string } }>;
				};
				const text = (json.choices?.[0]?.message?.content ?? "").trim();
				return { ok: Boolean(text), analysis: text, modelUsed: model };
			} catch (err) {
				return {
					ok: false,
					analysis: "",
					error: err instanceof Error ? err.message : "Vision analysis failed",
				};
			}
		},
	);
