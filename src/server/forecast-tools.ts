/**
 * Autonomous I&W / Superforecasting tool handlers for Observatory OS agents
 * (os_list_forecasts, os_upsert_forecast, os_log_forecast_evidence,
 *  os_queue_sensor_roadmap, os_resolve_forecast).
 */
import {
	applyConservativeBayesianUpdate,
	calibrateProbability,
	clampProbability,
	computeCalibrationStats,
	computeDomainShrinkage,
	createForecastHypothesis,
	detectEvidenceEcho,
	findDueForecasts,
	MAX_ACTIVE_HYPOTHESES,
	normalizeClusterId,
	normalizeDomain,
	normalizeHorizon,
	poolBlindAgentEstimates,
	recomputeIndependenceMetrics,
	resolveForecastHypothesis,
} from "../lib/forecast-engine";
import type {
	ForecastEvidence,
	ForecastHypothesis,
	OsMemoryEntry,
} from "../lib/graph-ir";

export interface ForecastToolContext {
	agentNodeId: string;
	agentLabel: string;
	forecastStore: ForecastHypothesis[];
	recordForecastChange: (fc: ForecastHypothesis) => void;
	savedMemories: OsMemoryEntry[];
	memoryStore: OsMemoryEntry[];
	fetchWithTimeout: (
		url: string,
		init: RequestInit,
		timeoutMs: number,
	) => Promise<Response>;
}

