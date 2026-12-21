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

	// Always block cloud metadata regardless of allowPrivateIps
	if (host === "169.254.169.254" || host === "metadata.google.internal") {
		return { ok: false, reason: `Warden blocked cloud metadata host (${host})` };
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
