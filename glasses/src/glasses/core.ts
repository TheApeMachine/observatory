/**
 * GlassesCore — shared state + frame production for the Observatory G2 app.
 *
 * Owns the data source, the current view/selection/animation state, and the
 * scene rendering entry points. Two consumers:
 *   - GlassesController (on-device): runs the frame loop, ships tiles to the
 *     glasses via the SDK bridge.
 *   - Phone UI (preview mode / settings page): runs its own loop and mirrors
 *     frames to an on-screen canvas.
 */

import { DataSource } from "../data/source";
import type {
  DataMode,
  GlassesWorkspace,
  RelayStatus,
  ViewMode,
} from "../data/model";
import { renderScene } from "../render/scene";
import type { SceneCtx } from "../render/iso";
import { rasterize } from "../render/raster";
import { SCENE, SS } from "./layout";
import { idleVoiceState, type VoiceState } from "./audio";

export interface FeedItem {
  kind: "node" | "task" | "incident" | "headline";
  /** Node id for kind=node, otherwise a synthetic key. */
  id: string;
  label: string;
}

export interface CoreSnapshot {
  view: ViewMode;
  selectedId: string | null;
  fps: number;
  headTrack: boolean;
  workspace: GlassesWorkspace;
  status: RelayStatus;
  battery: number;
  deviceModel: string;
  foreground: boolean;
  /** Incremented whenever the feed list content changes (drives rebuilds). */
  feedEpoch: number;
  /** Glasses MIC → relay voice-input session state. */
  voice: VoiceState;
}

export class GlassesCore {
  readonly source = new DataSource();
  view: ViewMode = "scope";
  selectedId: string | null = null;
  fps = 4;
  headTrack = false;
  headYaw = 0;
  battery = 0;
  deviceModel = "";
  foreground = true;
  feedEpoch = 0;
  lastFeedKey = "";
  voice: VoiceState = idleVoiceState();

  private listeners = new Set<(snap: CoreSnapshot) => void>();
  private unsubSource: (() => void) | null = null;

  constructor() {
    this.selectedId = this.defaultNodeId();
    this.unsubSource = this.source.subscribe((ws) => {
      if (
        this.selectedId &&
        ws.nodes.length > 0 &&
        !ws.nodes.some((n) => n.id === this.selectedId)
      ) {
        this.selectedId = this.defaultNodeId();
      } else if (!this.selectedId && this.view !== "catalog" && ws.nodes.length > 0) {
        this.selectedId = this.defaultNodeId();
      }
      this.refreshFeedKey(ws);
      this.emit();
    });
  }

  private defaultNodeId(): string | null {
    const nodes = this.source.workspace.nodes;
    return nodes.find((n) => n.id === "architect")?.id ?? nodes[0]?.id ?? null;
  }

  start() {
    this.source.start();
  }

  stop() {
    this.source.stop();
    this.unsubSource?.();
    this.unsubSource = null;
  }

