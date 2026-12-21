import { createSignal, For, Show } from "solid-js";
import type { OsMemoryEntry } from "../../lib/graph-ir";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

interface MemoryLensProps {
	memory: OsMemoryEntry;
	allMemories: OsMemoryEntry[];
	onClose: () => void;
	onUpdate: (updated: OsMemoryEntry) => void;
	onDelete: (id: string) => void;
	onSendToAgent: (memory: OsMemoryEntry) => void;
}

export const MemoryLens = (props: MemoryLensProps) => {
	const [editing, setEditing] = createSignal(false);
	const [draftVal, setDraftVal] = createSignal(props.memory.value);

	const linked = () => {
		const ids = new Set(props.memory.links ?? []);
		return props.allMemories.filter((m) => m.id !== props.memory.id && (ids.has(m.id) || m.category === props.memory.category)).slice(0, 5);
	};

	return (
		<div
			class="os-deck-card"
			style={{
				position: "fixed",
				right: "20px",
				top: "82px",
				width: "340px",
				"z-index": "86",
				padding: "14px",
				display: "flex",
				"flex-direction": "column",
				gap: "10px",
				"backdrop-filter": "blur(18px)",
			}}
		>
			<div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
				<Status.Badge level="ok">
					MEMORY LENS · {props.memory.category.toUpperCase()}
				</Status.Badge>
				<Control.Button variant="ghost" onClick={props.onClose}>
					✕
				</Control.Button>
			</div>

			<Typography.Title>{props.memory.key}</Typography.Title>
			<Typography.Mono>
				Hits: {props.memory.hitCount ?? 0} · Source: {props.memory.sourceAgent ?? "OS"}
			</Typography.Mono>

			<Show
				when={editing()}
				fallback={<Typography.Paragraph>{props.memory.value}</Typography.Paragraph>}
			>
				<textarea
					rows={4}
					value={draftVal()}
					onInput={(e) => setDraftVal(e.currentTarget.value)}
					style={{
						width: "100%",
						background: "rgba(4, 8, 16, 0.72)",
						color: "#e2e8f0",
						border: "1px solid rgba(56,189,248,0.35)",
						"border-radius": "8px",
						padding: "8px",
						"font-size": "12px",
					}}
				/>
			</Show>

			<Show when={linked().length > 0}>
				<div style={{ display: "flex", "flex-direction": "column", gap: "4px" }}>
					<Typography.Mono>Constellation Neighbors</Typography.Mono>
					<For each={linked()}>
						{(lm) => (
							<div style={{ "font-size": "11px", opacity: 0.82, padding: "2px 0" }}>
								✦ {lm.key} ({lm.category})
							</div>
						)}
					</For>
				</div>
			</Show>

			<div class="choice-row">
				<Control.Button
					variant="primary"
					onClick={() => props.onSendToAgent(props.memory)}
				>
					Send to Agent
				</Control.Button>
				<Control.Button
					variant="ghost"
					onClick={() => {
						if (editing()) {
							props.onUpdate({ ...props.memory, value: draftVal(), updatedAt: Date.now() });
							setEditing(false);
						} else {
							setDraftVal(props.memory.value);
							setEditing(true);
						}
					}}
				>
					{editing() ? "Save" : "Edit"}
				</Control.Button>
				<Control.Button variant="ghost" onClick={() => props.onDelete(props.memory.id)}>
					Delete
				</Control.Button>
			</div>
		</div>
	);
};
