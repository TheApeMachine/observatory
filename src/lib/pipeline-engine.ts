import {
	executeHttpSourceNode,
	executeLlmTransformNode,
} from "../server/runtime-bridge";
import type {
	ApiSchemaKind,
	GeoAlert,
	GeoEntity,
	GraphEdge,
	GraphNode,
	NodeOutputSnapshot,
	NodeRuntimeMetrics,
	ProviderKind,
	WorldIntelItem,
} from "./graph-ir";
import {
	buildNodeConfigSummary,
	extractSampleFieldPaths,
} from "./os-diagnostics";
import {
	evaluateDataTransformPure,
	extractArrayFromPayload,
	getByPath,
	matchesFilterExpr,
	normalizeRecord,
} from "./pipeline-transform";

export { getByPath };

export interface HttpSourceRuntimeCache {
	url: string;
	ok: boolean;
	status: number;
	detectedFormat: string;
	latencyMs: number;
	rawPayload: unknown;
	rawPreview: string;
	itemCount: number;
	error?: string;
	fetchedAt: number;
}

export interface PipelineEvaluationResult {
	recordsByNode: Record<string, WorldIntelItem[]>;
	recordsByReader: Record<string, WorldIntelItem[]>;
	recordsByAudioOutput: Record<string, WorldIntelItem[]>;
	recordsByHttpSink: Record<string, WorldIntelItem[]>;
	geoEntitiesByGlobe: Record<string, GeoEntity[]>;
	geoAlertsByGlobe: Record<string, GeoAlert[]>;
	nodeSnapshots: NodeOutputSnapshot[];
	statusUpdates: Array<{
		nodeId: string;
		status: "idle" | "streaming" | "error";
		lastEvent: string;
		error?: string;
		metrics?: Partial<NodeRuntimeMetrics>;
	}>;
	pulsedEdgeIds: string[];
	edgeCountsById: Record<string, number>;
	triggeredAgentGoals: Array<{
		triggerNodeId: string;
		targetAgentId: string;
		title: string;
		goal: string;
	}>;
	refreshedAny: boolean;
	unchanged?: boolean;
}

/**
 * General-purpose topological DAG pipeline execution engine for Observatory OS.
 * Executes ANY agent-built or user-built 3D graph of:
 *   cron-trigger -> http-source -> data-transform -> condition-router -> data-store
 *   -> intel-reader-display / world-globe / audio-output / http-sink
 */
export interface LlmProviderRuntimeOpts {
	providerKind?: ProviderKind;
	apiSchema?: ApiSchemaKind;
	baseUrl?: string;
	model?: string;
	apiKey?: string;
	apiKeyEnvVar?: string;
}

export class GraphPipelineEngine {
	private httpCache = new Map<string, HttpSourceRuntimeCache>();
	private llmCache = new Map<
		string,
		{
			sig: string;
			records: WorldIntelItem[];
			error?: string;
			latencyMs: number;
			at: number;
		}
	>();
	private inFlight = new Set<string>();
	private storeBuffers = new Map<string, WorldIntelItem[]>();
	private cronLastRun = new Map<string, number>();
	private cronLastItem = new Map<string, WorldIntelItem>();
	private lastEvalKey = "";
	private lastEvalResult: PipelineEvaluationResult | null = null;

	reset() {
		this.httpCache.clear();
		this.llmCache.clear();
		this.inFlight.clear();
		this.storeBuffers.clear();
		this.cronLastRun.clear();
		this.cronLastItem.clear();
		this.lastEvalKey = "";
		this.lastEvalResult = null;
	}

	/** Export deduplicated `data-store` buffers for persistence across reloads. */
	exportStoreBuffers(
		validNodeIds?: Set<string>,
		perStoreLimit = 60,
	): Record<string, WorldIntelItem[]> {
		const out: Record<string, WorldIntelItem[]> = {};
		for (const [id, list] of this.storeBuffers.entries()) {
			if (validNodeIds && !validNodeIds.has(id)) continue;
			if (list.length > 0) out[id] = list.slice(0, perStoreLimit);
		}
		return out;
	}

	/** Re-hydrate persisted `data-store` buffers on startup. */
	hydrateStoreBuffers(map: Record<string, WorldIntelItem[]> | undefined) {
		if (!map) return;
		this.storeBuffers.clear();
		for (const [id, list] of Object.entries(map)) {
			if (Array.isArray(list) && list.length > 0) {
				this.storeBuffers.set(id, list.slice(0, 200));
			}
		}
		this.lastEvalKey = "";
		this.lastEvalResult = null;
	}

	/** Export cron trigger timestamps so scheduled cadences survive reloads. */
	exportCronTimestamps(validNodeIds?: Set<string>): Record<string, number> {
		const out: Record<string, number> = {};
		for (const [id, ts] of this.cronLastRun.entries()) {
			if (validNodeIds && !validNodeIds.has(id)) continue;
			if (Number.isFinite(ts) && ts > 0) out[id] = ts;
		}
		return out;
	}

