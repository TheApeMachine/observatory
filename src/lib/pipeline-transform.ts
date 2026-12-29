import type { WorldIntelItem } from "./graph-ir";
import { extractSampleFieldPaths } from "./os-diagnostics";

export interface TransformSpec {
	extractPath?: string;
	filterExpr?: string;
	fieldMapJson?: string;
	transformCode?: string;
}

export interface TransformEvalResult {
	ok: boolean;
	inputCount: number;
	outputCount: number;
	geoReadyCount: number;
	records: WorldIntelItem[];
	upstreamSampleKeys: string[];
	error?: string;
	hint?: string;
}

/**
 * Resolves a dot-path with optional bracket indices (e.g. "geometry.coordinates[1]",
 * "properties.title", "data.children.0.data.title") safely on any nested JSON value.
 */
export function getByPath(obj: unknown, path: string): unknown {
	if (!path.trim()) return obj;
	const tokens = path
		.trim()
		.replace(/\[(\d+)\]/g, ".$1")
		.split(".")
		.filter(Boolean);
	let cur: unknown = obj;
	for (const key of tokens) {
		if (cur === null || cur === undefined) return undefined;
		if (Array.isArray(cur)) {
			const idx = Number(key);
			cur = Number.isInteger(idx) ? cur[idx] : undefined;
		} else if (typeof cur === "object") {
			cur = (cur as Record<string, unknown>)[key];
		} else {
			return undefined;
		}
	}
	return cur;
}

export function extractArrayFromPayload(
	raw: unknown,
	extractPath?: string,
): unknown[] {
	if (raw === null || raw === undefined) return [];
	if (extractPath?.trim()) {
		const target = getByPath(raw, extractPath);
		if (Array.isArray(target)) return target;
		if (target !== undefined && target !== null) return [target];
		return [];
	}
	if (Array.isArray(raw)) return raw;
	if (typeof raw === "object") {
		const obj = raw as Record<string, unknown>;
		const commonKeys = [
			"items",
			"features",
			"hits",
			"results",
			"entries",
			"articles",
			"stories",
			"records",
			"data",
			"children",
			"repos",
			"companies",
			"posts",
		];
		for (const k of commonKeys) {
			const val = obj[k];
			if (Array.isArray(val)) return val;
			if (
				val &&
				typeof val === "object" &&
				Array.isArray((val as Record<string, unknown>).children)
			) {
				return (val as Record<string, unknown>).children as unknown[];
			}
		}
		const entries = Object.entries(obj);
		if (
			entries.length > 0 &&
			entries.length <= 40 &&
			entries.every(
				([, v]) => v !== null && typeof v === "object" && !Array.isArray(v),
			)
		) {
			return entries.map(([k, v]) => ({
				_key: k,
				...(v as Record<string, unknown>),
			}));
		}
		return [obj];
	}
	return [{ value: raw }];
}

export function parseFieldMapStrict(rawJson?: string): {
	fieldMap: Record<string, string> | null;
	error?: string;
} {
	if (!rawJson?.trim()) return { fieldMap: null };
	try {
		const parsed = JSON.parse(rawJson);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return {
				fieldMap: null,
				error:
					"fieldMapJson must be a JSON object mapping field names to paths",
			};
		}
		const out: Record<string, string> = {};
		for (const [k, v] of Object.entries(parsed)) {
			if (typeof v === "string" && v.trim()) out[k] = v.trim();
		}
		return { fieldMap: Object.keys(out).length > 0 ? out : null };
	} catch (err) {
		return {
			fieldMap: null,
			error: `Invalid fieldMapJson: ${err instanceof Error ? err.message : "JSON parse error"}`,
		};
	}
}

function toFiniteNumber(val: unknown): number | undefined {
	if (typeof val === "number" && Number.isFinite(val)) return val;
	if (typeof val === "string" && val.trim() !== "") {
		const n = Number(val);
		if (Number.isFinite(n)) return n;
	}
	return undefined;
}

function resolveMappedOrLiteral(
	item: unknown,
	pathOrLiteral: string | undefined,
): unknown {
	if (!pathOrLiteral) return undefined;
	const hit = getByPath(item, pathOrLiteral);
	if (hit !== undefined && hit !== null && hit !== "") return hit;
	if (
		!pathOrLiteral.includes(".") &&
		!pathOrLiteral.includes("[") &&
		(typeof item !== "object" ||
			item === null ||
			!(pathOrLiteral in (item as Record<string, unknown>)))
	) {
		return pathOrLiteral;
	}
	return undefined;
}

