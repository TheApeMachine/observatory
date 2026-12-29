/**
 * Phone-side UI for the Observatory G2 app.
 *
 * Two roles depending on environment:
 *  - On device (Even Realities App / simulator WebView): control panel —
 *    live mirror of the glasses scene, view/fps/head-track/data controls,
 *    device status, exit.
 *  - Plain browser (no host): full preview mode — the same scene renderer
 *    runs locally so the UI can be developed and demoed without glasses.
 */

import {
  type EvenAppBridge,
  waitForEvenAppBridge,
} from "@evenrealities/even_hub_sdk";
import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { ViewMode } from "../data/model";
import { GlassesController } from "../glasses/controller";
import { type CoreSnapshot, GlassesCore } from "../glasses/core";
import { SCENE, SS } from "../glasses/layout";
import type { SceneCtx } from "../render/iso";
import { frameToRgba } from "../render/raster";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function App() {
  const core = new GlassesCore();
  const [snap, setSnap] = createSignal<CoreSnapshot>(core.snapshot());
  const [mode, setMode] = createSignal<"probing" | "glasses" | "preview">(
    "probing",
  );
  const [relayUrl, setRelayUrl] = createSignal(
    localStorage.getItem("ovg2.relayUrl") ?? "",
  );
  const [relayToken, setRelayToken] = createSignal(
    localStorage.getItem("ovg-relay-token") ?? "",
  );
  const [dataMode, setDataMode] = createSignal<"demo" | "relay">(
    (localStorage.getItem("ovg2.mode") as "demo" | "relay") ?? "demo",
  );
  const [directiveText, setDirectiveText] = createSignal("");
  const [directiveStatus, setDirectiveStatus] = createSignal("");

  async function sendOsCommand(cmd: {
    action:
      | "run_directive"
      | "poll_all"
      | "focus_node"
      | "fire_node"
      | "approve_pending"
      | "reject_pending"
      | "cam_slot"
      | "toggle_sky_view";
    text?: string;
    nodeId?: string;
    id?: string;
    slot?: number;
  }) {
    const base = relayUrl().trim().replace(/\/+$/, "");
    if (!base) {
      setDirectiveStatus("set relay URL first");
      return;
    }
    try {
      const tok =
        typeof localStorage !== "undefined"
          ? (localStorage.getItem("ovg-relay-token") ?? "").trim()
          : "";
      const res = await fetch(`${base}/api/glasses/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
        },
        body: JSON.stringify(cmd),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setDirectiveStatus(
        cmd.action === "poll_all"
          ? "poll queued on OS"
          : cmd.action === "focus_node"
            ? `focused ${cmd.nodeId ?? "node"}`
            : cmd.action === "fire_node"
              ? `triggered ${cmd.nodeId ?? "node"}`
              : "directive queued",
      );
      if (cmd.action === "run_directive") setDirectiveText("");
    } catch (err) {
      setDirectiveStatus(
        err instanceof Error ? err.message : "relay unreachable",
      );
    }
  }

  let mirrorCanvas: HTMLCanvasElement | undefined;
  let offCanvas: HTMLCanvasElement | undefined;
  let offCtx: SceneCtx | undefined;
  let controller: GlassesController | null = null;
  let mirrorTimer: ReturnType<typeof setInterval> | null = null;

  const unsub = core.subscribe(setSnap);
  onCleanup(() => {
    unsub();
    if (mirrorTimer) clearInterval(mirrorTimer);
    controller?.detach();
    core.stop();
  });

  onMount(async () => {
    core.start();

    // Environment probe: a real host answers getDeviceInfo; a plain browser
    // resolves null (no Flutter/WKWebView handler behind the bridge).
    let bridge: EvenAppBridge | null = null;
    try {
      bridge = await Promise.race([
        waitForEvenAppBridge(),
        sleep(1500).then(() => null),
      ]);
    } catch {
      bridge = null;
    }
    let glassesMode = false;
    if (bridge) {
      try {
        const info = await Promise.race([
          bridge.getDeviceInfo(),
          sleep(800).then(() => undefined),
        ]);
        glassesMode = info !== undefined && info !== null;
      } catch {
        glassesMode = false;
      }
    }

    if (glassesMode && bridge) {
      try {
        const storedTok = await bridge.getLocalStorage("ovg2.relayToken");
        if (storedTok && !relayToken()) {
          setRelayToken(storedTok);
          localStorage.setItem("ovg-relay-token", storedTok);
        }
      } catch {
        // ignore bridge storage fallback
      }
      controller = new GlassesController(core);
      const ok = await controller.attach();
      setMode(ok ? "glasses" : "preview");
      if (!ok) controller = null;
    } else {
      setMode("preview");
    }

    // Mirror loop (both modes): light 2fps render of the scene strip.
    offCanvas = document.createElement("canvas");
    offCanvas.width = SCENE.w * SS;
    offCanvas.height = SCENE.h * SS;
    offCtx = offCanvas.getContext("2d") as unknown as SceneCtx;
    const tick = () => {
      if (!offCtx || !mirrorCanvas) return;
      const t = (Date.now() - Date.parse("2026-01-01T00:00:00Z")) / 1000;
      const { frame } = core.renderFrame(offCtx, t % 100000);
      const ctx2d = mirrorCanvas.getContext("2d");
      if (!ctx2d) return;
      const img = ctx2d.createImageData(SCENE.w, SCENE.h);
      img.data.set(frameToRgba(frame, SCENE.w, SCENE.h));
      ctx2d.putImageData(img, 0, 0);
    };
    mirrorTimer = setInterval(tick, 500);
    tick();
  });

  createEffect(() => {
    if (dataMode() === "relay" && relayUrl()) {
      localStorage.setItem("ovg2.relayUrl", relayUrl());
    }
    const tok = relayToken().trim();
    if (tok) localStorage.setItem("ovg-relay-token", tok);
    else localStorage.removeItem("ovg-relay-token");
    localStorage.setItem("ovg2.mode", dataMode());
  });

  const s = () => snap();
  const worstIncident = () => s().workspace.incidents.length > 0;

  async function setView(v: ViewMode) {
    if (controller) await controller.phoneSetView(v);
    else {
      core.setView(v);
    }
  }

  return (
    <div class="app">
      <header>
        <div class="brand">
          <span class="dot" classList={{ alert: worstIncident() }} />
          <h1>OBSERVATORY <span class="dim">· G2 LINK</span></h1>
        </div>
        <div class="env" classList={{ glasses: mode() === "glasses" }}>
          {mode() === "probing"
            ? "CONNECTING…"
            : mode() === "glasses"
              ? `GLASSES · ${s().deviceModel || "EVEN G2"}`
              : "PREVIEW MODE · NO HOST"}
        </div>
      </header>

      <main>
        <section class="panel preview">
          <div class="panel-head">
            <span>GLASSES PAGE · 576×288</span>
            <span class="dim">
              {s().view.toUpperCase()} · {s().fps}FPS ·{" "}
              {s().status.mode === "relay"
                ? s().status.state === "live"
                  ? "RELAY LIVE"
                  : "RELAY FALLBACK"
                : "DEMO DATA"}
            </span>
          </div>
          <div class="glasses-frame">
            <div class="statusbar">
              {(() => {
                const hud = s().workspace.hudStatus;
                if (hud && hud.text && (!hud.expiresAt || Date.now() <= hud.expiresAt)) {
                  return `● ${hud.tag} / ${hud.text.toUpperCase()}`;
                }
                return `● OBSERVATORY / ${
                  s().status.mode === "relay" && s().status.state === "live"
                    ? "LIVE / "
                    : ""
                }${worstIncident() ? `ALERT ${s().workspace.incidents.length}` : "NOMINAL"} / ${
                  s().workspace.nodes.length
                }N ${s().workspace.tasks.filter((t) => t.status === "running").length}R${
                  s().battery > 0 ? ` / BAT ${Math.round(s().battery)}%` : ""
                }`;
              })()}
            </div>
            <Show
              when={snap().view !== "catalog"}
              fallback={
                <ul class="feed full">
                  <For each={core.buildFeed()}>
                    {(item, i) => (
                      <li
                        classList={{
                          sel:
                            item.kind === "node" && item.id === snap().selectedId,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => core.selectFeedIndex(i())}
                        >
                          {item.label}
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              }
            >
              <canvas
                ref={mirrorCanvas}
                class="scene"
                width={SCENE.w}
                height={SCENE.h}
                onClick={() => core.stepSelection(1)}
              />
            </Show>
          </div>
          <p class="hint">
            SWIPE/CLICK select node · DOUBLE-TAP exit · TAP+HOLD menu
          </p>
        </section>

        <section class="panel controls">
          <div class="panel-head"><span>CONTROLS</span></div>

          <Show when={s().workspace.pendingApproval}>
            {(app) => (
              <div class="row" style={{ "flex-wrap": "wrap", gap: "8px" }}>
                <span class="field-label">GATE: {app().title}</span>
                <div class="seg">
                  <button
                    type="button"
                    class="on"
                    onClick={() => void sendOsCommand({ action: "approve_pending", id: app().id })}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendOsCommand({ action: "reject_pending", id: app().id })}
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
          </Show>

          <div class="row">
            <span class="field-label">VIEW</span>
            <div class="seg">
              <For each={["scope", "vitals", "catalog", "vox"] as ViewMode[]}>
                {(v) => (
                  <button
                    type="button"
                    classList={{ on: s().view === v }}
                    onClick={() => setView(v)}
                  >
                    {v}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class="row">
            <span class="field-label">FOCUS</span>
            <div class="seg wrap">
              <For each={s().workspace.nodes}>
                {(node) => (
                  <button
                    type="button"
                    classList={{ on: s().selectedId === node.id }}
                    title={`${node.label} (${node.status})`}
                    onClick={() => core.select(node.id)}
                  >
                    {node.tag}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class="row">
            <label for="glasses-fps">FPS {s().fps}</label>
            <input
              id="glasses-fps"
              type="range"
              min={1}
              max={8}
              value={s().fps}
              onInput={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                if (controller) void controller.phoneSetFps(v);
                else core.setFps(v);
              }}
            />
          </div>

          <div class="row">
            <span class="field-label">HEAD TRACK</span>
            <button
              type="button"
              classList={{ on: s().headTrack }}
              onClick={() => {
                if (controller) void controller.phoneSetHeadTrack(!s().headTrack);
                else core.setHeadTrack(!s().headTrack);
              }}
            >
              {s().headTrack ? "ON" : "OFF"}
            </button>
          </div>

          <div class="panel-head"><span>VOICE INPUT · GLASSES MIC</span></div>

          <div class="row">
            <span class="field-label">MIC</span>
            <button
              type="button"
              classList={{ on: s().voice.active }}
              disabled={mode() !== "glasses"}
              title={
                mode() !== "glasses"
                  ? "Requires the Even Hub host (glasses or simulator)"
                  : !relayUrl()
                    ? "Set the relay URL below first — audio is streamed there for STT"
                    : s().voice.active
                      ? "Stop the glasses MIC session"
                      : "Start a glasses MIC session (or press the mic in Observatory to arm it remotely)"
              }
              onClick={() => controller?.phoneToggleVoice()}
            >
              {s().voice.active ? "■ STOP" : "● START"}
            </button>
          </div>

          <div class="row">
            <span class="field-label">LEVEL</span>
            <div
              style={{
                flex: "1",
                height: "8px",
                background: "rgba(255,255,255,.08)",
                "border-radius": "4px",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${Math.round(Math.min(1, s().voice.level) * 100)}%`,
                  height: "100%",
                  background: s().voice.active ? "#34d399" : "#4b5563",
                  transition: "width .18s linear",
                }}
              />
            </div>
          </div>

          <div class="row">
            <label for="glasses-relay-token">TOKEN</label>
            <input
              id="glasses-relay-token"
              type="password"
              placeholder="Optional OBSERVATORY_GLASSES_TOKEN"
              value={relayToken()}
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                setRelayToken(v);
              }}
            />
          </div>

          <div class="row">
            <span class="field-label">STATUS</span>
            <span class="dim small">
              {s().voice.active
                ? `recording ${Math.floor(s().voice.seconds)}s · ${Math.round(s().voice.bytes / 1024)}KB`
                : s().voice.finalizing
                  ? "transcribing on relay…"
                  : s().voice.error ||
                    (s().voice.relayReachable
                      ? `idle · STT: ${s().voice.stt || "…"}`
                      : "relay unreachable")}
            </span>
          </div>

          <Show when={s().voice.lastText}>
            <div class="row">
              <span class="field-label">HEARD</span>
              <span class="dim small">{s().voice.lastText}</span>
            </div>
          </Show>

          <div class="panel-head"><span>DATA SOURCE</span></div>

          <div class="row">
            <span class="field-label">MODE</span>
            <div class="seg">
              <button
                type="button"
                classList={{ on: dataMode() === "demo" }}
                onClick={() => {
                  setDataMode("demo");
                  if (controller) void controller.phoneSetRelay(relayUrl(), "demo");
                  else core.setDataSource("demo");
                }}
              >
                demo
              </button>
              <button
                type="button"
                classList={{ on: dataMode() === "relay" }}
                onClick={() => {
                  setDataMode("relay");
                  if (controller) void controller.phoneSetRelay(relayUrl(), "relay");
                  else core.setDataSource("relay", relayUrl());
                }}
              >
                relay
              </button>
            </div>
          </div>

          <div class="row">
            <label for="glasses-relay-url">RELAY URL</label>
            <input
              id="glasses-relay-url"
              type="text"
              placeholder="http://192.168.x.x:3010"
              value={relayUrl()}
              onInput={(e) =>
                setRelayUrl((e.target as HTMLInputElement).value)
              }
              onBlur={() => {
                if (dataMode() === "relay" && relayUrl().trim()) {
                  if (controller) void controller.phoneSetRelay(relayUrl(), "relay");
                  else core.setDataSource("relay", relayUrl());
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && relayUrl().trim()) {
                  if (controller) void controller.phoneSetRelay(relayUrl(), dataMode());
                  else core.setDataSource(dataMode(), relayUrl());
                }
              }}
            />
          </div>

          <div class="row">
            <label for="glasses-relay-token">TOKEN</label>
            <input
              id="glasses-relay-token"
              type="password"
              placeholder="Optional OBSERVATORY_GLASSES_TOKEN"
              value={relayToken()}
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                setRelayToken(v);
              }}
            />
          </div>

          <div class="row">
            <span class="field-label">STATUS</span>
            <span class="dim small">
              {s().status.mode === "relay"
                ? s().status.state === "live"
                  ? `live · synced ${new Date(s().status.lastSyncAt).toLocaleTimeString()}`
                  : s().status.lastError || "unreachable — demo fallback"
                : "simulated workspace"}
            </span>
          </div>

          <div class="panel-head"><span>OBSERVATORY OS COMMANDS</span></div>

          <div class="row">
            <span class="field-label">TARGET</span>
            <span class="dim small">
              {s().workspace.nodes.find((n) => n.id === s().selectedId)?.label ??
                "none selected"}
            </span>
          </div>

          <div class="row">
            <label for="glasses-directive">DIRECTIVE</label>
            <input
              id="glasses-directive"
              type="text"
              placeholder="Send a goal to Observatory OS…"
              value={directiveText()}
              onInput={(e) =>
                setDirectiveText((e.target as HTMLInputElement).value)
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && directiveText().trim()) {
                  void sendOsCommand({
                    action: "run_directive",
                    text: directiveText().trim(),
                  });
                }
              }}
            />
          </div>

          <div class="row">
            <span class="field-label">ACTIONS</span>
            <div class="seg wrap">
              <button
                type="button"
                disabled={!relayUrl().trim() || !directiveText().trim()}
                onClick={() =>
                  void sendOsCommand({
                    action: "run_directive",
                    text: directiveText().trim(),
                  })
                }
              >
                SEND
              </button>
              <button
                type="button"
                disabled={!relayUrl().trim()}
                onClick={() => void sendOsCommand({ action: "poll_all" })}
              >
                POLL OS
              </button>
              <button
                type="button"
                disabled={!relayUrl().trim() || !s().selectedId}
                onClick={() =>
                  void sendOsCommand({
                    action: "focus_node",
                    nodeId: s().selectedId ?? undefined,
                  })
                }
              >
                FOCUS ON OS
              </button>
              <button
                type="button"
                disabled={!relayUrl().trim() || !s().selectedId}
                onClick={() =>
                  void sendOsCommand({
                    action: "fire_node",
                    nodeId: s().selectedId ?? undefined,
                  })
                }
              >
                RUN NODE
              </button>
            </div>
          </div>

          <Show when={directiveStatus()}>
            <div class="row">
              <span class="field-label">CMD</span>
              <span class="dim small">{directiveStatus()}</span>
            </div>
          </Show>

          {mode() === "glasses" && (
            <>
              <div class="panel-head"><span>DEVICE</span></div>
              <div class="row">
                <span class="field-label">BATTERY</span>
                <span class="dim small">
                  {s().battery > 0 ? `${Math.round(s().battery)}%` : "—"}
                </span>
              </div>
              <div class="row">
                <button
                  type="button"
                  class="danger"
                  onClick={() => controller?.phoneExit()}
                >
                  EXIT ON GLASSES
                </button>
              </div>
            </>
          )}
        </section>
      </main>

      <footer class="dim small">
        Observatory → Even Realities G2 · plugin + dashboard widget ·
        frames rendered locally, streamed as 16-level greyscale tiles
      </footer>
    </div>
  );
}