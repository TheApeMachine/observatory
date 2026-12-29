/**
 * LLM wire-protocol transport (OpenAI Responses + Chat Completions),
 * context-window compaction, and Streamable-HTTP MCP tool invocation.
 */
import type { ApiSchemaKind } from "../lib/graph-ir";
import type {
	ParsedModelTurn,
	ResponsesFunctionTool,
	ResponsesInputItem,
} from "./runtime-bridge";
import { truncateText } from "./server-utils";

export async function invokeMcpServerTool(
	url: string,
	toolName: string,
	args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	try {
		const { fetchWithRedirectGuard } = await import("./warden-policy");
		const res = await fetchWithRedirectGuard(
			url,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json, text/event-stream",
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: Date.now(),
					method: "tools/call",
					params: {
						name: toolName,
						arguments: args,
					},
				}),
			},
			{ kind: "llm", timeoutMs: 10000 },
		);
		if (!res.ok) {
			return { ok: false, error: `MCP HTTP ${res.status}` };
		}
		const json = (await res.json()) as {
			result?: {
				content?: Array<{ type?: string; text?: string }>;
				isError?: boolean;
			};
			error?: { message?: string };
		};
		if (json.error) {
			return { ok: false, error: json.error.message ?? "MCP error" };
		}
		const contentText = (json.result?.content ?? [])
			.map((c) => c.text ?? JSON.stringify(c))
			.join("\n");
		return {
			ok: !json.result?.isError,
			output: truncateText(
				contentText || JSON.stringify(json.result ?? {}),
				4000,
			),
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "MCP invocation failed",
		};
	}
}

/**
 * Calls the OpenAI Responses API (`POST {v1Base}/responses`), and automatically
 * translates to Chat Completions (`POST {v1Base}/chat/completions`) ONLY if the
 * server responds with 404/405/501 (older local server) or if the user explicitly
 * configured `apiSchema: "chat-completions"`.
 */
