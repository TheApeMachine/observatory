import type {
	GraphEdge,
	GraphNode,
	NodeOutputSnapshot,
	OsIncident,
	OsIncidentSeverity,
	OsIncidentSource,
	OsRuntimeErrorRecord,
} from "./graph-ir";

/**
 * Extracts crisp dot-paths (e.g. "properties.title", "geometry.coordinates[0]")
 * from any arbitrary JSON sample so agents never have to guess schema paths.
 */
export function extractSampleFieldPaths(
	value: unknown,
	maxDepth = 3,
	maxPaths = 22,
): string[] {
	const paths: string[] = [];
	const seen = new Set<string>();

	const push = (p: string) => {
		if (!p || seen.has(p) || paths.length >= maxPaths) return;
		seen.add(p);
		paths.push(p);
	};

	const walk = (cur: unknown, prefix: string, depth: number) => {
		if (paths.length >= maxPaths || depth > maxDepth) return;
		if (cur === null || cur === undefined) return;
		if (Array.isArray(cur)) {
			if (cur.length === 0) {
				if (prefix) push(`${prefix}[]`);
				return;
			}
			const first = cur[0];
			if (
				typeof first === "number" ||
				typeof first === "string" ||
				typeof first === "boolean"
			) {
				const maxIdx = Math.min(cur.length, 3);
				for (let i = 0; i < maxIdx; i++) {
					push(prefix ? `${prefix}[${i}]` : `[${i}]`);
				}
				return;
			}
			if (first && typeof first === "object") {
				walk(first, prefix, depth + 1);
			}
			return;
		}
		if (typeof cur === "object") {
			for (const [k, v] of Object.entries(cur as Record<string, unknown>)) {
				if (paths.length >= maxPaths) break;
				const next = prefix ? `${prefix}.${k}` : k;
				if (
					v === null ||
					v === undefined ||
					typeof v === "string" ||
					typeof v === "number" ||
					typeof v === "boolean"
				) {
					push(next);
				} else if (Array.isArray(v)) {
					if (v.length > 0 && typeof v[0] !== "object") {
						const lim = Math.min(v.length, 2);
						for (let i = 0; i < lim; i++) push(`${next}[${i}]`);
					} else {
						push(next);
						walk(v, next, depth + 1);
					}
				} else if (typeof v === "object") {
					walk(v, next, depth + 1);
				}
			}
		}
	};

	// If given an array of objects, inspect the first element directly for per-item paths
	if (
		Array.isArray(value) &&
		value.length > 0 &&
		typeof value[0] === "object"
	) {
		walk(value[0], "", 0);
	} else {
		walk(value, "", 0);
	}

	return paths;
}

export function buildNodeConfigSummary(node: GraphNode): string {
	const c = node.config;
	const parts: string[] = [];
	if (c.url) parts.push(`url=${c.url.slice(0, 110)}`);
	if (c.httpMethod && c.httpMethod !== "GET")
		parts.push(`method=${c.httpMethod}`);
	if (c.parseAs && c.parseAs !== "auto") parts.push(`parseAs=${c.parseAs}`);
	if (c.extractPath) parts.push(`extractPath=${c.extractPath}`);
	if (c.filterExpr) parts.push(`filterExpr=${c.filterExpr}`);
	if (c.matchExpr) parts.push(`matchExpr=${c.matchExpr}`);
	if (c.promptTemplate)
		parts.push(`prompt=${c.promptTemplate.slice(0, 72)}`);
	if (c.fieldMapJson)
		parts.push(`fieldMapJson=${c.fieldMapJson.slice(0, 140)}`);
	if (c.transformCode) {
		parts.push(`transformCode=${c.transformCode.slice(0, 120)}`);
	}
	if (c.dedupeKey) parts.push(`dedupeKey=${c.dedupeKey}`);
	if (c.speakTemplate)
		parts.push(`speakTemplate=${c.speakTemplate.slice(0, 80)}`);
	if (c.announceMode) parts.push(`announceMode=${c.announceMode}`);
	if (c.webhookUrl)
		parts.push(
			`webhook=${c.webhookMethod ?? "POST"} ${c.webhookUrl.slice(0, 90)}`,
		);
	if (c.sendMode) parts.push(`sendMode=${c.sendMode}`);
	if (node.specialKind === "cron-trigger") {
		parts.push(
			`every=${Math.max(10, c.intervalSec ?? 60)}s enabled=${c.enabled !== false}`,
		);
	}
	if (c.baseUrl && node.specialKind === "local-llm-provider") {
		parts.push(`baseUrl=${c.baseUrl} model=${c.model ?? ""}`);
	}
	return parts.join(" | ");
}

