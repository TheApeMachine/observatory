/**
 * Ambient Workshop Strip: Glance, Screen, Hand Gestures, Cognitive Lens,
 * Holodeck, Epistemic Tension, Forecast Ledger pill, Holographic Plates,
 * and floating Vapor/Liquid Idea Shards.
 */
import { For, Show } from "solid-js";
import type {
	CognitiveLens,
	EpistemicClaim,
	ForecastHypothesis,
	HolodeckSimulation,
	HolographicPlate,
	IdeaShard,
} from "../../lib/graph-ir";
import { GlyphEye, GlyphHand, GlyphScreen } from "./fui-glyphs";

export interface OsWorkshopStripProps {
	dimmed: boolean;
	handGesturesActive: boolean;
	headTrackActive: boolean;
	headTrackLocked: boolean;
	cognitiveLens: CognitiveLens;
	holodeck: HolodeckSimulation | null;
	epistemicClaims: EpistemicClaim[];
	forecasts: ForecastHypothesis[];
	plates: HolographicPlate[];
	activePlateId: string;
	ideaShards: IdeaShard[];
	onGlanceCamera: () => void;
	onGlanceScreen: () => void;
	onToggleHandGestures: () => void;
	onToggleHeadTrack: () => void;
	onRecenterHeadTrack: () => void;
	onResetCognitiveLens: () => void;
	onClearHolodeck: () => void;
	onOpenForecastLedger: () => void;
	onSwitchPlate: (plateName: string) => void;
	onCommitShard: (shard: IdeaShard, mode: "pipeline" | "portal") => void;
	onDismissShard: (shardId: string) => void;
}

