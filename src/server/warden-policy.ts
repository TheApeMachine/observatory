import fs from "node:fs";
import path from "node:path";

/**
 * Enforceable Warden Security & Budget Policy Kernel (Pillar 9).
 *
 * Protects outbound fetches (`http-source`, `http-sink`, `ext_http_fetch`,
 * `ext_browse_page`) against SSRF attacks (private RFC1918, loopback, link-local,
 * cloud metadata 169.254.169.254) unless explicitly allowlisted for local services.
 * Also enforces domain allow/deny lists, session token budgets, and webhook approval flags.
 */

export interface WardenPolicy {
	allowPrivateIps: boolean;
	allowedPrivateHosts: string[];
	allowedDomains: string[];
	blockedDomains: string[];
	sessionTokenBudget: number;
	requireWebhookApproval: boolean;
	updatedAt: number;
}

export interface PolicyCheckResult {
	ok: boolean;
	reason?: string;
}

const POLICY_DIR = path.resolve(process.cwd(), ".observatory");
const POLICY_PATH = path.join(POLICY_DIR, "warden-policy.json");

export const BLOCKED_LOCAL_SIDECAR_PORTS = new Set([8765, 8766, 3010]);

export class WardenPolicyError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WardenPolicyError";
	}
}

export const DEFAULT_WARDEN_POLICY: WardenPolicy = {
	allowPrivateIps: false,
	allowedPrivateHosts: ["localhost", "127.0.0.1"],
	allowedDomains: [],
	blockedDomains: ["169.254.169.254", "metadata.google.internal"],
	sessionTokenBudget: 250_000,
	requireWebhookApproval: false,
	updatedAt: Date.now(),
};

let sessionTokensUsed = 0;

export function getWardenPolicy(): WardenPolicy {
	try {
		if (!fs.existsSync(POLICY_PATH)) return { ...DEFAULT_WARDEN_POLICY };
		const raw = JSON.parse(
			fs.readFileSync(POLICY_PATH, "utf8"),
		) as Partial<WardenPolicy>;
		return {
			allowPrivateIps: Boolean(raw.allowPrivateIps),
			allowedPrivateHosts: Array.isArray(raw.allowedPrivateHosts)
				? raw.allowedPrivateHosts.map(String)
				: [...DEFAULT_WARDEN_POLICY.allowedPrivateHosts],
			allowedDomains: Array.isArray(raw.allowedDomains)
				? raw.allowedDomains.map(String)
				: [],
			blockedDomains: Array.isArray(raw.blockedDomains)
				? raw.blockedDomains.map(String)
				: [...DEFAULT_WARDEN_POLICY.blockedDomains],
			sessionTokenBudget:
				typeof raw.sessionTokenBudget === "number" && raw.sessionTokenBudget > 0
					? raw.sessionTokenBudget
					: DEFAULT_WARDEN_POLICY.sessionTokenBudget,
			requireWebhookApproval: Boolean(raw.requireWebhookApproval),
			updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
		};
	} catch {
		return { ...DEFAULT_WARDEN_POLICY };
	}
}

export function saveWardenPolicy(patch: Partial<WardenPolicy>): WardenPolicy {
	const cur = getWardenPolicy();
	const next: WardenPolicy = {
		allowPrivateIps: patch.allowPrivateIps ?? cur.allowPrivateIps,
		allowedPrivateHosts: patch.allowedPrivateHosts ?? cur.allowedPrivateHosts,
		allowedDomains: patch.allowedDomains ?? cur.allowedDomains,
		blockedDomains: patch.blockedDomains ?? cur.blockedDomains,
		sessionTokenBudget: patch.sessionTokenBudget ?? cur.sessionTokenBudget,
		requireWebhookApproval:
			patch.requireWebhookApproval ?? cur.requireWebhookApproval,
		updatedAt: Date.now(),
	};
	if (!fs.existsSync(POLICY_DIR)) {
		fs.mkdirSync(POLICY_DIR, { recursive: true });
	}
	fs.writeFileSync(POLICY_PATH, JSON.stringify(next, null, 2));
	return next;
}

