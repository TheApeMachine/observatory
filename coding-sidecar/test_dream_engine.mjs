import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
