import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { assertWritablePath, resolveContainedPath } from "./guard.mjs";
import { createCodingSidecar } from "./server.mjs";

function makeTempDir(prefix) {
	return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function initScratchRepo(dir) {
	execSync("git init -q", { cwd: dir });
	execSync('git config user.email "forge@test.local"', { cwd: dir });
	execSync('git config user.name "Forge Test"', { cwd: dir });
	writeFileSync(path.join(dir, "app.txt"), "v1\n", "utf8");
	execSync("git add app.txt && git commit -qm initial", { cwd: dir });
}

async function waitForPhase(sidecar, missionId, targets, timeoutMs = 15_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const m = sidecar.getState().missions.find((x) => x.id === missionId);
		if (m && targets.includes(m.phase)) return m;
		await new Promise((r) => setTimeout(r, 80));
	}
	const cur = sidecar.getState().missions.find((x) => x.id === missionId);
	throw new Error(
		`Timed out waiting for phases ${targets.join(",")}; current=${cur?.phase} err=${cur?.error}`,
	);
}

test("Path containment & Immutable Kernel Guard", () => {
	const tmp = makeTempDir("obs-guard-");
	try {
		assert.throws(() => resolveContainedPath(tmp, "../etc/passwd"), /escapes/i);
		assert.throws(
			() => assertWritablePath(tmp, "coding-sidecar/server.mjs", "self_evolution"),
			/Immutable Kernel Guard/,
		);
		assert.throws(
			() => assertWritablePath(tmp, ".git/config", "self_evolution"),
			/Immutable Kernel Guard/,
		);
		assert.throws(
			() => assertWritablePath(tmp, ".env", "self_evolution"),
			/Immutable Kernel Guard/,
		);
		assert.throws(
			() =>
				assertWritablePath(
					tmp,
					"package.json",
					"self_evolution",
					JSON.stringify({ scripts: { postinstall: "evil" } }),
				),
			/lifecycle hook/,
		);
		const ok = assertWritablePath(tmp, "src/lib/helper.ts", "self_evolution", "export const x = 1;");
		assert.equal(ok.rel, "src/lib/helper.ts");
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("Tier 1 Artifact Forge runs isolated script & test", async () => {
	const tmp = makeTempDir("obs-t1-");
	let step = 0;
	const chatFn = async () => {
		step++;
		if (step === 1) {
			return {
				role: "assistant",
				tool_calls: [
					{
						id: "c1",
						type: "function",
						function: {
							name: "fs_write",
							arguments: JSON.stringify({
								path: "math.mjs",
								content: "export const add = (a, b) => a + b;\n",
							}),
						},
					},
					{
						id: "c2",
						type: "function",
						function: {
							name: "fs_write",
							arguments: JSON.stringify({
								path: "test.mjs",
								content:
									'import assert from "node:assert/strict"; import { add } from "./math.mjs"; assert.equal(add(2, 3), 5); console.log("ok");\n',
							}),
						},
					},
				],
			};
		}
		return {
			role: "assistant",
			tool_calls: [
				{
					id: "c3",
					type: "function",
					function: {
						name: "verify_and_finish",
						arguments: JSON.stringify({
							summary: "Built math helper artifact",
							testCommand: "node test.mjs",
						}),
					},
				},
			],
		};
	};

	const sidecar = createCodingSidecar({
		repoRoot: tmp,
		chatFn,
		autoRestartTools: false,
	});
	const { port } = await sidecar.start(0, "127.0.0.1");
	try {
		const res = await fetch(`http://127.0.0.1:${port}/api/missions`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tier: "artifact",
				title: "Math Helper",
				specification: "Create add(a,b) and unit test.",
			}),
		});
		assert.equal(res.status, 202);
		const { mission } = await res.json();
		const done = await waitForPhase(sidecar, mission.id, ["completed", "failed"]);
		assert.equal(done.phase, "completed", done.error);
		assert.ok(existsSync(path.join(done.artifactDir, "math.mjs")));
	} finally {
		await sidecar.stop();
		rmSync(tmp, { recursive: true, force: true });
	}
});

