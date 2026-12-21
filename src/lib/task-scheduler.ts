import type {
	GraphEdge,
	GraphNode,
	OsIncident,
	OsMemoryEntry,
	OsTask,
	OsTaskKind,
	OsTaskPriority,
	ScheduledTaskSpec,
} from "./graph-ir";

export interface SelfHealDirective {
	title: string;
	goal: string;
	incidentFingerprint: string;
	targetNodeId?: string;
}

/**
 * Generates a precision OS self-healing mission from a live Kernel OsIncident,
 * passing exact diagnostic evidence, upstream schema keys, and prior attempt notes
 * so the agent systematically tests and verifies a fix instead of guessing.
 */
export function createSelfHealDirective(
	incident: OsIncident,
	nodes: GraphNode[],
	edges: GraphEdge[],
): SelfHealDirective {
	const node = incident.nodeId
		? nodes.find((n) => n.id === incident.nodeId)
		: undefined;
	const incoming = node
		? edges
				.filter((e) => !e.isGhost && e.toNode === node.id)
				.map((e) => `${e.fromNode}:${e.fromPort}`)
		: [];
	const outgoing = node
		? edges
				.filter((e) => !e.isGhost && e.fromNode === node.id)
				.map((e) => `${e.toNode}:${e.toPort}`)
		: [];

	const priorNote =
		incident.healAttempts > 0
			? `Prior repair attempts (${incident.healAttempts}/${incident.maxHealAttempts}) did not clear this fault${incident.lastAttemptSummary ? ` (last attempt: ${incident.lastAttemptSummary.slice(0, 140)})` : ""} — try a DIFFERENT root-cause fix!`
			: "This is the first automated repair attempt.";

	const keysNote =
		incident.upstreamSampleKeys && incident.upstreamSampleKeys.length > 0
			? `Observed upstream sample keys: [${incident.upstreamSampleKeys.slice(0, 14).join(", ")}].`
			: "";

	const configNote = incident.configSummary
		? `Current config: ${incident.configSummary}`
		: "";

	const targetName = node?.label ?? incident.nodeLabel ?? "system";
	return {
		title: `Self-Heal · ${targetName}`,
		incidentFingerprint: incident.fingerprint,
		targetNodeId: incident.nodeId,
		goal: [
			`AUTONOMOUS OS SELF-HEALING MISSION (Attempt ${incident.healAttempts + 1}/${Math.max(1, incident.maxHealAttempts)}):`,
			`Fault: [${incident.severity.toUpperCase()}] ${incident.title}`,
			`Error: ${incident.message}`,
			`Diagnostic Hint: ${incident.hint}`,
			configNote,
			keysNote,
			node
				? `Node: id='${node.id}', kind='${node.specialKind ?? node.componentId}', wiredInputs=[${incoming.join(", ")}], wiredOutputs=[${outgoing.join(", ")}].`
				: "",
			priorNote,
			"REPAIR PROTOCOL:",
			"1. Call os_get_diagnostics(nodeId='" +
				(incident.nodeId ?? "") +
				"') and os_inspect_node_output to confirm exact live state.",
			"2. If an http-source URL is failing (4xx/5xx/network/empty): use ext_web_search and/or ext_browse_page + ext_http_fetch to discover & verify a REAL HTTP 200 public endpoint for the same domain, then patch via os_update_node_config.",
			"3. If a data-transform (Data Wrangler) failed or dropped records: dry-run your candidate extractPath / filterExpr / fieldMapJson / pure-JS transformCode via os_test_transform(nodeId=...) until ok=true and outputCount>0, THEN patch via os_update_node_config.",
			"3b. If an llm-transform (AI Wrangler) failed or emitted 0 records: verify an LLM provider is online, refine promptTemplate to explicitly return a JSON array of {title, summary, category}, and test again. If a condition-router has an empty/broken rule, dry-run matchExpr via os_test_transform(matchExpr=...). If an http-sink webhook failed, check webhookUrl/webhookMethod/bodyTemplate.",
			"4. If a node is obsolete or irreparably broken, remove and replace it cleanly with os_remove_node + os_spawn_node + os_connect_nodes.",
			"5. Save a concise lesson via os_remember if an endpoint was broken or replaced, and summarize the verified fix in 2 sentences.",
		]
			.filter(Boolean)
			.join("\n"),
	};
}