  subscribe(fn: (snap: CoreSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  snapshot(): CoreSnapshot {
    return {
      view: this.view,
      selectedId: this.selectedId,
      fps: this.fps,
      headTrack: this.headTrack,
      workspace: this.source.workspace,
      status: { ...this.source.status },
      battery: this.battery,
      deviceModel: this.deviceModel,
      foreground: this.foreground,
      feedEpoch: this.feedEpoch,
      voice: this.voice,
    };
  }

  private emit() {
    const snap = this.snapshot();
    for (const fn of this.listeners) fn(snap);
  }

  /** Public nudge for host-side state changes (battery, device status). */
  notify() {
    this.emit();
  }

  /** GlassesMic state updates (voice session, level, transcripts). */
  setVoice(voice: VoiceState) {
    this.voice = voice;
    this.emit();
  }

  setView(view: ViewMode) {
    if (this.view === view) return;
    this.view = view;
    if (view !== "catalog" && !this.selectedId) {
      this.selectedId = this.defaultNodeId();
    }
    this.emit();
  }

  cycleView() {
    const order: ViewMode[] = ["scope", "vitals", "catalog"];
    const idx = order.indexOf(this.view);
    this.setView(order[(idx + 1) % order.length]);
  }

  select(id: string | null) {
    this.selectedId = id;
    this.emit();
  }

  /** Step the active node selection forward/backward with wrap-around. */
  stepSelection(delta: number) {
    const nodes = this.source.workspace.nodes;
    if (nodes.length === 0) return;
    const idx = nodes.findIndex((n) => n.id === this.selectedId);
    const next =
      idx === -1
        ? delta >= 0
          ? 0
          : nodes.length - 1
        : (idx + delta + nodes.length) % nodes.length;
    this.selectedId = nodes[next].id;
    this.emit();
  }

  selectFeedIndex(index: number): boolean {
    const items = this.buildFeed();
    const item = items[index];
    if (!item || item.kind !== "node") return false;
    this.selectedId = item.id;
    this.emit();
    return true;
  }

  setFps(fps: number) {
    this.fps = Math.max(1, Math.min(8, Math.round(fps)));
    this.emit();
  }

  setHeadTrack(on: boolean) {
    this.headTrack = on;
    if (!on) this.headYaw = 0;
    this.emit();
  }

  setDataSource(mode: DataMode, url?: string) {
    if (url !== undefined) this.source.setRelayUrl(url);
    this.source.setMode(mode);
    this.emit();
  }

  /** Smoothed IMU yaw → scene azimuth offset (radians). */
  applyImu(x: number, _y: number, z: number) {
    if (!this.headTrack) return;
    // Decorative parallax: lean/roll mix, clamped and smoothed. Calibration-
    // free on purpose — this is ambience, not navigation.
    const target = Math.max(-0.45, Math.min(0.45, (x * 0.6 + z * 0.4) * 0.004));
    this.headYaw += (target - this.headYaw) * 0.25;
  }

  /** Feed list items: nodes first, then tasks, then incidents (max 20). */
  buildFeed(): FeedItem[] {
    const ws = this.source.workspace;
    const items: FeedItem[] = [];
    const glyph = (s: string) => s;
    for (const n of ws.nodes) {
      if (items.length >= 16) break;
      const mark =
        n.status === "busy" ? "●" :
        n.status === "warn" ? "▲" :
        n.status === "crit" ? "▼" :
        n.status === "off" ? "·" : "○";
      items.push({
        kind: "node",
        id: n.id,
        label: `${glyph(mark)} ${n.tag.padEnd(4)} ${n.label} / ${n.status.toUpperCase()}`,
      });
    }
    for (const t of ws.tasks) {
      if (items.length >= 19) break;
      const mark =
        t.status === "running" ? "▶" :
        t.status === "done" ? "■" :
        t.status === "failed" ? "▼" : "□";
      items.push({
        kind: "task",
        id: t.id,
        label: `${mark} ${t.title} / ${t.agent}`,
      });
    }
    for (const inc of ws.incidents) {
      if (items.length >= 18) break;
      items.push({
        kind: "incident",
        id: inc.id,
        label: `${inc.severity === "crit" ? "▼" : "▲"} ${inc.message}`,
      });
    }
    for (const h of ws.headlines ?? []) {
      if (items.length >= 20) break;
      items.push({
        kind: "headline",
        id: h.id,
        label: `★ ${h.source}: ${h.title}`,
      });
    }
    return items.slice(0, 20);
  }

  private refreshFeedKey(ws: GlassesWorkspace) {
    // Status words + set membership only — load percentages churn too fast
    // and would force constant list rebuilds (lists can't update in place).
    const key = [
      ...ws.nodes.map((n) => `${n.id}:${n.status}`),
      ...ws.tasks.map((t) => `${t.id}:${t.status}`),
      ...ws.incidents.map((i) => i.id),
      ...(ws.headlines ?? []).map((h) => h.id),
    ].join("|");
    if (key !== this.lastFeedKey) {
      this.lastFeedKey = key;
      this.feedEpoch++;
    }
  }

  /**
   * Render one scene frame into a 2x-supersampled canvas context
   * (SCENE.w*SS x SCENE.h*SS) and return the quantized 576x262 frame
   * (values 0..15) plus the supersampled ImageData.
   */
  renderFrame(
    ctx: SceneCtx,
    t: number,
  ): { frame: Uint8Array; img: ImageData } {
    renderScene(ctx, SCENE.w * SS, SCENE.h * SS, {
      workspace: this.source.workspace,
      selectedId: this.selectedId,
      view: this.view === "catalog" ? "scope" : this.view,
      t,
      headYaw: this.headYaw,
      live: this.source.status.mode === "relay" && this.source.status.state === "live",
    });
    const img = (ctx as unknown as CanvasRenderingContext2D).getImageData(
      0,
      0,
      SCENE.w * SS,
      SCENE.h * SS,
    );
    const frame = rasterize(img.data, SCENE.w * SS, SCENE.h * SS, SS);
    return { frame, img };
  }
}