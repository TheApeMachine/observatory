import type { GraphEdge, GraphNode } from "./graph-ir";

/**
 * Topological Left-to-Right Layered Auto-Layout ("Tidy Board", Pillar 7).
 *
 * Groups connected subgraphs into tidy horizontal pipeline lanes ordered by DAG
 * depth (sources left -> transforms center -> stores/sinks/displays right),
 * minimizing edge crossings while preserving integer grid coordinates.
 */
export function computeTidyBoardLayout(
	nodes: GraphNode[],
	edges: GraphEdge[],
): Map<string, [number, number]> {
	const live = nodes.filter((n) => !n.isGhost);
	const byId = new Map(live.map((n) => [n.id, n]));
	const liveEdges = edges.filter(
		(e) => !e.isGhost && byId.has(e.fromNode) && byId.has(e.toNode),
	);

	// 1. Partition into weakly connected components (pipeline sectors)
	const adj = new Map<string, Set<string>>();
	const outAdj = new Map<string, string[]>();
	const inDeg = new Map<string, number>();
	for (const n of live) {
		adj.set(n.id, new Set());
		outAdj.set(n.id, []);
		inDeg.set(n.id, 0);
	}
	for (const e of liveEdges) {
		adj.get(e.fromNode)?.add(e.toNode);
		adj.get(e.toNode)?.add(e.fromNode);
		outAdj.get(e.fromNode)?.push(e.toNode);
		inDeg.set(e.toNode, (inDeg.get(e.toNode) ?? 0) + 1);
	}

	const visited = new Set<string>();
	const components: GraphNode[][] = [];
	for (const n of live) {
		if (visited.has(n.id)) continue;
		const comp: GraphNode[] = [];
		const q = [n.id];
		visited.add(n.id);
		while (q.length > 0) {
			const cur = q.shift()!;
			const cn = byId.get(cur);
			if (cn) comp.push(cn);
			for (const nb of adj.get(cur) ?? []) {
				if (!visited.has(nb)) {
					visited.add(nb);
					q.push(nb);
				}
			}
		}
		components.push(comp);
	}

	// Larger pipeline sectors first; isolated nodes collected neatly at the bottom
	const mainComps = components
		.filter((c) => c.length >= 2)
		.sort((a, b) => b.length - a.length);
	const singletons = components.filter((c) => c.length === 1).map((c) => c[0]);

	const placements = new Map<string, [number, number]>();
	const used = new Set<string>();
	let curRowZ = -2;

	for (const comp of mainComps) {
		// Assign topological column (rank) within component via Kahn's algorithm
		const compIds = new Set(comp.map((n) => n.id));
		const rank = new Map<string, number>();
		const localIn = new Map<string, number>();
		for (const n of comp) {
			localIn.set(n.id, 0);
			rank.set(n.id, 0);
		}
		for (const e of liveEdges) {
			if (compIds.has(e.fromNode) && compIds.has(e.toNode)) {
				localIn.set(e.toNode, (localIn.get(e.toNode) ?? 0) + 1);
			}
		}
		const queue = comp.filter((n) => (localIn.get(n.id) ?? 0) === 0).map((n) => n.id);
		const seen = new Set<string>();
		while (queue.length > 0) {
			const u = queue.shift()!;
			seen.add(u);
			const ur = rank.get(u) ?? 0;
			for (const v of outAdj.get(u) ?? []) {
				if (!compIds.has(v)) continue;
				rank.set(v, Math.max(rank.get(v) ?? 0, ur + 1));
				const deg = (localIn.get(v) ?? 1) - 1;
				localIn.set(v, deg);
				if (deg <= 0 && !seen.has(v)) queue.push(v);
			}
		}

		// Group nodes by rank column
		const cols = new Map<number, GraphNode[]>();
		let maxRank = 0;
		for (const n of comp) {
			const r = rank.get(n.id) ?? 0;
			maxRank = Math.max(maxRank, r);
			const list = cols.get(r) ?? [];
			list.push(n);
			cols.set(r, list);
		}

		const startX = -Math.floor(maxRank / 2);
		let maxColHeight = 1;
		for (const [r, list] of cols) {
			maxColHeight = Math.max(maxColHeight, list.length);
			// Order nodes inside each column stably by label
			list.sort((a, b) => a.label.localeCompare(b.label));
			for (let row = 0; row < list.length; row++) {
				let gx = startX + r;
				let gz = curRowZ + row;
				while (used.has(`${gx},${gz}`)) gx++;
				used.add(`${gx},${gz}`);
				placements.set(list[row].id, [gx, gz]);
			}
		}
		curRowZ += maxColHeight + 1;
	}

	// Arrange standalone nodes in a neat centered row underneath
	if (singletons.length > 0) {
		const startX = -Math.floor((Math.min(5, singletons.length) - 1) / 2);
		singletons.forEach((n, i) => {
			let gx = startX + (i % 5);
			const gz = curRowZ + Math.floor(i / 5);
			while (used.has(`${gx},${gz}`)) gx++;
			used.add(`${gx},${gz}`);
			placements.set(n.id, [gx, gz]);
		});
	}

	// Recenter bounding box around (0, 0) for balanced cinema framing
	if (placements.size > 0) {
		let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
		for (const [x, z] of placements.values()) {
			minX = Math.min(minX, x);
			maxX = Math.max(maxX, x);
			minZ = Math.min(minZ, z);
			maxZ = Math.max(maxZ, z);
		}
		const shiftX = Math.round((minX + maxX) / 2);
		const shiftZ = Math.round((minZ + maxZ) / 2);
		for (const [id, [x, z]] of placements) {
			placements.set(id, [x - shiftX, z - shiftZ]);
		}
	}

	return placements;
}
