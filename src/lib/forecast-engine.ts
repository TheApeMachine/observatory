/**
 * Autonomous Indications & Warnings (I&W) / Superforecasting Engine.
 *
 * Scientific guardrails against apophenia & unfalsifiable horoscopes:
 *  - Strict [0.01, 0.99] probability clamping + conservative log-odds updates
 *  - Source-cluster deduplication so syndicated copies count as 1 independent signal
 *  - Brier Score & Brier Skill Score (BSS) calibration against explicit base rates
 *  - Prediction-market control-group lead/lag tracking
 *  - Holodeck 3-branch scenario generator & sandboxed Forecast Ledger HTML renderer
 */

import type {
	EpistemicClaim,
	ForecastCalibrationStats,
	ForecastDomain,
	ForecastEvidence,
	ForecastHorizon,
	ForecastHypothesis,
	HolodeckSimulation,
	MarketBenchmarkSnapshot,
} from "./graph-ir";

export const MAX_ACTIVE_HYPOTHESES = 10;
export const TARGET_ACTIVE_HYPOTHESES = 6;
export const SIGNIFICANT_SHIFT_THRESHOLD = 0.15;
export const SIGNIFICANT_MIN_DOMAINS = 2;

const VALID_DOMAINS = new Set<ForecastDomain>([
	"geophysical",
	"space",
	"weather",
	"logistics",
	"cyber",
	"science",
	"economic",
	"regulatory",
	"geopolitical",
	"market",
	"osint",
]);

const VALID_HORIZONS = new Set<ForecastHorizon>(["24-72h", "1-2w", "30d"]);

export function clampProbability(p: number): number {
	if (!Number.isFinite(p)) return 0.5;
	return Number(Math.max(0.01, Math.min(0.99, p)).toFixed(4));
}

export function normalizeDomain(raw?: string): ForecastDomain {
	const clean = String(raw ?? "osint").trim().toLowerCase() as ForecastDomain;
	return VALID_DOMAINS.has(clean) ? clean : "osint";
}

export function normalizeHorizon(raw?: string): ForecastHorizon {
	const clean = String(raw ?? "1-2w").trim().toLowerCase() as ForecastHorizon;
	return VALID_HORIZONS.has(clean) ? clean : "1-2w";
}

export function probToLogOdds(p: number): number {
	const c = clampProbability(p);
	return Math.log(c / (1 - c));
}

export function logOddsToProb(logOdds: number): number {
	const clamped = Math.max(-4.6, Math.min(4.6, logOdds));
	return clampProbability(1 / (1 + Math.exp(-clamped)));
}

/**
 * Enforces conservative Bayesian log-odds steps so a single rumor or LLM overreaction
 * cannot swing a hypothesis wildly from 0.10 -> 0.90 in one step.
 */
export function applyConservativeBayesianUpdate(
	currentP: number,
	proposedP: number,
	options?: {
		independentDomainsCount?: number;
		hasWardenReview?: boolean;
		maxStepLogOdds?: number;
	},
): { nextP: number; delta: number; capped: boolean } {
	const cur = clampProbability(currentP);
	const target = clampProbability(proposedP);
	const curLo = probToLogOdds(cur);
	const targetLo = probToLogOdds(target);
	const rawStep = targetLo - curLo;

	const domains = Math.max(0, options?.independentDomainsCount ?? 0);
	const baseCap =
		options?.maxStepLogOdds ??
		(domains >= 3
			? 1.15
			: domains >= 2
				? 0.85
				: options?.hasWardenReview
					? 0.65
					: 0.45);

	const capped = Math.abs(rawStep) > baseCap;
	const appliedStep = capped ? Math.sign(rawStep) * baseCap : rawStep;
	const nextP = logOddsToProb(curLo + appliedStep);
	return {
		nextP,
		delta: Number((nextP - cur).toFixed(4)),
		capped,
	};
}

/**
 * Normalizes a source cluster ID so 5 RSS feeds syndicating the same wire story
 * collapse to 1 independent signal.
 */
