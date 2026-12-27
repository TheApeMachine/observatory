import type { GraphEdge, GraphNode } from "./graph-ir";

function findFreeCell(
	nodes: GraphNode[],
	near?: [number, number],
): [number, number] {
	const used = new Set(nodes.map((n) => `${n.grid[0]},${n.grid[1]}`));
	const ax = Number.isFinite(near?.[0]) ? Math.round(near?.[0] ?? 0) : 0;
	const az = Number.isFinite(near?.[1]) ? Math.round(near?.[1] ?? 0) : 0;
	let maxAbs = 1;
	for (const n of nodes) {
		maxAbs = Math.max(maxAbs, Math.abs(n.grid[0]), Math.abs(n.grid[1]));
	}
	let half = Math.max(2, maxAbs + 1);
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
 * Portable reusable pipeline blueprint format.
 * Captures a subgraph of generic pipeline nodes (cron-trigger, http-source,
 * data-transform, condition-router, data-store, intel-reader-display,
 * audio-output, http-sink, etc.) so workflows can be exported and stamped
 * onto any existing board without overwriting unrelated nodes.
 */
export interface WorkflowBlueprint {
	kind: "observatory-blueprint";
	version: 1;
	name: string;
	exportedAt: number;
	nodes: Array<Omit<GraphNode, "isGhost">>;
	edges: Array<Omit<GraphEdge, "isGhost">>;
}

const PIPELINE_KINDS = new Set([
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
]);

/**
 * Collects the connected workflow subgraph starting from `seedIds` (or all
 * generic pipeline nodes if `seedIds` is omitted).
 */
export function extractWorkflowBlueprint(
	nodes: GraphNode[],
	edges: GraphEdge[],
	name: string,
	seedIds?: string[],
): WorkflowBlueprint {
	const liveNodes = nodes.filter((n) => !n.isGhost);
	const liveEdges = edges.filter((e) => !e.isGhost);
	const nodeById = new Map(liveNodes.map((n) => [n.id, n]));

	const selectedIds = new Set<string>();
	if (seedIds && seedIds.length > 0) {
		const queue = [...seedIds];
		while (queue.length > 0) {
			const id = queue.shift() as string;
			if (selectedIds.has(id) || !nodeById.has(id)) continue;
			selectedIds.add(id);
			for (const e of liveEdges) {
				if (e.fromNode === id && !selectedIds.has(e.toNode)) queue.push(e.toNode);
				if (e.toNode === id && !selectedIds.has(e.fromNode)) {
					const src = nodeById.get(e.fromNode);
					if (src?.specialKind && PIPELINE_KINDS.has(src.specialKind)) {
						queue.push(e.fromNode);
					}
				}
			}
		}
	} else {
		for (const n of liveNodes) {
			if (n.specialKind && PIPELINE_KINDS.has(n.specialKind)) {
				selectedIds.add(n.id);
			}
		}
	}

	const subNodes = liveNodes
		.filter((n) => selectedIds.has(n.id))
		.map((n) => ({
			...n,
			isGhost: undefined,
			config: { ...n.config },
			runtimeState: { status: "idle" as const, metrics: {} },
		}));
	const subEdges = liveEdges
		.filter((e) => selectedIds.has(e.fromNode) && selectedIds.has(e.toNode))
		.map((e) => ({ ...e, isGhost: undefined }));

	return {
		kind: "observatory-blueprint",
		version: 1,
		name: name.trim() || "Workflow Blueprint",
		exportedAt: Date.now(),
		nodes: subNodes,
		edges: subEdges,
	};
}

export function parseWorkflowBlueprint(
	rawJson: string,
): WorkflowBlueprint | null {
	try {
		const parsed = JSON.parse(rawJson) as Partial<WorkflowBlueprint>;
		if (
			parsed.kind !== "observatory-blueprint" ||
			parsed.version !== 1 ||
			!Array.isArray(parsed.nodes) ||
			parsed.nodes.length === 0 ||
			!Array.isArray(parsed.edges)
		) {
			return null;
		}
		return parsed as WorkflowBlueprint;
	} catch {
		return null;
	}
}

/**
 * Stamps a reusable blueprint onto the live board with collision-free node IDs,
 * fresh edge IDs, and free grid cells on the dynamically expanding control plane.
 */
export function instantiateBlueprint(
	blueprint: WorkflowBlueprint,
	existingNodes: GraphNode[],
	existingEdges: GraphEdge[],
	idSuffix = String(Date.now()).slice(-4),
): {
	nodes: GraphNode[];
	edges: GraphEdge[];
	skippedCount: number;
} {
	const virtualNodes = [...existingNodes];
	const existingIds = new Set(existingNodes.map((n) => n.id));
	const idMap = new Map<string, string>();
	const newNodes: GraphNode[] = [];
	let skippedCount = 0;

	for (const raw of blueprint.nodes) {
		const cell = findFreeCell(virtualNodes, raw.grid);
		if (!cell) {
			skippedCount += 1;
			continue;
		}
		let nextId = raw.id;
		if (existingIds.has(nextId)) {
			nextId = `${raw.id}-${idSuffix}`;
			let bump = 1;
			while (existingIds.has(nextId)) {
				bump += 1;
				nextId = `${raw.id}-${idSuffix}-${bump}`;
			}
		}
		existingIds.add(nextId);
		idMap.set(raw.id, nextId);
		const placed: GraphNode = {
			...raw,
			id: nextId,
			grid: cell,
			config: { ...raw.config },
			runtimeState: {
				status: "idle",
				metrics: {},
				lastEvent: `Imported from "${blueprint.name}"`,
			},
		};
		virtualNodes.push(placed);
		newNodes.push(placed);
	}

	const existingEdgeIds = new Set(existingEdges.map((e) => e.id));
	const newEdges: GraphEdge[] = [];
	for (const raw of blueprint.edges) {
		const fromNode = idMap.get(raw.fromNode);
		const toNode = idMap.get(raw.toNode);
		if (!fromNode || !toNode) continue;
		const edgeId = `${fromNode}:${raw.fromPort}->${toNode}:${raw.toPort}`;
		if (existingEdgeIds.has(edgeId)) continue;
		existingEdgeIds.add(edgeId);
		newEdges.push({
			...raw,
			id: edgeId,
			fromNode,
			toNode,
		});
	}

	return { nodes: newNodes, edges: newEdges, skippedCount };
}

/**
 * Smart instantiation that optionally reuses an existing `intel-reader-display`
 * and/or wires the blueprint's `data-transform` port 1 (Geo Points) straight
 * into an existing `world-globe` node on the board.
 */
export function instantiateBlueprintSmart(
	blueprint: WorkflowBlueprint,
	existingNodes: GraphNode[],
	existingEdges: GraphEdge[],
	opts?: {
		reuseExistingDisplay?: boolean;
		connectToGlobe?: boolean;
		idSuffix?: string;
	},
): {
	nodes: GraphNode[];
	edges: GraphEdge[];
	skippedCount: number;
} {
	const existingDisplay = opts?.reuseExistingDisplay
		? existingNodes.find(
				(n) => !n.isGhost && n.specialKind === "intel-reader-display",
			)
		: undefined;
	const existingGlobe = opts?.connectToGlobe
		? existingNodes.find((n) => !n.isGhost && n.specialKind === "world-globe")
		: undefined;

	const filteredNodes = existingDisplay
		? blueprint.nodes.filter((n) => n.specialKind !== "intel-reader-display")
		: blueprint.nodes;
	const removedDisplayIds = new Set(
		existingDisplay
			? blueprint.nodes
					.filter((n) => n.specialKind === "intel-reader-display")
					.map((n) => n.id)
			: [],
	);

	const placed = instantiateBlueprint(
		{ ...blueprint, nodes: filteredNodes, edges: [] },
		existingNodes,
		existingEdges,
		opts?.idSuffix,
	);

	const idMap = new Map<string, string>();
	for (let i = 0; i < filteredNodes.length && i < placed.nodes.length; i++) {
		idMap.set(filteredNodes[i].id, placed.nodes[i].id);
	}
	if (existingDisplay) {
		for (const rid of removedDisplayIds) {
			idMap.set(rid, existingDisplay.id);
		}
	}

	const existingEdgeIds = new Set(existingEdges.map((e) => e.id));
	const newEdges: GraphEdge[] = [];
	for (const raw of blueprint.edges) {
		const fromNode = idMap.get(raw.fromNode);
		const toNode = idMap.get(raw.toNode);
		if (!fromNode || !toNode) continue;
		const edgeId = `${fromNode}:${raw.fromPort}->${toNode}:${raw.toPort}`;
		if (existingEdgeIds.has(edgeId)) continue;
		existingEdgeIds.add(edgeId);
		newEdges.push({ ...raw, id: edgeId, fromNode, toNode });
	}

	if (existingGlobe) {
		const xfrmNode = placed.nodes.find((n) => n.specialKind === "data-transform");
		if (xfrmNode) {
			const edgeId = `${xfrmNode.id}:1->${existingGlobe.id}:0`;
			if (!existingEdgeIds.has(edgeId)) {
				existingEdgeIds.add(edgeId);
				newEdges.push({
					id: edgeId,
					fromNode: xfrmNode.id,
					fromPort: 1,
					toNode: existingGlobe.id,
					toPort: 0,
					protocol: "sse",
					contract: "geo_stream",
				});
			}
		}
	}

	return {
		nodes: placed.nodes,
		edges: newEdges,
		skippedCount: placed.skippedCount,
	};
}

export interface BlueprintPatternSummary {
	id: string;
	name: string;
	description: string;
	nodeKinds: string[];
}

export interface BlueprintApplyParams {
	patternId: string;
	prefix?: string;
	labelPrefix?: string;
	url?: string;
	extractPath?: string;
	fieldMapJson?: string;
	matchExpr?: string;
	webhookUrl?: string;
	speakTemplate?: string;
	promptTemplate?: string;
	maxBatchItems?: number;
	intervalSec?: number;
	/** Reuse an existing intel-reader-display node on the board instead of spawning another. */
	reuseExistingDisplay?: boolean;
	/** Also wire the pipeline's data-transform geo output (port 1) into an existing world-globe node. */
	connectToGlobe?: boolean;
}

export const GENERIC_BLUEPRINTS: BlueprintPatternSummary[] = [
	{
		id: "http-to-display",
		name: "Poll → Wrangle → Display",
		description:
			"Generic live ingestion: polls any JSON/GeoJSON/RSS URL, maps fields with a Data Wrangler, and streams to a 3D Holo Display.",
		nodeKinds: ["http-source", "data-transform", "intel-reader-display"],
	},
	{
		id: "http-to-store-display",
		name: "Poll → Wrangle → Store → Display",
		description:
			"Persistent accumulation pipeline: polls an HTTP/RSS source, transforms records, deduplicates into a persistent Dataset Store, and renders on a 3D Holo Display.",
		nodeKinds: [
			"http-source",
			"data-transform",
			"data-store",
			"intel-reader-display",
		],
	},
	{
		id: "http-ai-display",
		name: "Poll → AI → Display",
		description:
			"AI-native ingestion: polls any HTTP/RSS/JSON URL, runs a generic AI Wrangler (llm-transform) with your promptTemplate, and streams structured output to a 3D Holo Display.",
		nodeKinds: ["http-source", "llm-transform", "intel-reader-display"],
	},
	{
		id: "cron-poll-branch-notify",
		name: "Cron → Poll → Branch → Alert / Store",
		description:
			"Full event-driven automation: Schedule Trigger forces HTTP poll → Data Wrangler → Condition Router splits Matched (port 0 → Audio + Webhook) vs Else (port 1 → Store → Display).",
		nodeKinds: [
			"cron-trigger",
			"http-source",
			"data-transform",
			"condition-router",
			"audio-output",
			"http-sink",
			"data-store",
			"intel-reader-display",
		],
	},
];

export function buildBlueprintFromPattern(
	params: BlueprintApplyParams,
): WorkflowBlueprint | null {
	const slug =
		(params.prefix ?? params.patternId)
			.toLowerCase()
			.replace(/[^a-z0-9-]+/g, "-")
			.replace(/^-+|-+$/g, "") || "flow";
	const lbl = params.labelPrefix?.trim() || "Pipeline";
	const makeNode = (
		suffix: string,
		specialKind:
			| "cron-trigger"
			| "http-source"
			| "data-transform"
			| "llm-transform"
			| "condition-router"
			| "data-store"
			| "intel-reader-display"
			| "audio-output"
			| "http-sink",
		componentId: string,
		label: string,
		grid: [number, number],
		config: Record<string, unknown>,
	): Omit<GraphNode, "isGhost"> => ({
		id: `${slug}-${suffix}`,
		componentId,
		specialKind,
		label,
		category: "Composable Pipelines",
		grid,
		turn: specialKind === "intel-reader-display" ? 0 : grid[0] > 0 ? 1 : 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Tokyo Bay · JP", lat: 35.62, lng: 139.84 },
		config,
		runtimeState: { status: "idle", metrics: {} },
	});
	const makeEdge = (
		fromSuffix: string,
		fromPort: number,
		toSuffix: string,
		toPort: number,
		protocol: string,
		contract: "prompt_in" | "data_stream",
	): Omit<GraphEdge, "isGhost"> => {
		const fromNode = `${slug}-${fromSuffix}`;
		const toNode = `${slug}-${toSuffix}`;
		return {
			id: `${fromNode}:${fromPort}->${toNode}:${toPort}`,
			fromNode,
			fromPort,
			toNode,
			toPort,
			protocol,
			contract,
		};
	};

	if (params.patternId === "http-to-display") {
		return {
			kind: "observatory-blueprint",
			version: 1,
			name: `${lbl} · Poll → Display`,
			exportedAt: Date.now(),
			nodes: [
				makeNode("src", "http-source", "api-gateway", `${lbl} HTTP`, [-2, 1], {
					url: params.url ?? "",
					httpMethod: "GET",
					parseAs: "auto",
					pollIntervalMs: 45000,
				}),
				makeNode(
					"xfrm",
					"data-transform",
					"stream-processor",
					`${lbl} Wrangler`,
					[-1, 1],
					{
						extractPath: params.extractPath ?? "",
						fieldMapJson: params.fieldMapJson ?? "",
					},
				),
				makeNode(
					"disp",
					"intel-reader-display",
					"web-client",
					`${lbl} Display`,
					[0, 1],
					{ readerStoryIndex: 0 },
				),
			],
			edges: [
				makeEdge("src", 0, "xfrm", 0, "https", "data_stream"),
				makeEdge("xfrm", 0, "disp", 0, "sse", "data_stream"),
			],
		};
	}

	if (params.patternId === "http-ai-display") {
		return {
			kind: "observatory-blueprint",
			version: 1,
			name: `${lbl} · Poll → AI → Display`,
			exportedAt: Date.now(),
			nodes: [
				makeNode("src", "http-source", "api-gateway", `${lbl} HTTP`, [-2, 1], {
					url: params.url ?? "",
					httpMethod: "GET",
					parseAs: "auto",
					pollIntervalMs: Math.max(15000, (params.intervalSec ?? 60) * 1000),
				}),
				makeNode(
					"ai",
					"llm-transform",
					"stream-processor",
					`${lbl} AI Wrangler`,
					[-1, 1],
					{
						promptTemplate:
							params.promptTemplate ??
							"Extract and summarize the most relevant items as a JSON array of {title, summary, severity}.",
						maxBatchItems: Math.max(
							1,
							Math.min(10, Math.round(params.maxBatchItems ?? 5)),
						),
					},
				),
				makeNode(
					"disp",
					"intel-reader-display",
					"web-client",
					`${lbl} Display`,
					[0, 1],
					{ readerStoryIndex: 0 },
				),
			],
			edges: [
				makeEdge("src", 0, "ai", 0, "https", "data_stream"),
				makeEdge("ai", 0, "disp", 0, "sse", "data_stream"),
			],
		};
	}

	if (params.patternId === "http-to-store-display") {
		return {
			kind: "observatory-blueprint",
			version: 1,
			name: `${lbl} · Poll → Store → Display`,
			exportedAt: Date.now(),
			nodes: [
				makeNode("src", "http-source", "api-gateway", `${lbl} HTTP`, [-2, 1], {
					url: params.url ?? "",
					httpMethod: "GET",
					parseAs: "auto",
					pollIntervalMs: 45000,
				}),
				makeNode(
					"xfrm",
					"data-transform",
					"stream-processor",
					`${lbl} Wrangler`,
					[-1, 1],
					{
						extractPath: params.extractPath ?? "",
						fieldMapJson: params.fieldMapJson ?? "",
					},
				),
				makeNode("store", "data-store", "vector-db", `${lbl} Store`, [0, 1], {
					dedupeKey: "title",
					maxRecords: 60,
				}),
				makeNode(
					"disp",
					"intel-reader-display",
					"web-client",
					`${lbl} Display`,
					[1, 1],
					{ readerStoryIndex: 0 },
				),
			],
			edges: [
				makeEdge("src", 0, "xfrm", 0, "https", "data_stream"),
				makeEdge("xfrm", 0, "store", 0, "sse", "data_stream"),
				makeEdge("store", 0, "disp", 0, "sse", "data_stream"),
			],
		};
	}

	if (params.patternId === "cron-poll-branch-notify") {
		return {
			kind: "observatory-blueprint",
			version: 1,
			name: `${lbl} · Cron → Branch → Alert`,
			exportedAt: Date.now(),
			nodes: [
				makeNode(
					"cron",
					"cron-trigger",
					"message-queue",
					`${lbl} Cron`,
					[-2, 2],
					{
						intervalSec: Math.max(10, params.intervalSec ?? 60),
						enabled: true,
						triggerLabel: `${lbl} Pulse`,
						payloadText: "",
					},
				),
				makeNode("src", "http-source", "api-gateway", `${lbl} HTTP`, [-1, 2], {
					url: params.url ?? "",
					httpMethod: "GET",
					parseAs: "auto",
					pollIntervalMs: Math.max(15000, (params.intervalSec ?? 60) * 1000),
				}),
				makeNode(
					"xfrm",
					"data-transform",
					"stream-processor",
					`${lbl} Wrangler`,
					[0, 2],
					{
						extractPath: params.extractPath ?? "",
						fieldMapJson: params.fieldMapJson ?? "",
					},
				),
				makeNode(
					"if",
					"condition-router",
					"load-balancer",
					`${lbl} Router`,
					[1, 2],
					{ matchExpr: params.matchExpr ?? "" },
				),
				makeNode(
					"aud",
					"audio-output",
					"alert-manager",
					`${lbl} Voice`,
					[2, 2],
					{
						speakTemplate: params.speakTemplate ?? "{title}. {summary}",
						announceMode: "new-only",
						cooldownMs: 15000,
						maxSpokenItems: 1,
						playChime: true,
					},
				),
				makeNode("hook", "http-sink", "api-gateway", `${lbl} Hook`, [2, 1], {
					webhookUrl: params.webhookUrl ?? "",
					webhookMethod: "POST",
					bodyTemplate:
						'{"title":"{title}","summary":"{summary}","source":"{source}","url":"{url}"}',
					sendMode: "new-only",
					cooldownMs: 15000,
					maxSentItems: 1,
				}),
				makeNode("store", "data-store", "vector-db", `${lbl} Store`, [1, 1], {
					dedupeKey: "title",
					maxRecords: 60,
				}),
				makeNode(
					"disp",
					"intel-reader-display",
					"web-client",
					`${lbl} Display`,
					[2, 0],
					{ readerStoryIndex: 0 },
				),
			],
			edges: [
				makeEdge("cron", 0, "src", 0, "https", "prompt_in"),
				makeEdge("src", 0, "xfrm", 0, "https", "data_stream"),
				makeEdge("xfrm", 0, "if", 0, "sse", "data_stream"),
				makeEdge("if", 0, "aud", 0, "sse", "data_stream"),
				makeEdge("if", 0, "hook", 0, "https", "data_stream"),
				makeEdge("if", 1, "store", 0, "sse", "data_stream"),
				makeEdge("store", 0, "disp", 0, "sse", "data_stream"),
			],
		};
	}

	return null;
}
