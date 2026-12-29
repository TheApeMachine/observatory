/**
 * External web search (DuckDuckGo), page browsing, XML/RSS/JSON probing,
 * and opt-in local shell execution helpers for Observatory OS agents.
 */
import { fetchWithTimeout, truncateText } from "./server-utils";

export function decodeXmlEntities(raw: string): string {
	return raw
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
		.replace(/<[^>]+>/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;|&#x27;/g, "'")
		.replace(/&nbsp;/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

export interface ParsedFeedEntry {
	title: string;
	summary: string;
	url: string;
	publishedAt: string;
	author?: string;
}

/**
 * Generic RSS 2.0 (<item>) + Atom (<entry>) XML feed parser.
 * Works on any public news, blog, podcast, GitHub releases, ArXiv, or SEC EDGAR feed.
 */
export function parseXmlFeedItems(xml: string, maxItems = 25): ParsedFeedEntry[] {
	const items: ParsedFeedEntry[] = [];
	const rssBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
	for (const block of rssBlocks.slice(0, maxItems)) {
		const title = decodeXmlEntities(
			block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
		);
		if (!title) continue;
		const desc = decodeXmlEntities(
			block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ??
				block.match(
					/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i,
				)?.[1] ??
				"",
		);
		const link = decodeXmlEntities(
			block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ??
				block.match(/<guid[^>]*>(https?:\/\/[^<]+)<\/guid>/i)?.[1] ??
				"",
		);
		const pub = decodeXmlEntities(
			block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ??
				block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i)?.[1] ??
				"",
		);
		const author = decodeXmlEntities(
			block.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i)?.[1] ??
				block.match(/<author[^>]*>([\s\S]*?)<\/author>/i)?.[1] ??
				"",
		);
		items.push({
			title,
			summary: desc.slice(0, 320),
			url: link,
			publishedAt: pub,
			author: author || undefined,
		});
	}
	if (items.length > 0) return items;

	// Atom <entry> fallback (ArXiv, GitHub Releases, SEC EDGAR, Reddit Atom, etc.)
	const atomBlocks = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
	for (const block of atomBlocks.slice(0, maxItems)) {
		const title = decodeXmlEntities(
			block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
		);
		if (!title) continue;
		const summary = decodeXmlEntities(
			block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ??
				block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] ??
				"",
		);
		const hrefMatch =
			block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i) ??
			block.match(/<id[^>]*>(https?:\/\/[^<]+)<\/id>/i);
		const updated = decodeXmlEntities(
			block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ??
				block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)?.[1] ??
				"",
		);
		const author = decodeXmlEntities(
			block.match(/<author[^>]*>[\s\S]*?<name[^>]*>([\s\S]*?)<\/name>/i)?.[1] ??
				"",
		);
		items.push({
			title,
			summary: summary.slice(0, 320),
			url: decodeXmlEntities(hrefMatch?.[1] ?? ""),
			publishedAt: updated,
			author: author || undefined,
		});
	}
	return items;
}

export function parseCustomHeaders(raw?: string): Record<string, string> {
	if (!raw?.trim()) return {};
	try {
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			const out: Record<string, string> = {};
			for (const [k, v] of Object.entries(parsed)) {
				if (typeof v === "string") out[k] = v;
			}
			return out;
		}
	} catch {
		// Ignore malformed headers JSON
	}
	return {};
}

export function inspectJsonStructure(parsed: unknown): {
	topLevelKeys: string[];
	arrayPaths: string[];
	itemCount: number;
	sampleItem?: unknown;
} {
	if (Array.isArray(parsed)) {
		return {
			topLevelKeys: [],
			arrayPaths: [""],
			itemCount: parsed.length,
			sampleItem: parsed[0],
		};
	}
	if (!parsed || typeof parsed !== "object") {
		return { topLevelKeys: [], arrayPaths: [], itemCount: 0 };
	}
	const obj = parsed as Record<string, unknown>;
	const topLevelKeys = Object.keys(obj).slice(0, 20);
	const arrayPaths: string[] = [];
	let bestArr: unknown[] | null = null;

	const scan = (
		node: Record<string, unknown>,
		prefix: string,
		depth: number,
	) => {
		for (const [k, v] of Object.entries(node)) {
			const p = prefix ? `${prefix}.${k}` : k;
			if (Array.isArray(v)) {
				arrayPaths.push(p);
				if (!bestArr || v.length > bestArr.length) bestArr = v;
			} else if (depth < 2 && v && typeof v === "object") {
				scan(v as Record<string, unknown>, p, depth + 1);
			}
		}
	};
	scan(obj, "", 0);

	return {
		topLevelKeys,
		arrayPaths: arrayPaths.slice(0, 8),
		itemCount: bestArr ? (bestArr as unknown[]).length : 1,
		sampleItem: bestArr ? (bestArr as unknown[])[0] : obj,
	};
}

