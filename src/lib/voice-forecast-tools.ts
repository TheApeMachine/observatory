/**
 * Voice tool handlers for the Autonomous I&W Forecast Ledger (`os_forecast_ledger`)
 * and Epistemic Observatory (`os_epistemic_map`), extracted from `src/routes/index.tsx`
 * to keep the main route modular and Forge-friendly.
 */

import {
	buildForecastHolodeck,
	clampProbability,
	computeCalibrationStats,
} from "./forecast-engine";
import type {
	EpistemicClaim,
	ForecastHypothesis,
	HolodeckSimulation,
} from "./graph-ir";

export interface ForecastEpistemicVoiceCtx {
	getForecasts: () => ForecastHypothesis[];
	upsertForecasts: (incoming: ForecastHypothesis[]) => void;
	openOrUpdateForecastLedgerPortal: (
		list: ForecastHypothesis[],
		openModal: boolean,
	) => string;
	setHolodeck: (sim: HolodeckSimulation | null) => void;
	triggerIdleMissionNow: (manual: boolean) => Promise<void>;
	getEpistemicClaims: () => EpistemicClaim[];
	setEpistemicClaims: (
		updater: (prev: EpistemicClaim[]) => EpistemicClaim[],
	) => void;
	enqueueUserGoal: (
		goal: string,
		opts?: { fromVoice?: boolean; speakReply?: boolean; keepDuplexAlive?: boolean },
	) => void;
	playFoley: (
		kind: "artifact_click" | "shard_chime" | "gate_pulse" | "gesture_snap",
		pan?: number,
	) => void;
}

