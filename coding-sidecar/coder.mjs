import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import {
	assertWritablePath,
	resolveContainedPath,
	runCommandBounded,
} from "./guard.mjs";

const SKIP_DIRS = new Set([
	"node_modules",
	".git",
	"dist",
	".venv",
	"__pycache__",
	".observatory-worktrees",
	".output",
	".nitro",
	".tanstack",
]);

const MAX_TURNS = 24;
const MAX_VERIFY_CYCLES = 3;

export function stripThinkBlocks(text) {
	if (typeof text !== "string") return "";
	return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export function normalizeChatUrl(baseUrl) {
	const base = (baseUrl ?? "").trim().replace(/\/+$/, "");
	if (!base) return "";
	if (base.endsWith("/chat/completions")) return base;
	if (base.endsWith("/responses")) {
		return `${base.slice(0, -"/responses".length)}/chat/completions`;
	}
	if (base.endsWith("/v1")) return `${base}/chat/completions`;
	return `${base}/v1/chat/completions`;
}

export function computeDiffStats(diffText) {
	let added = 0;
	let removed = 0;
	const files = new Set();
	for (const line of String(diffText || "").split("\n")) {
		if (line.startsWith("+++ b/")) files.add(line.slice(6).trim());
		else if (line.startsWith("+") && !line.startsWith("+++")) added++;
		else if (line.startsWith("-") && !line.startsWith("---")) removed++;
	}
	return { added, removed, files: [...files] };
}

export const CODING_TOOLS = [
	{
		type: "function",
		function: {
			name: "fs_list",
			description: "List compact file tree inside the mission root directory.",
			parameters: {
				type: "object",
				properties: {
					path: { type: "string" },
					maxDepth: { type: "number" },
				},
			},
		},
	},
	{
		type: "function",
		function: {
			name: "fs_search",
			description: "Fast regex search across files in mission root (capped at 60 hits).",
			parameters: {
				type: "object",
				properties: {
					pattern: { type: "string" },
					path: { type: "string" },
					fileGlob: { type: "string" },
				},
				required: ["pattern"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "fs_read",
			description: "Read line-numbered content from a file (max 250 lines per call).",
			parameters: {
				type: "object",
				properties: {
					path: { type: "string" },
					startLine: { type: "number" },
					endLine: { type: "number" },
				},
				required: ["path"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "fs_edit",
			description:
				"Surgical exact search-and-replace edit. Preferred over full rewrites.",
			parameters: {
				type: "object",
				properties: {
					path: { type: "string" },
					oldText: { type: "string" },
					newText: { type: "string" },
				},
				required: ["path", "oldText", "newText"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "fs_write",
			description: "Create a new file or replace file content inside mission root.",
			parameters: {
				type: "object",
				properties: {
					path: { type: "string" },
					content: { type: "string" },
				},
				required: ["path", "content"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "exec_cmd",
			description: "Run a shell command strictly inside the mission root.",
			parameters: {
				type: "object",
				properties: {
					command: { type: "string" },
					timeoutMs: { type: "number" },
				},
				required: ["command"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "git_diff",
			description: "Inspect git diff stats and patch in the mission directory.",
			parameters: { type: "object", properties: {} },
		},
	},
	{
		type: "function",
		function: {
			name: "verify_and_finish",
			description:
				"Run the tier's automated verification gate. If it fails, errors are returned so you can iterate.",
			parameters: {
				type: "object",
				properties: {
					summary: { type: "string" },
					testCommand: { type: "string" },
					startCommand: { type: "string" },
					healthUrl: { type: "string" },
					smokeToolName: { type: "string" },
					smokeToolArgs: { type: "object" },
					exposeAsMcp: { type: "boolean" },
				},
				required: ["summary"],
			},
		},
	},
];

const MCP_TEMPLATE_GUIDE = `
Zero-boilerplate JSON-RPC 2.0 Streamable-HTTP MCP Server template (Node ESM):
\`\`\`js
import http from "node:http";
const PORT = Number(process.env.PORT || 3200);
const TOOLS = [{
  name: "example_tool",
  description: "Clear description of what this tool does",
  inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }
}];
const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, tools: TOOLS.map(t => t.name) }));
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
      const { name, arguments: args = {} } = msg.params || {};
      const text = JSON.stringify({ ok: true, tool: name, echo: args });
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } }));
    }
  }
  res.writeHead(404); res.end();
});
server.listen(PORT, "127.0.0.1", () => console.log("MCP listening on", PORT));
\`\`\`
Bind strictly to 127.0.0.1 and process.env.PORT. Provide a unit test script and pass it as testCommand and "node server.mjs" as startCommand to verify_and_finish.`;

export function buildSystemPrompt(mission) {
	const base =
		"You are Forge, Observatory OS's 100% local autonomous coding agent. " +
		"Work surgically inside your mission root using the provided tools. " +
		"Prefer fs_edit over full rewrites. Write real tests covering your changes. " +
		"When ready, call verify_and_finish(summary, ...). If verification fails, read the exact error and fix it.";

	if (mission.tier === "artifact") {
		return (
			`${base}\n\nTIER 1 — SOFTWARE ARTIFACT FORGE:\n` +
			"Build a clean, self-contained script, utility, or mini web app inside this isolated folder. " +
			"Run tests via testCommand; if it serves HTTP, bind 127.0.0.1:process.env.PORT and supply startCommand + healthUrl."
		);
	}
	if (mission.tier === "mcp_tool") {
		return `${base}\n\nTIER 2 — HOT-PLUGGABLE MCP TOOL FORGE:\n${MCP_TEMPLATE_GUIDE}`;
	}
	return (
		`${base}\n\nTIER 3 — OBSERVATORY SELF-EVOLUTION:\n` +
		"You are editing an isolated git worktree of Observatory OS. " +
		"Hard rule: NEVER touch coding-sidecar/**, .git/**, .env*, or package.json lifecycle hooks. " +
		"Make minimal, clean, type-safe edits in src/, glasses/, public/, or voice-sidecar/. " +
		"Always run tests covering your change before calling verify_and_finish."
	);
}

/**
 * Fallback parser for reasoning models that emit fenced JSON tool calls in
 * content instead of OpenAI `message.tool_calls`.
 */
export function parseFallbackToolCalls(content) {
	const clean = stripThinkBlocks(content);
	if (!clean) return [];
	const blocks = [...clean.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
	const candidates = blocks.length > 0 ? blocks.map((b) => b[1]) : [clean];
	const calls = [];
	for (const raw of candidates) {
		try {
			const obj = JSON.parse(raw.trim());
			const arr = Array.isArray(obj) ? obj : [obj];
			for (const item of arr) {
				if (item && typeof item.name === "string") {
					calls.push({
						id: `call_fb_${Date.now()}_${calls.length}`,
						type: "function",
						function: {
							name: item.name,
							arguments:
								typeof item.arguments === "string"
									? item.arguments
									: JSON.stringify(item.arguments ?? item.args ?? {}),
						},
					});
				}
			}
		} catch {
			// not a JSON tool call
		}
	}
	return calls;
}

/**
 * Keep the most recent 6 tool turns verbatim; compact older large fs_read /
 * exec_cmd outputs to short summaries to keep local 35B-A3B fast.
 */
function compactMessages(messages) {
	const toolIndices = [];
	for (let i = 0; i < messages.length; i++) {
		if (messages[i].role === "tool") toolIndices.push(i);
	}
	if (toolIndices.length <= 6) return messages;
	const cutoff = toolIndices[toolIndices.length - 6];
	return messages.map((m, idx) => {
		if (idx < cutoff && m.role === "tool" && typeof m.content === "string" && m.content.length > 420) {
			const firstLine = m.content.split("\n")[0]?.slice(0, 120) ?? "";
			return {
				...m,
				content: `[Compacted ${m.content.length} chars from ${m.name ?? "tool"}: ${firstLine}…]`,
			};
		}
		return m;
	});
}

function listTree(rootDir, relDir = ".", maxDepth = 3) {
	const { resolved } = resolveContainedPath(rootDir, relDir);
	const out = [];
	const walk = (dir, depth) => {
		if (depth > maxDepth || out.length >= 220) return;
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
				a.name.localeCompare(b.name),
			);
		} catch {
			return;
		}
		for (const e of entries) {
			if (SKIP_DIRS.has(e.name)) continue;
			const full = path.join(dir, e.name);
			const rel = path.relative(rootDir, full).replace(/\\/g, "/");
			if (e.isDirectory()) {
				out.push(`${rel}/`);
				walk(full, depth + 1);
			} else {
				out.push(rel);
			}
			if (out.length >= 220) break;
		}
	};
	walk(resolved, 0);
	return out.join("\n") || "(empty)";
}

function searchFiles(rootDir, pattern, relDir = ".", fileGlob) {
	const { resolved } = resolveContainedPath(rootDir, relDir);
	let rx;
	try {
		rx = new RegExp(pattern, "i");
	} catch (err) {
		return `Invalid regex: ${err.message}`;
	}
	const globRx = fileGlob
		? new RegExp(
				`^${fileGlob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
				"i",
			)
		: null;
	const hits = [];
	const walk = (dir) => {
		if (hits.length >= 60) return;
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			if (SKIP_DIRS.has(e.name)) continue;
			const full = path.join(dir, e.name);
			if (e.isDirectory()) {
				walk(full);
				continue;
			}
			if (globRx && !globRx.test(e.name)) continue;
			try {
				if (statSync(full).size > 512_000) continue;
				const content = readFileSync(full, "utf8");
				const lines = content.split("\n");
				const rel = path.relative(rootDir, full).replace(/\\/g, "/");
				for (let i = 0; i < lines.length; i++) {
					if (rx.test(lines[i])) {
						hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
						if (hits.length >= 60) return;
					}
				}
			} catch {
				// skip binary/unreadable
			}
		}
	};
	walk(resolved);
	return hits.join("\n") || "No matches.";
}

export async function runCodingTool({
	toolName,
	args,
	rootDir,
	tier,
	signal,
	onLog,
	onFileTouch,
}) {
	if (toolName === "fs_list") {
		return {
			ok: true,
			output: listTree(rootDir, args.path || ".", Number(args.maxDepth ?? 3)),
		};
	}
	if (toolName === "fs_search") {
		return {
			ok: true,
			output: searchFiles(rootDir, String(args.pattern || ""), args.path || ".", args.fileGlob),
		};
	}
	if (toolName === "fs_read") {
		const { resolved, rel } = resolveContainedPath(rootDir, String(args.path || ""));
		if (!existsSync(resolved)) return { ok: false, output: `File not found: ${rel}` };
		const lines = readFileSync(resolved, "utf8").split("\n");
		const start = Math.max(1, Number(args.startLine ?? 1));
		const end = Math.min(lines.length, Number(args.endLine ?? start + 249), start + 249);
		const body = lines
			.slice(start - 1, end)
			.map((l, i) => `${start + i}: ${l}`)
			.join("\n");
		return {
			ok: true,
			output: `File ${rel} (${start}-${end} of ${lines.length} lines):\n${body}`,
		};
	}
	if (toolName === "fs_write") {
		const content = String(args.content ?? "");
		const { resolved, rel } = assertWritablePath(rootDir, String(args.path || ""), tier, content);
		mkdirSync(path.dirname(resolved), { recursive: true });
		writeFileSync(resolved, content, "utf8");
		onFileTouch?.(rel);
		onLog?.(`WRITE ${rel} (${content.length} bytes)`);
		return { ok: true, output: `Wrote ${rel} (${content.length} bytes)` };
	}
	if (toolName === "fs_edit") {
		const targetRel = String(args.path || "");
		const oldText = String(args.oldText ?? "");
		const newText = String(args.newText ?? "");
		const { resolved, rel } = assertWritablePath(rootDir, targetRel, tier);
		if (!existsSync(resolved)) return { ok: false, output: `File not found: ${rel}` };
		const src = readFileSync(resolved, "utf8");
		const idx = src.indexOf(oldText);
		if (idx === -1) {
			return {
				ok: false,
				output: `oldText not found in ${rel}. Call fs_read to verify exact lines.`,
			};
		}
		if (src.indexOf(oldText, idx + 1) !== -1) {
			return {
				ok: false,
				output: `oldText matched multiple locations in ${rel}. Include more surrounding lines.`,
			};
		}
		const updated = `${src.slice(0, idx)}${newText}${src.slice(idx + oldText.length)}`;
		assertWritablePath(rootDir, targetRel, tier, updated);
		writeFileSync(resolved, updated, "utf8");
		onFileTouch?.(rel);
		onLog?.(`EDIT ${rel}`);
		return { ok: true, output: `Edited ${rel}` };
	}
	if (toolName === "exec_cmd") {
		const cmd = String(args.command || "").trim();
		if (!cmd) return { ok: false, output: "Missing command" };
		onLog?.(`EXEC ${cmd.slice(0, 120)}`);
		const res = await runCommandBounded(cmd, {
			cwd: rootDir,
			timeoutMs: Number(args.timeoutMs ?? 45_000),
			signal,
		});
		const combined = [
			`exitCode=${res.exitCode}${res.timedOut ? " (TIMED OUT)" : ""}`,
			res.stdout ? `STDOUT:\n${res.stdout}` : "",
			res.stderr ? `STDERR:\n${res.stderr}` : "",
		]
			.filter(Boolean)
			.join("\n");
		return { ok: res.exitCode === 0, output: combined };
	}
	if (toolName === "git_diff") {
		const res = await runCommandBounded("git status --short && git diff --stat && git diff", {
			cwd: rootDir,
			timeoutMs: 15_000,
			signal,
		});
		return { ok: true, output: res.stdout || "(clean)" };
	}
	return { ok: false, output: `Unknown tool: ${toolName}` };
}

async function defaultCallLlm({ llmConfig, messages, signal }) {
	const url = normalizeChatUrl(llmConfig.baseUrl);
	if (!url || !llmConfig.model) {
		throw new Error("No LLM configured for coding-sidecar (set primaryLlmNode or OBSERVATORY_LLM_BASE_URL/MODEL).");
	}
	const headers = { "Content-Type": "application/json" };
	if (llmConfig.apiKey) headers.Authorization = `Bearer ${llmConfig.apiKey}`;
	const resp = await fetch(url, {
		method: "POST",
		headers,
		signal,
		body: JSON.stringify({
			model: llmConfig.model,
			temperature: 0.2,
			max_tokens: 2048,
			tools: CODING_TOOLS,
			tool_choice: "auto",
			messages,
		}),
	});
	if (!resp.ok) {
		const errText = await resp.text().catch(() => "");
		throw new Error(`LLM HTTP ${resp.status}: ${errText.slice(0, 240)}`);
	}
	const body = await resp.json();
	return body?.choices?.[0]?.message ?? { role: "assistant", content: "" };
}

export async function runCodingAgentLoop({
	mission,
	rootDir,
	llmConfig,
	signal,
	chatFn,
	onVerify,
	onStep,
	onLog,
}) {
	const callLlm = chatFn ?? defaultCallLlm;
	const touchedFiles = new Set();
	let verifyCycles = 0;

	const messages = [
		{ role: "system", content: buildSystemPrompt(mission) },
		{
			role: "user",
			content:
				`MISSION (${mission.tier}): ${mission.title}\n` +
				`SPECIFICATION:\n${mission.specification}` +
				(mission.targetFiles?.length
					? `\nTARGET FILES: ${mission.targetFiles.join(", ")}`
					: ""),
		},
	];

	for (let turn = 1; turn <= MAX_TURNS; turn++) {
		if (signal?.aborted) {
			return { ok: false, cancelled: true, summary: "Mission cancelled", files: [...touchedFiles] };
		}
		onStep?.({ turn, label: `Turn ${turn}/${MAX_TURNS}` });
		const msg = await callLlm({
			llmConfig,
			messages: compactMessages(messages),
			signal,
			turn,
		});

		const content = typeof msg.content === "string" ? msg.content : "";
		let toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
		if (toolCalls.length === 0) {
			toolCalls = parseFallbackToolCalls(content);
		}
		// Never store reasoning_content in history
		messages.push({
			role: "assistant",
			content: stripThinkBlocks(content),
			...(Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0
				? { tool_calls: msg.tool_calls }
				: {}),
		});

		if (toolCalls.length === 0) {
			messages.push({
				role: "user",
				content:
					"Use the coding tools to make your changes, then call verify_and_finish(summary, ...).",
			});
			continue;
		}

		for (const tc of toolCalls) {
			if (signal?.aborted) {
				return { ok: false, cancelled: true, summary: "Mission cancelled", files: [...touchedFiles] };
			}
			const toolName = tc.function?.name;
			let args = {};
			try {
				args =
					typeof tc.function?.arguments === "string"
						? JSON.parse(tc.function.arguments || "{}")
						: (tc.function?.arguments ?? {});
			} catch (err) {
				messages.push({
					role: "tool",
					tool_call_id: tc.id,
					name: toolName,
					content: `Invalid JSON arguments: ${err.message}`,
				});
				continue;
			}

			if (toolName === "verify_and_finish") {
				verifyCycles++;
				onLog?.(`VERIFY cycle ${verifyCycles}/${MAX_VERIFY_CYCLES}: ${args.summary ?? ""}`);
				const vRes = await onVerify({
					args,
					files: [...touchedFiles],
					cycle: verifyCycles,
				});
				if (vRes.ok) {
					return {
						ok: true,
						summary: String(args.summary || "Completed"),
						files: [...touchedFiles],
						verify: vRes,
					};
				}
				if (vRes.terminal) {
					return {
						ok: false,
						summary: vRes.error || "Verification stopped",
						files: [...touchedFiles],
						verify: vRes,
					};
				}
				if (verifyCycles >= MAX_VERIFY_CYCLES) {
					return {
						ok: false,
						summary: `Verification failed after ${MAX_VERIFY_CYCLES} cycles: ${vRes.error}`,
						files: [...touchedFiles],
						verify: vRes,
					};
				}
				messages.push({
					role: "tool",
					tool_call_id: tc.id,
					name: toolName,
					content: `VERIFICATION FAILED (cycle ${verifyCycles}/${MAX_VERIFY_CYCLES}):\n${vRes.error}\nFix the issue and call verify_and_finish again.`,
				});
				continue;
			}

			let toolRes;
			try {
				toolRes = await runCodingTool({
					toolName,
					args,
					rootDir,
					tier: mission.tier,
					signal,
					onLog,
					onFileTouch: (rel) => touchedFiles.add(rel),
				});
			} catch (err) {
				toolRes = { ok: false, output: err instanceof Error ? err.message : String(err) };
				onLog?.(`BLOCKED/ERR ${toolName}: ${toolRes.output}`);
			}
			messages.push({
				role: "tool",
				tool_call_id: tc.id,
				name: toolName,
				content: toolRes.output,
			});
		}
	}

	return {
		ok: false,
		summary: `Reached max turns (${MAX_TURNS}) without passing verification.`,
		files: [...touchedFiles],
	};
}
