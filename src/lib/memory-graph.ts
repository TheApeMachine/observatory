import type {
	CuriosityThread,
	OsMemoryEntry,
	ThreadLifecycle,
} from "./graph-ir";

/**
 * Hybrid Semantic + Graph Memory Engine (Pillar 3).
 *
 * Uses provider embeddings when available (`entry.embedding`), seamlessly falling
 * back to zero-dependency local TF-IDF / BM25 cosine similarity + tag/link graph
 * boosts so recall always works 100% locally.
 */

const STOP_WORDS = new Set([
	"the", "and", "for", "that", "this", "with", "from", "your", "are", "was",
	"were", "have", "has", "had", "not", "but", "can", "will", "about", "into",
	"over", "under", "then", "than", "when", "what", "which", "who", "how", "why",
	"all", "any", "one", "two", "out", "use", "using", "via", "also", "just",
]);

export function tokenizeMemoryText(text: string): string[] {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9_]+/g, " ")
		.split(/\s+/)
		.filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function cosineSimilarity(a: number[], b: number[]): number {
	const len = Math.min(a.length, b.length);
	if (len === 0) return 0;
	let dot = 0;
	let magA = 0;
	let magB = 0;
	for (let i = 0; i < len; i++) {
		dot += a[i] * b[i];
		magA += a[i] * a[i];
		magB += b[i] * b[i];
	}
	const denom = Math.sqrt(magA) * Math.sqrt(magB);
	return denom > 0 ? dot / denom : 0;
}

function entryText(m: OsMemoryEntry): string {
	return `${m.key.replace(/_/g, " ")} ${m.value} ${(m.tags ?? []).join(" ")} ${m.category}`;
}

function buildIdfMap(entries: OsMemoryEntry[]): Map<string, number> {
	const df = new Map<string, number>();
	for (const m of entries) {
		const uniq = new Set(tokenizeMemoryText(entryText(m)));
		for (const tok of uniq) {
			df.set(tok, (df.get(tok) ?? 0) + 1);
		}
	}
	const n = Math.max(1, entries.length);
	const idf = new Map<string, number>();
	for (const [tok, count] of df) {
		idf.set(tok, Math.log((n + 1) / (count + 1)) + 1);
	}
	return idf;
}

function tfIdfScore(
	queryTokens: string[],
	docTokens: string[],
	idf: Map<string, number>,
): number {
	if (queryTokens.length === 0 || docTokens.length === 0) return 0;
	const tf = new Map<string, number>();
	for (const tok of docTokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
	const k1 = 1.2;
	const b = 0.75;
	const avgLen = 18;
	let score = 0;
	let norm = 0;
	for (const qt of queryTokens) {
		const w = idf.get(qt) ?? 1.0;
		norm += w;
		const f = tf.get(qt) ?? 0;
		if (f > 0) {
			score += w * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (docTokens.length / avgLen))));
		}
	}
	return norm > 0 ? Math.min(1, score / (norm * 1.1)) : 0;
}

export interface ScoredMemory {
	entry: OsMemoryEntry;
	score: number;
	method: "embedding+bm25" | "bm25";
}

export function retrieveHybridMemories(
	entries: OsMemoryEntry[],
	query: string,
	opts?: { queryEmbedding?: number[] | null; limit?: number; minScore?: number },
): ScoredMemory[] {
	if (entries.length === 0) return [];
	const limit = opts?.limit ?? 6;
	const minScore = opts?.minScore ?? 0.14;
	const qTokens = tokenizeMemoryText(query);
	const qLow = query.toLowerCase();
	const idf = buildIdfMap(entries);

	const scored: ScoredMemory[] = entries.map((m) => {
		const dTokens = tokenizeMemoryText(entryText(m));
		let lexical = tfIdfScore(qTokens, dTokens, idf);
		// Exact key / phrase bonus
		if (
			m.key.length >= 3 &&
			(qLow.includes(m.key.toLowerCase()) ||
				qLow.includes(m.key.replace(/_/g, " ").toLowerCase()))
		) {
			lexical = Math.max(lexical, 0.78);
		}
		const embSim =
			opts?.queryEmbedding && m.embedding && m.embedding.length > 0
				? Math.max(0, cosineSimilarity(opts.queryEmbedding, m.embedding))
				: null;
		const importanceBoost = (m.importance ?? 0.5) * 0.1;
		const hitBoost = Math.min(0.08, (m.hitCount ?? 0) * 0.01);
		const combined =
			embSim !== null
				? embSim * 0.62 + lexical * 0.3 + importanceBoost + hitBoost
				: lexical * 0.88 + importanceBoost + hitBoost;

		return {
			entry: m,
			score: Math.min(1, combined),
			method: embSim !== null ? "embedding+bm25" : "bm25",
		};
	});

	return scored
		.filter((s) => s.score >= minScore)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}

