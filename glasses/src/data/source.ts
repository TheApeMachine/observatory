import { createMockWorkspace } from "./mock";
import type { DataMode, GlassesWorkspace, RelayStatus } from "./model";

export type WorkspaceListener = (ws: GlassesWorkspace, status: RelayStatus) => void;

/**
 * Data source for the glasses app.
 *
 * - `demo`  — built-in simulated Observatory workspace (always available,
 *             works offline / in the simulator without any server).
 * - `relay` — polls the Observatory relay endpoint (see relay/server.mjs in
 *             this folder) for live workspace snapshots pushed by the main
 *             app. Falls back to demo data when the relay is unreachable.
 */
const DEFAULT_RELAY_URL =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_RELAY_URL) ||
  (typeof window !== "undefined" && window.location?.hostname
    ? `${window.location.protocol}//${window.location.hostname}:3010`
    : "http://127.0.0.1:3010");

export class DataSource {
  private mock = createMockWorkspace();
  private listeners = new Set<WorkspaceListener>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private demoTimer: ReturnType<typeof setInterval> | null = null;
  private relayUrl = DEFAULT_RELAY_URL;
  private lastGood: GlassesWorkspace | null = null;
  private started = false;
  private startedAt = 0;

  status: RelayStatus = {
    mode: "relay",
    url: DEFAULT_RELAY_URL,
    state: "idle",
    lastSyncAt: 0,
    lastError: "",
  };

  get workspace(): GlassesWorkspace {
    return this.status.mode === "relay" && this.lastGood
      ? this.lastGood
      : this.mock.workspace;
  }

  subscribe(fn: WorkspaceListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    const ws = this.workspace;
    for (const fn of this.listeners) fn(ws, { ...this.status });
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.startedAt = Date.now();
    // Demo simulation ticks at 1 Hz using elapsed seconds so drift/incidents stay valid.
    this.demoTimer = setInterval(() => {
      this.mock.tick((Date.now() - this.startedAt) / 1000);
      if (!(this.status.mode === "relay" && this.lastGood)) this.emit();
    }, 1000);
    if (this.status.mode === "relay" && this.relayUrl) this.startPolling();
  }

  stop() {
    this.started = false;
    if (this.demoTimer) clearInterval(this.demoTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.demoTimer = null;
    this.pollTimer = null;
  }

  setMode(mode: DataMode) {
    this.status = { ...this.status, mode };
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (mode === "relay" && this.relayUrl && this.started) this.startPolling();
    this.emit();
  }

  setRelayUrl(url: string) {
    this.relayUrl = url.trim().replace(/\/+$/, "");
    this.status = { ...this.status, url: this.relayUrl };
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.status.mode === "relay" && this.relayUrl && this.started) {
      this.startPolling();
    }
    this.emit();
  }

  private startPolling() {
    const poll = async () => {
      try {
        const res = await fetch(`${this.relayUrl}/api/glasses/state`, {
          headers: { accept: "application/json" },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { workspace?: GlassesWorkspace } & GlassesWorkspace;
        const ws = (body.workspace ?? body) as GlassesWorkspace;
        if (!ws || !Array.isArray(ws.nodes)) throw new Error("malformed snapshot");
        this.lastGood = ws;
        this.status = {
          ...this.status,
          state: "live",
          lastSyncAt: Date.now(),
          lastError: "",
        };
      } catch (err) {
        this.status = {
          ...this.status,
          state: this.lastGood ? "fallback" : "idle",
          lastError: err instanceof Error ? err.message : String(err),
        };
      }
      this.emit();
    };
    void poll();
    this.pollTimer = setInterval(poll, 5000);
  }

  /** Force one relay poll immediately (phone-UI "sync now" button). */
  async syncNow() {
    if (this.status.mode !== "relay" || !this.relayUrl) return;
    // Reuse the polling cycle by nudging: simplest correct approach is to
    // restart polling once.
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.startPolling();
  }
}