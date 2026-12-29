import { execFile } from "node:child_process";
import { existsSync, readFileSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";
import {
	assertWritablePath,
	killProcessGroup,
	runCommandBounded,
	spawnManaged,
} from "./guard.mjs";
import {
	archiveSnapshot,
	captureShadowScreenshot,
	runVisionCritic,
} from "./visual-gate.mjs";

export function slugify(text, max = 28) {
	return (
		String(text || "mission")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, max) || "mission"
	);
}

async function waitForHttpOk(url, timeoutMs = 12_000) {
	const deadline = Date.now() + timeoutMs;
	let lastErr = "";
	while (Date.now() < deadline) {
		try {
			const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
			if (res.status >= 200 && res.status < 300) {
				const text = await res.text().catch(() => "");
				return { ok: true, status: res.status, body: text };
			}
			lastErr = `HTTP ${res.status}`;
		} catch (err) {
			lastErr = err instanceof Error ? err.message : String(err);
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	return { ok: false, error: lastErr || "Timed out waiting for HTTP 200" };
}

export async function probeMcpTools(mcpUrl, smokeToolName, smokeToolArgs) {
	const listRes = await fetch(mcpUrl, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/list",
			params: {},
		}),
		signal: AbortSignal.timeout(5000),
	});
	if (!listRes.ok) {
		return { ok: false, error: `MCP tools/list HTTP ${listRes.status}` };
	}
	const listJson = await listRes.json();
	const tools = listJson?.result?.tools;
	if (!Array.isArray(tools) || tools.length === 0) {
		return { ok: false, error: "MCP server returned 0 tools from tools/list" };
	}
	for (const t of tools) {
		if (
			!t ||
			typeof t.name !== "string" ||
			!t.name.trim() ||
			typeof t.description !== "string" ||
			!t.inputSchema ||
			typeof t.inputSchema !== "object"
		) {
			return {
				ok: false,
				error: `Invalid MCP tool schema: ${JSON.stringify(t).slice(0, 180)}`,
			};
		}
	}
	if (smokeToolName) {
		const callRes = await fetch(mcpUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 2,
				method: "tools/call",
				params: { name: smokeToolName, arguments: smokeToolArgs ?? {} },
			}),
			signal: AbortSignal.timeout(5000),
		});
		if (!callRes.ok) {
			return { ok: false, error: `Smoke tools/call HTTP ${callRes.status}` };
		}
		const callJson = await callRes.json();
		if (callJson?.error || callJson?.result?.isError) {
			return {
				ok: false,
				error: `Smoke tools/call failed: ${JSON.stringify(callJson).slice(0, 220)}`,
			};
		}
	}
	return { ok: true, tools };
}

function runGitArgs(gitArgs, { cwd, timeoutMs = 15_000 } = {}) {
	return new Promise((resolve) => {
		execFile(
			"git",
			gitArgs,
			{ cwd, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 },
			(err, stdout, stderr) => {
				resolve({
					exitCode: err
						? typeof err.code === "number"
							? err.code
							: 1
						: 0,
					stdout: String(stdout ?? ""),
					stderr: String(stderr ?? ""),
				});
			},
		);
	});
}

export async function verifyTier1Artifact({
	rootDir,
	args,
	portAllocator,
	signal,
	onLog,
}) {
	if (args.testCommand) {
		onLog?.(`Tier1 test: ${args.testCommand}`);
		const t = await runCommandBounded(args.testCommand, {
			cwd: rootDir,
			timeoutMs: 60_000,
			sandbox: true,
			signal,
		});
		if (t.exitCode !== 0) {
			return {
				ok: false,
				error: `Artifact test failed (exit ${t.exitCode}):\n${t.stdout}\n${t.stderr}`.trim(),
			};
		}
	}
	if (args.startCommand) {
		const port = await portAllocator.allocate(3300, 3399);
		const proc = spawnManaged("bash", ["-lc", args.startCommand], {
			cwd: rootDir,
			env: { PORT: String(port) },
		});
		const healthUrl = String(args.healthUrl || `http://127.0.0.1:${port}/`).replace(
			/\$PORT|\$\{PORT\}/g,
			String(port),
		);
		onLog?.(`Tier1 preview probe: ${healthUrl}`);
		const probe = await waitForHttpOk(healthUrl, 10_000);
		if (!probe.ok) {
			await killProcessGroup(proc, 1000);
			portAllocator.release(port);
			return { ok: false, error: `Artifact health probe failed: ${probe.error}` };
		}
		return {
			ok: true,
			previewUrl: `http://127.0.0.1:${port}/`,
			port,
			proc,
			stages: { test: true, preview: true },
		};
	}
	return { ok: true, stages: { test: Boolean(args.testCommand) } };
}