export function normalizeClusterId(
	explicitClusterId?: string,
	sourceUrl?: string,
	summary?: string,
): string {
	if (explicitClusterId && explicitClusterId.trim()) {
		return explicitClusterId
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9:_-]+/g, "-")
			.slice(0, 64);
	}
	if (sourceUrl && sourceUrl.trim()) {
		try {
			const u = new URL(sourceUrl.trim());
			const host = u.hostname.replace(/^www\./, "").toLowerCase();
			const slug = u.pathname
				.replace(/\/+$/, "")
				.split("/")
				.filter(Boolean)
				.slice(-2)
				.join("-");
			return `${host}:${slug || "root"}`.slice(0, 64);
		} catch {
			// Fall through to summary hash
		}
	}
	const norm = String(summary ?? "signal")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim()
		.split(" ")
		.filter((w) => w.length > 3)
		.slice(0, 5)
		.join("-");
	return `cluster:${norm || "unknown"}`.slice(0, 64);
}

export function recomputeIndependenceMetrics(evidence: ForecastEvidence[]): {
	independentSourceCount: number;
	independentDomains: ForecastDomain[];
	supportingClusters: number;
	contradictingClusters: number;
} {
	const allClusters = new Set<string>();
	const supportClusters = new Set<string>();
	const contraClusters = new Set<string>();
	const domains = new Set<ForecastDomain>();

	for (const ev of evidence) {
		const cid = normalizeClusterId(ev.sourceClusterId, ev.sourceUrl, ev.summary);
		allClusters.add(cid);
		domains.add(normalizeDomain(ev.domain));
		if (ev.direction === "contradicting") contraClusters.add(cid);
		else supportClusters.add(cid);
	}

	return {
		independentSourceCount: allClusters.size,
		independentDomains: [...domains],
		supportingClusters: supportClusters.size,
		contradictingClusters: contraClusters.size,
	};
}

export function computeBrierScore(p: number, outcome: 0 | 1): number {
	const c = clampProbability(p);
	return Number(((c - outcome) ** 2).toFixed(4));
}

export function computeCalibrationStats(
	forecasts: ForecastHypothesis[],
): ForecastCalibrationStats {
	const active = forecasts.filter((f) => f.status === "active");
	const resolved = forecasts.filter(
		(f) => f.status === "resolved" && (f.outcome === 0 || f.outcome === 1),
	);

	// Prediction-market lead/lag control group check across ALL hypotheses (active + resolved)
	// with >=2 snapshots so signal lead/lag is measured within 24-72h before expiry.
	let marketLeadWins = 0;
	let marketLeadTotal = 0;
	for (const f of forecasts) {
		const snaps = f.marketBenchmarks ?? [];
		if (snaps.length < 2) continue;
		const first = snaps[0];
		const last = snaps[snaps.length - 1];
		const initialGap = first.observatoryP - first.p;
		const marketMove = last.p - first.p;
		if (Math.abs(initialGap) >= 0.05 && Math.abs(marketMove) >= 0.02) {
			marketLeadTotal += 1;
			if (Math.sign(marketMove) === Math.sign(initialGap)) {
				marketLeadWins += 1;
			}
		}
	}

	if (resolved.length === 0) {
		return {
			resolvedCount: 0,
			activeCount: active.length,
			meanBrier: null,
			meanBaseRateBrier: null,
			brierSkillScore: null,
			wellCalibratedCount: 0,
			overconfidentCount: 0,
			marketLeadWins,
			marketLeadTotal,
		};
	}

	let sumBrier = 0;
	let sumBaseBrier = 0;
	let wellCalibrated = 0;
	let overconfident = 0;

	for (const f of resolved) {
		const out = f.outcome as 0 | 1;
		const b = f.brierScore ?? computeBrierScore(f.probability, out);
		const bb = f.baseRateBrier ?? computeBrierScore(f.baseRate, out);
		sumBrier += b;
		sumBaseBrier += bb;
		if (b < 0.15) wellCalibrated += 1;
		if (b >= 0.25) overconfident += 1;
	}

	const meanBrier = Number((sumBrier / resolved.length).toFixed(4));
	const meanBaseRateBrier = Number((sumBaseBrier / resolved.length).toFixed(4));
	const brierSkillScore =
		meanBaseRateBrier > 0.0001
			? Number((1 - meanBrier / meanBaseRateBrier).toFixed(4))
			: null;

	return {
		resolvedCount: resolved.length,
		activeCount: active.length,
		meanBrier,
		meanBaseRateBrier,
		brierSkillScore,
		wellCalibratedCount: wellCalibrated,
		overconfidentCount: overconfident,
		marketLeadWins,
		marketLeadTotal,
	};
}

