/**
 * Native OpenAI function-calling registry & RTVI tool bridge for Observatory voice sessions.
 *
 * Exposes 10 live Observatory OS tools directly to the voice LLM via Pipecat's
 * native tool-calling pipeline (`LLMFunctionCallInProgress` -> execute ->
 * `LLM_FUNCTION_CALL_RESULT`). Zero regex tag scraping.
 */

import {
	type LLMFunctionCallInProgressData,
	type LLMFunctionCallStoppedData,
	type PipecatClient,
	RTVIEvent,
	RTVIMessage,
	RTVIMessageType,
} from "@pipecat-ai/client-js";

export interface OpenAiToolSpec {
	type: "function";
	function: {
		name: string;
		description: string;
		parameters: {
			type: "object";
			properties: Record<string, unknown>;
			required?: string[];
		};
	};
}

export const LONG_RUNNING_VOICE_TOOLS: readonly string[] = [
	"os_delegate_goal",
	"os_web_search",
];

export const OBSERVATORY_VOICE_TOOLS: OpenAiToolSpec[] = [
	{
		type: "function",
		function: {
			name: "os_inspect_workspace",
			description:
				"Inspect live Observatory OS state: nodes, active tasks, open incidents, latest intel headlines, saved memories, and Dream Mode status.",
			parameters: {
				type: "object",
				properties: {
					focus: {
						type: "string",
						description:
							"Optional filter: 'all', 'nodes', 'incidents', 'tasks', 'intel', 'memories', or 'dream'.",
					},
				},
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_delegate_goal",
			description:
				"Delegate a complex build, wiring, fetch, repair, or multi-step autonomous task to Biscuit (the Graph Builder sub-agent) on the 3D board.",
			parameters: {
				type: "object",
				properties: {
					title: {
						type: "string",
						description: "Short 3-6 word mission title.",
					},
					goal: {
						type: "string",
						description: "Concrete self-contained directive for Biscuit.",
					},
				},
				required: ["goal"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_remember",
			description:
				"Save a durable fact, user preference, watch item, or finding into Observatory's Memory Sky.",
			parameters: {
				type: "object",
				properties: {
					key: { type: "string", description: "Short slug key." },
					value: { type: "string", description: "Concise value to remember." },
					category: {
						type: "string",
						enum: ["preference", "watch", "fact", "finding"],
					},
				},
				required: ["key", "value"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_recall",
			description:
				"Search Observatory's Memory Sky for saved preferences, watches, facts, or findings.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "Search query." },
				},
				required: ["query"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_focus_camera",
			description:
				"Control the 3D spatial camera, visual density atmosphere, or Memory Sky view.",
			parameters: {
				type: "object",
				properties: {
					node: {
						type: "string",
						description: "Optional node label or ID to focus on.",
					},
					slot: {
						type: "number",
						description: "Camera preset slot: 1=Command, 2=Forge, 3=Intel, 4=Orbital.",
					},
					skyView: {
						type: "boolean",
						description: "Tilt up to Memory Sky dome if true.",
					},
					density: {
						type: "string",
						enum: ["minimal", "balanced", "cinema"],
						description: "Optional visual atmosphere mode.",
					},
				},
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_convene_council",
			description:
				"Convene a Spatial Council debate between Biscuit, Warden, and Pathfinder on a topic.",
			parameters: {
				type: "object",
				properties: {
					topic: {
						type: "string",
						description: "Decision or question for the council to debate.",
					},
				},
				required: ["topic"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_tidy_board",
			description: "Auto-layout and tidy all nodes neatly on the 3D board.",
			parameters: {
				type: "object",
				properties: {},
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_approve_pending",
			description:
				"Approve or reject the currently pending blueprint proposal or Warden approval gate.",
			parameters: {
				type: "object",
				properties: {
					approved: {
						type: "boolean",
						description: "True to approve, false to reject/dismiss.",
					},
				},
				required: ["approved"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_web_search",
			description:
				"Search the live web using Observatory's built-in search tool and return concise summaries.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "Web search query." },
				},
				required: ["query"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_start_briefing",
			description:
				"Start or advance the spoken Observatory OS status briefing covering open incidents, Dream Mode, and latest intel.",
			parameters: {
				type: "object",
				properties: {
					cue: {
						type: "string",
						enum: ["start", "next", "skip", "fix"],
						description: "Briefing action.",
					},
				},
			},
		},
	},
];

export type VoiceToolExecutor = (
	name: string,
	args: Record<string, unknown>,
	signal: AbortSignal,
) => Promise<string>;

export interface VoiceToolBridgeEvent {
	type: "started" | "finished";
	id: string;
	name: string;
	args: Record<string, unknown>;
	status?: "completed" | "failed";
	result?: string;
	durationMs?: number;
}

const MAX_RESULT_CHARS = 32_000;
const DEFAULT_TOOL_TIMEOUT_MS = 60_000;

export class ObservatoryVoiceToolBridge {
	private readonly client: PipecatClient;
	private readonly executor: VoiceToolExecutor;
	private readonly onEvent?: (ev: VoiceToolBridgeEvent) => void;
	private readonly receipts = new Map<string, string>();
	private readonly activeCalls = new Map<string, AbortController>();
	private readonly allowed = new Set(
		OBSERVATORY_VOICE_TOOLS.map((t) => t.function.name),
	);
	private disposed = false;

	constructor(opts: {
		client: PipecatClient;
		executor: VoiceToolExecutor;
		onEvent?: (ev: VoiceToolBridgeEvent) => void;
	}) {
		this.client = opts.client;
		this.executor = opts.executor;
		this.onEvent = opts.onEvent;
		this.client.on(RTVIEvent.LLMFunctionCallInProgress, this.handleCall);
		this.client.on(RTVIEvent.LLMFunctionCallStopped, this.handleCancel);
	}

	private readonly handleCancel = (data: LLMFunctionCallStoppedData): void => {
		if (data?.cancelled) {
			this.activeCalls.get(data.tool_call_id)?.abort();
		}
	};

	private readonly handleCall = (data: LLMFunctionCallInProgressData): void => {
		if (this.disposed) return;
		const id = data?.tool_call_id;
		const name = data?.function_name;
		const args = data?.arguments;
		if (!id || !name || !args || typeof args !== "object" || Array.isArray(args)) {
			return;
		}
		if (!this.allowed.has(name)) {
			this.sendResult(id, name, args, {
				status: "failed",
				error: `Unknown voice tool: ${name}`,
			});
			return;
		}
		if (this.receipts.has(id)) return;
		this.receipts.set(id, name);
		if (this.receipts.size > 256) {
			const first = this.receipts.keys().next().value;
			if (first) this.receipts.delete(first);
		}

		const ctrl = new AbortController();
		this.activeCalls.set(id, ctrl);
		const timer = window.setTimeout(() => ctrl.abort(), DEFAULT_TOOL_TIMEOUT_MS);
		const began = Date.now();
		this.onEvent?.({ type: "started", id, name, args });

		void this.executor(name, args, ctrl.signal)
			.then((text) => {
				if (this.disposed) return;
				const clipped = (text ?? "").slice(0, MAX_RESULT_CHARS);
				this.sendResult(id, name, args, {
					status: "completed",
					text: clipped,
					truncated: (text?.length ?? 0) > MAX_RESULT_CHARS,
				});
				this.onEvent?.({
					type: "finished",
					id,
					name,
					args,
					status: "completed",
					result: clipped,
					durationMs: Date.now() - began,
				});
			})
			.catch((err: unknown) => {
				if (this.disposed) return;
				const msg = err instanceof Error ? err.message : "Tool execution failed.";
				this.sendResult(id, name, args, { status: "failed", error: msg });
				this.onEvent?.({
					type: "finished",
					id,
					name,
					args,
					status: "failed",
					result: msg,
					durationMs: Date.now() - began,
				});
			})
			.finally(() => {
				window.clearTimeout(timer);
				this.activeCalls.delete(id);
			});
	};

	private sendResult(
		toolCallId: string,
		functionName: string,
		args: Record<string, unknown>,
		result: Record<string, unknown>,
	): void {
		if (this.disposed || !this.client.connected) return;
		try {
			const msg = new RTVIMessage(RTVIMessageType.LLM_FUNCTION_CALL_RESULT, {
				function_name: functionName,
				tool_call_id: toolCallId,
				arguments: args,
				result,
			});
			this.client.transport.sendMessage(msg);
		} catch {
			// transport already closed
		}
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		for (const ctrl of this.activeCalls.values()) ctrl.abort();
		this.activeCalls.clear();
		this.receipts.clear();
		this.client.off(RTVIEvent.LLMFunctionCallInProgress, this.handleCall);
		this.client.off(RTVIEvent.LLMFunctionCallStopped, this.handleCancel);
	}
}