/** Pairwise similarity between two memories (for semantic constellation threads in Memory Sky). */
export function memoryPairSimilarity(a: OsMemoryEntry, b: OsMemoryEntry): number {
	if (a.links?.includes(b.id) || b.links?.includes(a.id)) return 1.0;
	if (a.embedding && b.embedding && a.embedding.length > 0 && b.embedding.length > 0) {
		return Math.max(0, cosineSimilarity(a.embedding, b.embedding));
	}
	const ta = new Set(tokenizeMemoryText(entryText(a)));
	const tb = new Set(tokenizeMemoryText(entryText(b)));
	if (ta.size === 0 || tb.size === 0) return 0;
	let inter = 0;
	for (const x of ta) {
		if (tb.has(x)) inter++;
	}
	const union = ta.size + tb.size - inter;
	let sim = union > 0 ? inter / union : 0;
	if (a.category === b.category) sim += 0.14;
	return Math.min(1, sim);
}

export interface MemoryConstellationEdge {
	fromId: string;
	toId: string;
	strength: number;
	explicit: boolean;
}

export function buildMemoryConstellationEdges(
	entries: OsMemoryEntry[],
	threshold = 0.24,
): MemoryConstellationEdge[] {
	const edges: MemoryConstellationEdge[] = [];
	const seen = new Set<string>();
	for (let i = 0; i < entries.length; i++) {
		const a = entries[i];
		for (let j = i + 1; j < entries.length; j++) {
			const b = entries[j];
			const key = `${a.id}|${b.id}`;
			if (seen.has(key)) continue;
			const explicit = Boolean(a.links?.includes(b.id) || b.links?.includes(a.id));
			const sim = memoryPairSimilarity(a, b);
			if (explicit || sim >= threshold) {
				seen.add(key);
				edges.push({ fromId: a.id, toId: b.id, strength: sim, explicit });
			}
		}
	}
	return edges.sort((x, y) => y.strength - x.strength).slice(0, 48);
}

export function inferMemoryTags(entry: Pick<OsMemoryEntry, "key" | "value" | "category">): string[] {
	const toks = tokenizeMemoryText(`${entry.key} ${entry.value}`);
	const freq = new Map<string, number>();
	for (const t of toks) freq.set(t, (freq.get(t) ?? 0) + 1);
	return [
		entry.category,
		...[...freq.entries()]
			.sort((a, b) => b[1] - a[1])
			.slice(0, 3)
			.map(([t]) => t),
	].filter((v, i, arr) => arr.indexOf(v) === i);
}

/** Match live Curiosity Threads against a spoken or typed query for cross-day recall. */
export function matchCuriosityThreads(
	threads: CuriosityThread[],
	query: string,
	limit = 4,
): Array<{ thread: CuriosityThread; score: number }> {
	if (threads.length === 0 || !query.trim()) return [];
	const qToks = new Set(tokenizeMemoryText(query));
	if (qToks.size === 0) return [];
	const scored = threads.map((th) => {
		const tToks = new Set(
			tokenizeMemoryText(`${th.title} ${th.summary} ${th.tags.join(" ")} ${th.nextQuestion ?? ""}`),
		);
		let inter = 0;
		for (const tok of qToks) {
			if (tToks.has(tok)) inter++;
		}
		const union = qToks.size + tToks.size - inter;
		let score = union > 0 ? inter / union : 0;
		if (th.lifecycle === "active" || th.lifecycle === "waiting_on_you") score += 0.08;
		return { thread: th, score: Math.min(1, score) };
	});
	return scored
		.filter((s) => s.score >= 0.14)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}

/** Pick the highest-priority open Curiosity Thread for Idle Mind / Dream Mode to advance. */
export function pickPriorityThreadForIdle(
	threads: CuriosityThread[],
): CuriosityThread | null {
	const candidates = threads.filter(
		(t) => t.lifecycle === "spark" || t.lifecycle === "exploring" || t.lifecycle === "active",
	);
	if (candidates.length === 0) return null;
	const rank: Record<ThreadLifecycle, number> = {
		exploring: 3,
		spark: 2,
		active: 1,
		waiting_on_you: 0,
		dormant: 0,
	};
	return [...candidates].sort((a, b) => {
		const dr = rank[b.lifecycle] - rank[a.lifecycle];
		if (dr !== 0) return dr;
		return b.lastTouchedAt - a.lastTouchedAt;
	})[0] ?? null;
}

export function createCuriosityThread(input: {
	title: string;
	summary: string;
	lifecycle?: ThreadLifecycle;
	tags?: string[];
	memoryIds?: string[];
	shardIds?: string[];
	nextQuestion?: string;
}): CuriosityThread {
	const now = Date.now();
	const inferred = tokenizeMemoryText(`${input.title} ${input.summary}`).slice(0, 4);
	return {
		id: `thread-${now}-${Math.random().toString(36).slice(2, 6)}`,
		title: input.title.trim().slice(0, 80),
		summary: input.summary.trim().slice(0, 280),
		lifecycle: input.lifecycle ?? "spark",
		tags: Array.from(new Set([...(input.tags ?? []), ...inferred])).slice(0, 6),
		memoryIds: input.memoryIds ?? [],
		shardIds: input.shardIds ?? [],
		nextQuestion: input.nextQuestion,
		createdAt: now,
		lastTouchedAt: now,
	};
}