export function normalizeRecord(
	item: unknown,
	idx: number,
	nodeId: string,
	nodeLabel: string,
	fieldMap: Record<string, string> | null,
	defaultSource: string,
): WorldIntelItem | null {
	if (item === null || item === undefined) return null;
	if (typeof item !== "object") {
		return {
			id: `${nodeId}-${idx}`,
			title: String(item).slice(0, 140),
			summary: "",
			source: defaultSource,
			category: "data",
			timestamp: Date.now(),
			agentLabel: nodeLabel,
		};
	}

	const rec = item as Record<string, unknown>;

	const rawTitle =
		resolveMappedOrLiteral(rec, fieldMap?.title) ??
		getByPath(rec, "title") ??
		getByPath(rec, "name") ??
		getByPath(rec, "full_name") ??
		getByPath(rec, "headline") ??
		getByPath(rec, "properties.title") ??
		getByPath(rec, "properties.place") ??
		getByPath(rec, "data.title") ??
		getByPath(rec, "label") ??
		getByPath(rec, "_key");

	const title =
		rawTitle !== undefined && rawTitle !== null
			? String(rawTitle).trim().slice(0, 180)
			: "";
	if (!title) return null;

	const rawSummary =
		resolveMappedOrLiteral(rec, fieldMap?.summary) ??
		getByPath(rec, "summary") ??
		getByPath(rec, "description") ??
		getByPath(rec, "snippet") ??
		getByPath(rec, "text") ??
		getByPath(rec, "properties.place") ??
		getByPath(rec, "data.selftext") ??
		"";

	let summary = String(rawSummary ?? "").trim();
	if (!summary) {
		const pairs: string[] = [];
		for (const [k, v] of Object.entries(rec)) {
			if (k === "_key" || k === "title" || k === "name" || k === "id") continue;
			if (
				typeof v === "string" ||
				typeof v === "number" ||
				typeof v === "boolean"
			) {
				pairs.push(`${k}: ${String(v).slice(0, 48)}`);
			}
			if (pairs.length >= 4) break;
		}
		summary = pairs.join(" · ");
	}
	summary = summary.slice(0, 320);

	const rawUrl =
		resolveMappedOrLiteral(rec, fieldMap?.url) ??
		getByPath(rec, "url") ??
		getByPath(rec, "html_url") ??
		getByPath(rec, "link") ??
		getByPath(rec, "properties.url") ??
		getByPath(rec, "data.url");

	const rawSource =
		resolveMappedOrLiteral(rec, fieldMap?.source) ??
		getByPath(rec, "source") ??
		getByPath(rec, "author") ??
		defaultSource;

	const rawCategory =
		resolveMappedOrLiteral(rec, fieldMap?.category) ??
		getByPath(rec, "category") ??
		getByPath(rec, "type") ??
		"data";

	const lat = toFiniteNumber(
		resolveMappedOrLiteral(rec, fieldMap?.lat) ??
			getByPath(rec, "lat") ??
			getByPath(rec, "latitude") ??
			getByPath(rec, "geometry.coordinates.1"),
	);
	const lng = toFiniteNumber(
		resolveMappedOrLiteral(rec, fieldMap?.lng) ??
			getByPath(rec, "lng") ??
			getByPath(rec, "lon") ??
			getByPath(rec, "longitude") ??
			getByPath(rec, "geometry.coordinates.0"),
	);
	const validGeo =
		lat !== undefined &&
		lng !== undefined &&
		lat >= -90 &&
		lat <= 90 &&
		lng >= -180 &&
		lng <= 180;

	const regionVal =
		resolveMappedOrLiteral(rec, fieldMap?.region) ??
		resolveMappedOrLiteral(rec, fieldMap?.regionLabel) ??
		getByPath(rec, "regionLabel") ??
		getByPath(rec, "region") ??
		getByPath(rec, "country") ??
		getByPath(rec, "city");

	return {
		id: `${nodeId}-${idx}-${title.slice(0, 22).replace(/\W+/g, "")}`,
		title,
		summary,
		source: String(rawSource || defaultSource).slice(0, 40),
		category:
			String(rawCategory || "data")
				.trim()
				.toLowerCase()
				.replace(/[^a-z0-9_-]/g, "")
				.slice(0, 16) || "data",
		url: typeof rawUrl === "string" ? rawUrl : undefined,
		lat: validGeo ? lat : undefined,
		lng: validGeo ? lng : undefined,
		regionLabel: regionVal ? String(regionVal).slice(0, 32) : undefined,
		timestamp: Date.now(),
		agentLabel: nodeLabel,
	};
}

