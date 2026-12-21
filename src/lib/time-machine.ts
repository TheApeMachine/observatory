import type {
	GhostProposal,
	GraphEdge,
	GraphNode,
	TimeMachineCheckpoint,
} from "./graph-ir";

/**
 * Event-Sourced 4D Time Machine & Structural Diff Engine (Pillar 4).
 *
 * Maintains a compressed ring buffer of up to 40 full workspace checkpoints,
 * computes color-coded structural diffs against the live board (moved/changed
 * amber, removed crimson, added emerald), and builds Ghost sandbox proposals
 * for safe parallel-universe comparison before committing.
 */

export const MAX_TIME_MACHINE_CHECKPOINTS = 40;

export function cloneNodeForCheckpoint(n: GraphNode): GraphNode {
	return {
		...n,
		grid: [n.grid[0], n.grid[1]],
		config: { ...n.config },
		runtimeState: {
			status: n.runtimeState.status,
			metrics: { ...n.runtimeState.metrics },
			lastEvent: n.runtimeState.lastEvent,
			lastUpdatedAt: n.runtimeState.lastUpdatedAt,
		},
		isGhost: false,
	};
}

export function createCheckpoint(params: {
	nodes: GraphNode[];
	edges: GraphEdge[];
	memoriesCount: number;
	activeIncidentCount: number;
	label: string;
	cause: string;
}): TimeMachineCheckpoint {
	return {
		id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
		at: Date.now(),
		label: params.label.slice(0, 64),
		cause: params.cause.slice(0, 40),
		nodes: params.nodes.filter((n) => !n.isGhost).map(cloneNodeForCheckpoint),
		edges: params.edges
			.filter((e) => !e.isGhost)
			.map((e) => ({ ...e, isGhost: false })),
		memoriesSummary: `${params.memoriesCount} memories`,
		activeIncidentCount: params.activeIncidentCount,
	};
}

export function appendCheckpoint(
	existing: TimeMachineCheckpoint[],
	next: TimeMachineCheckpoint,
): TimeMachineCheckpoint[] {
	// Deduplicate rapid identical snapshots within 800ms
	const last = existing[existing.length - 1];
	if (
		last &&
		next.at - last.at < 800 &&
		last.nodes.length === next.nodes.length &&
		last.edges.length === next.edges.length &&
		last.label === next.label
	) {
		return [...existing.slice(0, -1), next];
	}
	const combined = [...existing, next];
	return combined.length > MAX_TIME_MACHINE_CHECKPOINTS
		? combined.slice(-MAX_TIME_MACHINE_CHECKPOINTS)
		: combined;
}

export interface TimeMachineDiff {
	/** Nodes that moved or changed config since checkpoint (amber silhouette) */
	changed: Array<{ id: string; grid: [number, number]; label: string }>;
	/** Nodes that existed at checkpoint and were since removed (crimson wireframe) */
	removed: Array<{ id: string; grid: [number, number]; label: string }>;
	/** Nodes added after the checkpoint (emerald ring pulse) */
	added: Array<{ id: string; grid: [number, number]; label: string }>;
}

export function computeTimeMachineDiff(
	checkpoint: TimeMachineCheckpoint,
	currentNodes: GraphNode[],
): TimeMachineDiff {
	const curLive = currentNodes.filter((n) => !n.isGhost);
	const cpMap = new Map(checkpoint.nodes.map((n) => [n.id, n]));
	const curMap = new Map(curLive.map((n) => [n.id, n]));

	const changed: TimeMachineDiff["changed"] = [];
	const removed: TimeMachineDiff["removed"] = [];
	const added: TimeMachineDiff["added"] = [];

	for (const cn of checkpoint.nodes) {
		const live = curMap.get(cn.id);
		if (!live) {
			removed.push({ id: cn.id, grid: cn.grid, label: cn.label });
			continue;
		}
		const moved = live.grid[0] !== cn.grid[0] || live.grid[1] !== cn.grid[1];
		const cfgChanged =
			JSON.stringify(live.config) !== JSON.stringify(cn.config) ||
			live.turn !== cn.turn ||
			live.label !== cn.label;
		if (moved || cfgChanged) {
			changed.push({ id: cn.id, grid: cn.grid, label: cn.label });
		}
	}

	for (const ln of curLive) {
		if (!cpMap.has(ln.id)) {
			added.push({ id: ln.id, grid: ln.grid, label: ln.label });
		}
	}

	return { changed, removed, added };
}

/**
 * Loads the historical checkpoint delta as a GhostProposal behind Warden's Hex-Shield
 * so the operator can visually inspect/rehearse the alternate timeline before committing.
 */
export function checkpointToGhostProposal(
	checkpoint: TimeMachineCheckpoint,
	currentNodes: GraphNode[],
): GhostProposal {
	const curIds = new Set(currentNodes.filter((n) => !n.isGhost).map((n) => n.id));
	const ghostNodes: GraphNode[] = checkpoint.nodes
		.filter((n) => !curIds.has(n.id))
		.map((n) => ({
			...cloneNodeForCheckpoint(n),
			id: `ghost-tm-${n.id}`,
			isGhost: true,
		}));
	const ghostIdMap = new Map<string, string>();
	for (const n of checkpoint.nodes) {
		if (!curIds.has(n.id)) ghostIdMap.set(n.id, `ghost-tm-${n.id}`);
	}
	const ghostEdges: GraphEdge[] = checkpoint.edges
		.filter((e) => ghostIdMap.has(e.fromNode) || ghostIdMap.has(e.toNode))
		.map((e) => ({
			...e,
			id: `ghost-tm-${e.id}`,
			fromNode: ghostIdMap.get(e.fromNode) ?? e.fromNode,
			toNode: ghostIdMap.get(e.toNode) ?? e.toNode,
			isGhost: true,
		}));

	return {
		id: `ghost-fork-${checkpoint.id}`,
		proposerNodeId: "time-machine",
		proposerLabel: "4D Time Machine",
		summary: `Timeline Fork: "${checkpoint.label}" (${ghostNodes.length} restored node${ghostNodes.length === 1 ? "" : "s"}, ${ghostEdges.length} link${ghostEdges.length === 1 ? "" : "s"})`,
		createdAt: Date.now(),
		nodes: ghostNodes,
		edges: ghostEdges,
	};
}
