/**
 * Standalone Nitro server functions for Observatory pipeline nodes,
 * state persistence, Secrets Vault, Warden policy, embeddings, and vision.
 */
import { createServerFn } from "@tanstack/solid-start";
import {
	type ApiSchemaKind,
	type GeoEntity,
	type McpToolDescriptor,
	normalizeGeoPayload,
	type ProviderKind,
} from "../lib/graph-ir";
import { callModelTurn } from "./model-transport";
import {
	getServerEnv,
	normalizeV1BaseUrl,
	resolveBearerKey,
	truncateText,
} from "./server-utils";
import {
	decodeXmlEntities,
	detectFormat,
	inspectJsonStructure,
	parseCustomHeaders,
	parseXmlFeedItems,
} from "./web-probe";

/**
 * Probes a Streamable-HTTP / JSON-RPC 2.0 MCP server from the Node backend,
 * returning full tool names, descriptions, and JSON schemas so connected agents
 * can register and invoke them directly via the OpenAI Responses API.
 */
export const probeMcpServer = createServerFn({ method: "POST" })
	.validator((d: { url: string }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			online: boolean;
			tools: string[];
			toolSchemas: McpToolDescriptor[];
			error?: string;
		}> => {
			try {
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const res = await fetchWithRedirectGuard(
					data.url,
					{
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
					},
					{ kind: "llm", timeoutMs: 3000 },
				);
				if (!res.ok) {
					return {
						online: false,
						tools: [],
						toolSchemas: [],
						error: `HTTP ${res.status}`,
					};
				}
				const json = (await res.json()) as {
					result?: {
						tools?: Array<{
							name?: string;
							description?: string;
							inputSchema?: Record<string, unknown>;
						}>;
					};
				};
				const toolSchemas: McpToolDescriptor[] = (json.result?.tools ?? [])
					.filter((t) => Boolean(t.name))
					.map((t) => ({
						name: t.name ?? "",
						description: t.description,
						inputSchemaJson: t.inputSchema
							? JSON.stringify(t.inputSchema)
							: undefined,
					}));
				return {
					online: true,
					tools: toolSchemas.map((t) => t.name),
					toolSchemas,
				};
			} catch (err) {
				return {
					online: false,
					tools: [],
					toolSchemas: [],
					error: err instanceof Error ? err.message : "MCP probe failed",
				};
			}
		},
	);

/**
 * Proxies live external geospatial feeds (OpenSky Network ADS-B or custom JSON/GeoJSON
 * endpoints) server-side to bypass browser CORS and returns canonical GeoEntity[].
 */
export const fetchLiveGeoFeed = createServerFn({ method: "POST" })
	.validator(
		(d: {
			sourceNodeId: string;
			streamSource: "opensky" | "custom-url";
			streamUrl?: string;
			centerLat: number;
			centerLng: number;
		}) => d,
	)
	.handler(
		async ({ data }): Promise<{ ok: boolean; entities: GeoEntity[] }> => {
			try {
				const url =
					data.streamSource === "opensky"
						? `https://opensky-network.org/api/states/all?lamin=${(data.centerLat - 2.2).toFixed(2)}&lomin=${(data.centerLng - 2.5).toFixed(2)}&lamax=${(data.centerLat + 2.2).toFixed(2)}&lomax=${(data.centerLng + 2.5).toFixed(2)}`
						: data.streamUrl;

				if (!url) return { ok: false, entities: [] };
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const res = await fetchWithRedirectGuard(
					url,
					{ method: "GET" },
					{ kind: "fetch", timeoutMs: 4000 },
				);
				if (!res.ok) return { ok: false, entities: [] };
				const raw = await res.json();
				const entities = normalizeGeoPayload(raw, data.sourceNodeId);
				return { ok: entities.length > 0, entities };
			} catch {
				return { ok: false, entities: [] };
			}
		},
	);

/**
 * Universal server-side executor for every `http-source` 3D node on the board.
 * Fetches ANY public JSON, GeoJSON, RSS 2.0, Atom XML, or plain-text endpoint
 * bypassing browser CORS, returning a structured JSON payload string for
 * downstream `data-transform` (Data Wrangler), `data-store`, `3D Holo Display`,
 * and `3D World Globe` nodes.
 */
