/**
 * Local LLM provider auto-discovery (Ollama, LM Studio, vLLM, llama.cpp, MTPLX),
 * live connection testing, and offline demo fallback planner.
 */
import { createServerFn } from "@tanstack/solid-start";
import { type ApiSchemaKind, type ProviderKind, REGION_PRESETS } from "../lib/graph-ir";
import type {
	AgentToolCall,
	AgentTurnRequest,
	DiscoveredProvider,
	ProviderTestResult,
} from "./runtime-bridge";
import { callModelTurn } from "./model-transport";
import {
	fetchWithTimeout,
	getServerEnv,
	normalizeV1BaseUrl,
	resolveBearerKey,
} from "./server-utils";

export const discoverLocalProviders = createServerFn({ method: "GET" }).handler(
	async (): Promise<DiscoveredProvider[]> => {
		const results: DiscoveredProvider[] = [];

		// 1. Local Ollama (OpenAI Responses API at /v1/responses since Ollama 0.13+)
		try {
			let models: string[] = [];
			let online = false;
			const v1Res = await fetchWithTimeout(
				"http://127.0.0.1:11434/v1/models",
				{ method: "GET" },
				900,
			);
			if (v1Res.ok) {
				online = true;
				const json = (await v1Res.json()) as { data?: Array<{ id?: string }> };
				models = (json.data ?? []).map((m) => m.id ?? "").filter(Boolean);
			} else {
				const tagRes = await fetchWithTimeout(
					"http://127.0.0.1:11434/api/tags",
					{ method: "GET" },
					900,
				);
				if (tagRes.ok) {
					online = true;
					const json = (await tagRes.json()) as {
						models?: Array<{ name?: string }>;
					};
					models = (json.models ?? []).map((m) => m.name ?? "").filter(Boolean);
				}
			}
			results.push({
				kind: "ollama",
				label: "Ollama (Local)",
				baseUrl: "http://localhost:11434/v1",
				apiSchema: "openai-responses",
				online,
				models,
			});
		} catch {
			results.push({
				kind: "ollama",
				label: "Ollama (Local)",
				baseUrl: "http://localhost:11434/v1",
				apiSchema: "openai-responses",
				online: false,
				models: [],
			});
		}

		// 2. Local LM Studio (/v1/responses supported)
		try {
			const res = await fetchWithTimeout(
				"http://127.0.0.1:1234/v1/models",
				{ method: "GET" },
				900,
			);
			if (res.ok) {
				const json = (await res.json()) as { data?: Array<{ id?: string }> };
				results.push({
					kind: "lmstudio",
					label: "LM Studio (Local)",
					baseUrl: "http://localhost:1234/v1",
					apiSchema: "openai-responses",
					online: true,
					models: (json.data ?? []).map((m) => m.id ?? "").filter(Boolean),
				});
			} else {
				results.push({
					kind: "lmstudio",
					label: "LM Studio (Local)",
					baseUrl: "http://localhost:1234/v1",
					apiSchema: "openai-responses",
					online: false,
					models: [],
				});
			}
		} catch {
			results.push({
				kind: "lmstudio",
				label: "LM Studio (Local)",
				baseUrl: "http://localhost:1234/v1",
				apiSchema: "openai-responses",
				online: false,
				models: [],
			});
		}

		// 3. Local vLLM (8000) & llama.cpp server (8080)
		for (const probe of [
			{
				kind: "vllm" as const,
				label: "vLLM (Local)",
				host: "http://127.0.0.1:8000/v1",
				pub: "http://localhost:8000/v1",
			},
			{
				kind: "llama-cpp" as const,
				label: "llama.cpp (Local)",
				host: "http://127.0.0.1:8080/v1",
				pub: "http://localhost:8080/v1",
			},
		]) {
			try {
				const res = await fetchWithTimeout(
					`${probe.host}/models`,
					{ method: "GET" },
					700,
				);
				if (res.ok) {
					const json = (await res.json()) as { data?: Array<{ id?: string }> };
					results.push({
						kind: probe.kind,
						label: probe.label,
						baseUrl: probe.pub,
						apiSchema: "openai-responses",
						online: true,
						models: (json.data ?? []).map((m) => m.id ?? "").filter(Boolean),
					});
				}
			} catch {
				// Omit offline optional ports to keep UI uncluttered
			}
		}

		// 4. OpenAI Cloud Responses API (if OPENAI_API_KEY is present in server env)
		const hasOpenAiKey = Boolean(getServerEnv("OPENAI_API_KEY"));
		results.push({
			kind: "openai",
			label: "OpenAI Responses API",
			baseUrl: "https://api.openai.com/v1",
			apiSchema: "openai-responses",
			online: hasOpenAiKey,
			models: ["gpt-4.1-mini", "gpt-4.1", "o4-mini", "gpt-5-mini"],
			envKeyConfigured: hasOpenAiKey ? "OPENAI_API_KEY" : undefined,
		});

		// 5. Optional custom env endpoint (OBSERVATORY_LLM_BASE_URL)
		const customEnvUrl = getServerEnv("OBSERVATORY_LLM_BASE_URL");
		if (customEnvUrl) {
			const envModel = getServerEnv("OBSERVATORY_LLM_MODEL") ?? "default";
			results.unshift({
				kind: "openai-compat",
				label: "Env Configured LLM",
				baseUrl: normalizeV1BaseUrl(customEnvUrl, "openai-compat"),
				apiSchema: "openai-responses",
				online: true,
				models: [envModel],
				envKeyConfigured: getServerEnv("OBSERVATORY_LLM_API_KEY")
					? "OBSERVATORY_LLM_API_KEY"
					: undefined,
			});
		}

		return results;
	},
);

