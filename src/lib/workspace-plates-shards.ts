/**
 * Extracted workspace helpers for Idea Shards (vapor → liquid → solid),
 * live verbal App Portal sculpting, and Holographic Plates switching.
 */
import {
	type GraphEdge,
	type GraphNode,
	type NodeConfig,
	type RuntimeStatus,
	SPECIAL_NODES,
	type WorldIntelItem,
} from "./graph-ir";
import { createStarterEdges, createStarterNodes } from "./os-runtime";
import type { HolographicPlate, IdeaShard } from "./graph-ir";
import {
	executeHttpSourceNode,
	executeLlmTransformNode,
} from "../server/runtime-bridge";

export function findOpenGridCell(
	existing: GraphNode[],
	prefer: [number, number] = [2, 2],
): [number, number] {
	const used = new Set(existing.map((n) => `${n.grid[0]},${n.grid[1]}`));
	for (let r = 0; r <= 6; r++) {
		for (let dx = -r; dx <= r; dx++) {
			for (let dz = -r; dz <= r; dz++) {
				const gx = prefer[0] + dx;
				const gz = prefer[1] + dz;
				if (!used.has(`${gx},${gz}`)) return [gx, gz];
			}
		}
	}
	return [prefer[0] + 3, prefer[1] + 3];
}

export async function runEnrichShardToLiquid(
	shard: IdeaShard,
	deps: {
		getIntelFeed: () => WorldIntelItem[];
		updateShard: (updated: IdeaShard) => void;
		sendOsEvent: (ev: { kind: string; summary: string }) => void;
		recordDeskRevealIfAway: (kind: string, title: string) => void;
	},
): Promise<IdeaShard> {
	const query = (shard.goal || shard.title || shard.summary).trim();
	const evidence: string[] = [];
	const qLow = query.toLowerCase();
	for (const item of deps.getIntelFeed().slice(0, 20)) {
		if (
			item.title.toLowerCase().includes(qLow.split(" ")[0] ?? "") ||
			(item.summary ?? "").toLowerCase().includes(qLow.split(" ")[0] ?? "")
		) {
			evidence.push(`${item.title} (${item.source ?? "live feed"})`);
			if (evidence.length >= 2) break;
		}
	}
	try {
		const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
		const res = await executeHttpSourceNode({ data: { url, method: "GET" } });
		if (res.ok && res.payloadJson) {
			const body = JSON.parse(res.payloadJson) as Record<string, unknown>;
			if (typeof body.AbstractText === "string" && body.AbstractText.trim()) {
				evidence.push(body.AbstractText.trim().slice(0, 220));
			}
			if (Array.isArray(body.RelatedTopics)) {
				for (const rt of (
					body.RelatedTopics as Array<{ Text?: string }>
				).slice(0, 2)) {
					if (typeof rt?.Text === "string" && rt.Text.trim()) {
						evidence.push(rt.Text.trim().slice(0, 180));
					}
				}
			}
		}
	} catch {
		// Silent recon never surfaces disruptive errors
	}

	const updated: IdeaShard = {
		...shard,
		stage: "liquid",
		evidence:
			evidence.length > 0
				? evidence
				: [`Monitored quietly: ${shard.summary}`],
		updatedAt: Date.now(),
	};
	deps.updateShard(updated);
	deps.sendOsEvent({
		kind: "shard_liquid",
		summary: `Pathfinder quietly enriched Idea Shard "${updated.title}" with ${updated.evidence?.length ?? 1} finding(s).`,
	});
	deps.recordDeskRevealIfAway("SHARD", updated.title);
	return updated;
}

