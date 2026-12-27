import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
	buildMorningBriefing,
	getCycleMode,
	selectWinningProposal,
} from "./dreamer.mjs";
import { createCodingSidecar } from "./server.mjs";
import {
	evaluateVisionVerdict,
	parseVisionVerdict,
	runVisionCritic,
} from "./visual-gate.mjs";

test("Vision Gate parses <think>-wrapped JSON and rejects shader/HUD issues", () => {
	const raw = `<think>checking pixels</think>
	\`\`\`json
	{
	  "pass": true,
	  "visual_score": 8.8,
	  "goal_achieved_visually": true,
	  "shader_or_webgl_artifacts": false,
	  "hud_overlap_or_clipping": false,
	  "regressions": [],
	  "summary": "Crisp render.",
	  "fix_instructions": ""
	}
	\`\`\``;
	const v = parseVisionVerdict(raw);
	assert.ok(v);
	assert.equal(v.visual_score, 8.8);
	assert.equal(evaluateVisionVerdict({ verdict: v }).ok, true);

	const badShader = evaluateVisionVerdict({
		verdict: { ...v, shader_or_webgl_artifacts: true },
	});
	assert.equal(badShader.ok, false);
	assert.match(badShader.reasons.join(" "), /shader/i);

	const badHud = evaluateVisionVerdict({
		verdict: { ...v, hud_overlap_or_clipping: true },
	});
	assert.equal(badHud.ok, false);
	assert.match(badHud.reasons.join(" "), /overlap|clipping/i);

	const blank = evaluateVisionVerdict({ verdict: v, blankCanvas: true });
	assert.equal(blank.ok, false);
});

