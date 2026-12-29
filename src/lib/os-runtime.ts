import {
	type AgentDelegationSpec,
	type AgentToolCall,
	type ConnectedMcpServerRef,
	fetchLiveGeoFeed,
	probeMcpServer,
	type ResponsesInputItem,
	runLlmAgentTurn,
} from "../server/runtime-bridge";
import {
	type AgentChatMessage,
	type AgentSpeechBubble,
	type ConstructionBeamEvent,
	type DelegationBeamEvent,
	type DirectorBeat,
	type ForecastHypothesis,
	type GeoAlert,
	type GeoEntity,
	type GhostProposal,
	type GraphEdge,
	type GraphNode,
	isPipelinePrimitiveKind,
	type NodeConfig,
	type NodeOutputSnapshot,
	type OsIncident,
	type OsMemoryEntry,
	type OsRuntimeErrorRecord,
	type PortContract,
	REGION_PRESETS,
	type RuntimeStatus,
	type ScheduledTaskSpec,
	SPECIAL_NODES,
	type SpecialNodeKind,
	shortModelName,
	type ToolTraceStep,
	toCleanSpeechText,
	type UplinkBeamEvent,
	type WorldIntelItem,
} from "./graph-ir";
import { getComponent, resolveComponentId } from "./mockup-catalog";
import { formatPostMutationVerification } from "./os-diagnostics";
import {
	buildBlueprintFromPattern,
	instantiateBlueprintSmart,
	parseWorkflowBlueprint,
} from "./workflow-blueprint";

export const BOARD_GRID_HALF = 2; // Initial minimum 5x5 control plane: [-2..2] x [-2..2]

/**
 * Computes the required dynamic control-plane half-span so the build plate
 * grows automatically whenever any node reaches an outer edge (no upper limit).
 */
export function computeBoardHalf(
	nodes: ReadonlyArray<{ grid: readonly [number, number] }>,
): number {
	let maxAbs = BOARD_GRID_HALF - 1;
	for (const n of nodes) {
		const ax = Number.isFinite(n.grid?.[0]) ? Math.abs(Math.round(n.grid[0])) : 0;
		const az = Number.isFinite(n.grid?.[1]) ? Math.abs(Math.round(n.grid[1])) : 0;
		if (ax > maxAbs) maxAbs = ax;
		if (az > maxAbs) maxAbs = az;
	}
	return Math.max(BOARD_GRID_HALF, maxAbs + 1);
}

const AIRCRAFT_SEEDS = [
	{ callsign: "ANA847", alt: 9400, speed: 465, type: "B789" },
	{ callsign: "JAL512", alt: 10600, speed: 482, type: "A359" },
	{ callsign: "UAL79", alt: 11200, speed: 495, type: "B77W" },
	{ callsign: "SIA638", alt: 8800, speed: 448, type: "B78X" },
	{ callsign: "CPA504", alt: 7600, speed: 410, type: "A333" },
	{ callsign: "KLM862", alt: 10900, speed: 478, type: "B789" },
	{ callsign: "FDX88", alt: 6200, speed: 360, type: "B77L" },
	{ callsign: "QFA25", alt: 11500, speed: 490, type: "A333" },
	{ callsign: "KAL703", alt: 5100, speed: 320, type: "B738" },
];

const VESSEL_SEEDS = [
	{ name: "NYK VESTA", speed: 16.4, kind: "Container" },
	{ name: "ONE COMMITMENT", speed: 18.1, kind: "Container" },
	{ name: "MOL TRIUMPH", speed: 14.8, kind: "Container" },
	{ name: "JCG SHIKISHIMA", speed: 21.5, kind: "Coast Guard" },
	{ name: "PACIFIC MARU", speed: 12.2, kind: "LNG Tanker" },
	{ name: "TOKYO BAY FERRY", speed: 15.0, kind: "Ro-Pax" },
	{ name: "MAERSK KYOTO", speed: 17.2, kind: "Cargo" },
];

export function getNodePorts(node: GraphNode) {
	if (node.specialKind) {
		const spec = SPECIAL_NODES[node.specialKind];
		return {
			inputs: spec.inputs,
			outputs: spec.outputs,
		};
	}
	const comp = getComponent(node.componentId);
	return {
		inputs: comp.inputs.map((p, i) => ({
			id: `in-${i}`,
			name: p.name,
			note: p.note,
			contract: inferContract(p.via, "in"),
			via: p.via,
		})),
		outputs: comp.outputs.map((p, i) => ({
			id: `out-${i}`,
			name: p.name,
			note: p.note,
			contract: inferContract(p.via, "out"),
			via: p.via,
		})),
	};
}

function inferContract(via: string[], dir: "in" | "out"): PortContract {
	if (via.includes("mcp")) return "tool_mcp";
	if (via.includes("openai"))
		return dir === "out" ? "llm_provider" : "prompt_in";
	if (via.includes("kafka") || via.includes("otlp")) return "data_stream";
	return dir === "out" ? "message_out" : "prompt_in";
}

export function createStarterNodes(): GraphNode[] {
	return [
		{
			id: "local-llm",
			componentId: "llm-inference-server",
			specialKind: "local-llm-provider",
			label: "AI Model · Responses API",
			category: "Local AI & Providers",
			grid: [-1, 0],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: {
				label: "Responses API · /v1/responses",
				lng: 4.9041,
				lat: 52.3676,
			},
			config: { ...SPECIAL_NODES["local-llm-provider"].defaultConfig },
			runtimeState: {
				status: "idle",
				metrics: { tokensPerSec: 0, latencyMs: 0 },
				lastEvent: "Scanning local models & OpenAI env…",
			},
		},
		{
			id: "architect",
			componentId: "agent-orchestrator",
			specialKind: "os-architect",
			agentPresetId: "biscuit",
			label: "Biscuit · Graph Builder",
			category: "3D Robot Agents",
			grid: [0, 0],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "EU-WEST · Amsterdam", lng: 4.9041, lat: 52.3676 },
			config: { ...SPECIAL_NODES["os-architect"].defaultConfig },
			runtimeState: {
				status: "idle",
				metrics: { throughput: 12 },
				lastEvent: "Standing by for Master OS delegation",
			},
		},
		{
			id: "warden-guard",
			componentId: "guardrails",
			agentPresetId: "warden",
			label: "Warden · Policy Guard",
			category: "3D Robot Agents",
			grid: [0, -1],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "EU-WEST · London", lng: -0.1276, lat: 51.5072 },
			config: {
				systemPrompt: "Enforce OS mutation governance and capability safety.",
			},
			runtimeState: {
				status: "idle",
				metrics: { latencyMs: 4 },
				lastEvent: "Policy boundary active",
			},
		},
		{
			id: "globe-main",
			componentId: "cdn",
			specialKind: "world-globe",
			label: "3D World Globe",
			category: "Geospatial & World",
			grid: [1, 0],
			turn: 1,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Tokyo Bay · JP", lng: 139.84, lat: 35.62 },
			config: { ...SPECIAL_NODES["world-globe"].defaultConfig },
			runtimeState: {
				status: "idle",
				metrics: { entityCount: 0 },
				lastEvent: "Click or double-click to expand Mapbox 3D",
			},
		},
	];
}

export function createStarterEdges(): GraphEdge[] {
	return [
		{
			id: "llm-to-architect",
			fromNode: "local-llm",
			fromPort: 0,
			toNode: "architect",
			toPort: 1,
			protocol: "openai",
			contract: "llm_provider",
		},
		{
			id: "architect-to-warden",
			fromNode: "architect",
			fromPort: 0,
			toNode: "warden-guard",
			toPort: 0,
			protocol: "mcp",
			contract: "os_graph_control",
		},
		{
			id: "architect-to-globe",
			fromNode: "architect",
			fromPort: 1,
			toNode: "globe-main",
			toPort: 2,
			protocol: "https",
			contract: "prompt_in",
		},
	];
}

/**
 * Finds an uncluttered empty grid cell near an optional anchor cell,
 * expanding outward indefinitely as the control plane grows.
 */