export function runCommitShardToSolid(
	shard: IdeaShard,
	commitAs: "pipeline" | "portal",
	deps: {
		markSolid: (shardId: string) => void;
		recordDeskRevealIfAway: (kind: string, title: string) => void;
		getNodes: () => GraphNode[];
		commitPortalNode: (node: GraphNode) => void;
		setOpenPortalNodeId: (id: string) => void;
		enqueuePipelineGoal: (goal: string) => void;
	},
): string {
	deps.markSolid(shard.id);
	deps.recordDeskRevealIfAway(
		commitAs === "portal" ? "PORTAL" : "PIPELINE",
		shard.title,
	);
	if (commitAs === "portal") {
		const safeTitle = shard.title.replace(/</g, "&lt;");
		const evHtml = (shard.evidence ?? [shard.summary])
			.map(
				(e) => `<div class="row"><div>${e.replace(/</g, "&lt;")}</div></div>`,
			)
			.join("");
		const html = `<!doctype html><html><head><meta charset="utf-8"/><style>body{margin:0;padding:18px;background:#070d18;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}.card{background:rgba(15,23,42,.88);border:1px solid rgba(56,189,248,.3);border-radius:10px;padding:14px;margin-bottom:12px}.row{padding:10px;border-bottom:1px solid rgba(148,163,184,.16);line-height:1.45}.muted{color:#94a3b8;font-size:12px}</style></head><body><div class="card"><div class="muted">CRYSTALLIZED ARTIFACT · READY FOR LIVE SCULPTING</div><h2>${safeTitle}</h2><p>${shard.summary.replace(/</g, "&lt;")}</p></div><div class="card"><div class="muted">PATHFINDER EVIDENCE</div>${evHtml}</div></body></html>`;
		const cell = findOpenGridCell(deps.getNodes(), [2, 2]);
		const portalId = `app-portal-${Date.now()}`;
		const portalNode: GraphNode = {
			id: portalId,
			componentId: SPECIAL_NODES["app-portal"].fallbackComponentId,
			specialKind: "app-portal",
			category: "display",
			stateIndex: 0,
			region: { label: "Observatory", lng: 0, lat: 0 },
			label: shard.title.slice(0, 28),
			grid: cell,
			turn: 0,
			typeIndex: 0,
			config: { portalTitle: shard.title, portalHtml: html },
			runtimeState: {
				status: "idle",
				metrics: {},
				lastEvent: "Crystallized from Idea Shard",
			},
		};
		deps.commitPortalNode(portalNode);
		deps.setOpenPortalNodeId(portalId);
		return `Crystallized "${shard.title}" into an interactive App Portal and opened it for live sculpting.`;
	}
	const goal =
		shard.goal ||
		`Build a live 3D tracking pipeline for: ${shard.title} — ${shard.summary}`;
	deps.enqueuePipelineGoal(goal);
	return `Crystallized "${shard.title}" into a committed 3D pipeline mission for Biscuit.`;
}

