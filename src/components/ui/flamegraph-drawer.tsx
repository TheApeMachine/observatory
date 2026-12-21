import { For, Show } from "solid-js";
import type { ExecutionLatencySpan, OsTask } from "../../lib/graph-ir";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

interface FlamegraphDrawerProps {
	tasks: OsTask[];
	voiceSpans: ExecutionLatencySpan[];
	onHoverNode?: (nodeId: string | null) => void;
	onClose: () => void;
}

const SPAN_COLORS: Record<ExecutionLatencySpan["kind"], string> = {
	agent_turn: "#38bdf8",
	tool: "#a78bfa",
	voice_vad: "#94a3b8",
	voice_asr: "#22d3ee",
	voice_llm: "#fbbf24",
	voice_tts: "#34d399",
};

export const FlamegraphDrawer = (props: FlamegraphDrawerProps) => {
	const allAgentSpans = () =>
		props.tasks
			.flatMap((t) =>
				(t.latencySpans ?? []).map((sp) => ({
					...sp,
					taskTitle: t.title,
				})),
			)
			.sort((a, b) => b.startedAt - a.startedAt)
			.slice(0, 24);

	const maxDur = (list: ExecutionLatencySpan[]) =>
		Math.max(250, ...list.map((s) => s.durationMs));

	return (
		<div
			class="os-deck-card"
			style={{
				position: "fixed",
				left: "20px",
				bottom: "92px",
				width: "460px",
				"max-height": "360px",
				"overflow-y": "auto",
				"z-index": "82",
				padding: "12px 14px",
				display: "flex",
				"flex-direction": "column",
				gap: "10px",
				"backdrop-filter": "blur(18px)",
			}}
		>
			<div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
				<Status.Badge level="ok">MISSION FLAMEGRAPH & LATENCY</Status.Badge>
				<Control.Button variant="ghost" onClick={props.onClose}>
					✕
				</Control.Button>
			</div>

			<div style={{ display: "flex", "flex-direction": "column", gap: "5px" }}>
				<Typography.Mono>Voice Cascade (VAD → ASR → LLM TTFT → TTS TTFA)</Typography.Mono>
				<Show
					when={props.voiceSpans.length > 0}
					fallback={<Typography.Mono>No live voice cascade metrics yet.</Typography.Mono>}
				>
					<For each={props.voiceSpans}>
						{(sp) => (
							<div style={{ display: "flex", "align-items": "center", gap: "8px", "font-size": "11px" }}>
								<span style={{ width: "92px", opacity: 0.8 }}>{sp.label}</span>
								<div style={{ flex: "1", height: "10px", background: "rgba(15,23,42,0.7)", "border-radius": "5px", overflow: "hidden" }}>
									<div
										style={{
											height: "100%",
											width: `${Math.min(100, Math.max(4, (sp.durationMs / maxDur(props.voiceSpans)) * 100))}%`,
											background: SPAN_COLORS[sp.kind],
										}}
									/>
								</div>
								<span style={{ width: "54px", "text-align": "right" }}>{Math.round(sp.durationMs)}ms</span>
							</div>
						)}
					</For>
				</Show>
			</div>

			<div style={{ display: "flex", "flex-direction": "column", gap: "5px", "border-top": "1px solid rgba(148,163,184,0.18)", "padding-top": "8px" }}>
				<Typography.Mono>Parallel Agent Execution Spans</Typography.Mono>
				<Show
					when={allAgentSpans().length > 0}
					fallback={<Typography.Mono>Run an agent task to inspect turn durations & tokens/sec.</Typography.Mono>}
				>
					<For each={allAgentSpans()}>
						{(sp) => (
							<div
								role="listitem"
								onMouseEnter={() => props.onHoverNode?.(sp.nodeId ?? null)}
								onMouseLeave={() => props.onHoverNode?.(null)}
								style={{ display: "flex", "align-items": "center", gap: "8px", "font-size": "11px", cursor: "pointer" }}
							>
								<span style={{ width: "120px", overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>
									{sp.label}
								</span>
								<div style={{ flex: "1", height: "10px", background: "rgba(15,23,42,0.7)", "border-radius": "5px", overflow: "hidden" }}>
									<div
										style={{
											height: "100%",
											width: `${Math.min(100, Math.max(6, (sp.durationMs / maxDur(allAgentSpans())) * 100))}%`,
											background: SPAN_COLORS[sp.kind],
										}}
									/>
								</div>
								<span style={{ width: "92px", "text-align": "right", opacity: 0.85 }}>
									{Math.round(sp.durationMs)}ms{sp.tokensPerSec ? ` · ${sp.tokensPerSec}t/s` : ""}
								</span>
							</div>
						)}
					</For>
				</Show>
			</div>
		</div>
	);
};