export const executeHttpSourceNode = createServerFn({ method: "POST" })
	.validator(
		(d: {
			url: string;
			method?: "GET" | "POST";
			headersJson?: string;
			bodyJson?: string;
			parseAs?: "auto" | "json" | "rss" | "text";
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			status: number;
			contentType: string;
			detectedFormat: "json" | "rss" | "atom" | "html" | "text";
			latencyMs: number;
			payloadJson: string;
			itemCount: number;
			error?: string;
		}> => {
			const started = Date.now();
			const url = data.url.trim();
			if (!/^https?:\/\//i.test(url)) {
				return {
					ok: false,
					status: 0,
					contentType: "",
					detectedFormat: "text",
					latencyMs: 0,
					payloadJson: "null",
					itemCount: 0,
					error: "Invalid URL (must begin with http:// or https://)",
				};
			}
			const { fetchWithRedirectGuard, WardenPolicyError } = await import("./warden-policy");
			const { hasVaultRef, resolveVaultRefs } = await import("./secrets-vault");
			const method = data.method === "POST" ? "POST" : "GET";
			if (hasVaultRef(data.headersJson)) {
				const parsedTarget = new URL(url);
				const isLoopback =
					parsedTarget.hostname === "localhost" ||
					parsedTarget.hostname === "127.0.0.1" ||
					parsedTarget.hostname === "::1";
				if (parsedTarget.protocol !== "https:" && !isLoopback) {
					return {
						ok: false,
						status: 0,
						contentType: "",
						detectedFormat: "text",
						latencyMs: Date.now() - started,
						payloadJson: "null",
						itemCount: 0,
						error:
							"Warden blocked sending vault:// secrets over plaintext HTTP to a remote host.",
					};
				}
			}
			const customHeaders = parseCustomHeaders(resolveVaultRefs(data.headersJson));
			try {
				const res = await fetchWithRedirectGuard(
					url,
					{
						method,
						headers: {
							"User-Agent":
								"Observatory-Spatial-OS/1.0 (https://github.com/theapemachine/observatory)",
							Accept:
								"application/json, application/rss+xml, application/atom+xml, application/xml, text/plain, */*",
							...(method === "POST" && data.bodyJson
								? { "Content-Type": "application/json" }
								: {}),
							...customHeaders,
						},
						body: method === "POST" ? data.bodyJson : undefined,
					},
					{ kind: "fetch", timeoutMs: 9000 },
				);
				const contentType = res.headers.get("content-type") ?? "";
				const rawText = await res.text();
				const latencyMs = Date.now() - started;

				if (!res.ok) {
					return {
						ok: false,
						status: res.status,
						contentType,
						detectedFormat: "text",
						latencyMs,
						payloadJson: "null",
						itemCount: 0,
						error: `HTTP ${res.status}: ${truncateText(rawText, 180)}`,
					};
				}

				const format = detectFormat(
					rawText,
					contentType,
					data.parseAs ?? "auto",
				);

				if (format === "json") {
					try {
						const parsed = JSON.parse(rawText);
						const schema = inspectJsonStructure(parsed);
						// Cap serialized payload cleanly at 160 KB so browser transforms stay instant
						let serialized = JSON.stringify(parsed);
						if (serialized.length > 160_000) {
							if (Array.isArray(parsed)) {
								serialized = JSON.stringify(parsed.slice(0, 40));
							} else if (parsed && typeof parsed === "object") {
								const trimmed: Record<string, unknown> = {};
								for (const [k, v] of Object.entries(
									parsed as Record<string, unknown>,
								)) {
									trimmed[k] = Array.isArray(v) ? v.slice(0, 35) : v;
								}
								serialized = JSON.stringify(trimmed);
							}
						}
						return {
							ok: true,
							status: res.status,
							contentType,
							detectedFormat: "json",
							latencyMs,
							payloadJson: serialized,
							itemCount: schema.itemCount,
						};
					} catch {
						// Fall through to text if invalid JSON
					}
				}

				if (format === "rss" || format === "atom") {
					const items = parseXmlFeedItems(rawText, 24);
					const feedTitle = decodeXmlEntities(
						rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
					);
					return {
						ok: true,
						status: res.status,
						contentType,
						detectedFormat: format,
						latencyMs,
						payloadJson: JSON.stringify({
							feedTitle,
							sourceUrl: url,
							items,
						}),
						itemCount: items.length,
					};
				}

				// HTML or plain text fallback
				const title = decodeXmlEntities(
					rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? url,
				);
				const cleanBody = decodeXmlEntities(
					rawText
						.replace(/<script\b[\s\S]*?<\/script>/gi, " ")
						.replace(/<style\b[\s\S]*?<\/style>/gi, " "),
				).slice(0, 2400);
				return {
					ok: true,
					status: res.status,
					contentType,
					detectedFormat: format,
					latencyMs,
					payloadJson: JSON.stringify({
						items: [
							{ title, summary: cleanBody.slice(0, 320), url, text: cleanBody },
						],
					}),
					itemCount: 1,
				};
			} catch (err) {
				return {
					ok: false,
					status: err instanceof WardenPolicyError ? 403 : 0,
					contentType: "",
					detectedFormat: "text",
					latencyMs: Date.now() - started,
					payloadJson: "null",
					itemCount: 0,
					error: err instanceof Error ? err.message : "HTTP request failed",
				};
			}
		},
	);

/**
 * Universal server-side outbound HTTP executor for `http-sink` nodes.
 * Sends templated POST/PUT/PATCH payloads to any webhook/API URL bypassing CORS.
 */
export const executeHttpSinkNode = createServerFn({ method: "POST" })
	.validator(
		(d: {
			url: string;
			method?: "POST" | "PUT" | "PATCH";
			headersJson?: string;
			body?: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			status: number;
			latencyMs: number;
			responsePreview: string;
			error?: string;
		}> => {
			const started = Date.now();
			const url = data.url.trim();
			if (!/^https?:\/\//i.test(url)) {
				return {
					ok: false,
					status: 0,
					latencyMs: 0,
					responsePreview: "",
					error: "Invalid webhook URL (must begin with http:// or https://)",
				};
			}
			const { fetchWithRedirectGuard, WardenPolicyError } = await import("./warden-policy");
			const { hasVaultRef, resolveVaultRefs } = await import("./secrets-vault");
			const method =
				data.method === "PUT" || data.method === "PATCH" ? data.method : "POST";
			if (hasVaultRef(data.headersJson)) {
				const parsedTarget = new URL(url);
				const isLoopback =
					parsedTarget.hostname === "localhost" ||
					parsedTarget.hostname === "127.0.0.1" ||
					parsedTarget.hostname === "::1";
				if (parsedTarget.protocol !== "https:" && !isLoopback) {
					return {
						ok: false,
						status: 0,
						latencyMs: Date.now() - started,
						responsePreview: "",
						error:
							"Warden blocked sending vault:// secrets over plaintext HTTP to a remote webhook.",
					};
				}
			}
			const customHeaders = parseCustomHeaders(resolveVaultRefs(data.headersJson));
			const bodyStr = data.body ?? "";
			const looksJson =
				bodyStr.trim().startsWith("{") || bodyStr.trim().startsWith("[");
			try {
				const res = await fetchWithRedirectGuard(
					url,
					{
						method,
						headers: {
							"User-Agent": "Observatory-Spatial-OS/1.0",
							...(looksJson &&
							!Object.keys(customHeaders).some(
								(k) => k.toLowerCase() === "content-type",
							)
								? { "Content-Type": "application/json" }
								: {}),
							...customHeaders,
						},
						body: bodyStr,
					},
					{ kind: "webhook", timeoutMs: 9000 },
				);
				const text = await res.text();
				const latencyMs = Date.now() - started;
				if (!res.ok) {
					return {
						ok: false,
						status: res.status,
						latencyMs,
						responsePreview: truncateText(text, 240),
						error: `HTTP ${res.status}: ${truncateText(text, 160)}`,
					};
				}
				return {
					ok: true,
					status: res.status,
					latencyMs,
					responsePreview: truncateText(text, 240),
				};
			} catch (err) {
				return {
					ok: false,
					status: err instanceof WardenPolicyError ? 403 : 0,
					latencyMs: Date.now() - started,
					responsePreview: "",
					error:
						err instanceof Error ? err.message : "Outbound HTTP dispatch failed",
				};
			}
		},
	);

/**
 * Universal server-side AI Wrangler (`llm-transform`) executor.
 * Pipes a batch of structured records through the connected OpenAI Responses
 * (or Chat Completions fallback) endpoint and extracts a clean JSON array.
 */
export const executeLlmTransformNode = createServerFn({ method: "POST" })
	.validator(
		(d: {
			providerKind?: ProviderKind;
			apiSchema?: ApiSchemaKind;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
			apiKeyEnvVar?: string;
			promptTemplate: string;
			itemsJson: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			recordsJson: string;
			latencyMs: number;
			error?: string;
		}> => {
			const started = Date.now();
			const kind = data.providerKind ?? "ollama";
			const v1Base = normalizeV1BaseUrl(data.baseUrl, kind);
			const model = data.model?.trim() || "qwen2.5:7b";
			const apiKey = await resolveBearerKey(data.apiKey, data.apiKeyEnvVar, kind);
			try {
				const { checkTokenBudgetPolicy, recordTokenUsage } = await import("./warden-policy");
				const budget = checkTokenBudgetPolicy(undefined, v1Base);
				if (!budget.ok) {
					return {
						ok: false,
						recordsJson: "[]",
						latencyMs: Date.now() - started,
						error: budget.reason,
					};
				}
				const turn = await callModelTurn({
					v1Base,
					apiSchema: data.apiSchema ?? "openai-responses",
					model,
					apiKey,
					instructions:
						"You are a deterministic JSON data-transformation stage inside Observatory OS. Transform the input JSON array strictly following the user instruction. Return ONLY a valid JSON array (no prose, no markdown). Each object should include at least title, summary, source, and category (preserving url, lat, lng, regionLabel if present).",
					input: [
						{
							type: "message",
							role: "user",
							content: `Instruction:\n${data.promptTemplate}\n\nInput records JSON:\n${data.itemsJson}`,
						},
					],
					tools: [],
				});
				recordTokenUsage(turn.tokens);
				const raw = turn.text
					.trim()
					.replace(/^```(?:json)?\s*/i, "")
					.replace(/\s*```$/, "")
					.trim();
				const startArr = raw.indexOf("[");
				const endArr = raw.lastIndexOf("]");
				if (startArr < 0 || endArr <= startArr) {
					return {
						ok: false,
						recordsJson: "[]",
						latencyMs: Date.now() - started,
						error: "LLM response did not contain a JSON array",
					};
				}
				const jsonSlice = raw.slice(startArr, endArr + 1);
				const parsed = JSON.parse(jsonSlice);
				if (!Array.isArray(parsed)) {
					return {
						ok: false,
						recordsJson: "[]",
						latencyMs: Date.now() - started,
						error: "Parsed LLM output was not an array",
					};
				}
				return {
					ok: true,
					recordsJson: JSON.stringify(parsed.slice(0, 20)),
					latencyMs: Date.now() - started,
				};
			} catch (err) {
				return {
					ok: false,
					recordsJson: "[]",
					latencyMs: Date.now() - started,
					error: err instanceof Error ? err.message : "AI transform failed",
				};
			}
		},
	);

/**
 * Optional OpenAI-compatible Neural TTS proxy (`POST {endpoint}/audio/speech`)
 * for local Kokoro-FastAPI, Speaches, Piper, or OpenAI TTS servers.
 */
export const synthesizeOpenAiSpeech = createServerFn({ method: "POST" })
	.validator(
		(d: {
			endpoint: string;
			model?: string;
			voice?: string;
			apiKey?: string;
			text: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; audioDataUrl?: string; error?: string }> => {
			try {
				const base = data.endpoint.trim().replace(/\/+$/, "");
				if (!/^https?:\/\//i.test(base)) {
					return { ok: false, error: "Invalid TTS endpoint URL" };
				}
				const url = base.endsWith("/audio/speech")
					? base
					: base.endsWith("/v1")
						? `${base}/audio/speech`
						: `${base}/v1/audio/speech`;
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const { resolveVaultRefs } = await import("./secrets-vault");
				const headers: Record<string, string> = {
					"Content-Type": "application/json",
				};
				const key =
					resolveVaultRefs(data.apiKey)?.trim() || getServerEnv("OPENAI_API_KEY");
				if (key) headers.Authorization = `Bearer ${key}`;

				const res = await fetchWithRedirectGuard(
					url,
					{
						method: "POST",
						headers,
						body: JSON.stringify({
							model: data.model?.trim() || "kokoro",
							voice: data.voice?.trim() || "af_heart",
							input: data.text.slice(0, 500),
							response_format: "mp3",
						}),
					},
					{ kind: "llm", timeoutMs: 12000 },
				);
				if (!res.ok) {
					return { ok: false, error: `TTS HTTP ${res.status}` };
				}
				const buf = await res.arrayBuffer();
				const bytes = new Uint8Array(buf);
				let bin = "";
				for (let i = 0; i < bytes.length; i++) {
					bin += String.fromCharCode(bytes[i]);
				}
				const b64 = btoa(bin);
				const mime = res.headers.get("content-type") || "audio/mpeg";
				return { ok: true, audioDataUrl: `data:${mime};base64,${b64}` };
			} catch (err) {
				return {
					ok: false,
					error: err instanceof Error ? err.message : "TTS synthesis failed",
				};
			}
		},
	);

// ---------------------------------------------------------------------------
// Persistent Disk-Backed OS State (`.observatory/state.json`)
// Ensures the entire graph, memories, tasks, chats, store buffers, and
// settings survive refreshes, cleared browser storage, port changes, and
// server restarts.
// ---------------------------------------------------------------------------

async function resolveStateFilePath(): Promise<{
	fs: typeof import("node:fs");
	path: typeof import("node:path");
	filePath: string;
}> {
	const fsMod = "node:fs";
	const pathMod = "node:path";
	const fs = (await import(/* @vite-ignore */ fsMod)) as typeof import("node:fs");
	const path = (await import(/* @vite-ignore */ pathMod)) as typeof import("node:path");
	const envPath = getServerEnv("OBSERVATORY_STATE_FILE");
	const proc = (globalThis as { process?: { cwd?: () => string } }).process;
	const cwd = proc?.cwd?.() ?? ".";
	const filePath = envPath
		? path.resolve(envPath)
		: path.join(cwd, ".observatory", "state.json");
	return { fs, path, filePath };
}

export const loadOsState = createServerFn({ method: "GET" }).handler(
	async (): Promise<{ ok: boolean; stateJson: string | null }> => {
		try {
			const { fs, filePath } = await resolveStateFilePath();
			if (!fs.existsSync(filePath)) {
				return { ok: true, stateJson: null };
			}
			const raw = fs.readFileSync(filePath, "utf8");
			const parsed = JSON.parse(raw) as unknown;
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
				return { ok: true, stateJson: null };
			}
			return { ok: true, stateJson: raw };
		} catch {
			return { ok: false, stateJson: null };
		}
	},
);

export const saveOsState = createServerFn({ method: "POST" })
	.validator((d: { stateJson: string }) => d)
	.handler(async ({ data }): Promise<{ ok: boolean; savedAt?: number }> => {
		try {
			const raw = typeof data?.stateJson === "string" ? data.stateJson : "";
			if (!raw || raw.length > 25 * 1024 * 1024) {
				return { ok: false };
			}
			// Verify valid JSON before touching disk
			const parsed = JSON.parse(raw) as { savedAt?: number };
			if (!parsed || typeof parsed !== "object") return { ok: false };
			const { fs, path, filePath } = await resolveStateFilePath();
			fs.mkdirSync(path.dirname(filePath), { recursive: true });
			const tmpPath = `${filePath}.${Date.now()}.tmp`;
			fs.writeFileSync(tmpPath, raw, "utf8");
			fs.renameSync(tmpPath, filePath);
			return {
				ok: true,
				savedAt:
					typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
			};
		} catch {
			return { ok: false };
		}
	});

/* -------------------------------------------------------------------------- */
/*  Pillar 9: Server-Side Secrets Vault & Enforceable Warden Policy           */
/* -------------------------------------------------------------------------- */

export const listVaultSecretsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<Array<{ name: string; source: "vault" | "env" }>> => {
		const { listVaultSecretNames } = await import("./secrets-vault");
		return listVaultSecretNames();
	},
);

export const setVaultSecretFn = createServerFn({ method: "POST" })
	.validator((d: { name: string; value: string }) => d)
	.handler(async ({ data }): Promise<{ ok: boolean; name?: string; error?: string }> => {
		try {
			const { setVaultSecret } = await import("./secrets-vault");
			const name = setVaultSecret(data.name, data.value);
			return { ok: true, name };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : "Failed to save secret" };
		}
	});

export const deleteVaultSecretFn = createServerFn({ method: "POST" })
	.validator((d: { name: string }) => d)
	.handler(async ({ data }): Promise<{ ok: boolean }> => {
		const { deleteVaultSecret } = await import("./secrets-vault");
		return { ok: deleteVaultSecret(data.name) };
	});

export const getWardenPolicyFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { getWardenPolicy, getSessionTokenUsage } = await import("./warden-policy");
		return {
			policy: getWardenPolicy(),
			usage: getSessionTokenUsage(),
		};
	},
);