export function getSessionTokenUsage(): {
	used: number;
	budget: number;
	remaining: number;
} {
	const p = getWardenPolicy();
	return {
		used: sessionTokensUsed,
		budget: p.sessionTokenBudget,
		remaining: Math.max(0, p.sessionTokenBudget - sessionTokensUsed),
	};
}

export function recordTokenUsage(tokens: number): void {
	if (Number.isFinite(tokens) && tokens > 0) {
		sessionTokensUsed += Math.round(tokens);
	}
}

export function resetSessionTokenUsage(): void {
	sessionTokensUsed = 0;
}

export function isPrivateOrMetadataHost(hostname: string): boolean {
	const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
	if (!h) return true;
	if (
		h === "localhost" ||
		h === "metadata.google.internal" ||
		h.endsWith(".local") ||
		h === "::1" ||
		h === "0.0.0.0" ||
		h.startsWith("fe80:") ||
		h.startsWith("fc00:") ||
		h.startsWith("fd")
	) {
		return true;
	}
	// Normalize IPv4-mapped IPv6 (::ffff:127.0.0.1 or ::ffff:7f00:1)
	if (h.startsWith("::ffff:")) {
		const rest = h.slice("::ffff:".length);
		if (rest.includes(".")) return isPrivateOrMetadataHost(rest);
		const parts = rest.split(":");
		if (parts.length === 2) {
			const hi = Number.parseInt(parts[0], 16);
			const lo = Number.parseInt(parts[1], 16);
			if (Number.isFinite(hi) && Number.isFinite(lo)) {
				const a = (hi >> 8) & 0xff;
				const b = hi & 0xff;
				const c = (lo >> 8) & 0xff;
				const d = lo & 0xff;
				return isPrivateOrMetadataHost(`${a}.${b}.${c}.${d}`);
			}
		}
	}
	const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (ipv4) {
		const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
		if (a === 10) return true;
		if (a === 127) return true;
		if (a === 0) return true;
		if (a === 169 && b === 254) return true; // link-local / cloud metadata
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
		if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
	}
	return false;
}

function isCloudMetadataHost(hostname: string): boolean {
	const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
	if (h === "169.254.169.254" || h === "metadata.google.internal") return true;
	if (h.startsWith("::ffff:")) {
		const rest = h.slice("::ffff:".length);
		if (rest === "169.254.169.254" || rest === "a9fe:a9fe") return true;
	}
	return false;
}

function effectivePort(parsed: URL): number {
	if (parsed.port) return Number(parsed.port);
	return parsed.protocol === "https:" ? 443 : 80;
}

function hostMatchesRule(hostname: string, rule: string): boolean {
	const h = hostname.trim().toLowerCase();
	const r = rule.trim().toLowerCase().replace(/^\*\./, "");
	if (!r) return false;
	return h === r || h.endsWith(`.${r}`);
}

export function checkOutboundUrlPolicy(
	rawUrl: string,
	opts?: { kind?: "fetch" | "webhook" | "llm"; policy?: WardenPolicy },
): PolicyCheckResult {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		return { ok: false, reason: `Invalid URL: ${rawUrl}` };
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		return {
			ok: false,
			reason: `Warden blocked unsupported protocol "${parsed.protocol}"`,
		};
	}

	const policy = opts?.policy ?? getWardenPolicy();
	const host = parsed.hostname.toLowerCase();
	const port = effectivePort(parsed);

	// Always block cloud metadata regardless of allowPrivateIps
	if (isCloudMetadataHost(host)) {
		return { ok: false, reason: `Warden blocked cloud metadata host (${host})` };
	}

	// Always block local Observatory sidecar control planes from outbound agent fetches/webhooks
	if (
		opts?.kind !== "llm" &&
		isPrivateOrMetadataHost(host) &&
		BLOCKED_LOCAL_SIDECAR_PORTS.has(port)
	) {
		return {
			ok: false,
			reason: `Warden SSRF guard blocked local sidecar port ${port} on "${host}".`,
		};
	}

	for (const blocked of policy.blockedDomains) {
		if (hostMatchesRule(host, blocked)) {
			return {
				ok: false,
				reason: `Warden blocked domain "${host}" (matches deny rule "${blocked}")`,
			};
		}
	}

	if (policy.allowedDomains.length > 0 && opts?.kind !== "llm") {
		const ok = policy.allowedDomains.some((d) => hostMatchesRule(host, d));
		if (!ok) {
			return {
				ok: false,
				reason: `Warden blocked domain "${host}" (not in allowlist)`,
			};
		}
	}

	// SSRF protection on private / loopback IPs
	if (isPrivateOrMetadataHost(host) && !policy.allowPrivateIps && opts?.kind !== "llm") {
		const explicitlyAllowed = policy.allowedPrivateHosts.some((h) =>
			hostMatchesRule(host, h),
		);
		if (!explicitlyAllowed) {
			return {
				ok: false,
				reason: `Warden SSRF guard blocked private/local host "${host}". Allowlist it on the Warden node if intentional.`,
			};
		}
	}

	if (opts?.kind === "webhook" && policy.requireWebhookApproval) {
		return {
			ok: false,
			reason: `Warden policy requires explicit Approval Gate release before outbound webhook to "${host}".`,
		};
	}

	return { ok: true };
}