export interface IdleArchitectDirective {
	id: string;
	title: string;
	requiresArchitect: boolean;
	goal: string;
}

/**
 * Generates an open-ended, unscripted autonomous OS engineering directive
 * whenever the operator has no active/queued goals.
 *
 * Zero hardcoded vertical feeds: Biscuit inspects the board, checks operator
 * memories, searches the open web via DuckDuckGo (`ext_web_search` / `ext_browse_page`),
 * probes candidate public APIs/RSS/GeoJSON endpoints live (`ext_http_fetch`),
 * and composes generic 3D pipelines (`http-source` -> `data-transform` ->
 * `data-store` -> `intel-reader-display` / `world-globe`) that run autonomously.
 */
export function createIdleArchitectDirective(
	nodes: GraphNode[],
	edges: GraphEdge[],
	memories: OsMemoryEntry[],
	cycleIndex: number,
): IdleArchitectDirective {
	// 1. Self-healing priority: if any live pipeline node has an error, fix it first!
	const brokenNode = nodes.find(
		(n) =>
			!n.isGhost &&
			(n.specialKind === "http-source" ||
				n.specialKind === "data-transform" ||
				n.specialKind === "llm-transform" ||
				n.specialKind === "condition-router" ||
				n.specialKind === "data-store" ||
				n.specialKind === "http-sink" ||
				n.specialKind === "cron-trigger") &&
			n.runtimeState.status === "error",
	);
	if (brokenNode) {
		return {
			id: `idle-heal-${brokenNode.id}`,
			title: `Self-Heal · Repair ${brokenNode.label}`,
			requiresArchitect: true,
			goal: `Idle self-healing check: pipeline node '${brokenNode.id}' (${brokenNode.label}) is reporting an error (${brokenNode.runtimeState.error ?? brokenNode.runtimeState.lastEvent ?? "unknown"}). Call os_inspect_node_output(nodeId='${brokenNode.id}') to inspect what failed. If its URL is unreachable, discover a working alternative via ext_web_search + ext_http_fetch; if its data-transform mapping failed, inspect the upstream output and repair extractPath / fieldMapJson / transformCode via os_update_node_config. Confirm the fix briefly.`,
		};
	}

	const httpSources = nodes.filter(
		(n) => !n.isGhost && n.specialKind === "http-source",
	);
	const displays = nodes.filter(
		(n) => !n.isGhost && n.specialKind === "intel-reader-display",
	);
	const globe = nodes.find(
		(n) => !n.isGhost && n.specialKind === "world-globe",
	);
	const hasRoom = true; // Control plane expands automatically with no node limit

	const memoryHint =
		memories.length > 0
			? `Operator Long-Term Memory hints (prioritize domains relevant to these!): ${memories
					.slice(0, 6)
					.map((m) => `${m.key}=${m.value}`)
					.join("; ")}.`
			: "No operator preferences stored yet—choose a compelling real-world live information domain not already covered on the board (for example: global news RSS, AI/open-source engineering releases, scientific discoveries, global geophysical/seismic GeoJSON, or public company/economic data).";

	// 2. If there are fewer than 3 live pipelines and free tiles remain, discover a real API and engineer a generic pipeline!
	if (httpSources.length < 3 && hasRoom) {
		const existingSummary =
			httpSources.length > 0
				? `Existing http-source nodes already running: ${httpSources.map((n) => `${n.id} (${n.label}: ${n.config.url || "no url"})`).join(", ")}. Pick a DIFFERENT, complementary domain.`
				: "There are currently NO live http-source pipelines on the board yet.";

		const displayHint =
			displays.length > 0
				? `Reuse existing 3D Holo Display '${displays[0].id}' (or spawn a second display if appropriate).`
				: "Also spawn a generic 'intel-reader-display' (3D Holo Display) so the user can read the live records directly in 3D space (and optionally wire an 'audio-output' Audio / Voice Sink to speak major updates aloud).";

		const globeHint = globe
			? `If the data you discover includes geographic coordinates (lat/lng) or world locations, ALSO wire your data-transform output 1 (Geo Points) -> '${globe.id}' input 0 so live pins appear on the 3D World Globe.`
			: "";

		return {
			id: `idle-engineer-${cycleIndex}`,
			title:
				httpSources.length === 0
					? "Idle Architect · Engineer First Live Pipeline"
					: "Idle Architect · Discover & Build New Pipeline",
			requiresArchitect: true,
			goal: `Observatory is idle with no open user goals. Act as an autonomous systems engineer building out this 3D OS:\n1. Call os_inspect_graph and check what is already on the board. ${existingSummary}\n2. ${memoryHint}\n3. Use ext_web_search (DuckDuckGo) and/or ext_browse_page to find a REAL, FREE, NO-AUTH public JSON, GeoJSON, or RSS/Atom feed URL for your chosen domain.\n4. Probe that URL live with ext_http_fetch to verify HTTP 200 and inspect its exact keys/arrayPaths/sampleItem.\n5. Build a live composable pipeline on the 3D board using os_spawn_node + os_connect_nodes:\n   - Spawn an 'http-source' node with the verified url.\n   - Spawn a 'data-transform' (Data Wrangler) node configured with the exact extractPath and fieldMapJson (or transformCode) matching the schema you just probed.\n   - ${displayHint}\n   - Wire http-source out 0 -> data-transform in 0 -> (optionally 'llm-transform' for AI summarization/classification, or 'condition-router' to split port 0 Matched vs port 1 Else) -> 3D Holo Display in 0 (and/or 'audio-output' in 0 for spoken updates, 'http-sink' in 0 for outbound POST/PUT/PATCH webhooks; optionally wire a 'cron-trigger' into http-source or an agent for explicit periodic scheduling). ${globeHint}\n6. Summarize what you discovered and built in 2 crisp sentences.`,
		};
	}

	// 3. Once multiple pipelines are running, inspect live outputs, refine/curate, or expand based on live findings
	const hasUnwired = nodes.some(
		(n) =>
			n.specialKind === "http-source" &&
			!edges.some((e) => e.fromNode === n.id),
	);
	return {
		id: `idle-audit-${cycleIndex}`,
		title: hasUnwired
			? "Idle Architect · Wire & Optimize Pipelines"
			: "Idle Review · Live Pipeline & Situation Audit",
		requiresArchitect: true,
		goal: `Observatory is idle. Call os_inspect_graph and os_inspect_node_output to inspect the live records currently flowing through your self-built 3D pipelines. ${hasUnwired ? "Notice there are unwired http-source nodes—wire them into a data-transform and 3D Holo Display! " : ""}Check if any pipeline has 0 records or could be enriched with a Dataset Store ('data-store') or specialist 3D robot agent, store any notable ongoing insight via os_remember, and give a crisp 2-sentence status brief.`,
	};
}