export function detectSignificantShift(
	prevP: number,
	nextP: number,
	independentDomains: ForecastDomain[],
): { triggered: boolean; delta: number; domainsCount: number } {
	const delta = Number((nextP - prevP).toFixed(4));
	const domainsCount = independentDomains.length;
	const triggered =
		Math.abs(delta) >= SIGNIFICANT_SHIFT_THRESHOLD &&
		domainsCount >= SIGNIFICANT_MIN_DOMAINS;
	return { triggered, delta, domainsCount };
}

export function findDueForecasts(
	forecasts: ForecastHypothesis[],
	now = Date.now(),
): ForecastHypothesis[] {
	return forecasts.filter(
		(f) => f.status === "active" && Number.isFinite(f.resolvesAt) && f.resolvesAt <= now,
	);
}

export function createForecastHypothesis(params: {
	id?: string;
	question: string;
	horizon?: ForecastHorizon;
	baseRate: number;
	probability?: number;
	resolvesAt: number;
	resolutionUrl?: string;
	resolutionRule: string;
	falsificationTrigger?: string;
	wardenCounterCase?: string;
	missingSignals?: string[];
	evidence?: ForecastEvidence[];
	marketBenchmarks?: MarketBenchmarkSnapshot[];
	region?: { label: string; lat: number; lng: number };
	agentLabel?: string;
	reason?: string;
}): ForecastHypothesis {
	const now = Date.now();
	const baseRate = clampProbability(params.baseRate);
	const initialP = clampProbability(params.probability ?? baseRate);
	const evidence = (params.evidence ?? []).map((e) => ({
		...e,
		domain: normalizeDomain(e.domain),
		sourceClusterId: normalizeClusterId(e.sourceClusterId, e.sourceUrl, e.summary),
	}));
	const metrics = recomputeIndependenceMetrics(evidence);
	return {
		id: params.id?.trim() || `fc-${now}-${Math.random().toString(36).slice(2, 6)}`,
		question: params.question.trim(),
		horizon: normalizeHorizon(params.horizon),
		status: "active",
		baseRate,
		probability: initialP,
		probabilityHistory: [
			{
				p: initialP,
				delta: Number((initialP - baseRate).toFixed(4)),
				at: now,
				reason: params.reason?.trim() || "Initial base-rate anchored forecast",
				agentLabel: params.agentLabel ?? "Observatory OS",
				wardenCritique: params.wardenCounterCase,
				marketBenchmarkP: params.marketBenchmarks?.[0]?.p,
			},
		],
		createdAt: now,
		updatedAt: now,
		resolvesAt: params.resolvesAt,
		resolutionUrl: params.resolutionUrl?.trim() || undefined,
		resolutionRule: params.resolutionRule.trim(),
		falsificationTrigger: params.falsificationTrigger?.trim() || undefined,
		wardenCounterCase: params.wardenCounterCase?.trim() || undefined,
		missingSignals: (params.missingSignals ?? [])
			.map((s) => s.trim())
			.filter(Boolean)
			.slice(0, 6),
		evidence,
		independentSourceCount: metrics.independentSourceCount,
		independentDomains: metrics.independentDomains,
		marketBenchmarks: params.marketBenchmarks,
		region: params.region,
	};
}

export function resolveForecastHypothesis(
	hypothesis: ForecastHypothesis,
	outcome: 0 | 1,
	postMortem: string,
	now = Date.now(),
): ForecastHypothesis {
	const brierScore = computeBrierScore(hypothesis.probability, outcome);
	const baseRateBrier = computeBrierScore(hypothesis.baseRate, outcome);
	return {
		...hypothesis,
		status: "resolved",
		outcome,
		resolvedAt: now,
		updatedAt: now,
		brierScore,
		baseRateBrier,
		postMortem: postMortem.trim(),
	};
}

/**
 * Generates a 3-branch Holodeck Simulation (Baseline / Escalation / Tail Risk)
 * directly from an active ForecastHypothesis so the upper 3D space splits into
 * weighted parallel near-term futures.
 */
