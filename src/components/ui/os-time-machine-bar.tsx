/**
 * Spatial 4D Time Machine Scrubber Bar (persistent checkpoints + Restore + Fork as Ghost).
 */
import { Show } from "solid-js";
import type { TimeMachineCheckpoint } from "../../lib/graph-ir";
import { Control } from "./control";

export interface OsTimeMachineBarProps {
	open: boolean;
	checkpoints: TimeMachineCheckpoint[];
	idx: number;
	diff: {
		added: unknown[];
		changed: unknown[];
		removed: unknown[];
	} | null;
	onScrub: (idx: number) => void;
	onRestore: (cp: TimeMachineCheckpoint) => void;
	onForkGhost: (cp: TimeMachineCheckpoint) => void;
	onClose: () => void;
}

export const OsTimeMachineBar = (props: OsTimeMachineBarProps) => {
	const currentCheckpoint = () => {
		const cps = props.checkpoints;
		const i = props.idx < 0 ? cps.length - 1 : props.idx;
		return cps[i];
	};

	return (
		<Show when={props.open && props.checkpoints.length > 0}>
			<div
				class="os-deck-card"
				style={{
					position: "fixed",
					bottom: "74px",
					left: "50%",
					transform: "translateX(-50%)",
					"z-index": "65",
					"min-width": "520px",
					display: "flex",
					"align-items": "center",
					gap: "10px",
					padding: "8px 14px",
					"backdrop-filter": "blur(18px)",
				}}
			>
				<span
					style={{
						"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
						"font-size": "11px",
						color: "#FBBF24",
					}}
				>
					◷ 4D
				</span>
				<input
					type="range"
					min={0}
					max={Math.max(0, props.checkpoints.length - 1)}
					value={props.idx < 0 ? props.checkpoints.length - 1 : props.idx}
					onInput={(e) => props.onScrub(Number(e.currentTarget.value))}
					style={{ flex: "1" }}
					aria-label="Scrub 4D graph history timeline"
				/>
				<span
					style={{
						"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
						"font-size": "11px",
						color: "rgba(255,255,255,0.85)",
						"white-space": "nowrap",
					}}
				>
					{(() => {
						const cp = currentCheckpoint();
						const d = props.diff;
						const diffTag = d
							? ` (+${d.added.length} ~${d.changed.length} -${d.removed.length})`
							: "";
						return `${cp?.label ?? "Checkpoint"}${diffTag}`;
					})()}
				</span>
				<Control.Button
					variant="ghost"
					onClick={() => {
						const cp = currentCheckpoint();
						if (cp) props.onRestore(cp);
					}}
				>
					↺ Restore
				</Control.Button>
				<Control.Button
					variant="ghost"
					onClick={() => {
						const cp = currentCheckpoint();
						if (cp) props.onForkGhost(cp);
					}}
				>
					⑂ Fork Ghost
				</Control.Button>
				<Control.Button variant="ghost" onClick={props.onClose}>
					✕
				</Control.Button>
			</div>
		</Show>
	);
};
