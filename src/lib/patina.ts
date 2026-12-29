/**
 * Temporal Soul — Physicalized Memory Decay & Patina.
 *
 * Active nodes stay crisp and luminous; untouched nodes gradually gather
 * visual patina over days and eventually become eligible to drift upward into
 * the outer Memory Sky archive as cool stars, keeping the 3D table clean.
 */

import type { GraphNode, OsMemoryEntry } from "./graph-ir";

const CORE_KINDS = new Set([
	"os-architect",
	"local-llm-provider",
	"coding-agent",
	"world-globe",
	"warden-guard",
]);

function isProtectedCoreNode(node: GraphNode): boolean {
	return Boolean(
		node.isGhost ||
			(node.specialKind && CORE_KINDS.has(node.specialKind)) ||
			node.id === "warden-guard" ||
			node.agentPresetId === "warden",
	);
}

/** Returns patina intensity in [0, 1] (0 = freshly touched, 1 = 72h+ untouched). */
export function computeNodePatina(node: GraphNode, now = Date.now()): number {
	if (isProtectedCoreNode(node)) {
		return 0;
	}
	if (
		node.runtimeState.status === "streaming" ||
		node.runtimeState.status === "retrieving" ||
		node.runtimeState.status === "tool_calling" ||
		node.runtimeState.status === "thinking"
	) {
		return 0;
	}
	const lastTouched = node.runtimeState.lastUpdatedAt;
	if (!lastTouched || lastTouched <= 0) return 0.15;
	const ageHours = Math.max(0, (now - lastTouched) / 3_600_000);
	return Math.max(0, Math.min(1, Number((ageHours / 72).toFixed(2))));
}

/** Find non-core untouched nodes older than `thresholdHours` (default 168h = 7 days). */
export function findArchiveEligibleNodes(
	nodes: GraphNode[],
	thresholdHours = 168,
	now = Date.now(),
): GraphNode[] {
	return nodes.filter((n) => {
		if (isProtectedCoreNode(n)) {
			return false;
		}
		const last = n.runtimeState.lastUpdatedAt;
		if (!last || last <= 0) return false;
		const ageHours = (now - last) / 3_600_000;
		return ageHours >= thresholdHours;
	});
}

/** Convert an archived node into a cool Memory Sky star entry before removing it from the table. */
export function nodeToArchiveMemory(node: GraphNode): OsMemoryEntry {
	const now = Date.now();
	return {
		id: `mem-archive-${node.id}-${now}`,
		key: `archived_${node.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 28)}`,
		value: `Archived from 3D table (${node.specialKind ?? node.componentId}): ${node.runtimeState.lastEvent || node.config.url || node.label}`,
		category: "fact",
		sourceAgent: "Temporal Patina",
		tags: ["archive", "patina", node.specialKind ?? "node"],
		importance: 0.45,
		updatedAt: now,
	};
}
