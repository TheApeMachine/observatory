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
	"os_sculpt_portal",
	"os_forge_connector",
	"os_vision_glance",
	"os_holodeck_simulate",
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
	{
		type: "function",
		function: {
			name: "os_crystallize_shard",
			description:
				"Conversational Crystallization (Vapor -> Liquid -> Solid): create a floating Vapor Idea Shard, silently enrich it to Liquid with Pathfinder recon, or commit a shard to Solid (wired 3D pipeline or interactive AppPortal).",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["create_vapor", "enrich_liquid", "commit_solid", "list", "dismiss"],
					},
					shardIdOrTitle: {
						type: "string",
						description: "Shard ID or partial title for enrich/commit/dismiss.",
					},
					title: { type: "string", description: "Short title for a new Vapor shard." },
					summary: { type: "string", description: "One-sentence summary of the idea." },
					goal: { type: "string", description: "Optional research or build directive." },
					commitAs: {
						type: "string",
						enum: ["pipeline", "portal"],
						description: "When committing to Solid: build a 3D pipeline or spawn an interactive AppPortal.",
					},
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_manage_thread",
			description:
				"Manage Living Curiosity Threads in Memory Sky across days (spark -> exploring -> active -> waiting_on_you -> dormant).",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["list", "create", "advance", "match"],
					},
					title: { type: "string", description: "Thread title or search query." },
					summary: { type: "string", description: "Thread summary." },
					lifecycle: {
						type: "string",
						enum: ["spark", "exploring", "active", "waiting_on_you", "dormant"],
					},
					nextQuestion: { type: "string", description: "Open question to investigate." },
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_sculpt_portal",
			description:
				"Live verbal sculpting of an interactive Forge AppPortal: modify layout, add sliders, charts, filters, or bind live data to the currently open or named AppPortal and hot-reload it immediately.",
			parameters: {
				type: "object",
				properties: {
					instruction: {
						type: "string",
						description: "Natural language edit instruction for the AppPortal UI/logic.",
					},
					portalTitle: {
						type: "string",
						description: "Optional portal title if none is currently open (creates one if missing).",
					},
				},
				required: ["instruction"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_switch_plate",
			description:
				"Multi-Table Workspaces ('Holographic Plates'): list, switch to, create, or delete named 3D project tables so different projects stay cleanly separated.",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["list", "switch", "create", "delete"],
					},
					name: {
						type: "string",
						description: "Name of the Holographic Plate (e.g. 'Robotics', 'Solar Research', 'Command Table').",
					},
					description: { type: "string" },
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_forge_connector",
			description:
				"Deploy a Warden-gated Tier 2 MCP real-world connector via Forge (e.g. Obsidian vault, local git repo, calendar, email drafts, issue tracker, home devices).",
			parameters: {
				type: "object",
				properties: {
					connector: {
						type: "string",
						description: "Connector name/type (e.g. 'obsidian-notes', 'local-git', 'calendar-read').",
					},
					specification: {
						type: "string",
						description: "What read/draft capabilities the MCP tool should expose.",
					},
				},
				required: ["connector", "specification"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_vision_glance",
			description:
				"Napkin-to-Hologram: grab a single opt-in frame from webcam/Continuity Camera or another monitor, analyze it, and optionally drop an Idea Shard or build a 3D pipeline from a sketch.",
			parameters: {
				type: "object",
				properties: {
					source: { type: "string", enum: ["camera", "screen"] },
					question: { type: "string", description: "What to inspect or verify in the frame." },
					action: {
						type: "string",
						enum: ["inspect", "shard", "pipeline"],
						description: "Inspect only, precipitate an Idea Shard, or turn a sketch into a 3D pipeline.",
					},
				},
				required: ["source"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_room_lighting",
			description:
				"Couple Observatory's 3D dome lighting & optional Matter/Home Assistant/Hue physical room bridge.",
			parameters: {
				type: "object",
				properties: {
					scene: {
						type: "string",
						enum: ["eclipse", "warm_tungsten", "approval_pulse", "daylight", "midnight"],
					},
					durationMin: { type: "number", description: "Optional eclipse focus duration in minutes." },
				},
				required: ["scene"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_holodeck_simulate",
			description:
				"Counterfactual Holodeck: launch or poke 3 parallel Ghost Timelines (Baseline, Optimistic, Warden Adversarial Stress Test) to see where a decision bends.",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["start", "poke_variable", "status", "clear"],
					},
					question: { type: "string", description: "Decision or architecture question to simulate." },
					variable: { type: "string", description: "Variable name to perturb (e.g. 'adoption_rate', 'supplier')." },
					value: { type: "string", description: "Perturbed value (e.g. '3x slower', 'primary flakes')." },
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_epistemic_map",
			description:
				"Epistemic Observatory: add structured claims, wire glowing amber contradictions between sources, create hollow unknown pedestals, dispatch Pathfinder to fill a gap, or brief what changed.",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["add_claim", "add_contradiction", "add_unknown", "fill_gap", "brief_changes", "list"],
					},
					statement: { type: "string", description: "Claim or unknown gap statement." },
					source: { type: "string", description: "Source attribution." },
					contradictsStatement: { type: "string", description: "Partial text of the contradicting claim." },
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_forecast_ledger",
			description:
				"Autonomous I&W / Superforecasting Ledger: list active falsifiable hypotheses and rolling Brier Skill Score, open the interactive Forecast Ledger App Portal, project a hypothesis into the 3D Holodeck (Baseline / Escalation / Tail Risk), log the human pilot's gut probability for the Pilot Duel, record a spoken pre-mortem counter-case, or run an immediate intelligence cycle.",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: [
							"list",
							"open_portal",
							"holodeck",
							"log_pilot_estimate",
							"log_premortem",
							"run_cycle",
						],
					},
					query: {
						type: "string",
						description: "Optional keyword or ID to pick a specific hypothesis.",
					},
					probability: {
						type: "number",
						description: "Pilot's gut probability in [0.01, 0.99] (or 1..99 percent) for log_pilot_estimate.",
					},
					premortem: {
						type: "string",
						description: "Spoken pre-mortem explanation of why the forecast could fail.",
					},
					missingSignal: {
						type: "string",
						description: "Optional unmonitored signal implied by the pre-mortem (spawns a hollow unknown pedestal).",
					},
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_cognitive_mirror",
			description:
				"Anti-Sycophantic Cognitive Mirror: switch mental-model lens (security_auditor, dieter_rams, skeptical_investor, systems_architect), enter Socratic Rubber-Duck mode, or trigger Warden steelmanning.",
			parameters: {
				type: "object",
				properties: {
					mode: {
						type: "string",
						enum: ["rubber_duck", "lens", "steelman", "reset"],
					},
					lens: {
						type: "string",
						enum: [
							"default",
							"security_auditor",
							"dieter_rams",
							"skeptical_investor",
							"systems_architect",
							"socratic_rubber_duck",
						],
					},
					assumption: { type: "string", description: "Assumption for Warden to stress-test/steelman." },
				},
				required: ["mode"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_hand_gestures",
			description:
				"Toggle zero-hardware webcam Minority Report tabletop hand gestures (palm freeze, pinch-commit shard, flick dismiss, two-hand spread).",
			parameters: {
				type: "object",
				properties: {
					enabled: { type: "boolean" },
				},
				required: ["enabled"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_head_tracking",
			description:
				"Control Head-Coupled Off-Axis 3D Window Mode (Fish-Tank VR parallax using local webcam MediaPipe FaceLandmarker). Actions: enable, disable, toggle, or recenter.",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["enable", "disable", "toggle", "recenter"],
					},
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_pilot_ergonomics",
			description:
				"Self-Evolving Ergonomics: inspect learned recurring friction patterns, synthesize a bespoke Tier-1 AppPortal micro-tool, or tune verbosity/humor cadence.",
			parameters: {
				type: "object",
				properties: {
					action: {
						type: "string",
						enum: ["inspect", "synthesize_micro_tool", "tune"],
					},
					topic: { type: "string", description: "Optional micro-tool topic to synthesize." },
					verbosity: { type: "string", enum: ["terse", "balanced", "expansive"] },
					humor: { type: "number", description: "Humor/wit level from 0.0 to 1.0." },
				},
				required: ["action"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_cockpit_mode",
			description:
				"Zero-Chrome True Cockpit Mode: hide all floating HUD drawers, bars, and pills leaving only the pure 3D table, Master Core, voice, gestures, and G2 glasses.",
			parameters: {
				type: "object",
				properties: {
					enabled: { type: "boolean", description: "True to hide all HUD, false to restore HUD." },
				},
				required: ["enabled"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_gravity_mount",
			description:
				"Real-World Gravity: scan local git repositories into physical Project Plates or mount a local Obsidian/Markdown notes vault straight into Memory Sky.",
			parameters: {
				type: "object",
				properties: {
					kind: { type: "string", enum: ["git_repos", "markdown_vault"] },
					path: { type: "string", description: "Optional local directory path (supports ~/...)." },
					createPlates: {
						type: "boolean",
						description: "For git_repos: automatically create Holographic Project Plates for discovered repos.",
					},
				},
				required: ["kind"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "os_archive_patina",
			description:
				"Temporal Memory Decay & Patina: inspect untouched aging nodes on the 3D table or gently archive stale nodes upward into the outer Memory Sky.",
			parameters: {
				type: "object",
				properties: {
					action: { type: "string", enum: ["inspect", "archive_stale"] },
					thresholdHours: {
						type: "number",
						description: "Hours untouched before archiving (default 168 = 7 days).",
					},
				},
				required: ["action"],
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