export function detectFormat(
	rawText: string,
	contentType: string,
	hint: "auto" | "json" | "rss" | "text" = "auto",
): "json" | "rss" | "atom" | "html" | "text" {
	if (hint === "json") return "json";
	if (hint === "rss") return rawText.includes("<entry") ? "atom" : "rss";
	if (hint === "text") return "text";
	const ct = contentType.toLowerCase();
	const trimmed = rawText.trimStart();
	if (
		ct.includes("json") ||
		trimmed.startsWith("{") ||
		trimmed.startsWith("[")
	) {
		return "json";
	}
	if (
		ct.includes("rss") ||
		ct.includes("atom") ||
		ct.includes("xml") ||
		trimmed.startsWith("<?xml") ||
		trimmed.startsWith("<rss") ||
		trimmed.startsWith("<feed")
	) {
		if (/<item\b/i.test(rawText)) return "rss";
		if (/<entry\b/i.test(rawText)) return "atom";
	}
	if (ct.includes("html") || /^<!doctype html|^<html/i.test(trimmed)) {
		return "html";
	}
	return "text";
}

/**
 * Generic API / feed prober for the agent (`ext_http_fetch`).
 * Tests any live endpoint and inspects its JSON or RSS/Atom schema so the agent
 * can design an exact `http-source` + `data-transform` 3D pipeline.
 */
export async function runExternalHttpFetch(
	args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	const url = String(args.url ?? "").trim();
	if (!/^https?:\/\//i.test(url)) {
		return { ok: false, error: "URL must start with http:// or https://" };
	}
	const { fetchWithRedirectGuard } = await import("./warden-policy");
	const { hasVaultRef } = await import("./secrets-vault");
	const method =
		String(args.method ?? "GET").toUpperCase() === "POST" ? "POST" : "GET";
	const body = typeof args.body === "string" ? args.body : undefined;
	const rawHeaders = typeof args.headersJson === "string" ? args.headersJson : undefined;
	if (hasVaultRef(rawHeaders)) {
		return {
			ok: false,
			error:
				"Warden blocked vault:// secret resolution in ad-hoc ext_http_fetch. Store credentials on a configured http-source or http-sink node instead.",
		};
	}
	const customHeaders = parseCustomHeaders(rawHeaders);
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
					...(body ? { "Content-Type": "application/json" } : {}),
					...customHeaders,
				},
				body: method === "POST" ? body : undefined,
			},
			{ kind: "fetch", timeoutMs: 9000 },
		);
		const contentType = res.headers.get("content-type") ?? "";
		const rawText = await res.text();
		const format = detectFormat(rawText, contentType, "auto");

		if (format === "json") {
			try {
				const parsed = JSON.parse(rawText);
				const schema = inspectJsonStructure(parsed);
				return {
					ok: res.ok,
					status: res.status,
					contentType,
					detectedFormat: "json",
					topLevelKeys: schema.topLevelKeys,
					arrayPaths: schema.arrayPaths,
					itemCount: schema.itemCount,
					sampleItem: truncateText(
						JSON.stringify(schema.sampleItem ?? null),
						1800,
					),
					bodyPreview: truncateText(rawText, 1200),
				};
			} catch {
				// Fall through to raw text
			}
		}

		if (format === "rss" || format === "atom") {
			const feedItems = parseXmlFeedItems(rawText, 10);
			return {
				ok: res.ok,
				status: res.status,
				contentType,
				detectedFormat: format,
				itemCount: feedItems.length,
				arrayPaths: ["items"],
				sampleItem: feedItems[0] ?? null,
				sampleTitles: feedItems.slice(0, 4).map((x) => x.title),
			};
		}

		return {
			ok: res.ok,
			status: res.status,
			contentType,
			detectedFormat: format,
			bodyPreview: truncateText(rawText, 3200),
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "HTTP fetch failed",
		};
	}
}

export function unwrapDuckDuckGoHref(href: string): string {
	const cleaned = decodeXmlEntities(href);
	try {
		const full = cleaned.startsWith("//")
			? `https:${cleaned}`
			: cleaned.startsWith("/")
				? `https://duckduckgo.com${cleaned}`
				: cleaned;
		const parsed = new URL(full);
		const uddg = parsed.searchParams.get("uddg");
		if (uddg) return uddg;
		return full;
	} catch {
		return cleaned;
	}
}

