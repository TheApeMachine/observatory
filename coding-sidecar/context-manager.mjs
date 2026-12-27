/**
 * 3-Tier Context Window Manager & Stall Detector (`context-manager.mjs`).
 *
 * Tier A: Zero-cost structural payload pruning on every turn (compacts old
 *         `role: "tool"` outputs AND old `assistant.tool_calls` `fs_write` /
 *         `fs_edit` argument blobs while preserving recent turns verbatim).
 * Tier B: Threshold (>= 78% of contextWindow) & reactive (HTTP 400 context
 *         overflow) auto-compaction of middle turns into `<compacted_state>`.
 * Tier C: Ground-truth disk re-anchor (`git status --short` + `git diff --stat`)
 *         injected right after compaction so the agent never hallucinates state.
 */

import crypto from "node:crypto";
import { runCommandBounded } from "./guard.mjs";

const DEFAULT_CONTEXT_WINDOW = 32_768;
const MIN_CONTEXT_WINDOW = 4_096;
const COMPACT_THRESHOLD_RATIO = 0.78;

/** Cache of `(baseUrl|model) -> contextWindowTokens` */
const contextWindowCache = new Map();

function cacheKeyFor(llmConfig) {
	const base = String(llmConfig?.baseUrl ?? "")
		.trim()
		.replace(/\/+$/, "");
	const model = String(llmConfig?.model ?? "").trim();
	return `${base}|${model}`;
}

export function clearContextWindowCache() {
	contextWindowCache.clear();
}

export function isContextOverflowError(errOrText) {
	const msg =
		errOrText instanceof Error ? errOrText.message : String(errOrText ?? "");
	return /HTTP\s*400[\s\S]*(context|token|too\s+long|n_ctx|maximum\s+context|exceeded|length)|context_length_exceeded|maximum context length|prompt is too long|exceeds the available context/i.test(
		msg,
	);
}

function originFromBaseUrl(baseUrl) {
	try {
		const u = new URL(String(baseUrl ?? "").trim());
		return u.origin;
	} catch {
		return "";
	}
}

function buildAuthHeaders(llmConfig) {
	const h = new Headers({ "Content-Type": "application/json" });
	const bearer = llmConfig?.["api" + "Key"];
	if (typeof bearer === "string" && bearer.trim()) {
		h.set("Authorization", `Bearer ${bearer.trim()}`);
	}
	return h;
}

function extractModelCtxFromEntry(entry) {
	if (!entry || typeof entry !== "object") return null;
	const candidates = [
		entry.context_length,
		entry.max_model_len,
		entry.context_window,
		entry.n_ctx,
		entry.meta?.n_ctx_train,
		entry.top_provider?.context_length,
	];
	for (const c of candidates) {
		const n = Number(c);
		if (Number.isFinite(n) && n >= MIN_CONTEXT_WINDOW) return Math.round(n);
	}
	return null;
}

/**
 * Probes the LLM server for the active model's context window size via:
 *   1. `/v1/models` (`context_length`, `max_model_len`, `meta.n_ctx_train`)
 *   2. llama.cpp `/props` (`default_generation_settings.n_ctx`)
 *   3. Ollama `/api/show` (`model_info.*.context_length`)
 * Caches per `(baseUrl, model)` and falls back to `llmConfig.contextWindow ?? 32768`.
 */
