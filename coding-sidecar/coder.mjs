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
import {
	autoCompactMessages,
	hashToolArgs,
	isContextOverflowError,
	probeContextWindow,
	pruneStructuralPayloads,
	shrinkContextWindow,
	StallTracker,
} from "./context-manager.mjs";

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

const DEFAULT_MAX_TOTAL_TURNS = 80;
const MAX_VERIFY_CYCLES = 4;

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
 * Tier A structural payload pruning: keeps recent 6 turns verbatim and
 * compacts both older tool outputs and older fs_write/fs_edit tool_call args.
 */
export function compactMessages(messages) {
	return pruneStructuralPayloads(messages, { keepRecentTurns: 6 });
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
			sandbox: true,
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

async function defaultCallLlm({ llmConfig, messages, signal, omitTools = false }) {
	const url = normalizeChatUrl(llmConfig.baseUrl);
	if (!url || !llmConfig.model) {
		throw new Error("No LLM configured for coding-sidecar (set primaryLlmNode or OBSERVATORY_LLM_BASE_URL/MODEL).");
	}
	const headers = { "Content-Type": "application/json" };
	if (llmConfig.apiKey) headers.Authorization = `Bearer ${llmConfig.apiKey}`;
	const reqPayload = {
		model: llmConfig.model,
		temperature: 0.2,
		...(typeof llmConfig.maxTokens === "number" && llmConfig.maxTokens > 0
			? { max_tokens: llmConfig.maxTokens }
			: {}),
		...(omitTools
			? {}
			: {
					tools: CODING_TOOLS,
					tool_choice: "auto",
				}),
		messages,
	};
	const resp = await fetch(url, {
		method: "POST",
		headers,
		signal,
		body: JSON.stringify(reqPayload),
	});
	if (!resp.ok) {
		const errText = await resp.text().catch(() => "");
		throw new Error(`LLM HTTP ${resp.status}: ${errText.slice(0, 240)}`);
	}
	const body = await resp.json();
	const choice = body?.choices?.[0] ?? {};
	return {
		message: choice.message ?? { role: "assistant", content: "" },
		finishReason: choice.finish_reason ?? choice.finishReason ?? "stop",
		usage: body?.usage ?? null,
	};
}

/**
 * Normalizes both production `defaultCallLlm` responses (`{ message, finishReason, usage }`)
 * and unit-test `chatFn` mocks that return a raw `{ role, content, tool_calls }` message.
 */
export function normalizeLlmTurnResponse(raw) {
	if (!raw || typeof raw !== "object") {
		return {
			message: { role: "assistant", content: "" },
			finishReason: "stop",
			usage: null,
		};
	}
	if (raw.message && typeof raw.message === "object") {
		return {
			message: raw.message,
			finishReason:
				raw.finishReason ?? raw.finish_reason ?? raw.message.finish_reason ?? "stop",
			usage: raw.usage ?? null,
		};
	}
	if (Array.isArray(raw.choices) && raw.choices[0]) {
		const ch = raw.choices[0];
		return {
			message: ch.message ?? { role: "assistant", content: "" },
			finishReason: ch.finish_reason ?? ch.finishReason ?? "stop",
			usage: raw.usage ?? null,
		};
	}
	return {
		message: raw,
		finishReason: raw.finishReason ?? raw.finish_reason ?? "stop",
		usage: raw.usage ?? null,
	};
}

export async function runCodingAgentLoop({
	mission,
	rootDir,
	llmConfig,
	signal,
	chatFn,
	summaryChatFn,
	onVerify = async () => ({ ok: true }),
	onStep,
	onLog,
}) {
	const callLlm = chatFn ?? defaultCallLlm;
	const callSummaryLlm =
		summaryChatFn ??
		(chatFn
			? null
			: (opts) => defaultCallLlm({ ...opts, omitTools: true }));
	const touchedFiles = new Set();
	let verifyCycles = 0;
	let compactionsCount = 0;
	let lastPromptTokens = 0;

	const maxTotalTurns = Math.max(
		4,
		Number(
			mission?.maxTurns ??
				process.env.OBSERVATORY_CODING_MAX_TURNS ??
				DEFAULT_MAX_TOTAL_TURNS,
		) || DEFAULT_MAX_TOTAL_TURNS,
	);

	const stallTracker = new StallTracker({
		nudgeAfterFailures: mission?.stallNudgeFailures ?? 3,
		terminateAfterNoProgressTurns: mission?.stallTerminateTurns ?? 6,
	});

	let contextWindow = await probeContextWindow(llmConfig, {
		skipNetwork: Boolean(chatFn && !llmConfig?.contextWindow),
	});

	let messages = [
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

	for (let turn = 1; turn <= maxTotalTurns; turn++) {
		if (signal?.aborted) {
			return {
				ok: false,
				cancelled: true,
				summary: "Mission cancelled",
				files: [...touchedFiles],
			};
		}
		onStep?.({ turn, label: `Turn ${turn}/${maxTotalTurns}` });

		// Tier A + B + C: Prune old payloads every turn, and auto-compact with git re-anchor at >=78% window
		const compactedRes = await autoCompactMessages({
			messages,
			rootDir,
			llmConfig,
			callSummaryLlm,
			touchedFiles: [...touchedFiles],
			lastPromptTokens,
			contextWindow,
			signal,
			onLog,
		});
		messages = compactedRes.messages;
		if (compactedRes.compacted) {
			compactionsCount++;
			lastPromptTokens = 0;
		}

		let turnResp;
		let overflowRetries = 0;
		while (true) {
			try {
				const raw = await callLlm({
					llmConfig,
					messages,
					signal,
					turn,
				});
				turnResp = normalizeLlmTurnResponse(raw);
				break;
			} catch (err) {
				if (isContextOverflowError(err) && overflowRetries < 2) {
					overflowRetries++;
					contextWindow = shrinkContextWindow(llmConfig, 0.8);
					onLog?.(
						`HTTP 400 context overflow on turn ${turn} — shrunk contextWindow to ${contextWindow} and forcing compaction (retry ${overflowRetries}/2)`,
					);
					const forced = await autoCompactMessages({
						messages,
						rootDir,
						llmConfig,
						callSummaryLlm,
						touchedFiles: [...touchedFiles],
						lastPromptTokens,
						contextWindow,
						signal,
						force: true,
						keepTailTurns: Math.max(2, 4 - overflowRetries),
						onLog,
					});
					messages = forced.messages;
					compactionsCount++;
					lastPromptTokens = 0;
					continue;
				}
				throw err;
			}
		}

		const msg = turnResp.message;
		const finishReason = String(turnResp.finishReason ?? "stop").toLowerCase();
		const promptTok = Number(
			turnResp.usage?.prompt_tokens ?? turnResp.usage?.input_tokens ?? 0,
		);
		if (Number.isFinite(promptTok) && promptTok > 0) {
			lastPromptTokens = promptTok;
		}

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
			if (finishReason === "length" || finishReason === "max_tokens") {
				onLog?.(
					`Turn ${turn} hit finish_reason=length without completed tool call; requesting continuation.`,
				);
				messages.push({
					role: "user",
					content:
						"Your previous output was truncated (finish_reason=length) before a complete tool call was emitted. Continue directly by invoking the needed coding tool (`fs_edit` or smaller `fs_write` chunks) without repeating long reasoning.",
				});
				continue;
			}
			messages.push({
				role: "user",
				content:
					"Use the coding tools to make your changes, then call verify_and_finish(summary, ...).",
			});
			const stallNoTool = stallTracker.recordTurn({
				toolRecords: [],
				madeProgress: false,
			});
			if (stallNoTool.action === "terminate") {
				return {
					ok: false,
					stalled: true,
					summary: stallNoTool.reason,
					files: [...touchedFiles],
					compactions: compactionsCount,
				};
			}
			continue;
		}

		const turnToolRecords = [];
		let madeProgressThisTurn = false;
		const filesBeforeTurn = touchedFiles.size;

		for (const tc of toolCalls) {
			if (signal?.aborted) {
				return {
					ok: false,
					cancelled: true,
					summary: "Mission cancelled",
					files: [...touchedFiles],
				};
			}
			const toolName = tc.function?.name;
			let args = {};
			try {
				args =
					typeof tc.function?.arguments === "string"
						? JSON.parse(tc.function.arguments || "{}")
						: (tc.function?.arguments ?? {});
			} catch (err) {
				const truncHint =
					finishReason === "length" || finishReason === "max_tokens"
						? " Tool arguments were truncated at output token limit (finish_reason=length). Prefer surgical `fs_edit` replacements or write files in smaller modular chunks."
						: "";
				const errMsg = `Invalid JSON arguments: ${err.message}.${truncHint}`;
				messages.push({
					role: "tool",
					tool_call_id: tc.id,
					name: toolName,
					content: errMsg,
				});
				turnToolRecords.push({
					toolName: toolName || "unknown",
					argsHash: hashToolArgs(toolName || "unknown", String(tc.function?.arguments ?? "").slice(0, 120)),
					ok: false,
					output: errMsg,
				});
				continue;
			}

			if (toolName === "verify_and_finish") {
				verifyCycles++;
				madeProgressThisTurn = true;
				onLog?.(
					`VERIFY cycle ${verifyCycles}/${MAX_VERIFY_CYCLES}: ${args.summary ?? ""}`,
				);
				const vRes = await onVerify({
					args,
					files: [...touchedFiles],
					cycle: verifyCycles,
				});
				if (vRes.ok) {
					return {
						ok: true,
						summary: String(args.summary || "Completed"),
						finishArgs: args,
						files: [...touchedFiles],
						verify: vRes,
						compactions: compactionsCount,
					};
				}
				if (vRes.terminal) {
					return {
						ok: false,
						summary: vRes.error || "Verification stopped",
						files: [...touchedFiles],
						verify: vRes,
						compactions: compactionsCount,
					};
				}
				if (verifyCycles >= MAX_VERIFY_CYCLES) {
					return {
						ok: false,
						summary: `Verification failed after ${MAX_VERIFY_CYCLES} cycles: ${vRes.error}`,
						files: [...touchedFiles],
						verify: vRes,
						compactions: compactionsCount,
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
					onFileTouch: (rel) => {
						touchedFiles.add(rel);
						madeProgressThisTurn = true;
					},
				});
			} catch (err) {
				toolRes = {
					ok: false,
					output: err instanceof Error ? err.message : String(err),
				};
				onLog?.(`BLOCKED/ERR ${toolName}: ${toolRes.output}`);
			}
			if (
				toolRes.ok &&
				(toolName === "fs_write" ||
					toolName === "fs_edit" ||
					(toolName === "exec_cmd" && turn <= 4) ||
					(toolName === "fs_read" && turn <= 3) ||
					(toolName === "fs_list" && turn <= 2) ||
					(toolName === "fs_search" && turn <= 3))
			) {
				madeProgressThisTurn = true;
			}
			if (touchedFiles.size > filesBeforeTurn) {
				madeProgressThisTurn = true;
			}
			turnToolRecords.push({
				toolName,
				args,
				argsHash: hashToolArgs(toolName, args),
				ok: toolRes.ok,
				output: toolRes.output,
			});
			messages.push({
				role: "tool",
				tool_call_id: tc.id,
				name: toolName,
				content: toolRes.output,
			});
		}

		const stallVerdict = stallTracker.recordTurn({
			toolRecords: turnToolRecords,
			madeProgress: madeProgressThisTurn,
		});
		if (stallVerdict.action === "nudge") {
			onLog?.(`STALL NUDGE: ${stallVerdict.reason}`);
			messages.push({
				role: "user",
				content: `[SUPERVISOR STRATEGY NUDGE] ${stallVerdict.reason}`,
			});
		} else if (stallVerdict.action === "terminate") {
			onLog?.(`STALL TERMINATED: ${stallVerdict.reason}`);
			return {
				ok: false,
				stalled: true,
				summary: stallVerdict.reason,
				error: stallVerdict.reason,
				files: [...touchedFiles],
				compactions: compactionsCount,
			};
		}
	}

	return {
		ok: false,
		summary: `Reached max turns (${maxTotalTurns}) without passing verification.`,
		files: [...touchedFiles],
		compactions: compactionsCount,
	};
}