interface DetectedFault {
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
	autoHealable: boolean;
}

export interface DiagnosticsReconcileResult {
	incidents: OsIncident[];
	openErrors: OsIncident[];
	openWarnings: OsIncident[];
	newlyOpened: OsIncident[];
	newlyResolved: OsIncident[];
}

const BACKOFF_MS = [0, 12_000, 35_000, 90_000];

/**
 * Continuously inspects live nodes, edges, pipeline outputs, and client runtime
 * errors to maintain a unified OS Kernel Incident Bus with retry circuit breakers.
 */
export function reconcileOsDiagnostics(params: {
	nodes: GraphNode[];
	edges: GraphEdge[];
	snapshots: NodeOutputSnapshot[];
	previousIncidents: OsIncident[];
	runtimeErrors: OsRuntimeErrorRecord[];
	now?: number;
}): DiagnosticsReconcileResult {
	const now = params.now ?? Date.now();
	const liveNodes = params.nodes.filter((n) => !n.isGhost);
	const liveEdges = params.edges.filter((e) => !e.isGhost);
	const snapById = new Map(params.snapshots.map((s) => [s.nodeId, s]));
	const nodeById = new Map(liveNodes.map((n) => [n.id, n]));
	const detected: DetectedFault[] = [];

	for (const node of liveNodes) {
		const snap = snapById.get(node.id);
		const cfgSummary = buildNodeConfigSummary(node);
		const incoming = liveEdges.filter((e) => e.toNode === node.id);
		const outgoing = liveEdges.filter((e) => e.fromNode === node.id);

		// 1. HTTP / Feed Poller diagnostics
		if (node.specialKind === "http-source") {
			const url = node.config.url?.trim() ?? "";
			if (!url) {
				detected.push({
					fingerprint: `http_missing_url:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no URL configured`,
					message: "HTTP / Feed Poller is idle because config.url is empty.",
					hint: `Discover a verified public JSON/GeoJSON/RSS endpoint with ext_web_search + ext_http_fetch and set it via os_update_node_config(nodeId='${node.id}', url='...').`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			} else if (snap?.error || node.runtimeState.status === "error") {
				const errText =
					snap?.error ??
					node.runtimeState.error ??
					node.runtimeState.lastEvent ??
					"HTTP poll failed";
				detected.push({
					fingerprint: `http_error:${node.id}:${url}:${errText.slice(0, 48)}`,
					severity: "error",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} fetch error`,
					message: errText,
					hint: `Endpoint '${url}' failed (${errText}). Probe an alternative live URL with ext_web_search / ext_browse_page + ext_http_fetch, verify HTTP 200, then repair via os_update_node_config(nodeId='${node.id}', url='...').`,
					configSummary: cfgSummary,
					autoHealable: true,
				});
			} else if (
				snap?.httpStatus &&
				snap.httpStatus >= 200 &&
				snap.httpStatus < 300 &&
				snap.itemCount === 0
			) {
				detected.push({
					fingerprint: `http_empty:${node.id}:${url}`,
					severity: "warning",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} returned 0 records`,
					message: `HTTP ${snap.httpStatus} (${snap.detectedFormat ?? "unknown"}) yielded 0 auto-extracted records.`,
					hint: `Inspect rawPreview with os_inspect_node_output(nodeId='${node.id}'). If it is valid nested JSON, wire a data-transform with explicit extractPath; if it is an HTML page rather than an API/feed, use ext_browse_page to find its RSS/API URL.`,
					configSummary: cfgSummary,
					upstreamSampleKeys: snap.upstreamSampleKeys,
					autoHealable: true,
				});
			}

			if (outgoing.length === 0 && url) {
				detected.push({
					fingerprint: `unwired_out:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} output is unwired`,
					message:
						"Live HTTP Poller has no outgoing 3D cables to any Data Wrangler, Display, or Globe.",
					hint: `Wire '${node.id}' port 0 to a data-transform or intel-reader-display using os_connect_nodes.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
		}

		// 2. Data Wrangler (`data-transform`) diagnostics
		if (node.specialKind === "data-transform") {
			if (incoming.length === 0) {
				detected.push({
					fingerprint: `unwired_in:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no input cable`,
					message:
						"Data Wrangler has no upstream source wired to its Raw Stream input (port 0).",
					hint: `Wire an http-source (or upstream data-transform) output 0 into '${node.id}' input 0 via os_connect_nodes.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}

			// Validate fieldMapJson syntax even before upstream runs
			if (node.config.fieldMapJson?.trim()) {
				try {
					const parsed = JSON.parse(node.config.fieldMapJson);
					if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
						throw new Error("fieldMapJson must be a JSON object");
					}
				} catch (err) {
					const msg =
						err instanceof Error ? err.message : "Malformed fieldMapJson";
					detected.push({
						fingerprint: `bad_fieldmap:${node.id}:${node.config.fieldMapJson.slice(0, 40)}`,
						severity: "error",
						source: "pipeline",
						nodeId: node.id,
						nodeLabel: node.label,
						title: `${node.label} invalid fieldMapJson`,
						message: `JSON parse error in fieldMapJson: ${msg}`,
						hint: `Fix fieldMapJson to valid JSON object syntax (e.g. '{"title":"properties.title","lat":"geometry.coordinates[1]","lng":"geometry.coordinates[0]"}') and test with os_test_transform before updating via os_update_node_config.`,
						configSummary: cfgSummary,
						upstreamSampleKeys: snap?.upstreamSampleKeys,
						autoHealable: true,
					});
				}
			}

			if (snap?.error || node.runtimeState.status === "error") {
				const errText =
					snap?.error ??
					node.runtimeState.error ??
					node.runtimeState.lastEvent ??
					"Transform error";
				const keysHint =
					snap?.upstreamSampleKeys && snap.upstreamSampleKeys.length > 0
						? ` Available upstream keys: [${snap.upstreamSampleKeys.slice(0, 12).join(", ")}].`
						: "";
				detected.push({
					fingerprint: `transform_error:${node.id}:${errText.slice(0, 60)}`,
					severity: "error",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} transform error`,
					message: errText,
					hint: `Test a corrected extractPath / fieldMapJson / pure-JS transformCode (using .map/.filter, no while/do loops) with os_test_transform, then patch '${node.id}' via os_update_node_config.${keysHint}`,
					configSummary: cfgSummary,
					upstreamSampleKeys: snap?.upstreamSampleKeys,
					autoHealable: true,
				});
			} else if (
				snap &&
				(snap.upstreamItemCount ?? 0) > 0 &&
				snap.itemCount === 0
			) {
				const keysHint =
					snap.upstreamSampleKeys && snap.upstreamSampleKeys.length > 0
						? ` Upstream sample keys: [${snap.upstreamSampleKeys.slice(0, 14).join(", ")}].`
						: "";
				detected.push({
					fingerprint: `transform_zero:${node.id}:${node.config.extractPath ?? ""}:${node.config.filterExpr ?? ""}:${node.config.fieldMapJson ?? ""}`,
					severity: "error",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} dropped all ${snap.upstreamItemCount} upstream items`,
					message: `Upstream produced ${snap.upstreamItemCount} items, but this Data Wrangler emitted 0 structured records.`,
					hint: `Check extractPath, filterExpr, and fieldMapJson. Every record needs a non-empty 'title' path.${keysHint} Call os_test_transform to verify non-zero output, then update '${node.id}' via os_update_node_config.`,
					configSummary: cfgSummary,
					upstreamSampleKeys: snap.upstreamSampleKeys,
					autoHealable: true,
				});
			}

			if (outgoing.length === 0 && incoming.length > 0) {
				detected.push({
					fingerprint: `unwired_out:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} output is unwired`,
					message:
						"Data Wrangler is transforming data, but nothing is wired to its outputs.",
					hint: `Wire '${node.id}' port 0 -> intel-reader-display (3D Holo Display) or data-store, and/or port 1 -> world-globe if records have lat/lng.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
		}

		// 2b. Condition Router diagnostics
		if (node.specialKind === "condition-router") {
			if (incoming.length === 0) {
				detected.push({
					fingerprint: `unwired_in:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no input cable`,
					message:
						"Condition Router has no upstream records wired to its input (port 0).",
					hint: `Wire a data-transform, http-source, or data-store into '${node.id}' input 0.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
			if (outgoing.length === 0) {
				detected.push({
					fingerprint: `unwired_out:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} outputs are unwired`,
					message:
						"Condition Router evaluates rules, but neither port 0 (Matched) nor port 1 (Else) is wired.",
					hint: `Wire '${node.id}' port 0 (Matched) to audio-output / http-sink / display, and port 1 (Else) to data-store / display.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			} else if (
				!node.config.matchExpr?.trim() &&
				outgoing.some((e) => e.fromPort === 1)
			) {
				detected.push({
					fingerprint: `router_empty_rule:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no matchExpr rule`,
					message:
						"Port 1 (Else) is wired, but matchExpr is empty so every record routes to Port 0 (Matched).",
					hint: `Test a candidate rule with os_test_transform(matchExpr='...') then set matchExpr via os_update_node_config(nodeId='${node.id}').`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
		}

		// 2c. AI Wrangler (`llm-transform`) diagnostics
		if (node.specialKind === "llm-transform") {
			if (!node.config.promptTemplate?.trim()) {
				detected.push({
					fingerprint: `llm_missing_prompt:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no promptTemplate`,
					message: "AI Wrangler needs instructions to transform incoming records.",
					hint: `Set promptTemplate via os_update_node_config(nodeId='${node.id}', promptTemplate='...').`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
			if (incoming.length === 0) {
				detected.push({
					fingerprint: `unwired_in:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no input cable`,
					message: "AI Wrangler has no upstream records wired to port 0.",
					hint: `Wire a data-transform, http-source, or data-store into '${node.id}' port 0.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
			if (outgoing.length === 0 && incoming.length > 0) {
				detected.push({
					fingerprint: `unwired_out:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} output is unwired`,
					message: "AI Wrangler is processing records, but nothing consumes port 0.",
					hint: `Wire '${node.id}' port 0 to condition-router, data-store, intel-reader-display, audio-output, http-sink, or world-globe.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
			if (snap?.error || node.runtimeState.status === "error") {
				detected.push({
					fingerprint: `llm_transform_err:${node.id}`,
					severity: "error",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} AI transform error`,
					message:
						snap?.error ??
						node.runtimeState.error ??
						node.runtimeState.lastEvent ??
						"LLM transform failed",
					hint: "Check that an AI Model provider (Ollama/LM Studio/OpenAI) is online and reachable.",
					configSummary: cfgSummary,
					autoHealable: false,
				});
			} else if (
				node.config.promptTemplate?.trim() &&
				snap &&
				(snap.upstreamItemCount ?? 0) > 0 &&
				snap.itemCount === 0
			) {
				detected.push({
					fingerprint: `llm_zero_output:${node.id}`,
					severity: "warning",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} returned 0 AI records`,
					message: `Received ${snap.upstreamItemCount} upstream items, but AI Wrangler emitted 0 records.`,
					hint: `Refine promptTemplate on '${node.id}' to explicitly return a JSON array of {title, summary, category}.`,
					configSummary: cfgSummary,
					autoHealable: true,
				});
			}
		}

		// 3. 3D Holo Display diagnostics
		if (node.specialKind === "intel-reader-display") {
			if (incoming.length === 0) {
				detected.push({
					fingerprint: `unwired_in:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no wired data source`,
					message:
						"3D Holo Display has no incoming 3D cables so its screen is empty.",
					hint: `Wire an http-source, data-transform, or data-store output 0 into '${node.id}' input 0.`,
					autoHealable: false,
				});
			} else if (snap && snap.itemCount === 0) {
				const healthyUpstream = incoming.some((e) => {
					const up = snapById.get(e.fromNode);
					return up && up.itemCount > 0;
				});
				if (!healthyUpstream) {
					const srcNames = incoming
						.map((e) => nodeById.get(e.fromNode)?.label ?? e.fromNode)
						.join(", ");
					detected.push({
						fingerprint: `display_empty:${node.id}`,
						severity: "warning",
						source: "pipeline",
						nodeId: node.id,
						nodeLabel: node.label,
						title: `${node.label} showing 0 records`,
						message: `Wired upstream (${srcNames}) currently outputs 0 records.`,
						hint: `Inspect upstream nodes (${incoming.map((e) => e.fromNode).join(", ")}) with os_get_diagnostics or os_inspect_node_output.`,
						autoHealable: false,
					});
				}
			}
		}

		// 3b. Audio / Voice Sink diagnostics
		if (node.specialKind === "audio-output") {
			if (incoming.length === 0) {
				detected.push({
					fingerprint: `unwired_in:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no wired input`,
					message:
						"Audio / Voice Sink has no incoming 3D cables so nothing will be announced aloud.",
					hint: `Wire an http-source, data-transform, data-store, or agent output into '${node.id}' input 0.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			} else if (snap && snap.itemCount === 0) {
				const healthyUpstream = incoming.some((e) => {
					const up = snapById.get(e.fromNode);
					return up && up.itemCount > 0;
				});
				if (!healthyUpstream) {
					const srcNames = incoming
						.map((e) => nodeById.get(e.fromNode)?.label ?? e.fromNode)
						.join(", ");
					detected.push({
						fingerprint: `audio_empty:${node.id}`,
						severity: "warning",
						source: "pipeline",
						nodeId: node.id,
						nodeLabel: node.label,
						title: `${node.label} receiving 0 records`,
						message: `Wired upstream (${srcNames}) currently outputs 0 records.`,
						hint: `Inspect upstream nodes (${incoming.map((e) => e.fromNode).join(", ")}) with os_get_diagnostics or os_inspect_node_output.`,
						configSummary: cfgSummary,
						autoHealable: false,
					});
				}
			}
		}

		// 3c. Generic HTTP Webhook Sink diagnostics
		if (node.specialKind === "http-sink") {
			const wurl = node.config.webhookUrl?.trim() ?? "";
			if (!wurl) {
				detected.push({
					fingerprint: `sink_missing_url:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no webhookUrl configured`,
					message: "HTTP Webhook Sink is idle because config.webhookUrl is empty.",
					hint: `Set a destination URL via os_update_node_config(nodeId='${node.id}', webhookUrl='https://...').`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
			if (incoming.length === 0) {
				detected.push({
					fingerprint: `unwired_in:${node.id}`,
					severity: "warning",
					source: "topology",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} has no wired input`,
					message:
						"HTTP Webhook Sink has no incoming 3D cables so nothing will be dispatched.",
					hint: `Wire an http-source, data-transform, data-store, or agent output into '${node.id}' input 0.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			} else if (snap && snap.itemCount === 0) {
				const healthyUpstream = incoming.some((e) => {
					const up = snapById.get(e.fromNode);
					return up && up.itemCount > 0;
				});
				if (!healthyUpstream) {
					const srcNames = incoming
						.map((e) => nodeById.get(e.fromNode)?.label ?? e.fromNode)
						.join(", ");
					detected.push({
						fingerprint: `sink_empty:${node.id}`,
						severity: "warning",
						source: "pipeline",
						nodeId: node.id,
						nodeLabel: node.label,
						title: `${node.label} receiving 0 records`,
						message: `Wired upstream (${srcNames}) currently outputs 0 records.`,
						hint: `Inspect upstream nodes (${incoming.map((e) => e.fromNode).join(", ")}) with os_get_diagnostics or os_inspect_node_output.`,
						configSummary: cfgSummary,
						autoHealable: false,
					});
				}
			}
			if (node.runtimeState.status === "error") {
				detected.push({
					fingerprint: `sink_error:${node.id}:${wurl}`,
					severity: "error",
					source: "pipeline",
					nodeId: node.id,
					nodeLabel: node.label,
					title: `${node.label} webhook dispatch error`,
					message:
						node.runtimeState.error ??
						node.runtimeState.lastEvent ??
						"Outbound HTTP request failed",
					hint: `Check destination webhookUrl, method (${node.config.webhookMethod ?? "POST"}), headers, and bodyTemplate on '${node.id}'.`,
					configSummary: cfgSummary,
					autoHealable: false,
				});
			}
		}

		// 3d. Generic Schedule / Cron Trigger diagnostics
		if (node.specialKind === "cron-trigger" && outgoing.length === 0) {
			detected.push({
				fingerprint: `unwired_out:${node.id}`,
				severity: "warning",
				source: "topology",
				nodeId: node.id,
				nodeLabel: node.label,
				title: `${node.label} output is unwired`,
				message:
					"Schedule Trigger fires on its interval, but nothing is wired to receive its pulse.",
				hint: `Wire '${node.id}' port 0 to an http-source, data-transform, audio-output, http-sink, or AI Agent via os_connect_nodes.`,
				configSummary: cfgSummary,
				autoHealable: false,
			});
		}

		// 4. 3D World Globe geo-mapping check
		if (node.specialKind === "world-globe") {
			for (const e of incoming) {
				const src = nodeById.get(e.fromNode);
				if (
					!src ||
					(src.specialKind !== "http-source" &&
						src.specialKind !== "data-transform" &&
						src.specialKind !== "data-store")
				) {
					continue;
				}
				const srcSnap = snapById.get(src.id);
				if (srcSnap && srcSnap.itemCount > 0) {
					const hasGeo = srcSnap.sampleItems.some(
						(it) => it.lat !== undefined && it.lng !== undefined,
					);
					if (!hasGeo) {
						detected.push({
							fingerprint: `globe_no_geo:${src.id}->${node.id}`,
							severity: "warning",
							source: "topology",
							nodeId: src.id,
							nodeLabel: src.label,
							title: `${src.label} → Globe missing lat/lng coordinates`,
							message: `'${src.label}' is wired into 3D World Globe with ${srcSnap.itemCount} records, but none have valid lat/lng fields.`,
							hint: `Map 'lat' and 'lng' in '${src.id}' fieldMapJson or transformCode (or wire it to an intel-reader-display instead of world-globe if the dataset is non-geographic).`,
							upstreamSampleKeys: srcSnap.upstreamSampleKeys,
							autoHealable: false,
						});
					}
				}
			}
		}

		// 5. Local AI Model Provider connectivity error
		if (
			node.specialKind === "local-llm-provider" &&
			node.runtimeState.status === "error"
		) {
			detected.push({
				fingerprint: `llm_error:${node.id}`,
				severity: "error",
				source: "runtime",
				nodeId: node.id,
				nodeLabel: node.label,
				title: `${node.label} unreachable`,
				message:
					node.runtimeState.error ??
					node.runtimeState.lastEvent ??
					"AI model endpoint unreachable",
				hint: "Verify local model server (Ollama / LM Studio / vLLM) is running or update endpoint/model in Config.",
				configSummary: cfgSummary,
				autoHealable: false,
			});
		}
	}

	// 6. Recent uncaught runtime/tool exceptions (within last 90 seconds)
	for (const re of params.runtimeErrors) {
		if (now - re.timestamp > 90_000) continue;
		detected.push({
			fingerprint: `runtime_err:${re.source}:${re.message.slice(0, 64)}`,
			severity: re.source === "runtime" ? "error" : "warning",
			source: re.source,
			nodeId: re.nodeId,
			nodeLabel: re.nodeId ? nodeById.get(re.nodeId)?.label : "OS Kernel",
			title:
				re.source === "runtime"
					? "Runtime Exception Captured"
					: "Tool Execution Failure",
			message: re.message,
			hint:
				re.detail ??
				"Inspect recent trace or node configuration to address the underlying fault.",
			autoHealable: false,
		});
	}

	// Reconcile against previous incidents
	const prevByFp = new Map(
		params.previousIncidents.map((inc) => [inc.fingerprint, inc]),
	);
	const activeFps = new Set(detected.map((d) => d.fingerprint));
	const nextIncidents: OsIncident[] = [];
	const newlyOpened: OsIncident[] = [];
	const newlyResolved: OsIncident[] = [];

	for (const d of detected) {
		const prev = prevByFp.get(d.fingerprint);
		if (prev && prev.status !== "resolved") {
			nextIncidents.push({
				...prev,
				severity: d.severity,
				nodeId: d.nodeId,
				nodeLabel: d.nodeLabel,
				title: d.title,
				message: d.message,
				hint: d.hint,
				configSummary: d.configSummary,
				upstreamSampleKeys: d.upstreamSampleKeys,
				lastSeenAt: now,
			});
		} else {
			const created: OsIncident = {
				id: `inc-${now}-${nextIncidents.length}`,
				fingerprint: d.fingerprint,
				severity: d.severity,
				source: d.source,
				nodeId: d.nodeId,
				nodeLabel: d.nodeLabel,
				title: d.title,
				message: d.message,
				hint: d.hint,
				configSummary: d.configSummary,
				upstreamSampleKeys: d.upstreamSampleKeys,
				status: "open",
				firstSeenAt: now,
				lastSeenAt: now,
				healAttempts: 0,
				maxHealAttempts: d.autoHealable ? 3 : 0,
			};
			nextIncidents.push(created);
			newlyOpened.push(created);
		}
	}

	// Mark vanished active incidents as resolved and keep recent resolved history (max 10)
	const resolvedHistory: OsIncident[] = [];
	for (const prev of params.previousIncidents) {
		if (activeFps.has(prev.fingerprint)) continue;
		if (prev.status !== "resolved") {
			const resolved: OsIncident = {
				...prev,
				status: "resolved",
				resolvedAt: now,
			};
			newlyResolved.push(resolved);
			resolvedHistory.push(resolved);
		} else if (now - (prev.resolvedAt ?? prev.lastSeenAt) < 15 * 60_000) {
			resolvedHistory.push(prev);
		}
	}

	const combined = [...nextIncidents, ...resolvedHistory.slice(0, 10)];
	const openErrors = nextIncidents.filter(
		(i) => i.severity === "error" && i.status !== "suppressed",
	);
	const openWarnings = nextIncidents.filter(
		(i) => i.severity === "warning" && i.status !== "suppressed",
	);

	return {
		incidents: combined,
		openErrors,
		openWarnings,
		newlyOpened,
		newlyResolved,
	};
}

/**
 * Picks the highest-priority open incident eligible for autonomous self-healing,
 * honoring a grace period (so agents aren't interrupted mid-construction), exponential
 * retry backoff, and a hard per-incident attempt cap (circuit breaker).
 */
export function pickNextAutoHealIncident(
	incidents: OsIncident[],
	now = Date.now(),
	graceMs = 5000,
): OsIncident | null {
	const eligible = incidents.filter((inc) => {
		if (inc.status !== "open") return false;
		if (inc.maxHealAttempts <= 0) return false;
		if (inc.healAttempts >= inc.maxHealAttempts) return false;
		if (now - inc.firstSeenAt < graceMs) return false;
		if (inc.lastHealAt) {
			const wait =
				BACKOFF_MS[Math.min(inc.healAttempts, BACKOFF_MS.length - 1)] ?? 60_000;
			if (now - inc.lastHealAt < wait) return false;
		}
		return inc.severity === "error";
	});

	if (eligible.length === 0) return null;
	// Prefer lowest attempt count, then oldest fault
	eligible.sort((a, b) => {
		if (a.healAttempts !== b.healAttempts) {
			return a.healAttempts - b.healAttempts;
		}
		return a.firstSeenAt - b.firstSeenAt;
	});
	return eligible[0] ?? null;
}

/**
 * Formats a compact, actionable OS Kernel verification message injected directly
 * into an agent's multi-turn Responses API loop right after its graph mutations execute.
 */
export function formatPostMutationVerification(params: {
	turn: number;
	mutatedNodeIds: string[];
	snapshots: NodeOutputSnapshot[];
	incidents: OsIncident[];
}): { hasFault: boolean; message: string } {
	const idSet = new Set(params.mutatedNodeIds);
	const relevantSnaps = params.snapshots.filter(
		(s) => idSet.size === 0 || idSet.has(s.nodeId),
	);
	const relevantFaults = params.incidents.filter(
		(inc) =>
			inc.status !== "resolved" &&
			(inc.severity === "error" ||
				(inc.nodeId !== undefined && idSet.has(inc.nodeId))),
	);
	const hasErrorFault = relevantFaults.some((f) => f.severity === "error");

	const lines: string[] = [
		`[OS KERNEL LIVE VERIFICATION — AFTER TURN ${params.turn} MUTATION]`,
	];

	if (relevantSnaps.length > 0) {
		lines.push("Live Execution Results:");
		for (const s of relevantSnaps) {
			const keys =
				s.upstreamSampleKeys && s.upstreamSampleKeys.length > 0
					? ` | upstreamKeys=[${s.upstreamSampleKeys.slice(0, 10).join(", ")}]`
					: "";
			const errPart = s.error ? ` | ERROR: ${s.error}` : "";
			const warnPart = s.warning ? ` | WARN: ${s.warning}` : "";
			lines.push(
				`- ${s.nodeId} (${s.kind}): status=${s.status}, items=${s.itemCount}${s.httpStatus ? `, http=${s.httpStatus}` : ""}${keys}${errPart}${warnPart}`,
			);
		}
	}

	if (relevantFaults.length > 0) {
		lines.push("Active Kernel Faults Requiring Attention:");
		for (const f of relevantFaults.slice(0, 5)) {
			lines.push(
				`- [${f.severity.toUpperCase()}] ${f.nodeId ?? "system"} (${f.title}): ${f.message}`,
			);
			lines.push(`  Diagnostic Hint: ${f.hint}`);
		}
		if (hasErrorFault) {
			lines.push(
				"ACTION REQUIRED: Diagnose and repair the failing node(s) NOW (use os_test_transform to dry-run wrangler fixes or ext_web_search + ext_http_fetch to replace broken URLs, then os_update_node_config) before completing your mission.",
			);
		}
	} else {
		lines.push(
			"Status: ALL mutated pipeline nodes verified healthy with zero active errors.",
		);
	}

	return {
		hasFault: hasErrorFault,
		message: lines.join("\n"),
	};
}