export function buildForecastHolodeck(
	f: ForecastHypothesis,
): HolodeckSimulation {
	const pPct = Math.round(f.probability * 100);
	const basePct = Math.round(f.baseRate * 100);
	const noPct = 100 - pPct;
	const shift = f.probability - f.baseRate;
	const supporting = f.evidence.filter((e) => e.direction === "supporting");
	const contradicting = f.evidence.filter((e) => e.direction === "contradicting");

	return {
		id: `holo-fc-${f.id}`,
		question: `${f.question} (P=${pPct}% vs base ${basePct}%)`,
		active: true,
		variables: {
			probability: `${pPct}%`,
			baseRate: `${basePct}%`,
			independentSources: String(f.independentSourceCount),
			domains: f.independentDomains.join(", ") || "none",
			horizon: f.horizon,
		},
		timelines: [
			{
				id: `${f.id}-baseline`,
				name: `Baseline (${pPct >= 50 ? "Event Occurs" : "Status Quo"} · ${Math.max(pPct, noPct)}%)`,
				kind: "baseline",
				summary: `Current consensus estimate P=${pPct}% (${shift >= 0 ? "+" : ""}${Math.round(shift * 100)}pp vs base rate).`,
				stressScore: Math.min(1, Math.abs(shift) * 1.4),
				nodes: [
					{
						label: `Base Rate ${basePct}%`,
						status: "ok",
						note: `Historical prior base rate (${basePct}%)`,
					},
					{
						label: `${f.independentSourceCount} Indep. Sources`,
						status: f.independentSourceCount >= 2 ? "ok" : "warn",
						note: `${f.independentSourceCount} deduplicated source clusters`,
					},
					{
						label: `${f.independentDomains.length} Signal Domains`,
						status: f.independentDomains.length >= 2 ? "ok" : "warn",
						note: f.independentDomains.join(", ") || "single domain",
					},
				],
			},
			{
				id: `${f.id}-escalation`,
				name: `Escalation / YES Branch (${pPct}%)`,
				kind: "optimistic",
				summary:
					supporting[0]?.summary ??
					`Confirmation signals align with resolution rule: ${f.resolutionRule}`,
				stressScore: clampProbability(f.probability),
				nodes: [
					...supporting.slice(0, 2).map((ev) => ({
						label: `${ev.domain}: ${ev.sourceName}`.slice(0, 32),
						status: (f.probability >= 0.65 ? "warn" : "ok") as "ok" | "warn" | "crit",
						note: ev.summary.slice(0, 80),
					})),
					{
						label: `Resolves ${new Date(f.resolvesAt).toISOString().slice(0, 10)}`,
						status: f.probability >= 0.7 ? "crit" : "warn",
						note: f.resolutionRule.slice(0, 80),
					},
				],
			},
			{
				id: `${f.id}-tail`,
				name: `Falsification / Warden Tail Risk (${noPct}%)`,
				kind: "adversarial",
				summary:
					f.wardenCounterCase ||
					f.falsificationTrigger ||
					contradicting[0]?.summary ||
					"Warden counter-case: base-rate reversion or circular reporting.",
				stressScore: Math.min(
					1,
					0.35 + contradicting.length * 0.2 + (f.missingSignals?.length ?? 0) * 0.12,
				),
				nodes: [
					{
						label: f.falsificationTrigger
							? f.falsificationTrigger.slice(0, 32)
							: "Falsification Trigger",
						status: contradicting.length > 0 ? "crit" : "warn",
						note: f.falsificationTrigger ?? "Observable signal that drops P < 15%",
					},
					{
						label: `${f.missingSignals?.length ?? 0} Blind Spots`,
						status: (f.missingSignals?.length ?? 0) > 0 ? "warn" : "ok",
						note: (f.missingSignals ?? []).join("; ").slice(0, 80) || "No open blind spots",
					},
					{
						label: `${contradicting.length} Contradictions`,
						status: contradicting.length > 0 ? "crit" : "ok",
						note: contradicting[0]?.summary.slice(0, 80) ?? "No contradicting signals logged",
					},
				],
			},
		],
		updatedAt: Date.now(),
	};
}

/**
 * Generates EpistemicClaims (hollow unknown pedestals for missingSignals +
 * amber friction arcs for contradicting evidence) linked to active forecasts.
 */
