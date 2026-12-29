/**
 * Overnight Dream Mode & Anti-Entropy Evolution Scheduler (`dreamer.mjs`).
 *
 * Rotates through a balanced 4-cycle rhythm:
 *   0: Capability Forge (Tier 2 MCP Tool or Tier 1 Artifact)
 *   1: Visual & Spatial 3D Evolution (Tier 3 — visually grounded via screenshot)
 *   2: Functional / Pipeline / Glasses / Diagnostics Evolution (Tier 3)
 *   3: Consolidation & Debt-Reduction (Tier 3 — ZERO new features!)
 *
 * Two-stage selection: Multimodal Dreamer (3 proposals) -> Warden Critic
 * (anti-oscillation, duplication, risk/impact gating) -> Forge execution.
 */

import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { normalizeChatUrl, stripThinkBlocks } from "./coder.mjs";

export const CYCLE_MODES = ["capability", "visual", "functional", "consolidation"];

export function getCycleMode(cycleIndex) {
	return CYCLE_MODES[((cycleIndex % 4) + 4) % 4];
}

/**
 * Deterministic Warden Critic enforcement layer:
 *   - Rejects duplicates matching recent journal titles/slugs
 *   - Anti-oscillation: rejects proposals touching files modified in the last
 *     2 promoted cycles (unless cycleMode is "consolidation" or bugfix)
 *   - Rejects oversized diffs (> maxDiffLines)
 *   - Rejects new UI/features during Consolidation cycle (cycle 3)
 *   - Enforces quality bar: impact >= 7 && risk <= 5
 */
export function selectWinningProposal({
	proposals = [],
	journal = [],
	maxDiffLines = 280,
	cycleMode = "functional",
	allowTier1 = true,
	allowTier2 = true,
	allowTier3 = true,
}) {
	const recentPromoted = journal
		.filter((j) => j.status === "promoted")
		.slice(-2);
	const hotFiles = new Set(
		recentPromoted.flatMap((j) => j.filesChanged ?? []).map((f) => String(f).toLowerCase()),
	);
	const seenTitles = new Set(
		journal.slice(-30).map((j) => String(j.title ?? "").toLowerCase().trim()),
	);

	const evaluations = [];
	const accepted = [];

	for (const p of proposals) {
		const title = String(p?.title ?? "").trim();
		const tier = typeof p?.tier === "string" ? p.tier.trim() : "";
		const impact = Number(p?.impact ?? 0);
		const simplicity = Number(p?.simplicity ?? 0);
		const novelty = Number(p?.novelty ?? 0);
		const risk = Number(p?.risk ?? 10);
		const estLines = Number(p?.estimatedDiffLines ?? 0);
		const targets = Array.isArray(p?.targetFiles)
			? p.targetFiles.map((f) => String(f).toLowerCase())
			: [];
		const addsFeature = Boolean(p?.addsNewFeature);

		const rejects = [];
		if (!title) rejects.push("missing_title");
		if (tier === "artifact" && !allowTier1) rejects.push("tier_disabled (artifact)");
		if (tier === "mcp_tool" && !allowTier2) rejects.push("tier_disabled (mcp_tool)");
		if (tier === "self_evolution" && !allowTier3) rejects.push("tier_disabled (self_evolution)");
		if (tier && !["artifact", "mcp_tool", "self_evolution"].includes(tier)) {
			rejects.push(`invalid_tier (${tier})`);
		}
		if (seenTitles.has(title.toLowerCase())) rejects.push("duplicate_recent_title");
		if (estLines > maxDiffLines) rejects.push(`diff_too_large (${estLines}>${maxDiffLines})`);
		if (cycleMode === "consolidation" && addsFeature) {
			rejects.push("consolidation_forbids_new_features");
		}
		if (cycleMode !== "consolidation" && targets.length > 0) {
			const osc = targets.filter((t) => hotFiles.has(t));
			if (osc.length > 0) {
				rejects.push(`anti_oscillation (${osc.join(", ")})`);
			}
		}
		if (impact < 7) rejects.push(`low_impact (${impact}<7)`);
		if (risk > 5) rejects.push(`high_risk (${risk}>5)`);

		const score = impact * 2 + simplicity + novelty - risk * 1.5;
		const ev = { proposal: p, score, rejects, ok: rejects.length === 0 };
		evaluations.push(ev);
		if (ev.ok) accepted.push(ev);
	}

	accepted.sort((a, b) => b.score - a.score);
	return {
		winner: accepted[0]?.proposal ?? null,
		evaluations,
		reason: accepted[0]
			? `Selected "${accepted[0].proposal.title}" (score ${accepted[0].score.toFixed(1)})`
			: "No proposal passed Warden Critic guardrails.",
	};
}

