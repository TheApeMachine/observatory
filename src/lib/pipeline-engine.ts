type RuntimeBridgeModule = typeof import("../server/runtime-bridge");
let _runtimeBridgePromise: Promise<RuntimeBridgeModule> | null = null;
function getRuntimeBridge(): Promise<RuntimeBridgeModule> {
	if (!_runtimeBridgePromise) {
		_runtimeBridgePromise = import("../server/runtime-bridge");
	}
	return _runtimeBridgePromise;
}
import type {
	ApiSchemaKind,
	EdgePacketRecord,
	GeoAlert,
	GeoEntity,
	GraphEdge,
	GraphNode,
	NodeOutputSnapshot,
	NodeRuntimeMetrics,
	PendingApprovalItem,
	ProviderKind,
	WorldIntelItem,
} from "./graph-ir";
import {
	buildNodeConfigSummary,
	extractSampleFieldPaths,
} from "./os-diagnostics";
import {
	evaluateDataTransformAsync,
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
	recordsByPortal: Record<string, WorldIntelItem[]>;
	pendingApprovals: PendingApprovalItem[];
	geoEntitiesByGlobe: Record<string, GeoEntity[]>;
	geoAlertsByGlobe: Record<string, GeoAlert[]>;
	nodeSnapshots: NodeOutputSnapshot[];
	statusUpdates: Array<{
		nodeId: string;
		status: "idle" | "streaming" | "error" | "awaiting_approval";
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
	private diffSnapshots = new Map<string, Map<string, Record<string, unknown>>>();
	private diffLastUpstreamSig = new Map<string, string>();
	private diffLastDeltas = new Map<string, WorldIntelItem[]>();
	private externalBuffers = new Map<string, WorldIntelItem[]>();
	private externalPollAt = new Map<string, number>();
	private externalErrors = new Map<string, string>();
	private gatePending = new Map<string, Map<string, { item: WorldIntelItem; at: number }>>();
	private gateApproved = new Map<string, WorldIntelItem[]>();
	private edgeWiretap = new Map<string, EdgePacketRecord[]>();
	private edgeFlowTimes = new Map<string, number[]>();
	private injectedEdgeItems = new Map<string, WorldIntelItem[]>();
	private lastEvalKey = "";
	private lastEvalResult: PipelineEvaluationResult | null = null;

	reset() {
		this.httpCache.clear();
		this.llmCache.clear();
		this.inFlight.clear();
		this.storeBuffers.clear();
		this.cronLastRun.clear();
		this.cronLastItem.clear();
		this.diffSnapshots.clear();
		this.diffLastUpstreamSig.clear();
		this.diffLastDeltas.clear();
		this.externalBuffers.clear();
		this.externalPollAt.clear();
		this.externalErrors.clear();
		this.gatePending.clear();
		this.gateApproved.clear();
		this.edgeWiretap.clear();
		this.edgeFlowTimes.clear();
		this.injectedEdgeItems.clear();
		this.lastEvalKey = "";
		this.lastEvalResult = null;
	}

	/** Directly seed records into a `data-store` node (e.g., dropped CSV/JSON files). */
	seedStoreBuffer(nodeId: string, items: WorldIntelItem[], maxKeep = 120) {
		if (!items || items.length === 0) return;
		const existing = this.storeBuffers.get(nodeId) ?? [];
		this.storeBuffers.set(nodeId, [...items, ...existing].slice(0, maxKeep));
		this.lastEvalKey = "";
		this.lastEvalResult = null;
	}

	/** Push live records from server-proxied `stream-source` or `file-watcher`. */
	ingestExternalRecords(nodeId: string, items: WorldIntelItem[], maxKeep = 60) {
		if (!items || items.length === 0) return;
		const existing = this.externalBuffers.get(nodeId) ?? [];
		const merged = [...items, ...existing].slice(0, maxKeep);
		this.externalBuffers.set(nodeId, merged);
		this.lastEvalKey = "";
	}

	/** Approve a pending packet (or all pending packets) at an `approval-gate` node. */
	approveGate(nodeId: string, itemId?: string): WorldIntelItem[] {
		const map = this.gatePending.get(nodeId);
		if (!map) return [];
		const released: WorldIntelItem[] = [];
		if (itemId) {
			const entry = map.get(itemId);
			if (entry) {
				released.push(entry.item);
				map.delete(itemId);
			}
		} else {
			for (const entry of map.values()) released.push(entry.item);
			map.clear();
		}
		if (released.length > 0) {
			const cur = this.gateApproved.get(nodeId) ?? [];
			this.gateApproved.set(nodeId, [...released, ...cur].slice(0, 80));
			this.lastEvalKey = "";
		}
		return released;
	}

	/** Reject/discard a pending packet (or all) at an `approval-gate` node. */
	rejectGate(nodeId: string, itemId?: string): number {
		const map = this.gatePending.get(nodeId);
		if (!map) return 0;
		if (itemId) {
			const ok = map.delete(itemId);
			if (ok) this.lastEvalKey = "";
			return ok ? 1 : 0;
		}
		const n = map.size;
		map.clear();
		if (n > 0) this.lastEvalKey = "";
		return n;
	}

	/** Return pending items for a specific `approval-gate` (or all gates). */
	getPendingGateItems(nodeId?: string): Array<{ gateNodeId: string; item: WorldIntelItem; at: number }> {
		const out: Array<{ gateNodeId: string; item: WorldIntelItem; at: number }> = [];
		for (const [gid, map] of this.gatePending.entries()) {
			if (nodeId && gid !== nodeId) continue;
			for (const v of map.values()) out.push({ gateNodeId: gid, item: v.item, at: v.at });
		}
		return out.sort((a, b) => b.at - a.at);
	}

	/** Inject a custom JSON payload straight onto a routed 3D cable for live testing/replay. */
	injectEdgePacket(edgeId: string, rawPayload: Record<string, unknown>, nodeLabel = "Wiretap Inject") {
		const item = normalizeRecord(rawPayload, 0, `inj-${edgeId}`, nodeLabel, null, nodeLabel);
		const rec: WorldIntelItem = item ?? {
			id: `inj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
			title: String(rawPayload.title ?? rawPayload.name ?? "Injected Packet"),
			summary: JSON.stringify(rawPayload).slice(0, 180),
			source: nodeLabel,
			category: String(rawPayload.category ?? "injected"),
			timestamp: Date.now(),
		};
		const cur = this.injectedEdgeItems.get(edgeId) ?? [];
		this.injectedEdgeItems.set(edgeId, [rec, ...cur].slice(0, 20));
		this.recordEdgeWiretap(edgeId, "data_stream", rec.title, rawPayload);
		this.lastEvalKey = "";
		return rec;
	}

	private recordEdgeWiretap(
		edgeId: string,
		contract: EdgePacketRecord["contract"],
		summary: string,
		payload: Record<string, unknown>,
	) {
		const now = Date.now();
		const list = this.edgeWiretap.get(edgeId) ?? [];
		const last = list[0];
		if (last && last.summary === summary && now - last.at < 2500) return;
		const rec: EdgePacketRecord = {
			id: `pkt-${now}-${Math.random().toString(36).slice(2, 6)}`,
			edgeId,
			at: now,
			contract,
			summary: summary.slice(0, 120),
			payload,
		};
		this.edgeWiretap.set(edgeId, [rec, ...list].slice(0, 20));
		const times = (this.edgeFlowTimes.get(edgeId) ?? []).filter((t) => now - t < 15000);
		times.push(now);
		this.edgeFlowTimes.set(edgeId, times);
	}

	/** Live Cable Wiretap snapshot for a specific routed 3D edge. */
	getEdgeWiretap(edgeId: string): { packets: EdgePacketRecord[]; packetsPerSec: number } {
		const now = Date.now();
		const packets = this.edgeWiretap.get(edgeId) ?? [];
		const times = (this.edgeFlowTimes.get(edgeId) ?? []).filter((t) => now - t < 15000);
		return {
			packets,
			packetsPerSec: Number((times.length / 15).toFixed(2)),
		};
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
		const { result } = await this.stepGraphInternal(nodes, edges, opts);
		return result;
	}

	private computeModuleSignature(node: GraphNode, depth = 0): string {
		if (depth > 4 || node.specialKind !== "module-group") return "";
		const innerNodes = node.config.moduleInternalNodes ?? [];
		const innerEdges = node.config.moduleInternalEdges ?? [];
		const boundary = node.config.moduleBoundaryEdges ?? [];
		const nSig = innerNodes
			.map((inNode) => {
				const cached = this.httpCache.get(inNode.id);
				const cachedLlm = this.llmCache.get(inNode.id);
				const storeCount = this.storeBuffers.get(inNode.id)?.length ?? 0;
				const gatePend = this.gatePending.get(inNode.id)?.size ?? 0;
				const gateApp = this.gateApproved.get(inNode.id)?.length ?? 0;
				return [
					inNode.id,
					inNode.specialKind ?? "",
					inNode.config.url ?? "",
					inNode.config.extractPath ?? "",
					inNode.config.filterExpr ?? "",
					inNode.config.matchExpr ?? "",
					inNode.config.fieldMapJson ?? "",
					inNode.config.transformCode ?? "",
					inNode.config.promptTemplate ?? "",
					inNode.config.diffKeyField ?? "",
					inNode.config.joinMode ?? "",
					inNode.config.dedupeKey ?? "",
					storeCount,
					gatePend,
					gateApp,
					cached?.fetchedAt ?? 0,
					cachedLlm?.at ?? 0,
					this.computeModuleSignature(inNode, depth + 1),
				].join("~");
			})
			.join(";");
		const eSig = innerEdges
			.map((e) => `${e.fromNode}:${e.fromPort}>${e.toNode}:${e.toPort}`)
			.join(";");
		const bSig = boundary
			.map((b) => `${b.side}:${b.edge.fromNode}:${b.edge.fromPort}>${b.edge.toNode}:${b.edge.toPort}@${b.origNodeId}`)
			.join(";");
		return `[${nSig}|${eSig}|${bSig}]`;
	}

	private async stepGraphInternal(
		nodes: GraphNode[],
		edges: GraphEdge[],
		opts?: {
			forceNodeId?: string;
			forceNodeIds?: string[];
			llmProvider?: LlmProviderRuntimeOpts;
		},
		subContext?: {
			seededRaw: Map<string, unknown>;
			seededRecords: Map<string, WorldIntelItem[]>;
			visitedModules: Set<string>;
		},
	): Promise<{
		result: PipelineEvaluationResult;
		rawByNode: Map<string, unknown>;
		recordsByNodePort: Map<string, WorldIntelItem[]>;
	}> {
		const isSubgraph = Boolean(subContext);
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
					const { executeHttpSourceNode } = await getRuntimeBridge();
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

		// 1b. Poll server-proxied `stream-source` and opt-in `file-watcher` nodes with throttling
		const extPollNodes = nodes.filter(
			(n) =>
				!n.isGhost &&
				n.config.enabled !== false &&
				((n.specialKind === "stream-source" && Boolean(n.config.streamUrl?.trim())) ||
					n.specialKind === "file-watcher"),
		);
		await Promise.all(
			extPollNodes.map(async (node) => {
				const last = this.externalPollAt.get(node.id) ?? 0;
				const minGap = Math.max(
					2500,
					node.config.pollIntervalMs ?? (node.specialKind === "stream-source" ? 4000 : 5000),
				);
				if (Date.now() - last < minGap || this.inFlight.has(node.id)) return;
				this.inFlight.add(node.id);
				this.externalPollAt.set(node.id, Date.now());
				try {
					if (node.specialKind === "stream-source" && node.config.streamUrl) {
						const { pollStreamSourceFn } = await getRuntimeBridge();
						const res = await pollStreamSourceFn({
							data: {
								nodeId: node.id,
								url: node.config.streamUrl,
								protocol: node.config.streamProtocol ?? "sse",
							},
						});
						if (res.ok && res.events.length > 0) {
							this.externalErrors.delete(node.id);
							this.ingestExternalRecords(
								node.id,
								res.events.map((ev) => ({
									id: ev.id,
									title: ev.title,
									summary: ev.summary,
									source: node.label,
									category: "stream",
									timestamp: ev.at,
								})),
							);
							refreshedSources.add(node.id);
						} else if (res.error) {
							this.externalErrors.set(node.id, res.error);
						}
					} else if (node.specialKind === "file-watcher") {
						const { pollWorkspaceWatcherFn } = await getRuntimeBridge();
						const res = await pollWorkspaceWatcherFn({
							data: { nodeId: node.id, watchPath: node.config.watchPath || "." },
						});
						if (res.ok && res.events.length > 0) {
							this.externalErrors.delete(node.id);
							this.ingestExternalRecords(
								node.id,
								res.events.map((ev) => ({
									id: ev.id,
									title: ev.title,
									summary: ev.summary,
									source: node.label,
									category: "workspace",
									timestamp: ev.at,
								})),
							);
							refreshedSources.add(node.id);
						} else if (res.error) {
							this.externalErrors.set(node.id, res.error);
						}
					}
				} catch (err) {
					this.externalErrors.set(
						node.id,
						err instanceof Error ? err.message : "Poll failed",
					);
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
							n.specialKind === "stream-source" ||
							n.specialKind === "data-transform" ||
							n.specialKind === "diff-watcher" ||
							n.specialKind === "merge-join" ||
							n.specialKind === "llm-transform" ||
							n.specialKind === "condition-router" ||
							n.specialKind === "approval-gate" ||
							n.specialKind === "file-watcher" ||
							n.specialKind === "data-store" ||
							n.specialKind === "app-portal" ||
							n.specialKind === "module-group" ||
							n.specialKind === "intel-reader-display" ||
							n.specialKind === "audio-output" ||
							n.specialKind === "http-sink" ||
							n.specialKind === "cron-trigger" ||
							n.specialKind === "world-globe"),
				)
				.map((n) => {
					const cached = this.httpCache.get(n.id);
					const cachedLlm = this.llmCache.get(n.id);
					const extCount = this.externalBuffers.get(n.id)?.length ?? 0;
					const extErr = this.externalErrors.get(n.id) ?? "";
					const gatePend = this.gatePending.get(n.id)?.size ?? 0;
					const gateApp = this.gateApproved.get(n.id)?.length ?? 0;
					const storeCount = this.storeBuffers.get(n.id)?.length ?? 0;
					// Include a 30s retry bucket when an llm-transform previously errored
					const llmErrorRetryBucket = cachedLlm?.error
						? Math.floor(Date.now() / 30_000)
						: 0;
					return [
						n.id,
						n.specialKind,
						n.config.url ?? "",
						n.config.streamUrl ?? "",
						n.config.streamProtocol ?? "",
						n.config.diffKeyField ?? "",
						n.config.diffThreshold ?? "",
						n.config.diffEmitRemoved ? 1 : 0,
						n.config.joinMode ?? "",
						n.config.joinKeyField ?? "",
						n.config.joinRadiusKm ?? "",
						n.config.watchPath ?? "",
						n.config.watchGlob ?? "",
						n.config.approvalPrompt ?? "",
						extCount,
						extErr,
						gatePend,
						gateApp,
						storeCount,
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
						n.specialKind === "module-group" ? this.computeModuleSignature(n) : "",
					].join(":");
				})
				.join("|"),
			edges
				.filter((e) => !e.isGhost)
				.map((e) => `${e.fromNode}:${e.fromPort}->${e.toNode}:${e.toPort}`)
				.join("|"),
		].join("#");

		if (
			!isSubgraph &&
			!refreshedAny &&
			firedCronIds.size === 0 &&
			forceSet.size === 0 &&
			statusUpdates.length === 0 &&
			evalKey === this.lastEvalKey &&
			this.lastEvalResult
		) {
			return {
				result: {
					...this.lastEvalResult,
					statusUpdates: [],
					pulsedEdgeIds: [],
					triggeredAgentGoals: [],
					refreshedAny: false,
					unchanged: true,
				},
				rawByNode: new Map(),
				recordsByNodePort: new Map(),
			};
		}

		// 2. Build raw & structured outputs per node in topological order over REAL wired edges
		//    (port-aware so condition-router splits port 0 Matched vs port 1 Else cleanly!)
		const rawByNode = new Map<string, unknown>();
		const recordsByNode: Record<string, WorldIntelItem[]> = {};
		const recordsByNodePort = new Map<string, WorldIntelItem[]>();
		if (subContext) {
			for (const [k, v] of subContext.seededRaw.entries()) rawByNode.set(k, v);
			for (const [k, v] of subContext.seededRecords.entries()) recordsByNode[k] = v;
		}
		const getEdgeRecords = (edge: GraphEdge): WorldIntelItem[] => {
			const base =
				recordsByNodePort.get(`${edge.fromNode}:${edge.fromPort}`) ??
				recordsByNode[edge.fromNode] ??
				[];
			const injected = this.injectedEdgeItems.get(edge.id);
			if (injected && injected.length > 0) {
				return [...injected, ...base];
			}
			return base;
		};
		const nodeErrorMap = new Map<string, string>();
		const nodeWarningMap = new Map<string, string>();
		const upstreamCountMap = new Map<string, number>();
		const sampleKeysMap = new Map<string, string[]>();
		const pulsedEdgeIds: string[] = [...cronPulsedEdgeIds];
		const modulePendingApprovals: PendingApprovalItem[] = [];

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

		// Feed external stream-source & file-watcher ring buffers into DAG
		const externalActiveIds: string[] = [];
		for (const node of nodes) {
			if (node.isGhost) continue;
			if (node.specialKind === "stream-source" || node.specialKind === "file-watcher") {
				const buf = this.externalBuffers.get(node.id) ?? [];
				recordsByNode[node.id] = buf;
				rawByNode.set(node.id, buf);
				if (buf.length > 0) {
					statusUpdates.push({
						nodeId: node.id,
						status: "streaming",
						lastEvent: `Emitting ${buf.length} buffered live events`,
						metrics: { throughput: buf.length },
					});
					externalActiveIds.push(node.id);
					for (const e of edges) {
						if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
					}
				}
			}
		}

		// Execute DAG transform / reactive / routing nodes in topological order
		const dagNodes = nodes.filter(
			(n) =>
				!n.isGhost &&
				(n.specialKind === "data-transform" ||
					n.specialKind === "diff-watcher" ||
					n.specialKind === "merge-join" ||
					n.specialKind === "llm-transform" ||
					n.specialKind === "condition-router" ||
					n.specialKind === "approval-gate" ||
					n.specialKind === "data-store" ||
					n.specialKind === "module-group"),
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
		const activeSourceIds = new Set([...refreshedSources, ...firedCronIds, ...externalActiveIds]);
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

					const ev = await evaluateDataTransformAsync({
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
					const { executeLlmTransformNode } = await getRuntimeBridge();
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
			} else if (node.specialKind === "diff-watcher") {
				const keyField = node.config.diffKeyField?.trim() || "id";
				const threshold = Number(node.config.diffThreshold ?? 0);
				const emitRemoved = Boolean(node.config.diffEmitRemoved);
				const stripVolatile = (rec: Record<string, unknown>) => {
					const copy: Record<string, unknown> = {};
					for (const [k, v] of Object.entries(rec)) {
						if (k === "timestamp" || k === "id" || k === "_diff" || k === "_delta") continue;
						copy[k] = v;
					}
					return copy;
				};

				const incomingRecords: Array<{
					rec: WorldIntelItem;
					rawKey: string;
					cleanObj: Record<string, unknown>;
					cleanJson: string;
				}> = [];
				for (const edge of incomingEdges) {
					for (const rec of getEdgeRecords(edge)) {
						const rawKey = String(getByPath(rec, keyField) ?? rec.title ?? rec.id);
						const cleanObj = stripVolatile(rec as unknown as Record<string, unknown>);
						const cleanJson = JSON.stringify(cleanObj);
						incomingRecords.push({ rec, rawKey, cleanObj, cleanJson });
					}
				}

				const upstreamSig = `${keyField}|${threshold}|${emitRemoved ? 1 : 0}#${incomingRecords.map((x) => `${x.rawKey}:${x.cleanJson}`).join(";")}`;
				const prevSig = this.diffLastUpstreamSig.get(node.id);

				let deltas: WorldIntelItem[];
				let trackedKeyCount = 0;

				if (prevSig !== undefined && prevSig === upstreamSig) {
					// Upstream input has NOT changed during this unrelated graph step:
					// preserve cached deltas and existing diffSnapshots so downstream displays are not wiped!
					deltas = this.diffLastDeltas.get(node.id) ?? [];
					trackedKeyCount = this.diffSnapshots.get(node.id)?.size ?? incomingRecords.length;
				} else {
					const prior = this.diffSnapshots.get(node.id) ?? new Map<string, Record<string, unknown>>();
					const nextSnap = new Map<string, Record<string, unknown>>();
					deltas = [];
					for (const { rec, rawKey, cleanObj, cleanJson } of incomingRecords) {
						nextSnap.set(rawKey, cleanObj);
						const prev = prior.get(rawKey);
						if (!prev) {
							deltas.push({ ...rec, summary: `[ADDED] ${rec.summary}`, ...({ _diff: "added" } as object) });
						} else if (JSON.stringify(prev) !== cleanJson) {
							let passes = true;
							let numDelta: number | undefined;
							if (threshold > 0) {
								const curNum = Number(cleanObj.value ?? cleanObj.mag ?? cleanObj.price ?? NaN);
								const prevNum = Number(prev.value ?? prev.mag ?? prev.price ?? NaN);
								if (Number.isFinite(curNum) && Number.isFinite(prevNum)) {
									numDelta = curNum - prevNum;
									passes = Math.abs(numDelta) >= threshold;
								}
							}
							if (passes) {
								deltas.push({
									...rec,
									summary: `[CHANGED] ${rec.summary}`,
									...({ _diff: "changed", _delta: numDelta } as object),
								});
							}
						}
					}
					if (emitRemoved) {
						for (const [k, prev] of prior.entries()) {
							if (!nextSnap.has(k)) {
								deltas.push({
									id: `rm-${k}-${Date.now()}`,
									title: String(prev.title ?? k),
									summary: `[REMOVED] No longer present in upstream feed.`,
									source: node.label,
									category: String(prev.category ?? "diff"),
									timestamp: Date.now(),
									...({ _diff: "removed" } as object),
								});
							}
						}
					}
					this.diffSnapshots.set(node.id, nextSnap);
					this.diffLastUpstreamSig.set(node.id, upstreamSig);
					this.diffLastDeltas.set(node.id, deltas);
					trackedKeyCount = nextSnap.size;
				}

				recordsByNode[node.id] = deltas;
				rawByNode.set(node.id, deltas);
				if (deltas.length > 0) {
					activeSourceIds.add(node.id);
					for (const e of edges) {
						if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
					}
				}
				statusUpdates.push({
					nodeId: node.id,
					status: trackedKeyCount > 0 ? "streaming" : "idle",
					lastEvent: `Tracked ${trackedKeyCount} keys · ${deltas.length} delta${deltas.length === 1 ? "" : "s"}`,
					metrics: { throughput: deltas.length },
				});
			} else if (node.specialKind === "merge-join") {
				const mode = node.config.joinMode ?? "union";
				const keyField = node.config.joinKeyField?.trim() || "title";
				const radiusKm = Math.max(1, Number(node.config.joinRadiusKm ?? 150));
				const listA: WorldIntelItem[] = [];
				const listB: WorldIntelItem[] = [];
				for (const edge of incomingEdges) {
					const recs = getEdgeRecords(edge);
					if (edge.toPort === 1) listB.push(...recs);
					else listA.push(...recs);
				}
				let joined: WorldIntelItem[] = [];
				if (mode === "union") {
					const seen = new Set<string>();
					for (const r of [...listA, ...listB]) {
						const k = `${r.title}|${r.source}`.toLowerCase();
						if (!seen.has(k)) {
							seen.add(k);
							joined.push(r);
						}
					}
				} else if (mode === "inner-join") {
					const mapB = new Map<string, WorldIntelItem>();
					for (const b of listB) {
						const k = String(getByPath(b, keyField) ?? b.title).toLowerCase().trim();
						if (k) mapB.set(k, b);
					}
					for (const a of listA) {
						const k = String(getByPath(a, keyField) ?? a.title).toLowerCase().trim();
						const match = mapB.get(k) ?? [...mapB.entries()].find(([bk]) => k.includes(bk) || bk.includes(k))?.[1];
						if (match) {
							joined.push({
								...a,
								id: `join-${a.id}-${match.id}`,
								summary: `${a.summary} · [JOINED: ${match.source}] ${match.summary}`,
								lat: a.lat ?? match.lat,
								lng: a.lng ?? match.lng,
							});
						}
					}
				} else if (mode === "geo-proximity-join") {
					const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
						const r = 6371;
						const dLat = ((lat2 - lat1) * Math.PI) / 180;
						const dLon = ((lon2 - lon1) * Math.PI) / 180;
						const s =
							Math.sin(dLat / 2) ** 2 +
							Math.cos((lat1 * Math.PI) / 180) *
								Math.cos((lat2 * Math.PI) / 180) *
								Math.sin(dLon / 2) ** 2;
						return 2 * r * Math.asin(Math.sqrt(Math.min(1, s)));
					};
					for (const a of listA) {
						if (a.lat === undefined || a.lng === undefined) continue;
						for (const b of listB) {
							if (b.lat === undefined || b.lng === undefined) continue;
							const dist = haversineKm(a.lat, a.lng, b.lat, b.lng);
							if (dist <= radiusKm) {
								joined.push({
									...a,
									id: `geojoin-${a.id}-${b.id}`,
									summary: `${a.summary} · [${Math.round(dist)} km from ${b.title}]`,
								});
							}
						}
					}
				}
				joined = joined.slice(0, 80);
				recordsByNode[node.id] = joined;
				rawByNode.set(node.id, joined);
				if (joined.length > 0) {
					activeSourceIds.add(node.id);
					for (const e of edges) {
						if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
					}
				}
				statusUpdates.push({
					nodeId: node.id,
					status: joined.length > 0 ? "streaming" : "idle",
					lastEvent: `${mode}: ${joined.length} records (A:${listA.length} B:${listB.length})`,
					metrics: { throughput: joined.length },
				});
			} else if (node.specialKind === "approval-gate") {
				const pending = this.gatePending.get(node.id) ?? new Map<string, { item: WorldIntelItem; at: number }>();
				const approved = this.gateApproved.get(node.id) ?? [];
				const approvedIds = new Set(approved.map((a) => a.id));
				for (const edge of incomingEdges) {
					for (const rec of getEdgeRecords(edge)) {
						if (!approvedIds.has(rec.id) && !pending.has(rec.id)) {
							pending.set(rec.id, { item: rec, at: Date.now() });
						}
					}
				}
				// Cap pending queue cleanly at 25 items
				while (pending.size > 25) {
					const oldest = pending.keys().next().value;
					if (oldest) pending.delete(oldest);
					else break;
				}
				this.gatePending.set(node.id, pending);
				recordsByNode[node.id] = approved;
				rawByNode.set(node.id, approved);
				if (pending.size > 0) {
					statusUpdates.push({
						nodeId: node.id,
						status: "awaiting_approval",
						lastEvent: `Awaiting approval (${pending.size} pending)`,
						metrics: { throughput: pending.size },
					});
				} else if (approved.length > 0) {
					statusUpdates.push({
						nodeId: node.id,
						status: "streaming",
						lastEvent: `Released ${approved.length} approved item${approved.length === 1 ? "" : "s"}`,
					});
				}
			} else if (node.specialKind === "module-group") {
				const innerNodes = node.config.moduleInternalNodes ?? [];
				const innerEdges = node.config.moduleInternalEdges ?? [];
				const boundary = node.config.moduleBoundaryEdges ?? [];
				const visited = new Set(subContext?.visitedModules ?? []);

				if (innerNodes.length === 0 || visited.has(node.id)) {
					const pass: WorldIntelItem[] = [];
					for (const edge of incomingEdges) pass.push(...getEdgeRecords(edge));
					recordsByNode[node.id] = pass;
					rawByNode.set(node.id, pass);
					if (pass.length > 0) {
						activeSourceIds.add(node.id);
						statusUpdates.push({
							nodeId: node.id,
							status: "streaming",
							lastEvent: `Module passing ${pass.length} records`,
						});
					}
				} else {
					visited.add(node.id);
					const seededRaw = new Map<string, unknown>();
					const seededRecords = new Map<string, WorldIntelItem[]>();
					const virtualNodes: GraphNode[] = [...innerNodes];
					const virtualEdges: GraphEdge[] = innerEdges.filter((e) => !e.isGhost);
					const inBoundaries = boundary.filter((b) => b.side === "in");
					const outBoundaries = boundary.filter((b) => b.side === "out");
					const innerIdSet = new Set(innerNodes.map((n) => n.id));
					const attachVirtualInput = (
						idxKey: string,
						toNode: string,
						toPort: number,
						raw: unknown,
						recs: WorldIntelItem[],
					) => {
						const vId = `__mod_in_${node.id}_${idxKey}`;
						virtualNodes.push({
							id: vId,
							componentId: "module-boundary-in",
							label: `${node.label} Input`,
							category: "Internal",
							grid: [0, 0],
							turn: 0,
							typeIndex: 0,
							stateIndex: 0,
							region: { label: "Module", lng: 0, lat: 0 },
							config: {},
							runtimeState: { status: "idle", metrics: {} },
						});
						seededRaw.set(vId, raw);
						seededRecords.set(vId, recs);
						virtualEdges.push({
							id: `__mod_edge_${node.id}_${idxKey}`,
							fromNode: vId,
							fromPort: 0,
							toNode,
							toPort,
							protocol: "internal",
							contract: "data_stream",
						});
					};

					const fallbackRecs = incomingEdges.flatMap((e) => getEdgeRecords(e));
					const fallbackRaw =
						incomingEdges.length === 1
							? (recordsByNodePort.get(
									`${incomingEdges[0].fromNode}:${incomingEdges[0].fromPort}`,
								) ??
								rawByNode.get(incomingEdges[0].fromNode) ??
								fallbackRecs)
							: fallbackRecs;

					if (inBoundaries.length > 0) {
						inBoundaries.forEach((b, idx) => {
							if (!innerIdSet.has(b.origNodeId)) return;
							const matchedEdges = incomingEdges.filter(
								(e) =>
									e.id === b.edge.id ||
									(e.fromNode === b.edge.fromNode &&
										e.fromPort === b.edge.fromPort),
							);
							const edgesToRead =
								matchedEdges.length > 0 ? matchedEdges : incomingEdges;
							const recs = edgesToRead.flatMap((e) => getEdgeRecords(e));
							const raw =
								edgesToRead.length === 1
									? (recordsByNodePort.get(
											`${edgesToRead[0].fromNode}:${edgesToRead[0].fromPort}`,
										) ??
										rawByNode.get(edgesToRead[0].fromNode) ??
										recs)
									: recs;
							attachVirtualInput(
								`b${idx}`,
								b.origNodeId,
								b.edge.toPort,
								raw,
								recs,
							);
						});
					} else if (incomingEdges.length > 0) {
						// Fallback: feed module inputs to internal roots with no internal incoming edges
						const hasInternalIn = new Set(
							virtualEdges.map((e) => e.toNode),
						);
						const roots = innerNodes.filter((n) => !hasInternalIn.has(n.id));
						const targets = roots.length > 0 ? roots : [innerNodes[0]];
						targets.forEach((t, idx) => {
							attachVirtualInput(`r${idx}`, t.id, 0, fallbackRaw, fallbackRecs);
						});
					}

					const inner = await this.stepGraphInternal(
						virtualNodes,
						virtualEdges,
						{ ...opts, forceNodeId: undefined, forceNodeIds: undefined },
						{ seededRaw, seededRecords, visitedModules: visited },
					);

					let outRecords: WorldIntelItem[] = [];
					let outRaw: unknown = undefined;
					if (outBoundaries.length > 0) {
						for (const b of outBoundaries) {
							const portRecs =
								inner.recordsByNodePort.get(
									`${b.origNodeId}:${b.edge.fromPort}`,
								) ??
								inner.result.recordsByNode[b.origNodeId] ??
								[];
							outRecords.push(...portRecs);
							if (outRaw === undefined) {
								outRaw =
									inner.recordsByNodePort.get(
										`${b.origNodeId}:${b.edge.fromPort}`,
									) ?? inner.rawByNode.get(b.origNodeId);
							}
						}
					} else {
						const hasInternalOut = new Set(
							innerEdges.filter((e) => !e.isGhost).map((e) => e.fromNode),
						);
						const leaves = innerNodes.filter((n) => !hasInternalOut.has(n.id));
						for (const leaf of leaves) {
							outRecords.push(...(inner.result.recordsByNode[leaf.id] ?? []));
							if (outRaw === undefined) {
								outRaw = inner.rawByNode.get(leaf.id);
							}
						}
					}
					if (outRecords.length > 1) {
						const seen = new Set<string>();
						outRecords = outRecords.filter((r) => {
							const k = `${r.id}|${r.title}|${r.source}`;
							if (seen.has(k)) return false;
							seen.add(k);
							return true;
						});
					}

					recordsByNode[node.id] = outRecords;
					rawByNode.set(node.id, outRaw ?? outRecords);
					modulePendingApprovals.push(...inner.result.pendingApprovals);

					const innerErr = inner.result.nodeSnapshots.find((s) => s.error);
					if (innerErr?.error) {
						const msg = `Module "${innerErr.label}": ${innerErr.error}`;
						nodeErrorMap.set(node.id, msg);
						statusUpdates.push({
							nodeId: node.id,
							status: "error",
							lastEvent: msg.slice(0, 72),
							error: msg,
						});
					} else if (outRecords.length > 0) {
						nodeErrorMap.delete(node.id);
						statusUpdates.push({
							nodeId: node.id,
							status: "streaming",
							lastEvent: `Module emitted ${outRecords.length} record${outRecords.length === 1 ? "" : "s"} (${innerNodes.length} inner nodes)`,
							metrics: { throughput: outRecords.length },
						});
						if (
							incoming.some((srcId) => activeSourceIds.has(srcId)) ||
							inner.result.refreshedAny
						) {
							activeSourceIds.add(node.id);
							for (const e of edges) {
								if (e.fromNode === node.id) pulsedEdgeIds.push(e.id);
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
			const list = collectSinkRecords(node.id);
			recordsByReader[node.id] = list;
			recordsByNode[node.id] = list;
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

		// 3d. Route into `app-portal` (Data-Wired Spatial App Portal) nodes
		const recordsByPortal: Record<string, WorldIntelItem[]> = {};
		for (const node of nodes) {
			if (node.isGhost || node.specialKind !== "app-portal") continue;
			const list = collectSinkRecords(node.id);
			recordsByPortal[node.id] = list;
			recordsByNode[node.id] = list;
		}

		// Build structured pending approval list for UI + Even G2 glasses
		const pendingApprovals: PendingApprovalItem[] = [...modulePendingApprovals];
		for (const { gateNodeId, item, at } of this.getPendingGateItems()) {
			const gn = nodeById.get(gateNodeId);
			pendingApprovals.push({
				id: `${gateNodeId}::${item.id}`,
				sourceKind: "approval-gate",
				nodeId: gateNodeId,
				nodeLabel: gn?.label ?? "Approval Gate",
				title: item.title,
				summary: item.summary.slice(0, 140),
				payloadJson: JSON.stringify(item, null, 2),
				createdAt: at,
			});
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

		// 5. Compute live per-edge record flow counts + feed Wiretap ring buffer (including injected packets!)
		const edgeCountsById: Record<string, number> = {};
		for (const edge of edges) {
			if (edge.isGhost) continue;
			const injected = this.injectedEdgeItems.get(edge.id) ?? [];
			const flow = getEdgeRecords(edge);
			const total = flow.length + injected.length;
			if (total > 0) {
				edgeCountsById[edge.id] = total;
				const sample = injected[0] ?? flow[0];
				if (sample) {
					this.recordEdgeWiretap(
						edge.id,
						edge.contract,
						sample.title,
						sample as unknown as Record<string, unknown>,
					);
				}
			}
		}

		// 6. Build rich diagnostic `NodeOutputSnapshot[]` so agents can inspect & self-heal pipelines
		const nodeSnapshots: NodeOutputSnapshot[] = [];
		for (const node of nodes) {
			if (node.isGhost) continue;
			if (
				node.specialKind !== "http-source" &&
				node.specialKind !== "stream-source" &&
				node.specialKind !== "data-transform" &&
				node.specialKind !== "diff-watcher" &&
				node.specialKind !== "merge-join" &&
				node.specialKind !== "llm-transform" &&
				node.specialKind !== "condition-router" &&
				node.specialKind !== "approval-gate" &&
				node.specialKind !== "file-watcher" &&
				node.specialKind !== "data-store" &&
				node.specialKind !== "app-portal" &&
				node.specialKind !== "module-group" &&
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

		// Consume one-shot injected wiretap packets after propagating them through the DAG
		if (!isSubgraph) {
			this.injectedEdgeItems.clear();
		}

		const result: PipelineEvaluationResult = {
			recordsByNode,
			recordsByReader,
			recordsByAudioOutput,
			recordsByHttpSink,
			recordsByPortal,
			pendingApprovals,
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
		if (!isSubgraph) {
			this.lastEvalKey = evalKey;
			this.lastEvalResult = result;
		}
		return { result, rawByNode, recordsByNodePort };
	}
}