export async function runSculptAppPortal(
	instruction: string,
	portalTitle: string | undefined,
	deps: {
		getOpenPortalNodeId: () => string | null;
		setOpenPortalNodeId: (id: string) => void;
		getNodes: () => GraphNode[];
		getPrimaryLlmNode: () => GraphNode | null | undefined;
		commitPortalNode: (node: GraphNode) => void;
		setSculptingPortal: (v: boolean) => void;
		reflectG2Hud: (tag: "VOX" | "ARCH", text: string, ttlMs?: number) => void;
		updateNodeConfig: (id: string, patch: Partial<NodeConfig>) => void;
		setNodeStatus: (
			id: string,
			status: RuntimeStatus,
			lastEvent?: string,
		) => void;
		logWhisper: (text: string) => void;
		recordDeskRevealIfAway: (kind: string, title: string) => void;
	},
): Promise<string> {
	let targetId = deps.getOpenPortalNodeId();
	if (!targetId) {
		const portals = deps
			.getNodes()
			.filter((n) => !n.isGhost && n.specialKind === "app-portal");
		if (portalTitle) {
			const hit = portals.find((p) =>
				(p.config.portalTitle || p.label)
					.toLowerCase()
					.includes(portalTitle.toLowerCase()),
			);
			targetId = hit?.id ?? null;
		} else {
			targetId = portals[portals.length - 1]?.id ?? null;
		}
	}
	if (!targetId) {
		const cell = findOpenGridCell(deps.getNodes(), [2, 2]);
		targetId = `app-portal-${Date.now()}`;
		const title = portalTitle || "Live Sculpted Portal";
		const portalNode: GraphNode = {
			id: targetId,
			componentId: SPECIAL_NODES["app-portal"].fallbackComponentId,
			specialKind: "app-portal",
			category: "display",
			stateIndex: 0,
			region: { label: "Observatory", lng: 0, lat: 0 },
			label: title.slice(0, 28),
			grid: cell,
			turn: 0,
			typeIndex: 0,
			config: { portalTitle: title, portalHtml: "" },
			runtimeState: { status: "idle", metrics: {}, lastEvent: "Sculpting…" },
		};
		deps.commitPortalNode(portalNode);
		deps.setOpenPortalNodeId(targetId);
	} else {
		deps.setOpenPortalNodeId(targetId);
	}

	const targetNode = deps.getNodes().find((n) => n.id === targetId);
	const llm = deps.getPrimaryLlmNode();
	if (!llm?.config.baseUrl || !llm.config.model) {
		return "Connect a local LLM node first to live-sculpt the App Portal.";
	}
	deps.setSculptingPortal(true);
	deps.reflectG2Hud("ARCH", "FORGE: SCULPTING", 6000);
	try {
		const currentHtml =
			targetNode?.config.portalHtml?.trim() || "(empty starter dashboard)";
		const prompt = [
			"You are sculpting a live single-file HTML/CSS/JS interactive mini-app inside Observatory's sandboxed AppPortal iframe.",
			'Return a JSON array with one object: [{"title":"portal","summary":"updated","html":"<!doctype html>...</html>"}].',
			"Dark sci-fi slate aesthetic (#070d18 background, #e2e8f0 text, #38bdf8 accents). Preserve `window.addEventListener('message', ev => { if (ev.data?.type === 'observatory:records') ... })` so live board records keep streaming in.",
			`OPERATOR SCULPT INSTRUCTION: ${instruction}`,
		].join("\n");
		const res = await executeLlmTransformNode({
			data: {
				providerKind: llm.config.providerKind,
				apiSchema: llm.config.apiSchema,
				baseUrl: llm.config.baseUrl,
				model: llm.config.model,
				apiKey: llm.config.apiKey,
				apiKeyEnvVar: llm.config.apiKeyEnvVar,
				promptTemplate: prompt,
				itemsJson: JSON.stringify([
					{ currentHtml: currentHtml.slice(0, 12_000) },
				]),
			},
		});
		let raw = (res.recordsJson ?? "").trim();
		try {
			const parsed = JSON.parse(raw) as Array<{
				html?: string;
				summary?: string;
			}>;
			if (Array.isArray(parsed) && typeof parsed[0]?.html === "string") {
				raw = parsed[0].html;
			}
		} catch {
			// Fallback to raw HTML extraction
		}
		const htmlMatch = raw.match(
			/<!doctype html[\s\S]*<\/html>|<html[\s\S]*<\/html>/i,
		);
		const nextHtml = htmlMatch ? htmlMatch[0] : raw;
		if (!res.ok || !nextHtml.includes("<")) {
			return `Could not sculpt portal: ${res.error ?? "model returned non-HTML output"}`;
		}
		deps.updateNodeConfig(targetId, { portalHtml: nextHtml });
		deps.setNodeStatus(
			targetId,
			"idle",
			`Sculpted: ${instruction.slice(0, 42)}`,
		);
		deps.logWhisper(
			`✦ Live-sculpted App Portal "${targetNode?.config.portalTitle || targetNode?.label}"`,
		);
		deps.recordDeskRevealIfAway(
			"PORTAL",
			targetNode?.config.portalTitle || "Sculpted Portal",
		);
		return `Updated and hot-reloaded the App Portal with: ${instruction}`;
	} catch (err) {
		return `Portal sculpting failed: ${err instanceof Error ? err.message : "unknown error"}`;
	} finally {
		deps.setSculptingPortal(false);
	}
}

export function saveCurrentWorkspaceIntoPlates(
	list: HolographicPlate[],
	activePlateId: string,
	nodes: GraphNode[],
	edges: GraphEdge[],
	ideaShards: IdeaShard[],
): HolographicPlate[] {
	const curNodes = nodes.filter((n) => !n.isGhost);
	const curEdges = edges.filter((e) => !e.isGhost);
	const idx = list.findIndex((p) => p.id === activePlateId);
	const snap: HolographicPlate = {
		id: activePlateId,
		name: idx >= 0 ? list[idx].name : "Command Table",
		description:
			idx >= 0 ? list[idx].description : "Primary Observatory workspace",
		nodes: curNodes,
		edges: curEdges,
		ideaShards,
		savedAt: Date.now(),
	};
	if (idx >= 0) {
		const next = [...list];
		next[idx] = snap;
		return next;
	}
	return [snap, ...list];
}

