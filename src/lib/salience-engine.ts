/**
 * Behavioral Soul — Salience & Energy Model ("The Quiet Workshop").
 *
 * Governs unscripted initiative with taste:
 *  - Curiosity rises gently when threads have unresolved friction arcs / unknowns
 *  - Drops immediately during Deep-Work Eclipse or when suggestions are ignored
 *  - Peaks during natural transitions (morning arrival, G2 walk return, commit done)
 */

import {
	SIGNIFICANT_MIN_DOMAINS,
	SIGNIFICANT_SHIFT_THRESHOLD,
	TARGET_ACTIVE_HYPOTHESES,
} from "./forecast-engine";
import type {
	CuriosityThread,
	EpistemicClaim,
	ForecastHypothesis,
} from "./graph-ir";

export type TransitionMoment =
	| "morning"
	| "desk_return"
	| "commit_done"
	| "idle_breath";

export interface SalienceState {
	energy: number; // 0..1
	curiosity: number; // 0..1
	ignoredSuggestions: number;
	inEclipse: boolean;
	lastTransitionKind: TransitionMoment | null;
	lastTransitionAt: number;
	lastInitiativeAt: number;
}

export function createInitialSalience(): SalienceState {
	return {
		energy: 0.55,
		curiosity: 0.4,
		ignoredSuggestions: 0,
		inEclipse: false,
		lastTransitionKind: "morning",
		lastTransitionAt: Date.now(),
		lastInitiativeAt: 0,
	};
}

export function stepSalience(
	prev: SalienceState,
	input: {
		threads: CuriosityThread[];
		claims: EpistemicClaim[];
		forecasts?: ForecastHypothesis[];
		inEclipse: boolean;
		now?: number;
	},
): SalienceState {
	const now = input.now ?? Date.now();
	if (input.inEclipse) {
		return {
			...prev,
			inEclipse: true,
			energy: Math.max(0.05, prev.energy * 0.4),
			curiosity: Math.max(0.08, prev.curiosity * 0.5),
		};
	}

	const contestedCount = input.claims.filter((c) => c.status === "contested").length;
	const unknownCount = input.claims.filter((c) => c.status === "unknown").length;
	const activeThreads = input.threads.filter(
		(t) => t.lifecycle === "spark" || t.lifecycle === "exploring" || t.lifecycle === "active",
	).length;

	const activeForecasts = (input.forecasts ?? []).filter(
		(f) => f.status === "active",
	);
	const dueForecastCount = activeForecasts.filter(
		(f) => Number.isFinite(f.resolvesAt) && f.resolvesAt <= now,
	).length;
	const missingSignalsCount = activeForecasts.reduce(
		(acc, f) => acc + (f.missingSignals?.length ?? 0),
		0,
	);
	const avgUncertainty =
		activeForecasts.length > 0
			? activeForecasts.reduce(
					(acc, f) => acc + 4 * f.probability * (1 - f.probability),
					0,
				) / activeForecasts.length
			: 0;
	const forecastPull = Math.min(
		0.45,
		dueForecastCount * 0.28 +
			missingSignalsCount * 0.06 +
			avgUncertainty * 0.14 +
			(activeForecasts.length < TARGET_ACTIVE_HYPOTHESES ? 0.14 : 0),
	);

	const tensionPull = Math.min(
		0.55,
		contestedCount * 0.14 +
			unknownCount * 0.08 +
			activeThreads * 0.06 +
			forecastPull,
	);
	const ignorePenalty = Math.min(0.65, prev.ignoredSuggestions * 0.28);
	const recentTransitionBoost =
		now - prev.lastTransitionAt < 90_000 ? 0.24 : 0;

	const curiosity = Math.max(
		0.05,
		Math.min(1, 0.25 + tensionPull + recentTransitionBoost - ignorePenalty),
	);
	const energy = Math.max(
		0.08,
		Math.min(1, prev.energy * 0.85 + (0.55 + recentTransitionBoost - ignorePenalty) * 0.15),
	);

	return {
		...prev,
		inEclipse: false,
		energy: Number(energy.toFixed(2)),
		curiosity: Number(curiosity.toFixed(2)),
	};
}