/**
 * Real open-web search via DuckDuckGo HTML organic results + Instant Answers +
 * Wikipedia fallback so agents can discover public APIs, RSS feeds, company docs,
 * and live data sources for ANY user domain.
 */
export async function runExternalWebSearch(
	query: string,
): Promise<Record<string, unknown>> {
	const clean = query.trim();
	if (!clean) return { ok: false, error: "Empty query" };

	const results: Array<{
		title: string;
		snippet: string;
		url: string;
		engine: string;
	}> = [];
	const seenUrls = new Set<string>();
	const pushUnique = (item: {
		title: string;
		snippet: string;
		url: string;
		engine: string;
	}) => {
		const key = item.url || item.title;
		if (!item.title || seenUrls.has(key)) return;
		seenUrls.add(key);
		results.push(item);
	};

	await Promise.all([
		// 1. DuckDuckGo HTML organic search (real web links & snippets, zero API key!)
		(async () => {
			try {
				const ddgHtmlRes = await fetchWithTimeout(
					`https://html.duckduckgo.com/html/?q=${encodeURIComponent(clean)}`,
					{
						method: "GET",
						headers: {
							"User-Agent":
								"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
							Accept: "text/html,application/xhtml+xml",
							"Accept-Language": "en-US,en;q=0.9",
						},
					},
					6500,
				);
				if (!ddgHtmlRes.ok) return;
				const html = await ddgHtmlRes.text();
				const linkMatches = [
					...html.matchAll(
						/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
					),
				];
				const snippetMatches = [
					...html.matchAll(
						/<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi,
					),
				];
				for (let i = 0; i < Math.min(linkMatches.length, 6); i++) {
					const url = unwrapDuckDuckGoHref(linkMatches[i][1]);
					const title = decodeXmlEntities(linkMatches[i][2]);
					const snippet = decodeXmlEntities(snippetMatches[i]?.[1] ?? "");
					if (title && /^https?:\/\//i.test(url)) {
						pushUnique({ title, snippet, url, engine: "duckduckgo" });
					}
				}
			} catch {
				// Fall through to Instant Answers & Wikipedia
			}
		})(),
		// 2. DuckDuckGo Instant Answer API
		(async () => {
			try {
				const ddgRes = await fetchWithTimeout(
					`https://api.duckduckgo.com/?q=${encodeURIComponent(clean)}&format=json&no_html=1&skip_disambig=1`,
					{
						method: "GET",
						headers: { "User-Agent": "Observatory-Spatial-OS/1.0" },
					},
					4500,
				);
				if (!ddgRes.ok) return;
				const ddg = (await ddgRes.json()) as {
					Heading?: string;
					AbstractText?: string;
					AbstractURL?: string;
					RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
				};
				if (ddg.AbstractText) {
					pushUnique({
						title: ddg.Heading || clean,
						snippet: ddg.AbstractText,
						url: ddg.AbstractURL || "",
						engine: "ddg-instant",
					});
				}
				for (const rt of (ddg.RelatedTopics ?? []).slice(0, 3)) {
					if (rt.Text && rt.FirstURL) {
						pushUnique({
							title: rt.Text.split(" - ")[0]?.slice(0, 80) || "Related",
							snippet: rt.Text,
							url: rt.FirstURL,
							engine: "ddg-instant",
						});
					}
				}
			} catch {
				// Ignore
			}
		})(),
		// 3. Wikipedia Search API (reliable structured fallback for entities, companies, concepts)
		(async () => {
			try {
				const wikiRes = await fetchWithTimeout(
					`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean)}&srlimit=3&utf8=1&format=json`,
					{
						method: "GET",
						headers: {
							"User-Agent":
								"Observatory-Spatial-OS/1.0 (https://github.com/theapemachine/observatory)",
							Accept: "application/json",
						},
					},
					4500,
				);
				if (!wikiRes.ok) return;
				const wJson = (await wikiRes.json()) as {
					query?: { search?: Array<{ title?: string; snippet?: string }> };
				};
				for (const hit of wJson.query?.search ?? []) {
					const title = hit.title ?? "";
					if (!title) continue;
					pushUnique({
						title,
						snippet: decodeXmlEntities(hit.snippet ?? ""),
						url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
						engine: "wikipedia",
					});
				}
			} catch {
				// Ignore
			}
		})(),
	]);

	return {
		ok: results.length > 0,
		query: clean,
		count: results.length,
		results: results.slice(0, 8),
	};
}

