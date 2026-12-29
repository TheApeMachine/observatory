/**
 * Voice tool dispatcher for all Observatory OS voice tools (workspace inspect,
 * delegation, memories, camera, council, board tidy, approvals, web search,
 * briefing, shards, curiosity threads, portal sculpting, plates, forge MCP,
 * vision glance, room lighting, holodeck, forecasts, epistemic map, cognitive
 * mirror, hand gestures, pilot ergonomics, cockpit mode, gravity mount).
 */
import {
	adaptCadenceFromSignal,
	formatErgonomicsForBrain,
} from "./ergonomics";
import type {
	CognitiveLens,
	CuriosityThread,
	EpistemicClaim,
	ForecastHypothesis,
	GhostProposal,
	GraphNode,
	HolodeckSimulation,
	HolographicPlate,
	IdeaShard,
	OsIncident,
	OsMemoryEntry,
	OsTask,
	PilotErgonomicsProfile,
	WorldIntelItem,
} from "./graph-ir";
import {
	matchCuriosityThreads,
	retrieveHybridMemories,
} from "./memory-graph";
import { createStarterEdges, createStarterNodes } from "./os-runtime";
import {
	computeNodePatina,
	findArchiveEligibleNodes,
	nodeToArchiveMemory,
} from "./patina";
import {
	type RoomLightingScene,
	triggerRoomLightingBridge,
} from "./vision-glance";
import { handleForecastOrEpistemicVoiceTool } from "./voice-forecast-tools";
import type { DreamStatus } from "../services/codingBridge";
import {
	mountMarkdownVaultFn,
	scanLocalGitReposFn,
} from "../server/gravity-bridge";
import { executeHttpSourceNode } from "../server/runtime-bridge";

