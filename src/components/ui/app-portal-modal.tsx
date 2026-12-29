import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import type { GraphNode, WorldIntelItem } from "../../lib/graph-ir";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

interface AppPortalModalProps {
	node: GraphNode;
	records: WorldIntelItem[];
	sculpting?: boolean;
	onSculpt?: (instruction: string) => void;
	onClose: () => void;
	onPortalEvent: (event: Record<string, unknown>) => void;
}

const DEFAULT_DASHBOARD_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { margin:0; padding:16px; background:#070d18; color:#e2e8f0; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-bottom:14px; }
  .card { background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.25); border-radius:10px; padding:10px; }
  .kpi { font-size:22px; color:#38bdf8; margin-top:4px; }
  .row { padding:8px 10px; border-bottom:1px solid rgba(148,163,184,0.14); display:flex; justify-content:space-between; gap:10px; cursor:pointer; }
  .row:hover { background:rgba(56,189,248,0.1); }
  .muted { color:#94a3b8; font-size:11px; }
  .btn { background:#0ea5e9; color:#04101a; border:none; border-radius:6px; padding:4px 8px; font-weight:700; cursor:pointer; }
</style>
</head>
<body>
  <div class="grid">
    <div class="card"><div class="muted">LIVE RECORDS</div><div class="kpi" id="kpi-count">0</div></div>
    <div class="card"><div class="muted">CATEGORIES</div><div class="kpi" id="kpi-cats">0</div></div>
    <div class="card"><div class="muted">GEO PINS</div><div class="kpi" id="kpi-geo">0</div></div>
  </div>
  <div id="list"></div>
  <script>
    let latestRecs = [];
    const escHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const listEl = document.getElementById("list");
    listEl.addEventListener("click", (e) => {
      const row = e.target && e.target.closest ? e.target.closest(".row") : null;
      if (!row) return;
      const idx = Number(row.getAttribute("data-idx"));
      const rec = latestRecs[idx];
      if (!rec) return;
      parent.postMessage({ type: "observatory:portal-event", action: "select", title: String(rec.title || "") }, "*");
    });
    window.addEventListener("message", (ev) => {
      if (!ev.data || ev.data.type !== "observatory:records") return;
      const recs = ev.data.records || [];
      latestRecs = recs.slice(0, 24);
      document.getElementById("kpi-count").textContent = String(recs.length);
      document.getElementById("kpi-cats").textContent = String(new Set(recs.map(r => r.category)).size);
      document.getElementById("kpi-geo").textContent = String(recs.filter(r => r.lat !== undefined && r.lng !== undefined).length);
      listEl.innerHTML = latestRecs.map((r, i) => \`
        <div class="row" data-idx="\${i}">
          <div><strong>\${escHtml(r.title)}</strong><div class="muted">\${escHtml(r.source)} · \${escHtml(r.category)}</div></div>
          <button class="btn" type="button">Emit</button>
        </div>\`).join("");
    });
  </script>
</body>
</html>`;

const PORTAL_CSP_META =
	`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:;">`;

function injectPortalCsp(rawHtml: string): string {
	const html = rawHtml.trim() || DEFAULT_DASHBOARD_HTML;
	if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) return html;
	if (/<head[^>]*>/i.test(html)) {
		return html.replace(/<head([^>]*)>/i, `<head$1>\n${PORTAL_CSP_META}`);
	}
	return `${PORTAL_CSP_META}\n${html}`;
}

export const AppPortalModal = (props: AppPortalModalProps) => {
	let iframeRef: HTMLIFrameElement | undefined;
	const [sculptInput, setSculptInput] = createSignal("");

	const pushRecords = () => {
		iframeRef?.contentWindow?.postMessage(
			{
				type: "observatory:records",
				records: props.records,
				metrics: props.node.runtimeState.metrics,
			},
			"*",
		);
	};

	const onMessage = (ev: MessageEvent) => {
		if (!iframeRef?.contentWindow || ev.source !== iframeRef.contentWindow) {
			return;
		}
		if (
			ev.data &&
			typeof ev.data === "object" &&
			ev.data.type === "observatory:portal-event"
		) {
			props.onPortalEvent(ev.data as Record<string, unknown>);
		}
	};

	onMount(() => {
		window.addEventListener("message", onMessage);
		window.setTimeout(pushRecords, 180);
	});

	createEffect(() => {
		void props.records;
		void props.node.config.portalHtml;
		window.setTimeout(pushRecords, 120);
	});

	onCleanup(() => {
		window.removeEventListener("message", onMessage);
	});

	const submitSculpt = () => {
		const txt = sculptInput().trim();
		if (!txt || props.sculpting) return;
		setSculptInput("");
		props.onSculpt?.(txt);
	};

	return (
		<div
			class="os-deck-card"
			style={{
				position: "fixed",
				inset: "68px 48px 86px 48px",
				"z-index": "84",
				display: "flex",
				"flex-direction": "column",
				padding: "12px",
				gap: "10px",
				"backdrop-filter": "blur(20px)",
			}}
		>
			<div
				style={{
					display: "flex",
					"justify-content": "space-between",
					"align-items": "center",
					gap: "10px",
					"flex-wrap": "wrap",
				}}
			>
				<div style={{ display: "flex", "align-items": "center", gap: "10px" }}>
					<Status.Badge level={props.sculpting ? "busy" : "ok"}>
						{props.sculpting ? "SCULPTING LIVE…" : "APP PORTAL · SANDBOXED"}
					</Status.Badge>
					<Typography.Title>
						{props.node.config.portalTitle || props.node.label}
					</Typography.Title>
					<Typography.Mono>{props.records.length} live records</Typography.Mono>
				</div>
				<Show when={props.onSculpt}>
					<form
						style={{ display: "flex", "align-items": "center", gap: "6px", flex: "1", "max-width": "460px" }}
						onSubmit={(e) => {
							e.preventDefault();
							submitSculpt();
						}}
					>
						<Control.Input
							value={sculptInput()}
							onInput={setSculptInput}
							placeholder="Sculpt live by voice or text (e.g. 'Add a cost slider & chart')…"
							aria-label="Live sculpt App Portal"
						/>
						<Control.Button
							variant="primary"
							disabled={props.sculpting || !sculptInput().trim()}
							onClick={submitSculpt}
						>
							✦ Sculpt
						</Control.Button>
					</form>
				</Show>
				<Control.Button variant="ghost" onClick={props.onClose}>
					✕ Close
				</Control.Button>
			</div>
			<iframe
				ref={(el) => {
					iframeRef = el;
				}}
				title={props.node.label}
				sandbox="allow-scripts"
				srcdoc={injectPortalCsp(props.node.config.portalHtml ?? "")}
				style={{
					flex: "1",
					width: "100%",
					border: "1px solid rgba(56, 189, 248, 0.25)",
					"border-radius": "10px",
					background: "#070d18",
				}}
			/>
		</div>
	);
};