/**
 * Sends a live probe to a configured LLM Provider node to verify model listing
 * and OpenAI Responses API (/v1/responses) execution end-to-end.
 */
export const testLlmProviderConnection = createServerFn({ method: "POST" })
	.validator(
		(d: {
			providerKind: ProviderKind;
			apiSchema: ApiSchemaKind;
			baseUrl: string;
			model: string;
			apiKey?: string;
			apiKeyEnvVar?: string;
		}) => d,
	)
	.handler(async ({ data }): Promise<ProviderTestResult> => {
		const started = Date.now();
		const v1Base = normalizeV1BaseUrl(data.baseUrl, data.providerKind);
		const apiKey = await resolveBearerKey(
			data.apiKey,
			data.apiKeyEnvVar,
			data.providerKind,
		);
		const headers: Record<string, string> = {};
		if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

		// 1. Discover available models from /models if exposed
		let models: string[] = [];
		try {
			const { fetchWithRedirectGuard } = await import("./warden-policy");
			const mRes = await fetchWithRedirectGuard(
				`${v1Base}/models`,
				{ method: "GET", headers },
				{ kind: "llm", timeoutMs: 3000 },
			);
			if (mRes.ok) {
				const mJson = (await mRes.json()) as { data?: Array<{ id?: string }> };
				models = (mJson.data ?? []).map((m) => m.id ?? "").filter(Boolean);
			}
		} catch {
			// Some gateways don't expose /models; proceed to live Responses ping
		}

		const modelToTest = data.model?.trim() || models[0] || "gpt-4.1-mini";

		try {
			const turn = await callModelTurn({
				v1Base,
				apiSchema: data.apiSchema,
				model: modelToTest,
				apiKey,
				instructions: "Reply with exactly: READY",
				input: [{ type: "message", role: "user", content: "Ping" }],
				tools: [],
			});
			return {
				ok: true,
				endpointTested: turn.endpoint,
				wireProtocol: turn.wireProtocol,
				latencyMs: Date.now() - started,
				models,
				replyPreview: turn.text.slice(0, 120) || "READY",
			};
		} catch (err) {
			return {
				ok: false,
				endpointTested: `${v1Base}/${data.apiSchema === "chat-completions" ? "chat/completions" : "responses"}`,
				wireProtocol: "none",
				latencyMs: Date.now() - started,
				models,
				error: err instanceof Error ? err.message : "Connection failed",
			};
		}
	});

/**
 * Deterministic demo planner (used ONLY when explicitly enabled as offline fallback
 * so users can still test the 3D OS graph animations without a running LLM daemon).
 */