export function findSmartGridCell(
	nodes: GraphNode[],
	near?: [number, number],
): [number, number] {
	const used = new Set(nodes.map((n) => `${n.grid[0]},${n.grid[1]}`));
	const ax = Number.isFinite(near?.[0]) ? Math.round(near?.[0] ?? 0) : 0;
	const az = Number.isFinite(near?.[1]) ? Math.round(near?.[1] ?? 0) : 0;
	let half = computeBoardHalf(nodes);
	while (true) {
		const candidates: [number, number][] = [];
		for (let gx = -half; gx <= half; gx++) {
			for (let gz = -half; gz <= half; gz++) {
				if (!used.has(`${gx},${gz}`)) candidates.push([gx, gz]);
			}
		}
		if (candidates.length > 0) {
			candidates.sort(
				(a, b) =>
					Math.hypot(a[0] - ax, a[1] - az) - Math.hypot(b[0] - ax, b[1] - az),
			);
			return candidates[0];
		}
		half += 1;
	}
}

/**
 * Dead-reckoning live stream generator for ADS-B aviation and AIS marine nodes.
 * Produces smooth realistic movement with persistent [lng, lat] trails.
 */
export class LiveGeoStreamManager {
	private trackState = new Map<string, GeoEntity[]>();
	private lastOpenSkyFetch = new Map<string, number>();

	async stepStreamNode(node: GraphNode): Promise<GeoEntity[]> {
		const regionKey = node.config.regionPreset ?? "tokyo";
		const center = REGION_PRESETS[regionKey] ?? REGION_PRESETS.tokyo;

		// Optional real server-side OpenSky / custom feed polling
		if (
			node.config.streamSource === "opensky" ||
			node.config.streamSource === "custom-url"
		) {
			const last = this.lastOpenSkyFetch.get(node.id) ?? 0;
			if (Date.now() - last > 12000) {
				this.lastOpenSkyFetch.set(node.id, Date.now());
				try {
					const res = await fetchLiveGeoFeed({
						data: {
							sourceNodeId: node.id,
							streamSource: node.config.streamSource,
							streamUrl: node.config.streamUrl,
							centerLat: center.lat,
							centerLng: center.lng,
						},
					});
					if (res.ok && res.entities.length > 0) {
						const prev = new Map(
							(this.trackState.get(node.id) ?? []).map((e) => [e.id, e]),
						);
						const merged = res.entities.map((e) => {
							const old = prev.get(e.id);
							const trail = [
								...(old?.trail ?? []),
								[e.lng, e.lat] as [number, number],
							].slice(-16);
							return { ...e, trail };
						});
						this.trackState.set(node.id, merged);
						return merged;
					}
				} catch {
					// Fall back seamlessly to live regional simulation
				}
			}
		}

		// Realistic continuous dead-reckoned stream
		const isAviation = node.specialKind === "adsb-aviation-stream";
		const key = `${node.id}:${regionKey}`;
		let current = this.trackState.get(key);

		if (!current) {
			const now = Date.now();
			if (isAviation) {
				current = AIRCRAFT_SEEDS.map((seed, i) => {
					const angle = (i / AIRCRAFT_SEEDS.length) * Math.PI * 2;
					const spread = regionKey === "global" ? 36 : 1.15;
					const lat = center.lat + Math.sin(angle) * spread * 0.72;
					const lng = center.lng + Math.cos(angle) * spread;
					const heading = Math.round(((angle * 180) / Math.PI + 115) % 360);
					return {
						id: `${node.id}-${seed.callsign}`,
						sourceNodeId: node.id,
						lat,
						lng,
						altitude: seed.alt,
						heading,
						speed: seed.speed,
						category: "aircraft",
						label: seed.callsign,
						timestamp: now,
						metadata: {
							aircraftType: seed.type,
							squawk: i === 2 ? "7700" : `${2100 + i * 37}`,
							sector: center.label,
						},
						trail: [[lng, lat]],
					};
				});
			} else {
				current = VESSEL_SEEDS.map((seed, i) => {
					const angle = (i / VESSEL_SEEDS.length) * Math.PI * 2 + 0.4;
					const spread = regionKey === "global" ? 28 : 0.42;
					const lat = center.lat - 0.14 + Math.sin(angle) * spread * 0.65;
					const lng = center.lng + 0.1 + Math.cos(angle) * spread;
					const heading = Math.round(((angle * 180) / Math.PI + 80) % 360);
					return {
						id: `${node.id}-${seed.name.replace(/\s+/g, "-")}`,
						sourceNodeId: node.id,
						lat,
						lng,
						altitude: 0,
						heading,
						speed: seed.speed,
						category: "vessel",
						label: seed.name,
						timestamp: now,
						metadata: {
							vesselClass: seed.kind,
							mmsi: `43100${1200 + i * 91}`,
							sector: center.label,
						},
						trail: [[lng, lat]],
					};
				});
			}
			this.trackState.set(key, current);
			return current;
		}

		// Advance kinematics cleanly each tick
		const now = Date.now();
		const maxRadius = regionKey === "global" ? 55 : isAviation ? 1.85 : 0.78;
		const next = current.map((ent, idx) => {
			const hdg =
				((ent.heading ?? 0) + Math.sin(now * 0.0004 + idx) * 2.2 + 360) % 360;
			const rad = (hdg * Math.PI) / 180;
			const stepDeg = isAviation
				? regionKey === "global"
					? 0.55
					: 0.036
				: regionKey === "global"
					? 0.22
					: 0.012;
			let lat = ent.lat + Math.cos(rad) * stepDeg;
			let lng = ent.lng + Math.sin(rad) * stepDeg;
			let nextHdg = hdg;

			// Gently bank back into the regional sector so traffic stays lively around the target city
			if (Math.hypot(lat - center.lat, lng - center.lng) > maxRadius) {
				nextHdg =
					(Math.atan2(center.lng - lng, center.lat - lat) * 180) / Math.PI;
				if (nextHdg < 0) nextHdg += 360;
				lat = ent.lat + Math.cos((nextHdg * Math.PI) / 180) * stepDeg;
				lng = ent.lng + Math.sin((nextHdg * Math.PI) / 180) * stepDeg;
			}

			const trail = [
				...(ent.trail ?? []),
				[lng, lat] as [number, number],
			].slice(-16);
			return {
				...ent,
				lat,
				lng,
				heading: Math.round(nextHdg),
				timestamp: now,
				trail,
			};
		});

		this.trackState.set(key, next);
		return next;
	}
}

/**
 * Converts a batch of `os_*` tool calls into concrete GraphNode[] / GraphEdge[]
 * additions against the current 3D board snapshot.
 */