export function deriveForecastEpistemicClaims(
	forecasts: ForecastHypothesis[],
): EpistemicClaim[] {
	const out: EpistemicClaim[] = [];
	const active = forecasts.filter((f) => f.status === "active").slice(0, MAX_ACTIVE_HYPOTHESES);

	for (const f of active) {
		const claimId = `fc-claim-${f.id}`;
		const hasContra = f.evidence.some((e) => e.direction === "contradicting");
		const contraIds: string[] = [];

		for (const ev of f.evidence.filter((e) => e.direction === "contradicting").slice(0, 2)) {
			const cid = `fc-contra-${f.id}-${ev.id}`;
			contraIds.push(cid);
			out.push({
				id: cid,
				statement: `[${ev.domain}] ${ev.summary}`,
				source: ev.sourceName,
				confidence: 0.72,
				status: "contested",
				contradictsIds: [claimId],
				hypothesisId: f.id,
				createdAt: ev.observedAt,
				updatedAt: ev.observedAt,
			});
		}

		out.push({
			id: claimId,
			statement: `${f.question} (P=${Math.round(f.probability * 100)}% vs base ${Math.round(f.baseRate * 100)}%)`,
			source: `Forecast (${f.independentSourceCount} indep. sources)`,
			confidence: f.probability,
			status: hasContra ? "contested" : "verified",
			contradictsIds: contraIds.length > 0 ? contraIds : undefined,
			hypothesisId: f.id,
			createdAt: f.createdAt,
			updatedAt: f.updatedAt,
		});

		for (let i = 0; i < (f.missingSignals ?? []).length; i++) {
			const sig = f.missingSignals![i];
			out.push({
				id: `fc-unk-${f.id}-${i}`,
				statement: `Missing signal for "${f.question.slice(0, 48)}": ${sig}`,
				source: "Forecast Blind Spot",
				confidence: 0,
				status: "unknown",
				hypothesisId: f.id,
				createdAt: f.createdAt,
				updatedAt: f.updatedAt,
			});
		}
	}

	return out;
}