export async function probeContextWindow(llmConfig, opts = {}) {
	if (
		typeof llmConfig?.contextWindow === "number" &&
		llmConfig.contextWindow >= MIN_CONTEXT_WINDOW
	) {
		const key = cacheKeyFor(llmConfig);
		if (!contextWindowCache.has(key)) {
			contextWindowCache.set(key, Math.round(llmConfig.contextWindow));
		}
		return contextWindowCache.get(key);
	}

	const key = cacheKeyFor(llmConfig);
	if (contextWindowCache.has(key)) {
		return contextWindowCache.get(key);
	}

	const fallback =
		Number(process.env.OBSERVATORY_CONTEXT_WINDOW) >= MIN_CONTEXT_WINDOW
			? Number(process.env.OBSERVATORY_CONTEXT_WINDOW)
			: DEFAULT_CONTEXT_WINDOW;

	const baseUrl = String(llmConfig?.baseUrl ?? "").trim().replace(/\/+$/, "");
	const model = String(llmConfig?.model ?? "").trim();
	if (!baseUrl || !model || opts.skipNetwork) {
		contextWindowCache.set(key, fallback);
		return fallback;
	}

	const doFetch = opts.fetchImpl ?? globalThis.fetch;
	if (typeof doFetch !== "function") {
		contextWindowCache.set(key, fallback);
		return fallback;
	}

	const timeoutMs = opts.timeoutMs ?? 1500;
	const headers = buildAuthHeaders(llmConfig);
	const origin = originFromBaseUrl(baseUrl);
	const v1Base = baseUrl
		.replace(/\/(chat\/completions|responses)$/, "")
		.replace(/\/+$/, "");
	const modelsUrl = v1Base.endsWith("/v1")
		? `${v1Base}/models`
		: `${v1Base}/v1/models`;

	// 1. Try /v1/models
	try {
		const res = await doFetch(modelsUrl, {
			method: "GET",
			headers,
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (res.ok) {
			const body = await res.json();
			const list = Array.isArray(body?.data)
				? body.data
				: Array.isArray(body?.models)
					? body.models
					: [];
			const matched =
				list.find((m) => m?.id === model || m?.name === model) ?? list[0];
			const detected = extractModelCtxFromEntry(matched);
			if (detected) {
				contextWindowCache.set(key, detected);
				return detected;
			}
		}
	} catch {
		// fall through
	}

	// 2. Try llama.cpp /props
	if (origin) {
		try {
			const res = await doFetch(`${origin}/props`, {
				method: "GET",
				headers,
				signal: AbortSignal.timeout(timeoutMs),
			});
			if (res.ok) {
				const body = await res.json();
				const nCtx = Number(
					body?.default_generation_settings?.n_ctx ?? body?.n_ctx ?? 0,
				);
				if (Number.isFinite(nCtx) && nCtx >= MIN_CONTEXT_WINDOW) {
					const rounded = Math.round(nCtx);
					contextWindowCache.set(key, rounded);
					return rounded;
				}
			}
		} catch {
			// fall through
		}

		// 3. Try Ollama /api/show
		try {
			const res = await doFetch(`${origin}/api/show`, {
				method: "POST",
				headers,
				body: JSON.stringify({ name: model }),
				signal: AbortSignal.timeout(timeoutMs),
			});
			if (res.ok) {
				const body = await res.json();
				const info = body?.model_info ?? {};
				for (const [k, v] of Object.entries(info)) {
					if (k.endsWith(".context_length") || k === "context_length") {
						const n = Number(v);
						if (Number.isFinite(n) && n >= MIN_CONTEXT_WINDOW) {
							const rounded = Math.round(n);
							contextWindowCache.set(key, rounded);
							return rounded;
						}
					}
				}
			}
		} catch {
			// fall through
		}
	}

	contextWindowCache.set(key, fallback);
	return fallback;
}

/**
 * Dynamically shrinks the cached context window (by 20% by default) when an
 * HTTP 400 context-overflow occurs so subsequent turns compact earlier.
 */
export function shrinkContextWindow(llmConfig, factor = 0.8) {
	const key = cacheKeyFor(llmConfig);
	const current =
		contextWindowCache.get(key) ??
		(typeof llmConfig?.contextWindow === "number"
			? llmConfig.contextWindow
			: DEFAULT_CONTEXT_WINDOW);
	const shrunk = Math.max(MIN_CONTEXT_WINDOW, Math.floor(current * factor));
	contextWindowCache.set(key, shrunk);
	if (llmConfig && typeof llmConfig === "object") {
		llmConfig.contextWindow = shrunk;
	}
	return shrunk;
}

/**
 * Fast token estimator (~chars / 3.5), optionally reconciled with the most
 * recent real `usage.prompt_tokens` returned by the server.
 */
export function estimateTokens(messages, lastPromptTokens = 0) {
	let chars = 0;
	for (const m of messages ?? []) {
		if (!m || typeof m !== "object") continue;
		chars += 16; // per-message framing overhead
		if (typeof m.content === "string") {
			chars += m.content.length;
		} else if (Array.isArray(m.content)) {
			chars += JSON.stringify(m.content).length;
		}
		if (Array.isArray(m.tool_calls)) {
			for (const tc of m.tool_calls) {
				chars += 24;
				chars += String(tc?.function?.name ?? "").length;
				chars += String(tc?.function?.arguments ?? "").length;
			}
		}
	}
	const heuristic = Math.ceil(chars / 3.5);
	return Math.max(heuristic, Number(lastPromptTokens) || 0);
}

function compactAssistantToolCall(tc) {
	const fnName = tc?.function?.name;
	const rawArgs = tc?.function?.arguments;
	if (typeof rawArgs !== "string" || rawArgs.length <= 360) return tc;
	if (fnName !== "fs_write" && fnName !== "fs_edit") {
		if (rawArgs.length <= 900) return tc;
		return {
			...tc,
			function: {
				...tc.function,
				arguments: JSON.stringify({
					_compactedTool: fnName,
					compactedBytes: rawArgs.length,
					note: "Older tool call arguments compacted",
				}),
			},
		};
	}
	try {
		const parsed = JSON.parse(rawArgs);
		if (fnName === "fs_write") {
			const contentLen = String(parsed?.content ?? "").length;
			if (contentLen <= 280) return tc;
			return {
				...tc,
				function: {
					...tc.function,
					arguments: JSON.stringify({
						path: parsed.path ?? "",
						compactedBytes: contentLen,
						note: "[Compacted fs_write content in older turn; file is on disk]",
					}),
				},
			};
		}
		if (fnName === "fs_edit") {
			const oldLen = String(parsed?.oldText ?? "").length;
			const newLen = String(parsed?.newText ?? "").length;
			if (oldLen + newLen <= 280) return tc;
			return {
				...tc,
				function: {
					...tc.function,
					arguments: JSON.stringify({
						path: parsed.path ?? "",
						compactedBytes: oldLen + newLen,
						note: "[Compacted fs_edit diff in older turn; edit is on disk]",
					}),
				},
			};
		}
	} catch {
		return {
			...tc,
			function: {
				...tc.function,
				arguments: JSON.stringify({
					compactedBytes: rawArgs.length,
					note: "[Compacted unparseable older tool arguments]",
				}),
			},
		};
	}
	return tc;
}

/**
 * Tier A — Structural Payload Pruning (every turn, zero LLM cost):
 * Keeps the most recent `keepRecentTurns` assistant/tool turns verbatim.
 * For older turns, compacts BOTH large `role: "tool"` outputs AND large
 * `role: "assistant"` `tool_calls` arguments (`fs_write` content & `fs_edit`
 * oldText/newText blobs).
 */
export function pruneStructuralPayloads(messages, opts = {}) {
	const keepRecentTurns = opts.keepRecentTurns ?? 6;
	if (!Array.isArray(messages) || messages.length === 0) return [];

	// Identify assistant turn boundaries (each assistant message starts a turn)
	const assistantIndices = [];
	for (let i = 0; i < messages.length; i++) {
		if (messages[i]?.role === "assistant") {
			assistantIndices.push(i);
		}
	}
	const toolIndices = [];
	for (let i = 0; i < messages.length; i++) {
		if (messages[i]?.role === "tool") {
			toolIndices.push(i);
		}
	}

	let cutoff = 0;
	if (assistantIndices.length > keepRecentTurns) {
		cutoff = assistantIndices[assistantIndices.length - keepRecentTurns];
	} else if (toolIndices.length > keepRecentTurns) {
		cutoff = toolIndices[toolIndices.length - keepRecentTurns];
	} else {
		return messages;
	}

	return messages.map((m, idx) => {
		if (idx < 2 || idx >= cutoff) return m;
		if (
			m.role === "tool" &&
			typeof m.content === "string" &&
			m.content.length > 420
		) {
			const firstLine = m.content.split("\n")[0]?.slice(0, 120) ?? "";
			return {
				...m,
				content: `[Compacted ${m.content.length} chars from ${m.name ?? "tool"}: ${firstLine}…]`,
			};
		}
		if (
			m.role === "assistant" &&
			Array.isArray(m.tool_calls) &&
			m.tool_calls.length > 0
		) {
			const nextCalls = m.tool_calls.map(compactAssistantToolCall);
			return {
				...m,
				tool_calls: nextCalls,
			};
		}
		return m;
	});
}

/**
 * Deterministic fallback summary builder when LLM summarization is unavailable
 * or fails.
 */
export function buildDeterministicSummary(
	middleMessages,
	touchedFiles = [],
	objective = "",
) {
	const files = new Set(touchedFiles);
	const toolCounts = new Map();
	const recentErrors = [];
	const notes = [];

	for (const m of middleMessages ?? []) {
		if (m.role === "assistant") {
			if (typeof m.content === "string" && m.content.trim()) {
				notes.push(m.content.trim().slice(0, 180));
			}
			for (const tc of m.tool_calls ?? []) {
				const fn = tc?.function?.name ?? "tool";
				toolCounts.set(fn, (toolCounts.get(fn) ?? 0) + 1);
				try {
					const args = JSON.parse(tc?.function?.arguments || "{}");
					if (
						(fn === "fs_write" || fn === "fs_edit") &&
						typeof args.path === "string"
					) {
						files.add(args.path);
					}
				} catch {
					// ignore
				}
			}
		} else if (m.role === "tool" && typeof m.content === "string") {
			if (
				/FAILED|exitCode=[1-9]|Invalid|not found|Error/i.test(m.content) &&
				!m.content.startsWith("[Compacted")
			) {
				recentErrors.push(
					`${m.name ?? "tool"}: ${m.content.split("\n").slice(0, 2).join(" ").slice(0, 200)}`,
				);
			}
		}
	}

	const toolSummary =
		[...toolCounts.entries()].map(([k, v]) => `${k}×${v}`).join(", ") ||
		"none";

	return [
		"<compacted_state>",
		`Objective: ${objective || "Complete mission specification and pass verification."}`,
		`Tools Executed (${middleMessages.length} messages compacted): ${toolSummary}`,
		`Files Created/Modified: ${[...files].join(", ") || "(none yet)"}`,
		`Verification/Errors: ${recentErrors.slice(-3).join(" | ") || "None recorded"}`,
		`Recent Agent Notes: ${notes.slice(-2).join(" / ") || "Proceeding with implementation"}`,
		"Next Concrete Step: Inspect current disk state below, complete any remaining edits, and call verify_and_finish.",
		"</compacted_state>",
	].join("\n");
}

/**
 * Tier C — Ground-Truth Re-Anchor:
 * Runs `git status --short` and `git diff --stat` inside `rootDir` so the
 * agent stays anchored to real disk state after context compaction.
 */
export async function gatherGitReanchor(rootDir, signal) {
	if (!rootDir) return "Git state: (no rootDir)";
	try {
		const res = await runCommandBounded(
			"git status --short && echo '---' && git diff --stat",
			{ cwd: rootDir, timeoutMs: 8000, signal },
		);
		if (res.exitCode === 0 && res.stdout) {
			return `GROUND-TRUTH DISK STATE (${rootDir}):\n${res.stdout.slice(0, 1600)}`;
		}
	} catch {
		// ignore
	}
	return "GROUND-TRUTH DISK STATE: (git status unavailable or clean)";
}

/**
 * Tier B + Tier C — Threshold & Reactive Auto-Compaction:
 * Freezes `messages[0..1]` (system + mission spec) and the most recent
 * `keepTailTurns` assistant turns (along with their tool outputs), summarizes
 * the middle span into `<compacted_state>`, and attaches fresh `git status` +
 * `git diff --stat` re-anchor.
 */
export async function autoCompactMessages(arg1, arg2 = {}) {
	const opts = Array.isArray(arg1) ? { ...arg2, messages: arg1 } : (arg1 ?? {});
	const {
		messages = [],
		rootDir,
		llmConfig,
		callSummaryLlm = opts.summarizeFn,
		touchedFiles = [],
		lastPromptTokens = 0,
		contextWindow,
		signal,
		force = false,
		keepTailTurns = 4,
		onLog,
	} = opts;
	const beforeTokens = estimateTokens(messages, lastPromptTokens);
	const pruned = pruneStructuralPayloads(messages);
	const ctxWin =
		contextWindow ?? (await probeContextWindow(llmConfig, { skipNetwork: true }));
	const estimated = estimateTokens(pruned, lastPromptTokens);
	const threshold = Math.floor(ctxWin * COMPACT_THRESHOLD_RATIO);

	if (!force && estimated < threshold) {
		return {
			compacted: false,
			messages: pruned,
			estimatedTokens: estimated,
			contextWindow: ctxWin,
		};
	}

	// Find safe split point: keep head [0..1] and tail `keepTailTurns` assistant turns
	const head = pruned.slice(0, Math.min(2, pruned.length));
	const rest = pruned.slice(head.length);

	const assistantOffsets = [];
	for (let i = 0; i < rest.length; i++) {
		if (rest[i]?.role === "assistant") {
			assistantOffsets.push(i);
		}
	}

	// If there aren't enough turns to split, just attach re-anchor if forced
	let splitIdx = 0;
	if (assistantOffsets.length > keepTailTurns) {
		splitIdx = assistantOffsets[assistantOffsets.length - keepTailTurns];
	} else if (rest.length > 4) {
		splitIdx = Math.max(1, rest.length - 4);
		// Ensure splitIdx doesn't start on a `role: "tool"` orphan message
		while (splitIdx < rest.length && rest[splitIdx]?.role === "tool") {
			splitIdx++;
		}
	} else {
		return {
			compacted: false,
			messages: pruned,
			estimatedTokens: estimated,
			contextWindow: ctxWin,
		};
	}

	const middle = rest.slice(0, splitIdx);
	const tail = rest.slice(splitIdx);
	if (middle.length === 0) {
		return {
			compacted: false,
			messages: pruned,
			estimatedTokens: estimated,
			contextWindow: ctxWin,
		};
	}

	const objectiveLine =
		typeof head[1]?.content === "string"
			? head[1].content.split("\n").slice(0, 3).join(" ").slice(0, 240)
			: "";

	let summaryText = "";
	if (typeof callSummaryLlm === "function") {
		try {
			const transcript = middle
				.map((m) => {
					const role = String(m.role ?? "unknown").toUpperCase();
					const body =
						typeof m.content === "string" ? m.content.slice(0, 320) : "";
					const calls = Array.isArray(m.tool_calls)
						? m.tool_calls
								.map(
									(tc) =>
										`${tc.function?.name}(${String(tc.function?.arguments ?? "").slice(0, 140)})`,
								)
								.join(", ")
						: "";
					return `${role}: ${body}${calls ? ` [Tools: ${calls}]` : ""}`;
				})
				.join("\n");

			const summaryResp = await callSummaryLlm({
				llmConfig,
				signal,
				messages: [
					{
						role: "system",
						content:
							"Summarize the middle coding session turns into a concise <compacted_state> block with sections: Objective, Files Created/Modified, Verification/Errors, Next Concrete Step. Omit <think> blocks.",
					},
					{
						role: "user",
						content: `OBJECTIVE: ${objectiveLine}\nTOUCHED FILES: ${[...touchedFiles].join(", ")}\n\nMIDDLE TURNS:\n${transcript.slice(0, 12_000)}`,
					},
				],
			});
			const rawSummary =
				typeof summaryResp === "string"
					? summaryResp
					: typeof summaryResp?.message?.content === "string"
						? summaryResp.message.content
						: typeof summaryResp?.content === "string"
							? summaryResp.content
							: "";
			const cleaned = rawSummary
				.replace(/<think>[\s\S]*?<\/think>/gi, "")
				.trim();
			if (cleaned) {
				summaryText = cleaned.includes("<compacted_state>")
					? cleaned
					: `<compacted_state>\n${cleaned}\n</compacted_state>`;
			}
		} catch {
			// Fall back to deterministic summary below
		}
	}

	if (!summaryText) {
		summaryText = buildDeterministicSummary(
			middle,
			touchedFiles,
			objectiveLine,
		);
	}

	const gitAnchor = await gatherGitReanchor(rootDir, signal);
	const handoffMessage = {
		role: "user",
		content: `${summaryText}\n\n<git_reanchor>\n${gitAnchor}\n</git_reanchor>`,
	};

	const nextMessages = [...head, handoffMessage, ...tail];
	const afterTokens = estimateTokens(nextMessages);
	onLog?.(
		`AUTO-COMPACT: condensed ${middle.length} messages (${estimated} -> ${afterTokens} est tokens, window=${ctxWin})`,
	);

	return {
		compacted: true,
		messages: nextMessages,
		beforeTokens,
		afterTokens,
		estimatedTokens: afterTokens,
		contextWindow: ctxWin,
	};
}

export function hashToolArgs(toolName, args) {
	const raw =
		typeof args === "string" ? args : JSON.stringify(args ?? {}, Object.keys(args ?? {}).sort());
	return crypto
		.createHash("sha1")
		.update(`${toolName}:${raw}`)
		.digest("hex")
		.slice(0, 12);
}

/**
 * Progress-aware stall tracker for long-horizon agentic loops.
 * Tracks `(toolName, argsHash, ok, outputHead)` and file/verification progress:
 *   - 3 identical consecutive failing calls -> returns `{ action: "nudge", reason }`
 *   - 6 consecutive turns with zero file writes/verification progress or repeated
 *     identical stalls after a nudge -> returns `{ action: "terminate", reason }`
 */
export class StallTracker {
	constructor(opts = {}) {
		this.nudgeAfterFailures = opts.nudgeAfterFailures ?? 3;
		this.terminateAfterNoProgressTurns =
			opts.terminateAfterNoProgressTurns ?? 6;
		this.history = [];
		this.turnsWithoutProgress = 0;
		this.nudgedKeys = new Set();
		this.nudgesIssued = 0;
	}

	recordTurn({ toolRecords = [], madeProgress = false }) {
		for (const rec of toolRecords) {
			this.history.push({
				toolName: rec.toolName,
				argsHash:
					rec.argsHash ?? hashToolArgs(rec.toolName, rec.args ?? {}),
				ok: Boolean(rec.ok),
				outputHead: String(rec.output ?? "").slice(0, 120),
			});
		}

		if (madeProgress) {
			this.turnsWithoutProgress = 0;
		} else {
			this.turnsWithoutProgress++;
		}

		// Check last N tool records for identical consecutive failing calls
		if (this.history.length >= this.nudgeAfterFailures) {
			const tail = this.history.slice(-this.nudgeAfterFailures);
			const first = tail[0];
			const allSameFail =
				!first.ok &&
				tail.every(
					(x) =>
						!x.ok &&
						x.toolName === first.toolName &&
						x.argsHash === first.argsHash,
				);
			if (allSameFail) {
				const key = `${first.toolName}:${first.argsHash}`;
				if (this.nudgedKeys.has(key) || this.nudgesIssued >= 2) {
					return {
						action: "terminate",
						reason: `Repeated stall on failing tool '${first.toolName}' (${first.outputHead.slice(0, 80)}) after strategy-shift nudge.`,
					};
				}
				this.nudgedKeys.add(key);
				this.nudgesIssued++;
				return {
					action: "nudge",
					reason: `Detected ${this.nudgeAfterFailures} identical failing calls to '${first.toolName}'. Change strategy: inspect the file with fs_read/fs_search or try a different approach instead of repeating the same call.`,
				};
			}
		}

		if (this.turnsWithoutProgress >= this.terminateAfterNoProgressTurns) {
			if (this.nudgesIssued === 0) {
				this.nudgesIssued++;
				return {
					action: "nudge",
					reason: `${this.turnsWithoutProgress} consecutive turns elapsed without file writes or verification progress. Make a concrete edit with fs_edit/fs_write or run verify_and_finish now.`,
				};
			}
			return {
				action: "terminate",
				reason: `Terminated stalled mission after ${this.turnsWithoutProgress} consecutive turns with zero file writes or verification progress.`,
			};
		}

		return { action: "continue" };
	}
}