export function materializeAgentToolCalls(
	calls: AgentToolCall[],
	virtualNodes: GraphNode[],
	virtualEdges: GraphEdge[],
	proposerNode: GraphNode,
) {
	const spawnedNodes: GraphNode[] = [];
	const spawnedEdges: GraphEdge[] = [];
	const configUpdates: Array<{ nodeId: string; patch: Partial<NodeConfig> }> =
		[];
	const removedIds: string[] = [];
	const removedEdgeIds: string[] = [];

	calls.forEach((tc, idx) => {
		if (tc.name === "os_spawn_node") {
			const args = tc.args;
			const specialKind = args.specialKind as SpecialNodeKind | undefined;
			const spec =
				specialKind && specialKind in SPECIAL_NODES
					? SPECIAL_NODES[specialKind]
					: undefined;
			const id = String(args.id ?? `spawn-${Date.now()}-${idx}`);
			if (virtualNodes.some((n) => n.id === id)) return;

			let cell: [number, number] | null = null;
			if (
				typeof args.gridX === "number" &&
				Number.isFinite(args.gridX) &&
				typeof args.gridZ === "number" &&
				Number.isFinite(args.gridZ)
			) {
				const gx = Math.round(args.gridX);
				const gz = Math.round(args.gridZ);
				if (!virtualNodes.some((n) => n.grid[0] === gx && n.grid[1] === gz)) {
					cell = [gx, gz];
				}
			}
			if (!cell) cell = findSmartGridCell(virtualNodes, proposerNode.grid);

			const regionPreset =
				(args.regionPreset as NodeConfig["regionPreset"]) ??
				spec?.defaultConfig.regionPreset ??
				"tokyo";
			const reg = REGION_PRESETS[regionPreset] ?? REGION_PRESETS.tokyo;
			const componentId = resolveComponentId(
				String(
					args.componentId ?? spec?.fallbackComponentId ?? "agent-orchestrator",
				),
			);

			const isStream =
				specialKind === "adsb-aviation-stream" ||
				specialKind === "ais-marine-stream" ||
				(isPipelinePrimitiveKind(specialKind) && Boolean(args.url));

			const node: GraphNode = {
				id,
				componentId,
				specialKind: spec ? specialKind : undefined,
				agentPresetId: args.agentPresetId
					? String(args.agentPresetId)
					: undefined,
				label: String(args.label ?? spec?.name ?? componentId),
				category:
					spec?.category ?? (args.agentPresetId ? "3D Robot Agents" : "System"),
				grid: cell,
				turn: specialKind === "intel-reader-display" ? 0 : cell[0] > 0 ? 1 : 0,
				typeIndex: 0,
				stateIndex: 0,
				region: { label: reg.label, lat: reg.lat, lng: reg.lng },
				config: {
					...(spec?.defaultConfig ?? {}),
					regionPreset,
					focusLat: reg.lat,
					focusLng: reg.lng,
					focusLabel: reg.label,
					url: args.url ? String(args.url) : spec?.defaultConfig.url,
					httpMethod:
						args.httpMethod === "POST"
							? "POST"
							: (spec?.defaultConfig.httpMethod ?? undefined),
					httpHeadersJson: args.httpHeadersJson
						? String(args.httpHeadersJson)
						: spec?.defaultConfig.httpHeadersJson,
					httpBodyJson: args.httpBodyJson
						? String(args.httpBodyJson)
						: spec?.defaultConfig.httpBodyJson,
					parseAs:
						(args.parseAs as NodeConfig["parseAs"]) ??
						spec?.defaultConfig.parseAs,
					pollIntervalMs:
						typeof args.pollIntervalMs === "number"
							? args.pollIntervalMs
							: spec?.defaultConfig.pollIntervalMs,
					extractPath: args.extractPath
						? String(args.extractPath)
						: spec?.defaultConfig.extractPath,
					fieldMapJson: args.fieldMapJson
						? String(args.fieldMapJson)
						: spec?.defaultConfig.fieldMapJson,
					filterExpr: args.filterExpr
						? String(args.filterExpr)
						: spec?.defaultConfig.filterExpr,
					matchExpr: args.matchExpr
						? String(args.matchExpr)
						: spec?.defaultConfig.matchExpr,
					transformCode: args.transformCode
						? String(args.transformCode)
						: spec?.defaultConfig.transformCode,
					promptTemplate: args.promptTemplate
						? String(args.promptTemplate)
						: spec?.defaultConfig.promptTemplate,
					maxBatchItems:
						typeof args.maxBatchItems === "number"
							? Math.max(1, Math.min(10, Math.round(args.maxBatchItems)))
							: spec?.defaultConfig.maxBatchItems,
					dedupeKey: args.dedupeKey
						? String(args.dedupeKey)
						: spec?.defaultConfig.dedupeKey,
					maxRecords:
						typeof args.maxRecords === "number"
							? args.maxRecords
							: spec?.defaultConfig.maxRecords,
					speakTemplate: args.speakTemplate
						? String(args.speakTemplate)
						: spec?.defaultConfig.speakTemplate,
					announceMode:
						args.announceMode === "latest" || args.announceMode === "new-only"
							? args.announceMode
							: spec?.defaultConfig.announceMode,
					cooldownMs:
						typeof args.cooldownMs === "number"
							? args.cooldownMs
							: spec?.defaultConfig.cooldownMs,
					maxSpokenItems:
						typeof args.maxSpokenItems === "number"
							? args.maxSpokenItems
							: spec?.defaultConfig.maxSpokenItems,
					playChime:
						typeof args.playChime === "boolean"
							? args.playChime
							: spec?.defaultConfig.playChime,
					webhookUrl: args.webhookUrl
						? String(args.webhookUrl)
						: specialKind === "http-sink" && args.url
							? String(args.url)
							: spec?.defaultConfig.webhookUrl,
					webhookMethod:
						args.webhookMethod === "PUT" || args.webhookMethod === "PATCH"
							? args.webhookMethod
							: spec?.defaultConfig.webhookMethod,
					webhookHeadersJson: args.webhookHeadersJson
						? String(args.webhookHeadersJson)
						: spec?.defaultConfig.webhookHeadersJson,
					bodyTemplate: args.bodyTemplate
						? String(args.bodyTemplate)
						: spec?.defaultConfig.bodyTemplate,
					sendMode:
						args.sendMode === "latest" || args.sendMode === "new-only"
							? args.sendMode
							: spec?.defaultConfig.sendMode,
					maxSentItems:
						typeof args.maxSentItems === "number"
							? args.maxSentItems
							: spec?.defaultConfig.maxSentItems,
					intervalSec:
						typeof args.intervalSec === "number"
							? Math.max(10, args.intervalSec)
							: spec?.defaultConfig.intervalSec,
					enabled:
						typeof args.enabled === "boolean"
							? args.enabled
							: spec?.defaultConfig.enabled,
					payloadText: args.payloadText
						? String(args.payloadText)
						: spec?.defaultConfig.payloadText,
					triggerLabel: args.triggerLabel
						? String(args.triggerLabel)
						: spec?.defaultConfig.triggerLabel,
					allowExternalTools: true,
					canMutateGraph:
						typeof args.canMutateGraph === "boolean"
							? args.canMutateGraph
							: spec?.defaultConfig.canMutateGraph,
					streamSource:
						(args.streamSource as NodeConfig["streamSource"]) ??
						spec?.defaultConfig.streamSource,
					streamUrl: args.streamUrl
						? String(args.streamUrl)
						: spec?.defaultConfig.streamUrl,
					streamProtocol:
						args.streamProtocol === "websocket" || args.streamProtocol === "sse"
							? args.streamProtocol
							: spec?.defaultConfig.streamProtocol,
					diffKeyField: args.diffKeyField ? String(args.diffKeyField) : spec?.defaultConfig.diffKeyField,
					diffThreshold: typeof args.diffThreshold === "number" ? args.diffThreshold : spec?.defaultConfig.diffThreshold,
					diffEmitRemoved: typeof args.diffEmitRemoved === "boolean" ? args.diffEmitRemoved : spec?.defaultConfig.diffEmitRemoved,
					joinMode:
						args.joinMode === "union" || args.joinMode === "inner-join" || args.joinMode === "geo-proximity-join"
							? args.joinMode
							: spec?.defaultConfig.joinMode,
					joinKeyField: args.joinKeyField ? String(args.joinKeyField) : spec?.defaultConfig.joinKeyField,
					joinRadiusKm: typeof args.joinRadiusKm === "number" ? args.joinRadiusKm : spec?.defaultConfig.joinRadiusKm,
					watchPath: args.watchPath ? String(args.watchPath) : spec?.defaultConfig.watchPath,
					watchGlob: args.watchGlob ? String(args.watchGlob) : spec?.defaultConfig.watchGlob,
					approvalPrompt: args.approvalPrompt ? String(args.approvalPrompt) : spec?.defaultConfig.approvalPrompt,
					portalTitle: args.portalTitle ? String(args.portalTitle) : spec?.defaultConfig.portalTitle,
					portalHtml: args.portalHtml ? String(args.portalHtml) : spec?.defaultConfig.portalHtml,
					portalMode: args.portalMode === "artifact" || args.portalMode === "dashboard" ? args.portalMode : spec?.defaultConfig.portalMode,
					mcpUrl: args.mcpUrl
						? String(args.mcpUrl)
						: spec?.defaultConfig.mcpUrl,
					systemPrompt: args.systemPrompt
						? String(args.systemPrompt)
						: spec?.defaultConfig.systemPrompt,
				},
				runtimeState: {
					status: isStream ? "streaming" : "idle",
					metrics: {},
					lastEvent: `Spawned by ${proposerNode.label}`,
				},
			};

			virtualNodes.push(node);
			spawnedNodes.push(node);
		} else if (tc.name === "os_connect_nodes") {
			const fromNode = String(tc.args.sourceNodeId ?? "");
			const toNode = String(tc.args.targetNodeId ?? "");
			const fromPort = Number(tc.args.sourcePort ?? 0);
			const toPort = Number(tc.args.targetPort ?? 0);
			if (!fromNode || !toNode || fromNode === toNode) return;
			const edgeId = `${fromNode}:${fromPort}->${toNode}:${toPort}`;
			if (
				virtualEdges.some((e) => e.id === edgeId) ||
				spawnedEdges.some((e) => e.id === edgeId)
			) {
				return;
			}
			const srcNode = virtualNodes.find((n) => n.id === fromNode);
			const srcPort = srcNode
				? getNodePorts(srcNode).outputs[fromPort]
				: undefined;
			const edge: GraphEdge = {
				id: edgeId,
				fromNode,
				fromPort,
				toNode,
				toPort,
				protocol: String(tc.args.protocol ?? srcPort?.via[0] ?? "https"),
				contract: srcPort?.contract ?? "data_stream",
			};
			virtualEdges.push(edge);
			spawnedEdges.push(edge);
		} else if (tc.name === "os_update_node_config") {
			const nodeId = String(tc.args.nodeId ?? "");
			if (!nodeId) return;
			const patch: Partial<NodeConfig> = {};
			if (tc.args.regionPreset) {
				const rp = tc.args.regionPreset as NonNullable<
					NodeConfig["regionPreset"]
				>;
				const reg = REGION_PRESETS[rp];
				if (reg) {
					patch.regionPreset = rp;
					patch.focusLat = reg.lat;
					patch.focusLng = reg.lng;
					patch.focusLabel = reg.label;
				}
			}
			if (tc.args.url) patch.url = String(tc.args.url);
			if (tc.args.httpMethod) {
				patch.httpMethod = tc.args.httpMethod === "POST" ? "POST" : "GET";
			}
			if (tc.args.httpHeadersJson !== undefined) {
				patch.httpHeadersJson = String(tc.args.httpHeadersJson ?? "");
			}
			if (tc.args.httpBodyJson !== undefined) {
				patch.httpBodyJson = String(tc.args.httpBodyJson ?? "");
			}
			if (tc.args.parseAs) {
				patch.parseAs = tc.args.parseAs as NodeConfig["parseAs"];
			}
			if (typeof tc.args.pollIntervalMs === "number") {
				patch.pollIntervalMs = tc.args.pollIntervalMs;
			}
			if (tc.args.extractPath !== undefined) {
				patch.extractPath = String(tc.args.extractPath ?? "");
			}
			if (tc.args.fieldMapJson !== undefined) {
				patch.fieldMapJson = String(tc.args.fieldMapJson ?? "");
			}
			if (tc.args.filterExpr !== undefined) {
				patch.filterExpr = String(tc.args.filterExpr ?? "");
			}
			if (tc.args.matchExpr !== undefined) {
				patch.matchExpr = String(tc.args.matchExpr ?? "");
			}
			if (tc.args.transformCode !== undefined) {
				patch.transformCode = String(tc.args.transformCode ?? "");
			}
			if (tc.args.promptTemplate !== undefined) {
				patch.promptTemplate = String(tc.args.promptTemplate ?? "");
			}
			if (typeof tc.args.maxBatchItems === "number") {
				patch.maxBatchItems = Math.max(
					1,
					Math.min(10, Math.round(tc.args.maxBatchItems)),
				);
			}
			if (tc.args.dedupeKey !== undefined) {
				patch.dedupeKey = String(tc.args.dedupeKey ?? "");
			}
			if (typeof tc.args.maxRecords === "number") {
				patch.maxRecords = tc.args.maxRecords;
			}
			if (tc.args.speakTemplate !== undefined) {
				patch.speakTemplate = String(tc.args.speakTemplate ?? "");
			}
			if (
				tc.args.announceMode === "latest" ||
				tc.args.announceMode === "new-only"
			) {
				patch.announceMode = tc.args.announceMode;
			}
			if (typeof tc.args.cooldownMs === "number") {
				patch.cooldownMs = tc.args.cooldownMs;
			}
			if (typeof tc.args.maxSpokenItems === "number") {
				patch.maxSpokenItems = tc.args.maxSpokenItems;
			}
			if (typeof tc.args.playChime === "boolean") {
				patch.playChime = tc.args.playChime;
			}
			if (tc.args.webhookUrl !== undefined) {
				patch.webhookUrl = String(tc.args.webhookUrl ?? "");
			}
			if (
				tc.args.webhookMethod === "POST" ||
				tc.args.webhookMethod === "PUT" ||
				tc.args.webhookMethod === "PATCH"
			) {
				patch.webhookMethod = tc.args.webhookMethod;
			}
			if (tc.args.webhookHeadersJson !== undefined) {
				patch.webhookHeadersJson = String(tc.args.webhookHeadersJson ?? "");
			}
			if (tc.args.bodyTemplate !== undefined) {
				patch.bodyTemplate = String(tc.args.bodyTemplate ?? "");
			}
			if (
				tc.args.sendMode === "latest" ||
				tc.args.sendMode === "new-only"
			) {
				patch.sendMode = tc.args.sendMode;
			}
			if (typeof tc.args.maxSentItems === "number") {
				patch.maxSentItems = tc.args.maxSentItems;
			}
			if (typeof tc.args.intervalSec === "number") {
				patch.intervalSec = Math.max(10, tc.args.intervalSec);
			}
			if (typeof tc.args.enabled === "boolean") {
				patch.enabled = tc.args.enabled;
			}
			if (tc.args.payloadText !== undefined) {
				patch.payloadText = String(tc.args.payloadText ?? "");
			}
			if (tc.args.triggerLabel !== undefined) {
				patch.triggerLabel = String(tc.args.triggerLabel ?? "");
			}
			if (tc.args.systemPrompt)
				patch.systemPrompt = String(tc.args.systemPrompt);
			if (tc.args.model) patch.model = String(tc.args.model);
			if (tc.args.baseUrl) patch.baseUrl = String(tc.args.baseUrl);
			if (tc.args.streamSource) {
				patch.streamSource = tc.args.streamSource as NodeConfig["streamSource"];
			}
			if (tc.args.streamUrl) patch.streamUrl = String(tc.args.streamUrl);
			if (tc.args.mcpUrl) patch.mcpUrl = String(tc.args.mcpUrl);
			if (typeof tc.args.canMutateGraph === "boolean") {
				patch.canMutateGraph = tc.args.canMutateGraph;
			}
			configUpdates.push({ nodeId, patch });
		} else if (tc.name === "os_remove_node") {
			const nodeId = String(tc.args.nodeId ?? "");
			if (nodeId) {
				removedIds.push(nodeId);
				const idxV = virtualNodes.findIndex((n) => n.id === nodeId);
				if (idxV >= 0) virtualNodes.splice(idxV, 1);
			}
		} else if (tc.name === "os_disconnect_edge") {
			const edgeId = String(tc.args.edgeId ?? "");
			if (edgeId) {
				removedEdgeIds.push(edgeId);
				const idxE = virtualEdges.findIndex((e) => e.id === edgeId);
				if (idxE >= 0) virtualEdges.splice(idxE, 1);
			}
		} else if (tc.name === "os_apply_blueprint") {
			const rawCustom = tc.args.blueprintJson;
			const bp =
				rawCustom !== undefined && String(rawCustom).trim() !== ""
					? parseWorkflowBlueprint(
							typeof rawCustom === "string"
								? rawCustom
								: JSON.stringify(rawCustom),
						)
					: buildBlueprintFromPattern({
							patternId: String(tc.args.patternId ?? ""),
							prefix: tc.args.prefix ? String(tc.args.prefix) : undefined,
							labelPrefix: tc.args.labelPrefix
								? String(tc.args.labelPrefix)
								: undefined,
							url: tc.args.url ? String(tc.args.url) : undefined,
							extractPath: tc.args.extractPath
								? String(tc.args.extractPath)
								: undefined,
							fieldMapJson: tc.args.fieldMapJson
								? String(tc.args.fieldMapJson)
								: undefined,
							matchExpr: tc.args.matchExpr
								? String(tc.args.matchExpr)
								: undefined,
							webhookUrl: tc.args.webhookUrl
								? String(tc.args.webhookUrl)
								: undefined,
							speakTemplate: tc.args.speakTemplate
								? String(tc.args.speakTemplate)
								: undefined,
							promptTemplate: tc.args.promptTemplate
								? String(tc.args.promptTemplate)
								: undefined,
							maxBatchItems:
								typeof tc.args.maxBatchItems === "number"
									? tc.args.maxBatchItems
									: undefined,
							intervalSec:
								typeof tc.args.intervalSec === "number"
									? tc.args.intervalSec
									: undefined,
						});
			if (bp) {
				const placed = instantiateBlueprintSmart(bp, virtualNodes, virtualEdges, {
					reuseExistingDisplay: Boolean(tc.args.reuseExistingDisplay),
					connectToGlobe: Boolean(tc.args.connectToGlobe),
					idSuffix:
						typeof tc.args.idSuffix === "string" ? tc.args.idSuffix : undefined,
				});
				virtualNodes.push(...placed.nodes);
				virtualEdges.push(...placed.edges);
				spawnedNodes.push(...placed.nodes);
				spawnedEdges.push(...placed.edges);
			}
		}
	});

	return {
		spawnedNodes,
		spawnedEdges,
		configUpdates,
		removedIds,
		removedEdgeIds,
	};
}

