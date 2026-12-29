import dns from "node:dns/promises";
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
	enforceBudgetOnLocal?: boolean;
	requireWebhookApproval: boolean;
	updatedAt: number;
}

export interface PolicyCheckResult {
	ok: boolean;
	reason?: string;
}

function getPolicyDir(): string {
	return path.resolve(process.cwd(), ".observatory");
}
function getPolicyPath(): string {
	return path.join(getPolicyDir(), "warden-policy.json");
}

export const BLOCKED_LOCAL_SIDECAR_PORTS = new Set([3000, 3010, 8765, 8766]);

export function isBlockedLocalServicePort(port: number): boolean {
	return (
		BLOCKED_LOCAL_SIDECAR_PORTS.has(port) || (port >= 3200 && port <= 3299)
	);
}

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
	enforceBudgetOnLocal: false,
	requireWebhookApproval: false,
	updatedAt: Date.now(),
};

let sessionTokensUsed = 0;

export function getWardenPolicy(): WardenPolicy {
	try {
		const policyPath = getPolicyPath();
		if (!fs.existsSync(policyPath)) return { ...DEFAULT_WARDEN_POLICY };
		const raw = JSON.parse(
			fs.readFileSync(policyPath, "utf8"),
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
			enforceBudgetOnLocal: Boolean(raw.enforceBudgetOnLocal),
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
		enforceBudgetOnLocal:
			patch.enforceBudgetOnLocal ?? cur.enforceBudgetOnLocal ?? false,
		requireWebhookApproval:
			patch.requireWebhookApproval ?? cur.requireWebhookApproval,
		updatedAt: Date.now(),
	};
	const policyDir = getPolicyDir();
	if (!fs.existsSync(policyDir)) {
		fs.mkdirSync(policyDir, { recursive: true });
	}
	fs.writeFileSync(getPolicyPath(), JSON.stringify(next, null, 2));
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
	const h = hostname
		.trim()
		.toLowerCase()
		.replace(/^\[|\]$/g, "");
	if (!h) return true;
	if (
		h === "localhost" ||
		h === "metadata.google.internal" ||
		h.endsWith(".local") ||
		h === "::1" ||
		h === "0.0.0.0" ||
		(h.includes(":") && (/^fe[89ab][0-9a-f]:/i.test(h) || /^f[cd][0-9a-f]{2}:/i.test(h)))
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
	const h = hostname
		.trim()
		.toLowerCase()
		.replace(/^\[|\]$/g, "");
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
		return {
			ok: false,
			reason: `Warden blocked cloud metadata host (${host})`,
		};
	}

	// Always block local Observatory sidecar/Vite/MCP control planes from outbound agent fetches/webhooks
	if (
		opts?.kind !== "llm" &&
		isPrivateOrMetadataHost(host) &&
		isBlockedLocalServicePort(port)
	) {
		const portAllowlisted = policy.allowedPrivateHosts.some(
			(h) => h.trim().toLowerCase() === `${host}:${port}`,
		);
		if (!portAllowlisted) {
			return {
				ok: false,
				reason: `Warden SSRF guard blocked local service/sidecar port ${port} on "${host}".`,
			};
		}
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
	if (
		isPrivateOrMetadataHost(host) &&
		!policy.allowPrivateIps &&
		opts?.kind !== "llm"
	) {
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

export type DnsLookupFn = (
	hostname: string,
	options: { all: true },
) => Promise<Array<{ address: string; family?: number }>>;

/**
 * Asynchronous SSRF guard that resolves DNS A/AAAA records and verifies every
 * returned IP against `isPrivateOrMetadataHost`, stopping DNS-rebinding domains
 * (e.g. `127.0.0.1.nip.io`, `localtest.me`) and local service port probes.
 */
export async function checkOutboundUrlPolicyWithDns(
	rawUrl: string,
	opts?: {
		kind?: "fetch" | "webhook" | "llm";
		policy?: WardenPolicy;
		lookupFn?: DnsLookupFn;
	},
): Promise<PolicyCheckResult> {
	const syncRes = checkOutboundUrlPolicy(rawUrl, opts);
	if (!syncRes.ok) return syncRes;

	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		return { ok: false, reason: `Invalid URL: ${rawUrl}` };
	}

	const policy = opts?.policy ?? getWardenPolicy();
	const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
	const port = effectivePort(parsed);

	// Recognize nip.io / sslip.io / localtest.me / lvh.me rebinding patterns even offline
	const nipMatch = host.match(
		/(?:^|\.)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\.(?:nip\.io|sslip\.io|xip\.io)$/i,
	);
	if (nipMatch) {
		const embeddedIp = nipMatch[1];
		if (isCloudMetadataHost(embeddedIp)) {
			return {
				ok: false,
				reason: `Warden DNS-rebinding guard blocked cloud metadata IP (${embeddedIp}) in "${host}"`,
			};
		}
		if (isPrivateOrMetadataHost(embeddedIp)) {
			if (opts?.kind !== "llm" && isBlockedLocalServicePort(port)) {
				return {
					ok: false,
					reason: `Warden DNS-rebinding guard blocked local port ${port} on "${host}" (${embeddedIp}).`,
				};
			}
			const explicitlyAllowed = policy.allowedPrivateHosts.some((h) =>
				hostMatchesRule(host, h),
			);
			if (
				!policy.allowPrivateIps &&
				opts?.kind !== "llm" &&
				!explicitlyAllowed
			) {
				return {
					ok: false,
					reason: `Warden DNS-rebinding SSRF guard blocked "${host}" resolving to private/local IP "${embeddedIp}".`,
				};
			}
		}
	}
	if (
		host === "localtest.me" ||
		host.endsWith(".localtest.me") ||
		host === "lvh.me" ||
		host.endsWith(".lvh.me")
	) {
		if (opts?.kind !== "llm" && isBlockedLocalServicePort(port)) {
			return {
				ok: false,
				reason: `Warden DNS-rebinding guard blocked local port ${port} on "${host}".`,
			};
		}
		const explicitlyAllowed = policy.allowedPrivateHosts.some((h) =>
			hostMatchesRule(host, h),
		);
		if (!policy.allowPrivateIps && opts?.kind !== "llm" && !explicitlyAllowed) {
			return {
				ok: false,
				reason: `Warden DNS-rebinding SSRF guard blocked loopback domain "${host}".`,
			};
		}
	}

	// If host is already an IP literal or known local host, sync check already handled it
	if (
		isPrivateOrMetadataHost(host) ||
		/^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
		host.includes(":")
	) {
		return syncRes;
	}

	const lookup =
		opts?.lookupFn ?? ((h: string, o: { all: true }) => dns.lookup(h, o));
	let records: Array<{ address: string; family?: number }> = [];
	try {
		records = await lookup(host, { all: true });
	} catch {
		// If DNS fails in an offline/mocked test environment without lookupFn, allow fetchImpl to handle network error
		return syncRes;
	}

	for (const rec of records) {
		const addr = String(rec?.address ?? "").trim();
		if (!addr) continue;
		if (isCloudMetadataHost(addr)) {
			return {
				ok: false,
				reason: `Warden DNS guard blocked "${host}" resolving to cloud metadata IP (${addr})`,
			};
		}
		if (isPrivateOrMetadataHost(addr)) {
			if (opts?.kind !== "llm" && isBlockedLocalServicePort(port)) {
				const portAllowlisted = policy.allowedPrivateHosts.some(
					(h) => h.trim().toLowerCase() === `${host}:${port}`,
				);
				if (!portAllowlisted) {
					return {
						ok: false,
						reason: `Warden DNS guard blocked local service/sidecar port ${port} on "${host}" (${addr}).`,
					};
				}
			}
			if (!policy.allowPrivateIps && opts?.kind !== "llm") {
				const explicitlyAllowed = policy.allowedPrivateHosts.some((h) =>
					hostMatchesRule(host, h),
				);
				if (!explicitlyAllowed) {
					return {
						ok: false,
						reason: `Warden DNS-rebinding SSRF guard blocked "${host}" resolving to private/local IP "${addr}".`,
					};
				}
			}
		}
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
		lookupFn?: DnsLookupFn;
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
			const pol = await checkOutboundUrlPolicyWithDns(currentUrl, {
				kind,
				policy: opts?.policy,
				lookupFn: opts?.lookupFn,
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

export function isLocalLlmEndpoint(endpointUrl?: string): boolean {
	if (!endpointUrl) return false;
	try {
		const u = new URL(endpointUrl);
		const h = u.hostname
			.trim()
			.toLowerCase()
			.replace(/^\[|\]$/g, "");
		return (
			h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "0.0.0.0"
		);
	} catch {
		return false;
	}
}

export function checkTokenBudgetPolicy(
	policy?: WardenPolicy,
	endpointUrl?: string,
): PolicyCheckResult {
	const p = policy ?? getWardenPolicy();
	if (isLocalLlmEndpoint(endpointUrl) && !p.enforceBudgetOnLocal) {
		return { ok: true };
	}
	if (sessionTokensUsed >= p.sessionTokenBudget) {
		return {
			ok: false,
			reason: `Warden session token budget reached (${sessionTokensUsed.toLocaleString()} / ${p.sessionTokenBudget.toLocaleString()}).`,
		};
	}
	return { ok: true };
}
