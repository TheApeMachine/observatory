#!/usr/bin/env node
/**
 * Observatory OS — External Local Coding Supervisor Daemon (`coding-sidecar`).
 *
 * Runs outside Vite/Nitro on `http://127.0.0.1:8766` so it survives broken
 * self-edits and can autonomously roll git back via its 15s Canary Watchdog.
 */

import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeDiffStats, runCodingAgentLoop } from "./coder.mjs";
import { buildMorningBriefing, DreamEngine } from "./dreamer.mjs";
import {
	killProcessGroup,
	PortAllocator,
	runCommandBounded,
	spawnManaged,
} from "./guard.mjs";
import {
	createSelfEvolutionWorktree,
	listGitRollbackPoints,
	probeMcpTools,
	removeWorktreeCleanly,
	rollbackGitToRef,
	slugify,
	verifyAndPromoteTier3,
	verifyTier1Artifact,
	verifyTier2McpTool,
} from "./verifier.mjs";
import { captureShadowScreenshot } from "./visual-gate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");

const LOCALHOST_ORIGIN_RE = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i;

function resolveCorsForRequest(req) {
	const rawOrigin = String(req?.headers?.origin ?? "").trim();
	if (rawOrigin) {
		if (!LOCALHOST_ORIGIN_RE.test(rawOrigin)) {
			return { allowed: false, headers: {} };
		}
		return {
			allowed: true,
			headers: {
				"Access-Control-Allow-Origin": rawOrigin,
				Vary: "Origin",
				"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
				"Access-Control-Allow-Headers": "Content-Type, Authorization",
			},
		};
	}
	return {
		allowed: true,
		headers: {
			"Access-Control-Allow-Origin": "http://127.0.0.1:3000",
			"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
			"Access-Control-Allow-Headers": "Content-Type, Authorization",
		},
	};
}

function sendJson(res, status, payload, corsHeaders) {
	const hdrs = corsHeaders ?? {
		"Access-Control-Allow-Origin": "http://127.0.0.1:3000",
		"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization",
	};
	res.writeHead(status, { ...hdrs, "Content-Type": "application/json" });
	res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
	let raw = "";
	for await (const chunk of req) raw += chunk;
	if (!raw.trim()) return {};
	return JSON.parse(raw);
}