/**
 * Headless web-page browser tool (`ext_browse_page`).
 * Reads any webpage, auto-discovers RSS/Atom/JSON feeds & API links, and strips
 * boilerplate HTML so the agent can explore API docs, news sites, or company pages.
 */
export async function runExternalBrowsePage(
	rawUrl: string,
): Promise<Record<string, unknown>> {
	const url = rawUrl.trim();
	if (!/^https?:\/\//i.test(url)) {
		return { ok: false, error: "URL must start with http:// or https://" };
	}
	const { fetchWithRedirectGuard } = await import("./warden-policy");
	try {
		const res = await fetchWithRedirectGuard(
			url,
			{
				method: "GET",
				headers: {
					"User-Agent":
						"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
					Accept:
						"text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
				},
			},
			{ kind: "fetch", timeoutMs: 9000 },
		);
		const html = await res.text();
		const base = new URL(res.url || url);
		const resolveHref = (href: string): string | null => {
			try {
				const abs = new URL(href, base).toString();
				return /^https?:\/\//i.test(abs) ? abs : null;
			} catch {
				return null;
			}
		};

		const title = decodeXmlEntities(
			html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
		);

		// Auto-discover RSS / Atom / JSON alternate feeds declared in <head>
		const discoveredFeeds: Array<{ title: string; type: string; url: string }> =
			[];
		for (const m of html.matchAll(
			/<link\b[^>]*rel=["'][^"']*alternate[^"']*["'][^>]*>/gi,
		)) {
			const tag = m[0];
			const type = tag.match(/type=["']([^"']+)["']/i)?.[1] ?? "";
			const href = tag.match(/href=["']([^"']+)["']/i)?.[1] ?? "";
			const feedTitle = tag.match(/title=["']([^"']+)["']/i)?.[1] ?? "";
			if (/rss|atom|xml|json/i.test(type) && href) {
				const abs = resolveHref(href);
				if (abs)
					discoveredFeeds.push({
						title: decodeXmlEntities(feedTitle) || type,
						type,
						url: abs,
					});
			}
		}

		// Extract prominent API / feed / data / documentation links
		const apiLinks: Array<{ label: string; url: string }> = [];
		const seen = new Set<string>();
		for (const m of html.matchAll(
			/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi,
		)) {
			const abs = resolveHref(m[1]);
			if (!abs || seen.has(abs)) continue;
			const label = decodeXmlEntities(m[2]).slice(0, 72);
			const looksApi =
				/api|json|rss|feed|xml|endpoint|geojson|docs|github\.com|v1\/|v2\/|data/i.test(
					`${abs} ${label}`,
				);
			if (looksApi || apiLinks.length < 8) {
				seen.add(abs);
				apiLinks.push({ label: label || abs, url: abs });
			}
			if (apiLinks.length >= 16) break;
		}

		const readableText = decodeXmlEntities(
			html
				.replace(/<script\b[\s\S]*?<\/script>/gi, " ")
				.replace(/<style\b[\s\S]*?<\/style>/gi, " ")
				.replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
				.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " "),
		);

		return {
			ok: res.ok,
			status: res.status,
			finalUrl: res.url || url,
			title,
			discoveredFeeds: discoveredFeeds.slice(0, 8),
			links: apiLinks,
			text: truncateText(readableText, 3600),
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Browse failed",
		};
	}
}

export async function runLocalShellCommand(
	command: string,
): Promise<Record<string, unknown>> {
	const trimmed = command.trim();
	if (!trimmed) return { ok: false, error: "Empty command" };
	try {
		const modName = "node:child_process";
		const cp = (await import(/* @vite-ignore */ modName)) as {
			exec: (
				cmd: string,
				opts: { timeout: number; maxBuffer: number },
				cb: (
					err: { code?: number; message?: string } | null,
					stdout: string,
					stderr: string,
				) => void,
			) => void;
		};
		return await new Promise<Record<string, unknown>>((resolve) => {
			cp.exec(
				trimmed,
				{ timeout: 10000, maxBuffer: 512 * 1024 },
				(err, stdout, stderr) => {
					resolve({
						ok: !err,
						exitCode: err?.code ?? 0,
						stdout: truncateText(stdout ?? "", 3200),
						stderr: truncateText(stderr ?? err?.message ?? "", 1500),
					});
				},
			);
		});
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Shell execution unavailable",
		};
	}
}

