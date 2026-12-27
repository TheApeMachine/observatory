/**
 * Leap 6 — Self-Evolving Ergonomics ("The Cockpit That Learns Its Pilot").
 *
 * Tracks recurring user friction patterns for Invisible Micro-Tool Synthesis
 * and organically adapts verbosity, proactivity, and humor from real behavior
 * (barge-ins, skipped briefings, deep brainstorms, eclipse sessions).
 */

import type {
	PilotErgonomicsProfile,
	PilotFrictionPattern,
} from "./graph-ir";
import { tokenizeMemoryText } from "./memory-graph";

export function defaultPilotErgonomics(): PilotErgonomicsProfile {
	return {
		frictionPatterns: [],
		bargeInCount: 0,
		morningReelSkips: 0,
		deepBrainstormTurns: 0,
		eclipseSessions: 0,
		preferredVerbosity: "balanced",
		proactivity: "balanced",
		humorLevel: 0.35,
		updatedAt: Date.now(),
	};
}

/** Record a recurring workflow/prompt; returns updated profile + any pattern ready for synthesis (count >= 3). */
export function recordPilotFriction(
	profile: PilotErgonomicsProfile,
	prompt: string,
): {
	next: PilotErgonomicsProfile;
	readyForMicroTool: PilotFrictionPattern | null;
} {
	const toks = tokenizeMemoryText(prompt).slice(0, 3);
	if (toks.length < 2) {
		return { next: profile, readyForMicroTool: null };
	}
	const slug = toks.sort().join("-");
	const now = Date.now();
	const list = [...profile.frictionPatterns];
	const idx = list.findIndex((p) => p.slug === slug);
	let updatedItem: PilotFrictionPattern;
	if (idx >= 0) {
		const prev = list[idx];
		updatedItem = {
			...prev,
			count: prev.count + 1,
			lastSeenAt: now,
			samplePrompts: [...prev.samplePrompts.slice(-3), prompt.slice(0, 140)],
		};
		list[idx] = updatedItem;
	} else {
		updatedItem = {
			slug,
			label: toks.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" "),
			count: 1,
			lastSeenAt: now,
			samplePrompts: [prompt.slice(0, 140)],
		};
		list.push(updatedItem);
	}

	const next: PilotErgonomicsProfile = {
		...profile,
		frictionPatterns: list.slice(-24),
		updatedAt: now,
	};
	const ready =
		updatedItem.count >= 3 && !updatedItem.synthesizedPortalId
			? updatedItem
			: null;
	return { next, readyForMicroTool: ready };
}

export function adaptCadenceFromSignal(
	profile: PilotErgonomicsProfile,
	signal: "barge_in" | "skip_reel" | "long_brainstorm" | "eclipse",
): PilotErgonomicsProfile {
	const next = { ...profile, updatedAt: Date.now() };
	if (signal === "barge_in") {
		next.bargeInCount += 1;
		if (next.bargeInCount >= 3) next.preferredVerbosity = "terse";
	} else if (signal === "skip_reel") {
		next.morningReelSkips += 1;
		if (next.morningReelSkips >= 2) next.proactivity = "quiet";
	} else if (signal === "long_brainstorm") {
		next.deepBrainstormTurns += 1;
		if (next.deepBrainstormTurns >= 4 && next.bargeInCount < 3) {
			next.preferredVerbosity = "expansive";
		}
		next.humorLevel = Math.min(0.75, Number((next.humorLevel + 0.05).toFixed(2)));
	} else if (signal === "eclipse") {
		next.eclipseSessions += 1;
		next.proactivity = "quiet";
	}
	return next;
}

export function formatErgonomicsForBrain(profile: PilotErgonomicsProfile): string {
	const humorPct = Math.round(profile.humorLevel * 100);
	const topFriction = profile.frictionPatterns
		.filter((f) => f.count >= 2 && !f.synthesizedPortalId)
		.slice(0, 2)
		.map((f) => `${f.label} (${f.count}x)`)
		.join(", ");
	return [
		`verbosity=${profile.preferredVerbosity}`,
		`proactivity=${profile.proactivity}`,
		`humor=${humorPct}%`,
		topFriction ? `recurring_friction=[${topFriction}]` : "",
	]
		.filter(Boolean)
		.join(" | ");
}