export async function callModelTurn(params: {
	v1Base: string;
	apiSchema: ApiSchemaKind;
	model: string;
	apiKey?: string;
	reasoningEffort?: "low" | "medium" | "high";
	instructions: string;
	input: ResponsesInputItem[];
	tools: ResponsesFunctionTool[];
}): Promise<ParsedModelTurn> {
	const { fetchWithRedirectGuard } = await import("./warden-policy");
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (params.apiKey) {
		headers.Authorization = `Bearer ${params.apiKey}`;
	}

	const tryResponsesApi = async (): Promise<
		| { kind: "ok"; parsed: ParsedModelTurn }
		| { kind: "unsupported"; status: number; detail: string }
		| { kind: "error"; detail: string }
	> => {
		const endpoint = `${params.v1Base}/responses`;
		const body: Record<string, unknown> = {
			model: params.model,
			instructions: params.instructions,
			input: params.input,
		};
		if (params.tools.length > 0) {
			body.tools = params.tools;
			body.tool_choice = "auto";
		}
		if (params.reasoningEffort) {
			body.reasoning = { effort: params.reasoningEffort };
		}

		const res = await fetchWithRedirectGuard(
			endpoint,
			{
				method: "POST",
				headers,
				body: JSON.stringify(body),
			},
			{ kind: "llm", timeoutMs: 35000 },
		);

		if (res.status === 404 || res.status === 405 || res.status === 501) {
			const detail = truncateText(await res.text(), 300);
			return { kind: "unsupported", status: res.status, detail };
		}

		if (!res.ok) {
			const errBody = truncateText(await res.text(), 400);
			return {
				kind: "error",
				detail: `POST ${endpoint} returned HTTP ${res.status}: ${errBody}`,
			};
		}

		const json = (await res.json()) as {
			status?: string;
			incomplete_details?: { reason?: string };
			output_text?: string;
			output?: Array<{
				type?: string;
				id?: string;
				call_id?: string;
				name?: string;
				arguments?: string;
				content?: Array<{ type?: string; text?: string }>;
			}>;
			usage?: {
				input_tokens?: number;
				output_tokens?: number;
				total_tokens?: number;
			};
		};

		const textChunks: string[] = [];
		const functionCalls: ParsedModelTurn["functionCalls"] = [];

		for (const item of json.output ?? []) {
			if (item.type === "function_call" && item.name) {
				functionCalls.push({
					callId:
						item.call_id ||
						item.id ||
						`call_${Date.now()}_${functionCalls.length}`,
					name: item.name,
					argumentsRaw:
						typeof item.arguments === "string"
							? item.arguments
							: JSON.stringify(item.arguments ?? {}),
				});
			} else if (item.type === "message") {
				for (const part of item.content ?? []) {
					if (
						(part.type === "output_text" || part.type === "text") &&
						part.text
					) {
						textChunks.push(part.text);
					}
				}
			}
		}

		const text = textChunks.join("\n").trim() || json.output_text?.trim() || "";
		const promptTokens = json.usage?.input_tokens ?? 0;
		const tokens =
			json.usage?.total_tokens ??
			promptTokens + (json.usage?.output_tokens ?? 0);
		const isIncomplete =
			json.status === "incomplete" ||
			json.incomplete_details?.reason === "max_output_tokens" ||
			json.incomplete_details?.reason === "length";

		return {
			kind: "ok",
			parsed: {
				wireProtocol: "openai-responses",
				endpoint,
				text,
				functionCalls,
				tokens,
				promptTokens,
				finishReason: isIncomplete ? "length" : "stop",
				incomplete: isIncomplete,
			},
		};
	};

	const tryChatCompletions = async (): Promise<ParsedModelTurn> => {
		const endpoint = `${params.v1Base}/chat/completions`;
		// Translate Responses API `input[]` items cleanly into Chat Completions `messages[]`
		const messages: Array<Record<string, unknown>> = [
			{ role: "system", content: params.instructions },
		];
		let pendingToolCalls: Array<Record<string, unknown>> = [];

		const flushPendingAssistantCalls = () => {
			if (pendingToolCalls.length > 0) {
				messages.push({
					role: "assistant",
					content: null,
					tool_calls: pendingToolCalls,
				});
				pendingToolCalls = [];
			}
		};

		for (const item of params.input) {
			if (item.type === "message") {
				flushPendingAssistantCalls();
				messages.push({
					role: item.role ?? "user",
					content: item.content ?? "",
				});
			} else if (item.type === "function_call") {
				pendingToolCalls.push({
					id: item.call_id ?? `call_${messages.length}`,
					type: "function",
					function: {
						name: item.name ?? "",
						arguments: item.arguments ?? "{}",
					},
				});
			} else if (item.type === "function_call_output") {
				flushPendingAssistantCalls();
				messages.push({
					role: "tool",
					tool_call_id: item.call_id ?? "",
					content: item.output ?? "{}",
				});
			}
		}
		flushPendingAssistantCalls();

		const chatTools = params.tools.map((t) => ({
			type: "function",
			function: {
				name: t.name,
				description: t.description,
				parameters: t.parameters,
			},
		}));

		const res = await fetchWithRedirectGuard(
			endpoint,
			{
				method: "POST",
				headers,
				body: JSON.stringify({
					model: params.model,
					messages,
					tools: chatTools.length > 0 ? chatTools : undefined,
					tool_choice: chatTools.length > 0 ? "auto" : undefined,
				}),
			},
			{ kind: "llm", timeoutMs: 35000 },
		);

		if (!res.ok) {
			const errBody = truncateText(await res.text(), 400);
			throw new Error(
				`POST ${endpoint} returned HTTP ${res.status}: ${errBody}`,
			);
		}

		const json = (await res.json()) as {
			choices?: Array<{
				finish_reason?: string | null;
				message?: {
					content?: string | null;
					tool_calls?: Array<{
						id?: string;
						function?: { name?: string; arguments?: string };
					}>;
				};
			}>;
			usage?: {
				prompt_tokens?: number;
				completion_tokens?: number;
				total_tokens?: number;
			};
		};

		const choice = json.choices?.[0];
		const msg = choice?.message;
		const finishReason = (choice?.finish_reason ?? "stop").toLowerCase();
		const functionCalls: ParsedModelTurn["functionCalls"] = (
			msg?.tool_calls ?? []
		).map((tc, i) => ({
			callId: tc.id || `call_${Date.now()}_${i}`,
			name: tc.function?.name ?? "",
			argumentsRaw: tc.function?.arguments ?? "{}",
		}));
		const promptTokens = json.usage?.prompt_tokens ?? 0;

		return {
			wireProtocol: "chat-completions",
			endpoint,
			text: (msg?.content ?? "").trim(),
			functionCalls,
			tokens:
				json.usage?.total_tokens ??
				promptTokens + (json.usage?.completion_tokens ?? 0),
			promptTokens,
			finishReason,
			incomplete: finishReason === "length" || finishReason === "max_tokens",
		};
	};

	if (params.apiSchema === "chat-completions") {
		return await tryChatCompletions();
	}

	const primary = await tryResponsesApi();
	if (primary.kind === "ok") return primary.parsed;
	if (primary.kind === "unsupported") {
		// Server doesn't implement /v1/responses yet (e.g. older Ollama/vLLM) — fall back transparently
		return await tryChatCompletions();
	}
	throw new Error(primary.detail);
}