export async function verifyTier2McpTool({
	rootDir,
	args,
	portAllocator,
	signal,
	onLog,
}) {
	if (args.testCommand) {
		onLog?.(`Tier2 test: ${args.testCommand}`);
		const t = await runCommandBounded(args.testCommand, {
			cwd: rootDir,
			timeoutMs: 60_000,
			sandbox: true,
			signal,
		});
		if (t.exitCode !== 0) {
			return {
				ok: false,
				error: `MCP unit test failed (exit ${t.exitCode}):\n${t.stdout}\n${t.stderr}`.trim(),
			};
		}
	}
	const startCmd = String(args.startCommand || "node server.mjs");
	const port = await portAllocator.allocate(3200, 3299);
	const proc = spawnManaged("bash", ["-lc", startCmd], {
		cwd: rootDir,
		env: { PORT: String(port) },
	});
	const healthUrl = `http://127.0.0.1:${port}/health`;
	const mcpUrl = `http://127.0.0.1:${port}/mcp`;
	onLog?.(`Tier2 launching MCP on :${port}`);

	// Wait for port to answer either /health or /mcp
	const h = await waitForHttpOk(healthUrl, 8000);
	if (!h.ok) {
		await new Promise((r) => setTimeout(r, 400));
	}
	let probe;
	try {
		probe = await probeMcpTools(mcpUrl, args.smokeToolName, args.smokeToolArgs);
	} catch (err) {
		probe = { ok: false, error: err instanceof Error ? err.message : String(err) };
	}
	if (!probe.ok) {
		await killProcessGroup(proc, 1000);
		portAllocator.release(port);
		return { ok: false, error: `MCP verification failed: ${probe.error}` };
	}
	return {
		ok: true,
		port,
		mcpUrl,
		startCommand: startCmd,
		tools: probe.tools,
		proc,
		stages: { test: true, mcpList: true },
	};
}

export async function isMainCheckoutClean(repoRoot) {
	const res = await runCommandBounded("git status --porcelain", {
		cwd: repoRoot,
		timeoutMs: 10_000,
	});
	const dirtyLines = String(res.stdout || "")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean)
		.filter((line) => {
			const filePart = line.slice(3).trim();
			return (
				!filePart.startsWith(".observatory-worktrees") &&
				!filePart.startsWith(".observatory-evolution") &&
				!filePart.startsWith("workspace/") &&
				filePart !== "workspace" &&
				filePart !== ".observatory-coding-state.json" &&
				!filePart.startsWith(".observatory/")
			);
		});
	return { clean: dirtyLines.length === 0, dirtyLines };
}

const SAFE_GIT_REF_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/;

export function isSafeGitRef(ref) {
	return (
		typeof ref === "string" &&
		SAFE_GIT_REF_RE.test(ref) &&
		!ref.includes("..") &&
		!ref.endsWith(".lock")
	);
}

export async function createSelfEvolutionWorktree(repoRoot, missionId, title) {
	const slug = slugify(title, 22);
	const branch = `evo/${missionId}-${slug}`;
	const wtRel = path.join(".observatory-worktrees", `evo-${missionId}`);
	const wtDir = path.join(repoRoot, wtRel);

	const res = await runGitArgs(["worktree", "add", wtDir, "-b", branch, "HEAD"], {
		cwd: repoRoot,
		timeoutMs: 20_000,
	});
	if (res.exitCode !== 0) {
		throw new Error(`git worktree add failed: ${res.stderr || res.stdout}`);
	}

	// Symlink heavy deps for instant tsc/vite/python checks
	for (const dep of ["node_modules", path.join("voice-sidecar", ".venv")]) {
		const src = path.join(repoRoot, dep);
		const dst = path.join(wtDir, dep);
		if (existsSync(src) && !existsSync(dst)) {
			try {
				symlinkSync(src, dst, "dir");
			} catch {
				// ignore if parent missing
			}
		}
	}
	return { wtDir, branch };
}

