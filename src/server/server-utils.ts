/**
 * Shared server-side HTTP, env, URL normalization, and vault bearer helpers.
 */
import type { ProviderKind } from "../lib/graph-ir";

export function getServerEnv(name: string): string | undefined {
	const proc = (
		globalThis as { process?: { env?: Record<string, string | undefined> } }
	).process;
	const val = proc?.env?.[name]?.trim();
	return val || undefined;
}

export function normalizeV1BaseUrl(
	rawUrl: string | undefined,
	kind: ProviderKind,
): string {
	const trimmed = (rawUrl ?? "").trim().replace(/\/+$/, "");
	if (!trimmed) {
		switch (kind) {
			case "openai":
				return "https://api.openai.com/v1";
			case "lmstudio":
				return "http://localhost:1234/v1";
			case "vllm":
				return "http://localhost:8000/v1";
			case "llama-cpp":
				return "http://localhost:8080/v1";
			default:
				return "http://localhost:11434/v1";
		}
	}
	if (trimmed.endsWith("/responses")) {
		return trimmed.slice(0, -"/responses".length);
	}
	if (trimmed.endsWith("/chat/completions")) {
		return trimmed.slice(0, -"/chat/completions".length);
	}
	if (
		trimmed.endsWith("/v1") ||
		/\/v\d+$/.test(trimmed) ||
		trimmed.includes("/openai/v1")
	) {
		return trimmed;
	}
	return `${trimmed}/v1`;
}

export async function resolveBearerKey(
	apiKey?: string,
	apiKeyEnvVar?: string,
	kind?: ProviderKind,
): Promise<string | undefined> {
	if (apiKey?.trim()) {
		const raw = apiKey.trim();
		if (/vault:\/\/[A-Za-z0-9_.-]+/.test(raw)) {
			const { resolveVaultRefs } = await import("./secrets-vault");
			return resolveVaultRefs(raw);
		}
		return raw;
	}
	if (apiKeyEnvVar?.trim()) {
		const fromNamed = getServerEnv(apiKeyEnvVar.trim());
		if (fromNamed) return fromNamed;
	}
	if (kind === "openai" || kind === "openai-compat") {
		return (
			getServerEnv("OPENAI_API_KEY") ??
			getServerEnv("OPENROUTER_API_KEY") ??
			getServerEnv("OBSERVATORY_LLM_API_KEY")
		);
	}
	return getServerEnv("OBSERVATORY_LLM_API_KEY");
}

export async function fetchWithTimeout(
	url: string,
	init: RequestInit,
	ms: number,
): Promise<Response> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), ms);
	try {
		return await fetch(url, { ...init, signal: ctrl.signal });
	} finally {
		clearTimeout(timer);
	}
}


export function truncateText(text: string, maxLen = 4000): string {
	if (text.length <= maxLen) return text;
	return `${text.slice(0, maxLen)}… [truncated ${text.length - maxLen} chars]`;
}

