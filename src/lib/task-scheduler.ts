import {
	computeCalibrationStats,
	findDueForecasts,
	formatCalibrationBiasForWarden,
	MAX_ACTIVE_HYPOTHESES,
	TARGET_ACTIVE_HYPOTHESES,
} from "./forecast-engine";
import type {
	EpistemicClaim,
	ForecastHypothesis,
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
	preferredRole?: "architect" | "scout" | "warden";
	phase?:
		| "self_heal"
		| "resolve_grade"
		| "hunt_blind_spots"
		| "scan_anomalies"
		| "warden_red_team"
		| "portfolio_hygiene";
	goal: string;
}

/**
 * Generates a disciplined 5-Step Autonomous Indications & Warnings (I&W) /
 * Superforecasting Intelligence Cycle whenever the operator has no active goals:
 *
 *  0. Self-Heal broken pipeline nodes first
 *  1. Resolve & Grade due hypotheses (Brier Score + Memory Sky Calibration Star)
 *  2. Hunt Missing / Disconfirming Signals (fill Hollow Unknown Pedestals with live 3D pipelines)
 *  3. Scan Cross-Domain Deltas & Convergences (diff-watcher / merge-join / Globe -> ForecastHypothesis)
 *  4. Adversarial Red-Team & Bayesian Update (Warden base-rate anchor + independence audit + falsification trigger)
 *  5. Portfolio Hygiene (keep 6-10 active hypotheses sharp across 24-72h / 1-2w / 30d horizons)
 */