export const updateWardenPolicyFn = createServerFn({ method: "POST" })
	.validator(
		(d: {
			allowPrivateIps?: boolean;
			allowedPrivateHosts?: string[];
			allowedDomains?: string[];
			blockedDomains?: string[];
			sessionTokenBudget?: number;
			requireWebhookApproval?: boolean;
		}) => d,
	)
	.handler(async ({ data }) => {
		const { saveWardenPolicy, getSessionTokenUsage } = await import("./warden-policy");
		return {
			policy: saveWardenPolicy(data),
			usage: getSessionTokenUsage(),
		};
	});

/* -------------------------------------------------------------------------- */
/*  Pillar 3: Server-Side Embeddings (OpenAI/Ollama/LM Studio /v1/embeddings) */
/* -------------------------------------------------------------------------- */

export const computeEmbeddingFn = createServerFn({ method: "POST" })
	.validator(
		(d: {
			text: string;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
		}) => d,
	)
	.handler(async ({ data }): Promise<{ ok: boolean; embedding: number[] | null }> => {
		const baseUrl = data.baseUrl?.trim().replace(/\/+$/, "");
		if (!baseUrl || !data.text?.trim()) {
			return { ok: false, embedding: null };
		}
		try {
			const { fetchWithRedirectGuard } = await import("./warden-policy");
			const { resolveVaultRefs } = await import("./secrets-vault");
			const key = resolveVaultRefs(data.apiKey);
			const endpoint = baseUrl.endsWith("/v1")
				? `${baseUrl}/embeddings`
				: `${baseUrl}/v1/embeddings`;
			const headers: Record<string, string> = { "Content-Type": "application/json" };
			if (key) headers.Authorization = `Bearer ${key}`;
			const res = await fetchWithRedirectGuard(
				endpoint,
				{
					method: "POST",
					headers,
					body: JSON.stringify({
						model: data.model || "nomic-embed-text",
						input: data.text.slice(0, 2000),
					}),
				},
				{ kind: "llm", timeoutMs: 3500 },
			);
			if (!res.ok) return { ok: false, embedding: null };
			const json = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
			const vec = json.data?.[0]?.embedding;
			if (!Array.isArray(vec) || vec.length === 0) return { ok: false, embedding: null };
			return { ok: true, embedding: vec.slice(0, 1024) };
		} catch {
			return { ok: false, embedding: null };
		}
	});