export interface ExecuteAgentDirectiveCallbacks {
	getNodes: () => GraphNode[];
	getEdges: () => GraphEdge[];
	getHistory?: (nodeId: string) => AgentChatMessage[];
	getLiveTelemetry?: () => { entities: GeoEntity[]; alerts: GeoAlert[] };
	getPipelineOutputs?: () => NodeOutputSnapshot[];
	getIncidents?: () => OsIncident[];
	getRuntimeErrors?: () => OsRuntimeErrorRecord[];
	getMemories?: () => OsMemoryEntry[];
	getForecasts?: () => ForecastHypothesis[];
	onVerifyAfterMutation?: (mutatedNodeIds: string[]) => Promise<{
		snapshots: NodeOutputSnapshot[];
		incidents: OsIncident[];
	}>;
	onRecordRuntimeError?: (err: OsRuntimeErrorRecord) => void;
	allowDemoFallback?: () => boolean;
	governanceMode: () => "autonomous" | "approval";
	setNodeStatus: (
		nodeId: string,
		status: RuntimeStatus,
		lastEvent?: string,
	) => void;
	onCommitMutation: (
		newNodes: GraphNode[],
		newEdges: GraphEdge[],
		configUpdates: Array<{ nodeId: string; patch: Partial<NodeConfig> }>,
		removedNodeIds: string[],
		removedEdgeIds: string[],
		proposerNodeId: string,
	) => void;
	onProposeGhost: (proposal: GhostProposal) => void;
	onEmitAlerts?: (alerts: GeoAlert[]) => void;
	onPublishIntel?: (items: WorldIntelItem[]) => void;
	onScheduleTasks?: (tasks: ScheduledTaskSpec[]) => void;
	onSaveMemories?: (entries: OsMemoryEntry[]) => void;
	onUpdateForecasts?: (forecasts: ForecastHypothesis[]) => void;
	onDelegateTasks?: (
		fromNodeId: string,
		delegations: AgentDelegationSpec[],
		beams: DelegationBeamEvent[],
	) => void;
	onConveneCouncil?: (topic: string, roles: string[]) => void;
	onRecordMemoryRecall?: (query: string) => void;
	shouldPreempt?: () => boolean;
	isUserInitiated?: () => boolean;
	onPulseEdge: (edgeId: string) => void;
	onBeam: (beam: ConstructionBeamEvent) => void;
	onUplink?: (uplink: UplinkBeamEvent) => void;
	onSpeech?: (bubble: AgentSpeechBubble | null) => void;
	onDirectorBeat?: (beat: DirectorBeat) => void;
	onCelebrate?: (nodeId: string) => void;
	onLog: (text: string) => void;
}