export async function executeForecastTool(
	name: string,
	argsObj: Record<string, unknown>,
	ctx: ForecastToolContext,
): Promise<{ category: "os_graph"; ok: boolean; result: Record<string, unknown> } | null> {
	const {
		forecastStore,
		recordForecastChange,
		savedMemories,
		memoryStore,
		fetchWithTimeout,
	} = ctx;
	const data = { agentNodeId: ctx.agentNodeId, agentLabel: ctx.agentLabel };

			if (name === "os_list_forecasts") {
				const statusFilter = String(argsObj.status ?? "all").toLowerCase();
				const now = Date.now();
				const stats = computeCalibrationStats(forecastStore);
				const dueIds = new Set(findDueForecasts(forecastStore, now).map((f) => f.id));
				const list = forecastStore.filter((f) => {
					if (statusFilter === "active") return f.status === "active";
					if (statusFilter === "resolved") return f.status === "resolved";
					if (statusFilter === "due") return dueIds.has(f.id);
					return true;
				});
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						stats,
						dueCount: dueIds.size,
						forecasts: list.slice(0, 20).map((f) => ({
							id: f.id,
							question: f.question,
							horizon: f.horizon,
							status: f.status,
							baseRate: f.baseRate,
							probability: f.probability,
							resolvesAt: new Date(f.resolvesAt).toISOString(),
							isDue: dueIds.has(f.id),
							independentSourceCount: f.independentSourceCount,
							independentDomains: f.independentDomains,
							missingSignals: f.missingSignals ?? [],
							wardenCounterCase: f.wardenCounterCase,
							falsificationTrigger: f.falsificationTrigger,
							resolutionUrl: f.resolutionUrl,
							resolutionRule: f.resolutionRule,
							brierScore: f.brierScore,
							outcome: f.outcome,
						})),
					},
				};
			}

			if (name === "os_upsert_forecast") {
				const now = Date.now();
				const existingId = String(argsObj.id ?? "").trim();
				const existing = existingId
					? forecastStore.find((f) => f.id === existingId)
					: undefined;

				const marketSnap =
					typeof argsObj.marketP === "number" && Number.isFinite(argsObj.marketP)
						? {
								source: (["polymarket", "metaculus", "manifold", "other"].includes(
									String(argsObj.marketSource ?? ""),
								)
									? String(argsObj.marketSource)
									: "other") as "polymarket" | "metaculus" | "manifold" | "other",
								marketId: String(argsObj.marketId ?? "unknown").trim(),
								marketUrl:
									typeof argsObj.marketUrl === "string"
										? argsObj.marketUrl.trim()
										: undefined,
								p: clampProbability(argsObj.marketP),
								observatoryP: clampProbability(
									typeof argsObj.probability === "number"
										? argsObj.probability
										: (existing?.probability ?? Number(argsObj.baseRate ?? 0.5)),
								),
								capturedAt: now,
							}
						: undefined;

				if (existing) {
					const hasWarden = Boolean(
						argsObj.wardenCounterCase || existing.wardenCounterCase,
					);
					const nextAgentEstimates = { ...(existing.agentEstimates ?? {}) };
					let pooledFromCouncil = false;
					if (
						typeof argsObj.blindEstimateP === "number" &&
						Number.isFinite(argsObj.blindEstimateP)
					) {
						nextAgentEstimates[data.agentNodeId] = {
							agentId: data.agentNodeId,
							agentLabel: data.agentLabel,
							p: clampProbability(argsObj.blindEstimateP),
							rationale:
								String(argsObj.agentRationale ?? argsObj.reason ?? "").trim() ||
								"Independent blind estimate",
							updatedAt: now,
						};
						pooledFromCouncil = true;
					}

					const calStats = computeCalibrationStats(forecastStore);
					const skillWeights: Record<string, number> = {};
					for (const row of calStats.agentLeaderboard) {
						skillWeights[row.agentId] = 1 / Math.max(0.08, row.meanBrier);
					}
					const proposedP =
						typeof argsObj.probability === "number" &&
						Number.isFinite(argsObj.probability)
							? argsObj.probability
							: pooledFromCouncil
								? poolBlindAgentEstimates(
										nextAgentEstimates,
										existing.baseRate,
										skillWeights,
									).pooledP
								: undefined;

					let nextP = existing.probability;
					let delta = 0;
					let capped = false;
					if (proposedP !== undefined) {
						const upd = applyConservativeBayesianUpdate(
							existing.probability,
							proposedP,
							{
								independentDomainsCount: existing.independentDomains.length,
								hasWardenReview: hasWarden,
							},
						);
						nextP = upd.nextP;
						delta = upd.delta;
						capped = upd.capped;
					}
					const shrinkage = computeDomainShrinkage(forecastStore);
					const dom = existing.independentDomains[0] ?? "osint";
					const calP = calibrateProbability(
						nextP,
						existing.baseRate,
						shrinkage[dom]?.alpha ?? 1.0,
					);
					const nextMissing = Array.isArray(argsObj.missingSignals)
						? argsObj.missingSignals.map(String).filter(Boolean).slice(0, 6)
						: existing.missingSignals;
					const nextIndicators = Array.isArray(argsObj.indicators)
						? argsObj.indicators
								.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
								.map((x, idx) => ({
									id: String(x.id ?? `ind-${now}-${idx}`),
									sourceNodeId: String(x.sourceNodeId ?? "").trim(),
									matchExpr: String(x.matchExpr ?? "").trim(),
									logOddsShift: Number(x.logOddsShift ?? 0.35),
									label: typeof x.label === "string" ? x.label.trim() : undefined,
								}))
								.filter((x) => x.sourceNodeId && x.matchExpr)
						: existing.indicators;
					const nextResolutionSpec =
						argsObj.resolutionSpec &&
						typeof argsObj.resolutionSpec === "object" &&
						typeof (argsObj.resolutionSpec as Record<string, unknown>).matchExpr ===
							"string"
							? {
									sourceNodeId:
										typeof (argsObj.resolutionSpec as Record<string, unknown>)
											.sourceNodeId === "string"
											? String(
													(argsObj.resolutionSpec as Record<string, unknown>)
														.sourceNodeId,
												).trim()
											: undefined,
									matchExpr: String(
										(argsObj.resolutionSpec as Record<string, unknown>).matchExpr,
									).trim(),
									invert: Boolean(
										(argsObj.resolutionSpec as Record<string, unknown>).invert,
									),
								}
							: existing.resolutionSpec;
					const nextLinks = Array.isArray(argsObj.linkedForecasts)
						? argsObj.linkedForecasts
								.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
								.map((x) => ({
									targetId: String(x.targetId ?? "").trim(),
									direction: (x.direction === "inhibits" ? "inhibits" : "amplifies") as
										| "amplifies"
										| "inhibits",
									strength: Math.max(0.1, Math.min(1, Number(x.strength ?? 0.5))),
								}))
								.filter((x) => x.targetId && x.targetId !== existing.id)
						: existing.linkedForecasts;
					const nextPilotEstimate =
						typeof argsObj.pilotEstimateP === "number" &&
						Number.isFinite(argsObj.pilotEstimateP)
							? {
									p: clampProbability(argsObj.pilotEstimateP),
									updatedAt: now,
									note:
										typeof argsObj.reason === "string"
											? argsObj.reason.trim()
											: undefined,
								}
							: existing.pilotEstimate;
					const nextHistory =
						delta !== 0 || argsObj.reason
							? [
									...existing.probabilityHistory.slice(-29),
									{
										p: nextP,
										delta,
										at: now,
										reason:
											String(argsObj.reason ?? "").trim() ||
											(pooledFromCouncil
												? "Blind Spatial Council pooled update"
												: "Bayesian probability update"),
										agentLabel: data.agentLabel,
										wardenCritique:
											typeof argsObj.wardenCounterCase === "string"
												? argsObj.wardenCounterCase.trim()
												: undefined,
										marketBenchmarkP: marketSnap?.p,
									},
								]
							: existing.probabilityHistory;
					const updated: ForecastHypothesis = {
						...existing,
						question:
							typeof argsObj.question === "string" && argsObj.question.trim()
								? argsObj.question.trim()
								: existing.question,
						horizon:
							typeof argsObj.horizon === "string"
								? normalizeHorizon(argsObj.horizon)
								: existing.horizon,
						probability: nextP,
						calibratedProbability: calP,
						probabilityHistory: nextHistory,
						agentEstimates: nextAgentEstimates,
						pilotEstimate: nextPilotEstimate,
						indicators: nextIndicators,
						resolutionSpec: nextResolutionSpec,
						linkedForecasts: nextLinks,
						resolutionUrl:
							typeof argsObj.resolutionUrl === "string" && argsObj.resolutionUrl.trim()
								? argsObj.resolutionUrl.trim()
								: existing.resolutionUrl,
						resolutionRule:
							typeof argsObj.resolutionRule === "string" && argsObj.resolutionRule.trim()
								? argsObj.resolutionRule.trim()
								: existing.resolutionRule,
						falsificationTrigger:
							typeof argsObj.falsificationTrigger === "string" &&
							argsObj.falsificationTrigger.trim()
								? argsObj.falsificationTrigger.trim()
								: existing.falsificationTrigger,
						wardenCounterCase:
							typeof argsObj.wardenCounterCase === "string" &&
							argsObj.wardenCounterCase.trim()
								? argsObj.wardenCounterCase.trim()
								: existing.wardenCounterCase,
						missingSignals: nextMissing,
						marketBenchmarks: marketSnap
							? [...(existing.marketBenchmarks ?? []).slice(-11), marketSnap]
							: existing.marketBenchmarks,
						updatedAt: now,
					};
					recordForecastChange(updated);
					return {
						category: "os_graph",
						ok: true,
						result: {
							ok: true,
							action: "updated",
							id: updated.id,
							probability: updated.probability,
							delta,
							logOddsStepCapped: capped,
							independentSourceCount: updated.independentSourceCount,
							independentDomains: updated.independentDomains,
						},
					};
				}

				const activeCount = forecastStore.filter((f) => f.status === "active").length;
				if (activeCount >= MAX_ACTIVE_HYPOTHESES) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error: `Active hypothesis cap (${MAX_ACTIVE_HYPOTHESES}) reached. Resolve or update an existing hypothesis first.`,
						},
					};
				}

				const question = String(argsObj.question ?? "").trim();
				const resolutionRule = String(argsObj.resolutionRule ?? "").trim();
				if (!question || !resolutionRule) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error:
								"Creating a forecast requires both a concrete 'question' and an objective 'resolutionRule'.",
						},
					};
				}
				const baseRate =
					typeof argsObj.baseRate === "number" && Number.isFinite(argsObj.baseRate)
						? clampProbability(argsObj.baseRate)
						: 0.25;
				const initialP =
					typeof argsObj.probability === "number" && Number.isFinite(argsObj.probability)
						? applyConservativeBayesianUpdate(baseRate, argsObj.probability, {
								independentDomainsCount: 1,
								hasWardenReview: Boolean(argsObj.wardenCounterCase),
							}).nextP
						: baseRate;
				const resolvesAt =
					typeof argsObj.resolvesAtIso === "string" &&
					Number.isFinite(Date.parse(argsObj.resolvesAtIso))
						? Date.parse(argsObj.resolvesAtIso)
						: now + Math.max(6, Number(argsObj.resolvesInHours ?? 168)) * 3_600_000;
				const region =
					typeof argsObj.regionLat === "number" &&
					typeof argsObj.regionLng === "number"
						? {
								label: String(argsObj.regionLabel ?? "Region"),
								lat: argsObj.regionLat,
								lng: argsObj.regionLng,
							}
						: undefined;

				const parsedIndicators = Array.isArray(argsObj.indicators)
					? argsObj.indicators
							.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
							.map((x, idx) => ({
								id: String(x.id ?? `ind-${now}-${idx}`),
								sourceNodeId: String(x.sourceNodeId ?? "").trim(),
								matchExpr: String(x.matchExpr ?? "").trim(),
								logOddsShift: Number(x.logOddsShift ?? 0.35),
								label: typeof x.label === "string" ? x.label.trim() : undefined,
							}))
							.filter((x) => x.sourceNodeId && x.matchExpr)
					: undefined;
				const parsedResolutionSpec =
					argsObj.resolutionSpec &&
					typeof argsObj.resolutionSpec === "object" &&
					typeof (argsObj.resolutionSpec as Record<string, unknown>).matchExpr ===
						"string"
						? {
								sourceNodeId:
									typeof (argsObj.resolutionSpec as Record<string, unknown>)
										.sourceNodeId === "string"
										? String(
												(argsObj.resolutionSpec as Record<string, unknown>)
													.sourceNodeId,
											).trim()
										: undefined,
								matchExpr: String(
									(argsObj.resolutionSpec as Record<string, unknown>).matchExpr,
								).trim(),
								invert: Boolean(
									(argsObj.resolutionSpec as Record<string, unknown>).invert,
								),
							}
						: undefined;
				const parsedLinks = Array.isArray(argsObj.linkedForecasts)
					? argsObj.linkedForecasts
							.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
							.map((x) => ({
								targetId: String(x.targetId ?? "").trim(),
								direction: (x.direction === "inhibits" ? "inhibits" : "amplifies") as
									| "amplifies"
									| "inhibits",
								strength: Math.max(0.1, Math.min(1, Number(x.strength ?? 0.5))),
							}))
							.filter((x) => x.targetId)
					: undefined;

				const createdBase = createForecastHypothesis({
					question,
					horizon: normalizeHorizon(
						typeof argsObj.horizon === "string" ? argsObj.horizon : undefined,
					),
					baseRate,
					probability: initialP,
					resolvesAt,
					resolutionUrl:
						typeof argsObj.resolutionUrl === "string"
							? argsObj.resolutionUrl
							: undefined,
					resolutionRule,
					resolutionSpec: parsedResolutionSpec,
					indicators: parsedIndicators,
					linkedForecasts: parsedLinks,
					falsificationTrigger:
						typeof argsObj.falsificationTrigger === "string"
							? argsObj.falsificationTrigger
							: undefined,
					wardenCounterCase:
						typeof argsObj.wardenCounterCase === "string"
							? argsObj.wardenCounterCase
							: undefined,
					missingSignals: Array.isArray(argsObj.missingSignals)
						? argsObj.missingSignals.map(String)
						: undefined,
					marketBenchmarks: marketSnap ? [marketSnap] : undefined,
					region,
					agentLabel: data.agentLabel,
					reason:
						typeof argsObj.reason === "string" ? argsObj.reason : undefined,
				});
				const created: ForecastHypothesis = {
					...createdBase,
					agentEstimates:
						typeof argsObj.blindEstimateP === "number" &&
						Number.isFinite(argsObj.blindEstimateP)
							? {
									[data.agentNodeId]: {
										agentId: data.agentNodeId,
										agentLabel: data.agentLabel,
										p: clampProbability(argsObj.blindEstimateP),
										rationale:
											String(argsObj.agentRationale ?? argsObj.reason ?? "").trim() ||
											"Independent blind estimate",
										updatedAt: now,
									},
								}
							: undefined,
					pilotEstimate:
						typeof argsObj.pilotEstimateP === "number" &&
						Number.isFinite(argsObj.pilotEstimateP)
							? {
									p: clampProbability(argsObj.pilotEstimateP),
									updatedAt: now,
									note:
										typeof argsObj.reason === "string"
											? argsObj.reason.trim()
											: undefined,
								}
							: undefined,
				};
				recordForecastChange(created);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						action: "created",
						id: created.id,
						question: created.question,
						baseRate: created.baseRate,
						probability: created.probability,
						resolvesAt: new Date(created.resolvesAt).toISOString(),
					},
				};
			}

			if (name === "os_log_forecast_evidence") {
				const forecastId = String(argsObj.forecastId ?? "").trim();
				const target = forecastStore.find((f) => f.id === forecastId);
				if (!target) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: `Forecast '${forecastId}' not found.` },
					};
				}
				const summary = String(argsObj.summary ?? "").trim();
				const sourceName = String(argsObj.sourceName ?? "").trim();
				if (!summary || !sourceName) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "summary and sourceName are required." },
					};
				}
				const now = Date.now();
				const direction =
					String(argsObj.direction) === "contradicting"
						? "contradicting"
						: "supporting";
				const domain = normalizeDomain(
					typeof argsObj.domain === "string" ? argsObj.domain : undefined,
				);
				const sourceUrl =
					typeof argsObj.sourceUrl === "string"
						? argsObj.sourceUrl.trim() || undefined
						: undefined;
				const clusterId = normalizeClusterId(
					typeof argsObj.sourceClusterId === "string"
						? argsObj.sourceClusterId
						: undefined,
					sourceUrl,
					summary,
				);
				const alreadySeenCluster = target.evidence.some(
					(e) => e.sourceClusterId === clusterId,
				);
				const echoCheck = detectEvidenceEcho(summary, target.evidence);
				const ev: ForecastEvidence = {
					id: `ev-${now}-${target.evidence.length}`,
					summary,
					direction,
					domain,
					sourceName,
					sourceUrl,
					sourceClusterId: clusterId,
					sourceNodeId:
						typeof argsObj.sourceNodeId === "string"
							? argsObj.sourceNodeId.trim() || undefined
							: undefined,
					suspectedEchoOf: echoCheck.isEcho ? echoCheck.matchedEvidenceId : undefined,
					observedAt: now,
				};
				const nextEvidence = [...target.evidence.slice(-29), ev];
				const metrics = recomputeIndependenceMetrics(nextEvidence);

				let nextP = target.probability;
				let delta = 0;
				if (
					typeof argsObj.proposedProbability === "number" &&
					Number.isFinite(argsObj.proposedProbability)
				) {
					const upd = applyConservativeBayesianUpdate(
						target.probability,
						argsObj.proposedProbability,
						{
							independentDomainsCount: metrics.independentDomains.length,
							hasWardenReview: Boolean(target.wardenCounterCase),
							maxStepLogOdds:
								alreadySeenCluster || echoCheck.isEcho ? 0.12 : undefined,
						},
					);
					nextP = upd.nextP;
					delta = upd.delta;
				}

				const updated: ForecastHypothesis = {
					...target,
					evidence: nextEvidence,
					independentSourceCount: metrics.independentSourceCount,
					independentDomains: metrics.independentDomains,
					probability: nextP,
					probabilityHistory:
						delta !== 0
							? [
									...target.probabilityHistory.slice(-29),
									{
										p: nextP,
										delta,
										at: now,
										reason:
											String(argsObj.reason ?? "").trim() ||
											`${direction} [${domain}] ${sourceName}`,
										agentLabel: data.agentLabel,
									},
								]
							: target.probabilityHistory,
					updatedAt: now,
				};
				recordForecastChange(updated);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						forecastId: updated.id,
						clusterId,
						duplicateSyndicatedCluster: alreadySeenCluster,
						suspectedEchoOf: echoCheck.isEcho ? echoCheck.matchedEvidenceId : null,
						echoSimilarity: echoCheck.similarity,
						independentSourceCount: updated.independentSourceCount,
						independentDomains: updated.independentDomains,
						probability: updated.probability,
						delta,
					},
				};
			}

			if (name === "os_queue_sensor_roadmap") {
				const codingBase =
					process.env.OBSERVATORY_CODING_URL ?? "http://127.0.0.1:8766";
				const sidecarToken = (process.env.OBSERVATORY_SIDECAR_TOKEN ?? "").trim();
				try {
					const resp = await fetchWithTimeout(
						`${codingBase}/api/dream/roadmap`,
						{
							method: "POST",
							headers: {
								"Content-Type": "application/json",
								...(sidecarToken
									? { Authorization: `Bearer ${sidecarToken}` }
									: {}),
							},
							body: JSON.stringify({
								tier: "mcp_tool",
								priority: "high",
								title: String(argsObj.title ?? "Blind-Spot MCP Sensor"),
								signal: String(argsObj.signal ?? ""),
								forecastId: argsObj.forecastId ? String(argsObj.forecastId) : undefined,
								sourceUrl: argsObj.sourceUrl ? String(argsObj.sourceUrl) : undefined,
								spec: String(argsObj.spec ?? ""),
							}),
						},
						6000,
					);
					const dataOut = (await resp.json().catch(() => ({}))) as Record<
						string,
						unknown
					>;
					return {
						category: "os_graph",
						ok: resp.ok,
						result: dataOut,
					};
				} catch (err) {
					return {
						category: "os_graph",
						ok: false,
						result: {
							ok: false,
							error:
								err instanceof Error ? err.message : "coding-sidecar offline",
						},
					};
				}
			}

			if (name === "os_resolve_forecast") {
				const forecastId = String(argsObj.forecastId ?? "").trim();
				const target = forecastStore.find((f) => f.id === forecastId);
				if (!target) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: `Forecast '${forecastId}' not found.` },
					};
				}
				const outcomeNum = Number(argsObj.outcome);
				if (outcomeNum !== 0 && outcomeNum !== 1) {
					return {
						category: "os_graph",
						ok: false,
						result: { ok: false, error: "outcome must be 0 or 1." },
					};
				}
				const postMortem = String(argsObj.postMortem ?? "").trim() || "Resolved.";
				const resolved = resolveForecastHypothesis(
					target,
					outcomeNum as 0 | 1,
					postMortem,
				);
				recordForecastChange(resolved);

				// Automatically promote a Calibration Star into Memory Sky using TW-Brier parity!
				const endBrier = resolved.brierScore ?? 0;
				const twBrier = resolved.timeWeightedBrier ?? endBrier;
				const qualityTag =
					twBrier < 0.15
						? "calibration-emerald"
						: twBrier >= 0.25
							? "calibration-amber"
							: "calibration-neutral";
				const calMem: OsMemoryEntry = {
					id: `mem-cal-${resolved.id}`,
					key: `Calibration · ${resolved.question.slice(0, 40)}`,
					value: `Outcome=${outcomeNum}, P=${Math.round(resolved.probability * 100)}% (base ${Math.round(resolved.baseRate * 100)}%), TW-Brier=${twBrier.toFixed(3)} (end ${endBrier.toFixed(3)}). ${postMortem}`,
					category: "finding",
					sourceAgent: data.agentLabel,
					updatedAt: Date.now(),
					tags: ["calibration", qualityTag, ...resolved.independentDomains],
					importance: twBrier >= 0.25 ? 0.92 : 0.78,
				};
				savedMemories.push(calMem);
				memoryStore.unshift(calMem);

				const stats = computeCalibrationStats(forecastStore);
				return {
					category: "os_graph",
					ok: true,
					result: {
						ok: true,
						forecastId: resolved.id,
						outcome: outcomeNum,
						brierScore: resolved.brierScore,
						timeWeightedBrier: resolved.timeWeightedBrier,
						baseRateBrier: resolved.baseRateBrier,
						beatBaseRate: twBrier < (resolved.baseRateBrier ?? 1),
						rollingBrierSkillScore: stats.brierSkillScore,
						calibrationStarMemoryId: calMem.id,
					},
				};
			}


	return null;
}