export function buildMorningBriefing(journal = [], sinceMs = 0) {
	const entries = journal.filter((j) => Number(j.timestamp ?? 0) >= sinceMs);
	const promoted = entries.filter((j) => j.status === "promoted");
	const mcpTools = promoted.filter((j) => j.tier === "mcp_tool");
	const consolidationWins = promoted.filter((j) => j.cycleType === "consolidation");
	const rejected = entries.filter(
		(j) =>
			j.status === "rejected_by_critic" ||
			j.status === "rejected_by_vision" ||
			j.status === "failed_gate",
	);
	const rolledBack = entries.filter((j) => j.status === "rolled_back");
	const scored = promoted.filter((j) => typeof j.visualScore === "number");
	const avgVisualScore =
		scored.length > 0
			? Number(
					(
						scored.reduce((acc, j) => acc + Number(j.visualScore), 0) /
						scored.length
					).toFixed(2),
				)
			: null;

	return {
		since: sinceMs,
		totalCycles: entries.length,
		promotedCount: promoted.length,
		newMcpToolsCount: mcpTools.length,
		consolidationCount: consolidationWins.length,
		rejectedCount: rejected.length,
		rolledBackCount: rolledBack.length,
		avgVisualScore,
		promoted: promoted.map((j) => ({
			id: j.id,
			title: j.title,
			tier: j.tier,
			cycleType: j.cycleType,
			commitHash: j.commitHash,
			rollbackTag: j.rollbackTag,
			visualScore: j.visualScore,
			snapshotFile: j.snapshotFile,
		})),
		summary:
			promoted.length === 0
				? `Quiet night: ${entries.length} cycle(s) ran, 0 promoted (${rejected.length} rejected, ${rolledBack.length} rolled back).`
				: `Overnight summary: ${promoted.length} evolution(s) promoted (${mcpTools.length} new MCP tool(s), ${consolidationWins.length} consolidation win(s))` +
					(avgVisualScore !== null ? `, avg visual score ${avgVisualScore}/10` : "") +
					`, ${rejected.length} rejected, ${rolledBack.length} rolled back.`,
	};
}

export class DreamEngine {
	constructor({
		repoRoot,
		emit,
		deployMission,
		getLlmConfig,
		chatFn,
		onPromotion,
	}) {
		this.repoRoot = repoRoot;
		this.emit = emit;
		this.deployMission = deployMission;
		this.getLlmConfig = getLlmConfig;
		this.chatFn = chatFn;
		this.onPromotion = onPromotion;

		this.evoDir = path.join(repoRoot, ".observatory-evolution");
		this.journalPath = path.join(this.evoDir, "journal.jsonl");
		this.roadmapPath = path.join(this.evoDir, "roadmap.json");
		this.snapshotsDir = path.join(this.evoDir, "snapshots");

		this.config = {
			enabled: false,
			intervalMinutes: 18,
			maxCyclesPerRun: 28,
			maxDiffLines: 280,
			allowTier1: true,
			allowTier2: true,
			allowTier3: true,
			quietHoursVoice: true,
			pauseWhenUserActiveMinutes: 4,
		};

		this.phase = "sleeping";
		this.cycleIndex = 0;
		this.cyclesInRun = 0;
		this.nextCycleAt = null;
		this.lastUserActivityAt = 0;
		this.osContext = {};
		this._timer = null;
		this._running = false;
		this._pendingUpdates = new Map();
	}