export function estimateResponsesInputTokens(
	inputItems: ReadonlyArray<ResponsesInputItem>,
	instructions = "",
	lastPromptTokens = 0,
): number {
	let chars = instructions.length;
	for (const item of inputItems) {
		chars += 16;
		if (item.content) chars += item.content.length;
		if (item.name) chars += item.name.length;
		if (item.arguments) chars += item.arguments.length;
		if (item.output) chars += item.output.length;
	}
	return Math.max(Math.ceil(chars / 3.5), lastPromptTokens || 0);
}

/**
 * Prunes older `function_call` argument blobs and `function_call_output` bodies
 * beyond the recent `keepRecentTurns` turns, and compacts middle history into a
 * structured `<compacted_state>` summary when token usage exceeds ~75% of the
 * model's context window or when `force === true` (e.g. after a context-overflow HTTP 400).
 */
export async function compactResponsesInput(
	inputItems: ResponsesInputItem[],
	opts?: {
		keepRecentTurns?: number;
		contextWindow?: number;
		promptTokens?: number;
		instructions?: string;
		force?: boolean;
		summarizeFn?: (transcript: string) => Promise<string>;
	},
): Promise<{
	items: ResponsesInputItem[];
	compacted: boolean;
	estimatedTokens: number;
}> {
	const keepRecentTurns = opts?.keepRecentTurns ?? 4;
	const contextWindow = Math.max(4096, opts?.contextWindow ?? 32_768);
	const instructions = opts?.instructions ?? "";

	// Identify turn boundaries via `function_call_output` items
	const outputIndices: number[] = [];
	for (let i = 0; i < inputItems.length; i++) {
		if (inputItems[i]?.type === "function_call_output") {
			outputIndices.push(i);
		}
	}

	let pruneCutoff = 0;
	if (outputIndices.length > keepRecentTurns) {
		pruneCutoff = outputIndices[outputIndices.length - keepRecentTurns];
		// Back up so we keep the matching `function_call` items for that recent turn
		while (
			pruneCutoff > 0 &&
			inputItems[pruneCutoff - 1]?.type === "function_call"
		) {
			pruneCutoff--;
		}
	}

	// Tier A: prune large old function_call arguments & function_call_output bodies
	const pruned: ResponsesInputItem[] = inputItems.map((item, idx) => {
		if (idx >= pruneCutoff) return { ...item };
		if (
			item.type === "function_call" &&
			typeof item.arguments === "string" &&
			item.arguments.length > 340
		) {
			return {
				...item,
				arguments: JSON.stringify({
					_compactedTool: item.name ?? "tool",
					compactedBytes: item.arguments.length,
					note: "[Older tool arguments compacted]",
				}),
			};
		}
		if (
			item.type === "function_call_output" &&
			typeof item.output === "string" &&
			item.output.length > 420
		) {
			return {
				...item,
				output: `[Compacted ${item.output.length} chars from ${item.call_id ?? "tool"}: ${item.output.slice(0, 140)}…]`,
			};
		}
		return { ...item };
	});

	const estimated = estimateResponsesInputTokens(
		pruned,
		instructions,
		opts?.promptTokens ?? 0,
	);
	const threshold = Math.floor(contextWindow * 0.75);

	if (!opts?.force && estimated < threshold) {
		return { items: pruned, compacted: false, estimatedTokens: estimated };
	}

	// Tier B: summarize middle span while keeping initial user prompt(s) and recent tail
	let headEnd = 1;
	while (
		headEnd < pruned.length &&
		headEnd < 3 &&
		pruned[headEnd]?.type === "message"
	) {
		headEnd++;
	}
	const tailStart =
		pruneCutoff > headEnd
			? pruneCutoff
			: Math.max(headEnd, pruned.length - Math.min(4, pruned.length - headEnd));
	let safeTailStart = tailStart;
	while (
		safeTailStart < pruned.length &&
		pruned[safeTailStart]?.type === "function_call_output"
	) {
		safeTailStart++;
	}

	if (safeTailStart <= headEnd) {
		return { items: pruned, compacted: false, estimatedTokens: estimated };
	}

	const head = pruned.slice(0, headEnd);
	const middle = pruned.slice(headEnd, safeTailStart);
	const tail = pruned.slice(safeTailStart);

	const toolCounts = new Map<string, number>();
	const notes: string[] = [];
	for (const m of middle) {
		if (m.type === "function_call" && m.name) {
			toolCounts.set(m.name, (toolCounts.get(m.name) ?? 0) + 1);
		} else if (m.type === "message" && m.content) {
			notes.push(`${m.role ?? "user"}: ${m.content.slice(0, 160)}`);
		} else if (m.type === "function_call_output" && m.output) {
			notes.push(`output(${m.call_id ?? ""}): ${m.output.slice(0, 140)}`);
		}
	}

	let summaryBlock = "";
	if (opts?.summarizeFn) {
		try {
			const rawSummary = await opts.summarizeFn(notes.join("\n").slice(0, 8000));
			if (rawSummary.trim()) {
				summaryBlock = rawSummary.includes("<compacted_state>")
					? rawSummary.trim()
					: `<compacted_state>\n${rawSummary.trim()}\n</compacted_state>`;
			}
		} catch {
			// deterministic fallback
		}
	}

	if (!summaryBlock) {
		const toolsDesc =
			[...toolCounts.entries()].map(([k, v]) => `${k}×${v}`).join(", ") ||
			"none";
		summaryBlock = [
			"<compacted_state>",
			`Compacted Middle Items: ${middle.length} (${toolsDesc})`,
			`Key History: ${notes.slice(-4).join(" | ") || "Prior exploration completed"}`,
			"Next Step: Continue from the recent turns below without repeating completed tool calls.",
			"</compacted_state>",
		].join("\n");
	}

	const compactedItems: ResponsesInputItem[] = [
		...head,
		{
			type: "message",
			role: "user",
			content: summaryBlock,
		},
		...tail,
	];

	return {
		items: compactedItems,
		compacted: true,
		estimatedTokens: estimateResponsesInputTokens(compactedItems, instructions),
	};
}

/**
 * Probes local Ollama (11434), LM Studio (1234), vLLM (8000), llama.cpp (8080),
 * and detects server-side OpenAI / OpenRouter env keys without exposing secrets.
 */