export function createIdleArchitectDirective(
	nodes: GraphNode[],
	edges: GraphEdge[],
	memories: OsMemoryEntry[],
	cycleIndex: number,
	forecasts: ForecastHypothesis[] = [],
	epistemicClaims: EpistemicClaim[] = [],
): IdleArchitectDirective {
	// 0. Self-healing priority: if any live pipeline node has an error, fix it first!
	const brokenNode = nodes.find(
		(n) =>
			!n.isGhost &&
			(n.specialKind === "http-source" ||
				n.specialKind === "stream-source" ||
				n.specialKind === "data-transform" ||
				n.specialKind === "diff-watcher" ||
				n.specialKind === "merge-join" ||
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
			preferredRole: "architect",
			phase: "self_heal",
			goal: `Idle self-healing check: pipeline node '${brokenNode.id}' (${brokenNode.label}) is reporting an error (${brokenNode.runtimeState.error ?? brokenNode.runtimeState.lastEvent ?? "unknown"}). Call os_inspect_node_output(nodeId='${brokenNode.id}') to inspect what failed. If its URL is unreachable, discover a working alternative via ext_web_search + ext_http_fetch; if its data-transform mapping failed, inspect the upstream output and repair extractPath / fieldMapJson / transformCode via os_update_node_config. Confirm the fix briefly.`,
		};
	}

	const activeForecasts = forecasts.filter((f) => f.status === "active");
	const dueForecasts = findDueForecasts(forecasts);
	const calStats = computeCalibrationStats(forecasts);

	// 1. RESOLVE & GRADE (Calibration First): any hypothesis past resolvesAt
	if (dueForecasts.length > 0) {
		const due = dueForecasts[0];
		return {
			id: `idle-resolve-${due.id}-${cycleIndex}`,
			title: `Resolve & Grade · ${due.question.slice(0, 36)}`,
			requiresArchitect: false,
			preferredRole: "warden",
			phase: "resolve_grade",
			goal: [
				`INTELLIGENCE CYCLE STEP 1 — RESOLVE & GRADE (CALIBRATION FIRST):`,
				`Active hypothesis '${due.id}' has passed its resolution deadline (${new Date(due.resolvesAt).toISOString()}).`,
				`Question: "${due.question}"`,
				`Final Forecast P=${Math.round(due.probability * 100)}% vs Base Rate=${Math.round(due.baseRate * 100)}% (${due.independentSourceCount} independent sources across [${due.independentDomains.join(", ")}]).`,
				`Resolution Rule: ${due.resolutionRule}`,
				due.resolutionUrl
					? `Resolution Source URL: ${due.resolutionUrl} — probe it live with ext_http_fetch first.`
					: `Use ext_web_search / ext_http_fetch to objectively verify whether the event occurred (outcome=1) or not (outcome=0).`,
				`Call os_resolve_forecast(forecastId='${due.id}', outcome=0|1, postMortem='...') with an honest calibration lesson (e.g., whether base rate held or a single-source rumor was over-weighted). This automatically records the Brier Score and promotes a Calibration Star into Memory Sky.`,
				`Summarize the outcome and Brier score in 2 crisp sentences.`,
			].join("\n"),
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
	const diffWatchers = nodes.filter(
		(n) => !n.isGhost && n.specialKind === "diff-watcher",
	);
	const mergeJoins = nodes.filter(
		(n) => !n.isGhost && n.specialKind === "merge-join",
	);

	// 2. HUNT MISSING / DISCONFIRMING SIGNALS (Blind-Spot Filling — Biscuit + Pathfinder)
	const unknownPedestals = epistemicClaims.filter((c) => c.status === "unknown");
	const forecastWithBlindSpot = activeForecasts.find(
		(f) => (f.missingSignals?.length ?? 0) > 0,
	);
	if (
		(forecastWithBlindSpot || unknownPedestals.length > 0) &&
		cycleIndex % 3 === 1
	) {
		const targetSignal =
			forecastWithBlindSpot?.missingSignals?.[0] ??
			unknownPedestals[0]?.statement ??
			"disconfirming telemetry feed";
		const targetQuestion =
			forecastWithBlindSpot?.question ?? "active epistemic blind spot";
		const displayHint =
			displays.length > 0
				? `Wire output into existing 3D Holo Display '${displays[0].id}'.`
				: `Spawn an 'intel-reader-display' if needed.`;
		const globeHint = globe
			? `If the feed has lat/lng coordinates, also wire data-transform out 1 -> '${globe.id}' in 0.`
			: "";

		return {
			id: `idle-blindspot-${cycleIndex}`,
			title: `Blind-Spot Hunt · ${targetSignal.slice(0, 36)}`,
			requiresArchitect: true,
			preferredRole: "architect",
			phase: "hunt_blind_spots",
			goal: [
				`INTELLIGENCE CYCLE STEP 3 — HUNT MISSING / DISCONFIRMING SIGNALS:`,
				`Hollow Unknown Pedestal waiting for live telemetry: "${targetSignal}" (linked to: "${targetQuestion}").`,
				`1. Call os_inspect_graph and os_list_forecasts(status='active') to confirm no existing pipeline already covers this signal.`,
				`2. Use ext_web_search + ext_http_fetch to discover & verify a REAL, FREE, NO-AUTH public JSON/GeoJSON/RSS API (favoring physical/leading data: USGS, NOAA SWPC, NASA FIRMS, CISA KEV, SEC EDGAR, Cloudflare Radar, GitHub, arXiv, or Metaculus/Polymarket/Manifold odds as a benchmark).`,
				`3. Wire a reactive 3D pipeline using os_spawn_node + os_connect_nodes: http-source -> data-transform -> diff-watcher (deltas only) -> data-store. ${displayHint} ${globeHint}`,
				forecastWithBlindSpot
					? `4. Log what the new feed shows via os_log_forecast_evidence(forecastId='${forecastWithBlindSpot.id}', ...), attach deterministic indicator tripwires (indicators=[{sourceNodeId, matchExpr, logOddsShift}]) if quantifiable, and remove this signal from missingSignals via os_upsert_forecast if now covered. If the data source is messy HTML/CSV/paginated and cannot be parsed cleanly with http-source + data-transform, call os_queue_sensor_roadmap to queue a Tier 2 MCP sensor for Overnight Dream Mode / Forge!`
					: `4. Record the new sensor coverage via os_remember (or call os_queue_sensor_roadmap if it needs a custom Tier 2 MCP sensor built overnight by Forge).`,
				`5. Summarize the newly wired blind-spot sensor in 2 crisp sentences.`,
			].join("\n"),
		};
	}

	// 3. BOOTSTRAP LEADING QUANTITATIVE SENSORS if fewer than 2 pipelines exist
	const memoryHint =
		memories.length > 0
			? `Operator Long-Term Memory hints: ${memories
					.slice(0, 6)
					.map((m) => `${m.key}=${m.value}`)
					.join("; ")}.`
			: "Choose a leading physical, geophysical, space-weather, cyber/CVE, regulatory, or prediction-market benchmark feed not already on the board.";

	if (httpSources.length < 2) {
		const existingSummary =
			httpSources.length > 0
				? `Existing http-source nodes: ${httpSources.map((n) => `${n.id} (${n.label}: ${n.config.url || "no url"})`).join(", ")}. Pick an ORTHOGONAL domain so merge-join can detect cross-domain convergence.`
				: "No live http-source pipelines are running yet.";
		const displayHint =
			displays.length > 0
				? `Reuse existing 3D Holo Display '${displays[0].id}'.`
				: "Also spawn an 'intel-reader-display' (3D Holo Display) so records are visible in 3D.";
		const globeHint = globe
			? `If records contain lat/lng, also wire data-transform out 1 -> '${globe.id}' in 0.`
			: "";

		return {
			id: `idle-sensor-${cycleIndex}`,
			title:
				httpSources.length === 0
					? "I&W Sensor · Build First Leading Pipeline"
					: "I&W Sensor · Add Orthogonal Signal Domain",
			requiresArchitect: true,
			preferredRole: "architect",
			phase: "hunt_blind_spots",
			goal: [
				`AUTONOMOUS I&W SENSOR ENGINEERING:`,
				`1. Call os_inspect_graph. ${existingSummary}`,
				`2. ${memoryHint}`,
				`3. Favor LEADING, quantitative, structural feeds over commentary (e.g. USGS seismic GeoJSON, NOAA SWPC solar wind/Kp JSON, CISA KEV catalog, GitHub releases, SEC EDGAR, or Metaculus/Manifold/Polymarket public odds).`,
				`4. Probe your chosen URL live with ext_http_fetch to verify HTTP 200 and inspect its exact schema.`,
				`5. Build a delta-filtered pipeline: http-source -> data-transform -> diff-watcher -> data-store (and ${displayHint}). ${globeHint}`,
				`6. If you observe a concrete anomaly in the live feed, formulate a falsifiable ForecastHypothesis with explicit baseRate, resolvesInHours, and objective resolutionRule via os_upsert_forecast.`,
				`7. Summarize in 2 crisp sentences.`,
			].join("\n"),
		};
	}

	// 4. ADVERSARIAL RED-TEAM & BAYESIAN UPDATE (Warden)
	const needsWarden = activeForecasts.find(
		(f) => !f.wardenCounterCase || !f.falsificationTrigger,
	);
	if (
		activeForecasts.length > 0 &&
		(needsWarden || cycleIndex % 3 === 2)
	) {
		const target = needsWarden ?? activeForecasts[cycleIndex % activeForecasts.length];
		const biasNote = formatCalibrationBiasForWarden(forecasts);
		return {
			id: `idle-warden-${target.id}-${cycleIndex}`,
			title: `Warden Red-Team · ${target.question.slice(0, 34)}`,
			requiresArchitect: false,
			preferredRole: "warden",
			phase: "warden_red_team",
			goal: [
				`INTELLIGENCE CYCLE STEP 4 — WARDEN ADVERSARIAL RED-TEAM & BLIND OUTSIDE-VIEW ESTIMATE:`,
				`Attack active hypothesis '${target.id}' to prevent apophenia and overconfidence:`,
				`Question: "${target.question}" (Base Rate=${Math.round(target.baseRate * 100)}%, Independent Sources=${target.independentSourceCount} across [${target.independentDomains.join(", ")}]).`,
				biasNote,
				`1. Call os_list_forecasts(status='active') and inspect the evidence ledger (watch for suspectedEchoOf circularity flags!).`,
				`2. BASE-RATE ANCHOR & BLIND ESTIMATE: Form your own independent outside-view probability (blindEstimateP) anchored to historical base rates and empirical bias above without anchoring to Pathfinder's number.`,
				`3. INDEPENDENCE AUDIT: Check whether cited signals are genuinely independent or circular/syndicated echoes.`,
				`4. FALSIFICATION TRIGGER: Define a concrete observable signal in the next 24-72h that would drop this hypothesis below 15%, and list any missing disconfirming signal in missingSignals (which spawns a hollow unknown pedestal for Biscuit).`,
				`5. Call os_upsert_forecast(id='${target.id}', wardenCounterCase='...', falsificationTrigger='...', missingSignals=[...], blindEstimateP=..., agentRationale='...', reason='Warden blind outside-view red-team audit').`,
				`6. Summarize Warden's counter-case in 2 crisp sentences.`,
			]
				.filter(Boolean)
				.join("\n"),
		};
	}

	// 5. SCAN FOR CROSS-DOMAIN ANOMALIES & PORTFOLIO HYGIENE (Pathfinder)
	const hasUnwired = nodes.some(
		(n) =>
			!n.isGhost &&
			n.specialKind === "http-source" &&
			!edges.some((e) => e.fromNode === n.id),
	);
	const bssNote =
		calStats.brierSkillScore !== null
			? `Rolling Brier Skill Score: ${(calStats.brierSkillScore * 100).toFixed(1)}% across ${calStats.resolvedCount} resolved forecasts.`
			: "No resolved forecasts scored yet.";

	return {
		id: `idle-scan-${cycleIndex}`,
		title: hasUnwired
			? "Idle Architect · Wire Unconnected Sensors"
			: activeForecasts.length < TARGET_ACTIVE_HYPOTHESES
				? "I&W Scan · Cross-Domain Anomaly & Hypothesis"
				: "Portfolio Hygiene · Audit Active Forecasts",
		requiresArchitect: hasUnwired,
		preferredRole: hasUnwired ? "architect" : "scout",
		phase:
			activeForecasts.length >= MAX_ACTIVE_HYPOTHESES
				? "portfolio_hygiene"
				: "scan_anomalies",
		goal: [
			`INTELLIGENCE CYCLE STEPS 2 & 5 — CROSS-DOMAIN ANOMALY SCAN & PORTFOLIO HYGIENE:`,
			`Active hypotheses: ${activeForecasts.length}/${MAX_ACTIVE_HYPOTHESES} (target ${TARGET_ACTIVE_HYPOTHESES}-${MAX_ACTIVE_HYPOTHESES} across 24-72h, 1-2w, 30d horizons). ${bssNote}`,
			`Board sensors: ${httpSources.length} http-source, ${diffWatchers.length} diff-watcher, ${mergeJoins.length} merge-join.`,
			hasUnwired
				? `PRIORITY: There are unwired http-source nodes—wire them through data-transform -> diff-watcher -> data-store first!`
				: "",
			`1. Call os_inspect_graph, os_inspect_node_output on live diff-watcher / merge-join / data-store nodes, and os_list_forecasts(status='active').`,
			`2. Ask: What actually changed from baseline in the last few hours? Look for convergence across >=2 orthogonal domains on the same region, entity, or topic (never invent conspiracies from unrelated noise).`,
			`3. If new evidence confirms or contradicts an active hypothesis, call os_log_forecast_evidence with a normalized sourceClusterId (so duplicate wire stories count as 1 source).`,
			`4. If active hypotheses < ${TARGET_ACTIVE_HYPOTHESES} and you observe a real quantitative anomaly, create ONE concrete, falsifiable ForecastHypothesis via os_upsert_forecast (explicit baseRate, resolvesInHours, resolutionUrl, objective resolutionRule, and missingSignals for blind-spot hunting). Optionally snapshot a public Metaculus/Polymarket/Manifold probability as a control group.`,
			`5. Give a crisp 2-sentence situational awareness brief.`,
		]
			.filter(Boolean)
			.join("\n"),
	};
}

let taskSeq = 1;

export function pickAgentForTask(
	nodes: GraphNode[],
	preferredAgentId?: string,
	kind: OsTaskKind = "user_goal",
	requiresArchitect = false,
	preferredRole?: "architect" | "scout" | "warden",
): GraphNode | null {
	const isWardenNode = (n: GraphNode) =>
		n.agentPresetId === "warden" ||
		n.id === "warden-guard" ||
		n.label.toLowerCase().includes("warden") ||
		n.label.toLowerCase().includes("sentinel");
	const pickBuilder = () =>
		nodes.find((n) => !n.isGhost && n.specialKind === "os-architect") ??
		nodes.find((n) => !n.isGhost && n.config.canMutateGraph === true) ??
		nodes.find(
			(n) =>
				!n.isGhost &&
				n.agentPresetId === "biscuit" &&
				n.config.canMutateGraph !== false,
		) ??
		nodes.find(
			(n) => !n.isGhost && Boolean(n.agentPresetId) && !isWardenNode(n),
		) ??
		nodes.find((n) => !n.isGhost && Boolean(n.agentPresetId)) ??
		null;

	if (preferredAgentId) {
		const exact = nodes.find((n) => !n.isGhost && n.id === preferredAgentId);
		if (exact) return exact;
	}
	if (preferredRole === "warden") {
		const warden = nodes.find((n) => !n.isGhost && isWardenNode(n));
		if (warden) return warden;
	}
	if (preferredRole === "scout") {
		const scout = nodes.find(
			(n) =>
				!n.isGhost &&
				(n.agentPresetId === "pathfinder" ||
					n.agentPresetId === "vesper" ||
					n.label.toLowerCase().includes("pathfinder") ||
					n.label.toLowerCase().includes("scout") ||
					n.label.toLowerCase().includes("curator")),
		);
		if (scout) return scout;
	}
	if (requiresArchitect || preferredRole === "architect") {
		return pickBuilder();
	}
	if (kind === "idle_daemon") {
		const scout = nodes.find(
			(n) =>
				!n.isGhost &&
				(n.agentPresetId === "vesper" ||
					n.agentPresetId === "pathfinder" ||
					n.label.toLowerCase().includes("curator") ||
					n.label.toLowerCase().includes("scout")),
		);
		if (scout) return scout;
	}
	return pickBuilder();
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
