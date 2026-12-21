import { createSignal, For, Show } from "solid-js";
import type { EdgePacketRecord, GraphEdge } from "../../lib/graph-ir";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

interface WiretapDrawerProps {
	edge: GraphEdge;
	fromLabel: string;
	toLabel: string;
	packets: EdgePacketRecord[];
	packetsPerSec: number;
	onClose: () => void;
	onReplayPacket: (payload: Record<string, unknown>) => void;
	onInjectJson: (payload: Record<string, unknown>) => void;
	onDisconnect: () => void;
}

export const WiretapDrawer = (props: WiretapDrawerProps) => {
	const [selectedIdx, setSelectedIdx] = createSignal(0);
	const [injectText, setInjectText] = createSignal(
		'{\n  "title": "Wiretap Test Event",\n  "summary": "Manually injected packet",\n  "category": "test"\n}',
	);
	const [injectErr, setInjectErr] = createSignal("");

	const activePkt = () => props.packets[selectedIdx()] ?? props.packets[0] ?? null;
	const prevPkt = () => props.packets[selectedIdx() + 1] ?? null;

	const diffKeys = () => {
		const cur = activePkt()?.payload ?? {};
		const prev = prevPkt()?.payload ?? {};
		const keys = new Set([...Object.keys(cur), ...Object.keys(prev)]);
		const changes: string[] = [];
		for (const k of keys) {
			if (JSON.stringify(cur[k]) !== JSON.stringify(prev[k])) {
				changes.push(k);
			}
		}
		return changes;
	};

	const handleInject = () => {
		try {
			const parsed = JSON.parse(injectText()) as Record<string, unknown>;
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
				setInjectErr("Payload must be a JSON object.");
				return;
			}
			setInjectErr("");
			props.onInjectJson(parsed);
		} catch (err) {
			setInjectErr(err instanceof Error ? err.message : "Invalid JSON");
		}
	};

	return (
		<div
			class="os-deck-card"
			style={{
				position: "fixed",
				right: "18px",
				top: "76px",
				width: "390px",
				"max-height": "calc(100vh - 150px)",
				"overflow-y": "auto",
				"z-index": "78",
				padding: "14px",
				display: "flex",
				"flex-direction": "column",
				gap: "10px",
				"backdrop-filter": "blur(18px)",
			}}
		>
			<div style={{ display: "flex", "align-items": "center", "justify-content": "space-between", gap: "8px" }}>
				<div>
					<Status.Badge level={props.packetsPerSec > 0 ? "ok" : "off"}>
						WIRETAP · {props.edge.contract.toUpperCase()} · {props.packetsPerSec}/s
					</Status.Badge>
					<Typography.Mono>
						{props.fromLabel} → {props.toLabel}
					</Typography.Mono>
				</div>
				<div style={{ display: "flex", gap: "4px" }}>
					<Control.Button variant="ghost" onClick={props.onDisconnect} title="Disconnect cable">
						Cut
					</Control.Button>
					<Control.Button variant="ghost" onClick={props.onClose} aria-label="Close wiretap">
						✕
					</Control.Button>
				</div>
			</div>

			<Show
				when={props.packets.length > 0}
				fallback={<Typography.Paragraph>No packets captured on this cable yet. Inject a test JSON packet below or poll upstream.</Typography.Paragraph>}
			>
				<div style={{ display: "flex", "flex-direction": "column", gap: "4px", "max-height": "150px", "overflow-y": "auto" }}>
					<For each={props.packets}>
						{(pkt, idx) => (
							<button
								type="button"
								class="ui-btn"
								data-variant={selectedIdx() === idx() ? "primary" : "ghost"}
								style={{ "justify-content": "space-between", width: "100%", "font-size": "11px" }}
								onClick={() => setSelectedIdx(idx())}
							>
								<span style={{ overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>
									{pkt.summary}
								</span>
								<span style={{ opacity: 0.65 }}>{new Date(pkt.at).toLocaleTimeString()}</span>
							</button>
						)}
					</For>
				</div>

				<Show when={activePkt()}>
					{(pkt) => (
						<div style={{ display: "flex", "flex-direction": "column", gap: "6px" }}>
							<Show when={prevPkt() && diffKeys().length > 0}>
								<Typography.Mono>
									Δ Changed keys vs prior: {diffKeys().join(", ")}
								</Typography.Mono>
							</Show>
							<pre
								style={{
									"max-height": "180px",
									overflow: "auto",
									padding: "8px",
									"border-radius": "8px",
									background: "rgba(4, 8, 16, 0.72)",
									border: "1px solid rgba(56, 189, 248, 0.25)",
									"font-size": "11px",
									color: "#cbd5e1",
									margin: "0",
								}}
							>
								{JSON.stringify(pkt().payload, null, 2)}
							</pre>
							<Control.Button
								variant="primary"
								onClick={() => props.onReplayPacket(pkt().payload)}
							>
								↻ Replay Packet Down Cable
							</Control.Button>
						</div>
					)}
				</Show>
			</Show>

			<div style={{ display: "flex", "flex-direction": "column", gap: "6px", "border-top": "1px solid rgba(148,163,184,0.18)", "padding-top": "8px" }}>
				<Typography.Mono>Inject Custom Test JSON</Typography.Mono>
				<textarea
					rows={4}
					value={injectText()}
					onInput={(e) => setInjectText(e.currentTarget.value)}
					style={{
						width: "100%",
						background: "rgba(4, 8, 16, 0.72)",
						color: "#e2e8f0",
						border: "1px solid rgba(148,163,184,0.28)",
						"border-radius": "8px",
						padding: "6px 8px",
						"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
						"font-size": "11px",
					}}
				/>
				<Show when={injectErr()}>
					<Typography.Mono>{injectErr()}</Typography.Mono>
				</Show>
				<Control.Button onClick={handleInject}>⚡ Shoot Test Comet</Control.Button>
			</div>
		</div>
	);
};