export async function removeWorktreeCleanly(repoRoot, wtDir) {
	if (!wtDir || !existsSync(wtDir)) return;
	for (const dep of ["node_modules", path.join("voice-sidecar", ".venv")]) {
		const dst = path.join(wtDir, dep);
		try {
			if (existsSync(dst)) unlinkSync(dst);
		} catch {
			// ignore non-symlink or already removed
		}
	}
	await runGitArgs(["worktree", "remove", "--force", wtDir], {
		cwd: repoRoot,
		timeoutMs: 20_000,
	});
}

export async function rollbackGitToRef(repoRoot, preMergeRef, failedMissionId) {
	if (!isSafeGitRef(preMergeRef)) {
		return { ok: false, error: `Invalid git rollback ref: ${String(preMergeRef)}` };
	}
	if (failedMissionId) {
		const safeFailTag = `obs-failed-${String(failedMissionId).replace(/[^a-zA-Z0-9._-]/g, "")}`;
		await runGitArgs(["tag", "-f", safeFailTag, "HEAD"], {
			cwd: repoRoot,
			timeoutMs: 10_000,
		});
	}
	const reset = await runGitArgs(["reset", "--hard", preMergeRef], {
		cwd: repoRoot,
		timeoutMs: 15_000,
	});
	// Clean ONLY newly created untracked files inside safe source roots
	await runGitArgs(
		["clean", "-fd", "--", "src", "glasses", "public", "voice-sidecar"],
		{ cwd: repoRoot, timeoutMs: 10_000 },
	);
	return { ok: reset.exitCode === 0, error: reset.stderr || reset.stdout };
}

export async function listGitRollbackPoints(repoRoot) {
	const res = await runCommandBounded(
		'git for-each-ref --sort=-creatordate --format="%(refname:short)|%(objectname:short)|%(creatordate:iso-strict)|%(contents:subject)" refs/tags/obs-good-*',
		{ cwd: repoRoot, timeoutMs: 10_000 },
	);
	if (res.exitCode !== 0 || !res.stdout) return [];
	return res.stdout
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const [ref, commitHash, createdAt, subject] = line.split("|");
			return { ref, commitHash, createdAt, title: subject || ref };
		});
}

export async function ensureBaselineSnapshot({
	repoRoot,
	headShort,
	portAllocator,
	onLog,
}) {
	if (!headShort) return null;
	const baselinePath = path.join(
		repoRoot,
		".observatory-evolution",
		"snapshots",
		`baseline-${headShort}.png`,
	);
	if (existsSync(baselinePath)) return baselinePath;
	const serverEntry = path.join(repoRoot, ".output", "server", "index.mjs");
	if (!existsSync(serverEntry)) {
		onLog?.(`Stage 3/4: Baseline snapshot skipped (no .output/server/index.mjs in main checkout)`);
		return null;
	}
	const port = await portAllocator.allocate(4173, 4189);
	let proc = null;
	try {
		onLog?.(`Stage 3/4: Capturing baseline screenshot for ${headShort} on :${port}`);
		proc = spawnManaged("node", [".output/server/index.mjs"], {
			cwd: repoRoot,
			env: { PORT: String(port), HOST: "127.0.0.1" },
		});
		const baseUrl = `http://127.0.0.1:${port}/`;
		const probe = await waitForHttpOk(baseUrl, 10_000);
		if (!probe.ok || !String(probe.body || "").includes("<")) {
			onLog?.(`Stage 3/4: Baseline boot failed (${probe.error || "invalid HTML"}); proceeding without diff`);
			return null;
		}
		const baseShot = await captureShadowScreenshot(baseUrl, baselinePath);
		if (!baseShot.available || baseShot.blankCanvas || baseShot.pageErrors.length > 0) {
			if (existsSync(baselinePath)) {
				try {
					unlinkSync(baselinePath);
				} catch {
					// ignore
				}
			}
			onLog?.("Stage 3/4: Baseline capture unavailable or blank; proceeding with single-frame check");
			return null;
		}
		return baselinePath;
	} finally {
		if (proc) await killProcessGroup(proc, 1200);
		portAllocator.release(port);
	}
}