export const OsWorkshopStrip = (props: OsWorkshopStripProps) => (
	<div
		class="ambient-workshop-strip"
		style={{
			position: "fixed",
			left: "18px",
			bottom: "86px",
			"z-index": "42",
			display: "flex",
			"flex-direction": "column",
			gap: "6px",
			"max-width": "340px",
			"pointer-events": props.dimmed ? "none" : "auto",
			opacity: props.dimmed ? "0.18" : "1",
			transition: "opacity 220ms ease",
		}}
	>
		<div
			style={{
				display: "flex",
				gap: "4px",
				"flex-wrap": "wrap",
				background: "rgba(6,11,20,0.82)",
				border: "1px solid rgba(56,189,248,0.22)",
				"border-radius": "10px",
				padding: "4px 6px",
				"backdrop-filter": "blur(14px)",
			}}
		>
			<button
				type="button"
				class="iso-speech-bubble__btn"
				style={{
					display: "inline-flex",
					"align-items": "center",
					gap: "5px",
				}}
				onClick={props.onGlanceCamera}
				title="Napkin-to-Hologram: grab a single webcam/Continuity Camera frame"
			>
				<GlyphEye size={13} /> Glance
			</button>
			<button
				type="button"
				class="iso-speech-bubble__btn"
				style={{
					display: "inline-flex",
					"align-items": "center",
					gap: "5px",
				}}
				onClick={props.onGlanceScreen}
				title="Screen-as-Peripheral-Context: glance at another monitor"
			>
				<GlyphScreen size={13} /> Screen
			</button>
			<button
				type="button"
				class="iso-speech-bubble__btn"
				style={{
					display: "inline-flex",
					"align-items": "center",
					gap: "5px",
					opacity: props.handGesturesActive ? "1" : "0.72",
				}}
				onClick={props.onToggleHandGestures}
				title="Toggle opt-in webcam Minority Report tabletop hand gestures"
			>
				<GlyphHand size={13} />{" "}
				{props.handGesturesActive ? "Gestures: ON" : "Gestures"}
			</button>
			<button
				type="button"
				class="iso-speech-bubble__btn"
				style={{
					display: "inline-flex",
					"align-items": "center",
					gap: "5px",
					opacity: props.headTrackActive ? "1" : "0.72",
					color: props.headTrackLocked ? "#38bdf8" : undefined,
				}}
				onClick={props.onToggleHeadTrack}
				title="Head-Coupled Off-Axis 3D Window Mode (local MediaPipe GPU FaceLandmarker)"
			>
				◈ {props.headTrackActive ? (props.headTrackLocked ? "3D Window ●" : "3D Window…") : "3D Window"}
			</button>
			<Show when={props.headTrackActive}>
				<button
					type="button"
					class="iso-speech-bubble__btn"
					onClick={props.onRecenterHeadTrack}
					title="Recenter neutral sitting eye position for 3D Window Mode"
				>
					⌖ Zero
				</button>
			</Show>
			<Show when={props.cognitiveLens !== "default"}>
				<button
					type="button"
					class="iso-speech-bubble__btn"
					onClick={props.onResetCognitiveLens}
					title="Click to reset Cognitive Mirror lens"
				>
					◈ {props.cognitiveLens.replace(/_/g, " ")} ✕
				</button>
			</Show>
			<Show when={props.holodeck?.active}>
				<button
					type="button"
					class="iso-speech-bubble__btn"
					onClick={props.onClearHolodeck}
					title="Clear active 3-timeline Holodeck simulation"
				>
					◰ Holodeck ✕
				</button>
			</Show>
			<Show when={props.epistemicClaims.length > 0}>
				<span
					style={{
						"font-size": "11px",
						color: "#fbbf24",
						padding: "2px 4px",
					}}
				>
					⚡{" "}
					{props.epistemicClaims.filter((c) => c.status === "contested").length}{" "}
					tension ·{" "}
					{props.epistemicClaims.filter((c) => c.status === "unknown").length}{" "}
					gaps
				</span>
			</Show>
			<button
				type="button"
				onClick={props.onOpenForecastLedger}
				title="Open Forecast Ledger (I&W Superforecasting Calibration)"
				style={{
					background: "rgba(52,211,153,0.14)",
					color: "#6ee7b7",
					border: "1px solid rgba(52,211,153,0.35)",
					"border-radius": "6px",
					padding: "2px 8px",
					"font-size": "11px",
					cursor: "pointer",
				}}
			>
				◎ Forecasts (
				{props.forecasts.filter((f) => f.status === "active").length})
			</button>
		</div>
		<Show when={props.plates.length > 1}>
			<div
				style={{
					display: "flex",
					gap: "4px",
					"flex-wrap": "wrap",
					background: "rgba(7,13,24,0.78)",
					border: "1px solid rgba(56,189,248,0.22)",
					"border-radius": "10px",
					padding: "4px 6px",
					"backdrop-filter": "blur(12px)",
				}}
			>
				<For each={props.plates}>
					{(pl) => (
						<button
							type="button"
							class="iso-speech-bubble__btn"
							style={{
								opacity: pl.id === props.activePlateId ? "1" : "0.6",
								"font-weight": pl.id === props.activePlateId ? "700" : "400",
							}}
							onClick={() => props.onSwitchPlate(pl.name)}
						>
							◫ {pl.name}
						</button>
					)}
				</For>
			</div>
		</Show>
		<For
			each={props.ideaShards.filter((s) => s.stage !== "solid").slice(-3)}
		>
			{(sh) => (
				<div
					style={{
						background: "rgba(10,16,30,0.82)",
						border:
							sh.stage === "liquid"
								? "1px solid rgba(34,211,238,0.42)"
								: "1px solid rgba(167,139,250,0.34)",
						"border-radius": "10px",
						padding: "7px 10px",
						"backdrop-filter": "blur(14px)",
						"font-size": "12px",
						color: "#e2e8f0",
					}}
				>
					<div
						style={{
							display: "flex",
							"justify-content": "space-between",
							gap: "8px",
							"align-items": "center",
						}}
					>
						<span style={{ "font-weight": "600" }}>
							{sh.stage === "liquid" ? "◈" : "◇"} {sh.title}
						</span>
						<span
							style={{
								"font-size": "10px",
								opacity: "0.7",
								"text-transform": "uppercase",
							}}
						>
							{sh.stage}
						</span>
					</div>
					<div
						style={{
							opacity: "0.78",
							"margin-top": "2px",
							"line-height": "1.3",
						}}
					>
						{sh.evidence?.[0] ?? sh.summary}
					</div>
					<div style={{ display: "flex", gap: "5px", "margin-top": "6px" }}>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							onClick={() => props.onCommitShard(sh, "pipeline")}
						>
							⚡ Pipeline
						</button>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							onClick={() => props.onCommitShard(sh, "portal")}
						>
							▣ Portal
						</button>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							onClick={() => props.onDismissShard(sh.id)}
						>
							✕
						</button>
					</div>
				</div>
			)}
		</For>
	</div>
);