export interface AgentDirectiveResult {
	liveModel: boolean;
	reply: string;
	providerUsed: string;
	wireProtocol:
		| "openai-responses"
		| "chat-completions"
		| "offline-demo"
		| "error";
	endpointUsed: string;
	mutationCount: number;
	turns: number;
	totalTokens: number;
	trace: ToolTraceStep[];
	connectionError?: string;
}

/**
 * Resolves the AI Model Provider node feeding a given agent via 3D wiring,
 * falling back to the primary LLM Provider node on the board if unwired.
 */
export function resolveConnectedProvider(
	agentId: string,
	nodes: GraphNode[],
	edges: GraphEdge[],
): {
	providerNode: GraphNode | undefined;
	providerEdge: GraphEdge | undefined;
	directlyWired: boolean;
} {
	const providerEdge = edges.find(
		(e) =>
			e.toNode === agentId &&
			(e.contract === "llm_provider" || e.protocol === "openai"),
	);
	if (providerEdge) {
		const wired = nodes.find((n) => n.id === providerEdge.fromNode);
		if (wired)
			return { providerNode: wired, providerEdge, directlyWired: true };
	}
	const fallback = nodes.find(
		(n) =>
			n.specialKind === "local-llm-provider" ||
			n.componentId === "llm-inference-server",
	);
	return {
		providerNode: fallback,
		providerEdge: undefined,
		directlyWired: false,
	};
}

/**
 * Collects every MCP Tool Server / Local Agent Bridge node wired into an agent.
 */
export function resolveConnectedMcpNodes(
	agentId: string,
	nodes: GraphNode[],
	edges: GraphEdge[],
): Array<{ node: GraphNode; edge: GraphEdge }> {
	const results: Array<{ node: GraphNode; edge: GraphEdge }> = [];
	const seen = new Set<string>();
	for (const e of edges) {
		if (e.toNode !== agentId && e.fromNode !== agentId) continue;
		const otherId = e.toNode === agentId ? e.fromNode : e.toNode;
		if (seen.has(otherId)) continue;
		const other = nodes.find((n) => n.id === otherId);
		if (
			other &&
			(other.specialKind === "local-agent-bridge" ||
				other.componentId === "tool-server" ||
				e.contract === "tool_mcp") &&
			other.config.mcpUrl
		) {
			seen.add(otherId);
			results.push({ node: other, edge: e });
		}
	}
	return results;
}

/**
 * Runs an Agent node (including the OS Architect) through the Nitro backend's
 * OpenAI Responses API multi-turn tool loop, wiring connected Model Providers,
 * live MCP tool servers, external HTTP/web/shell tools, live telemetry, and
 * self-modifying observatory_os graph tools.
 */