export function runSwitchHolographicPlate(
	action: "list" | "switch" | "create" | "delete",
	name: string | undefined,
	description: string | undefined,
	deps: {
		getPlates: () => HolographicPlate[];
		setPlates: (plates: HolographicPlate[]) => void;
		getActivePlateId: () => string;
		setActivePlateId: (id: string) => void;
		getNodes: () => GraphNode[];
		setNodes: (nodes: GraphNode[]) => void;
		getEdges: () => GraphEdge[];
		setEdges: (edges: GraphEdge[]) => void;
		getIdeaShards: () => IdeaShard[];
		setIdeaShards: (shards: IdeaShard[]) => void;
		clearSelectionAndPortal: () => void;
		flashCamSlate: (label: string) => void;
		logWhisper: (text: string) => void;
	},
): string {
	const saved = saveCurrentWorkspaceIntoPlates(
		deps.getPlates(),
		deps.getActivePlateId(),
		deps.getNodes(),
		deps.getEdges(),
		deps.getIdeaShards(),
	);
	deps.setPlates(saved);

	if (action === "list") {
		return `Holographic Plates (${saved.length}): ${saved.map((p) => `${p.name}${p.id === deps.getActivePlateId() ? " [active]" : ""} (${p.nodes.length} nodes)`).join(", ")}`;
	}
	const cleanName = (name ?? "").trim();
	if (!cleanName) return "Please specify a Holographic Plate name.";

	if (action === "create") {
		const existing = saved.find(
			(p) => p.name.toLowerCase() === cleanName.toLowerCase(),
		);
		if (existing) {
			return runSwitchHolographicPlate("switch", existing.name, undefined, deps);
		}
		const newId = `plate-${Date.now()}`;
		const starterNodes = createStarterNodes();
		const starterEdges = createStarterEdges();
		const newPlate: HolographicPlate = {
			id: newId,
			name: cleanName.slice(0, 40),
			description: description?.trim(),
			nodes: starterNodes,
			edges: starterEdges,
			ideaShards: [],
			savedAt: Date.now(),
		};
		deps.setPlates([...saved, newPlate]);
		deps.setActivePlateId(newId);
		deps.setNodes(starterNodes);
		deps.setEdges(starterEdges);
		deps.setIdeaShards([]);
		deps.clearSelectionAndPortal();
		deps.flashCamSlate(`HOLOGRAPHIC PLATE · ${cleanName.toUpperCase()}`);
		deps.logWhisper(`✦ Created & raised Holographic Plate "${cleanName}"`);
		return `Created and switched to the "${cleanName}" Holographic Plate.`;
	}

	const target = saved.find((p) =>
		p.name.toLowerCase().includes(cleanName.toLowerCase()),
	);
	if (!target) {
		return `No Holographic Plate named "${cleanName}". Available plates: ${saved.map((p) => p.name).join(", ")}.`;
	}

	if (action === "delete") {
		if (saved.length <= 1)
			return "Cannot delete the last remaining Holographic Plate.";
		const remaining = saved.filter((p) => p.id !== target.id);
		deps.setPlates(remaining);
		if (target.id === deps.getActivePlateId()) {
			const fallback = remaining[0];
			deps.setActivePlateId(fallback.id);
			deps.setNodes(fallback.nodes);
			deps.setEdges(fallback.edges);
			deps.setIdeaShards(fallback.ideaShards ?? []);
		}
		return `Deleted Holographic Plate "${target.name}".`;
	}

	deps.setActivePlateId(target.id);
	deps.setNodes(target.nodes);
	deps.setEdges(target.edges);
	deps.setIdeaShards(target.ideaShards ?? []);
	deps.clearSelectionAndPortal();
	deps.flashCamSlate(`HOLOGRAPHIC PLATE · ${target.name.toUpperCase()}`);
	deps.logWhisper(
		`✦ Raised Holographic Plate "${target.name}" (${target.nodes.length} nodes)`,
	);
	return `Switched to the "${target.name}" Holographic Plate (${target.nodes.length} nodes).`;
}
