import {
	type GraphEdge,
	type GraphNode,
	SPECIAL_NODES,
} from "./graph-ir";

export interface ModuleBoundaryEdgeRecord {
	edge: GraphEdge;
	side: "in" | "out";
	origNodeId: string;
}

/**
 * Collapses 2 or more selected nodes into a single `module-group` 3D plinth,
 * recording internal nodes/edges and boundary edges on `modNode.config`.
 */
export function collapseNodesToModule(
	nodes: GraphNode[],
	edges: GraphEdge[],
	memberIds: string[],
	modId = `mod-${Date.now().toString(36)}`,
): {
	modNode: GraphNode;
	nextNodes: GraphNode[];
	nextEdges: GraphEdge[];
	innerCount: number;
} | null {
	const uniq = [...new Set(memberIds)].filter((id) =>
		nodes.some(
			(n) => !n.isGhost && n.id === id && n.specialKind !== "module-group",
		),
	);
	if (uniq.length < 2) return null;

	const memberSet = new Set(uniq);
	const innerNodes = nodes.filter((n) => memberSet.has(n.id));
	const innerEdges = edges.filter(
		(e) => !e.isGhost && memberSet.has(e.fromNode) && memberSet.has(e.toNode),
	);
	const avgX = Math.round(
		innerNodes.reduce((s, n) => s + n.grid[0], 0) / innerNodes.length,
	);
	const avgZ = Math.round(
		innerNodes.reduce((s, n) => s + n.grid[1], 0) / innerNodes.length,
	);
	const boundaryEdges: ModuleBoundaryEdgeRecord[] = [];
	const nextEdges: GraphEdge[] = [];

	for (const e of edges) {
		if (e.isGhost) continue;
		const fromIn = memberSet.has(e.fromNode);
		const toIn = memberSet.has(e.toNode);
		if (fromIn && toIn) continue;
		if (fromIn && !toIn) {
			boundaryEdges.push({ edge: e, side: "out", origNodeId: e.fromNode });
			nextEdges.push({ ...e, fromNode: modId, fromPort: 0 });
		} else if (!fromIn && toIn) {
			boundaryEdges.push({ edge: e, side: "in", origNodeId: e.toNode });
			nextEdges.push({ ...e, toNode: modId, toPort: 0 });
		} else {
			nextEdges.push(e);
		}
	}

	const modNode: GraphNode = {
		id: modId,
		componentId: SPECIAL_NODES["module-group"].fallbackComponentId,
		specialKind: "module-group",
		label: `Module (${innerNodes.length} nodes)`,
		category: "Composable Pipelines",
		grid: [avgX, avgZ],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Module", lng: 0, lat: 0 },
		config: {
			moduleCollapsed: true,
			moduleMemberIds: uniq,
			moduleInternalNodes: innerNodes,
			moduleInternalEdges: innerEdges,
			moduleBoundaryEdges: boundaryEdges,
			moduleBoundarySummary: `${innerNodes.length} encapsulated nodes`,
		},
		runtimeState: {
			status: "idle",
			metrics: { entityCount: innerNodes.length },
		},
	};

	const nextNodes = [...nodes.filter((n) => !memberSet.has(n.id)), modNode];
	return {
		modNode,
		nextNodes,
		nextEdges,
		innerCount: innerNodes.length,
	};
}

/**
 * Unpacks a collapsed `module-group` node and reconciles live edges currently
 * connected to `modId` against `moduleBoundaryEdges`:
 *   - Boundary edges deleted while collapsed are NOT resurrected.
 *   - Newly wired edges added to the collapsed module plinth are re-attached
 *     to the module's entry/exit internal nodes instead of being dropped.
 */