export async function executeAgentDirective(
	agentNodeId: string,
	prompt: string,
	cb: ExecuteAgentDirectiveCallbacks,
): Promise<AgentDirectiveResult> {
	const nodes = cb.getNodes();
	const edges = cb.getEdges();
	const agent = nodes.find((n) => n.id === agentNodeId);
	if (!agent) {
		return {
			liveModel: false,
			reply: "Agent node not found.",
			providerUsed: "none",
			wireProtocol: "error",
			endpointUsed: "",
			mutationCount: 0,
			turns: 0,
			totalTokens: 0,
			trace: [],
		};
	}

	const { providerNode, providerEdge } = resolveConnectedProvider(
		agent.id,
		nodes,
		edges,
	);
	const mcpPairs = resolveConnectedMcpNodes(agent.id, nodes, edges);

	cb.setNodeStatus(
		agent.id,
		"thinking",
		`Responses API: ${prompt.slice(0, 44)}…`,
	);
	if (providerNode) {
		cb.setNodeStatus(
			providerNode.id,
			"streaming",
			`POST /responses (${providerNode.config.model ?? "model"})…`,
		);
	}
	if (providerEdge) cb.onPulseEdge(providerEdge.id);

	// Ensure connected MCP tool servers have fresh tool schemas before calling the model
	const connectedMcpServers: ConnectedMcpServerRef[] = [];
	for (const { node: mcpNode, edge: mcpEdge } of mcpPairs) {
		const url = mcpNode.config.mcpUrl;
		if (!url) continue;
		let schemas = mcpNode.config.discoveredToolSchemas ?? [];
		if (schemas.length === 0) {
			cb.setNodeStatus(mcpNode.id, "retrieving", "Discovering MCP tools…");
			const probed = await probeMcpServer({ data: { url } });
			if (probed.online && probed.toolSchemas.length > 0) {
				schemas = probed.toolSchemas;
				cb.setNodeStatus(
					mcpNode.id,
					"idle",
					`${schemas.length} MCP tools live`,
				);
			} else {
				cb.setNodeStatus(mcpNode.id, "idle", "MCP endpoint unreachable");
			}
		}
		if (schemas.length > 0) {
			cb.onPulseEdge(mcpEdge.id);
			connectedMcpServers.push({
				nodeId: mcpNode.id,
				label: mcpNode.label,
				url,
				tools: schemas,
			});
		}
	}

	const allowGraphTools = Boolean(
		agent.config.canMutateGraph === true ||
			agent.specialKind === "os-architect" ||
			(agent.agentPresetId === "biscuit" &&
				agent.config.canMutateGraph !== false),
	);
	const allowExternalTools = agent.config.allowExternalTools !== false;
	const allowLocalShell = Boolean(agent.config.allowLocalShell);
	const priorMessages = (cb.getHistory?.(agent.id) ?? []).map((m) => ({
		role: m.role,
		content: m.text,
	}));
	const liveTelemetry = cb.getLiveTelemetry?.() ?? { entities: [], alerts: [] };
	const modelLabel = shortModelName(providerNode?.config.model ?? "qwen2.5:7b");

	// Mutable working graph mirror across live turns so each turn sees nodes spawned in prior turns
	const virtualNodes = [...nodes];
	const virtualEdges = [...edges];
	const pendingGhostNodes: GraphNode[] = [];
	const pendingGhostEdges: GraphEdge[] = [];
	const allTrace: ToolTraceStep[] = [];
	let totalMutations = 0;
	let totalTokens = 0;
	let totalTurns = 0;
	let finalReply = "";
	let lastLiveModel = false;
	let lastProviderUsed = `${providerNode?.config.providerKind ?? "ollama"}:${providerNode?.config.model ?? "model"}`;
	let lastWireProtocol: AgentDirectiveResult["wireProtocol"] =
		"openai-responses";
	let lastEndpointUsed = "";
	let lastConnectionError: string | undefined;

	const convertMutations = (calls: AgentToolCall[]) =>
		materializeAgentToolCalls(calls, virtualNodes, virtualEdges, agent);

	const MAX_STEPS = 30;
	let inputItems: ResponsesInputItem[] | undefined;
	let autoRepairRounds = 0;
	let consecutiveFailStreak = 0;
	let lastFailSignature = "";
	let stallNudgesIssued = 0;

	for (let step = 1; step <= MAX_STEPS; step++) {
		if (step > 1 && cb.shouldPreempt?.()) {
			cb.onLog("Yielded background idle cycle to incoming operator goal.");
			break;
		}
		totalTurns = step;
		const thinkHeadline =
			step === 1
				? `Thinking with ${modelLabel}…`
				: `Turn ${step} · Planning next move…`;
		cb.setNodeStatus(agent.id, "thinking", thinkHeadline);
		if (providerNode) {
			cb.setNodeStatus(
				providerNode.id,
				"streaming",
				`Turn ${step} · /v1/responses`,
			);
		}
		if (providerEdge) cb.onPulseEdge(providerEdge.id);
		cb.onDirectorBeat?.({
			kind: "thinking",
			agentId: agent.id,
			agentLabel: agent.label,
			providerId: providerNode?.id,
			turn: step,
			headline: thinkHeadline,
			detail: prompt.slice(0, 88),
		});
		cb.onSpeech?.({
			nodeId: agent.id,
			agentLabel: agent.label,
			headline: thinkHeadline,
			body: step === 1 ? prompt.slice(0, 96) : undefined,
			kind: "thinking",
			turns: step,
			toolCount: allTrace.length,
			mutationCount: totalMutations,
			updatedAt: Date.now(),
		});

		const response = await runLlmAgentTurn({
			data: {
				agentNodeId: agent.id,
				agentLabel: agent.label,
				prompt,
				systemPrompt: agent.config.systemPrompt,
				history: step === 1 ? priorMessages : undefined,
				stepMode: true,
				stepTurn: step,
				userInitiated: cb.isUserInitiated ? cb.isUserInitiated() : true,
				inputItems,
				providerKind: providerNode?.config.providerKind ?? "ollama",
				apiSchema: providerNode?.config.apiSchema ?? "openai-responses",
				baseUrl: providerNode?.config.baseUrl ?? "http://localhost:11434/v1",
				model: providerNode?.config.model ?? "qwen2.5:7b",
				apiKey: providerNode?.config.apiKey,
				apiKeyEnvVar: providerNode?.config.apiKeyEnvVar,
				reasoningEffort: providerNode?.config.reasoningEffort,
				allowGraphTools,
				allowExternalTools,
				allowLocalShell,
				allowDemoFallback:
					step === 1 ? (cb.allowDemoFallback?.() ?? false) : false,
				connectedMcpServers,
				liveTelemetry,
				livePipelineOutputs: cb.getPipelineOutputs?.() ?? [],
				activeIncidents: cb.getIncidents?.() ?? [],
				runtimeErrors: cb.getRuntimeErrors?.() ?? [],
				osMemories: cb.getMemories?.() ?? [],
				osForecasts: cb.getForecasts?.() ?? [],
				graphSnapshot: {
					nodes: virtualNodes.map((n) => ({
						id: n.id,
						label: n.label,
						componentId: n.componentId,
						specialKind: n.specialKind,
						agentPresetId: n.agentPresetId,
						grid: n.grid,
						status: n.runtimeState.status,
						regionPreset: n.config.regionPreset,
						model: n.config.model,
						baseUrl: n.config.baseUrl,
						url: n.config.url,
						error: n.runtimeState.error,
						lastEvent: n.runtimeState.lastEvent,
						config: (() => {
							const c = n.config as Record<string, unknown>;
							const safe: Record<string, unknown> = {};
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
								if (c[key] !== undefined && c[key] !== "") safe[key] = c[key];
							}
							return safe;
						})(),
					})),
					edges: virtualEdges.map((e) => ({
						id: e.id,
						fromNode: e.fromNode,
						fromPort: e.fromPort,
						toNode: e.toNode,
						toPort: e.toPort,
						protocol: e.protocol,
						contract: e.contract,
					})),
				},
			},
		});

		lastLiveModel = response.liveModel;
		lastProviderUsed = response.providerUsed;
		lastWireProtocol = response.wireProtocol;
		lastEndpointUsed = response.endpointUsed;
		lastConnectionError = response.connectionError;
		totalTokens += response.totalTokens;
		allTrace.push(...response.trace);
		if (response.reply) finalReply = response.reply;

		if (providerNode) {
			cb.setNodeStatus(
				providerNode.id,
				response.liveModel ? "idle" : "error",
				response.liveModel
					? `${response.wireProtocol} · T${step} · ${response.latencyMs}ms`
					: (response.connectionError ?? "Unreachable").slice(0, 72),
			);
		}

		// 1. Live 3D Visuals for External Tools (skyward uplink spire + radar pulse!)
		const extTools = response.trace.filter((t) => t.category === "external");
		if (extTools.length > 0) {
			const label = extTools
				.map((t) =>
					t.name === "ext_web_search"
						? "DuckDuckGo Search"
						: t.name === "ext_browse_page"
							? "Web Browser"
							: t.name === "ext_http_fetch"
								? "API Probe"
								: "Host Shell",
				)
				.join(" · ");
			cb.setNodeStatus(agent.id, "tool_calling", label);
			cb.onUplink?.({
				id: `uplink-${Date.now()}-${step}`,
				nodeId: agent.id,
				color: "#38BDF8",
				label,
				createdAt: Date.now(),
			});
			cb.onDirectorBeat?.({
				kind: "external_uplink",
				agentId: agent.id,
				agentLabel: agent.label,
				turn: step,
				headline: `External Uplink · ${label}`,
				detail: extTools[0]?.argsJson,
			});
			cb.onSpeech?.({
				nodeId: agent.id,
				agentLabel: agent.label,
				headline: `External Uplink · ${label}`,
				kind: "uplink",
				liveModel: response.liveModel,
				wireProtocol: response.wireProtocol,
				turns: step,
				toolCount: allTrace.length,
				mutationCount: totalMutations,
				updatedAt: Date.now(),
			});
		}

		// 2. Live 3D Visuals for MCP Tool Invocations
		const mcpTools = response.trace.filter((t) => t.category === "mcp");
		if (mcpTools.length > 0) {
			for (const { edge } of mcpPairs) cb.onPulseEdge(edge.id);
			cb.onDirectorBeat?.({
				kind: "mcp_call",
				agentId: agent.id,
				agentLabel: agent.label,
				turn: step,
				headline: `MCP · ${mcpTools.map((m) => m.name).join(", ")}`,
			});
		}

		// 3. Live Alerts, World Intel, Long-Term Memories, Self-Scheduled Tasks & Peer Delegations
		if (response.emittedAlerts.length > 0) {
			cb.onEmitAlerts?.(response.emittedAlerts);
		}
		if (response.publishedIntel.length > 0) {
			cb.onPublishIntel?.(response.publishedIntel);
		}
		if (response.savedMemories.length > 0) {
			cb.onSaveMemories?.(response.savedMemories);
		}
		if (response.updatedForecasts && response.updatedForecasts.length > 0) {
			cb.onUpdateForecasts?.(response.updatedForecasts);
		}
		if (response.scheduledTasks.length > 0) {
			cb.onScheduleTasks?.(response.scheduledTasks);
		}
		if (response.delegations.length > 0) {
			const beams: DelegationBeamEvent[] = response.delegations.map((d, i) => ({
				id: `del-${Date.now()}-${i}`,
				fromNodeId: agent.id,
				toNodeId: d.toNodeId,
				label: d.title,
				createdAt: Date.now(),
			}));
			cb.onDelegateTasks?.(agent.id, response.delegations, beams);
		}

		// Record failed tool calls into OS Kernel diagnostics bus
		for (const tr of response.trace) {
			if (!tr.ok) {
				cb.onRecordRuntimeError?.({
					id: `tool-err-${Date.now()}-${tr.callId}`,
					source: "tool",
					message: `${tr.name} failed: ${tr.outputPreview.slice(0, 140)}`,
					detail: `Args: ${tr.argsJson.slice(0, 160)}`,
					nodeId: agent.id,
					timestamp: Date.now(),
				});
			}
		}

		// 4. Live 3D Construction of OS Graph Mutations RIGHT ON THIS TURN!
		let mutatedNodeIdsThisTurn: string[] = [];
		let committedMutationsThisTurn = false;
		let spawnDelayMs = 0;

		if (response.toolCalls.length > 0) {
			for (const tc of response.toolCalls) {
				if (tc.name === "os_convene_council") {
					const topic = String(tc.args?.topic ?? "").trim();
					const roles = Array.isArray(tc.args?.roles)
						? tc.args.roles.map(String)
						: ["Architect", "Risk Critic", "Researcher"];
					if (topic) cb.onConveneCouncil?.(topic, roles);
				}
			}
			const delta = convertMutations(response.toolCalls);
			const stepMutCount =
				delta.spawnedNodes.length +
				delta.spawnedEdges.length +
				delta.configUpdates.length +
				delta.removedIds.length +
				delta.removedEdgeIds.length;
			totalMutations += stepMutCount;

			if (cb.governanceMode() === "approval") {
				pendingGhostNodes.push(...delta.spawnedNodes);
				pendingGhostEdges.push(...delta.spawnedEdges);
			} else if (stepMutCount > 0) {
				committedMutationsThisTurn = true;
				spawnDelayMs = delta.spawnedNodes.length * 220 + 220;
				const touched = new Set<string>();
				for (const n of delta.spawnedNodes) touched.add(n.id);
				for (const u of delta.configUpdates) {
					touched.add(u.nodeId);
					const vn = virtualNodes.find((x) => x.id === u.nodeId);
					if (vn) vn.config = { ...vn.config, ...u.patch };
				}
				for (const e of delta.spawnedEdges) {
					touched.add(e.fromNode);
					touched.add(e.toNode);
				}
				mutatedNodeIdsThisTurn = [...touched];

				const buildLabel =
					delta.spawnedNodes.length > 0
						? `Building ${delta.spawnedNodes.map((n) => n.label).join(", ")}`
						: delta.spawnedEdges.length > 0
							? `Wiring ${delta.spawnedEdges.length} 3D cable${delta.spawnedEdges.length === 1 ? "" : "s"}`
							: delta.configUpdates.length > 0
								? `Updating ${delta.configUpdates.length} node config${delta.configUpdates.length === 1 ? "" : "s"}`
								: "Updating 3D topology";
				cb.setNodeStatus(agent.id, "mutating_graph", buildLabel);
				for (const n of delta.spawnedNodes) {
					cb.onBeam({
						id: `beam-${n.id}-${Date.now()}`,
						fromNodeId: agent.id,
						targetGrid: n.grid,
						color: "#FF7A45",
						createdAt: Date.now(),
					});
				}
				for (const u of delta.configUpdates) {
					const targetNode = virtualNodes.find((x) => x.id === u.nodeId);
					if (targetNode) {
						cb.onBeam({
							id: `beam-fix-${u.nodeId}-${Date.now()}`,
							fromNodeId: agent.id,
							targetGrid: targetNode.grid,
							color: "#38BDF8",
							createdAt: Date.now(),
						});
					}
				}
				cb.onDirectorBeat?.({
					kind: "building",
					agentId: agent.id,
					agentLabel: agent.label,
					targetGrid: delta.spawnedNodes[0]?.grid,
					turn: step,
					headline: buildLabel,
				});
				cb.onSpeech?.({
					nodeId: agent.id,
					agentLabel: agent.label,
					headline: buildLabel,
					kind: "building",
					liveModel: response.liveModel,
					wireProtocol: response.wireProtocol,
					turns: step,
					toolCount: allTrace.length,
					mutationCount: totalMutations,
					updatedAt: Date.now(),
				});
				cb.onCommitMutation(
					delta.spawnedNodes,
					delta.spawnedEdges,
					delta.configUpdates,
					delta.removedIds,
					delta.removedEdgeIds,
					agent.id,
				);
			}
		}

		// 5. CLOSED-LOOP KERNEL VERIFICATION: Execute newly built/edited nodes live
		//    and feed real errors/outputs straight into the next turn!
		let nextItems = response.nextInputItems
			? [...response.nextInputItems]
			: undefined;
		let forceRepairContinue = false;

		if (
			committedMutationsThisTurn &&
			cb.onVerifyAfterMutation &&
			response.liveModel &&
			response.wireProtocol !== "error"
		) {
			await new Promise((r) => window.setTimeout(r, spawnDelayMs));
			try {
				const verifyRes = await cb.onVerifyAfterMutation(
					mutatedNodeIdsThisTurn,
				);
				// Refresh virtualNodes status/error from live board after execution
				const liveNow = cb.getNodes();
				for (const vn of virtualNodes) {
					const fresh = liveNow.find((n) => n.id === vn.id);
					if (fresh) {
						vn.runtimeState = { ...fresh.runtimeState };
						vn.config = { ...fresh.config };
					}
				}
				const report = formatPostMutationVerification({
					turn: step,
					mutatedNodeIds: mutatedNodeIdsThisTurn,
					snapshots: verifyRes.snapshots,
					incidents: verifyRes.incidents,
				});

				if (report.hasFault) {
					cb.onLog(
						`[Kernel Diagnostics] Fault detected after Turn ${step} — routing live error telemetry back to ${agent.label} for self-repair.`,
					);
					if (!nextItems) {
						nextItems = [
							...(inputItems ?? [
								{ type: "message", role: "user", content: prompt },
							]),
							...(finalReply
								? [
										{
											type: "message" as const,
											role: "assistant" as const,
											content: finalReply,
										},
									]
								: []),
						];
					}
					nextItems.push({
						type: "message",
						role: "user",
						content: report.message,
					});
					if (response.done && autoRepairRounds < 2 && step < MAX_STEPS) {
						autoRepairRounds += 1;
						forceRepairContinue = true;
					}
				} else if (nextItems && !response.done) {
					nextItems.push({
						type: "message",
						role: "user",
						content: report.message,
					});
				}
			} catch {
				// Non-fatal verification error
			}
		}

		// Break if model finished (unless closed-loop verification triggered a live self-repair round)
		if (
			(response.done && !forceRepairContinue) ||
			!nextItems ||
			!response.liveModel ||
			response.wireProtocol === "error"
		) {
			break;
		}

		// Progress-aware stall detection on repeated identical failing tool traces
		const turnTraces = response.trace;
		if (turnTraces.length > 0 && turnTraces.every((t) => !t.ok)) {
			const sig = turnTraces
				.map((t) => `${t.name}:${t.argsJson.slice(0, 120)}`)
				.join("|");
			if (sig === lastFailSignature) {
				consecutiveFailStreak += 1;
			} else {
				lastFailSignature = sig;
				consecutiveFailStreak = 1;
			}
			if (consecutiveFailStreak >= 2) {
				if (stallNudgesIssued >= 1) {
					cb.onLog(
						`[Stall Guard] Stopping directive after repeated identical failing tool calls (${turnTraces[0]?.name}).`,
					);
					break;
				}
				stallNudgesIssued += 1;
				nextItems.push({
					type: "message",
					role: "user",
					content: `[Supervisor Nudge] Tool call '${turnTraces[0]?.name}' failed repeatedly with identical arguments. Change approach or summarize current findings instead of repeating the failing call.`,
				});
			}
		} else if (turnTraces.some((t) => t.ok) || committedMutationsThisTurn) {
			consecutiveFailStreak = 0;
			lastFailSignature = "";
		}

		inputItems = nextItems;
		// Brief cinematic beat between turns so users see each action land cleanly on stage
		if (!committedMutationsThisTurn) {
			await new Promise((r) => window.setTimeout(r, 320));
		}
	}

	// Stage Warden Ghost Blueprint if in approval mode
	if (
		cb.governanceMode() === "approval" &&
		(pendingGhostNodes.length > 0 || pendingGhostEdges.length > 0)
	) {
		cb.setNodeStatus(
			agent.id,
			"awaiting_approval",
			`Proposed ${pendingGhostNodes.length} nodes & ${pendingGhostEdges.length} links`,
		);
		cb.onProposeGhost({
			id: `proposal-${Date.now()}`,
			proposerNodeId: agent.id,
			proposerLabel: agent.label,
			summary: toCleanSpeechText(finalReply, 200),
			nodes: pendingGhostNodes.map((n) => ({ ...n, isGhost: true })),
			edges: pendingGhostEdges.map((e) => ({ ...e, isGhost: true })),
			createdAt: Date.now(),
		});
		cb.onLog(
			`[Warden Governance] ${agent.label} staged a 3D Ghost Blueprint (${pendingGhostNodes.length} nodes, ${pendingGhostEdges.length} links).`,
		);
	} else if (lastWireProtocol === "error") {
		cb.setNodeStatus(agent.id, "error", finalReply.slice(0, 72));
		cb.onDirectorBeat?.({
			kind: "error",
			agentId: agent.id,
			agentLabel: agent.label,
			turn: totalTurns,
			headline: "Model unreachable",
			detail: lastConnectionError,
		});
		cb.onSpeech?.({
			nodeId: agent.id,
			agentLabel: agent.label,
			headline: "Model unreachable",
			body: toCleanSpeechText(finalReply, 180),
			kind: "error",
			liveModel: false,
			wireProtocol: "error",
			turns: totalTurns,
			toolCount: allTrace.length,
			mutationCount: totalMutations,
			updatedAt: Date.now(),
		});
	} else {
		cb.onCelebrate?.(agent.id);
		cb.onDirectorBeat?.({
			kind: "complete",
			agentId: agent.id,
			agentLabel: agent.label,
			turn: totalTurns,
			headline:
				totalMutations > 0
					? `Built ${totalMutations} OS update${totalMutations === 1 ? "" : "s"} in ${totalTurns} turn${totalTurns === 1 ? "" : "s"}`
					: `Completed in ${totalTurns} turn${totalTurns === 1 ? "" : "s"}`,
			detail: toCleanSpeechText(finalReply, 160),
		});
		cb.onSpeech?.({
			nodeId: agent.id,
			agentLabel: agent.label,
			headline:
				totalMutations > 0
					? `${lastLiveModel ? "LIVE" : "DEMO"} · Built ${totalMutations} OS updates`
					: `${lastLiveModel ? "LIVE" : "DEMO"} · ${shortModelName(lastProviderUsed.split(":").pop())}`,
			body: toCleanSpeechText(finalReply, 240),
			kind: "speech",
			liveModel: lastLiveModel,
			wireProtocol: lastWireProtocol,
			turns: totalTurns,
			toolCount: allTrace.length,
			mutationCount: totalMutations,
			updatedAt: Date.now(),
		});
		window.setTimeout(() => {
			cb.setNodeStatus(agent.id, "idle", toCleanSpeechText(finalReply, 72));
		}, 1000);
	}

	return {
		liveModel: lastLiveModel,
		reply: finalReply,
		providerUsed: lastProviderUsed,
		wireProtocol: lastWireProtocol,
		endpointUsed: lastEndpointUsed,
		mutationCount: totalMutations,
		turns: totalTurns,
		totalTokens,
		trace: allTrace,
		connectionError: lastConnectionError,
	};
}

export function deriveAlertsFromEntities(
	scoutNode: GraphNode,
	entities: GeoEntity[],
): GeoAlert[] {
	const alerts: GeoAlert[] = [];
	for (const e of entities) {
		if (e.metadata?.squawk === "7700") {
			alerts.push({
				id: `alert-${e.id}`,
				sourceNodeId: scoutNode.id,
				entityId: e.id,
				lat: e.lat,
				lng: e.lng,
				severity: "crit",
				title: `Squawk 7700 · ${e.label}`,
				detail: `Emergency transponder squawk detected at ${Math.round(e.altitude ?? 0)}m, heading ${e.heading ?? 0}°.`,
				timestamp: Date.now(),
			});
		} else if (e.category === "vessel" && (e.speed ?? 0) > 20) {
			alerts.push({
				id: `alert-${e.id}`,
				sourceNodeId: scoutNode.id,
				entityId: e.id,
				lat: e.lat,
				lng: e.lng,
				severity: "warn",
				title: `High-Speed Intercept · ${e.label}`,
				detail: `Coast Guard vessel moving at ${(e.speed ?? 0).toFixed(1)} kt on course ${e.heading ?? 0}°.`,
				timestamp: Date.now(),
			});
		}
	}
	return alerts;
}