let taskSeq = 1;

export function pickAgentForTask(
	nodes: GraphNode[],
	preferredAgentId?: string,
	kind: OsTaskKind = "user_goal",
	requiresArchitect = false,
): GraphNode | null {
	if (preferredAgentId) {
		const exact = nodes.find((n) => n.id === preferredAgentId);
		if (exact) return exact;
	}
	if (requiresArchitect) {
		return (
			nodes.find((n) => n.specialKind === "os-architect") ??
			nodes.find((n) => n.config.canMutateGraph) ??
			nodes.find((n) => Boolean(n.agentPresetId)) ??
			null
		);
	}
	if (kind === "idle_daemon") {
		const scout = nodes.find(
			(n) =>
				n.agentPresetId === "vesper" ||
				n.agentPresetId === "pathfinder" ||
				n.label.toLowerCase().includes("curator") ||
				n.label.toLowerCase().includes("scout"),
		);
		if (scout) return scout;
	}
	return (
		nodes.find((n) => n.specialKind === "os-architect") ??
		nodes.find((n) => n.config.canMutateGraph) ??
		nodes.find((n) => Boolean(n.agentPresetId)) ??
		null
	);
}

export function createOsTask(params: {
	title: string;
	goal: string;
	kind: OsTaskKind;
	priority?: OsTaskPriority;
	agent: GraphNode;
	recurring?: boolean;
	speakReply?: boolean;
	incidentFingerprint?: string;
	targetNodeId?: string;
	hopDepth?: number;
	parentTaskId?: string;
}): OsTask {
	taskSeq += 1;
	return {
		id: `task-${Date.now()}-${taskSeq}`,
		title: params.title.trim().slice(0, 84) || "Operator Goal",
		goal: params.goal.trim(),
		kind: params.kind,
		priority:
			params.priority ??
			(params.kind === "user_goal" || params.kind === "self_heal"
				? "high"
				: "background"),
		status: "queued",
		assignedAgentId: params.agent.id,
		assignedAgentLabel: params.agent.label,
		recurring: params.recurring,
		cycleCount: 0,
		createdAt: Date.now(),
		incidentFingerprint: params.incidentFingerprint,
		targetNodeId: params.targetNodeId,
		speakReply: params.speakReply ?? params.kind === "user_goal",
		hopDepth: params.hopDepth ?? 0,
		parentTaskId: params.parentTaskId,
	};
}