export function createCodingSidecar(opts = {}) {
	const repoRoot = path.resolve(
		opts.repoRoot ?? process.env.OBSERVATORY_REPO_ROOT ?? DEFAULT_REPO_ROOT,
	);
	const statePath = path.join(repoRoot, ".observatory-coding-state.json");
	const canaryTimeoutMs = Number(
		opts.canaryTimeoutMs ?? process.env.OBSERVATORY_CANARY_TIMEOUT_MS ?? 45_000,
	);
	const autoEvoCooldownMs = Number(opts.autoEvoCooldownMs ?? 90_000);
	const appUrl = opts.appUrl ?? process.env.OBSERVATORY_APP_URL ?? "";
	const chatFn = opts.chatFn;
	const dreamChatFn = opts.dreamChatFn;
	const visionChatFn = opts.visionChatFn;
	const customGates = opts.customGates;

	const portAllocator = new PortAllocator();
	const sseClients = new Set();
	const activeControllers = new Map();
	const managedProcs = new Map(); // toolId -> { proc, port }
	const artifactProcs = new Map(); // missionId -> { proc, port }

	let llmConfig = {
		baseUrl: process.env.OBSERVATORY_LLM_BASE_URL ?? "",
		model: process.env.OBSERVATORY_LLM_MODEL ?? "",
		apiKey: process.env.OBSERVATORY_LLM_API_KEY ?? "",
		providerKind: "openai-compat",
		apiSchema: "chat-completions",
	};

	let state = {
		missions: [],
		tools: [],
		rollbackPoints: [],
	};
	let pendingCanary = null;
	let canaryTimer = null;
	let headlessCanaryTimer = null;
	let tier3Active = false;
	let lastAutoEvoAt = 0;

	const deployInternalMission = async (body) => {
		const tier = body.tier;
		const title = String(body.title || "").trim();
		const specification = String(body.specification || "").trim();
		if (!["artifact", "mcp_tool", "self_evolution"].includes(tier) || !title || !specification) {
			return { ok: false, status: 400, error: "Valid tier, title, and specification required" };
		}
		if (tier === "self_evolution") {
			if (tier3Active) {
				return { ok: false, status: 409, error: "A Tier 3 self-evolution mission is already running." };
			}
			if (!body.userInitiated && Date.now() - lastAutoEvoAt < autoEvoCooldownMs) {
				return { ok: false, status: 429, error: "Autonomous self-evolution cooldown active." };
			}
			lastAutoEvoAt = Date.now();
		}
		const id = Math.random().toString(36).slice(2, 8);
		const mission = {
			id,
			tier,
			title,
			specification,
			targetFiles: Array.isArray(body.targetFiles) ? body.targetFiles : [],
			autoConnectToNodeId: body.autoConnectToNodeId,
			originNodeId: body.originNodeId,
			phase: "queued",
			turn: 0,
			files: [],
			logs: [],
			diffStats: { added: 0, removed: 0, files: [] },
			stages:
				tier === "self_evolution"
					? { static: "pending", tests: "pending", shadow: "pending", canary: "pending" }
					: {},
			createdAt: Date.now(),
			updatedAt: Date.now(),
		};
		state.missions = [mission, ...state.missions].slice(0, 60);
		saveState();
		emit("mission_created", { mission });
		void runMission(mission);
		return { ok: true, status: 202, mission };
	};

	const loadState = () => {
		if (!existsSync(statePath)) return;
		try {
			const parsed = JSON.parse(readFileSync(statePath, "utf8"));
			if (parsed && typeof parsed === "object") {
				state.missions = Array.isArray(parsed.missions) ? parsed.missions : [];
				state.tools = Array.isArray(parsed.tools) ? parsed.tools : [];
				state.rollbackPoints = Array.isArray(parsed.rollbackPoints)
					? parsed.rollbackPoints
					: [];
			}
		} catch {
			// start fresh on corrupt file
		}
	};

	const saveState = () => {
		try {
			writeFileSync(statePath, JSON.stringify(state, null, 2), "utf8");
		} catch {
			// ignore write errors
		}
	};

	const emit = (type, payload = {}) => {
		const msg = `event: ${type}\ndata: ${JSON.stringify({ type, ...payload, ts: Date.now() })}\n\n`;
		for (const res of sseClients) {
			try {
				res.write(msg);
			} catch {
				sseClients.delete(res);
			}
		}
	};

	const dreamEngine = new DreamEngine({
		repoRoot,
		emit,
		deployMission: (input) => deployInternalMission(input),
		getLlmConfig: () => llmConfig,
		chatFn: dreamChatFn,
	});

	const pushLog = (mission, line) => {
		const entry = `${new Date().toISOString().slice(11, 19)} ${line}`;
		mission.logs = [...(mission.logs ?? []).slice(-80), entry];
		mission.updatedAt = Date.now();
		emit("mission_log", { missionId: mission.id, line: entry });
	};

	const updateMission = (mission, patch) => {
		Object.assign(mission, patch, { updatedAt: Date.now() });
		saveState();
		emit("mission_update", { mission });
	};

	const startToolProcess = async (tool) => {
		const existing = managedProcs.get(tool.id);
		if (existing) {
			await killProcessGroup(existing.proc, 800);
			portAllocator.release(existing.port);
			managedProcs.delete(tool.id);
		}
		if (!existsSync(tool.dir)) {
			tool.status = "missing";
			return { ok: false, error: "Tool directory missing" };
		}
		const port = await portAllocator.allocate(3200, 3299);
		const proc = spawnManaged("bash", ["-lc", tool.startCommand || "node server.mjs"], {
			cwd: tool.dir,
			env: { PORT: String(port) },
		});
		tool.port = port;
		tool.mcpUrl = `http://127.0.0.1:${port}/mcp`;
		tool.status = "starting";
		managedProcs.set(tool.id, { proc, port });
		await new Promise((r) => setTimeout(r, 400));
		try {
			const probe = await probeMcpTools(tool.mcpUrl);
			if (probe.ok) {
				tool.tools = probe.tools;
				tool.status = "running";
				saveState();
				emit("mcp_tool_ready", {
					toolServerId: tool.id,
					slug: tool.slug,
					label: tool.label,
					mcpUrl: tool.mcpUrl,
					tools: tool.tools,
				});
				return { ok: true, tool };
			}
			tool.status = "error";
			return { ok: false, error: probe.error };
		} catch (err) {
			tool.status = "error";
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	};

	const executeRollback = async (targetRef, reason = "canary_failed", failedMissionId = null) => {
		if (canaryTimer) {
			clearTimeout(canaryTimer);
			canaryTimer = null;
		}
		if (headlessCanaryTimer) {
			clearTimeout(headlessCanaryTimer);
			headlessCanaryTimer = null;
		}
		const ref =
			targetRef ||
			state.rollbackPoints.find((r) => r.status === "good")?.ref ||
			(await listGitRollbackPoints(repoRoot))[0]?.ref;
		if (!ref) {
			return { ok: false, error: "No known-good git rollback point found." };
		}
		const res = await rollbackGitToRef(repoRoot, ref, failedMissionId);
		if (pendingCanary && (!failedMissionId || pendingCanary.missionId === failedMissionId)) {
			const m = state.missions.find((x) => x.id === pendingCanary.missionId);
			if (m) {
				m.stages = { ...(m.stages ?? {}), canary: "rolled_back" };
				updateMission(m, {
					phase: "rolled_back",
					error: `Auto-rolled back to ${ref}: ${reason}`,
				});
				dreamEngine.updateJournalEntry(m.id, {
					status: "rolled_back",
					rollbackTag: ref,
					error: reason,
					filesChanged: m.files ?? [],
				});
			}
			pendingCanary = null;
		} else if (failedMissionId) {
			const m = state.missions.find((x) => x.id === failedMissionId);
			if (m) {
				m.stages = { ...(m.stages ?? {}), canary: "rolled_back" };
				updateMission(m, { phase: "rolled_back", error: reason });
				dreamEngine.updateJournalEntry(m.id, {
					status: "rolled_back",
					rollbackTag: ref,
					error: reason,
					filesChanged: m.files ?? [],
				});
			}
		}
		saveState();
		emit("self_evolution_rolled_back", {
			ref,
			reason,
			missionId: failedMissionId,
		});
		return { ok: res.ok, ref, error: res.error };
	};

	const promotePendingCanary = (commitHash) => {
		if (!pendingCanary || (commitHash && pendingCanary.commitHash !== commitHash)) {
			return null;
		}
		const done = pendingCanary;
		pendingCanary = null;
		if (canaryTimer) {
			clearTimeout(canaryTimer);
			canaryTimer = null;
		}
		if (headlessCanaryTimer) {
			clearTimeout(headlessCanaryTimer);
			headlessCanaryTimer = null;
		}
		const m = state.missions.find((x) => x.id === done.missionId);
		if (m) {
			m.stages = { ...(m.stages ?? {}), canary: "passed" };
			updateMission(m, { phase: "completed" });
		}
		dreamEngine.updateJournalEntry(done.missionId, {
			status: "promoted",
			commitHash: done.commitHash,
			rollbackTag: done.preMergeRef,
			visualScore: m?.visualScore ?? null,
			visualVerdict: m?.visualVerdict ?? null,
			snapshotFile: m?.snapshotFile ?? null,
			filesChanged: m?.files ?? [],
		});
		emit("self_evolution_promoted", {
			missionId: done.missionId,
			commitHash: done.commitHash,
		});
		return done;
	};

	const runHeadlessCanaryProbe = async (mission, commitHash, preMergeRef) => {
		if (!pendingCanary || pendingCanary.commitHash !== commitHash) return;
		if (sseClients.size > 0) return;

		const explicitTarget =
			appUrl || process.env.OBSERVATORY_APP_URL || "";
		const probeUrl = explicitTarget || "http://127.0.0.1:3000/";
		try {
			const res = await fetch(probeUrl, {
				method: "GET",
				signal: AbortSignal.timeout(4000),
			});
			const bodyText = await res.text().catch(() => "");
			if (!res.ok || !bodyText.includes("<")) {
				await executeRollback(
					preMergeRef,
					`headless_canary_http_${res.status}`,
					mission.id,
				);
				return;
			}
			if (
				opts.headlessPlaywrightCheck === true ||
				process.env.OBSERVATORY_HEADLESS_PLAYWRIGHT === "1"
			) {
				const outSnap = path.join(
					repoRoot,
					".observatory-evolution",
					"snapshots",
					`canary-${mission.id}.png`,
				);
				const shot = await captureShadowScreenshot(probeUrl, outSnap);
				if (
					shot.available &&
					(shot.pageErrors.length > 0 ||
						shot.webglErrors.length > 0 ||
						shot.blankCanvas)
				) {
					await executeRollback(
						preMergeRef,
						`headless_canary_render_error:${shot.pageErrors[0] ?? shot.webglErrors[0] ?? "blank_canvas"}`,
						mission.id,
					);
					return;
				}
			}
			promotePendingCanary(commitHash);
		} catch {
			// If an explicit appUrl was configured and failed to answer, roll back immediately;
			// otherwise let the main canaryTimer await browser reconnection or timeout.
			if (explicitTarget) {
				await executeRollback(
					preMergeRef,
					"headless_canary_unreachable",
					mission.id,
				);
			}
		}
	};

	const armCanaryWatchdog = (mission, commitHash, preMergeRef) => {
		if (canaryTimer) clearTimeout(canaryTimer);
		if (headlessCanaryTimer) clearTimeout(headlessCanaryTimer);
		const deadlineAt = Date.now() + canaryTimeoutMs;
		pendingCanary = { missionId: mission.id, commitHash, preMergeRef, deadlineAt };
		emit("self_evolution_merged", {
			missionId: mission.id,
			commitHash,
			preMergeRef,
			title: mission.title,
			diffStats: mission.diffStats,
			deadlineAt,
		});
		canaryTimer = setTimeout(() => {
			if (pendingCanary && pendingCanary.commitHash === commitHash) {
				void executeRollback(preMergeRef, "canary_timeout", mission.id);
			}
		}, canaryTimeoutMs);
		canaryTimer.unref?.();

		if (sseClients.size === 0 && opts.headlessCanary !== false) {
			const settleMs = Number(
				opts.headlessCanaryDelayMs ??
					Math.min(1500, Math.max(80, Math.floor(canaryTimeoutMs * 0.45))),
			);
			headlessCanaryTimer = setTimeout(() => {
				void runHeadlessCanaryProbe(mission, commitHash, preMergeRef);
			}, settleMs);
			headlessCanaryTimer.unref?.();
		}
	};

	const runMission = async (mission) => {
		const ctrl = new AbortController();
		activeControllers.set(mission.id, ctrl);
		let wtDir = null;
		let branch = null;
		let rootDir = null;

		try {
			if (mission.tier === "artifact") {
				const slug = slugify(mission.title);
				rootDir = path.join(repoRoot, "workspace", "artifacts", `${slug}-${mission.id}`);
				mkdirSync(rootDir, { recursive: true });
				await runCommandBounded("git init -q", { cwd: rootDir, timeoutMs: 8000 });
				mission.artifactDir = rootDir;
			} else if (mission.tier === "mcp_tool") {
				const slug = slugify(mission.title);
				rootDir = path.join(repoRoot, "workspace", "mcp-tools", slug);
				mkdirSync(rootDir, { recursive: true });
				mission.artifactDir = rootDir;
				mission.slug = slug;
			} else {
				tier3Active = true;
				const wt = await createSelfEvolutionWorktree(repoRoot, mission.id, mission.title);
				wtDir = wt.wtDir;
				branch = wt.branch;
				rootDir = wtDir;
				mission.branch = branch;
			}

			updateMission(mission, { phase: "coding" });
			pushLog(mission, `Started ${mission.tier} mission in ${rootDir}`);

			const loopRes = await runCodingAgentLoop({
				mission,
				rootDir,
				llmConfig,
				signal: ctrl.signal,
				chatFn,
				onStep: ({ turn, label }) => {
					mission.turn = turn;
					emit("mission_step", { missionId: mission.id, turn, label });
				},
				onLog: (line) => pushLog(mission, line),
				onVerify: async ({ args, files }) => {
					updateMission(mission, { phase: "verifying", files });
					if (mission.tier === "artifact") {
						const v = await verifyTier1Artifact({
							rootDir,
							args,
							portAllocator,
							signal: ctrl.signal,
							onLog: (l) => pushLog(mission, l),
						});
						if (v.ok && v.proc) {
							artifactProcs.set(mission.id, { proc: v.proc, port: v.port });
						}
						return v;
					}
					if (mission.tier === "mcp_tool") {
						const v = await verifyTier2McpTool({
							rootDir,
							args,
							portAllocator,
							signal: ctrl.signal,
							onLog: (l) => pushLog(mission, l),
						});
						if (v.ok) {
							// Kill and release any previously running Tier 2 MCP server with the same slug
							const priorTools = state.tools.filter((t) => t.slug === mission.slug);
							for (const old of priorTools) {
								const running = managedProcs.get(old.id);
								if (running) {
									await killProcessGroup(running.proc, 1000);
									portAllocator.release(running.port);
									managedProcs.delete(old.id);
								} else if (typeof old.port === "number") {
									portAllocator.release(old.port);
								}
							}
							const toolId = `mcp-${mission.slug}-${mission.id}`;
							const toolEntry = {
								id: toolId,
								slug: mission.slug,
								label: mission.title,
								dir: rootDir,
								port: v.port,
								mcpUrl: v.mcpUrl,
								startCommand: v.startCommand,
								tools: v.tools,
								status: "running",
								createdAt: Date.now(),
							};
							state.tools = [
								...state.tools.filter((t) => t.slug !== mission.slug),
								toolEntry,
							];
							managedProcs.set(toolId, { proc: v.proc, port: v.port });
							saveState();
							emit("mcp_tool_ready", {
								toolServerId: toolId,
								slug: toolEntry.slug,
								label: toolEntry.label,
								mcpUrl: toolEntry.mcpUrl,
								tools: toolEntry.tools,
								autoConnectToNodeId: mission.autoConnectToNodeId,
							});
						}
						return v;
					}
					// Tier 3
					const diffRes = await runCommandBounded("git diff HEAD", {
						cwd: wtDir,
						timeoutMs: 10_000,
					});
					mission.diffStats = computeDiffStats(diffRes.stdout);
					const v = await verifyAndPromoteTier3({
						repoRoot,
						wtDir,
						branch,
						mission,
						args,
						portAllocator,
						signal: ctrl.signal,
						customGates,
						llmConfig,
						visionChatFn,
						onStage: (stage, status) => {
							mission.stages = { ...(mission.stages ?? {}), [stage]: status };
							emit("mission_update", { mission });
						},
						onLog: (l) => pushLog(mission, l),
					});
					return v;
				},
			});

			if (loopRes.cancelled) {
				if (wtDir) await removeWorktreeCleanly(repoRoot, wtDir);
				updateMission(mission, { phase: "cancelled", error: "Cancelled by operator" });
				dreamEngine.updateJournalEntry(mission.id, {
					status: "failed_gate",
					error: "Cancelled by operator",
					filesChanged: loopRes.files ?? [],
				});
				return;
			}

			if (!loopRes.ok) {
				const v = loopRes.verify;
				if (v?.awaitingCleanTree) {
					updateMission(mission, {
						phase: "awaiting_clean_tree",
						error: loopRes.summary,
						stages: v.stages,
						visualScore: v.visualScore ?? null,
						visualVerdict: v.visualVerdict ?? null,
						snapshotFile: v.snapshotFile ?? null,
					});
					dreamEngine.updateJournalEntry(mission.id, {
						status: "awaiting_clean_tree",
						error: loopRes.summary,
						visualScore: v.visualScore ?? null,
						visualVerdict: v.visualVerdict ?? null,
						snapshotFile: v.snapshotFile ?? null,
						filesChanged: loopRes.files ?? [],
					});
					emit("self_evolution_awaiting_clean_tree", {
						missionId: mission.id,
						branch,
						error: loopRes.summary,
					});
					return;
				}
				if (wtDir) await removeWorktreeCleanly(repoRoot, wtDir);
				const visionRejected = Boolean(v?.visualRejected);
				updateMission(mission, {
					phase: "failed",
					error: loopRes.summary,
					files: loopRes.files,
					...(v?.visualScore !== undefined ? { visualScore: v.visualScore } : {}),
					...(v?.visualVerdict !== undefined ? { visualVerdict: v.visualVerdict } : {}),
				});
				dreamEngine.updateJournalEntry(mission.id, {
					status: visionRejected ? "rejected_by_vision" : "failed_gate",
					error: loopRes.summary,
					...(v?.visualScore !== undefined ? { visualScore: v.visualScore } : {}),
					...(v?.visualVerdict !== undefined ? { visualVerdict: v.visualVerdict } : {}),
					filesChanged: loopRes.files ?? [],
				});
				emit("mission_failed", { missionId: mission.id, error: loopRes.summary });
				return;
			}

			// Success paths
			if (mission.tier === "self_evolution") {
				const v = loopRes.verify;
				const changedFiles = v.filesChanged ?? loopRes.files ?? [];
				state.rollbackPoints = [
					{
						ref: v.preMergeRef,
						commitHash: v.preMergeHash,
						missionId: mission.id,
						title: mission.title,
						createdAt: new Date().toISOString(),
						status: "good",
					},
					...state.rollbackPoints,
				].slice(0, 30);
				saveState();
				updateMission(mission, {
					phase: "awaiting_canary",
					summary: loopRes.summary,
					files: changedFiles,
					commitHash: v.commitHash,
					preMergeRef: v.preMergeRef,
					stages: v.stages,
					visualScore: v.visualScore ?? null,
					visualVerdict: v.visualVerdict ?? null,
					snapshotFile: v.snapshotFile ?? null,
				});
				dreamEngine.updateJournalEntry(mission.id, {
					status: "awaiting_canary",
					commitHash: v.commitHash,
					rollbackTag: v.preMergeRef,
					visualScore: v.visualScore ?? null,
					visualVerdict: v.visualVerdict ?? null,
					snapshotFile: v.snapshotFile ?? null,
					filesChanged: changedFiles,
				});
				armCanaryWatchdog(mission, v.commitHash, v.preMergeRef);
			} else {
				updateMission(mission, {
					phase: "completed",
					summary: loopRes.summary,
					files: loopRes.files,
					previewUrl: loopRes.verify?.previewUrl,
					mcpUrl: loopRes.verify?.mcpUrl,
					tools: loopRes.verify?.tools,
				});
				dreamEngine.updateJournalEntry(mission.id, {
					status: "promoted",
					filesChanged: loopRes.files ?? [],
				});
				emit("mission_completed", {
					missionId: mission.id,
					tier: mission.tier,
					artifactDir: mission.artifactDir,
					files: mission.files,
					previewUrl: mission.previewUrl,
					mcpUrl: mission.mcpUrl,
					summary: mission.summary,
				});
			}
		} catch (err) {
			if (wtDir) await removeWorktreeCleanly(repoRoot, wtDir);
			const msg = err instanceof Error ? err.message : String(err);
			updateMission(mission, { phase: "failed", error: msg });
			dreamEngine.updateJournalEntry(mission.id, {
				status: "failed_gate",
				error: msg,
				filesChanged: mission.files ?? [],
			});
			emit("mission_failed", { missionId: mission.id, error: msg });
		} finally {
			activeControllers.delete(mission.id);
			if (mission.tier === "self_evolution") tier3Active = false;
		}
	};

	const sseTickets = new Map(); // ticket -> expiresAt
	const consumeSseTicket = (ticket) => {
		if (!ticket) return false;
		const now = Date.now();
		for (const [k, exp] of sseTickets.entries()) {
			if (exp <= now) sseTickets.delete(k);
		}
		const exp = sseTickets.get(ticket);
		if (!exp || exp <= now) return false;
		sseTickets.delete(ticket);
		return true;
	};

	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		const pathname = url.pathname;
		const cors = resolveCorsForRequest(req);
		if (!cors.allowed) {
			res.writeHead(403, { "Content-Type": "application/json" });
			res.end(
				JSON.stringify({
					ok: false,
					error: "Forbidden: coding-sidecar only accepts localhost origins",
				}),
			);
			return;
		}
		const CORS_HEADERS = cors.headers;

		if (req.method === "OPTIONS") {
			res.writeHead(204, CORS_HEADERS);
			res.end();
			return;
		}

		const requiredBearer = (
			opts.sidecarAuth ??
			process.env.OBSERVATORY_SIDECAR_TOKEN ??
			""
		).trim();
		if (requiredBearer) {
			const headerVal = String(req.headers.authorization ?? "").trim();
			const expected = `Bearer ${requiredBearer}`;
			const isTicketedSse =
				req.method === "GET" &&
				pathname === "/api/events" &&
				consumeSseTicket(url.searchParams.get("ticket") || "");
			if (headerVal !== expected && !isTicketedSse) {
				return sendJson(
					res,
					401,
					{ ok: false, error: "Unauthorized sidecar request" },
					CORS_HEADERS,
				);
			}
		}

		try {
			if (req.method === "POST" && pathname === "/api/sse-ticket") {
				const ticket = crypto.randomBytes(24).toString("hex");
				const expiresInMs = 60_000;
				sseTickets.set(ticket, Date.now() + expiresInMs);
				return sendJson(
					res,
					200,
					{ ok: true, ticket, expiresInMs },
					CORS_HEADERS,
				);
			}

			if (req.method === "GET" && pathname === "/api/health") {
				const rollbackPoints = await listGitRollbackPoints(repoRoot).catch(() => []);
				return sendJson(res, 200, {
					ok: true,
					repoRoot,
					llmConfigured: Boolean(llmConfig.baseUrl && llmConfig.model),
					llmModel: llmConfig.model || null,
					runningMissions: activeControllers.size,
					managedTools: state.tools.filter((t) => t.status === "running").length,
					pendingCanary,
					lastKnownGoodRef:
						rollbackPoints[0]?.ref ?? state.rollbackPoints[0]?.ref ?? null,
				}, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/events") {
				res.writeHead(200, {
					...CORS_HEADERS,
					"Content-Type": "text/event-stream",
					"Cache-Control": "no-cache",
					Connection: "keep-alive",
				});
				res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, pendingCanary })}\n\n`);
				sseClients.add(res);
				req.on("close", () => sseClients.delete(res));
				return;
			}

			if (req.method === "POST" && pathname === "/api/config/llm") {
				const body = await readJsonBody(req);
				if (body.baseUrl) llmConfig.baseUrl = String(body.baseUrl).trim();
				if (body.model) llmConfig.model = String(body.model).trim();
				if ("apiKey" in body) llmConfig.apiKey = String(body.apiKey || "").trim();
				if (body.providerKind) llmConfig.providerKind = String(body.providerKind);
				if (body.apiSchema) llmConfig.apiSchema = String(body.apiSchema);
				return sendJson(res, 200, {
					ok: true,
					llmConfigured: Boolean(llmConfig.baseUrl && llmConfig.model),
					model: llmConfig.model,
				}, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/missions") {
				return sendJson(res, 200, { ok: true, missions: state.missions }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/missions") {
				const body = await readJsonBody(req);
				if (body.userInitiated) dreamEngine.markUserActive();
				const r = await deployInternalMission(body);
				return sendJson(res, r.status ?? (r.ok ? 202 : 400), r, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/dream/status") {
				return sendJson(res, 200, { ok: true, ...dreamEngine.getStatus() }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/dream/config") {
				const body = await readJsonBody(req);
				return sendJson(res, 200, { ok: true, ...dreamEngine.updateConfig(body) }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/dream/context") {
				const body = await readJsonBody(req);
				if (body.userActive) dreamEngine.markUserActive();
				dreamEngine.setOsContext(body.context ?? body);
				return sendJson(res, 200, { ok: true }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/dream/user-activity") {
				dreamEngine.markUserActive();
				return sendJson(
					res,
					200,
					{ ok: true, lastUserActivityAt: dreamEngine.lastUserActivityAt },
					CORS_HEADERS,
				);
			}

			if (req.method === "GET" && pathname === "/api/dream/roadmap") {
				return sendJson(
					res,
					200,
					{ ok: true, items: dreamEngine.readRoadmap() },
					CORS_HEADERS,
				);
			}

			if (req.method === "POST" && pathname === "/api/dream/roadmap") {
				const body = await readJsonBody(req);
				const items = Array.isArray(body)
					? body
					: Array.isArray(body?.items)
						? body.items
						: [];
				const saved = dreamEngine.writeRoadmap(items);
				return sendJson(res, 200, { ok: true, items: saved }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/dream/trigger-now") {
				const r = await dreamEngine.runCycle({ manual: true });
				return sendJson(res, r.ok ? 200 : 409, r, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/dream/journal") {
				const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") ?? 30)));
				const entries = dreamEngine.readJournal(limit).map((e) => ({
					...e,
					snapshotUrl: e.snapshotFile
						? `/api/dream/snapshots/${encodeURIComponent(e.snapshotFile)}`
						: null,
				}));
				return sendJson(res, 200, { ok: true, entries }, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/dream/briefing") {
				const since = Number(url.searchParams.get("since") ?? 0);
				return sendJson(res, 200, {
					ok: true,
					...buildMorningBriefing(dreamEngine.readJournal(0), since),
				}, CORS_HEADERS);
			}

			const snapMatch = pathname.match(/^\/api\/dream\/snapshots\/([^/]+)$/);
			if (req.method === "GET" && snapMatch) {
				const safeName = path.basename(decodeURIComponent(snapMatch[1])).replace(/[^a-zA-Z0-9._-]/g, "");
				const full = path.join(repoRoot, ".observatory-evolution", "snapshots", safeName);
				if (!safeName || !existsSync(full)) {
					return sendJson(res, 404, { ok: false, error: "Snapshot not found" }, CORS_HEADERS);
				}
				const buf = readFileSync(full);
				res.writeHead(200, { ...CORS_HEADERS, "Content-Type": "image/png" });
				res.end(buf);
				return;
			}

			const mMatch = pathname.match(/^\/api\/missions\/([^/]+)(\/cancel)?$/);
			if (mMatch) {
				const mission = state.missions.find((m) => m.id === mMatch[1]);
				if (!mission) return sendJson(res, 404, { ok: false, error: "Mission not found" }, CORS_HEADERS);
				if (req.method === "GET" && !mMatch[2]) {
					return sendJson(res, 200, { ok: true, mission }, CORS_HEADERS);
				}
				if (req.method === "POST" && mMatch[2] === "/cancel") {
					const ctrl = activeControllers.get(mission.id);
					if (ctrl) ctrl.abort();
					return sendJson(res, 200, { ok: true, cancelling: Boolean(ctrl) }, CORS_HEADERS);
				}
			}

			if (req.method === "POST" && pathname === "/api/dream/roadmap") {
				const body = await readJsonBody(req);
				if (!body.title && !body.signal) {
					return sendJson(
						res,
						400,
						{ ok: false, error: "title or signal is required" },
						CORS_HEADERS,
					);
				}
				const entry = dreamEngine.queueRoadmapItem(body);
				return sendJson(res, 200, { ok: true, entry }, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/tools") {
				return sendJson(res, 200, { ok: true, tools: state.tools }, CORS_HEADERS);
			}

			const tMatch = pathname.match(/^\/api\/tools\/([^/]+)(\/restart)?$/);
			if (tMatch) {
				const tool = state.tools.find((t) => t.id === tMatch[1]);
				if (!tool) return sendJson(res, 404, { ok: false, error: "Tool not found" }, CORS_HEADERS);
				if (req.method === "POST" && tMatch[2] === "/restart") {
					const r = await startToolProcess(tool);
					return sendJson(res, r.ok ? 200 : 500, r, CORS_HEADERS);
				}
				if (req.method === "DELETE" && !tMatch[2]) {
					const running = managedProcs.get(tool.id);
					if (running) {
						await killProcessGroup(running.proc, 800);
						portAllocator.release(running.port);
						managedProcs.delete(tool.id);
					}
					state.tools = state.tools.filter((t) => t.id !== tool.id);
					saveState();
					return sendJson(res, 200, { ok: true }, CORS_HEADERS);
				}
			}

			if (req.method === "GET" && pathname === "/api/canary/pending") {
				return sendJson(res, 200, { ok: true, pending: pendingCanary }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/canary/heartbeat") {
				const body = await readJsonBody(req);
				if (!pendingCanary) {
					return sendJson(res, 200, { ok: true, status: "no_pending_canary" }, CORS_HEADERS);
				}
				if (body.commitHash && body.commitHash !== pendingCanary.commitHash) {
					return sendJson(res, 200, { ok: true, status: "commit_mismatch" }, CORS_HEADERS);
				}
				if (body.ok) {
					promotePendingCanary(pendingCanary.commitHash);
					return sendJson(res, 200, { ok: true, status: "promoted" }, CORS_HEADERS);
				}
				const rb = await executeRollback(
					pendingCanary.preMergeRef,
					body.error || "browser_heartbeat_failed",
					pendingCanary.missionId,
				);
				return sendJson(res, 200, { ok: true, status: "rolled_back", rollback: rb }, CORS_HEADERS);
			}

			if (req.method === "GET" && pathname === "/api/rollback-points") {
				const gitTags = await listGitRollbackPoints(repoRoot).catch(() => []);
				const merged = gitTags.length > 0 ? gitTags : state.rollbackPoints;
				return sendJson(res, 200, { ok: true, rollbackPoints: merged }, CORS_HEADERS);
			}

			if (req.method === "POST" && pathname === "/api/rollback") {
				const body = await readJsonBody(req);
				const rb = await executeRollback(body.ref, "manual_rollback");
				return sendJson(res, rb.ok ? 200 : 400, rb, CORS_HEADERS);
			}

			return sendJson(res, 404, { ok: false, error: `Unknown route: ${pathname}` }, CORS_HEADERS);
		} catch (err) {
			return sendJson(res, 500, {
				ok: false,
				error: err instanceof Error ? err.message : String(err),
			}, CORS_HEADERS);
		}
	});

	const start = async (port = 8766, host = "127.0.0.1") => {
		loadState();
		await new Promise((resolve) => server.listen(port, host, resolve));
		if (opts.autoRestartTools !== false) {
			for (const tool of state.tools) {
				if (tool.status === "running" && existsSync(tool.dir)) {
					void startToolProcess(tool);
				}
			}
		}
		const addr = server.address();
		return { port: typeof addr === "object" && addr ? addr.port : port, host };
	};

	const stop = async () => {
		dreamEngine.stop();
		if (canaryTimer) {
			clearTimeout(canaryTimer);
			canaryTimer = null;
		}
		if (headlessCanaryTimer) {
			clearTimeout(headlessCanaryTimer);
			headlessCanaryTimer = null;
		}
		for (const ctrl of activeControllers.values()) ctrl.abort();
		for (const { proc, port } of managedProcs.values()) {
			await killProcessGroup(proc, 800);
			portAllocator.release(port);
		}
		managedProcs.clear();
		for (const { proc, port } of artifactProcs.values()) {
			await killProcessGroup(proc, 800);
			portAllocator.release(port);
		}
		artifactProcs.clear();
		for (const res of sseClients) {
			try {
				res.end();
			} catch {
				// ignore
			}
		}
		sseClients.clear();
		await new Promise((resolve) => server.close(() => resolve()));
	};

	return {
		start,
		stop,
		getState: () => state,
		getPendingCanary: () => pendingCanary,
		getDreamEngine: () => dreamEngine,
		setLlmConfig: (cfg) => Object.assign(llmConfig, cfg),
	};
}

const isMain =
	process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
	const host = process.env.CODING_HOST ?? "127.0.0.1";
	const port = Number(process.env.CODING_PORT ?? "8766");
	const sidecar = createCodingSidecar();
	sidecar.start(port, host).then(({ port: p }) => {
		console.log(`[coding-sidecar] Listening on http://${host}:${p}`);
	});
	const shutdown = () => {
		void sidecar.stop().finally(() => process.exit(0));
	};
	process.on("SIGINT", shutdown);
	process.on("SIGTERM", shutdown);
}
