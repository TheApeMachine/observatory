/**
 * Spatial Multimodal Workflows (`executeVisionGlance`, `executeHolodeckSimulation`),
 * extracted from `src/routes/index.tsx` to keep the main route modular.
 */

import {
	analyzeVisionImageFn,
	executeLlmTransformNode,
} from "../server/runtime-bridge";
import type {
	GraphNode,
	HolodeckSimulation,
	IdeaShard,
} from "./graph-ir";
import { captureScreenGlance, captureWebcamFrame } from "./vision-glance";

export interface VisionGlanceCtx {
	logWhisper: (msg: string) => void;
	getPrimaryLlmNode: () => GraphNode | null | undefined;
	playFoley: (
		kind: "artifact_click" | "shard_chime" | "gate_pulse" | "gesture_snap",
		pan?: number,
	) => void;
	enqueueUserGoal: (
		goal: string,
		opts?: { fromVoice?: boolean; speakReply?: boolean; keepDuplexAlive?: boolean },
	) => void;
	precipitateIdeaShards: (shards: IdeaShard[]) => void;
}

export async function executeVisionGlance(
	ctx: VisionGlanceCtx,
	source: "camera" | "screen",
	question = "Extract key structure, concepts, or diagrams.",
	action: "inspect" | "shard" | "pipeline" = "shard",
): Promise<string> {
	ctx.logWhisper(`👁 Taking single-frame ${source} glance…`);
	const shot =
		source === "screen"
			? await captureScreenGlance()
			: await captureWebcamFrame();
	if (!shot.ok || !shot.imageDataUrl) {
		return shot.error ?? `Could not capture ${source} frame.`;
	}
	const llm = ctx.getPrimaryLlmNode();
	const res = await analyzeVisionImageFn({
		data: {
			imageDataUrl: shot.imageDataUrl,
			prompt: question,
			baseUrl: llm?.config.baseUrl,
			model: llm?.config.model,
			apiKey: llm?.config.apiKey,
		},
	});
	const summary =
		(res.ok && res.analysis ? res.analysis.trim() : "") ||
		`Captured ${source} frame (${shot.width}x${shot.height}); vision model unavailable for deep parsing.`;
	ctx.playFoley("shard_chime", -0.45);
	if (action === "pipeline") {
		ctx.enqueueUserGoal(
			`Turn this ${source} sketch/screen capture into a live 3D pipeline on the board: ${summary}`,
			{ fromVoice: true, speakReply: false, keepDuplexAlive: true },
		);
		return `Captured ${source} glance and handed it to Biscuit to build a 3D pipeline: ${summary.slice(0, 180)}`;
	}
	if (action === "shard") {
		ctx.precipitateIdeaShards([
			{
				id: `shard-vis-${Date.now()}`,
				title: `${source === "screen" ? "Screen" : "Sketch"} Glance`,
				summary: summary.slice(0, 220),
				stage: "vapor",
				confidence: 0.92,
				goal: question,
				createdAt: Date.now(),
				updatedAt: Date.now(),
			},
		]);
	}
	return summary.slice(0, 420);
}

export interface HolodeckSimCtx {
	getHolodeck: () => HolodeckSimulation | null;
	setHolodeck: (sim: HolodeckSimulation | null) => void;
	getPrimaryLlmNode: () => GraphNode | null | undefined;
	playFoley: (
		kind: "artifact_click" | "shard_chime" | "gate_pulse" | "gesture_snap",
		pan?: number,
	) => void;
	flashCamSlate: (label: string, hardCut?: boolean) => void;
}