export interface VoiceCoreToolDeps {
	getNodes: () => GraphNode[];
	getIncidents: () => OsIncident[];
	getTasks: () => OsTask[];
	getIntelFeed: () => WorldIntelItem[];
	getMemories: () => OsMemoryEntry[];
	getDreamStatus: () => DreamStatus | null;
	getIdleIntervalSec: () => number;
	setIdleCountdown: (sec: number) => void;
	reflectG2Hud: (tag: "VOX" | "ARCH", text: string, ttlMs?: number) => void;
	enqueueUserGoal: (
		goal: string,
		opts?: {
			fromVoice?: boolean;
			speakReply?: boolean;
			keepDuplexAlive?: boolean;
		},
	) => void;
	upsertMemories: (incoming: OsMemoryEntry[]) => void;
	triggerMemoryRecall: (id?: string, label?: string) => void;
	setVisualDensity: (d: "minimal" | "balanced" | "cinema") => void;
	setSkyViewActive: (v: boolean) => void;
	triggerCamSlot: (slot: 1 | 2 | 3 | 4, hardCut: boolean) => void;
	setSelectedId: (id: string | null) => void;
	handleConveneCouncil: (topic?: string) => void;
	handleTidyBoard: () => void;
	getGhostProposal: () => GhostProposal | null;
	approveGhost: () => void;
	clearGhostProposal: () => void;
	getFirstPendingApprovalId: () => string | undefined;
	resolveApprovalGate: (gateId: string, itemId: string, approved: boolean) => void;
	sendBriefingCommand: (cue: "start" | "next" | "skip" | "fix") => void;
	getIdeaShards: () => IdeaShard[];
	setIdeaShards: (fn: (prev: IdeaShard[]) => IdeaShard[]) => void;
	precipitateIdeaShards: (shards: IdeaShard[]) => void;
	enrichShardToLiquid: (shard: IdeaShard) => Promise<IdeaShard>;
	commitShardToSolid: (
		shard: IdeaShard,
		commitAs: "pipeline" | "portal",
	) => string;
	getThreads: () => CuriosityThread[];
	upsertCuriosityThreads: (
		incoming: Array<{
			title: string;
			summary: string;
			lifecycle: CuriosityThread["lifecycle"];
			nextQuestion?: string;
		}>,
	) => void;
	sculptAppPortal: (instruction: string, portalTitle?: string) => Promise<string>;
	switchHolographicPlate: (
		action: "list" | "switch" | "create" | "delete",
		name?: string,
		description?: string,
	) => string;
	deployMcpConnector: (title: string, specification: string) => void;
	recordDeskRevealIfAway: (kind: string, title: string) => void;
	runVisionGlance: (
		source: "camera" | "screen",
		question?: string,
		action?: "shard" | "pipeline" | "inspect",
	) => Promise<string>;
	getRoomBridgeUrl: () => string;
	setErgonomics: (
		fn: (prev: PilotErgonomicsProfile) => PilotErgonomicsProfile,
	) => void;
	getErgonomics: () => PilotErgonomicsProfile;
	flashCamSlate: (label: string) => void;
	playFoley: (
		kind: "artifact_click" | "shard_chime" | "gate_pulse" | "gesture_snap",
		pan?: number,
	) => void;
	runHolodeckSimulation: (
		action: "start" | "poke_variable" | "status" | "clear",
		question?: string,
		variable?: string,
		value?: string,
	) => Promise<string>;
	getForecasts: () => ForecastHypothesis[];
	upsertForecasts: (incoming: ForecastHypothesis[]) => void;
	openOrUpdateForecastLedgerPortal: (
		list?: ForecastHypothesis[],
		openModal?: boolean,
	) => string;
	setHolodeck: (session: HolodeckSimulation | null) => void;
	triggerIdleMissionNow: (manual?: boolean) => Promise<void>;
	getEpistemicClaims: () => EpistemicClaim[];
	setEpistemicClaims: (fn: (prev: EpistemicClaim[]) => EpistemicClaim[]) => void;
	applyCognitiveLens: (
		mode: "rubber_duck" | "lens" | "steelman" | "reset",
		lens?: CognitiveLens,
		assumption?: string,
	) => string;
	toggleHandGestures: (enabled: boolean) => Promise<string>;
	controlHeadTracking: (
		action: "enable" | "disable" | "toggle" | "recenter",
	) => Promise<string>;
	synthesizeMicroTool: (topic: string) => Promise<string>;
	setZeroChromeMode: (on: boolean) => void;
	getPlates: () => HolographicPlate[];
	addPlates: (newPlates: HolographicPlate[]) => void;
	removeArchivedNodes: (staleIds: Set<string>) => void;
}

