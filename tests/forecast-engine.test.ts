import assert from "node:assert/strict";
import test from "node:test";
import {
	applyConservativeBayesianUpdate,
	calibrateProbability,
	computeBrierScore,
	computeCalibrationStats,
	computeDomainShrinkage,
	computeTimeWeightedBrier,
	createForecastHypothesis,
	detectEvidenceEcho,
	detectSignificantShift,
	evaluateForecastTripwiresAndOracles,
	formatG2ForecastGlint,
	poolBlindAgentEstimates,
	recomputeIndependenceMetrics,
	resolveForecastHypothesis,
} from "../src/lib/forecast-engine";
import type {
	EpistemicClaim,
	ForecastEvidence,
	GraphEdge,
	GraphNode,
} from "../src/lib/graph-ir";
import {
	createInitialSalience,
	shouldNudgeForForecastShift,
	shouldTakeInitiative,
	stepSalience,
} from "../src/lib/salience-engine";
import { createIdleArchitectDirective } from "../src/lib/task-scheduler";

function makeNode(
	id: string,
	specialKind: GraphNode["specialKind"],
	status: GraphNode["runtimeState"]["status"] = "idle",
): GraphNode {
	return {
		id,
		componentId: specialKind ?? "http-source",
		specialKind,
		label: id,
		category: "pipeline",
		grid: [0, 0],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Global", lng: 0, lat: 0 },
		config: specialKind === "http-source" ? { url: "https://example.com/feed.json" } : {},
		runtimeState: { status, metrics: {} },
	};
}

test("forecast-engine: conservative log-odds caps prevent single-rumor 10% -> 95% swings", () => {
	const single = applyConservativeBayesianUpdate(0.1, 0.95, {
		independentDomainsCount: 1,
		hasWardenReview: false,
	});
	assert.equal(single.capped, true);
	assert.ok(single.nextP < 0.2, `expected conservative single-domain step, got ${single.nextP}`);

	const multi = applyConservativeBayesianUpdate(0.1, 0.95, {
		independentDomainsCount: 3,
		hasWardenReview: true,
	});
	assert.equal(multi.capped, true);
	assert.ok(multi.nextP > single.nextP && multi.nextP < 0.35);

	const syndicated = applyConservativeBayesianUpdate(0.25, 0.8, {
		maxStepLogOdds: 0.12,
	});
	assert.equal(syndicated.capped, true);
	assert.ok(Math.abs(syndicated.delta) < 0.04);
});

test("forecast-engine: syndicated sourceClusterId collapses duplicate wire stories into 1 source", () => {
	const now = Date.now();
	const evidence: ForecastEvidence[] = [
		{
			id: "e1",
			summary: "Reuters wire copy A",
			direction: "supporting",
			domain: "logistics",
			sourceName: "Feed A",
			sourceClusterId: "reuters-strait-delay-2026",
			observedAt: now,
		},
		{
			id: "e2",
			summary: "Reuters wire copy B",
			direction: "supporting",
			domain: "logistics",
			sourceName: "Feed B",
			sourceClusterId: "REUTERS-STRAIT-DELAY-2026",
			observedAt: now + 1000,
		},
		{
			id: "e3",
			summary: "AIS vessel queue surge at chokepoint",
			direction: "supporting",
			domain: "geophysical",
			sourceName: "AIS Stream",
			sourceClusterId: "ais-chokepoint-01",
			observedAt: now + 2000,
		},
	];
	const metrics = recomputeIndependenceMetrics(evidence);
	assert.equal(metrics.independentSourceCount, 2);
	assert.equal(metrics.independentDomains.length, 2);

	const shift = detectSignificantShift(0.2, 0.42, metrics.independentDomains);
	assert.equal(shift.triggered, true);
	assert.equal(shift.domainsCount, 2);
});