export function unpackModuleNodesAndEdges(
	nodes: GraphNode[],
	edges: GraphEdge[],
	modId: string,
): {
	modNode: GraphNode;
	restoredNodes: GraphNode[];
	restoredEdges: GraphEdge[];
	innerCount: number;
} | null {
	const mod = nodes.find(
		(n) => n.id === modId && n.specialKind === "module-group",
	);
	if (!mod) return null;

	const innerNodes = mod.config.moduleInternalNodes ?? [];
	const innerEdges = mod.config.moduleInternalEdges ?? [];
	const boundary = (mod.config.moduleBoundaryEdges ??
		[]) as ModuleBoundaryEdgeRecord[];

	// Determine entry internal node (no internal incoming edges) & exit internal node (no internal outgoing edges)
	const hasIncoming = new Set(innerEdges.map((e) => e.toNode));
	const hasOutgoing = new Set(innerEdges.map((e) => e.fromNode));
	const entryNode =
		innerNodes.find((n) => !hasIncoming.has(n.id)) ?? innerNodes[0];
	const exitNode =
		[...innerNodes].reverse().find((n) => !hasOutgoing.has(n.id)) ??
		innerNodes[innerNodes.length - 1];

	const unrelatedEdges = edges.filter(
		(e) => e.fromNode !== modId && e.toNode !== modId,
	);
	const liveModEdges = edges.filter(
		(e) => e.fromNode === modId || e.toNode === modId,
	);

	const usedBoundaryIndices = new Set<number>();
	const reconciledBoundaryEdges: GraphEdge[] = [];

	for (const liveEdge of liveModEdges) {
		if (liveEdge.toNode === modId) {
			// Incoming edge to collapsed module: match by id or by external `fromNode`
			const bIdx = boundary.findIndex(
				(b, idx) =>
					!usedBoundaryIndices.has(idx) &&
					b.side === "in" &&
					(b.edge.id === liveEdge.id || b.edge.fromNode === liveEdge.fromNode),
			);
			if (bIdx !== -1) {
				usedBoundaryIndices.add(bIdx);
				reconciledBoundaryEdges.push(boundary[bIdx].edge);
			} else if (entryNode) {
				const nextId =
					liveEdge.id.includes(modId)
						? liveEdge.id.replace(modId, entryNode.id)
						: `${liveEdge.fromNode}:${liveEdge.fromPort}->${entryNode.id}:${liveEdge.toPort}`;
				reconciledBoundaryEdges.push({
					...liveEdge,
					id: nextId,
					toNode: entryNode.id,
				});
			}
		} else if (liveEdge.fromNode === modId) {
			// Outgoing edge from collapsed module: match by id or by external `toNode`
			const bIdx = boundary.findIndex(
				(b, idx) =>
					!usedBoundaryIndices.has(idx) &&
					b.side === "out" &&
					(b.edge.id === liveEdge.id || b.edge.toNode === liveEdge.toNode),
			);
			if (bIdx !== -1) {
				usedBoundaryIndices.add(bIdx);
				reconciledBoundaryEdges.push(boundary[bIdx].edge);
			} else if (exitNode) {
				const nextId =
					liveEdge.id.includes(modId)
						? liveEdge.id.replace(modId, exitNode.id)
						: `${exitNode.id}:${liveEdge.fromPort}->${liveEdge.toNode}:${liveEdge.toPort}`;
				reconciledBoundaryEdges.push({
					...liveEdge,
					id: nextId,
					fromNode: exitNode.id,
				});
			}
		}
	}

	// Deduplicate restored edges by id
	const seenEdgeIds = new Set<string>();
	const restoredEdges: GraphEdge[] = [];
	for (const e of [
		...unrelatedEdges,
		...innerEdges,
		...reconciledBoundaryEdges,
	]) {
		if (seenEdgeIds.has(e.id)) continue;
		seenEdgeIds.add(e.id);
		restoredEdges.push(e);
	}

	const restoredNodes = [
		...nodes.filter((n) => n.id !== modId),
		...innerNodes,
	];

	return {
		modNode: mod,
		restoredNodes,
		restoredEdges,
		innerCount: innerNodes.length,
	};
}