export function planLocalFallback(req: AgentTurnRequest): {
	reply: string;
	toolCalls: AgentToolCall[];
} {
	const text = req.prompt.toLowerCase();

	if (
		text.includes("analyze") &&
		(text.includes("aircraft") ||
			text.includes("vessel") ||
			text.includes("entity") ||
			text.includes("callsign"))
	) {
		return {
			reply:
				"[Offline Demo] Telemetry Assessment: Track kinematics align with nominal corridor traffic. Connect a live model on the AI Model node (Ollama / LM Studio / OpenAI Responses API) for live LLM reasoning.",
			toolCalls: [],
		};
	}

	if (!req.allowGraphTools) {
		return {
			reply: `[Offline Demo] Received "${req.prompt}". Connect Ollama, LM Studio, vLLM, or OpenAI via the AI Model node to run live OpenAI Responses API turns with real external & MCP tools.`,
			toolCalls: [],
		};
	}

	let regionPreset: "tokyo" | "europe" | "us-west" | "singapore" | "global" =
		"tokyo";
	if (
		text.includes("europe") ||
		text.includes("amsterdam") ||
		text.includes("london")
	) {
		regionPreset = "europe";
	} else if (
		text.includes("san francisco") ||
		text.includes("california") ||
		text.includes("us")
	) {
		regionPreset = "us-west";
	} else if (text.includes("singapore") || text.includes("strait")) {
		regionPreset = "singapore";
	} else if (text.includes("global") || text.includes("world")) {
		regionPreset = "global";
	}

	const regLabel = REGION_PRESETS[regionPreset].label;
	const llmNode = req.graphSnapshot.nodes.find(
		(n) =>
			n.specialKind === "local-llm-provider" ||
			n.componentId === "llm-inference-server",
	);

	if (
		text.includes("aviation") ||
		text.includes("aircraft") ||
		text.includes("marine") ||
		text.includes("ship") ||
		text.includes("globe") ||
		text.includes("situational") ||
		text.includes("tokyo") ||
		text.includes("monitor")
	) {
		const wantAviation =
			text.includes("aviation") ||
			text.includes("aircraft") ||
			text.includes("flight") ||
			text.includes("ads") ||
			!text.includes("marine");
		const wantMarine =
			text.includes("marine") ||
			text.includes("ship") ||
			text.includes("vessel") ||
			text.includes("ais") ||
			text.includes("situational");

		const calls: AgentToolCall[] = [];
		const existingGlobe = req.graphSnapshot.nodes.find(
			(n) => n.specialKind === "world-globe",
		);
		const globeId = existingGlobe?.id ?? "globe-situational";

		if (!existingGlobe) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: globeId,
					label: `World Globe · ${regLabel.split(" · ")[0]}`,
					specialKind: "world-globe",
					componentId: "cdn",
					regionPreset,
				},
			});
		} else {
			calls.push({
				name: "os_update_node_config",
				args: { nodeId: globeId, regionPreset },
			});
		}

		if (wantAviation) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: `adsb-${regionPreset}`,
					label: `ADS-B Aviation · ${regLabel.split(" · ")[0]}`,
					specialKind: "adsb-aviation-stream",
					componentId: "dns-resolver",
					regionPreset,
				},
			});
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: `adsb-${regionPreset}`,
					sourcePort: 0,
					targetNodeId: globeId,
					targetPort: 0,
					protocol: "websocket",
				},
			});
		}

		if (wantMarine) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: `ais-${regionPreset}`,
					label: `AIS Marine · ${regLabel.split(" · ")[0]}`,
					specialKind: "ais-marine-stream",
					componentId: "iot-device",
					regionPreset,
				},
			});
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: `ais-${regionPreset}`,
					sourcePort: 0,
					targetNodeId: globeId,
					targetPort: 0,
					protocol: "websocket",
				},
			});
		}

		const scoutId = `scout-${regionPreset}`;
		calls.push({
			name: "os_spawn_node",
			args: {
				id: scoutId,
				label: "Vesper · Recon Scout",
				componentId: "agent-orchestrator",
				agentPresetId: "vesper",
				regionPreset,
				systemPrompt: `Monitor ${regLabel} aviation and maritime tracks for anomalies and emit tactical alerts.`,
			},
		});

		const existingAlert = req.graphSnapshot.nodes.find(
			(n) => n.componentId === "alert-manager",
		);
		const targetAlertId = existingAlert?.id ?? "alert-manager-live";
		if (!existingAlert) {
			calls.push({
				name: "os_spawn_node",
				args: {
					id: targetAlertId,
					label: "Alert Manager",
					componentId: "alert-manager",
					regionPreset,
				},
			});
		}

		if (llmNode) {
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: llmNode.id,
					sourcePort: 0,
					targetNodeId: scoutId,
					targetPort: 0,
					protocol: "openai",
				},
			});
		}

		calls.push(
			{
				name: "os_connect_nodes",
				args: {
					sourceNodeId: globeId,
					sourcePort: 0,
					targetNodeId: scoutId,
					targetPort: 1,
					protocol: "mcp",
				},
			},
			{
				name: "os_connect_nodes",
				args: {
					sourceNodeId: scoutId,
					sourcePort: 0,
					targetNodeId: targetAlertId,
					targetPort: 0,
					protocol: "otlp",
				},
			},
			{
				name: "os_connect_nodes",
				args: {
					sourceNodeId: scoutId,
					sourcePort: 2,
					targetNodeId: globeId,
					targetPort: 1,
					protocol: "sse",
				},
			},
		);

		return {
			reply: `[Offline Demo] Constructed situational monitoring mesh for ${regLabel}: spawned live streams into the 3D World Globe, attached Vesper Recon Scout, and wired alerts to Alert Manager.`,
			toolCalls: calls,
		};
	}

	if (
		text.includes("mcp") ||
		text.includes("tool") ||
		text.includes("bridge")
	) {
		const bridgeId = `mcp-bridge-${Date.now() % 1000}`;
		const orch = req.graphSnapshot.nodes.find(
			(n) =>
				n.specialKind === "os-architect" ||
				n.componentId === "agent-orchestrator",
		);
		const calls: AgentToolCall[] = [
			{
				name: "os_spawn_node",
				args: {
					id: bridgeId,
					label: "Local Agent Bridge",
					specialKind: "local-agent-bridge",
					componentId: "tool-server",
				},
			},
		];
		if (orch) {
			calls.push({
				name: "os_connect_nodes",
				args: {
					sourceNodeId: bridgeId,
					sourcePort: 0,
					targetNodeId: orch.id,
					targetPort: 2,
					protocol: "mcp",
				},
			});
		}
		return {
			reply:
				"[Offline Demo] Spawned Local Agent / MCP Bridge and wired its tool bus into the Architect.",
			toolCalls: calls,
		};
	}

	const agentId = `agent-${Date.now() % 1000}`;
	const calls: AgentToolCall[] = [
		{
			name: "os_spawn_node",
			args: {
				id: agentId,
				label: "Pathfinder · Specialist",
				componentId: "agent-orchestrator",
				agentPresetId: "pathfinder",
				systemPrompt: req.prompt,
			},
		},
	];
	if (llmNode) {
		calls.push({
			name: "os_connect_nodes",
			args: {
				sourceNodeId: llmNode.id,
				sourcePort: 0,
				targetNodeId: agentId,
				targetPort: 0,
				protocol: "openai",
			},
		});
	}
	return {
		reply: `[Offline Demo] Spawned Pathfinder specialist for "${req.prompt}".`,
		toolCalls: calls,
	};
}

/**
 * Executes a REAL multi-turn agentic loop over the OpenAI Responses API (/v1/responses)
 * (with automatic /v1/chat/completions compatibility fallback for older local daemons).
 *
 * Inside the loop, the model can invoke BOTH:
 * - External tools (`ext_http_fetch`, `ext_web_search`, optional `ext_shell_command`, and any connected MCP server tools)
 * - Observatory OS self-inspection & self-building tools (`os_inspect_graph`, `os_list_node_catalog`, `os_get_live_telemetry`, `os_spawn_node`, `os_connect_nodes`, `os_update_node_config`, `os_remove_node`, `os_disconnect_edge`, `os_emit_alert`)
 *
 * Every tool output is returned back to the model as a Responses API `function_call_output`
 * item so the model can iteratively inspect, research, build, wire, and verify across turns.
 */