export async function executeVoiceCoreTool(
	name: string,
	args: Record<string, unknown>,
	deps: VoiceCoreToolDeps,
): Promise<string> {
	if (name === "os_inspect_workspace") {
		const focus = String(args.focus ?? "all").toLowerCase();
		const parts: string[] = [];
		const curNodes = deps.getNodes();
		if (focus === "all" || focus === "nodes") {
			const list = curNodes
				.slice(0, 14)
				.map((n) => `${n.label} (${n.runtimeState.status})`);
			parts.push(`Nodes (${curNodes.length}): ${list.join(", ") || "none"}`);
		}
		if (focus === "all" || focus === "incidents") {
			const open = deps
				.getIncidents()
				.filter((i) => i.status !== "resolved" && i.status !== "suppressed");
			parts.push(
				`Open incidents (${open.length}): ${
					open
						.slice(0, 5)
						.map((i) => `${i.title}: ${i.message}`)
						.join("; ") || "none"
				}`,
			);
		}
		if (focus === "all" || focus === "tasks") {
			const active = deps
				.getTasks()
				.filter((t) => t.status === "running" || t.status === "queued");
			parts.push(
				`Active tasks (${active.length}): ${
					active
						.slice(0, 5)
						.map((t) => `${t.title} [${t.status}]`)
						.join("; ") || "none"
				}`,
			);
		}
		if (focus === "all" || focus === "intel") {
			parts.push(
				`Latest intel: ${
					deps
						.getIntelFeed()
						.slice(0, 5)
						.map((h) => h.title)
						.join("; ") || "none"
				}`,
			);
		}
		if (focus === "all" || focus === "memories") {
			const mems = deps.getMemories();
			parts.push(
				`Memories (${mems.length}): ${
					mems
						.slice(-6)
						.map((m) => `${m.key}=${m.value}`)
						.join("; ") || "none"
				}`,
			);
		}
		if (focus === "all" || focus === "dream") {
			const ds = deps.getDreamStatus();
			parts.push(
				ds
					? `Dream Mode: ${ds.config.enabled ? "ON" : "OFF"} (${ds.phase}, promoted=${ds.stats.promoted})`
					: "Dream Mode: offline",
			);
		}
		return parts.join("\n");
	}
	if (name === "os_delegate_goal") {
		const goal = String(args.goal ?? "").trim();
		const title = String(args.title ?? goal.slice(0, 40)).trim();
		if (!goal) return "No goal provided.";
		deps.setIdleCountdown(deps.getIdleIntervalSec());
		deps.reflectG2Hud("ARCH", title.slice(0, 36), 8000);
		deps.enqueueUserGoal(goal, {
			fromVoice: true,
			speakReply: false,
			keepDuplexAlive: true,
		});
		return `Delegated to Biscuit: "${title}". It is now queued/running on the 3D board.`;
	}
	if (name === "os_remember") {
		const key = String(args.key ?? "").trim();
		const value = String(args.value ?? "").trim();
		const rawCat = String(args.category ?? "fact").toLowerCase();
		const category = (
			rawCat === "preference" || rawCat === "watch" || rawCat === "finding"
				? rawCat
				: "fact"
		) as OsMemoryEntry["category"];
		if (!key || !value) return "Both key and value are required.";
		deps.upsertMemories([
			{
				id: `mem-voice-${Date.now()}`,
				key,
				value,
				category,
				sourceAgent: "Observatory OS",
				updatedAt: Date.now(),
			},
		]);
		return `Saved memory "${key}" = "${value}" (${category}).`;
	}
	if (name === "os_recall") {
		const query = String(args.query ?? "").trim();
		const hits = retrieveHybridMemories(deps.getMemories(), query, {
			limit: 5,
			minScore: 0.15,
		});
		if (hits.length === 0) return `No memories found matching "${query}".`;
		deps.triggerMemoryRecall(hits[0].entry.id, hits[0].entry.key);
		return hits
			.map((h) => `${h.entry.key} (${h.entry.category}): ${h.entry.value}`)
			.join("\n");
	}
	if (name === "os_focus_camera") {
		if (
			typeof args.density === "string" &&
			(args.density === "minimal" ||
				args.density === "balanced" ||
				args.density === "cinema")
		) {
			deps.setVisualDensity(args.density);
		}
		if (typeof args.skyView === "boolean") {
			deps.setSkyViewActive(args.skyView);
		}
		if (typeof args.slot === "number" && args.slot >= 1 && args.slot <= 4) {
			deps.triggerCamSlot(Math.round(args.slot) as 1 | 2 | 3 | 4, false);
		}
		if (typeof args.node === "string" && args.node.trim()) {
			const q = args.node.trim().toLowerCase();
			const hit = deps
				.getNodes()
				.find(
					(n) => n.id.toLowerCase() === q || n.label.toLowerCase().includes(q),
				);
			if (hit) {
				deps.setSelectedId(hit.id);
				return `Focused camera on ${hit.label}.`;
			}
			return `Could not find node matching "${args.node}".`;
		}
		return "Updated camera and view settings.";
	}
	if (name === "os_convene_council") {
		const topic =
			String(args.topic ?? "").trim() || "Current workspace priorities";
		deps.handleConveneCouncil(topic);
		return `Convened Spatial Council to discuss: ${topic}.`;
	}
	if (name === "os_tidy_board") {
		deps.handleTidyBoard();
		return "Tidied and auto-laid out all nodes on the 3D board.";
	}
	if (name === "os_approve_pending") {
		const approved = Boolean(args.approved);
		const gp = deps.getGhostProposal();
		if (gp) {
			if (approved) deps.approveGhost();
			else deps.clearGhostProposal();
			return approved
				? `Approved ghost blueprint: ${gp.summary}.`
				: "Rejected ghost blueprint.";
		}
		const gateKey = deps.getFirstPendingApprovalId();
		if (gateKey?.includes("::")) {
			const [gateId, itemId] = gateKey.split("::");
			deps.resolveApprovalGate(gateId, itemId, approved);
			return approved
				? "Approved pending approval gate item."
				: "Rejected pending approval gate item.";
		}
		return "Nothing is currently waiting for approval.";
	}
	if (name === "os_web_search") {
		const query = String(args.query ?? "").trim();
		if (!query) return "Search query is empty.";
		try {
			const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
			const res = await executeHttpSourceNode({ data: { url, method: "GET" } });
			const body =
				res.ok && res.payloadJson
					? (JSON.parse(res.payloadJson) as Record<string, unknown>)
					: undefined;
			const abstract =
				typeof body?.AbstractText === "string" ? body.AbstractText.trim() : "";
			const topics = Array.isArray(body?.RelatedTopics)
				? (body.RelatedTopics as Array<{ Text?: string }>)
						.flatMap((t) =>
							typeof t?.Text === "string" && t.Text.trim()
								? [t.Text.trim()]
								: [],
						)
						.slice(0, 4)
				: [];
			if (abstract || topics.length > 0) {
				return [abstract, ...topics].filter(Boolean).join("\n");
			}
			return `No instant summary returned for "${query}". You can call os_delegate_goal to run a deeper search.`;
		} catch (err) {
			return `Search failed: ${err instanceof Error ? err.message : "unknown error"}`;
		}
	}
	if (name === "os_start_briefing") {
		const cue = String(args.cue ?? "start").toLowerCase() as
			| "start"
			| "next"
			| "skip"
			| "fix";
		deps.sendBriefingCommand(cue);
		return `Briefing action '${cue}' triggered.`;
	}
	if (name === "os_crystallize_shard") {
		const action = String(args.action ?? "list").toLowerCase();
		if (action === "list") {
			const list = deps.getIdeaShards().filter((s) => s.stage !== "solid");
			if (list.length === 0) return "No floating Idea Shards right now.";
			return list
				.map(
					(s) =>
						`[${s.stage.toUpperCase()}] ${s.title}: ${s.summary}${s.evidence?.length ? ` (${s.evidence.length} findings)` : ""}`,
				)
				.join("\n");
		}
		if (action === "create_vapor") {
			const title = String(args.title ?? "New Idea").trim();
			const summary = String(args.summary ?? title).trim();
			const goal = typeof args.goal === "string" ? args.goal.trim() : undefined;
			const sh: IdeaShard = {
				id: `shard-${Date.now()}`,
				title,
				summary,
				stage: "vapor",
				confidence: 0.9,
				goal,
				createdAt: Date.now(),
				updatedAt: Date.now(),
			};
			deps.precipitateIdeaShards([sh]);
			return `Precipitated Vapor Idea Shard "${title}". Pathfinder is quietly checking evidence in the background.`;
		}
		const q = String(args.shardIdOrTitle ?? args.title ?? "")
			.trim()
			.toLowerCase();
		const shards = deps.getIdeaShards();
		const hit =
			shards.find(
				(s) => s.id.toLowerCase() === q || s.title.toLowerCase().includes(q),
			) ?? shards.filter((s) => s.stage !== "solid").at(-1);
		if (!hit) return "No matching Idea Shard found.";
		if (action === "dismiss") {
			deps.setIdeaShards((prev) => prev.filter((s) => s.id !== hit.id));
			return `Dismissed Idea Shard "${hit.title}".`;
		}
		if (action === "enrich_liquid") {
			const updated = await deps.enrichShardToLiquid(hit);
			return `Enriched "${updated.title}" to Liquid: ${(updated.evidence ?? []).join(" | ")}`;
		}
		if (action === "commit_solid") {
			const commitAs = args.commitAs === "portal" ? "portal" : "pipeline";
			return deps.commitShardToSolid(hit, commitAs);
		}
		return `Unknown shard action: ${action}`;
	}
	if (name === "os_manage_thread") {
		const action = String(args.action ?? "list").toLowerCase();
		if (action === "list") {
			const list = deps.getThreads();
			if (list.length === 0) return "No Curiosity Threads in Memory Sky yet.";
			return list
				.map(
					(th) =>
						`[${th.lifecycle}] ${th.title}: ${th.summary}${th.nextQuestion ? ` (Next: ${th.nextQuestion})` : ""}`,
				)
				.join("\n");
		}
		if (action === "match") {
			const q = String(args.title ?? args.summary ?? "").trim();
			const hits = matchCuriosityThreads(deps.getThreads(), q, 4);
			if (hits.length === 0)
				return `No existing Curiosity Threads match "${q}".`;
			deps.triggerMemoryRecall(hits[0].thread.id, hits[0].thread.title);
			return hits
				.map(
					(h) => `[${h.thread.lifecycle}] ${h.thread.title}: ${h.thread.summary}`,
				)
				.join("\n");
		}
		const title = String(args.title ?? "Curiosity Thread").trim();
		const summary = String(args.summary ?? title).trim();
		const rawLc = String(
			args.lifecycle ?? (action === "advance" ? "active" : "spark"),
		).toLowerCase();
		const lifecycle = (
			["spark", "exploring", "active", "waiting_on_you", "dormant"].includes(
				rawLc,
			)
				? rawLc
				: "spark"
		) as CuriosityThread["lifecycle"];
		deps.upsertCuriosityThreads([
			{
				title,
				summary,
				lifecycle,
				nextQuestion:
					typeof args.nextQuestion === "string" ? args.nextQuestion : undefined,
			},
		]);
		return `Updated Curiosity Thread "${title}" (${lifecycle}) in Memory Sky.`;
	}
	if (name === "os_sculpt_portal") {
		const instruction = String(args.instruction ?? "").trim();
		if (!instruction)
			return "Please tell me how you want to sculpt the App Portal.";
		const portalTitle =
			typeof args.portalTitle === "string" ? args.portalTitle : undefined;
		return await deps.sculptAppPortal(instruction, portalTitle);
	}
	if (name === "os_switch_plate") {
		const action = String(args.action ?? "list").toLowerCase() as
			| "list"
			| "switch"
			| "create"
			| "delete";
		return deps.switchHolographicPlate(
			action,
			typeof args.name === "string" ? args.name : undefined,
			typeof args.description === "string" ? args.description : undefined,
		);
	}
	if (name === "os_forge_connector") {
		const connector = String(args.connector ?? "mcp-connector").trim();
		const spec = String(args.specification ?? "").trim();
		if (!spec)
			return "Please describe what the connector should read or draft.";
		deps.deployMcpConnector(
			`MCP Connector: ${connector}`,
			`${spec}\nWarden Containment Rule: Read/research/draft operations may run autonomously; any send/delete/write/spend action MUST require explicit Warden approval.`,
		);
		deps.reflectG2Hud("ARCH", `FORGE MCP: ${connector.slice(0, 18)}`, 6000);
		deps.recordDeskRevealIfAway("MCP", connector);
		return `Deployed Forge Tier 2 MCP connector mission for "${connector}" under Warden containment.`;
	}
	if (name === "os_vision_glance") {
		const source = args.source === "screen" ? "screen" : "camera";
		const question =
			typeof args.question === "string" ? args.question : undefined;
		const action =
			args.action === "pipeline" || args.action === "inspect"
				? args.action
				: "shard";
		return await deps.runVisionGlance(source, question, action);
	}
	if (name === "os_room_lighting") {
		const scene = (
			[
				"eclipse",
				"warm_tungsten",
				"approval_pulse",
				"daylight",
				"midnight",
			].includes(String(args.scene))
				? String(args.scene)
				: "warm_tungsten"
		) as RoomLightingScene;
		const dur =
			typeof args.durationMin === "number" ? args.durationMin : undefined;
		if (scene === "eclipse") {
			deps.setVisualDensity("minimal");
			deps.setErgonomics((p) => adaptCadenceFromSignal(p, "eclipse"));
			deps.flashCamSlate(`FOCUS ECLIPSE${dur ? ` · ${dur} MIN` : ""}`);
		} else if (scene === "approval_pulse") {
			deps.playFoley("gate_pulse", 0);
		}
		const res = await triggerRoomLightingBridge(deps.getRoomBridgeUrl(), scene, {
			durationMin: dur,
		});
		return res.detail;
	}
	if (name === "os_holodeck_simulate") {
		const action = (
			["start", "poke_variable", "status", "clear"].includes(
				String(args.action),
			)
				? String(args.action)
				: "start"
		) as "start" | "poke_variable" | "status" | "clear";
		return await deps.runHolodeckSimulation(
			action,
			typeof args.question === "string" ? args.question : undefined,
			typeof args.variable === "string" ? args.variable : undefined,
			typeof args.value === "string" ? args.value : undefined,
		);
	}
	if (name === "os_forecast_ledger" || name === "os_epistemic_map") {
		const out = handleForecastOrEpistemicVoiceTool(name, args, {
			getForecasts: deps.getForecasts,
			upsertForecasts: deps.upsertForecasts,
			openOrUpdateForecastLedgerPortal: deps.openOrUpdateForecastLedgerPortal,
			setHolodeck: deps.setHolodeck,
			triggerIdleMissionNow: deps.triggerIdleMissionNow,
			getEpistemicClaims: deps.getEpistemicClaims,
			setEpistemicClaims: deps.setEpistemicClaims,
			enqueueUserGoal: deps.enqueueUserGoal,
			playFoley: deps.playFoley,
		});
		if (out !== null) return out;
	}
	if (name === "os_cognitive_mirror") {
		const mode = (
			["rubber_duck", "lens", "steelman", "reset"].includes(String(args.mode))
				? String(args.mode)
				: "lens"
		) as "rubber_duck" | "lens" | "steelman" | "reset";
		return deps.applyCognitiveLens(
			mode,
			typeof args.lens === "string" ? (args.lens as CognitiveLens) : undefined,
			typeof args.assumption === "string" ? args.assumption : undefined,
		);
	}
	if (name === "os_hand_gestures") {
		return await deps.toggleHandGestures(Boolean(args.enabled));
	}
	if (name === "os_head_tracking") {
		const raw = String(args.action ?? "toggle").toLowerCase();
		const action = (
			raw === "enable" ||
			raw === "disable" ||
			raw === "recenter" ||
			raw === "toggle"
				? raw
				: "toggle"
		) as "enable" | "disable" | "toggle" | "recenter";
		return await deps.controlHeadTracking(action);
	}
	if (name === "os_pilot_ergonomics") {
		const action = String(args.action ?? "inspect").toLowerCase();
		if (action === "inspect") {
			return `Pilot Ergonomics: ${formatErgonomicsForBrain(deps.getErgonomics())}`;
		}
		if (action === "tune") {
			deps.setErgonomics((prev) => ({
				...prev,
				preferredVerbosity:
					args.verbosity === "terse" ||
					args.verbosity === "balanced" ||
					args.verbosity === "expansive"
						? args.verbosity
						: prev.preferredVerbosity,
				humorLevel:
					typeof args.humor === "number"
						? Math.max(0, Math.min(1, args.humor))
						: prev.humorLevel,
				updatedAt: Date.now(),
			}));
			return `Tuned pilot cadence: ${formatErgonomicsForBrain(deps.getErgonomics())}`;
		}
		const topic =
			typeof args.topic === "string" && args.topic.trim()
				? args.topic.trim()
				: deps.getErgonomics().frictionPatterns[0]?.label ||
					"Daily Comparison Dashboard";
		return await deps.synthesizeMicroTool(topic);
	}
	if (name === "os_cockpit_mode") {
		const on = Boolean(args.enabled);
		deps.setZeroChromeMode(on);
		deps.flashCamSlate(on ? "ZERO-CHROME COCKPIT · PURE 3D" : "HUD RESTORED");
		return on
			? "Entered Zero-Chrome Cockpit Mode. All floating HUD panels are hidden; press Z or ask me to bring the HUD back anytime."
			: "Restored the Observatory HUD.";
	}
	if (name === "os_gravity_mount") {
		const kind =
			args.kind === "markdown_vault" ? "markdown_vault" : "git_repos";
		const p = typeof args.path === "string" ? args.path : undefined;
		if (kind === "markdown_vault") {
			const res = await mountMarkdownVaultFn({ data: { vaultDir: p } });
			if (!res.ok) return res.error ?? "Failed mounting markdown vault.";
			deps.upsertMemories(res.notes);
			deps.triggerMemoryRecall(res.notes[0]?.id, res.notes[0]?.key);
			deps.playFoley("shard_chime", 0);
			return `Mounted ${res.notes.length} markdown notes from ${res.vaultDir} straight into Memory Sky.`;
		}
		const res = await scanLocalGitReposFn({ data: { rootDir: p } });
		if (!res.ok) return res.error ?? "Failed scanning local git repositories.";
		if (args.createPlates && res.repos.length > 0) {
			const existing = deps.getPlates();
			const toAdd: HolographicPlate[] = [];
			for (const repo of res.repos.slice(0, 4)) {
				const exists = existing.some(
					(pl) => pl.name.toLowerCase() === repo.name.toLowerCase(),
				);
				if (!exists) {
					toAdd.push({
						id: `plate-git-${repo.name}-${Date.now()}`,
						name: repo.name,
						description: `${repo.path} (${repo.branch})`,
						nodes: createStarterNodes(),
						edges: createStarterEdges(),
						ideaShards: [],
						savedAt: Date.now(),
					});
				}
			}
			if (toAdd.length > 0) deps.addPlates(toAdd);
		}
		return `Found ${res.repos.length} git repos in ${res.rootDir}: ${
			res.repos
				.slice(0, 5)
				.map(
					(r) =>
						`${r.name} [${r.branch}${r.dirtyCount ? `, ${r.dirtyCount} dirty` : ""}]`,
				)
				.join("; ") || "none"
		}.`;
	}
	if (name === "os_archive_patina") {
		const action =
			args.action === "archive_stale" ? "archive_stale" : "inspect";
		const hours =
			typeof args.thresholdHours === "number" ? args.thresholdHours : 168;
		if (action === "inspect") {
			const aged = deps
				.getNodes()
				.map((n) => ({ label: n.label, patina: computeNodePatina(n) }))
				.filter((x) => x.patina >= 0.25)
				.sort((a, b) => b.patina - a.patina);
			if (aged.length === 0)
				return "Every node on the table is fresh; zero patina buildup.";
			return `Aging nodes: ${aged
				.slice(0, 6)
				.map((a) => `${a.label} (${Math.round(a.patina * 100)}% patina)`)
				.join(", ")}.`;
		}
		const stale = findArchiveEligibleNodes(deps.getNodes(), hours);
		if (stale.length === 0)
			return `No untouched nodes older than ${hours} hours to archive.`;
		const mems = stale.map(nodeToArchiveMemory);
		const staleIds = new Set(stale.map((n) => n.id));
		deps.upsertMemories(mems);
		deps.removeArchivedNodes(staleIds);
		deps.playFoley("shard_chime", 0);
		return `Drifted ${stale.length} untouched node(s) upward into the Memory Sky archive.`;
	}
	return `Unhandled tool: ${name}`;
}