test("forecast-engine: computeCalibrationStats tracks active market lead/lag and Brier Skill Score", () => {
	const now = Date.now();
	const activeWithMarket = createForecastHypothesis({
		id: "fc-active",
		question: "Will NOAA Kp hit >= G3 within 48h?",
		horizon: "24-72h",
		baseRate: 0.15,
		probability: 0.45,
		resolvesAt: now + 48 * 3600_000,
		resolutionRule: "NOAA SWPC Kp index >= 7",
		marketBenchmarks: [
			{
				source: "manifold",
				marketId: "m1",
				p: 0.2,
				observatoryP: 0.45,
				capturedAt: now - 3600_000,
			},
			{
				source: "manifold",
				marketId: "m1",
				p: 0.34,
				observatoryP: 0.45,
				capturedAt: now,
			},
		],
	});

	// Active-only: resolvedCount === 0, yet market lead/lag MUST still be computed!
	const activeStats = computeCalibrationStats([activeWithMarket]);
	assert.equal(activeStats.resolvedCount, 0);
	assert.equal(activeStats.meanBrier, null);
	assert.equal(activeStats.marketLeadWins, 1);
	assert.equal(activeStats.marketLeadTotal, 1);

	// Resolved: Brier Skill Score beats naive base rate
	const resolved = resolveForecastHypothesis(
		createForecastHypothesis({
			id: "fc-res",
			question: "Will M5.5+ aftershock occur within 7 days?",
			horizon: "1-2w",
			baseRate: 0.3,
			probability: 0.8,
			resolvesAt: now - 1000,
			resolutionRule: "USGS GeoJSON event >= M5.5",
		}),
		1,
		"Foreshock swarm accurately signaled mainshock.",
		now,
	);
	assert.equal(resolved.brierScore, computeBrierScore(0.8, 1));
	const allStats = computeCalibrationStats([activeWithMarket, resolved]);
	assert.equal(allStats.resolvedCount, 1);
	assert.equal(allStats.wellCalibratedCount, 1);
	assert.ok(allStats.brierSkillScore !== null && allStats.brierSkillScore > 0.9);
	assert.equal(allStats.marketLeadWins, 1);
});

test("salience-engine: Idle Mind stays alive after 90s morning window and respects Eclipse", () => {
	const t0 = Date.now();
	const init = {
		...createInitialSalience(),
		lastTransitionAt: t0 - 180_000, // 3 minutes ago (90s morning boost expired)
		lastInitiativeAt: 0,
	};

	// Fresh board with 0 active forecasts (< TARGET_ACTIVE_HYPOTHESES) must still allow initiative
	const afterFresh = stepSalience(init, {
		threads: [],
		claims: [],
		forecasts: [],
		inEclipse: false,
		now: t0,
	});
	const gateFresh = shouldTakeInitiative(afterFresh, t0);
	assert.equal(gateFresh.allowed, true, `expected initiative allowed on fresh board, got score=${gateFresh.score}`);

	// Due forecast boosts curiosity even further
	const dueFc = createForecastHypothesis({
		id: "fc-due",
		question: "Due hypothesis",
		baseRate: 0.25,
		probability: 0.5,
		resolvesAt: t0 - 60_000,
		resolutionRule: "Check API",
	});
	const afterDue = stepSalience(init, {
		threads: [],
		claims: [],
		forecasts: [dueFc],
		inEclipse: false,
		now: t0,
	});
	assert.ok(afterDue.curiosity > afterFresh.curiosity);
	assert.equal(shouldTakeInitiative(afterDue, t0).allowed, true);

	// Deep-Work Eclipse blocks both idle initiative and forecast shift nudges
	const eclipsed = stepSalience(init, {
		threads: [],
		claims: [],
		forecasts: [dueFc],
		inEclipse: true,
		now: t0,
	});
	assert.equal(shouldTakeInitiative(eclipsed, t0).allowed, false);
	assert.equal(
		shouldNudgeForForecastShift(eclipsed, { delta: 0.25, domainsCount: 3 }).allowed,
		false,
	);
});