export function handleForecastOrEpistemicVoiceTool(
	name: string,
	args: Record<string, unknown>,
	ctx: ForecastEpistemicVoiceCtx,
): string | null {
	if (name === "os_forecast_ledger") {
		const action = String(args.action ?? "list").toLowerCase();
		const list = ctx.getForecasts();
		const active = list.filter((f) => f.status === "active");
		const stats = computeCalibrationStats(list);
		if (action === "open_portal") {
			ctx.openOrUpdateForecastLedgerPortal(list, true);
			return `Opened the Forecast Ledger App Portal (${active.length} active hypotheses, ${stats.resolvedCount} resolved${stats.brierSkillScore !== null ? `, Brier Skill Score ${(stats.brierSkillScore * 100).toFixed(1)}%` : ""}).`;
		}
		if (action === "holodeck") {
			const q = String(args.query ?? "").trim().toLowerCase();
			const target =
				active.find(
					(f) =>
						f.id.toLowerCase() === q ||
						(q && f.question.toLowerCase().includes(q)),
				) ??
				[...active].sort(
					(a, b) =>
						Math.abs(b.probability - b.baseRate) -
						Math.abs(a.probability - a.baseRate),
				)[0];
			if (!target) {
				return "No active forecast hypotheses yet to project into the Holodeck.";
			}
			ctx.setHolodeck(buildForecastHolodeck(target));
			ctx.playFoley("shard_chime", 0.45);
			return `Projected "${target.question}" (P=${Math.round(target.probability * 100)}%) into 3 Holodeck branches: Baseline, Escalation, and Warden Tail Risk.`;
		}
		if (action === "log_pilot_estimate") {
			const q = String(args.query ?? "").trim().toLowerCase();
			const target =
				active.find(
					(f) =>
						f.id.toLowerCase() === q ||
						(q && f.question.toLowerCase().includes(q)),
				) ?? active[0];
			if (!target)
				return "No active forecast hypothesis to log a pilot estimate on.";
			const rawP = Number(args.probability);
			if (!Number.isFinite(rawP))
				return "Specify a probability between 1% and 99%.";
			const normP = clampProbability(rawP > 1 ? rawP / 100 : rawP);
			ctx.upsertForecasts([
				{
					...target,
					pilotEstimate: {
						p: normP,
						updatedAt: Date.now(),
						note:
							typeof args.premortem === "string"
								? args.premortem.trim()
								: undefined,
					},
					updatedAt: Date.now(),
				},
			]);
			return `Logged Pilot estimate ${Math.round(normP * 100)}% vs Observatory ${Math.round(target.probability * 100)}% on "${target.question}".`;
		}
		if (action === "log_premortem") {
			const q = String(args.query ?? "").trim().toLowerCase();
			const target =
				active.find(
					(f) =>
						f.id.toLowerCase() === q ||
						(q && f.question.toLowerCase().includes(q)),
				) ?? active[0];
			if (!target)
				return "No active forecast hypothesis to attach a pre-mortem to.";
			const pm = String(args.premortem ?? "").trim();
			if (!pm) return "Provide the pre-mortem reasoning.";
			const extraSig = String(args.missingSignal ?? "").trim();
			const nextMissing = extraSig
				? [...new Set([...(target.missingSignals ?? []), extraSig])].slice(0, 6)
				: target.missingSignals;
			ctx.upsertForecasts([
				{
					...target,
					wardenCounterCase: target.wardenCounterCase
						? `${target.wardenCounterCase} | Pilot Pre-Mortem: ${pm}`
						: `Pilot Pre-Mortem: ${pm}`,
					falsificationTrigger: target.falsificationTrigger || pm,
					missingSignals: nextMissing,
					updatedAt: Date.now(),
				},
			]);
			return `Recorded Pilot pre-mortem on "${target.question}"${extraSig ? ` and spawned hollow unknown pedestal for "${extraSig}"` : ""}.`;
		}
		if (action === "run_cycle") {
			void ctx.triggerIdleMissionNow(true);
			return "Triggered an immediate I&W Idle Intelligence Cycle.";
		}
		if (active.length === 0 && stats.resolvedCount === 0) {
			return "No active forecast hypotheses yet. Idle Mind will formulate falsifiable forecasts as multi-domain signals converge.";
		}
		const bss =
			stats.brierSkillScore !== null
				? `Rolling Brier Skill Score: ${(stats.brierSkillScore * 100).toFixed(1)}% across ${stats.resolvedCount} resolved.`
				: `${stats.resolvedCount} resolved forecasts so far.`;
		const top = active
			.slice(0, 5)
			.map(
				(f) =>
					`"${f.question}" P=${Math.round(f.probability * 100)}% (base ${Math.round(f.baseRate * 100)}%, ${f.independentSourceCount} indep. sources)`,
			)
			.join("; ");
		return `${active.length} active hypotheses. ${bss}${top ? ` Top: ${top}.` : ""}`;
	}

	if (name === "os_epistemic_map") {
		const action = String(args.action ?? "list").toLowerCase();
		if (action === "list" || action === "brief_changes") {
			const list = ctx.getEpistemicClaims();
			if (list.length === 0) return "No epistemic claims mapped yet.";
			const contested = list.filter((c) => c.status === "contested");
			const unknowns = list.filter((c) => c.status === "unknown");
			return `${list.length} claims total. ${contested.length} contested friction arc(s): ${
				contested
					.slice(0, 3)
					.map((c) => c.statement)
					.join("; ") || "none"
			}. ${unknowns.length} hollow unknown pedestal(s): ${
				unknowns
					.slice(0, 3)
					.map((c) => c.statement)
					.join("; ") || "none"
			}.`;
		}
		const statement = String(args.statement ?? "").trim();
		const source = String(args.source ?? "Conversation").trim();
		if (action === "fill_gap") {
			const gap =
				ctx
					.getEpistemicClaims()
					.find(
						(c) =>
							c.status === "unknown" &&
							(!statement ||
								c.statement.toLowerCase().includes(statement.toLowerCase())),
					) ?? ctx.getEpistemicClaims().find((c) => c.status === "unknown");
			if (!gap) return "No hollow unknown pedestals to fill.";
			ctx.enqueueUserGoal(
				`Send Pathfinder to verify and fill this epistemic unknown gap: "${gap.statement}"`,
				{ fromVoice: true, speakReply: false, keepDuplexAlive: true },
			);
			return `Dispatched Pathfinder to verify unknown pedestal: "${gap.statement}".`;
		}
		if (!statement) return "Statement is required.";
		const now = Date.now();
		if (action === "add_unknown") {
			const unk: EpistemicClaim = {
				id: `claim-${now}`,
				statement,
				source,
				confidence: 0,
				status: "unknown",
				createdAt: now,
				updatedAt: now,
			};
			ctx.setEpistemicClaims((prev) => [...prev.slice(-39), unk]);
			ctx.playFoley("shard_chime", 0.3);
			return `Placed hollow unknown pedestal: "${statement}".`;
		}
		if (action === "add_contradiction") {
			const q = String(args.contradictsStatement ?? "").toLowerCase();
			const target = ctx
				.getEpistemicClaims()
				.find((c) => (q ? c.statement.toLowerCase().includes(q) : true));
			const newId = `claim-${now}`;
			const contested: EpistemicClaim = {
				id: newId,
				statement,
				source,
				confidence: 0.7,
				status: "contested",
				contradictsIds: target ? [target.id] : [],
				createdAt: now,
				updatedAt: now,
			};
			ctx.setEpistemicClaims((prev) =>
				[
					...prev.map((c) =>
						target && c.id === target.id
							? {
									...c,
									status: "contested" as const,
									contradictsIds: [...(c.contradictsIds ?? []), newId],
									updatedAt: now,
								}
							: c,
					),
					contested,
				].slice(-40),
			);
			ctx.playFoley("gate_pulse", 0.4);
			return `Wired glowing amber friction arc between "${statement}" (${source}) and "${target?.statement ?? "prior claim"}".`;
		}
		const claim: EpistemicClaim = {
			id: `claim-${now}`,
			statement,
			source,
			confidence: 0.85,
			status: "verified",
			createdAt: now,
			updatedAt: now,
		};
		ctx.setEpistemicClaims((prev) => [...prev.slice(-39), claim]);
		ctx.playFoley("shard_chime", 0);
		return `Mapped verified epistemic claim: "${statement}" (${source}).`;
	}

	return null;
}