export function matchesFilterExpr(item: unknown, expr: string): boolean {
	const clean = expr.trim();
	if (!clean) return true;
	const cmpMatch = clean.match(
		/^([a-zA-Z0-9_.[\]]+)\s*(>=|<=|!=|=|>|<)\s*(.+)$/,
	);
	if (cmpMatch) {
		const [, path, op, rhsRaw] = cmpMatch;
		const lhs = getByPath(item, path);
		const rhsNum = Number(rhsRaw);
		const lhsNum = toFiniteNumber(lhs);
		if (
			Number.isFinite(rhsNum) &&
			lhsNum !== undefined &&
			op !== "=" &&
			op !== "!="
		) {
			if (op === ">") return lhsNum > rhsNum;
			if (op === ">=") return lhsNum >= rhsNum;
			if (op === "<") return lhsNum < rhsNum;
			if (op === "<=") return lhsNum <= rhsNum;
		}
		const lhsStr = String(lhs ?? "").toLowerCase();
		const rhsStr = rhsRaw.replace(/^["']|["']$/g, "").toLowerCase();
		if (op === "=") return lhsStr.includes(rhsStr);
		if (op === "!=") return !lhsStr.includes(rhsStr);
	}
	return JSON.stringify(item).toLowerCase().includes(clean.toLowerCase());
}

const UNSAFE_TRANSFORM_PATTERNS: Array<{ re: RegExp; reason: string }> = [
	{
		re: /\bwhile\s*\(/,
		reason:
			"while() loops are disallowed in Data Wrangler; use array .map/.filter/.slice",
	},
	{
		re: /\bdo\s*\{/,
		reason:
			"do/while loops are disallowed in Data Wrangler; use array .map/.filter/.slice",
	},
	{
		re: /\bfor\s*\(\s*;\s*;/,
		reason: "unbounded for(;;) loops are disallowed in Data Wrangler",
	},
	{
		re: /\b(eval|Function|constructor|import|importScripts|debugger|__proto__|prototype|getPrototypeOf|setPrototypeOf|process|global|globalThis|window|document|self|top|parent|frames|fetch|XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker|ServiceWorker|localStorage|sessionStorage|indexedDB|cookie|location|navigator|Buffer|require|module|exports|Reflect|Proxy)\b/,
		reason: "Restricted identifier in sandboxed Data Wrangler expression",
	},
	{
		re: /\\u(?:\{[0-9a-fA-F]+\}|[0-9a-fA-F]{4})|\\x[0-9a-fA-F]{2}/,
		reason: "Unicode/hex escape sequences are disallowed in Data Wrangler expressions",
	},
	{
		re: /["'`]\s*\+\s*["'`]|\[["'`](?:cons|pro|eva|glo|req|buf|imp)|`[^`]*\$\{[^}]*\}`/i,
		reason:
			"Dynamic property obfuscation is disallowed in Data Wrangler; use simple property access",
	},
];

/**
 * Execute `transformCode` inside an isolated Blob Web Worker with all network
 * and storage globals stripped and a hard timeout (`worker.terminate()`).
 */
export async function runWorkerSandboxedTransform(
	code: string,
	items: unknown[],
	raw: unknown,
	timeoutMs = 800,
): Promise<{ ok: boolean; output?: unknown[]; error?: string }> {
	const trimmed = code.trim();
	if (!trimmed) return { ok: true, output: items };
	if (trimmed.length > 3000) {
		return {
			ok: false,
			error: "transformCode exceeds 3000 character safety limit",
		};
	}
	for (const rule of UNSAFE_TRANSFORM_PATTERNS) {
		if (rule.re.test(trimmed)) {
			return { ok: false, error: rule.reason };
		}
	}
	if (typeof Worker === "undefined" || typeof Blob === "undefined") {
		return {
			ok: false,
			error:
				"Isolated Web Worker sandbox unavailable; use declarative extractPath, fieldMapJson, and filterExpr.",
		};
	}

	const body = /\breturn\b/.test(trimmed) ? trimmed : `return (${trimmed});`;
	const workerSrc = `
		"use strict";
		for (const k of ["fetch","XMLHttpRequest","WebSocket","EventSource","importScripts","BroadcastChannel","caches","indexedDB"]) {
			try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch {}
		}
		self.onmessage = function(ev) {
			try {
				const { items, raw } = ev.data;
				const fn = new Function("items", "raw", ${JSON.stringify(`"use strict";\n${body}`)});
				const res = fn(items, raw);
				const out = Array.isArray(res) ? res.slice(0, 50) : (res !== null && res !== undefined ? [res] : []);
				self.postMessage({ ok: true, output: out });
			} catch (err) {
				self.postMessage({ ok: false, error: err && err.message ? String(err.message) : "Transform error" });
			}
		};
	`;
	const blobUrl = URL.createObjectURL(
		new Blob([workerSrc], { type: "application/javascript" }),
	);
	return new Promise((resolve) => {
		const worker = new Worker(blobUrl);
		let settled = false;
		const finish = (res: { ok: boolean; output?: unknown[]; error?: string }) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			worker.terminate();
			URL.revokeObjectURL(blobUrl);
			resolve(res);
		};
		const timer = setTimeout(() => {
			finish({ ok: false, error: `transformCode timed out after ${timeoutMs}ms` });
		}, timeoutMs);
		worker.onmessage = (ev) => finish(ev.data);
		worker.onerror = (ev) =>
			finish({ ok: false, error: ev.message || "Worker transform error" });
		worker.postMessage({ items: items.slice(0, 50), raw });
	});
}

export function runSandboxedTransform(
	code: string,
	items: unknown[],
	raw: unknown,
): { ok: boolean; output?: unknown[]; error?: string } {
	const trimmed = code.trim();
	if (!trimmed) return { ok: true, output: items };
	if (trimmed.length > 3000) {
		return {
			ok: false,
			error: "transformCode exceeds 3000 character safety limit",
		};
	}
	// Never execute untrusted arbitrary JS inside the Node.js server process!
	// (Prompt-injected web pages could otherwise reach os_test_transform -> RCE.)
	const isNodeServer =
		typeof window === "undefined" &&
		typeof process !== "undefined" &&
		Boolean(process.versions?.node);
	if (
		isNodeServer &&
		process.env.OBSERVATORY_ALLOW_UNSAFE_TRANSFORM !== "1"
	) {
		return {
			ok: false,
			error:
				"Server-side transformCode execution is disabled for security; use declarative extractPath, fieldMapJson, and filterExpr instead.",
		};
	}
	for (const rule of UNSAFE_TRANSFORM_PATTERNS) {
		if (rule.re.test(trimmed)) {
			return { ok: false, error: rule.reason };
		}
	}
	try {
		const cappedItems = items.slice(0, 50);
		const body = /\breturn\b/.test(trimmed) ? trimmed : `return (${trimmed});`;
		const fn = new Function(
			"items",
			"raw",
			"window",
			"document",
			"fetch",
			"globalThis",
			"global",
			"process",
			"Buffer",
			"require",
			"module",
			"exports",
			"setTimeout",
			"setInterval",
			"setImmediate",
			"queueMicrotask",
			"localStorage",
			"sessionStorage",
			"WebSocket",
			"XMLHttpRequest",
			`"use strict";\n${body}`,
		);
		const res = fn(
			cappedItems,
			raw,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
		);
		if (Array.isArray(res)) return { ok: true, output: res.slice(0, 50) };
		if (res !== null && res !== undefined) return { ok: true, output: [res] };
		return { ok: true, output: [] };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Transform error",
		};
	}
}

/**
 * Pure single-source-of-truth Data Wrangler evaluator shared by BOTH the live
 * `GraphPipelineEngine` AND the agent's `os_test_transform` dry-run debugger!
 */
export function evaluateDataTransformPure(params: {
	rawPayload: unknown;
	spec: TransformSpec;
	nodeId?: string;
	nodeLabel?: string;
	defaultSource?: string;
}): TransformEvalResult {
	const nodeId = params.nodeId ?? "test-wrangler";
	const nodeLabel = params.nodeLabel ?? "Data Wrangler";
	const defaultSource = params.defaultSource ?? nodeLabel;

	const parsedMap = parseFieldMapStrict(params.spec.fieldMapJson);
	const rawKeys = extractSampleFieldPaths(params.rawPayload, 3, 20);

	if (parsedMap.error) {
		return {
			ok: false,
			inputCount: 0,
			outputCount: 0,
			geoReadyCount: 0,
			records: [],
			upstreamSampleKeys: rawKeys,
			error: parsedMap.error,
			hint: 'Pass a valid JSON object string for fieldMapJson, e.g. \'{"title":"name","summary":"description"}\'.',
		};
	}

	const autoItems = extractArrayFromPayload(params.rawPayload);
	let items = extractArrayFromPayload(
		params.rawPayload,
		params.spec.extractPath,
	);
	const itemKeys =
		items.length > 0
			? extractSampleFieldPaths(items[0], 3, 20)
			: autoItems.length > 0
				? extractSampleFieldPaths(autoItems[0], 3, 20)
				: rawKeys;
	const inputCount = items.length;

	if (params.spec.filterExpr?.trim()) {
		items = items.filter((it) =>
			matchesFilterExpr(it, params.spec.filterExpr ?? ""),
		);
	}

	if (params.spec.transformCode?.trim()) {
		const res = runSandboxedTransform(
			params.spec.transformCode,
			items,
			params.rawPayload,
		);
		if (!res.ok) {
			return {
				ok: false,
				inputCount,
				outputCount: 0,
				geoReadyCount: 0,
				records: [],
				upstreamSampleKeys: itemKeys,
				error: res.error,
				hint: "Fix the JS syntax or replace disallowed loops with pure array .map()/.filter()/.slice().",
			};
		}
		items = res.output ?? [];
	}

	const records: WorldIntelItem[] = [];
	items.slice(0, 40).forEach((it, idx) => {
		const rec = normalizeRecord(
			it,
			idx,
			nodeId,
			nodeLabel,
			parsedMap.fieldMap,
			defaultSource,
		);
		if (rec) records.push(rec);
	});

	const geoReadyCount = records.filter(
		(r) => r.lat !== undefined && r.lng !== undefined,
	).length;

	let hint: string | undefined;
	if (records.length === 0) {
		if (inputCount === 0 && autoItems.length > 0 && params.spec.extractPath) {
			hint = `extractPath '${params.spec.extractPath}' matched 0 items, whereas auto-extraction found ${autoItems.length} items. Top keys: [${rawKeys.slice(0, 10).join(", ")}].`;
		} else if (inputCount > 0 && items.length === 0 && params.spec.filterExpr) {
			hint = `filterExpr '${params.spec.filterExpr}' filtered out all ${inputCount} items. Loosen or clear filterExpr.`;
		} else if (items.length > 0) {
			hint = `Extracted ${items.length} items but none had a non-empty 'title'. Map 'title' in fieldMapJson using one of: [${itemKeys.slice(0, 12).join(", ")}].`;
		}
	}

	return {
		ok: records.length > 0,
		inputCount,
		outputCount: records.length,
		geoReadyCount,
		records,
		upstreamSampleKeys: itemKeys,
		error:
			records.length === 0
				? (hint ?? "Transform yielded 0 structured records")
				: undefined,
		hint,
	};
}

/**
 * Browser-safe async Data Wrangler evaluator: when `transformCode` is present
 * and Web Workers are available, runs user/agent JS inside the isolated Blob
 * Web Worker (`runWorkerSandboxedTransform`) with hard `worker.terminate()`
 * timeout so heavy/recursive code can never freeze the UI thread.
 */
export async function evaluateDataTransformAsync(params: {
	rawPayload: unknown;
	spec: TransformSpec;
	nodeId: string;
	nodeLabel: string;
	defaultSource: string;
}): Promise<TransformEvalResult> {
	const code = params.spec.transformCode?.trim();
	if (code && typeof Worker !== "undefined" && typeof Blob !== "undefined") {
		const rawExtracted = extractArrayFromPayload(
			params.rawPayload,
			params.spec.extractPath,
		);
		// Match evaluateDataTransformPure order: extractPath -> filterExpr -> transformCode -> normalizeRecord
		const filter = params.spec.filterExpr?.trim();
		const pre = filter
			? rawExtracted.filter((it) => matchesFilterExpr(it, filter))
			: rawExtracted;
		const workerRes = await runWorkerSandboxedTransform(
			code,
			pre,
			params.rawPayload,
			800,
		);
		if (!workerRes.ok) {
			return {
				ok: false,
				inputCount: rawExtracted.length,
				outputCount: 0,
				geoReadyCount: 0,
				records: [],
				upstreamSampleKeys: [],
				error: workerRes.error ?? "Worker transform failed",
			};
		}
		return evaluateDataTransformPure({
			rawPayload: workerRes.output ?? [],
			spec: {
				...params.spec,
				extractPath: undefined,
				filterExpr: undefined,
				transformCode: undefined,
			},
			nodeId: params.nodeId,
			nodeLabel: params.nodeLabel,
			defaultSource: params.defaultSource,
		});
	}
	return evaluateDataTransformPure(params);
}