/* -------------------------------------------------------------------------- */
/*  Pillar 1: Server-Proxied Live SSE / Stream Poller + Opt-In File Watcher   */
/* -------------------------------------------------------------------------- */

const serverStreamBuffers = new Map<
	string,
	{ url: string; events: Array<{ id: string; title: string; summary: string; at: number }>; active: boolean; lastErr?: string }
>();

export const pollStreamSourceFn = createServerFn({ method: "POST" })
	.validator((d: { nodeId: string; url: string; protocol?: "sse" | "websocket" }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			events: Array<{ id: string; title: string; summary: string; at: number }>;
			error?: string;
		}> => {
			const url = data.url.trim();
			if (!/^https?:\/\//i.test(url)) {
				return { ok: false, events: [], error: "Stream URL must start with http:// or https://" };
			}
			const { fetchWithRedirectGuard } = await import("./warden-policy");
			let state = serverStreamBuffers.get(data.nodeId);
			if (!state || state.url !== url) {
				state = { url, events: [], active: false };
				serverStreamBuffers.set(data.nodeId, state);
			}
			// Sample a bounded burst of SSE lines or JSON frame cleanly per poll cycle
			try {
				const res = await fetchWithRedirectGuard(
					url,
					{
						headers: {
							Accept: "text/event-stream, application/json, text/plain",
							"User-Agent": "Observatory-Stream-Proxy/1.0",
						},
					},
					{ kind: "fetch", timeoutMs: 2200 },
				);
				if (!res.ok) {
					return { ok: false, events: [], error: `Stream HTTP ${res.status}` };
				}
				// Read bounded chunks from res.body.getReader() with a ~1.5s budget so
				// real persistent `text/event-stream` endpoints never hang waiting for EOF.
				let text = "";
				if (res.body && typeof res.body.getReader === "function") {
					const reader = res.body.getReader();
					const decoder = new TextDecoder();
					const deadline = Date.now() + 1500;
					try {
						while (text.length < 12000) {
							const remaining = deadline - Date.now();
							if (remaining <= 0) break;
							const chunkRes = await Promise.race([
								reader.read(),
								new Promise<{ done: true; value: undefined }>((resolve) =>
									setTimeout(
										() => resolve({ done: true, value: undefined }),
										remaining,
									),
								),
							]);
							if (chunkRes.done || !chunkRes.value) break;
							text += decoder.decode(chunkRes.value, { stream: true });
							const dataLines = text
								.split(/\r?\n/)
								.filter((l) => l.trim().startsWith("data:")).length;
							if (dataLines >= 6) break;
						}
					} finally {
						await reader.cancel().catch(() => {});
					}
				} else {
					text = (await res.text()).slice(0, 12000);
				}
				text = text.slice(0, 12000);
				const lines = text
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter((l) => l.startsWith("data:") || l.startsWith("{") || l.startsWith("["))
					.slice(-6);
				const events: Array<{ id: string; title: string; summary: string; at: number }> = [];
				for (const line of lines) {
					const raw = line.startsWith("data:") ? line.slice(5).trim() : line;
					if (!raw || raw === "[DONE]") continue;
					let title = raw.slice(0, 72);
					let summary = raw.slice(0, 180);
					try {
						const parsed = JSON.parse(raw) as Record<string, unknown>;
						title = String(parsed.title ?? parsed.event ?? parsed.symbol ?? parsed.type ?? title);
						summary = JSON.stringify(parsed).slice(0, 180);
					} catch {
						// plain SSE text event
					}
					events.push({
						id: `sse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
						title,
						summary,
						at: Date.now(),
					});
				}
				state.events = [...events, ...state.events].slice(0, 40);
				state.lastErr = undefined;
				return { ok: true, events };
			} catch (err) {
				const msg = err instanceof Error ? err.message : "Stream sample interrupted";
				return { ok: state.events.length > 0, events: [], error: msg };
			}
		},
	);

const lastFileWatchState = new Map<string, string>();

export const pollWorkspaceWatcherFn = createServerFn({ method: "POST" })
	.validator((d: { nodeId: string; watchPath?: string }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			events: Array<{ id: string; title: string; summary: string; at: number }>;
			error?: string;
		}> => {
			if (process.env.OBSERVATORY_ALLOW_WORKSPACE_WATCH !== "1") {
				return {
					ok: false,
					events: [],
					error: "Workspace watcher disabled (set OBSERVATORY_ALLOW_WORKSPACE_WATCH=1 to enable).",
				};
			}
			try {
				const fs = await import("node:fs");
				const path = await import("node:path");
				const root = process.cwd();
				const target = path.resolve(root, data.watchPath?.trim() || ".");
				// Restrict strictly within repository workspace root
				if (!target.startsWith(root)) {
					return { ok: false, events: [], error: "watchPath must stay inside workspace root." };
				}
				if (!fs.existsSync(target)) {
					return { ok: false, events: [], error: `Path not found: ${data.watchPath}` };
				}
				const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 60);
				const sigParts: string[] = [];
				for (const ent of entries) {
					if (ent.name === "node_modules" || ent.name === ".git" || ent.name === ".output") continue;
					try {
						const st = fs.statSync(path.join(target, ent.name));
						sigParts.push(`${ent.name}:${Math.floor(st.mtimeMs)}`);
					} catch {
						// ignore transient file
					}
				}
				const nextSig = sigParts.sort().join("|");
				const prevSig = lastFileWatchState.get(data.nodeId);
				lastFileWatchState.set(data.nodeId, nextSig);
				if (!prevSig || prevSig === nextSig) {
					return { ok: true, events: [] };
				}
				const prevSet = new Set(prevSig.split("|"));
				const changed = sigParts
					.filter((p) => !prevSet.has(p))
					.slice(0, 6)
					.map((p) => p.split(":")[0]);
				return {
					ok: true,
					events: changed.map((name) => ({
						id: `fw-${Date.now()}-${name}`,
						title: `Modified: ${name}`,
						summary: `Workspace file change detected in ${data.watchPath || "."}/${name}`,
						at: Date.now(),
					})),
				};
			} catch (err) {
				return { ok: false, events: [], error: err instanceof Error ? err.message : "Watch error" };
			}
		},
	);

/* -------------------------------------------------------------------------- */
/*  Pillar 6: Local Vision Perception Tool (`ext_vision_analyze`)             */
/* -------------------------------------------------------------------------- */

export const analyzeVisionImageFn = createServerFn({ method: "POST" })
	.validator(
		(d: {
			imageDataUrl: string;
			prompt?: string;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
		}) => d,
	)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			analysis: string;
			modelUsed?: string;
			error?: string;
		}> => {
			if (!data.imageDataUrl.startsWith("data:image/")) {
				return { ok: false, analysis: "", error: "Expected a base64 data:image/* URL." };
			}
			const baseUrl = (data.baseUrl?.trim() || "http://127.0.0.1:11434/v1").replace(/\/+$/, "");
			const endpoint = baseUrl.endsWith("/chat/completions")
				? baseUrl
				: baseUrl.endsWith("/v1")
					? `${baseUrl}/chat/completions`
					: `${baseUrl}/v1/chat/completions`;
			try {
				const { fetchWithRedirectGuard } = await import("./warden-policy");
				const { resolveVaultRefs } = await import("./secrets-vault");
				const key = resolveVaultRefs(data.apiKey);
				const headers: Record<string, string> = { "Content-Type": "application/json" };
				if (key) headers.Authorization = `Bearer ${key}`;
				const model = data.model?.trim() || "qwen2.5vl";
				const res = await fetchWithRedirectGuard(
					endpoint,
					{
						method: "POST",
						headers,
						body: JSON.stringify({
							model,
							messages: [
								{
									role: "user",
									content: [
										{
											type: "text",
											text:
												data.prompt?.trim() ||
												"Describe this image concisely for a spatial OS dashboard: extract key labels, metrics, architecture relationships, or structured records.",
										},
										{
											type: "image_url",
											image_url: { url: data.imageDataUrl },
										},
									],
								},
							],
						}),
					},
					{ kind: "llm", timeoutMs: 22000 },
				);
				if (!res.ok) {
					return {
						ok: false,
						analysis: "",
						error: `VLM endpoint HTTP ${res.status} (${model}). Ensure a local vision model (e.g. Qwen2.5-VL / LLaVA) is loaded.`,
					};
				}
				const json = (await res.json()) as {
					choices?: Array<{ message?: { content?: string } }>;
				};
				const text = (json.choices?.[0]?.message?.content ?? "").trim();
				return { ok: Boolean(text), analysis: text, modelUsed: model };
			} catch (err) {
				return {
					ok: false,
					analysis: "",
					error: err instanceof Error ? err.message : "Vision analysis failed",
				};
			}
		},
	);