test("task-scheduler: 5-step Idle Intelligence Cycle steps through self_heal -> resolve_grade -> hunt_blind_spots -> warden_red_team -> scan_anomalies", () => {
	const now = Date.now();
	const http1 = makeNode("http-1", "http-source", "streaming");
	const http2 = makeNode("http-2", "http-source", "streaming");
	const store1 = makeNode("store-1", "data-store", "idle");
	const edges: GraphEdge[] = [
		{
			id: "e1",
			fromNode: "http-1",
			fromPort: 0,
			toNode: "store-1",
			toPort: 0,
			protocol: "json",
			contract: "data_stream",
		},
		{
			id: "e2",
			fromNode: "http-2",
			fromPort: 0,
			toNode: "store-1",
			toPort: 0,
			protocol: "json",
			contract: "data_stream",
		},
	];

	// 0. Self-heal takes highest priority
	const broken = makeNode("http-broken", "http-source", "error");
	const d0 = createIdleArchitectDirective([broken, http1, http2], edges, [], 0, [], []);
	assert.equal(d0.phase, "self_heal");

	// 1. Resolve & Grade due hypothesis
	const dueFc = createForecastHypothesis({
		id: "fc-due",
		question: "Will CISA add >= 3 KEV entries this week?",
		baseRate: 0.4,
		probability: 0.65,
		resolvesAt: now - 5_000,
		resolutionRule: "Count CISA KEV JSON additions",
	});
	const d1 = createIdleArchitectDirective([http1, http2, store1], edges, [], 0, [dueFc], []);
	assert.equal(d1.phase, "resolve_grade");
	assert.equal(d1.preferredRole, "warden");

	// 2. Hunt Missing / Disconfirming Signals (cycleIndex % 3 === 1)
	const activeWithBlindSpot = createForecastHypothesis({
		id: "fc-blind",
		question: "Will Kp >= G3 within 48h?",
		baseRate: 0.15,
		probability: 0.35,
		resolvesAt: now + 48 * 3600_000,
		resolutionRule: "NOAA SWPC Kp >= 7",
		missingSignals: ["NOAA DSCOVR solar wind Bz component"],
		wardenCounterCase: "CME may glance past Earth magnetosphere.",
		falsificationTrigger: "Solar wind speed drops below 400 km/s",
	});
	const unknownClaim: EpistemicClaim = {
		id: "unk-1",
		statement: "NOAA DSCOVR solar wind Bz component",
		source: "Forecast Blind Spot",
		confidence: 0,
		status: "unknown",
		hypothesisId: "fc-blind",
		createdAt: now,
		updatedAt: now,
	};
	const d2 = createIdleArchitectDirective(
		[http1, http2, store1],
		edges,
		[],
		1,
		[activeWithBlindSpot],
		[unknownClaim],
	);
	assert.equal(d2.phase, "hunt_blind_spots");
	assert.equal(d2.preferredRole, "architect");

	// 3. Warden Red-Team (hypothesis missing wardenCounterCase)
	const needsWarden = createForecastHypothesis({
		id: "fc-unred",
		question: "Will Suez transit delays exceed 48h by Friday?",
		baseRate: 0.2,
		probability: 0.5,
		resolvesAt: now + 72 * 3600_000,
		resolutionRule: "AIS chokepoint median dwell time > 48h",
	});
	const d3 = createIdleArchitectDirective(
		[http1, http2, store1],
		edges,
		[],
		0,
		[needsWarden],
		[],
	);
	assert.equal(d3.phase, "warden_red_team");
	assert.equal(d3.preferredRole, "warden");

	// 4. Scan Cross-Domain Anomalies (cycleIndex % 3 === 0, all active hypotheses already red-teamed)
	const d4 = createIdleArchitectDirective(
		[http1, http2, store1],
		edges,
		[],
		0,
		[activeWithBlindSpot],
		[],
	);
	assert.equal(d4.phase, "scan_anomalies");
	assert.equal(d4.preferredRole, "scout");
});