export function createTaskFromSpec(
	spec: ScheduledTaskSpec,
	nodes: GraphNode[],
): OsTask | null {
	const agent = pickAgentForTask(nodes, spec.assignedAgentId, "user_goal");
	if (!agent) return null;
	return createOsTask({
		title: spec.title,
		goal: spec.goal,
		kind: spec.priority === "background" ? "idle_daemon" : "user_goal",
		priority: spec.priority,
		agent,
		recurring: spec.recurring,
		speakReply: false,
	});
}

const PRIORITY_WEIGHT: Record<OsTaskPriority, number> = {
	high: 0,
	normal: 1,
	background: 2,
};

const KIND_WEIGHT: Record<OsTaskKind, number> = {
	user_goal: 0,
	self_heal: 1,
	idle_daemon: 2,
};

export function selectNextQueuedTasks(
	tasks: OsTask[],
	runningAgentIds: Set<string>,
	maxConcurrent = 3,
): OsTask[] {
	const availableSlots = Math.max(0, maxConcurrent - runningAgentIds.size);
	if (availableSlots === 0) return [];
	const queued = tasks
		.filter(
			(t) =>
				t.status === "queued" && !runningAgentIds.has(t.assignedAgentId),
		)
		.sort((a, b) => {
			const kw = KIND_WEIGHT[a.kind] - KIND_WEIGHT[b.kind];
			if (kw !== 0) return kw;
			const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
			if (pw !== 0) return pw;
			return a.createdAt - b.createdAt;
		});
	const picked: OsTask[] = [];
	const claimedAgents = new Set<string>(runningAgentIds);
	for (const t of queued) {
		if (picked.length >= availableSlots) break;
		if (claimedAgents.has(t.assignedAgentId)) continue;
		claimedAgents.add(t.assignedAgentId);
		picked.push(t);
	}
	return picked;
}

export function selectNextQueuedTask(tasks: OsTask[]): OsTask | null {
	const queued = tasks.filter((t) => t.status === "queued");
	if (queued.length === 0) return null;
	queued.sort((a, b) => {
		const kw = KIND_WEIGHT[a.kind] - KIND_WEIGHT[b.kind];
		if (kw !== 0) return kw;
		const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
		if (pw !== 0) return pw;
		return a.createdAt - b.createdAt;
	});
	return queued[0] ?? null;
}

export function hasOpenUserGoals(tasks: OsTask[]): boolean {
	return tasks.some(
		(t) =>
			t.kind === "user_goal" &&
			(t.status === "queued" || t.status === "running"),
	);
}

export function deriveTaskTitle(prompt: string): string {
	const clean = prompt.trim().replace(/\s+/g, " ");
	if (clean.length <= 48) return clean;
	const firstClause = clean.split(/[.!?]/)[0] ?? clean;
	if (firstClause.length <= 54) return firstClause;
	return `${clean.slice(0, 47).trimEnd()}…`;
}