export async function fetchWithRedirectGuard(
	rawUrl: string,
	init: RequestInit = {},
	opts?: {
		kind?: "fetch" | "webhook" | "llm";
		policy?: WardenPolicy;
		timeoutMs?: number;
		maxRedirects?: number;
		fetchImpl?: typeof fetch;
	},
): Promise<Response> {
	const doFetch = opts?.fetchImpl ?? fetch;
	const maxRedirects = Math.max(0, Math.min(10, opts?.maxRedirects ?? 5));
	const kind = opts?.kind ?? "fetch";
	const timeoutMs = opts?.timeoutMs ?? 9000;

	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), timeoutMs);
	const headers = new Headers(init.headers);
	let currentUrl = rawUrl;
	let method = (init.method ?? "GET").toUpperCase();
	let body = init.body;

	try {
		for (let hop = 0; hop <= maxRedirects; hop++) {
			const pol = checkOutboundUrlPolicy(currentUrl, {
				kind,
				policy: opts?.policy,
			});
			if (!pol.ok) {
				throw new WardenPolicyError(
					pol.reason ?? `Blocked by Warden SSRF policy: ${currentUrl}`,
				);
			}
			const res = await doFetch(currentUrl, {
				...init,
				method,
				headers,
				body: method === "GET" || method === "HEAD" ? undefined : body,
				redirect: "manual",
				signal: ctrl.signal,
			});
			const isRedirect =
				res.status === 301 ||
				res.status === 302 ||
				res.status === 303 ||
				res.status === 307 ||
				res.status === 308;
			const location = res.headers.get("location");
			if (!isRedirect || !location) {
				return res;
			}
			if (hop === maxRedirects) {
				throw new WardenPolicyError(
					`Warden redirect guard blocked URL: exceeded ${maxRedirects} redirects`,
				);
			}
			let nextUrl: string;
			try {
				nextUrl = new URL(location, currentUrl).toString();
			} catch {
				throw new WardenPolicyError(`Invalid redirect Location: ${location}`);
			}
			const curOrigin = new URL(currentUrl).origin;
			const nextOrigin = new URL(nextUrl).origin;
			if (nextOrigin !== curOrigin) {
				headers.delete("authorization");
				headers.delete("cookie");
			}
			if (
				res.status === 303 ||
				((res.status === 301 || res.status === 302) && method === "POST")
			) {
				method = "GET";
				body = undefined;
				headers.delete("content-type");
				headers.delete("content-length");
			}
			// Drain redirect body so sockets can be reused cleanly
			await res.body?.cancel?.().catch(() => {});
			currentUrl = nextUrl;
		}
		throw new WardenPolicyError("Warden redirect guard exceeded max redirects");
	} finally {
		clearTimeout(timer);
	}
}

export function checkTokenBudgetPolicy(policy?: WardenPolicy): PolicyCheckResult {
	const p = policy ?? getWardenPolicy();
	if (sessionTokensUsed >= p.sessionTokenBudget) {
		return {
			ok: false,
			reason: `Warden session token budget reached (${sessionTokensUsed.toLocaleString()} / ${p.sessionTokenBudget.toLocaleString()}).`,
		};
	}
	return { ok: true };
}
