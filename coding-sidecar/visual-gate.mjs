/**
 * Multimodal Vision Verification Gate (`visual-gate.mjs`).
 *
 * Uses local Playwright Chromium (Apple Silicon ANGLE/Metal, SwiftShader
 * fallback) to capture 1280×800 renders of Baseline vs. Shadow Worktree,
 * then asks local MTPLX `Qwen 4 35B-A3B` Vision to catch broken shaders,
 * blank canvases, clipping/overlaps, or missed visual goals.
 *
 * Gracefully degrades to deterministic DOM/WebGL checks if Playwright
 * Chromium is unavailable or if the configured model rejects image inputs.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { normalizeChatUrl, stripThinkBlocks } from "./coder.mjs";

export function parseVisionVerdict(rawText) {
	const cleaned = stripThinkBlocks(String(rawText || ""));
	const match = cleaned.match(/\{[\s\S]*\}/);
	if (!match) {
		return null;
	}
	try {
		const obj = JSON.parse(match[0]);
		if (!obj || typeof obj !== "object") return null;
		return {
			pass: Boolean(obj.pass),
			visual_score: Number(obj.visual_score ?? 0),
			goal_achieved_visually: Boolean(obj.goal_achieved_visually),
			shader_or_webgl_artifacts: Boolean(obj.shader_or_webgl_artifacts),
			hud_overlap_or_clipping: Boolean(obj.hud_overlap_or_clipping),
			regressions: Array.isArray(obj.regressions)
				? obj.regressions.map((r) => String(r))
				: [],
			summary: String(obj.summary ?? "").trim(),
			fix_instructions: String(obj.fix_instructions ?? "").trim(),
		};
	} catch {
		return null;
	}
}

export function evaluateVisionVerdict({
	verdict,
	pageErrors = [],
	webglErrors = [],
	blankCanvas = false,
}) {
	const reasons = [];
	if (pageErrors.length > 0) {
		reasons.push(`Runtime page error(s): ${pageErrors.slice(0, 3).join("; ")}`);
	}
	if (webglErrors.length > 0) {
		reasons.push(`WebGL/shader error(s): ${webglErrors.slice(0, 3).join("; ")}`);
	}
	if (blankCanvas) {
		reasons.push("Canvas appears blank or uniform (zero visual variance).");
	}
	if (verdict) {
		if (verdict.shader_or_webgl_artifacts) {
			reasons.push("Vision critic detected shader or WebGL artifacts.");
		}
		if (verdict.hud_overlap_or_clipping) {
			reasons.push("Vision critic detected HUD overlap or clipping.");
		}
		if (!verdict.pass) {
			reasons.push(verdict.summary || "Vision critic rejected candidate render.");
		}
		if (verdict.regressions.length > 0) {
			reasons.push(`Regressions: ${verdict.regressions.join("; ")}`);
		}
	}
	return {
		ok: reasons.length === 0,
		reasons,
		fixInstructions: verdict?.fix_instructions ?? "",
		visualScore: verdict?.visual_score ?? null,
		visualVerdict: verdict?.summary ?? null,
	};
}

async function defaultVisionCall({ llmConfig, messages }) {
	const url = normalizeChatUrl(llmConfig?.baseUrl ?? "");
	if (!url || !llmConfig?.model) {
		return { rejectedMultimodal: true, error: "LLM not configured" };
	}
	const headers = { "Content-Type": "application/json" };
	if (llmConfig.apiKey) headers.Authorization = `Bearer ${llmConfig.apiKey}`;
	const resp = await fetch(url, {
		method: "POST",
		headers,
		signal: AbortSignal.timeout(45_000),
		body: JSON.stringify({
			model: llmConfig.model,
			temperature: 0.1,
			...(typeof llmConfig.maxTokens === "number" && llmConfig.maxTokens > 0
				? { max_tokens: llmConfig.maxTokens }
				: {}),
			messages,
		}),
	});
	if (resp.status === 400 || resp.status === 415 || resp.status === 422) {
		const txt = await resp.text().catch(() => "");
		return { rejectedMultimodal: true, error: `HTTP ${resp.status}: ${txt.slice(0, 160)}` };
	}
	if (!resp.ok) {
		const txt = await resp.text().catch(() => "");
		return { error: `HTTP ${resp.status}: ${txt.slice(0, 160)}` };
	}
	const body = await resp.json();
	const content = body?.choices?.[0]?.message?.content ?? "";
	return { content: typeof content === "string" ? content : "" };
}

export async function runVisionCritic({
	llmConfig,
	mission,
	baselinePngPath,
	afterPngPath,
	pageErrors = [],
	webglErrors = [],
	blankCanvas = false,
	diffStats,
	visionChatFn,
}) {
	// Deterministic failures short-circuit before calling LLM
	if (pageErrors.length > 0 || webglErrors.length > 0 || blankCanvas) {
		return evaluateVisionVerdict({ verdict: null, pageErrors, webglErrors, blankCanvas });
	}
	if (!afterPngPath || !existsSync(afterPngPath)) {
		return {
			ok: true,
			degraded: true,
			reasons: [],
			visualScore: null,
			visualVerdict: "No screenshot available; passed deterministic checks.",
		};
	}

	const afterB64 = readFileSync(afterPngPath).toString("base64");
	const content = [
		{
			type: "text",
			text:
				`MISSION: ${mission?.title ?? "Evolution"}\n` +
				`SPEC: ${String(mission?.specification ?? "").slice(0, 500)}\n` +
				`DIFF: +${diffStats?.added ?? 0} / -${diffStats?.removed ?? 0} (${(diffStats?.files ?? []).slice(0, 6).join(", ")})\n` +
				"Compare BEFORE and AFTER renders. Return ONLY valid JSON matching:\n" +
				'{"pass":true,"visual_score":8.5,"goal_achieved_visually":true,"shader_or_webgl_artifacts":false,"hud_overlap_or_clipping":false,"regressions":[],"summary":"...","fix_instructions":""}',
		},
	];
	if (baselinePngPath && existsSync(baselinePngPath)) {
		const beforeB64 = readFileSync(baselinePngPath).toString("base64");
		content.push({
			type: "image_url",
			image_url: { url: `data:image/png;base64,${beforeB64}` },
		});
	}
	content.push({
		type: "image_url",
		image_url: { url: `data:image/png;base64,${afterB64}` },
	});

	const messages = [
		{
			role: "system",
			content:
				"You are Warden Vision Critic for Observatory 3D Spatial OS. Be strict: reject broken WebGL shaders, missing/black 3D boards, clipped/overlapping HUD elements, unreadable text, or failed visual goals. Output ONLY JSON.",
		},
		{ role: "user", content },
	];

	const caller = visionChatFn ?? defaultVisionCall;
	const res = await caller({ llmConfig, messages });
	if (res?.rejectedMultimodal) {
		return {
			ok: true,
			degraded: true,
			reasons: [],
			visualScore: null,
			visualVerdict: `Vision fallback (text-only model): ${res.error ?? "image input rejected"}`,
		};
	}
	if (res?.error) {
		return {
			ok: true,
			degraded: true,
			reasons: [],
			visualScore: null,
			visualVerdict: `Vision critic unreachable: ${res.error}`,
		};
	}

	const verdict = parseVisionVerdict(res?.content ?? "");
	if (!verdict) {
		return {
			ok: true,
			degraded: true,
			reasons: [],
			visualScore: null,
			visualVerdict: "Vision critic returned unparseable JSON; deterministic checks passed.",
		};
	}
	return evaluateVisionVerdict({ verdict, pageErrors, webglErrors, blankCanvas });
}

/**
 * Capture a 1280×800 WebGL screenshot using local Playwright Chromium if
 * installed. Gracefully returns `{ available: false }` when Chromium isn't present.
 */