function escapeHtml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function renderSparklineSvg(
	history: ForecastHypothesis["probabilityHistory"],
	baseRate: number,
): string {
	const W = 136;
	const H = 36;
	const pts = history.length > 0 ? history : [{ p: baseRate, delta: 0, at: Date.now(), reason: "" }];
	const baseY = (H - 4) - baseRate * (H - 8);
	const coords = pts.map((pt, i) => {
		const x = pts.length === 1 ? W - 4 : 4 + (i / (pts.length - 1)) * (W - 8);
		const y = (H - 4) - pt.p * (H - 8);
		return `${x.toFixed(1)},${y.toFixed(1)}`;
	});
	const lastP = pts[pts.length - 1].p;
	const stroke = lastP >= baseRate + 0.1 ? "#34d399" : lastP <= baseRate - 0.1 ? "#f59e0b" : "#38bdf8";
	return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;overflow:visible">
		<line x1="2" y1="${baseY.toFixed(1)}" x2="${W - 2}" y2="${baseY.toFixed(1)}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="3 3" stroke-width="1"/>
		<polyline fill="none" stroke="${stroke}" stroke-width="2" points="${coords.join(" ")}"/>
	</svg>`;
}

/**
 * Renders the sandboxed Forecast Ledger HTML document for an Observatory `app-portal`.
 */
export function renderForecastLedgerHtml(
	forecasts: ForecastHypothesis[],
	stats = computeCalibrationStats(forecasts),
): string {
	const active = forecasts
		.filter((f) => f.status === "active")
		.sort((a, b) => Math.abs(b.probability - b.baseRate) - Math.abs(a.probability - a.baseRate));
	const resolved = forecasts
		.filter((f) => f.status === "resolved")
		.sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));

	const bssStr =
		stats.brierSkillScore !== null
			? `${stats.brierSkillScore >= 0 ? "+" : ""}${(stats.brierSkillScore * 100).toFixed(1)}%`
			: "—";
	const brierStr = stats.meanBrier !== null ? stats.meanBrier.toFixed(3) : "—";
	const leadStr =
		stats.marketLeadTotal > 0
			? `${stats.marketLeadWins}/${stats.marketLeadTotal}`
			: "—";

	const activeCards = active
		.map((f) => {
			const pPct = Math.round(f.probability * 100);
			const bPct = Math.round(f.baseRate * 100);
			const deltaPp = pPct - bPct;
			const dueStr = new Date(f.resolvesAt).toISOString().slice(0, 10);
			const latestMarket = f.marketBenchmarks?.[f.marketBenchmarks.length - 1];
			const marketBadge = latestMarket
				? `<span class="pill pill-mkt">${escapeHtml(latestMarket.source)} ${Math.round(latestMarket.p * 100)}%</span>`
				: "";
			const domainsHtml = f.independentDomains
				.map((d) => `<span class="pill">${escapeHtml(d)}</span>`)
				.join("");
			const evidenceHtml = f.evidence
				.slice(-4)
				.map(
					(e) =>
						`<li class="${e.direction === "contradicting" ? "contra" : "supp"}"><b>${e.direction === "contradicting" ? "−" : "+"} [${escapeHtml(e.domain)}]</b> ${escapeHtml(e.summary)} <span class="muted">(${escapeHtml(e.sourceName)})</span></li>`,
				)
				.join("");
			const wardenHtml = f.wardenCounterCase
				? `<div class="warden"><b>Warden Red-Team:</b> ${escapeHtml(f.wardenCounterCase)}</div>`
				: "";
			const missingHtml =
				f.missingSignals && f.missingSignals.length > 0
					? `<div class="missing"><b>Hollow Pedestals (Missing Signals):</b> ${f.missingSignals.map(escapeHtml).join(" · ")}</div>`
					: "";
			return `<article class="card">
				<div class="card-head">
					<div>
						<div class="meta-row">
							<span class="pill pill-h">${escapeHtml(f.horizon)}</span>
							<span class="muted">Resolves ${dueStr}</span>
							<span class="muted">· ${f.independentSourceCount} indep. sources</span>
							${marketBadge}
						</div>
						<h3>${escapeHtml(f.question)}</h3>
					</div>
					<div class="prob-box">
						<div class="prob-val">${pPct}%</div>
						<div class="prob-sub">base ${bPct}% (${deltaPp >= 0 ? "+" : ""}${deltaPp}pp)</div>
						${renderSparklineSvg(f.probabilityHistory, f.baseRate)}
					</div>
				</div>
				<div class="pills">${domainsHtml}<button type="button" class="holo-btn" data-fc-id="${escapeHtml(f.id)}">◰ Project in Holodeck</button></div>
				${evidenceHtml ? `<ul class="ev-list">${evidenceHtml}</ul>` : ""}
				${wardenHtml}
				${missingHtml}
			</article>`;
		})
		.join("");

	const resolvedRows = resolved
		.slice(0, 12)
		.map((f) => {
			const b = f.brierScore ?? computeBrierScore(f.probability, f.outcome ?? 0);
			const cls = b < 0.15 ? "good" : b >= 0.25 ? "warn" : "";
			return `<tr>
				<td>${escapeHtml(f.question)}</td>
				<td>${Math.round(f.probability * 100)}%</td>
				<td>${f.outcome === 1 ? "YES (1)" : "NO (0)"}</td>
				<td class="${cls}">${b.toFixed(3)}</td>
				<td class="muted">${escapeHtml(f.postMortem ?? "—")}</td>
			</tr>`;
		})
		.join("");

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Observatory Forecast Ledger</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background:#070d18; color:#e2e8f0; padding:20px; }
  header { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; border-bottom:1px solid rgba(148,163,184,0.2); padding-bottom:14px; margin-bottom:18px; }
  h1 { margin:0; font-size:20px; letter-spacing:0.04em; text-transform:uppercase; color:#f8fafc; }
  .subtitle { color:#94a3b8; font-size:12px; margin-top:4px; }
  .kpis { display:flex; gap:12px; flex-wrap:wrap; }
  .kpi { background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.25); border-radius:10px; padding:8px 12px; min-width:96px; }
  .kpi-label { font-size:10px; text-transform:uppercase; letter-spacing:0.08em; color:#94a3b8; }
  .kpi-val { font-size:18px; font-weight:700; color:#38bdf8; margin-top:2px; font-family:ui-monospace,monospace; }
  .kpi-val.good { color:#34d399; }
  .section-title { font-size:12px; text-transform:uppercase; letter-spacing:0.1em; color:#94a3b8; margin:18px 0 10px; }
  .card { background:rgba(15,23,42,0.72); border:1px solid rgba(148,163,184,0.2); border-radius:12px; padding:14px 16px; margin-bottom:12px; }
  .card-head { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
  h3 { margin:6px 0 4px; font-size:15px; line-height:1.35; color:#f8fafc; }
  .meta-row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:11px; }
  .prob-box { text-align:right; flex-shrink:0; }
  .prob-val { font-size:24px; font-weight:700; color:#34d399; font-family:ui-monospace,monospace; }
  .prob-sub { font-size:11px; color:#94a3b8; margin-bottom:4px; font-family:ui-monospace,monospace; }
  .pills { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
  .pill { font-size:10px; text-transform:uppercase; letter-spacing:0.06em; padding:2px 7px; border-radius:999px; background:rgba(56,189,248,0.14); color:#7dd3fc; border:1px solid rgba(56,189,248,0.3); }
  .pill-h { background:rgba(167,139,250,0.16); color:#c4b5fd; border-color:rgba(167,139,250,0.35); }
  .pill-mkt { background:rgba(251,191,36,0.16); color:#fcd34d; border-color:rgba(251,191,36,0.35); }
  .holo-btn { margin-left:auto; font-size:10px; font-weight:600; letter-spacing:0.05em; text-transform:uppercase; padding:3px 9px; border-radius:999px; background:rgba(56,189,248,0.18); color:#7dd3fc; border:1px solid rgba(56,189,248,0.45); cursor:pointer; }
  .holo-btn:hover { background:rgba(56,189,248,0.32); color:#f0f9ff; }
  .ev-list { margin:10px 0 0; padding-left:16px; font-size:12px; line-height:1.45; }
  .ev-list li.supp { color:#cbd5e1; }
  .ev-list li.contra { color:#fcd34d; }
  .warden { margin-top:10px; padding:8px 10px; border-radius:8px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.28); font-size:12px; color:#fda4af; }
  .missing { margin-top:8px; padding:7px 10px; border-radius:8px; background:rgba(148,163,184,0.08); border:1px dashed rgba(148,163,184,0.35); font-size:12px; color:#cbd5e1; }
  .muted { color:#94a3b8; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid rgba(148,163,184,0.14); }
  th { color:#94a3b8; font-size:11px; text-transform:uppercase; letter-spacing:0.06em; }
  .good { color:#34d399; font-weight:600; }
  .warn { color:#fbbf24; font-weight:600; }
  .empty { padding:24px; text-align:center; color:#94a3b8; border:1px dashed rgba(148,163,184,0.25); border-radius:12px; }
</style>
</head>
<body>
  <header>
    <div>
      <h1>Forecast Ledger · I&amp;W Calibration</h1>
      <div class="subtitle">Falsifiable, Brier-scored hypotheses with independent source-cluster auditing</div>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Active</div><div class="kpi-val">${stats.activeCount} / ${MAX_ACTIVE_HYPOTHESES}</div></div>
      <div class="kpi"><div class="kpi-label">Mean Brier</div><div class="kpi-val">${brierStr}</div></div>
      <div class="kpi"><div class="kpi-label">Skill vs Base</div><div class="kpi-val ${stats.brierSkillScore !== null && stats.brierSkillScore > 0 ? "good" : ""}">${bssStr}</div></div>
      <div class="kpi"><div class="kpi-label">Market Lead</div><div class="kpi-val">${leadStr}</div></div>
    </div>
  </header>
  <div class="section-title">Active Hypotheses (${active.length})</div>
  ${activeCards || '<div class="empty">No active hypotheses yet. Idle Intelligence Cycle will formulate falsifiable forecasts as multi-domain signals converge.</div>'}
  <div class="section-title">Resolved Calibration Stars (${resolved.length})</div>
  ${
		resolvedRows
			? `<table><thead><tr><th>Question</th><th>Final P</th><th>Outcome</th><th>Brier</th><th>Post-Mortem</th></tr></thead><tbody>${resolvedRows}</tbody></table>`
			: '<div class="empty">No resolved forecasts yet. Hypotheses past their deadline are graded automatically and promoted into Memory Sky.</div>'
	}
<script>
  document.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest(".holo-btn") : null;
    if (!btn) return;
    var fid = btn.getAttribute("data-fc-id");
    if (fid && window.parent) {
      window.parent.postMessage({ type: "observatory:portal-event", action: "project_holodeck", forecastId: fid }, "*");
    }
  });
</script>
</body>
</html>`;
}