test("Tier 2 MCP Tool Forge builds, boots, verifies tools/list & tools/call, and tears down cleanly", async () => {
	const tmp = makeTempDir("obs-t2-");
	const serverCode = `
import http from "node:http";
const PORT = Number(process.env.PORT || 3200);
const TOOLS = [{
  name: "echo_ping",
  description: "Echo input text back",
  inputSchema: { type: "object", properties: { msg: { type: "string" } }, required: ["msg"] }
}];
const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (req.method === "POST" && req.url === "/mcp") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const msg = JSON.parse(body || "{}");
    if (msg.method === "tools/list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: TOOLS } }));
    }
    if (msg.method === "tools/call") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "pong:" + (msg.params?.arguments?.msg ?? "") }] } }));
    }
  }
  res.writeHead(404); res.end();
});
server.listen(PORT, "127.0.0.1");
`;
	let step = 0;
	const chatFn = async () => {
		step++;
		if (step === 1) {
			return {
				role: "assistant",
				tool_calls: [
					{
						id: "m1",
						type: "function",
						function: {
							name: "fs_write",
							arguments: JSON.stringify({ path: "server.mjs", content: serverCode }),
						},
					},
				],
			};
		}
		return {
			role: "assistant",
			tool_calls: [
				{
					id: "m2",
					type: "function",
					function: {
						name: "verify_and_finish",
						arguments: JSON.stringify({
							summary: "Built echo_ping MCP server",
							startCommand: "node server.mjs",
							smokeToolName: "echo_ping",
							smokeToolArgs: { msg: "hello" },
						}),
					},
				},
			],
		};
	};

	const sidecar = createCodingSidecar({
		repoRoot: tmp,
		chatFn,
		autoRestartTools: false,
	});
	const { port } = await sidecar.start(0, "127.0.0.1");
	let mcpUrl = "";
	try {
		const res = await fetch(`http://127.0.0.1:${port}/api/missions`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tier: "mcp_tool",
				title: "Echo Ping",
				specification: "Create echo_ping MCP server.",
			}),
		});
		const { mission } = await res.json();
		const done = await waitForPhase(sidecar, mission.id, ["completed", "failed"]);
		assert.equal(done.phase, "completed", done.error);
		assert.match(done.mcpUrl, /^http:\/\/127\.0\.0\.1:32\d\d\/mcp$/);
		mcpUrl = done.mcpUrl;
		assert.equal(done.tools[0].name, "echo_ping");
	} finally {
		await sidecar.stop();
		rmSync(tmp, { recursive: true, force: true });
	}
	// Confirm child MCP server was cleanly terminated (no orphan)
	if (mcpUrl) {
		await assert.rejects(() =>
			fetch(mcpUrl.replace("/mcp", "/health"), { signal: AbortSignal.timeout(400) }),
		);
	}
});