export async function verifyAndPromoteTier3({
	repoRoot,
	wtDir,
	branch,
	mission,
	args,
	portAllocator,
	signal,
	onStage,
	onLog,
	customGates,
	llmConfig,
	visionChatFn,
}) {
	const stages = {
		static: "pending",
		tests: "pending",
		shadow: "pending",
		canary: "pending",
	};

	// Pre-Stage Kernel Guard: validate every modified/untracked worktree file
	// BEFORE running npm run build or testCommand so tampered package.json scripts
	// or immutable security files can never execute.
	// Uses `git diff --name-only HEAD` + `git ls-files --others` (no status prefix
	// columns) so leading whitespace trimming can never slice off path characters.
	const [trackedDiff, untrackedFiles] = await Promise.all([
		runGitArgs(["diff", "--name-only", "HEAD"], { cwd: wtDir, timeoutMs: 10_000 }),
		runGitArgs(["ls-files", "--others", "--exclude-standard"], {
			cwd: wtDir,
			timeoutMs: 10_000,
		}),
	]);
	const dirtyFiles = [
		...new Set(
			`${trackedDiff.stdout}\n${untrackedFiles.stdout}`
				.split(/\r?\n/)
				.map((l) => l.trim())
				.filter(Boolean),
		),
	];
	for (const relPath of dirtyFiles) {
		try {
			const full = path.join(wtDir, relPath);
			const nextContent = existsSync(full) ? readFileSync(full, "utf8") : "";
			const headRes = await runGitArgs(["show", `HEAD:${relPath}`], {
				cwd: wtDir,
				timeoutMs: 8000,
			});
			const prevContent = headRes.exitCode === 0 ? headRes.stdout : "";
			assertWritablePath(wtDir, relPath, "self_evolution", nextContent, prevContent);
		} catch (err) {
			stages.static = "failed";
			return {
				ok: false,
				stages,
				error: `Pre-stage Immutable Kernel Guard blocked '${relPath}': ${err instanceof Error ? err.message : String(err)}`,
			};
		}
	}

	// Stage 1: Static Integrity (tsc + optional lint + build)
	onStage?.("static", "running");
	if (customGates?.staticCheck) {
		const r = await customGates.staticCheck(wtDir);
		if (!r.ok) {
			stages.static = "failed";
			return { ok: false, stages, error: `Stage 1 (Static) failed:\n${r.error}` };
		}
	} else {
		const hasPkg = existsSync(path.join(wtDir, "package.json"));
		if (hasPkg) {
			onLog?.("Stage 1/4: Static integrity (tsc --noEmit + build)");
			const tsc = await runCommandBounded("npx tsc --noEmit", {
				cwd: wtDir,
				timeoutMs: 90_000,
				signal,
			});
			if (tsc.exitCode !== 0) {
				stages.static = "failed";
				return {
					ok: false,
					stages,
					error: `Stage 1 (TypeScript) failed:\n${tsc.stdout}\n${tsc.stderr}`.trim(),
				};
			}
			const pkg = JSON.parse(readFileSync(path.join(wtDir, "package.json"), "utf8"));
			if (pkg?.scripts?.build) {
				const bld = await runCommandBounded("npm run build", {
					cwd: wtDir,
					timeoutMs: 120_000,
					signal,
				});
				if (bld.exitCode !== 0) {
					stages.static = "failed";
					return {
						ok: false,
						stages,
						error: `Stage 1 (Build) failed:\n${bld.stdout}\n${bld.stderr}`.trim(),
					};
				}
			}
		}
	}
	stages.static = "passed";
	onStage?.("static", "passed");

	// Stage 2: Automated Tests + Immutable Survival Spine Invariants
	onStage?.("tests", "running");
	if (customGates?.testCheck) {
		const r = await customGates.testCheck(wtDir);
		if (!r.ok) {
			stages.tests = "failed";
			return { ok: false, stages, error: `Stage 2 (Tests) failed:\n${r.error}` };
		}
	} else {
		const spinePath = path.join(wtDir, "tests", "survival-invariants.test.mjs");
		if (existsSync(spinePath)) {
			onLog?.("Stage 2/4: Running Survival Spine invariants");
			const sp = await runCommandBounded("node --test tests/survival-invariants.test.mjs", {
				cwd: wtDir,
				timeoutMs: 45_000,
				signal,
			});
			if (sp.exitCode !== 0) {
				stages.tests = "failed";
				return {
					ok: false,
					stages,
					error: `Stage 2 (Survival Invariants) failed:\n${sp.stdout}\n${sp.stderr}`.trim(),
				};
			}
		}
		if (args.testCommand) {
			onLog?.(`Stage 2/4: Tests (${args.testCommand})`);
			const t = await runCommandBounded(args.testCommand, {
				cwd: wtDir,
				timeoutMs: 90_000,
				sandbox: true,
				signal,
			});
			if (t.exitCode !== 0) {
				stages.tests = "failed";
				return {
					ok: false,
					stages,
					error: `Stage 2 (Tests) failed:\n${t.stdout}\n${t.stderr}`.trim(),
				};
			}
		}
	}
	stages.tests = "passed";
	onStage?.("tests", "passed");

	// Stage 3: Shadow Runtime Boot & Multimodal Qwen 4 Vision Gate
	onStage?.("shadow", "running");
	let visualScore = null;
	let visualVerdict = null;
	let snapshotFile = null;
	if (customGates?.shadowCheck) {
		const r = await customGates.shadowCheck(wtDir);
		if (!r.ok) {
			stages.shadow = "failed";
			return { ok: false, stages, error: `Stage 3 (Shadow) failed:\n${r.error}` };
		}
	} else if (existsSync(path.join(wtDir, ".output", "server", "index.mjs"))) {
		const port = await portAllocator.allocate(4173, 4189);
		onLog?.(`Stage 3/4: Shadow boot + Vision Gate on :${port}`);
		const proc = spawnManaged("node", [".output/server/index.mjs"], {
			cwd: wtDir,
			env: { PORT: String(port), HOST: "127.0.0.1" },
		});
		const shadowUrl = `http://127.0.0.1:${port}/`;
		const probe = await waitForHttpOk(shadowUrl, 10_000);
		if (!probe.ok || !String(probe.body || "").includes("<")) {
			await killProcessGroup(proc, 1200);
			portAllocator.release(port);
			stages.shadow = "failed";
			return {
				ok: false,
				stages,
				error: `Stage 3 (Shadow Boot) failed: ${probe.error || "Invalid HTML response"}`,
			};
		}

		// Capture shadow screenshot via Playwright (graceful no-op if Chromium unavailable)
		const afterTmp = path.join(repoRoot, ".observatory-evolution", "snapshots", `candidate-${mission.id}.png`);
		const shot = await captureShadowScreenshot(shadowUrl, afterTmp);
		await killProcessGroup(proc, 1200);
		portAllocator.release(port);

		if (shot.available) {
			const headShort = (
				await runCommandBounded("git rev-parse --short HEAD", { cwd: repoRoot, timeoutMs: 5000 })
			).stdout.trim();
			const baselinePath = await ensureBaselineSnapshot({
				repoRoot,
				headShort,
				portAllocator,
				onLog,
			});
			const vc = await runVisionCritic({
				llmConfig,
				mission,
				baselinePngPath: baselinePath && existsSync(baselinePath) ? baselinePath : null,
				afterPngPath: shot.outPath,
				pageErrors: shot.pageErrors,
				webglErrors: shot.webglErrors,
				blankCanvas: shot.blankCanvas,
				diffStats: mission.diffStats,
				visionChatFn,
			});
			visualScore = vc.visualScore;
			visualVerdict = vc.visualVerdict;
			if (!vc.ok) {
				stages.shadow = "failed";
				return {
					ok: false,
					stages,
					visualRejected: true,
					visualScore,
					visualVerdict,
					error: `Stage 3 (Vision Gate) rejected render:\n${vc.reasons.join("\n")}${vc.fixInstructions ? `\nFix: ${vc.fixInstructions}` : ""}`,
				};
			}
			snapshotFile = archiveSnapshot(repoRoot, shot.outPath, `${Date.now()}-${mission.id}.png`);
		}
	}
	stages.shadow = "passed";
	onStage?.("shadow", "passed");

	// Commit verified changes on isolated branch
	await runCommandBounded("git add -A -- . ':!node_modules' ':!voice-sidecar/.venv'", {
		cwd: wtDir,
		timeoutMs: 15_000,
	});
	// Hard second Immutable Kernel Guard gate: catches edits performed via exec_cmd
	const stagedNamesRes = await runCommandBounded(
		"git diff --cached --name-only --no-renames",
		{ cwd: wtDir, timeoutMs: 10_000 },
	);
	const stagedPaths = String(stagedNamesRes.stdout || "")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	if (stagedPaths.length === 0) {
		return { ok: false, stages, error: "No changes produced inside worktree." };
	}
	for (const relPath of stagedPaths) {
		let nextContent;
		let prevContent = "";
		if (path.basename(relPath) === "package.json") {
			const showRes = await runGitArgs(["show", `:${relPath}`], {
				cwd: wtDir,
				timeoutMs: 5000,
			});
			if (showRes.exitCode === 0) nextContent = showRes.stdout;
			const headShowRes = await runGitArgs(["show", `HEAD:${relPath}`], {
				cwd: wtDir,
				timeoutMs: 5000,
			});
			if (headShowRes.exitCode === 0) prevContent = headShowRes.stdout;
		}
		try {
			assertWritablePath(wtDir, relPath, "self_evolution", nextContent, prevContent);
		} catch (err) {
			await runCommandBounded("git reset -q", { cwd: wtDir, timeoutMs: 10_000 });
			return {
				ok: false,
				stages,
				error: err instanceof Error ? err.message : String(err),
			};
		}
	}
	const safeTitle = String(mission.title ?? "evolution").replace(/[\r\n]+/g, " ").trim();
	const commitRes = await runGitArgs(
		["commit", "-m", `[forge-evo] ${safeTitle}`],
		{ cwd: wtDir, timeoutMs: 15_000 },
	);
	if (commitRes.exitCode !== 0) {
		return {
			ok: false,
			stages,
			error: `Worktree commit failed: ${commitRes.stderr || commitRes.stdout}`,
		};
	}

	// Stage 4: Clean-tree guard + Rollback tag + Autonomous merge
	const cleanliness = await isMainCheckoutClean(repoRoot);
	if (!cleanliness.clean) {
		onLog?.(
			`Main checkout has uncommitted edits (${cleanliness.dirtyLines.length} files); keeping branch ${branch} intact.`,
		);
		return {
			ok: false,
			terminal: true,
			awaitingCleanTree: true,
			branch,
			stages,
			visualScore,
			visualVerdict,
			snapshotFile,
			error: `Main checkout is dirty (${cleanliness.dirtyLines.slice(0, 3).join(", ")}). Verified branch '${branch}' preserved.`,
		};
	}

	const headRes = await runCommandBounded("git rev-parse --short HEAD", {
		cwd: repoRoot,
		timeoutMs: 8000,
	});
	const preMergeHash = headRes.stdout.trim();
	const ts = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
	const preMergeRef = `obs-good-${ts}-${preMergeHash}`;

	await runGitArgs(["tag", preMergeRef, "HEAD"], {
		cwd: repoRoot,
		timeoutMs: 8000,
	});
	await runGitArgs(
		["update-ref", "refs/observatory/last-known-good", "HEAD"],
		{ cwd: repoRoot, timeoutMs: 8000 },
	);

	const mergeRes = await runGitArgs(
		["merge", "--no-ff", branch, "-m", `[forge-evo] ${safeTitle}`],
		{ cwd: repoRoot, timeoutMs: 20_000 },
	);
	if (mergeRes.exitCode !== 0) {
		await runCommandBounded("git merge --abort", { cwd: repoRoot, timeoutMs: 8000 });
		return {
			ok: false,
			stages,
			error: `Merge conflict into main checkout:\n${mergeRes.stderr || mergeRes.stdout}`,
		};
	}

	const mergedHashRes = await runCommandBounded("git rev-parse --short HEAD", {
		cwd: repoRoot,
		timeoutMs: 8000,
	});
	const commitHash = mergedHashRes.stdout.trim();
	await removeWorktreeCleanly(repoRoot, wtDir);
	stages.canary = "pending";
	return {
		ok: true,
		stages,
		commitHash,
		preMergeRef,
		preMergeHash,
		branch,
		filesChanged: stagedPaths,
		visualScore,
		visualVerdict,
		snapshotFile,
	};
}