export function noteTransitionMoment(
	prev: SalienceState,
	kind: TransitionMoment,
	now = Date.now(),
): SalienceState {
	return {
		...prev,
		lastTransitionKind: kind,
		lastTransitionAt: now,
		energy: Math.min(1, Number((prev.energy + 0.25).toFixed(2))),
		curiosity: Math.min(1, Number((prev.curiosity + 0.18).toFixed(2))),
	};
}

export function noteSuggestionIgnored(prev: SalienceState): SalienceState {
	const ignored = prev.ignoredSuggestions + 1;
	return {
		...prev,
		ignoredSuggestions: ignored,
		curiosity: Math.max(0.05, Number((prev.curiosity * 0.5).toFixed(2))),
	};
}

export function noteSuggestionEngaged(prev: SalienceState): SalienceState {
	return {
		...prev,
		ignoredSuggestions: 0,
		energy: Math.min(1, Number((prev.energy + 0.12).toFixed(2))),
	};
}

export function shouldTakeInitiative(
	state: SalienceState,
	now = Date.now(),
): { allowed: boolean; score: number; reason: string } {
	if (state.inEclipse) {
		return { allowed: false, score: 0, reason: "Deep-Work Eclipse active" };
	}
	if (state.ignoredSuggestions >= 2) {
		return {
			allowed: false,
			score: 0.1,
			reason: "Pilot ignored recent suggestions; staying quiet",
		};
	}
	const cooldownMs = 45_000;
	if (state.lastInitiativeAt > 0 && now - state.lastInitiativeAt < cooldownMs) {
		return { allowed: false, score: 0.2, reason: "Respecting quiet workshop cooldown" };
	}
	const score = Number((state.energy * 0.45 + state.curiosity * 0.55).toFixed(2));
	const allowed = score >= 0.42;
	return {
		allowed,
		score,
		reason: allowed
			? state.lastTransitionKind
				? `Natural transition (${state.lastTransitionKind})`
				: "High curiosity salience"
			: "Salience below quiet-workshop threshold",
	};
}

export function formatSalienceForBrain(state: SalienceState): string {
	return `energy=${Math.round(state.energy * 100)}% | curiosity=${Math.round(state.curiosity * 100)}% | eclipse=${state.inEclipse ? "ON" : "OFF"} | ignored=${state.ignoredSuggestions}${state.lastTransitionKind ? ` | transition=${state.lastTransitionKind}` : ""}`;
}

/**
 * Quiet-by-default I&W salience gate: only nudges the pilot (or flashes a crisp
 * G2 HUD `ARCH` glint) when a hypothesis experiences a sharp probability delta
 * (`|Δp| >= 0.15`) backed by `>= 2` genuinely independent signal domains.
 */
export function shouldNudgeForForecastShift(
	state: SalienceState,
	shift: { delta: number; domainsCount: number },
): { allowed: boolean; reason: string } {
	if (state.inEclipse) {
		return { allowed: false, reason: "Deep-Work Eclipse active" };
	}
	if (Math.abs(shift.delta) < SIGNIFICANT_SHIFT_THRESHOLD) {
		return { allowed: false, reason: "Probability delta below 15pp threshold" };
	}
	if (shift.domainsCount < SIGNIFICANT_MIN_DOMAINS) {
		return {
			allowed: false,
			reason: "Requires >=2 independent signal domains to interrupt",
		};
	}
	return {
		allowed: true,
		reason: `High-salience ${shift.delta >= 0 ? "+" : ""}${Math.round(shift.delta * 100)}pp shift across ${shift.domainsCount} independent domains`,
	};
}