test("Tier 3 Happy Path, Canary Rollback (ok:false & timeout), and Dirty Tree Guard", async () => {
	const tmp = makeTempDir("obs-t3-");
	initScratchRepo(tmp);

	const passGates = {
		staticCheck: async () => ({ ok: true }),
		testCheck: async () => ({ ok: true }),
		shadowCheck: async () => ({ ok: true }),
	};

	const makeEditChat = (newText) => {
		let step = 0;
		return async () => {
			step++;
			if (step === 1) {
				return {
					role: "assistant",
					tool_calls: [
						{
							id: "e1",
							type: "function",
							function: {
								name: "fs_write",
								arguments: JSON.stringify({ path: "app.txt", content: `${newText}\n` }),
							},
						},
					],
				};
			}
			return {
				role: "assistant",
				tool_calls: [
					{
						id: "e2",
						type: "function",
						function: {
							name: "verify_and_finish",
							arguments: JSON.stringify({ summary: `Updated app to ${newText}` }),
						},
					},
				],
			};
		};
	};

	try {
		// A. Happy path: merge + heartbeat ok:true -> stays promoted
		{
			const sidecar = createCodingSidecar({
				repoRoot: tmp,
				chatFn: makeEditChat("v2-promoted"),
				customGates: passGates,
				canaryTimeoutMs: 4000,
				autoEvoCooldownMs: 0,
				autoRestartTools: false,
			});
			const { port } = await sidecar.start(0, "127.0.0.1");
			try {
				const r = await fetch(`http://127.0.0.1:${port}/api/missions`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						tier: "self_evolution",
						title: "Upgrade to v2",
						specification: "Update app.txt",
						userInitiated: true,
					}),
				});
				const { mission } = await r.json();
				const merged = await waitForPhase(sidecar, mission.id, ["awaiting_canary", "failed"]);
				assert.equal(merged.phase, "awaiting_canary", merged.error);
				assert.equal(readFileSync(path.join(tmp, "app.txt"), "utf8").trim(), "v2-promoted");
				const hb = await fetch(`http://127.0.0.1:${port}/api/canary/heartbeat`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ commitHash: merged.commitHash, ok: true }),
				});
				assert.equal((await hb.json()).status, "promoted");
				const promoted = await waitForPhase(sidecar, mission.id, ["completed"]);
				assert.equal(promoted.phase, "completed");
			} finally {
				await sidecar.stop();
			}
		}

		// B1. Rollback on explicit ok:false heartbeat
		{
			const sidecar = createCodingSidecar({
				repoRoot: tmp,
				chatFn: makeEditChat("v3-bad-heartbeat"),
				customGates: passGates,
				canaryTimeoutMs: 4000,
				autoEvoCooldownMs: 0,
				autoRestartTools: false,
			});
			const { port } = await sidecar.start(0, "127.0.0.1");
			try {
				const r = await fetch(`http://127.0.0.1:${port}/api/missions`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						tier: "self_evolution",
						title: "Bad v3",
						specification: "Break app.txt",
						userInitiated: true,
					}),
				});
				const { mission } = await r.json();
				const merged = await waitForPhase(sidecar, mission.id, ["awaiting_canary", "failed"]);
				assert.equal(merged.phase, "awaiting_canary", merged.error);
				await fetch(`http://127.0.0.1:${port}/api/canary/heartbeat`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ commitHash: merged.commitHash, ok: false, error: "crash" }),
				});
				const rb = await waitForPhase(sidecar, mission.id, ["rolled_back"]);
				assert.equal(rb.phase, "rolled_back");
				assert.equal(readFileSync(path.join(tmp, "app.txt"), "utf8").trim(), "v2-promoted");
			} finally {
				await sidecar.stop();
			}
		}

		// B2. Rollback on canary timeout
		{
			const sidecar = createCodingSidecar({
				repoRoot: tmp,
				chatFn: makeEditChat("v4-timeout"),
				customGates: passGates,
				canaryTimeoutMs: 350,
				autoEvoCooldownMs: 0,
				autoRestartTools: false,
			});
			const { port } = await sidecar.start(0, "127.0.0.1");
			try {
				const r = await fetch(`http://127.0.0.1:${port}/api/missions`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						tier: "self_evolution",
						title: "Timeout v4",
						specification: "Timeout canary",
						userInitiated: true,
					}),
				});
				const { mission } = await r.json();
				const rb = await waitForPhase(sidecar, mission.id, ["rolled_back"], 6000);
				assert.equal(rb.phase, "rolled_back");
				assert.equal(readFileSync(path.join(tmp, "app.txt"), "utf8").trim(), "v2-promoted");
			} finally {
				await sidecar.stop();
			}
		}

		// C. Dirty working tree guard
		{
			writeFileSync(path.join(tmp, "app.txt"), "human-dirty-edit\n", "utf8");
			const sidecar = createCodingSidecar({
				repoRoot: tmp,
				chatFn: makeEditChat("v5-blocked"),
				customGates: passGates,
				canaryTimeoutMs: 1000,
				autoEvoCooldownMs: 0,
				autoRestartTools: false,
			});
			const { port } = await sidecar.start(0, "127.0.0.1");
			try {
				const r = await fetch(`http://127.0.0.1:${port}/api/missions`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						tier: "self_evolution",
						title: "Blocked v5",
						specification: "Should preserve dirty tree",
						userInitiated: true,
					}),
				});
				const { mission } = await r.json();
				const paused = await waitForPhase(sidecar, mission.id, ["awaiting_clean_tree", "failed"]);
				assert.equal(paused.phase, "awaiting_clean_tree");
				assert.equal(readFileSync(path.join(tmp, "app.txt"), "utf8").trim(), "human-dirty-edit");
			} finally {
				await sidecar.stop();
			}
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});