export async function executeHolodeckSimulation(
	ctx: HolodeckSimCtx,
	action: "start" | "poke_variable" | "status" | "clear",
	question?: string,
	variable?: string,
	value?: string,
): Promise<string> {
	if (action === "clear") {
		ctx.setHolodeck(null);
		return "Cleared the Holodeck parallel timelines.";
	}
	if (action === "status") {
		const cur = ctx.getHolodeck();
		if (!cur || !cur.active)
			return "No Holodeck simulation is currently active.";
		return cur.timelines
			.map(
				(t) =>
					`${t.name} (stress ${Math.round(t.stressScore * 100)}%): ${t.summary}`,
			)
			.join("\n");
	}
	const cur = ctx.getHolodeck();
	const q = (question || cur?.question || "Strategic decision").trim();
	const vars: Record<string, string> = { ...(cur?.variables ?? {}) };
	if (variable && value) vars[variable] = value;

	const stressed = Object.keys(vars).length > 0;
	let sim: HolodeckSimulation = {
		id: cur?.id ?? `hd-${Date.now()}`,
		question: q,
		active: true,
		variables: vars,
		updatedAt: Date.now(),
		timelines: [
			{
				id: "tl-base",
				name: "Baseline",
				kind: "baseline",
				summary: `Steady execution on "${q}"${
					stressed
						? ` under ${Object.entries(vars)
								.map(([k, v]) => `${k}=${v}`)
								.join(", ")}`
						: ""
				}.`,
				stressScore: stressed ? 0.45 : 0.22,
				nodes: [
					{ label: "Core Delivery", status: "ok", note: "On schedule" },
					{
						label: "Resource Burn",
						status: stressed ? "warn" : "ok",
						note: stressed ? "Tightening" : "Nominal",
					},
					{ label: "Risk Surface", status: "ok", note: "Contained" },
				],
			},
			{
				id: "tl-opt",
				name: "Optimistic",
				kind: "optimistic",
				summary: `Accelerated upside for "${q}" with strong compounding momentum.`,
				stressScore: stressed ? 0.25 : 0.12,
				nodes: [
					{ label: "Adoption", status: "ok", note: "Ahead of plan" },
					{ label: "Runway", status: "ok", note: "Expanding" },
					{
						label: "Scale Load",
						status: "warn",
						note: "Needs capacity watch",
					},
				],
			},
			{
				id: "tl-adv",
				name: "Warden Stress Test",
				kind: "adversarial",
				summary: `Adversarial breakdown of "${q}" targeting weakest assumptions first.`,
				stressScore: stressed ? 0.88 : 0.68,
				nodes: [
					{
						label: "Single Point of Failure",
						status: "crit",
						note: "Exposed under shock",
					},
					{
						label: "Dependency Bottleneck",
						status: stressed ? "crit" : "warn",
						note: "High sensitivity",
					},
					{
						label: "Fallback Plan",
						status: "warn",
						note: "Needs pre-commitment",
					},
				],
			},
		],
	};

	const llm = ctx.getPrimaryLlmNode();
	if (llm?.config.baseUrl && llm.config.model) {
		try {
			const res = await executeLlmTransformNode({
				data: {
					providerKind: llm.config.providerKind,
					apiSchema: llm.config.apiSchema,
					baseUrl: llm.config.baseUrl,
					model: llm.config.model,
					apiKey: llm.config.apiKey,
					apiKeyEnvVar: llm.config.apiKeyEnvVar,
					promptTemplate: `Simulate 3 counterfactual futures (baseline, optimistic, adversarial) for: "${q}". Perturbed variables: ${JSON.stringify(vars)}. Return a JSON array of 3 objects: [{"name":"...","kind":"baseline|optimistic|adversarial","summary":"1 sentence","stressScore":0.5,"nodes":[{"label":"...","status":"ok|warn|crit","note":"..."}]}].`,
					itemsJson: JSON.stringify([{ question: q, variables: vars }]),
				},
			});
			if (res.ok && res.recordsJson) {
				const parsed = JSON.parse(res.recordsJson) as Array<
					Partial<HolodeckSimulation["timelines"][number]>
				>;
				if (
					Array.isArray(parsed) &&
					parsed.length >= 3 &&
					parsed[0]?.summary
				) {
					sim = {
						...sim,
						timelines: parsed.slice(0, 3).map((tl, idx) => ({
							id: `tl-${idx}`,
							name: String(tl.name ?? sim.timelines[idx].name),
							kind:
								tl.kind === "baseline" ||
								tl.kind === "optimistic" ||
								tl.kind === "adversarial"
									? tl.kind
									: sim.timelines[idx].kind,
							summary: String(tl.summary ?? sim.timelines[idx].summary),
							stressScore: Math.max(
								0,
								Math.min(
									1,
									Number(tl.stressScore ?? sim.timelines[idx].stressScore),
								),
							),
							nodes:
								Array.isArray(tl.nodes) && tl.nodes.length > 0
									? tl.nodes.slice(0, 4).map((n) => ({
											label: String(n.label ?? "Factor"),
											status:
												n.status === "crit" || n.status === "warn"
													? n.status
													: "ok",
											note: String(n.note ?? ""),
										}))
									: sim.timelines[idx].nodes,
						})),
					};
				}
			}
		} catch {
			// Keep instant deterministic simulation
		}
	}

	ctx.setHolodeck(sim);
	ctx.playFoley("artifact_click", 0.5);
	ctx.flashCamSlate("HOLODECK · 3 PARALLEL TIMELINES");
	return sim.timelines
		.map(
			(t) =>
				`${t.name} (${Math.round(t.stressScore * 100)}% stress): ${t.summary}`,
		)
		.join(" ");
}