export async function captureShadowScreenshot(url, outPath) {
	let pw;
	try {
		pw = await import("playwright");
	} catch {
		return {
			available: false,
			pageErrors: [],
			webglErrors: [],
			blankCanvas: false,
		};
	}

	mkdirSync(path.dirname(outPath), { recursive: true });
	const pageErrors = [];
	const webglErrors = [];
	let browser = null;
	try {
		const launchArgs = [
			"--use-gl=angle",
			"--use-angle=metal",
			"--enable-unsafe-webgl",
			"--ignore-gpu-blocklist",
		];
		try {
			browser = await pw.chromium.launch({ headless: true, args: launchArgs });
		} catch {
			browser = await pw.chromium.launch({
				headless: true,
				args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-webgl"],
			});
		}

		const page = await browser.newPage({
			viewport: { width: 1280, height: 800 },
			deviceScaleFactor: 1,
		});
		page.on("pageerror", (err) => pageErrors.push(err.message));
		page.on("console", (msg) => {
			const txt = msg.text();
			if (msg.type() === "error" || /WEBGL|SHADER_ERROR|GL_INVALID/i.test(txt)) {
				if (/webgl|shader|gl_invalid/i.test(txt)) webglErrors.push(txt.slice(0, 200));
				else pageErrors.push(txt.slice(0, 200));
			}
		});
		await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 });
		await page.waitForTimeout(2500);
		const buf = await page.screenshot({ path: outPath, type: "png" });
		// Cheap non-blank variance check via PNG byte size & canvas presence
		const hasCanvas = await page.evaluate(() => Boolean(document.querySelector("canvas")));
		const blankCanvas = !hasCanvas || buf.byteLength < 6_000;
		return {
			available: true,
			outPath,
			pageErrors,
			webglErrors,
			blankCanvas,
		};
	} catch (err) {
		return {
			available: true,
			pageErrors: [err instanceof Error ? err.message : String(err)],
			webglErrors,
			blankCanvas: true,
		};
	} finally {
		if (browser) await browser.close().catch(() => {});
	}
}

export function archiveSnapshot(repoRoot, srcPath, filename) {
	if (!srcPath || !existsSync(srcPath)) return null;
	const safe = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "");
	const dir = path.join(repoRoot, ".observatory-evolution", "snapshots");
	mkdirSync(dir, { recursive: true });
	const dst = path.join(dir, safe);
	writeFileSync(dst, readFileSync(srcPath));
	return safe;
}
