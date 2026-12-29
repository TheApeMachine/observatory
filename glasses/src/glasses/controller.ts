/**
 * GlassesController — drives the Even G2 through the Even Hub SDK.
 *
 * Owns the page lifecycle (create/rebuild/exit), the frame scheduler
 * (render → quantize → tile → updateImageRawData, serialized), input
 * routing (touchpad / ring / IMU / contextual menu), text-container
 * in-place updates, and settings persistence via bridge localStorage.
 *
 * Hardware constraints encoded here:
 *  - image containers: max 4 per page, each ≤288x144 (SDK 0.0.16) →
 *    the 576x262 full-height scene is tiled as a 2x2 grid of 288x131 tiles.
 *  - no concurrent image sends; sends paced ~100ms → serialized flush
 *    with adaptive frame pacing.
 *  - lists cannot update in place → catalog feed rebuilt only when its
 *    content actually changes (status transitions), debounced.
 *  - exactly one isEventCapture container per page (status bar on
 *    scope/vitals, feed list on catalog).
 *  - zOrderIndex is all-or-nothing per page → every container sets it.
 *  - root-page double-tap must call shutDownPageContainer(1) (QA rule).
 *  - contextual menu must be re-declared on every rebuild that keeps it.
 */

import {
  CreateStartUpPageContainer,
  type EvenAppBridge,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  ImuReportPace,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  OsEventTypeList,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from "@evenrealities/even_hub_sdk";
import { worstStatus } from "../data/model";
import type { SceneCtx } from "../render/iso";
import { tileToGray8 } from "../render/raster";
import { GlassesMic, type RawAudioEvent } from "./audio";
import type { GlassesCore } from "./core";
import {
  FEED_FULL,
  SCENE,
  SS,
  STATUS_BAR,
  TILES,
} from "./layout";

/** Structural event shape (SDK type is internal; fields per docs). */
interface HubEvent {
  listEvent?: {
    containerID?: number;
    currentSelectItemIndex?: number;
    eventType?: number;
  };
  textEvent?: { containerID?: number; eventType?: number };
  sysEvent?: {
    eventType?: number;
    eventSource?: number;
    imuData?: { x?: number; y?: number; z?: number };
  };
  menuItemClickEvent?: { itemID?: number };
  audioEvent?: RawAudioEvent;
}

const READY_MARKER = "[observatory-g2] ready";

/** Characters the firmware font set is documented to carry + ASCII. */
function sanitizeText(s: string): string {
  const cleaned = s.replace(/[^\x20-\x7E●○▲▼▶□■★]/g, "-");
  return cleaned.length > 60 ? `${cleaned.slice(0, 57)}...` : cleaned;
}

export class GlassesController {
  private bridge: EvenAppBridge | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: SceneCtx | null = null;
  private loopTimer: ReturnType<typeof setTimeout> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private unsubEvent: (() => void) | null = null;
  private unsubDevice: (() => void) | null = null;
  private unsubCore: (() => void) | null = null;
  private mic = new GlassesMic();
  private micRelayUrl = "";

  private t0 = Date.now();
  private pageReady = false;
  private exited = false;
  private shutdownPending = false;
  private suspended = false;
  private lastStatusContent = "";
  private statusToast = "";
  private statusToastUntil = 0;
  private lastTileFrames: (Uint8Array | null)[] = TILES.map(() => null);
  private sending = false;
  private pendingFrame: Uint8Array | null = null;
  private pendingFlush = false;
  private sendEmaMs = 0;
  private lastFeedEpoch = -1;
  private rebuildDebounce: ReturnType<typeof setTimeout> | null = null;
  private createAttempts = 0;

  constructor(private core: GlassesCore) {}

  // ------------------------------------------------------------- lifecycle

  async attach(): Promise<boolean> {
    const bridge = await waitForEvenAppBridge();
    this.bridge = bridge;
    this.mic.attach(bridge);
    this.mic.subscribe((voice) => this.core.setVoice(voice));

    // Offscreen scene canvas (2x supersampled scene strip).
    this.canvas = document.createElement("canvas");
    this.canvas.width = SCENE.w * SS;
    this.canvas.height = SCENE.h * SS;
    this.ctx = this.canvas.getContext("2d") as unknown as SceneCtx;

    // Restore persisted settings.
    await this.restoreSettings();

    // Device info (battery, model) + live status updates.
    try {
      const info = await bridge.getDeviceInfo();
      if (info) {
        this.core.battery = info.status?.batteryLevel ?? 0;
        this.core.deviceModel = String(info.model ?? "");
      }
    } catch {
      // Non-fatal: status bar just omits battery.
    }
    this.unsubDevice = bridge.onDeviceStatusChanged((status) => {
      this.core.battery = status.batteryLevel ?? this.core.battery;
      this.core.notify();
      this.updateStatusBar();
    });

    // Input + system events.
    this.unsubEvent = bridge.onEvenHubEvent((raw) =>
      this.handleEvent(raw as HubEvent),
    );

    // Data + selection changes → status bar / debounced list rebuild.
    // Also tracks the relay URL so the voice bridge follows phone-UI changes.
    this.unsubCore = this.core.subscribe(() => {
      const url = this.core.source.status.url;
      if (url !== this.micRelayUrl) {
        this.micRelayUrl = url;
        this.mic.setRelayUrl(url);
      }
      this.updateStatusBar();
      this.maybeRebuildForFeed();
    });

    this.core.start();
    await this.createPage();
    return this.pageReady;
  }

  private stopLoops() {
    if (this.loopTimer) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.statusTimer) {
      clearInterval(this.statusTimer);
      this.statusTimer = null;
    }
    if (this.rebuildDebounce) {
      clearTimeout(this.rebuildDebounce);
      this.rebuildDebounce = null;
    }
  }

  private pauseForShutdown() {
    if (this.suspended) return;
    this.suspended = true;
    this.pendingFrame = null;
    this.pendingFlush = false;
    this.stopLoops();
    console.log("[observatory-g2] page torn down — pausing updates");
  }

  private resetTileCache() {
    this.lastTileFrames = TILES.map(() => null);
  }

  private async resumeFromForeground() {
    this.shutdownPending = false;
    this.resetTileCache();
    if (this.suspended) {
      this.suspended = false;
      this.startLoops();
    }
    await this.renderAndFlush();
  }

  private async requestShutdown() {
    if (!this.bridge || this.exited) return;
    const ok = await this.bridge.shutDownPageContainer(1);
    if (ok) {
      // On real glasses exitMode=1 shows a confirmation layer; wait to see if
      // the host actually tears down containers (simulator does immediately,
      // without emitting SYSTEM_EXIT_EVENT) or resumes via FOREGROUND_ENTER.
      this.shutdownPending = true;
    }
  }

  detach() {
    this.exited = true;
    this.stopLoops();
    this.unsubEvent?.();
    this.unsubDevice?.();
    this.unsubCore?.();
    this.mic.stop();
    this.core.stop();
  }

  private async createPage(): Promise<void> {
    if (!this.bridge || this.exited) return;
    const page = this.buildScenePage(CreateStartUpPageContainer);
    const result = await this.bridge.createStartUpPageContainer(page);
    this.createAttempts++;
    if (result !== StartUpPageCreateResult.success && this.createAttempts < 4) {
      console.warn(
        `[observatory-g2] createStartUpPageContainer → ${result}, retrying`,
      );
      await sleep(600);
      return this.createPage();
    }
    if (result !== StartUpPageCreateResult.success) {
      console.error(`[observatory-g2] page create failed: ${result}`);
      return;
    }
    this.pageReady = true;
    this.resetTileCache();
    this.startLoops();
    // First frame + ready marker (simulator automation keys off this).
    await this.renderAndFlush();
    console.log(READY_MARKER);
    // Voice bridge: page exists now, so the host will accept audioControl
    // (Even SDK FAQ: create the startup page before opening the glasses MIC).
    this.mic.start();
  }

  private async rebuildPage() {
    if (!this.bridge || this.exited || !this.pageReady) return;
    const page = this.buildScenePage(RebuildPageContainer);
    const ok = await this.bridge.rebuildPageContainer(page);
    if (!ok) {
      console.error("[observatory-g2] rebuild failed");
      return;
    }
    this.lastFeedEpoch = this.core.feedEpoch;
    this.resetTileCache();
    await this.renderAndFlush();
  }

  private buildScenePage<T extends CreateStartUpPageContainer | RebuildPageContainer>(
    ctor: new (data: {
      containerTotalNum: number;
      textObject: TextContainerProperty[];
      listObject: ListContainerProperty[];
      imageObject: ImageContainerProperty[];
      menuObject: MenuContainerProperty;
    }) => T,
  ): T {
    const catalog = this.core.view === "catalog";
    const statusText = this.statusContent();
    this.lastStatusContent = statusText;

    const textObject = [
      new TextContainerProperty({
        xPosition: STATUS_BAR.x,
        yPosition: STATUS_BAR.y,
        width: STATUS_BAR.w,
        height: STATUS_BAR.h,
        borderWidth: 0,
        paddingLength: 2,
        containerID: STATUS_BAR.id,
        containerName: STATUS_BAR.name,
        content: statusText,
        // Exactly one container may capture input per page:
        // status bar on scope/vitals (full-height scene), list on catalog.
        isEventCapture: catalog ? 0 : 1,
        zOrderIndex: STATUS_BAR.z,
      }),
    ];

    const listObject = catalog
      ? (() => {
          const feed = this.core.buildFeed();
          return [
            new ListContainerProperty({
              xPosition: FEED_FULL.x,
              yPosition: FEED_FULL.y,
              width: FEED_FULL.w,
              height: FEED_FULL.h,
              borderWidth: 1,
              borderColor: 5,
              paddingLength: 4,
              containerID: FEED_FULL.id,
              containerName: FEED_FULL.name,
              isEventCapture: 1,
              zOrderIndex: FEED_FULL.z,
              itemContainer: new ListItemContainerProperty({
                itemCount: feed.length,
                itemWidth: FEED_FULL.w - 24,
                isItemSelectBorderEn: 1,
                itemName: feed.map((f) => sanitizeText(f.label)),
              }),
            }),
          ];
        })()
      : [];

    const imageObject = catalog
      ? []
      : TILES.map(
          (tile) =>
            new ImageContainerProperty({
              xPosition: tile.x,
              yPosition: tile.y,
              width: tile.w,
              height: tile.h,
              containerID: tile.id,
              containerName: tile.name,
              zOrderIndex: tile.z,
            }),
        );

    const containerTotalNum =
      textObject.length + listObject.length + imageObject.length;

    return new ctor({
      containerTotalNum,
      textObject,
      listObject,
      imageObject,
      menuObject: this.buildMenu(),
    });
  }

  private buildMenu(): MenuContainerProperty {
    const next =
      this.core.view === "scope"
        ? "Vitals"
        : this.core.view === "vitals"
          ? "Catalog"
          : this.core.view === "catalog"
            ? "Vox"
            : "Scope";
    return new MenuContainerProperty({
      menuItems: [
        new MenuItemProperty({ itemName: `View: ${next}`, itemID: 1 }),
        new MenuItemProperty({
          itemName: `Head track: ${this.core.headTrack ? "on" : "off"}`,
          itemID: 3,
        }),
        new MenuItemProperty({ itemName: "Sync relay", itemID: 4 }),
        new MenuItemProperty({
          itemName: `Voice: ${this.mic.active ? "stop" : "start"}`,
          itemID: 5,
        }),
        new MenuItemProperty({ itemName: "Poll OS", itemID: 6 }),
        new MenuItemProperty({ itemName: "Focus on OS", itemID: 7 }),
        new MenuItemProperty({ itemName: "Run node", itemID: 8 }),
        new MenuItemProperty({ itemName: "Approve pending", itemID: 9 }),
        new MenuItemProperty({ itemName: "Reject pending", itemID: 10 }),
        new MenuItemProperty({ itemName: "Toggle Sky View", itemID: 11 }),
      ],
    });
  }

  // ------------------------------------------------------------ frame loop

  private startLoops() {
    if (this.loopTimer || this.exited || this.suspended) return;
    this.scheduleLoop();
    if (!this.statusTimer) {
      this.statusTimer = setInterval(() => this.updateStatusBar(), 1000);
    }
  }

  private scheduleLoop() {
    if (this.exited || this.suspended) return;
    // Adaptive pacing: never schedule faster than the last measured
    // tile flush (sends are paced ~100ms each on hardware).
    const target = 1000 / this.core.fps;
    const interval = Math.max(target, this.sendEmaMs + 60);
    this.loopTimer = setTimeout(() => {
      this.loopTimer = null;
      void this.renderAndFlush().then(() => this.scheduleLoop());
    }, interval);
  }

  private async renderAndFlush() {
    if (!this.ctx || this.exited || !this.pageReady || this.suspended) return;
    if (this.core.view === "catalog") return; // list-only page, no images
    const t = (Date.now() - this.t0) / 1000;
    const { frame } = this.core.renderFrame(this.ctx, t);
    this.pendingFrame = frame;
    await this.flush();
  }

  private async flush() {
    if (!this.bridge || this.suspended || this.sending) {
      this.pendingFlush = true;
      return;
    }
    this.sending = true;
    try {
      while (this.pendingFrame && !this.exited && !this.suspended) {
        const shouldContinue = this.pendingFlush;
        this.pendingFlush = false;
        const frame = this.pendingFrame;
        this.pendingFrame = null;
        if (!shouldContinue && this.pendingFrame === null && frame === null) break;

        const t0 = performance.now();
        let tornDown = false;
        let sentCount = 0;
        for (let i = 0; i < TILES.length; i++) {
          const tile = TILES[i];
          const tilePixels = new Uint8Array(tile.w * tile.h);
          const tileY = tile.y - SCENE.y;
          for (let y = 0; y < tile.h; y++) {
            const srcStart = (tileY + y) * SCENE.w + tile.x;
            tilePixels.set(frame.subarray(srcStart, srcStart + tile.w), y * tile.w);
          }
          const prev = this.lastTileFrames[i];
          if (prev && prev.length === tilePixels.length) {
            let same = true;
            for (let k = 0; k < tilePixels.length; k++) {
              if (prev[k] !== tilePixels[k]) {
                same = false;
                break;
              }
            }
            if (same) continue;
          }
          const data = tileToGray8(
            frame,
            SCENE.w,
            tile.x,
            tileY,
            tile.w,
            tile.h,
          );
          const res = await this.bridge.updateImageRawData(
            new ImageRawDataUpdate({
              containerID: tile.id,
              containerName: tile.name,
              imageData: data,
            }),
          );
          sentCount++;
          if (!ImageRawDataUpdateResult.isSuccess(res)) {
            if (this.shutdownPending) {
              this.pauseForShutdown();
              tornDown = true;
              break;
            }
            this.lastTileFrames[i] = null;
            console.warn(`[observatory-g2] ${tile.name} send: ${res}`);
          } else {
            this.lastTileFrames[i] = tilePixels;
          }
        }
        if (tornDown) break;
        if (sentCount > 0) {
          this.sendEmaMs =
            this.sendEmaMs * 0.7 + (performance.now() - t0) * 0.3;
        }
      }
    } finally {
      this.sending = false;
    }
  }

  // ----------------------------------------------------------- text / feed

  private showStatusToast(message: string, durationMs = 3500) {
    this.statusToast = message;
    this.statusToastUntil = Date.now() + durationMs;
    this.updateStatusBar();
  }

  private statusContent(): string {
    if (this.mic.active) {
      const sec = Math.max(0, Math.floor(this.mic.seconds));
      return sanitizeText(`● REC ${sec}s / MIC → OBSERVATORY`);
    }
    if (this.statusToast && Date.now() < this.statusToastUntil) {
      return sanitizeText(`● ${this.statusToast}`);
    }
    if (this.statusToast) {
      this.statusToast = "";
      this.statusToastUntil = 0;
    }
    const ws = this.core.source.workspace;
    const hud = ws.hudStatus;
    if (hud && hud.text && (!hud.expiresAt || Date.now() <= hud.expiresAt)) {
      return sanitizeText(`● ${hud.tag} / ${hud.text.toUpperCase()}`);
    }
    const worst = worstStatus(ws.nodes);
    const alerting = ws.incidents.length > 0;
    const state = alerting
      ? `ALERT ${ws.incidents.length}`
      : worst === "crit"
        ? "CRIT"
        : worst === "warn"
          ? "WARN"
          : worst === "busy"
            ? "BUSY"
            : "NOMINAL";
    const running = ws.tasks.filter((t) => t.status === "running").length;
    const live = this.core.source.status.state === "live" ? "LIVE / " : "";
    const bat =
      this.core.battery > 0 ? ` / BAT ${Math.round(this.core.battery)}%` : "";
    return sanitizeText(
      `● OBSERVATORY / ${live}${state} / ${ws.nodes.length}N ${running}R${bat}`,
    );
  }

  private updateStatusBar() {
    if (!this.bridge || !this.pageReady || this.exited || this.suspended) return;
    const content = this.statusContent();
    if (content === this.lastStatusContent) return;
    this.lastStatusContent = content;
    void this.bridge
      .textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: STATUS_BAR.id,
          containerName: STATUS_BAR.name,
          content,
        }),
      )
      .then((ok) => {
        if (!ok && this.shutdownPending) this.pauseForShutdown();
      });
  }

  /**
   * Lists can't update in place — rebuilding the whole page is the only
   * option, so in catalog mode rebuild only when feed content changes
   * (status transitions), debounced to avoid flicker churn. Scope and
   * vitals have no list container, so they skip rebuilds entirely.
   */
  private maybeRebuildForFeed() {
    if (this.core.view !== "catalog") {
      this.lastFeedEpoch = this.core.feedEpoch;
      return;
    }
    if (this.core.feedEpoch === this.lastFeedEpoch) return;
    if (this.rebuildDebounce) return;
    this.rebuildDebounce = setTimeout(() => {
      this.rebuildDebounce = null;
      if (this.core.view === "catalog" && this.core.feedEpoch !== this.lastFeedEpoch) {
        void this.rebuildPage();
      }
    }, 1500);
  }

  // ----------------------------------------------------------------- input

  private async handleEvent(event: HubEvent) {
    if (this.exited) return;

    // Glasses MIC frames (voice bridge) — independent of UI containers.
    if (event.audioEvent) {
      this.mic.handleAudioEvent(event.audioEvent);
      return;
    }

    // Contextual menu selections (independent of the capturing container).
    const menuId = event.menuItemClickEvent?.itemID;
    if (menuId !== undefined) {
      await this.handleMenuAction(menuId);
      return;
    }

    // Feed list selection (catalog view).
    const listEvent = event.listEvent;
    if (listEvent) {
      const type = listEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
      if (type === OsEventTypeList.CLICK_EVENT) {
        const index = listEvent.currentSelectItemIndex ?? 0;
        if (this.core.selectFeedIndex(index)) {
          this.core.setView("scope");
          await this.persist("ovg2.view", "scope");
          await this.rebuildPage();
          const label =
            this.core.source.workspace.nodes.find(
              (n) => n.id === this.core.selectedId,
            )?.label ?? this.core.selectedId ?? "NODE";
          this.showStatusToast(`FOCUSED ${label.toUpperCase().slice(0, 24)}`, 2200);
        }
      } else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
        await this.requestShutdown();
      }
      return;
    }

    // Status bar input capture (scope/vitals views — no bottom menu list).
    const textEvent = event.textEvent;
    if (textEvent) {
      const type = textEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
      switch (type) {
        case OsEventTypeList.SCROLL_TOP_EVENT:
          this.core.stepSelection(-1);
          await this.renderAndFlush();
          break;
        case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        case OsEventTypeList.CLICK_EVENT:
          this.core.stepSelection(1);
          await this.renderAndFlush();
          break;
        case OsEventTypeList.DOUBLE_CLICK_EVENT:
          await this.requestShutdown();
          break;
        case OsEventTypeList.FOREGROUND_ENTER_EVENT:
          await this.resumeFromForeground();
          break;
        case OsEventTypeList.SYSTEM_EXIT_EVENT:
        case OsEventTypeList.ABNORMAL_EXIT_EVENT:
          this.detach();
          break;
        default:
          break;
      }
      return;
    }

    const sys = event.sysEvent;
    if (!sys) return;
    const type = sys.eventType ?? OsEventTypeList.CLICK_EVENT;

    switch (type) {
      case OsEventTypeList.SCROLL_TOP_EVENT:
        if (this.core.view !== "catalog") {
          this.core.stepSelection(-1);
          await this.renderAndFlush();
        }
        break;
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      case OsEventTypeList.CLICK_EVENT:
        if (this.core.view !== "catalog") {
          this.core.stepSelection(1);
          await this.renderAndFlush();
        }
        break;
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        // Root-page exit contract: system confirmation dialog. Required.
        await this.requestShutdown();
        break;
      case OsEventTypeList.SYSTEM_EXIT_EVENT:
        console.log("[observatory-g2] system exit event");
        this.detach();
        break;
      case OsEventTypeList.ABNORMAL_EXIT_EVENT:
        this.detach();
        break;
      case OsEventTypeList.FOREGROUND_ENTER_EVENT:
        // Catch up immediately after menu dismiss / app resume.
        await this.resumeFromForeground();
        break;
      case OsEventTypeList.FOREGROUND_EXIT_EVENT:
        // Ambiguous with contextual-menu dismissal by design; the OS
        // suspends the WebView when truly backgrounded, so no action.
        break;
      case OsEventTypeList.IMU_DATA_REPORT: {
        const imu = sys.imuData;
        if (imu) this.core.applyImu(imu.x ?? 0, imu.y ?? 0, imu.z ?? 0);
        break;
      }
      default:
        break;
    }
  }

  private async handleMenuAction(itemID: number) {
    switch (itemID) {
      case 1: {
        // View: next
        this.core.cycleView();
        await this.persist("ovg2.view", this.core.view);
        await this.rebuildPage();
        break;
      }
      case 2: {
        // Refresh data
        if (this.core.source.status.mode === "relay") {
          await this.core.source.syncNow();
          this.showStatusToast("SYNCED LIVE STATE");
        } else {
          this.showStatusToast("REFRESHED VIEW");
        }
        this.core.source.setMode(this.core.source.status.mode);
        await this.renderAndFlush();
        break;
      }
      case 3: {
        // Head track toggle
        const next = !this.core.headTrack;
        this.core.setHeadTrack(next);
        await this.persist("ovg2.headtrack", next ? "1" : "0");
        try {
          await this.bridge?.imuControl(
            next,
            next ? ImuReportPace.P500 : undefined,
          );
        } catch (err) {
          console.warn("[observatory-g2] imuControl failed", err);
        }
        await this.rebuildPage(); // re-declare menu with new label
        break;
      }
      case 4: {
        // Sync relay
        const url = this.core.source.status.url;
        if (!url) {
          await this.persist("ovg2.hint", "set-relay-url-in-phone-app");
          this.showStatusToast("SET RELAY URL IN PHONE");
        } else {
          this.core.setDataSource("relay");
          await this.core.source.syncNow();
          this.showStatusToast("SYNCED RELAY");
        }
        await this.renderAndFlush();
        break;
      }
      case 5: {
        // Voice input: toggle the glasses MIC session
        await this.phoneToggleVoice();
        break;
      }
      case 6: {
        const ok = await this.sendOsCommand({ action: "poll_all" });
        this.showStatusToast(ok ? "POLL QUEUED ON OS" : "RELAY UNREACHABLE");
        break;
      }
      case 7: {
        if (!this.core.selectedId) {
          this.showStatusToast("SELECT A NODE FIRST");
          break;
        }
        const ok = await this.sendOsCommand({
          action: "focus_node",
          nodeId: this.core.selectedId,
        });
        const label =
          this.core.source.workspace.nodes.find(
            (n) => n.id === this.core.selectedId,
          )?.label ?? this.core.selectedId;
        this.showStatusToast(
          ok ? `FOCUSED ${label.toUpperCase().slice(0, 24)}` : "RELAY UNREACHABLE",
        );
        break;
      }
      case 8: {
        if (!this.core.selectedId) {
          this.showStatusToast("SELECT A NODE FIRST");
          break;
        }
        const ok = await this.sendOsCommand({
          action: "fire_node",
          nodeId: this.core.selectedId,
        });
        const label =
          this.core.source.workspace.nodes.find(
            (n) => n.id === this.core.selectedId,
          )?.label ?? this.core.selectedId;
        this.showStatusToast(
          ok ? `RAN ${label.toUpperCase().slice(0, 28)}` : "RELAY UNREACHABLE",
        );
        break;
      }
      case 9: {
        const pendingId = this.core.source.workspace.pendingApproval?.id;
        await this.sendOsCommand({ action: "approve_pending", id: pendingId });
        break;
      }
      case 10: {
        const pendingId = this.core.source.workspace.pendingApproval?.id;
        await this.sendOsCommand({ action: "reject_pending", id: pendingId });
        break;
      }
      case 11: {
        await this.sendOsCommand({ action: "toggle_sky_view" });
        break;
      }
      default:
        break;
    }
  }

  async sendOsCommand(cmd: {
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
  }): Promise<boolean> {
    const url = this.core.source.status.url;
    if (!url) return false;
    try {
      const tok =
        typeof localStorage !== "undefined"
          ? (localStorage.getItem("ovg-relay-token") ?? "").trim()
          : "";
      const res = await fetch(`${url}/api/glasses/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
        },
        body: JSON.stringify(cmd),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // ----------------------------------------------------------- persistence

  private async restoreSettings() {
    try {
      const view = await this.bridge?.getLocalStorage("ovg2.view");
      if (view === "scope" || view === "vitals" || view === "catalog" || view === "vox") {
        this.core.view = view;
      }
      const headtrack = await this.bridge?.getLocalStorage("ovg2.headtrack");
      if (headtrack === "1") this.core.setHeadTrack(true);
      const fps = await this.bridge?.getLocalStorage("ovg2.fps");
      if (fps) this.core.setFps(Number(fps) || 4);
      const relayUrl = await this.bridge?.getLocalStorage("ovg2.relayUrl");
      if (relayUrl) {
        this.core.source.setRelayUrl(relayUrl);
        const mode = await this.bridge?.getLocalStorage("ovg2.mode");
        if (mode === "relay") this.core.source.setMode("relay");
      }
    } catch {
      // Storage is best-effort.
    }
  }

  private async persist(key: string, value: string) {
    try {
      await this.bridge?.setLocalStorage(key, value);
    } catch {
      // best-effort
    }
  }

  /** Phone-UI hooks (same actions as menu items). */
  async phoneSetView(view: "scope" | "vitals" | "catalog" | "vox") {
    this.core.setView(view);
    await this.persist("ovg2.view", view);
    await this.rebuildPage();
  }

  async phoneSetFps(fps: number) {
    this.core.setFps(fps);
    await this.persist("ovg2.fps", String(fps));
  }

  async phoneSetHeadTrack(on: boolean) {
    if (this.core.headTrack === on) return;
    await this.handleMenuAction(3);
  }

  async phoneSetRelay(url: string, mode: "demo" | "relay") {
    await this.persist("ovg2.relayUrl", url);
    await this.persist("ovg2.mode", mode);
    this.core.setDataSource(mode, url);
    this.updateStatusBar();
  }

  /**
   * Voice input toggle — same action from the glasses contextual menu and
   * the phone UI. Starts/stops the glasses MIC → relay session; the relay
   * transcribes and the Observatory app picks the text up as voice input.
   */
  async phoneToggleVoice() {
    if (this.mic.active) {
      await this.mic.endSession("manual");
    } else {
      await this.mic.beginSession();
    }
    // Re-declare the menu so the "Voice: start/stop" label matches state.
    await this.rebuildPage();
    this.updateStatusBar();
  }

  async phoneExit() {
    await this.requestShutdown();
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}