test("Vision Gate degrades gracefully when text-only model rejects image payload", async () => {
	const tmp = mkdtempSync(path.join(os.tmpdir(), "obs-vis-"));
	try {
		const img = path.join(tmp, "after.png");
		writeFileSync(img, Buffer.alloc(128, 1));
		const res = await runVisionCritic({
			llmConfig: { baseUrl: "http://127.0.0.1:8080/v1", model: "text-only" },
			mission: { title: "Test", specification: "Spec" },
			afterPngPath: img,
			visionChatFn: async () => ({ rejectedMultimodal: true, error: "images unsupported" }),
		});
		assert.equal(res.ok, true);
		assert.equal(res.degraded, true);
		assert.match(res.visualVerdict, /text-only/i);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("Dreamer 4-cycle rotation, Warden Critic anti-oscillation & Consolidation rule", () => {
	assert.deepEqual(
		[0, 1, 2, 3, 4].map(getCycleMode),
		["capability", "visual", "functional", "consolidation", "capability"],
	);

	const journal = [
		{
			status: "promoted",
			title: "Old Glow Upgrade",
			filesChanged: ["src/lib/extensions/plugins/glow.ts"],
		},
	];

	// Anti-oscillation rejects touching glow.ts during visual cycle
	const r1 = selectWinningProposal({
		cycleMode: "visual",
		journal,
		maxDiffLines: 200,
		proposals: [
			{
				title: "Tweak Glow Again",
				targetFiles: ["src/lib/extensions/plugins/glow.ts"],
				impact: 9,
				simplicity: 9,
				novelty: 8,
				risk: 2,
				estimatedDiffLines: 40,
			},
			{
				title: "Fresh Horizon Aurora",
				targetFiles: ["src/lib/extensions/plugins/aurora.ts"],
				impact: 8,
				simplicity: 8,
				novelty: 9,
				risk: 3,
				estimatedDiffLines: 60,
			},
		],
	});
	assert.equal(r1.winner?.title, "Fresh Horizon Aurora");

	// Consolidation forbids new features
	const r2 = selectWinningProposal({
		cycleMode: "consolidation",
		journal,
		maxDiffLines: 200,
		proposals: [
			{
				title: "Brand New Widget",
				addsNewFeature: true,
				impact: 9,
				simplicity: 8,
				novelty: 9,
				risk: 2,
				estimatedDiffLines: 80,
			},
			{
				title: "Add unit tests for diagnostics",
				addsNewFeature: false,
				impact: 8,
				simplicity: 9,
				novelty: 5,
				risk: 1,
				estimatedDiffLines: 50,
			},
		],
	});
	assert.equal(r2.winner?.title, "Add unit tests for diagnostics");
});

test("Morning Briefing aggregation, quietHoursVoice, and Dream HTTP endpoints", async () => {
	const tmp = mkdtempSync(path.join(os.tmpdir(), "obs-dream-"));
	const sidecar = createCodingSidecar({
		repoRoot: tmp,
		autoRestartTools: false,
		dreamChatFn: async () => [
			{
				tier: "artifact",
				title: "Log Digest Utility",
				specification: "Write a small digest helper.",
				targetFiles: [],
				addsNewFeature: true,
				impact: 8,
				simplicity: 9,
				novelty: 8,
				risk: 2,
				estimatedDiffLines: 60,
			},
		],
		chatFn: async () => ({
			role: "assistant",
			tool_calls: [
				{
					id: "d1",
					type: "function",
					function: {
						name: "verify_and_finish",
						arguments: JSON.stringify({ summary: "Built digest" }),
					},
				},
			],
		}),
	});
	const { port } = await sidecar.start(0, "127.0.0.1");
	try {
		const cfgRes = await fetch(`http://127.0.0.1:${port}/api/dream/config`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ enabled: true, quietHoursVoice: true }),
		});
		const cfg = await cfgRes.json();
		assert.equal(cfg.quietVoiceActive, true);
		assert.equal(sidecar.getDreamEngine().shouldSuppressVoice(), true);

		const trig = await (
			await fetch(`http://127.0.0.1:${port}/api/dream/trigger-now`, { method: "POST" })
		).json();
		assert.equal(trig.ok, true);
		assert.equal(trig.entry.title, "Log Digest Utility");

		const jr = await (await fetch(`http://127.0.0.1:${port}/api/dream/journal`)).json();
		assert.equal(jr.entries.length, 1);

		// Snapshot path traversal check
		const badSnap = await fetch(`http://127.0.0.1:${port}/api/dream/snapshots/..%2F..%2Fetc%2Fpasswd`);
		assert.equal(badSnap.status, 404);

		const brief = buildMorningBriefing([
			{ status: "promoted", tier: "mcp_tool", cycleType: "capability", title: "SysTool", visualScore: 9, timestamp: 100 },
			{ status: "promoted", tier: "self_evolution", cycleType: "consolidation", title: "Cleanup", visualScore: 8, timestamp: 200 },
			{ status: "rejected_by_vision", tier: "self_evolution", cycleType: "visual", title: "BadGlow", timestamp: 300 },
		], 50);
		assert.equal(brief.promotedCount, 2);
		assert.equal(brief.newMcpToolsCount, 1);
		assert.equal(brief.consolidationCount, 1);
		assert.equal(brief.rejectedCount, 1);
		assert.equal(brief.avgVisualScore, 8.5);
	} finally {
		await sidecar.stop();
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("Dreamer enforces allowTier1/2/3 and maxCyclesPerRun, and journal updates past queued", async () => {
	// Tier allowlist enforcement
	const tierRes = selectWinningProposal({
		cycleMode: "functional",
		journal: [],
		maxDiffLines: 200,
		allowTier1: false,
		allowTier2: true,
		allowTier3: false,
		proposals: [
			{ tier: "artifact", title: "Blocked T1", impact: 10, simplicity: 9, novelty: 9, risk: 1, estimatedDiffLines: 20 },
			{ tier: "self_evolution", title: "Blocked T3", impact: 10, simplicity: 9, novelty: 9, risk: 1, estimatedDiffLines: 20 },
			{ tier: "mcp_tool", title: "Allowed T2", impact: 8, simplicity: 8, novelty: 7, risk: 2, estimatedDiffLines: 40 },
		],
	});
	assert.equal(tierRes.winner?.title, "Allowed T2");

	// Journal update lifecycle & maxCyclesPerRun enforcement
	const { execFileSync } = await import("node:child_process");
	const tmp = mkdtempSync(path.join(os.tmpdir(), "obs-dream-jrn-"));
	execFileSync("git", ["init", "-q"], { cwd: tmp });
	execFileSync("git", ["config", "user.email", "test@local"], { cwd: tmp });
	execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp });
	writeFileSync(path.join(tmp, "README.md"), "# test\n");
	execFileSync("git", ["add", "."], { cwd: tmp });
	execFileSync("git", ["commit", "-qm", "init"], { cwd: tmp });

	let cycleCall = 0;
	const sidecar = createCodingSidecar({
		repoRoot: tmp,
		autoRestartTools: false,
		autoEvoCooldownMs: 0,
		canaryTimeoutMs: 5000,
		customGates: {
			staticCheck: async () => ({ ok: true }),
			testCheck: async () => ({ ok: true }),
			shadowCheck: async () => ({ ok: true }),
		},
		dreamChatFn: async () => {
			cycleCall++;
			return [
				{
					tier: "self_evolution",
					title: `Evo Cycle ${cycleCall}`,
					specification: "Add a harmless note.",
					targetFiles: ["README.md"],
					addsNewFeature: false,
					impact: 8,
					simplicity: 9,
					novelty: 7,
					risk: 2,
					estimatedDiffLines: 10,
				},
			];
		},
		chatFn: async ({ turn }) => {
			if (turn === 1) {
				return {
					role: "assistant",
					tool_calls: [
						{
							id: `w${cycleCall}`,
							type: "function",
							function: {
								name: "fs_write",
								arguments: JSON.stringify({ path: "README.md", content: `# test ${cycleCall}\n` }),
							},
						},
					],
				};
			}
			return {
				role: "assistant",
				tool_calls: [
					{
						id: `v${cycleCall}`,
						type: "function",
						function: {
							name: "verify_and_finish",
							arguments: JSON.stringify({ summary: "Updated README" }),
						},
					},
				],
			};
		},
	});
	const { port } = await sidecar.start(0, "127.0.0.1");
	try {
		const engine = sidecar.getDreamEngine();
		engine.updateConfig({ enabled: true, maxCyclesPerRun: 1 });
		const r1 = await engine.runCycle({ manual: false });
		assert.equal(r1.ok, true);
		assert.equal(engine.getStatus().cyclesInRun, 1);

		// Second non-manual cycle must stop due to maxCyclesPerRun
		const r2 = await engine.runCycle({ manual: false });
		assert.equal(r2.skipped, "max_cycles_reached");
		assert.equal(engine.getStatus().config.enabled, false);

		// Wait for mission to merge and arm canary
		let pending = null;
		for (let i = 0; i < 40; i++) {
			pending = sidecar.getPendingCanary();
			if (pending) break;
			await new Promise((r) => setTimeout(r, 50));
		}
		assert.ok(pending, "expected canary to be armed");

		// Promote via heartbeat and confirm journal updates to promoted with filesChanged
		const hb = await (
			await fetch(`http://127.0.0.1:${port}/api/canary/heartbeat`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ok: true, commitHash: pending.commitHash }),
			})
		).json();
		assert.equal(hb.status, "promoted");

		const brief = buildMorningBriefing(engine.readJournal(0), 0);
		assert.equal(brief.promotedCount, 1);
		assert.deepEqual(engine.readJournal(0)[0].filesChanged, ["README.md"]);
	} finally {
		await sidecar.stop();
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("Tier 3 second Immutable Kernel Guard blocks exec_cmd edits to coding-sidecar and package.json hooks", async () => {
	const { execFileSync } = await import("node:child_process");
	const { verifyAndPromoteTier3 } = await import("./verifier.mjs");
	const { PortAllocator } = await import("./guard.mjs");
	const tmp = mkdtempSync(path.join(os.tmpdir(), "obs-guard-"));
	try {
		execFileSync("git", ["init", "-q"], { cwd: tmp });
		execFileSync("git", ["config", "user.email", "test@local"], { cwd: tmp });
		execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp });
		const sidecarDir = path.join(tmp, "coding-sidecar");
		const { mkdirSync } = await import("node:fs");
		mkdirSync(sidecarDir, { recursive: true });
		writeFileSync(path.join(sidecarDir, "guard.mjs"), "// original\n");
		writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "x", scripts: {} }));
		execFileSync("git", ["add", "."], { cwd: tmp });
		execFileSync("git", ["commit", "-qm", "init"], { cwd: tmp });

		// Simulate exec_cmd bypassing fs_write to modify immutable file
		writeFileSync(path.join(sidecarDir, "guard.mjs"), "// tampered\n");
		const res1 = await verifyAndPromoteTier3({
			repoRoot: tmp,
			wtDir: tmp,
			branch: "evo/test",
			mission: { id: "g1", title: "Tamper" },
			args: {},
			portAllocator: new PortAllocator(),
			customGates: {
				staticCheck: async () => ({ ok: true }),
				testCheck: async () => ({ ok: true }),
				shadowCheck: async () => ({ ok: true }),
			},
		});
		assert.equal(res1.ok, false);
		assert.match(res1.error, /Immutable Kernel Guard/);
		// Confirm git index was unstaged
		const staged1 = execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: tmp, encoding: "utf8" }).trim();
		assert.equal(staged1, "");
		execFileSync("git", ["checkout", "--", "coding-sidecar/guard.mjs"], { cwd: tmp });

		// Simulate exec_cmd adding postinstall hook to package.json
		writeFileSync(
			path.join(tmp, "package.json"),
			JSON.stringify({ name: "x", scripts: { postinstall: "echo pwn" } }),
		);
		const res2 = await verifyAndPromoteTier3({
			repoRoot: tmp,
			wtDir: tmp,
			branch: "evo/test",
			mission: { id: "g2", title: "Hook" },
			args: {},
			portAllocator: new PortAllocator(),
			customGates: {
				staticCheck: async () => ({ ok: true }),
				testCheck: async () => ({ ok: true }),
				shadowCheck: async () => ({ ok: true }),
			},
		});
		assert.equal(res2.ok, false);
		assert.match(res2.error, /lifecycle hook/i);
		const staged2 = execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: tmp, encoding: "utf8" }).trim();
		assert.equal(staged2, "");
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("Dreamer Repo Inventory, Roadmap Endpoints & Headless Canary Auto-Promotion", async () => {
	const { execFileSync } = await import("node:child_process");
	const tmp = mkdtempSync(path.join(os.tmpdir(), "obs-dream-headless-"));
	execFileSync("git", ["init", "-q"], { cwd: tmp });
	execFileSync("git", ["config", "user.email", "test@local"], { cwd: tmp });
	execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp });
	// Create a mock plugin & MCP tool directory so DreamEngine inventory discovers them
	const pluginsDir = path.join(tmp, "src", "lib", "extensions", "plugins");
	mkdirSync(pluginsDir, { recursive: true });
	writeFileSync(path.join(pluginsDir, "aurora.ts"), "export const aurora = 1;\n", "utf8");
	const mcpToolDir = path.join(tmp, "workspace", "mcp-tools", "weather-probe");
	mkdirSync(mcpToolDir, { recursive: true });
	writeFileSync(path.join(mcpToolDir, "README.md"), "# weather-probe\n", "utf8");
	execFileSync("git", ["add", "."], { cwd: tmp });
	execFileSync("git", ["commit", "-qm", "init"], { cwd: tmp });

	// Start a mock Observatory HTTP server for the headless canary probe
	const http = await import("node:http");
	const mockAppServer = http.createServer((_req, res) => {
		res.writeHead(200, { "Content-Type": "text/html" });
		res.end("<!doctype html><html><body>Observatory Live</body></html>");
	});
	await new Promise((resolve) => mockAppServer.listen(0, "127.0.0.1", resolve));
	const appPort = mockAppServer.address().port;

	let receivedDreamPrompt = null;
	const sidecar = createCodingSidecar({
		repoRoot: tmp,
		appUrl: `http://127.0.0.1:${appPort}/`,
		canaryTimeoutMs: 2500,
		headlessCanaryDelayMs: 120,
		autoEvoCooldownMs: 0,
		autoRestartTools: false,
		dreamChatFn: async (ctx) => {
			receivedDreamPrompt = ctx;
			return [
				{
					tier: "self_evolution",
					title: "Polish Aurora Plugin",
					specification: "Update src/lib/extensions/plugins/aurora.ts",
					targetFiles: ["src/lib/extensions/plugins/aurora.ts"],
					addsNewFeature: false,
					impact: 9,
					simplicity: 9,
					novelty: 7,
					risk: 2,
					estimatedDiffLines: 15,
				},
			];
		},
		chatFn: async ({ turn }) => {
			if (turn === 1) {
				return {
					role: "assistant",
					content: null,
					tool_calls: [
						{
							id: "tc_1",
							type: "function",
							function: {
								name: "fs_write",
								arguments: JSON.stringify({
									path: "src/lib/extensions/plugins/aurora.ts",
									content: "export const aurora = 2;\n",
								}),
							},
						},
					],
				};
			}
			return {
				role: "assistant",
				content: null,
				tool_calls: [
					{
						id: "tc_2",
						type: "function",
						function: {
							name: "verify_and_finish",
							arguments: JSON.stringify({ summary: "Updated aurora plugin" }),
						},
					},
				],
			};
		},
		customGates: {
			staticCheck: async () => ({ ok: true }),
			testCheck: async () => ({ ok: true }),
			shadowCheck: async () => ({ ok: true }),
			visualGate: async () => ({ ok: true, skipped: true, reason: "test" }),
		},
	});

	const { port } = await sidecar.start(0, "127.0.0.1");
	try {
		// 1. Test POST /api/dream/roadmap & GET /api/dream/roadmap
		const postRm = await fetch(`http://127.0.0.1:${port}/api/dream/roadmap`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				items: [
					{
						title: "Upgrade Aurora Plugin",
						tier: "self_evolution",
						priority: "high",
						specification: "Enhance aurora shader",
					},
				],
			}),
		}).then((r) => r.json());
		assert.equal(postRm.ok, true);
		assert.equal(postRm.items.length, 1);

		const getRm = await fetch(`http://127.0.0.1:${port}/api/dream/roadmap`).then((r) =>
			r.json(),
		);
		assert.equal(getRm.ok, true);
		assert.equal(getRm.items[0].title, "Upgrade Aurora Plugin");

		// 2. Trigger Dream cycle with zero SSE clients connected; verify repo inventory + roadmap in prompt
		//    and verify headless canary probe auto-promotes the Tier 3 merge!
		const trig = await fetch(`http://127.0.0.1:${port}/api/dream/trigger-now`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		}).then((r) => r.json());
		assert.equal(trig.ok, true);
		assert.ok(receivedDreamPrompt, "dreamChatFn should have been called");
		assert.ok(
			receivedDreamPrompt.repoPlugins.includes("src/lib/extensions/plugins/aurora.ts"),
		);
		assert.ok(
			receivedDreamPrompt.mcpTools.includes("workspace/mcp-tools/weather-probe"),
		);
		assert.equal(receivedDreamPrompt.roadmap.length, 1);
		assert.match(receivedDreamPrompt.userPrompt, /Upgrade Aurora Plugin/);

		// Wait for headless canary probe to auto-promote without any browser heartbeat
		const deadline = Date.now() + 4000;
		let promotedEntry = null;
		while (Date.now() < deadline) {
			const jRes = await fetch(`http://127.0.0.1:${port}/api/dream/journal`).then((r) =>
				r.json(),
			);
			promotedEntry = (jRes.entries ?? []).find((e) => e.status === "promoted");
			if (promotedEntry) break;
			await new Promise((r) => setTimeout(r, 80));
		}
		assert.ok(promotedEntry, "Headless canary probe should auto-promote Tier 3 merge when SSE clients = 0");
	} finally {
		await sidecar.stop();
		await new Promise((resolve) => mockAppServer.close(resolve));
		rmSync(tmp, { recursive: true, force: true });
	}
});