	_ensureDirs() {
		mkdirSync(this.snapshotsDir, { recursive: true });
	}

	queueRoadmapItem(item) {
		this._ensureDirs();
		let list = [];
		if (existsSync(this.roadmapPath)) {
			try {
				const parsed = JSON.parse(readFileSync(this.roadmapPath, "utf8"));
				if (Array.isArray(parsed)) list = parsed;
			} catch {
				// reset malformed roadmap
			}
		}
		const specText = String(item.specification ?? item.spec ?? item.description ?? "").slice(0, 1200);
		const entry = {
			id: `rm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
			tier: item.tier === "artifact" || item.tier === "self_evolution" ? item.tier : "mcp_tool",
			priority: item.priority || "high",
			title: String(item.title || "MCP Blind-Spot Sensor").slice(0, 84),
			signal: String(item.signal || "").slice(0, 200),
			forecastId: item.forecastId ? String(item.forecastId) : undefined,
			sourceUrl: item.sourceUrl ? String(item.sourceUrl) : undefined,
			specification: specText,
			spec: specText,
			createdAt: Date.now(),
		};
		// Deduplicate by title/signal
		const normTitle = entry.title.toLowerCase();
		list = [
			entry,
			...list.filter((x) => String(x?.title ?? "").toLowerCase() !== normTitle),
		].slice(0, 24);
		writeFileSync(this.roadmapPath, JSON.stringify(list, null, 2), "utf8");
		return entry;
	}

	drainRoadmapForTitle(title) {
		const norm = String(title ?? "")
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, " ")
			.trim();
		if (!norm || !existsSync(this.roadmapPath)) return false;
		const items = this.readRoadmap();
		if (items.length === 0) return false;
		const normSlug = (s) =>
			String(s ?? "")
				.trim()
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, " ")
				.trim();
		const next = items.filter((item) => {
			if (typeof item === "string") {
				return normSlug(item) !== norm;
			}
			const t = normSlug(item?.title);
			const sig = normSlug(item?.signal);
			if (t && t === norm) return false;
			if (sig && sig === norm) return false;
			return true;
		});
		if (next.length !== items.length) {
			this.writeRoadmap(next);
			return true;
		}
		return false;
	}

	readJournal(limit = 30) {
		if (!existsSync(this.journalPath)) return [];
		const lines = readFileSync(this.journalPath, "utf8")
			.split("\n")
			.map((l) => l.trim())
			.filter(Boolean);
		const parsed = [];
		for (const line of lines) {
			try {
				parsed.push(JSON.parse(line));
			} catch {
				// skip malformed line
			}
		}
		return limit > 0 ? parsed.slice(-limit) : parsed;
	}

	appendJournal(entry) {
		this._ensureDirs();
		const seq = this.readJournal(0).length + 1;
		const pending = entry?.id ? this._pendingUpdates.get(entry.id) : undefined;
		if (pending && entry?.id) this._pendingUpdates.delete(entry.id);
		const full = {
			seq,
			timestamp: Date.now(),
			...entry,
			...(pending ? { ...pending, updatedAt: Date.now() } : {}),
		};
		appendFileSync(this.journalPath, `${JSON.stringify(full)}\n`, "utf8");
		if (full.status === "promoted" && full.title) {
			this.drainRoadmapForTitle(full.title);
		}
		return full;
	}

	updateJournalEntry(id, patch = {}) {
		if (!id) return null;
		const entries = this.readJournal(0);
		let idx = -1;
		for (let i = entries.length - 1; i >= 0; i--) {
			if (entries[i]?.id === id) {
				idx = i;
				break;
			}
		}
		if (idx === -1) {
			const prev = this._pendingUpdates.get(id) ?? {};
			this._pendingUpdates.set(id, { ...prev, ...patch });
			return null;
		}
		const updated = {
			...entries[idx],
			...patch,
			updatedAt: Date.now(),
		};
		entries[idx] = updated;
		this._ensureDirs();
		writeFileSync(
			this.journalPath,
			entries.map((e) => JSON.stringify(e)).join("\n") + "\n",
			"utf8",
		);
		if (patch.status === "promoted" && updated?.title) {
			this.drainRoadmapForTitle(updated.title);
		}
		this.emit?.("dream_journal_updated", updated);
		this.emit?.("dream_status", this.getStatus());
		if (updated.status === "promoted") {
			this.onPromotion?.(updated);
		}
		return updated;
	}

	readRoadmap() {
		if (!existsSync(this.roadmapPath)) return [];
		try {
			const data = JSON.parse(readFileSync(this.roadmapPath, "utf8"));
			return Array.isArray(data) ? data : [];
		} catch {
			return [];
		}
	}

	writeRoadmap(items) {
		this._ensureDirs();
		const normalized = Array.isArray(items) ? items : [];
		writeFileSync(this.roadmapPath, JSON.stringify(normalized, null, 2), "utf8");
		return normalized;
	}

	getRepoInventory() {
		const pluginsDir = path.join(this.repoRoot, "src", "lib", "extensions", "plugins");
		let repoPlugins = [];
		if (existsSync(pluginsDir)) {
			try {
				repoPlugins = readdirSync(pluginsDir)
					.filter(
						(f) =>
							f.endsWith(".ts") &&
							!f.endsWith(".d.ts") &&
							!f.endsWith(".example.ts"),
					)
					.sort()
					.map((f) => `src/lib/extensions/plugins/${f}`);
			} catch {
				// ignore
			}
		}
		const mcpDir = path.join(this.repoRoot, "workspace", "mcp-tools");
		let mcpTools = [];
		if (existsSync(mcpDir)) {
			try {
				mcpTools = readdirSync(mcpDir, { withFileTypes: true })
					.filter((e) => e.isDirectory())
					.map((e) => `workspace/mcp-tools/${e.name}`)
					.sort();
			} catch {
				// ignore
			}
		}
		return { repoPlugins, mcpTools };
	}

	shouldSuppressVoice() {
		return Boolean(this.config.enabled && this.config.quietHoursVoice);
	}

	markUserActive() {
		this.lastUserActivityAt = Date.now();
	}

	setOsContext(ctx) {
		this.osContext = ctx || {};
	}

	getStatus() {
		const journal = this.readJournal(0);
		return {
			config: this.config,
			phase: this.phase,
			cycleIndex: this.cycleIndex,
			cyclesInRun: this.cyclesInRun,
			nextCycleMode: getCycleMode(this.cycleIndex),
			nextCycleAt: this.nextCycleAt,
			quietVoiceActive: this.shouldSuppressVoice(),
			stats: {
				total: journal.length,
				promoted: journal.filter((j) => j.status === "promoted").length,
				rejected: journal.filter(
					(j) =>
						j.status === "rejected_by_critic" ||
						j.status === "rejected_by_vision" ||
						j.status === "failed_gate",
				).length,
				rolledBack: journal.filter((j) => j.status === "rolled_back").length,
			},
		};
	}

	updateConfig(patch = {}) {
		const wasEnabled = this.config.enabled;
		const next = { ...this.config };
		if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
		if (typeof patch.intervalMinutes === "number") {
			next.intervalMinutes = Math.max(5, Math.min(120, Math.round(patch.intervalMinutes)));
		}
		if (typeof patch.maxCyclesPerRun === "number") {
			next.maxCyclesPerRun = Math.max(1, Math.min(200, Math.round(patch.maxCyclesPerRun)));
		}
		if (typeof patch.maxDiffLines === "number") {
			next.maxDiffLines = Math.max(40, Math.min(1000, Math.round(patch.maxDiffLines)));
		}
		for (const k of ["allowTier1", "allowTier2", "allowTier3", "quietHoursVoice"]) {
			if (typeof patch[k] === "boolean") next[k] = patch[k];
		}
		if (!wasEnabled && next.enabled) {
			this.cyclesInRun = 0;
		}
		this.config = next;
		this._reschedule();
		this.emit?.("dream_status", this.getStatus());
		return this.getStatus();
	}

	_reschedule() {
		if (this._timer) {
			clearTimeout(this._timer);
			this._timer = null;
		}
		if (!this.config.enabled) {
			this.nextCycleAt = null;
			if (!this._running) this.phase = "sleeping";
			return;
		}
		const delayMs = this.config.intervalMinutes * 60 * 1000;
		this.nextCycleAt = Date.now() + delayMs;
		this._timer = setTimeout(() => {
			void this.runCycle({ manual: false });
		}, delayMs);
		this._timer.unref?.();
	}

	stop() {
		if (this._timer) {
			clearTimeout(this._timer);
			this._timer = null;
		}
	}

	async _askLlmProposals(cycleMode, journal) {
		const roadmap = this.readRoadmap();
		const { repoPlugins, mcpTools } = this.getRepoInventory();
		const recentSummary = journal
			.slice(-15)
			.map((j) => `- [${j.status}] ${j.cycleType}/${j.tier}: ${j.title}`)
			.join("\n");
		const roadmapText =
			roadmap.length > 0
				? roadmap
						.slice(0, 12)
						.map((item, idx) =>
							typeof item === "string"
								? `${idx + 1}. ${item}`
								: `${idx + 1}. [${item.priority ?? "normal"}/${item.tier ?? "any"}] ${item.title ?? "Untitled"}: ${item.specification ?? item.spec ?? item.description ?? ""}${item.signal ? ` (blind-spot signal: ${item.signal})` : ""}`,
						)
						.join("\n")
				: "(no prioritized roadmap items)";
		const userPrompt =
			`RECENT JOURNAL:\n${recentSummary || "(empty)"}\n\n` +
			`PRIORITIZED ROADMAP (roadmap.json):\n${roadmapText}\n\n` +
			`EXISTING REPO PLUGINS (src/lib/extensions/plugins/*.ts):\n${repoPlugins.join(", ") || "(none)"}\n\n` +
			`EXISTING MCP TOOLS (workspace/mcp-tools/*):\n${mcpTools.join(", ") || "(none)"}\n\n` +
			`OS CONTEXT:\n${JSON.stringify(this.osContext).slice(0, 1400)}`;

		if (this.chatFn) {
			return this.chatFn({
				cycleMode,
				journal,
				osContext: this.osContext,
				roadmap,
				repoPlugins,
				mcpTools,
				userPrompt,
			});
		}
		const cfg = this.getLlmConfig?.();
		const url = normalizeChatUrl(cfg?.baseUrl ?? "");
		if (!url || !cfg?.model) return [];

		const system =
			`You are Observatory OS Dreamer. Current anti-entropy cycle mode: ${cycleMode.toUpperCase()}.\n` +
			(cycleMode === "consolidation"
				? "ZERO new features allowed! Propose ONLY cleanup, tests, warning fixes, or helper extraction."
				: cycleMode === "capability"
					? "Propose useful new Tier 2 MCP tools or Tier 1 artifacts."
					: cycleMode === "visual"
						? "Propose tasteful 3D/spatial visual upgrades (prefer src/lib/extensions/plugins/*.ts!)."
						: "Propose focused functional, pipeline, diagnostics, or glasses improvements.") +
			"\nPrioritize pending items from PRIORITIZED ROADMAP when compatible with the cycle mode, and reference real paths from EXISTING REPO PLUGINS / EXISTING MCP TOOLS instead of guessing filenames blind." +
			"\nReturn ONLY a JSON array of 3 proposals: " +
			'[{"tier":"artifact|mcp_tool|self_evolution","title":"...","specification":"...","targetFiles":[],"addsNewFeature":false,"impact":8,"simplicity":8,"novelty":7,"risk":3,"estimatedDiffLines":80}]';

		const V = {
			model: cfg.model,
			temperature: 0.5,
			...(typeof cfg.maxTokens === "number" && cfg.maxTokens > 0
				? { max_tokens: cfg.maxTokens }
				: {}),
			messages: [
				{ role: "system", content: system },
				{
					role: "user",
					content: userPrompt,
				},
			],
		};
		const resp = await fetch(url, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
			},
			signal: AbortSignal.timeout(45_000),
			body: JSON.stringify(V),
		});
		if (!resp.ok) return [];
		const body = await resp.json();
		const text = stripThinkBlocks(body?.choices?.[0]?.message?.content ?? "");
		const m = text.match(/\[[\s\S]*\]/);
		if (!m) return [];
		try {
			const arr = JSON.parse(m[0]);
			return Array.isArray(arr) ? arr : [];
		} catch {
			return [];
		}
	}

	async runCycle({ manual = false } = {}) {
		if (this._running) {
			return { ok: false, error: "Dream cycle already running." };
		}
		if (!manual && this.cyclesInRun >= this.config.maxCyclesPerRun) {
			this.config = { ...this.config, enabled: false };
			this.phase = "sleeping";
			this.nextCycleAt = null;
			this.stop();
			this.emit?.("dream_status", this.getStatus());
			return { ok: true, skipped: "max_cycles_reached" };
		}
		if (!manual && this.lastUserActivityAt > 0) {
			const idleMin = (Date.now() - this.lastUserActivityAt) / 60_000;
			if (idleMin < this.config.pauseWhenUserActiveMinutes) {
				this._reschedule();
				return { ok: true, skipped: "user_active" };
			}
		}

		this._running = true;
		const cycleMode = getCycleMode(this.cycleIndex);
		this.cycleIndex++;
		this.cyclesInRun++;
		this.phase = "dreaming";
		this.emit?.("dream_status", this.getStatus());

		try {
			const journal = this.readJournal(30);
			const proposals = await this._askLlmProposals(cycleMode, journal);
			this.phase = "critiquing";
			this.emit?.("dream_status", this.getStatus());

			const critique = selectWinningProposal({
				proposals,
				journal,
				maxDiffLines: this.config.maxDiffLines,
				cycleMode,
				allowTier1: this.config.allowTier1,
				allowTier2: this.config.allowTier2,
				allowTier3: this.config.allowTier3,
			});

			if (!critique.winner) {
				const entry = this.appendJournal({
					id: `dream-${Date.now().toString(36)}`,
					cycleType: cycleMode,
					tier: "none",
					title: "Skipped cycle",
					rationale: critique.reason,
					status: "rejected_by_critic",
					filesChanged: [],
				});
				this.emit?.("dream_cycle_complete", entry);
				return { ok: true, status: "skipped", entry, critique };
			}

			const win = critique.winner;
			this.phase = "forging";
			this.emit?.("dream_status", this.getStatus());

			const deployed = await this.deployMission({
				tier: win.tier,
				title: win.title,
				specification: win.specification,
				targetFiles: win.targetFiles ?? [],
				userInitiated: manual,
			});

			const entry = this.appendJournal({
				id: deployed?.mission?.id ?? `dream-${Date.now().toString(36)}`,
				cycleType: cycleMode,
				tier: win.tier,
				title: win.title,
				rationale: critique.reason,
				status: deployed?.ok ? "queued" : "failed_gate",
				filesChanged: win.targetFiles ?? [],
			});
			this.emit?.("dream_cycle_complete", entry);
			return { ok: Boolean(deployed?.ok), entry, mission: deployed?.mission };
		} finally {
			this._running = false;
			this.phase = "sleeping";
			this._reschedule();
			this.emit?.("dream_status", this.getStatus());
		}
	}
}