	/** Re-hydrate persisted cron timestamps on startup. */
	hydrateCronTimestamps(map: Record<string, number> | undefined) {
		if (!map) return;
		this.cronLastRun.clear();
		for (const [id, ts] of Object.entries(map)) {
			if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
				this.cronLastRun.set(id, ts);
			}
		}
	}

	pruneStoreBuffers(validNodeIds: Set<string>) {
		for (const id of [...this.storeBuffers.keys()]) {
			if (!validNodeIds.has(id)) this.storeBuffers.delete(id);
		}
		for (const id of [...this.cronLastRun.keys()]) {
			if (!validNodeIds.has(id)) this.cronLastRun.delete(id);
		}
		for (const id of [...this.cronLastItem.keys()]) {
			if (!validNodeIds.has(id)) this.cronLastItem.delete(id);
		}
		for (const id of [...this.llmCache.keys()]) {
			if (!validNodeIds.has(id)) this.llmCache.delete(id);
		}
	}

	getHttpCache(nodeId: string): HttpSourceRuntimeCache | undefined {
		return this.httpCache.get(nodeId);
	}

	async stepGraph(
		nodes: GraphNode[],
		edges: GraphEdge[],
		opts?: {
			forceNodeId?: string;
			forceNodeIds?: string[];
			llmProvider?: LlmProviderRuntimeOpts;
		},
	): Promise<PipelineEvaluationResult> {
		const now = Date.now();
		let refreshedAny = false;
		const refreshedSources = new Set<string>();
		const statusUpdates: PipelineEvaluationResult["statusUpdates"] = [];
		const forceSet = new Set<string>(opts?.forceNodeIds ?? []);
		if (opts?.forceNodeId) forceSet.add(opts.forceNodeId);
		const triggeredAgentGoals: PipelineEvaluationResult["triggeredAgentGoals"] =
			[];
		const firedCronIds = new Set<string>();
		const cronPulsedEdgeIds: string[] = [];
		const nodeLookup = new Map(nodes.map((n) => [n.id, n]));

		// 0. Fire any due `cron-trigger` nodes (explicit periodic pulse triggers)
		const cronNodes = nodes.filter(
			(n) => !n.isGhost && n.specialKind === "cron-trigger",
		);
		for (const cron of cronNodes) {
			if (cron.config.enabled === false && !forceSet.has(cron.id)) continue;
			const intervalMs = Math.max(10, cron.config.intervalSec ?? 60) * 1000;
			const lastRun = this.cronLastRun.get(cron.id) ?? 0;
			const due = forceSet.has(cron.id) || (lastRun > 0 && now - lastRun >= intervalMs);
			if (lastRun === 0 && !forceSet.has(cron.id)) {
				// Arm silently on first load so startup doesn't burst triggers instantly
				this.cronLastRun.set(cron.id, now);
				statusUpdates.push({
					nodeId: cron.id,
					status: "idle",
					lastEvent: `Armed · every ${Math.round(intervalMs / 1000)}s`,
				});
				continue;
			}
			if (!due) continue;
			this.cronLastRun.set(cron.id, now);
			firedCronIds.add(cron.id);
			const label = cron.config.triggerLabel?.trim() || cron.label;
			const summary =
				cron.config.payloadText?.trim() ||
				`Pulse fired at ${new Date(now).toLocaleTimeString()} (every ${Math.round(intervalMs / 1000)}s)`;
			this.cronLastItem.set(cron.id, {
				id: `${cron.id}-${now}`,
				title: label,
				summary,
				source: cron.label,
				category: "trigger",
				timestamp: now,
				agentLabel: cron.label,
			});
			statusUpdates.push({
				nodeId: cron.id,
				status: "streaming",
				lastEvent: `Triggered at ${new Date(now).toLocaleTimeString()}`,
			});
			// Propagate pulse: force-poll wired http-source nodes, or queue goals on wired agents
			for (const e of edges) {
				if (e.isGhost || e.fromNode !== cron.id) continue;
				cronPulsedEdgeIds.push(e.id);
				const target = nodeLookup.get(e.toNode);
				if (!target) continue;
				if (target.specialKind === "http-source") {
					forceSet.add(target.id);
				} else if (
					target.specialKind === "os-architect" ||
					Boolean(target.agentPresetId)
				) {
					const goal = cron.config.payloadText?.trim();
					if (goal) {
						triggeredAgentGoals.push({
							triggerNodeId: cron.id,
							targetAgentId: target.id,
							title: `Cron · ${label}`,
							goal,
						});
					}
				}
			}
		}

		// 1. Poll all live `http-source` nodes whose URL is configured
		const httpNodes = nodes.filter(
			(n) => !n.isGhost && n.specialKind === "http-source",
		);
		await Promise.all(
			httpNodes.map(async (node) => {
				const url = node.config.url?.trim() ?? "";
				if (!url) {
					statusUpdates.push({
						nodeId: node.id,
						status: "idle",
						lastEvent: "Configure URL to start polling",
					});
					return;
				}
				const existing = this.httpCache.get(node.id);
				const interval = Math.max(15000, node.config.pollIntervalMs ?? 45000);
				const urlChanged = existing && existing.url !== url;
				const shouldFetch =
					forceSet.has(node.id) ||
					!existing ||
					urlChanged ||
					now - existing.fetchedAt >= interval;

				if (!shouldFetch || this.inFlight.has(node.id)) return;
				this.inFlight.add(node.id);
				try {
					const res = await executeHttpSourceNode({
						data: {
							url,
							method: node.config.httpMethod ?? "GET",
							headersJson: node.config.httpHeadersJson,
							bodyJson: node.config.httpBodyJson,
							parseAs: node.config.parseAs ?? "auto",
						},
					});
					let parsedPayload: unknown = null;
					try {
						parsedPayload = JSON.parse(res.payloadJson);
					} catch {
						parsedPayload = res.payloadJson;
					}
					const entry: HttpSourceRuntimeCache = {
						url,
						ok: res.ok,
						status: res.status,
						detectedFormat: res.detectedFormat,
						latencyMs: res.latencyMs,
						rawPayload: parsedPayload,
						rawPreview: res.payloadJson.slice(0, 750),
						itemCount: res.itemCount,
						error: res.error,
						fetchedAt: Date.now(),
					};
					this.httpCache.set(node.id, entry);
					if (res.ok) {
						refreshedAny = true;
						refreshedSources.add(node.id);
						statusUpdates.push({
							nodeId: node.id,
							status: "streaming",
							lastEvent: `HTTP ${res.status} · ${res.itemCount} items (${res.detectedFormat}, ${res.latencyMs}ms)`,
							metrics: { latencyMs: res.latencyMs, throughput: res.itemCount },
						});
					} else {
						statusUpdates.push({
							nodeId: node.id,
							status: "error",
							lastEvent: res.error ?? `HTTP ${res.status} error`,
							error: res.error ?? `HTTP ${res.status} error`,
						});
					}
				} catch (err) {
					const msg = err instanceof Error ? err.message : "HTTP poll failed";
					this.httpCache.set(node.id, {
						url,
						ok: false,
						status: 0,
						detectedFormat: "text",
						latencyMs: 0,
						rawPayload: null,
						rawPreview: "",
						itemCount: 0,
						error: msg,
						fetchedAt: Date.now(),
					});
					statusUpdates.push({
						nodeId: node.id,
						status: "error",
						lastEvent: msg,
						error: msg,
					});
				} finally {
					this.inFlight.delete(node.id);
				}
			}),
		);

		// Memoize evaluation when neither HTTP cache timestamps nor pipeline topology/configs changed
		const evalKey = [
			nodes
				.filter(
					(n) =>
						!n.isGhost &&
						(n.specialKind === "http-source" ||
							n.specialKind === "data-transform" ||
							n.specialKind === "llm-transform" ||
							n.specialKind === "condition-router" ||
							n.specialKind === "data-store" ||
							n.specialKind === "intel-reader-display" ||
							n.specialKind === "audio-output" ||
							n.specialKind === "http-sink" ||
							n.specialKind === "cron-trigger" ||
							n.specialKind === "world-globe"),
				)
				.map((n) => {
					const cached = this.httpCache.get(n.id);
					const cachedLlm = this.llmCache.get(n.id);
					// Include a 30s retry bucket when an llm-transform previously errored
					const llmErrorRetryBucket = cachedLlm?.error
						? Math.floor(Date.now() / 30_000)
						: 0;
					return [
						n.id,
						n.specialKind,
						n.config.url ?? "",
						n.config.httpMethod ?? "GET",
						n.config.httpHeadersJson ?? "",
						n.config.httpBodyJson ?? "",
						n.config.parseAs ?? "auto",
						n.config.extractPath ?? "",
						n.config.filterExpr ?? "",
						n.config.matchExpr ?? "",
						n.config.fieldMapJson ?? "",
						n.config.transformCode ?? "",
						n.config.promptTemplate ?? "",
						n.config.maxBatchItems ?? "",
						n.config.model ?? "",
						n.config.dedupeKey ?? "",
						n.config.maxRecords ?? "",
						n.config.speakTemplate ?? "",
						n.config.announceMode ?? "",
						n.config.cooldownMs ?? "",
						n.config.maxSpokenItems ?? "",
						n.config.playChime ?? "",
						n.config.webhookUrl ?? "",
						n.config.webhookMethod ?? "",
						n.config.webhookHeadersJson ?? "",
						n.config.bodyTemplate ?? "",
						n.config.sendMode ?? "",
						n.config.maxSentItems ?? "",
						n.config.intervalSec ?? "",
						n.config.enabled ?? true,
						n.config.payloadText ?? "",
						n.config.triggerLabel ?? "",
						this.cronLastRun.get(n.id) ?? 0,
						cached?.fetchedAt ?? 0,
						cached?.ok ? 1 : 0,
						cachedLlm?.at ?? 0,
						cachedLlm?.error ? 1 : 0,
						llmErrorRetryBucket,
					].join(":");
				})
				.join("|"),
			edges
				.filter((e) => !e.isGhost)
				.map((e) => `${e.fromNode}:${e.fromPort}->${e.toNode}:${e.toPort}`)
				.join("|"),
		].join("#");

		if (
			!refreshedAny &&
			firedCronIds.size === 0 &&
			forceSet.size === 0 &&
			statusUpdates.length === 0 &&
			evalKey === this.lastEvalKey &&
			this.lastEvalResult
		) {
			return {
				...this.lastEvalResult,
				statusUpdates: [],
				pulsedEdgeIds: [],
				triggeredAgentGoals: [],
				refreshedAny: false,
				unchanged: true,
			};
		}

		// 2. Build raw & structured outputs per node in topological order over REAL wired edges
		//    (port-aware so condition-router splits port 0 Matched vs port 1 Else cleanly!)
		const rawByNode = new Map<string, unknown>();
		const recordsByNode: Record<string, WorldIntelItem[]> = {};
		const recordsByNodePort = new Map<string, WorldIntelItem[]>();
		const getEdgeRecords = (edge: GraphEdge): WorldIntelItem[] =>
			recordsByNodePort.get(`${edge.fromNode}:${edge.fromPort}`) ??
			recordsByNode[edge.fromNode] ??
			[];
		const nodeErrorMap = new Map<string, string>();
		const nodeWarningMap = new Map<string, string>();
		const upstreamCountMap = new Map<string, number>();
		const sampleKeysMap = new Map<string, string[]>();
		const pulsedEdgeIds: string[] = [...cronPulsedEdgeIds];

		// Seed `cron-trigger` latest pulse record
		for (const cron of cronNodes) {
			const last = this.cronLastItem.get(cron.id);
			if (last) {
				recordsByNode[cron.id] = [last];
				rawByNode.set(cron.id, [last]);
			} else {
				recordsByNode[cron.id] = [];
			}
		}

		// Seed `http-source` outputs
		for (const node of httpNodes) {
			const cached = this.httpCache.get(node.id);
			if (!cached || !cached.ok) {
				if (cached?.error) nodeErrorMap.set(node.id, cached.error);
				recordsByNode[node.id] = [];
				continue;
			}
			rawByNode.set(node.id, cached.rawPayload);
			const defaultSource =
				(typeof cached.rawPayload === "object" &&
					cached.rawPayload !== null &&
					typeof (cached.rawPayload as Record<string, unknown>).feedTitle ===
						"string" &&
					String((cached.rawPayload as Record<string, unknown>).feedTitle)) ||
				node.label;
			const autoItems = extractArrayFromPayload(cached.rawPayload);
			sampleKeysMap.set(
				node.id,
				autoItems.length > 0
					? extractSampleFieldPaths(autoItems[0], 3, 20)
					: extractSampleFieldPaths(cached.rawPayload, 3, 20),
			);
			const normalized: WorldIntelItem[] = [];
			autoItems.slice(0, 30).forEach((it, idx) => {
				const rec = normalizeRecord(
					it,
					idx,
					node.id,
					node.label,
					null,
					defaultSource,
				);
				if (rec) normalized.push(rec);
			});
			recordsByNode[node.id] = normalized;
			if (normalized.length === 0 && autoItems.length > 0) {
				nodeWarningMap.set(
					node.id,
					`Fetched ${autoItems.length} raw items but none had standard title/name fields — wire a Data Wrangler with fieldMapJson.`,
				);
			}
			if (refreshedSources.has(node.id)) {
				for (const e of edges) {
					if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
				}
			}
		}

		// Execute `data-transform`, `condition-router`, and `data-store` nodes in true
		// topological order (supports arbitrarily deep DAG chains; handles cycles safely).
		const dagNodes = nodes.filter(
			(n) =>
				!n.isGhost &&
				(n.specialKind === "data-transform" ||
					n.specialKind === "llm-transform" ||
					n.specialKind === "condition-router" ||
					n.specialKind === "data-store"),
		);
		const dagIds = new Set(dagNodes.map((n) => n.id));
		const inDegree = new Map<string, number>();
		const dependents = new Map<string, string[]>();
		for (const n of dagNodes) {
			inDegree.set(n.id, 0);
			dependents.set(n.id, []);
		}
		for (const e of edges) {
			if (e.isGhost) continue;
			if (dagIds.has(e.fromNode) && dagIds.has(e.toNode) && e.fromNode !== e.toNode) {
				inDegree.set(e.toNode, (inDegree.get(e.toNode) ?? 0) + 1);
				dependents.get(e.fromNode)?.push(e.toNode);
			}
		}
		const queue = dagNodes
			.filter((n) => (inDegree.get(n.id) ?? 0) === 0)
			.map((n) => n.id);
		const orderedIds: string[] = [];
		while (queue.length > 0) {
			const id = queue.shift() as string;
			orderedIds.push(id);
			for (const dep of dependents.get(id) ?? []) {
				const nextDeg = (inDegree.get(dep) ?? 1) - 1;
				inDegree.set(dep, nextDeg);
				if (nextDeg === 0) queue.push(dep);
			}
		}
		// Append any cycle participants in deterministic order so nothing is skipped silently
		for (const n of dagNodes) {
			if (!orderedIds.includes(n.id)) orderedIds.push(n.id);
		}

		const nodeById = new Map(nodes.map((n) => [n.id, n]));
		const activeSourceIds = new Set([...refreshedSources, ...firedCronIds]);
		for (const id of orderedIds) {
			const node = nodeById.get(id);
			if (!node) continue;
			const incomingEdges = edges.filter(
				(e) => !e.isGhost && e.toNode === node.id,
			);
			const incoming = incomingEdges.map((e) => e.fromNode);

			if (node.specialKind === "data-transform") {
				if (incomingEdges.length === 0) {
					recordsByNode[node.id] = [];
					continue;
				}
				const outRecords: WorldIntelItem[] = [];
				let transformErr: string | undefined;
				let totalUpstreamItems = 0;
				let collectedKeys: string[] = [];

				for (const edge of incomingEdges) {
					const srcId = edge.fromNode;
					const portSpecific = recordsByNodePort.get(
						`${srcId}:${edge.fromPort}`,
					);
					const upstreamRaw =
						portSpecific ?? rawByNode.get(srcId) ?? recordsByNode[srcId];
					if (upstreamRaw === undefined) continue;
					const srcNode = nodeById.get(srcId);
					const defaultSource = srcNode?.label ?? node.label;

					const ev = evaluateDataTransformPure({
						rawPayload: upstreamRaw,
						spec: {
							extractPath: node.config.extractPath,
							filterExpr: node.config.filterExpr,
							fieldMapJson: node.config.fieldMapJson,
							transformCode: node.config.transformCode,
						},
						nodeId: node.id,
						nodeLabel: node.label,
						defaultSource,
					});

					totalUpstreamItems += ev.inputCount;
					if (collectedKeys.length === 0 && ev.upstreamSampleKeys.length > 0) {
						collectedKeys = ev.upstreamSampleKeys;
					}
					if (!ev.ok && ev.error && ev.outputCount === 0) {
						// Only treat as hard error if transform actually failed or dropped non-empty upstream data
						if (ev.inputCount > 0 || !ev.error.includes("0 structured")) {
							transformErr = ev.error;
						}
					}
					outRecords.push(...ev.records);
				}

				recordsByNode[node.id] = outRecords;
				rawByNode.set(node.id, outRecords);
				upstreamCountMap.set(node.id, totalUpstreamItems);
				if (collectedKeys.length > 0) {
					sampleKeysMap.set(node.id, collectedKeys);
				}

				if (transformErr) {
					nodeErrorMap.set(node.id, transformErr);
					statusUpdates.push({
						nodeId: node.id,
						status: "error",
						lastEvent: `Transform error: ${transformErr.slice(0, 72)}`,
						error: transformErr,
					});
				} else if (outRecords.length > 0) {
					nodeErrorMap.delete(node.id);
					statusUpdates.push({
						nodeId: node.id,
						status: "streaming",
						lastEvent: `Wrangled ${outRecords.length} structured records`,
					});
					if (incoming.some((srcId) => activeSourceIds.has(srcId))) {
						activeSourceIds.add(node.id);
						for (const e of edges) {
							if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
						}
					}
				}
			} else if (node.specialKind === "llm-transform") {
				const prompt = node.config.promptTemplate?.trim() ?? "";
				const batch: WorldIntelItem[] = [];
				for (const edge of incomingEdges) {
					if (edge.toPort === 1) continue; // port 1 is optional llm_provider link
					batch.push(...getEdgeRecords(edge));
				}
				const maxBatch = Math.max(
					1,
					Math.min(10, Math.round(node.config.maxBatchItems ?? 5)),
				);
				const sliced = batch.slice(0, maxBatch);
				upstreamCountMap.set(node.id, sliced.length);
				if (!prompt || sliced.length === 0) {
					recordsByNode[node.id] = [];
					nodeErrorMap.delete(node.id);
					continue;
				}
				const wiredLlmEdge = incomingEdges.find((e) => e.toPort === 1);
				const wiredLlmNode = wiredLlmEdge
					? nodeById.get(wiredLlmEdge.fromNode)
					: undefined;
				const prov: LlmProviderRuntimeOpts = wiredLlmNode
					? {
							providerKind: wiredLlmNode.config.providerKind,
							apiSchema: wiredLlmNode.config.apiSchema,
							baseUrl: wiredLlmNode.config.baseUrl,
							model: node.config.model || wiredLlmNode.config.model,
							apiKey: wiredLlmNode.config.apiKey,
							apiKeyEnvVar: wiredLlmNode.config.apiKeyEnvVar,
						}
					: {
							...(opts?.llmProvider ?? {}),
							model: node.config.model || opts?.llmProvider?.model,
						};
				const sig = `${prompt}|${prov.model ?? ""}|${sliced.map((r) => `${r.title}:${r.source}:${r.summary.slice(0, 80)}`).join(",")}`;
				const cachedLlm = this.llmCache.get(node.id);
				const errorFresh =
					!cachedLlm?.error || Date.now() - cachedLlm.at < 30_000;
				if (
					cachedLlm &&
					cachedLlm.sig === sig &&
					errorFresh &&
					!forceSet.has(node.id)
				) {
					recordsByNode[node.id] = cachedLlm.records;
					rawByNode.set(node.id, cachedLlm.records);
					if (cachedLlm.error) {
						nodeErrorMap.set(node.id, cachedLlm.error);
						statusUpdates.push({
							nodeId: node.id,
							status: "error",
							lastEvent: `AI Wrangler error: ${cachedLlm.error.slice(0, 64)}`,
							error: cachedLlm.error,
						});
					}
					continue;
				}
				if (this.inFlight.has(node.id)) {
					recordsByNode[node.id] = cachedLlm?.records ?? [];
					continue;
				}
				this.inFlight.add(node.id);
				try {
					const itemsJson = JSON.stringify(
						sliced.map((r) => ({
							title: r.title,
							summary: r.summary.slice(0, 220),
							source: r.source,
							category: r.category,
							url: r.url,
							lat: r.lat,
							lng: r.lng,
							regionLabel: r.regionLabel,
						})),
					);
					const res = await executeLlmTransformNode({
						data: {
							...prov,
							promptTemplate: prompt,
							itemsJson,
						},
					});
					if (res.ok) {
						const parsed = JSON.parse(res.recordsJson) as unknown[];
						const out: WorldIntelItem[] = [];
						parsed.forEach((item, idx) => {
							const rec = normalizeRecord(
								item,
								idx,
								node.id,
								node.label,
								null,
								node.label,
							);
							if (rec) out.push(rec);
						});
						this.llmCache.set(node.id, {
							sig,
							records: out,
							latencyMs: res.latencyMs,
							at: Date.now(),
						});
						recordsByNode[node.id] = out;
						rawByNode.set(node.id, out);
						nodeErrorMap.delete(node.id);
						statusUpdates.push({
							nodeId: node.id,
							status: "streaming",
							lastEvent: `AI transformed ${out.length} records (${res.latencyMs}ms)`,
							metrics: { latencyMs: res.latencyMs, throughput: out.length },
						});
						activeSourceIds.add(node.id);
						for (const e of edges) {
							if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
						}
					} else {
						const errMsg = res.error ?? "AI transform failed";
						this.llmCache.set(node.id, {
							sig,
							records: [],
							error: errMsg,
							latencyMs: res.latencyMs,
							at: Date.now(),
						});
						recordsByNode[node.id] = [];
						nodeErrorMap.set(node.id, errMsg);
						statusUpdates.push({
							nodeId: node.id,
							status: "error",
							lastEvent: `AI Wrangler error: ${errMsg.slice(0, 64)}`,
							error: errMsg,
						});
					}
				} catch (err) {
					const errMsg =
						err instanceof Error ? err.message : "AI transform failed";
					this.llmCache.set(node.id, {
						sig,
						records: [],
						error: errMsg,
						latencyMs: 0,
						at: Date.now(),
					});
					recordsByNode[node.id] = [];
					nodeErrorMap.set(node.id, errMsg);
					statusUpdates.push({
						nodeId: node.id,
						status: "error",
						lastEvent: errMsg.slice(0, 72),
						error: errMsg,
					});
				} finally {
					this.inFlight.delete(node.id);
				}
			} else if (node.specialKind === "condition-router") {
				const matched: WorldIntelItem[] = [];
				const rest: WorldIntelItem[] = [];
				const expr = node.config.matchExpr?.trim() ?? "";
				let totalIn = 0;
				for (const edge of incomingEdges) {
					for (const rec of getEdgeRecords(edge)) {
						totalIn += 1;
						if (expr && matchesFilterExpr(rec, expr)) {
							matched.push(rec);
						} else if (!expr) {
							matched.push(rec);
						} else {
							rest.push(rec);
						}
					}
				}
				recordsByNodePort.set(`${node.id}:0`, matched);
				recordsByNodePort.set(`${node.id}:1`, rest);
				recordsByNode[node.id] = matched;
				rawByNode.set(node.id, matched);
				upstreamCountMap.set(node.id, totalIn);
				if (totalIn > 0) {
					statusUpdates.push({
						nodeId: node.id,
						status: "streaming",
						lastEvent: `Routed ${matched.length} matched / ${rest.length} else`,
					});
					if (incoming.some((srcId) => activeSourceIds.has(srcId))) {
						activeSourceIds.add(node.id);
						for (const e of edges) {
							if (e.fromNode !== node.id) continue;
							if (e.fromPort === 0 && matched.length > 0) {
								pulsedEdgeIds.push(e.id);
							} else if (e.fromPort === 1 && rest.length > 0) {
								pulsedEdgeIds.push(e.id);
							}
						}
					}
				}
			} else if (node.specialKind === "data-store") {
				const dedupeField = node.config.dedupeKey?.trim() || "title";
				const maxRecs = Math.min(200, Math.max(10, node.config.maxRecords ?? 60));
				const existing = this.storeBuffers.get(node.id) ?? [];
				const map = new Map<string, WorldIntelItem>();
				for (const r of existing) {
					const k = String(getByPath(r, dedupeField) ?? r.title).toLowerCase();
					map.set(k, r);
				}
				for (const edge of incomingEdges) {
					for (const r of getEdgeRecords(edge)) {
						const k = String(getByPath(r, dedupeField) ?? r.title).toLowerCase();
						map.set(k, r);
					}
				}
				const stored = [...map.values()]
					.sort((a, b) => b.timestamp - a.timestamp)
					.slice(0, maxRecs);
				this.storeBuffers.set(node.id, stored);
				recordsByNode[node.id] = stored;
				rawByNode.set(node.id, stored);
				if (stored.length > 0) {
					statusUpdates.push({
						nodeId: node.id,
						status: "streaming",
						lastEvent: `Stored ${stored.length} deduplicated records`,
					});
					if (incoming.some((srcId) => activeSourceIds.has(srcId))) {
						activeSourceIds.add(node.id);
						for (const e of edges) {
							if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
						}
					}
				}
			}
		}

		// Helper to collect deduplicated incoming records honoring fromPort (e.g. condition-router 0 vs 1)
		const collectSinkRecords = (nodeId: string): WorldIntelItem[] => {
			const incomingEdges = edges.filter(
				(e) => !e.isGhost && e.toNode === nodeId,
			);
			const seen = new Set<string>();
			const list: WorldIntelItem[] = [];
			for (const edge of incomingEdges) {
				for (const item of getEdgeRecords(edge)) {
					const key = `${item.title}|${item.source}`.toLowerCase();
					if (seen.has(key)) continue;
					seen.add(key);
					list.push(item);
				}
			}
			return list;
		};

		// 3. Route into `intel-reader-display` (3D Holo Display) nodes strictly via wired edges
		const recordsByReader: Record<string, WorldIntelItem[]> = {};
		for (const node of nodes) {
			if (node.isGhost || node.specialKind !== "intel-reader-display") continue;
			recordsByReader[node.id] = collectSinkRecords(node.id);
		}

		// 3b. Route into `audio-output` (Audio / Voice Sink) nodes strictly via wired edges
		const recordsByAudioOutput: Record<string, WorldIntelItem[]> = {};
		for (const node of nodes) {
			if (node.isGhost || node.specialKind !== "audio-output") continue;
			const list = collectSinkRecords(node.id);
			recordsByAudioOutput[node.id] = list;
			recordsByNode[node.id] = list;
		}

		// 3c. Route into `http-sink` (HTTP Webhook Sink) nodes strictly via wired edges
		const recordsByHttpSink: Record<string, WorldIntelItem[]> = {};
		for (const node of nodes) {
			if (node.isGhost || node.specialKind !== "http-sink") continue;
			const list = collectSinkRecords(node.id);
			recordsByHttpSink[node.id] = list;
			recordsByNode[node.id] = list;
		}

		// 4. Route any geo-located records (lat/lng) into wired `world-globe` nodes!
		const geoEntitiesByGlobe: Record<string, GeoEntity[]> = {};
		const geoAlertsByGlobe: Record<string, GeoAlert[]> = {};
		for (const node of nodes) {
			if (node.isGhost || node.specialKind !== "world-globe") continue;
			const incomingEdges = edges.filter(
				(e) => !e.isGhost && e.toNode === node.id,
			);
			const ents: GeoEntity[] = [];
			const alerts: GeoAlert[] = [];
			const seen = new Set<string>();
			for (const edge of incomingEdges) {
				const srcId = edge.fromNode;
				for (const item of getEdgeRecords(edge)) {
					if (item.lat === undefined || item.lng === undefined) continue;
					const key = `${item.title}|${item.lat}|${item.lng}`;
					if (seen.has(key)) continue;
					seen.add(key);
					ents.push({
						id: `pipe-${item.id}`,
						sourceNodeId: srcId,
						lat: item.lat,
						lng: item.lng,
						category: "event",
						label: `${item.category.toUpperCase()} · ${item.title.slice(0, 32)}`,
						timestamp: item.timestamp,
						metadata: {
							source: item.source,
							category: item.category,
							summary: item.summary,
							url: item.url ?? "",
							region: item.regionLabel ?? "",
						},
					});
					alerts.push({
						id: `gpin-${item.id}`,
						sourceNodeId: srcId,
						lat: item.lat,
						lng: item.lng,
						severity: item.category === "seismic" ? "warn" : "info",
						title: `${item.source}: ${item.title}`,
						detail: item.summary,
						timestamp: item.timestamp,
					});
				}
			}
			geoEntitiesByGlobe[node.id] = ents;
			geoAlertsByGlobe[node.id] = alerts;
		}

		// 5. Compute live per-edge record flow counts (honors condition-router port 0 vs 1!)
		const edgeCountsById: Record<string, number> = {};
		for (const edge of edges) {
			if (edge.isGhost) continue;
			const srcCount = getEdgeRecords(edge).length;
			if (srcCount > 0) edgeCountsById[edge.id] = srcCount;
		}

		// 6. Build rich diagnostic `NodeOutputSnapshot[]` so agents can inspect & self-heal pipelines
		const nodeSnapshots: NodeOutputSnapshot[] = [];
		for (const node of nodes) {
			if (node.isGhost) continue;
			if (
				node.specialKind !== "http-source" &&
				node.specialKind !== "data-transform" &&
				node.specialKind !== "llm-transform" &&
				node.specialKind !== "condition-router" &&
				node.specialKind !== "data-store" &&
				node.specialKind !== "intel-reader-display" &&
				node.specialKind !== "audio-output" &&
				node.specialKind !== "http-sink" &&
				node.specialKind !== "cron-trigger"
			) {
				continue;
			}
			const recs =
				node.specialKind === "intel-reader-display"
					? (recordsByReader[node.id] ?? [])
					: node.specialKind === "audio-output"
						? (recordsByAudioOutput[node.id] ?? [])
						: node.specialKind === "http-sink"
							? (recordsByHttpSink[node.id] ?? [])
							: (recordsByNode[node.id] ?? []);
			const cached = this.httpCache.get(node.id);
			const err = nodeErrorMap.get(node.id);
			const warn = nodeWarningMap.get(node.id);
			const wiredInputs = edges
				.filter((e) => !e.isGhost && e.toNode === node.id)
				.map((e) => `${e.fromNode}:${e.fromPort}`);
			const wiredOutputs = edges
				.filter((e) => !e.isGhost && e.fromNode === node.id)
				.map((e) => `${e.toNode}:${e.toPort}`);

			nodeSnapshots.push({
				nodeId: node.id,
				label: node.label,
				kind: node.specialKind,
				status: err ? "error" : recs.length > 0 ? "streaming" : "idle",
				itemCount: recs.length,
				sampleItems: recs.slice(0, 3).map((r) => ({
					title: r.title,
					summary: r.summary.slice(0, 140),
					source: r.source,
					category: r.category,
					url: r.url,
					lat: r.lat,
					lng: r.lng,
				})),
				rawPreview: cached?.rawPreview,
				httpStatus: cached?.status,
				detectedFormat: cached?.detectedFormat,
				upstreamItemCount: upstreamCountMap.get(node.id),
				upstreamSampleKeys: sampleKeysMap.get(node.id),
				configSummary: buildNodeConfigSummary(node),
				wiredInputs,
				wiredOutputs,
				error: err,
				warning: warn,
				updatedAt: cached?.fetchedAt ?? Date.now(),
			});
		}

		const result: PipelineEvaluationResult = {
			recordsByNode,
			recordsByReader,
			recordsByAudioOutput,
			recordsByHttpSink,
			geoEntitiesByGlobe,
			geoAlertsByGlobe,
			nodeSnapshots,
			statusUpdates,
			pulsedEdgeIds: [...new Set(pulsedEdgeIds)],
			edgeCountsById,
			triggeredAgentGoals,
			refreshedAny,
			unchanged: false,
		};
		this.lastEvalKey = evalKey;
		this.lastEvalResult = result;
		return result;
	}
}
