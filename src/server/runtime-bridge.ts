import { createServerFn } from "@tanstack/solid-start";
import { executeForecastTool } from "./forecast-tools";
import {
	callModelTurn,
	compactResponsesInput,
	invokeMcpServerTool,
} from "./model-transport";
import { analyzeVisionImageFn } from "./node-executors";
import { planLocalFallback } from "./provider-discovery";
import {
	fetchWithTimeout,
	getServerEnv,
	normalizeV1BaseUrl,
	resolveBearerKey,
	truncateText,
} from "./server-utils";
import { buildResponsesToolSet } from "./tool-schemas";
import {
	decodeXmlEntities,
	detectFormat,
	parseXmlFeedItems,
	runExternalBrowsePage,
	runExternalHttpFetch,
	runExternalWebSearch,
	runLocalShellCommand,
} from "./web-probe";
import {
	type ApiSchemaKind,
	type ForecastHypothesis,
	type GeoAlert,
	type GeoEntity,
	type GraphEdge,
	type GraphNode,
	type JsonPrimitive,
	type McpToolDescriptor,
	type NodeOutputSnapshot,
	type OsIncident,
	type OsMemoryEntry,
	type OsRuntimeErrorRecord,
	type OsTaskPriority,
	type ProviderKind,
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

export interface ResponsesFunctionTool {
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

export interface ParsedModelTurn {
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

			const forecastToolRes = await executeForecastTool(name, argsObj, {
				agentNodeId: data.agentNodeId,
				agentLabel: data.agentLabel,
				forecastStore,
				recordForecastChange,
				savedMemories,
				memoryStore,
				fetchWithTimeout,
			});
			if (forecastToolRes) return forecastToolRes;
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


// Re-export standalone server functions from node-executors.ts for backwards compatibility
export {
	analyzeVisionImageFn,
	computeEmbeddingFn,
	deleteVaultSecretFn,
	executeHttpSinkNode,
	executeHttpSourceNode,
	executeLlmTransformNode,
	fetchLiveGeoFeed,
	getWardenPolicyFn,
	listVaultSecretsFn,
	loadOsState,
	pollStreamSourceFn,
	pollWorkspaceWatcherFn,
	probeMcpServer,
	saveOsState,
	setVaultSecretFn,
	synthesizeOpenAiSpeech,
	updateWardenPolicyFn,
} from "./node-executors";

export { compactResponsesInput, estimateResponsesInputTokens, callModelTurn } from "./model-transport";
export { discoverLocalProviders, testLlmProviderConnection } from "./provider-discovery";