test("forecast-engine Pillars 1-7: deterministic tripwires, auto-resolution oracles, TW-Brier, shrinkage, blind pooling, echo detection & G2 glint", () => {
	const now = Date.now();

	// 1. Pre-registered tripwire + Auto-resolution oracle + Causal cascade
	const fcTrip = createForecastHypothesis({
		id: "fc-space",
		question: "Will NOAA Kp hit >= G3 within 48h?",
		horizon: "24-72h",
		baseRate: 0.15,
		probability: 0.25,
		resolvesAt: now + 48 * 3600_000,
		resolutionRule: "NOAA Kp >= 7",
		indicators: [
			{
				id: "ind-bz",
				sourceNodeId: "noaa-diff",
				matchExpr: "title=solar",
				logOddsShift: 0.75,
				label: "Bz <= -15 nT",
			},
		],
		resolutionSpec: {
			sourceNodeId: "noaa-kp",
			matchExpr: "title=G3",
		},
		linkedForecasts: [
			{ targetId: "fc-gnss", direction: "amplifies", strength: 0.8 },
		],
	});

	// Fire tripwire deterministically (zero LLM latency!)
	const step1 = evaluateForecastTripwiresAndOracles(
		[fcTrip],
		{
			"noaa-diff": [
				{
					id: "r1",
					title: "Strong solar wind Bz -18nT",
					summary: "DSCOVR alert",
					source: "NOAA",
					category: "space",
					timestamp: now,
				},
			],
		},
		now,
	);
	assert.equal(step1.firedTripwires.length, 1);
	assert.ok(step1.updatedForecasts[0].probability > 0.38);
	assert.equal(step1.autoResolved.length, 0);

	// Auto-resolve oracle when Kp G3 arrives -> triggers causal cascade to fc-gnss
	const step2 = evaluateForecastTripwiresAndOracles(
		step1.updatedForecasts,
		{
			"noaa-kp": [
				{
					id: "r2",
					title: "NOAA G3 geomagnetic storm confirmed",
					summary: "Kp=7",
					source: "NOAA",
					category: "space",
					timestamp: now + 60_000,
				},
			],
		},
		now + 60_000,
	);
	assert.equal(step2.autoResolved.length, 1);
	assert.equal(step2.autoResolved[0].outcome, 1);
	assert.deepEqual(step2.cascadeTargetIds, ["fc-gnss"]);

	// 2. Time-Weighted Brier penalizes late peeking compared to end-state Brier
	const latePeeker = createForecastHypothesis({
		id: "fc-peek",
		question: "Late peeker test",
		baseRate: 0.2,
		probability: 0.2,
		resolvesAt: now + 10_000,
		resolutionRule: "test",
	});
	latePeeker.createdAt = now - 100_000;
	latePeeker.probabilityHistory = [
		{ p: 0.2, delta: 0, at: now - 100_000, reason: "init" },
		{ p: 0.95, delta: 0.75, at: now - 5_000, reason: "late peek" },
	];
	latePeeker.probability = 0.95;
	const endBrier = computeBrierScore(0.95, 1);
	const twBrier = computeTimeWeightedBrier(latePeeker, 1, now);
	assert.ok(twBrier > endBrier * 10, `expected TW-Brier (${twBrier}) >> end Brier (${endBrier})`);

	// 3. Empirical shrinkage & logit calibration
	const overconf1 = resolveForecastHypothesis(
		createForecastHypothesis({
			id: "oc1",
			question: "Overconfident 1",
			baseRate: 0.2,
			probability: 0.85,
			resolvesAt: now - 1000,
			resolutionRule: "rule",
			evidence: [
				{
					id: "e1",
					summary: "reg filing",
					direction: "supporting",
					domain: "regulatory",
					sourceName: "SEC",
					sourceClusterId: "sec-1",
					observedAt: now - 2000,
				},
			],
		}),
		0,
		"Wrong",
		now,
	);
	const overconf2 = resolveForecastHypothesis(
		createForecastHypothesis({
			id: "oc2",
			question: "Overconfident 2",
			baseRate: 0.2,
			probability: 0.8,
			resolvesAt: now - 1000,
			resolutionRule: "rule",
			evidence: [
				{
					id: "e2",
					summary: "reg filing 2",
					direction: "supporting",
					domain: "regulatory",
					sourceName: "SEC",
					sourceClusterId: "sec-2",
					observedAt: now - 2000,
				},
			],
		}),
		0,
		"Wrong again",
		now,
	);
	const shrinkage = computeDomainShrinkage([overconf1, overconf2]);
	assert.ok(shrinkage.regulatory.alpha < 1.0);
	const calP = calibrateProbability(0.8, 0.2, shrinkage.regulatory.alpha);
	assert.ok(calP < 0.8 && calP > 0.2);

	// 4. Blind Spatial Council pooling with Satopää extremization
	const pooled = poolBlindAgentEstimates(
		{
			pathfinder: {
				agentId: "pathfinder",
				agentLabel: "Pathfinder",
				p: 0.65,
				rationale: "Inside view",
				updatedAt: now,
			},
			warden: {
				agentId: "warden",
				agentLabel: "Warden",
				p: 0.55,
				rationale: "Outside view",
				updatedAt: now,
			},
		},
		0.2,
	);
	assert.equal(pooled.agreementBoost, true);
	assert.ok(pooled.pooledP > 0.6, `expected extremized pooledP > 0.6, got ${pooled.pooledP}`);

	// 5. Syndicated echo detector (embedding + lexical)
	const echo = detectEvidenceEcho(
		"Major container ship congestion reported at Suez Canal northern anchorage",
		[
			{
				id: "orig-1",
				summary: "Major container ship congestion reported at Suez Canal northern anchorage today",
				direction: "supporting",
				domain: "logistics",
				sourceName: "Wire A",
				sourceClusterId: "wire-a",
				observedAt: now,
			},
		],
	);
	assert.equal(echo.isEcho, true);
	assert.equal(echo.matchedEvidenceId, "orig-1");

	// 6. G2 Waveguide 1-line forecast glint
	const glint = formatG2ForecastGlint([fcTrip], now);
	assert.ok(glint && glint.includes("25%") && glint.includes("+10PP"));

	// 7. Perfectly calibrated forecaster (70% predicted, 7/10 YES) scores alpha = 1.00 (no false shrinkage!)
	const perfectBatch = Array.from({ length: 10 }, (_, idx) =>
		resolveForecastHypothesis(
			createForecastHypothesis({
				id: `perf-${idx}`,
				question: `Calibrated forecast ${idx}`,
				baseRate: 0.2,
				probability: 0.7,
				resolvesAt: now - 1000,
				resolutionRule: "rule",
				evidence: [
					{
						id: `ep-${idx}`,
						summary: `signal ${idx}`,
						direction: "supporting",
						domain: "space",
						sourceName: "NOAA",
						sourceClusterId: `noaa-${idx}`,
						observedAt: now - 2000,
					},
				],
			}),
			idx < 7 ? 1 : 0,
			"Calibrated",
			now,
		),
	);
	const perfectShrinkage = computeDomainShrinkage(perfectBatch);
	assert.equal(
		perfectShrinkage.space.alpha,
		1.0,
		`expected perfectly calibrated forecaster to score alpha=1.0, got ${perfectShrinkage.space.alpha}`,
	);
});
