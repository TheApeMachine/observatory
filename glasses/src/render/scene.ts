/**
 * The Observatory scene renderer — isometric 2.5D view of the agent OS.
 *
 * Draws the graph-IR workspace the same way the main app's iso board does:
 * nodes as extruded prisms on a diamond grid, protocol edges as PCB-style
 * traces with traveling packets, status lamps with the mockup's blink
 * patterns, and a detail card for the selected node.
 *
 * Renders into a 2x-supersampled canvas (1152x524 for the 576x262 scene
 * strip); the rasterizer downsamples + quantizes to 16 greyscale levels.
 */

import type { GlassesNode, GlassesWorkspace, NodeStatus, ViewMode } from "../data/model";
import {
  drawBrackets,
  drawMeter,
  drawPrism,
  drawSelectionRing,
  drawShadow,
  drawStarfield,
  drawStatusGlyph,
  isoDepth,
  isoPoint,
  L,
  makeCamera,
  polygon,
  cellCorners,
  type IsoCamera,
  type SceneCtx,
} from "./iso";
import { drawText, drawTextCentered, drawTextRight, fitText, textWidth } from "./font";

export interface SceneState {
  workspace: GlassesWorkspace;
  selectedId: string | null;
  view: Extract<ViewMode, "scope" | "vitals" | "vox">;
  /** Animation clock, seconds. */
  t: number;
  /** IMU-driven azimuth offset, radians. */
  headYaw: number;
  /** True when fed by the live Observatory relay. */
  live?: boolean;
}

/** Status lamp blink patterns, ported from mockup/config.js. */
type LampKey = "ok" | "busy" | "warn" | "crit" | "off";
const LAMP: Record<LampKey, { period: number; peak: number; low: number }> = {
  ok: { period: 0, peak: 1.4, low: 1.4 },
  busy: { period: 1.8, peak: 1.4, low: 0.45 },
  warn: { period: 0.9, peak: 1.6, low: 0.12 },
  crit: { period: 0.34, peak: 1.8, low: 0.05 },
  off: { period: 0, peak: 0, low: 0 },
};

function lampKey(status: NodeStatus): LampKey {
  return status === "idle" ? "ok" : status;
}

function lampLevel(status: NodeStatus, t: number): number {
  if (status === "off") return 1;
  const p = LAMP[lampKey(status)];
  if (p.period <= 0) return 13;
  const phase = (t % p.period) / p.period;
  // Smooth triangle wave between low and peak.
  const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  return p.low + (p.peak - p.low) * tri;
}

function lampGlyph(status: NodeStatus): "circle" | "ring" | "up" | "cross" {
  switch (status) {
    case "busy":
      return "circle";
    case "warn":
      return "up";
    case "crit":
      return "cross";
    default:
      return "ring";
  }
}

/** Layout constants for the 576x262 full-height scene (final, non-supersampled). */
const BOARD_CX = 172;
const BOARD_CY = 152;
const BOARD_SCALE = 34; // final px per grid unit
const CARD = { x: 344, y: 28, w: 220, h: 206 };

const wipeStateByCtx = new WeakMap<
  object,
  { lastView: string | null; wipeStartT: number }
>();

export function renderScene(
  ctx: SceneCtx,
  w: number,
  h: number,
  state: SceneState,
): void {
  const px = 2; // supersample factor: all coords below are in device px
  ctx.clearRect(0, 0, w, h);

  const wipeKey = (ctx as unknown as { canvas?: object }).canvas ?? (ctx as unknown as object);
  let wipe = wipeStateByCtx.get(wipeKey);
  if (!wipe) {
    wipe = { lastView: null, wipeStartT: -10 };
    wipeStateByCtx.set(wipeKey, wipe);
  }
  if (wipe.lastView !== null && wipe.lastView !== state.view) {
    wipe.wipeStartT = state.t;
  }
  wipe.lastView = state.view;

  if (state.view === "vitals") {
    renderVitals(ctx, w, h, state, px);
  } else if (state.view === "vox") {
    renderVox(ctx, w, h, state, px);
  } else {
    drawStarfield(ctx, w, h, state.t);
    renderScope(ctx, state, px);
  }

  // Crisp 3-frame phosphor horizontal scan-wipe on SCOPE <-> VITALS transitions
  const wipeElapsed = state.t - wipe.wipeStartT;
  if (wipeElapsed >= 0 && wipeElapsed < 0.28) {
    const k = wipeElapsed / 0.28;
    const beamY = Math.round(k * h);
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${(1 - k) * 0.72})`;
    ctx.fillRect(0, beamY - 2 * px, w, 4 * px);
    ctx.fillStyle = `rgba(255,255,255,${(1 - k) * 0.24})`;
    ctx.fillRect(0, beamY - 8 * px, w, 16 * px);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- scope view

function computeBoardFit(ws: GlassesWorkspace): {
  offsetX: number;
  offsetZ: number;
  extent: number;
  scale: number;
} {
  if (ws.nodes.length === 0) {
    return { offsetX: 0, offsetZ: 0, extent: 2.6, scale: BOARD_SCALE };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const n of ws.nodes) {
    if (n.grid[0] < minX) minX = n.grid[0];
    if (n.grid[0] > maxX) maxX = n.grid[0];
    if (n.grid[1] < minZ) minZ = n.grid[1];
    if (n.grid[1] > maxZ) maxZ = n.grid[1];
  }
  const offsetX = (minX + maxX) / 2;
  const offsetZ = (minZ + maxZ) / 2;
  const halfSpan = Math.max(
    (maxX - minX) / 2,
    (maxZ - minZ) / 2,
    1.5,
  );
  const extent = Math.max(2.6, halfSpan + 1.1);
  // Fit arbitrarily large auto-expanding graphs inside ~306x188px on the left of the 576x262 canvas.
  const scale = Math.max(
    6,
    Math.min(34, Math.min(153 / (extent * 2 * 0.866), 88 / (extent * 2 * 0.5))),
  );
  return { offsetX, offsetZ, extent, scale };
}

function renderScope(
  ctx: SceneCtx,
  state: SceneState,
  px: number,
): void {
  const ws = state.workspace;
  const fit = computeBoardFit(ws);
  const cam = makeCamera(
    BOARD_CX * px,
    BOARD_CY * px,
    fit.scale * px,
    state.headYaw + state.t * 0.02, // slow ambient turn + head tracking
  );

  drawBoard(ctx, cam, fit.extent, px);
  const centeredWs: GlassesWorkspace = {
    ...ws,
    nodes: ws.nodes.map((n) => ({
      ...n,
      grid: [n.grid[0] - fit.offsetX, n.grid[1] - fit.offsetZ],
    })),
  };
  drawEdges(ctx, cam, centeredWs, state.t, px);
  drawNodes(ctx, cam, centeredWs, state, px);

  // View title, top-left.
  ctx.fillStyle = L(8);
  drawText(ctx, state.live ? "SCOPE · LIVE" : "SCOPE", 10 * px, 8 * px, px);

  const selected = ws.nodes.find((n) => n.id === state.selectedId) ?? null;
  drawCard(ctx, ws, selected, state.t, px);
}

function drawBoard(
  ctx: SceneCtx,
  cam: IsoCamera,
  extent: number,
  px: number,
): void {
  // Grid lines.
  ctx.strokeStyle = L(3);
  ctx.lineWidth = 1.5;
  for (let i = -Math.floor(extent); i <= Math.floor(extent); i++) {
    const a = isoPoint(cam, i, -extent, 0);
    const b = isoPoint(cam, i, extent, 0);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    const c = isoPoint(cam, -extent, i, 0);
    const d = isoPoint(cam, extent, i, 0);
    ctx.beginPath();
    ctx.moveTo(c[0], c[1]);
    ctx.lineTo(d[0], d[1]);
    ctx.stroke();
  }

  // Board rim (plinth edge): brighter boundary + front side faces.
  const rim = cellCorners(cam, 0, 0, extent, 0);
  ctx.strokeStyle = L(6);
  ctx.lineWidth = 2;
  polygon(ctx, rim);
  ctx.stroke();

  // Front faces of the plinth (the two rim edges closest to the viewer).
  const depth = 0.16;
  const rimBottom = cellCorners(cam, 0, 0, extent, -depth);
  // Find the two front edges: those whose midpoint has the largest screen y.
  const edges: { k: number; my: number }[] = [];
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4;
    const my = (rim[k][1] + rim[k2][1]) / 2;
    edges.push({ k, my });
  }
  edges.sort((a, b) => b.my - a.my);
  ctx.fillStyle = L(4);
  for (const e of edges.slice(0, 2)) {
    const k2 = (e.k + 1) % 4;
    polygon(ctx, [rim[e.k], rim[k2], rimBottom[k2], rimBottom[e.k]]);
    ctx.fill();
  }
  void px;
}

interface EdgePath {
  pts: [number, number][];
  length: number;
}

function buildEdgePath(
  cam: IsoCamera,
  a: GlassesNode,
  b: GlassesNode,
): EdgePath {
  const y = 0.05;
  const start = isoPoint(cam, a.grid[0], a.grid[1], y);
  const end = isoPoint(cam, b.grid[0], b.grid[1], y);
  // PCB-style route: leave a along x, elbow, arrive along z (or vice versa),
  // chosen by which axis separates the cells more.
  const dx = b.grid[0] - a.grid[0];
  const dz = b.grid[1] - a.grid[1];
  let mid: [number, number];
  if (Math.abs(dx) >= Math.abs(dz)) {
    mid = isoPoint(cam, b.grid[0], a.grid[1], y);
  } else {
    mid = isoPoint(cam, a.grid[0], b.grid[1], y);
  }
  const pts: [number, number][] = [start, mid, end];
  let length = 0;
  for (let i = 1; i < pts.length; i++) {
    length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return { pts, length };
}

function pointOnPath(path: EdgePath, u: number): [number, number] {
  const target = Math.max(0, Math.min(1, u)) * path.length;
  let acc = 0;
  for (let i = 1; i < path.pts.length; i++) {
    const segLen = Math.hypot(
      path.pts[i][0] - path.pts[i - 1][0],
      path.pts[i][1] - path.pts[i - 1][1],
    );
    if (acc + segLen >= target) {
      const f = segLen === 0 ? 0 : (target - acc) / segLen;
      return [
        path.pts[i - 1][0] + (path.pts[i][0] - path.pts[i - 1][0]) * f,
        path.pts[i - 1][1] + (path.pts[i][1] - path.pts[i - 1][1]) * f,
      ];
    }
    acc += segLen;
  }
  return path.pts[path.pts.length - 1];
}

function drawEdges(
  ctx: SceneCtx,
  cam: IsoCamera,
  ws: GlassesWorkspace,
  t: number,
  px: number,
): void {
  const byId = new Map(ws.nodes.map((n) => [n.id, n]));
  for (const edge of ws.edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) continue;
    const path = buildEdgePath(cam, a, b);

    // Trace.
    ctx.strokeStyle = L(5 + Math.round(edge.activity * 4));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(path.pts[0][0], path.pts[0][1]);
    for (let i = 1; i < path.pts.length; i++) ctx.lineTo(path.pts[i][0], path.pts[i][1]);
    ctx.stroke();

    // Port stubs at both ends.
    ctx.fillStyle = L(7);
    for (const p of [path.pts[0], path.pts[path.pts.length - 1]]) {
      ctx.fillRect(p[0] - 2, p[1] - 2, 4, 4);
    }

    // Packets: count + speed scale with activity. Each packet is a bright
    // head with a short fading trail.
    const count = edge.activity > 0.05 ? 1 + Math.floor(edge.activity * 2.4) : 0;
    const speed = 0.22 + edge.activity * 0.3; // path fractions per second
    for (let i = 0; i < count; i++) {
      const phase = (i / count + (edge.id.charCodeAt(1) % 7) / 7) % 1;
      const u = (t * speed + phase) % 1;
      const head = pointOnPath(path, u);
      const tail = pointOnPath(path, u - 0.045);
      ctx.strokeStyle = L(8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tail[0], tail[1]);
      ctx.lineTo(head[0], head[1]);
      ctx.stroke();
      ctx.fillStyle = L(15);
      const s = 3 * (px / 2);
      ctx.fillRect(head[0] - s / 2, head[1] - s / 2, s, s);
    }
  }
}

function drawNodes(
  ctx: SceneCtx,
  cam: IsoCamera,
  ws: GlassesWorkspace,
  state: SceneState,
  px: number,
): void {
  const sorted = [...ws.nodes].sort(
    (a, b) => isoDepth(cam, a.grid[0], a.grid[1]) - isoDepth(cam, b.grid[0], b.grid[1]),
  );

  // Label pass runs after all prisms so front boxes never occlude tags.
  const labels: { text: string; x: number; y: number; selected: boolean }[] = [];

  for (const node of sorted) {
    const [gx, gz] = node.grid;
    const selected = node.id === state.selectedId;
    const height = 0.22 + node.load * 0.85;
    const half = 0.34;

    drawShadow(ctx, cam, gx, gz, half * 1.25, 2);

    const levels = selected
      ? { top: 12, left: 6, right: 3, edge: 15 }
      : { top: 8, left: 4, right: 2, edge: 12 };
    drawPrism(ctx, cam, gx, gz, height, half, levels);

    // Category glyph engraved on the top face (deferred to second pass
    // so taller prisms in front stay clean, dark text on bright face).
    const [tx, ty] = isoPoint(cam, gx, gz, height);
    labels.push({
      text: node.tag.slice(0, 4),
      x: tx,
      y: ty - 2.5 * px,
      selected,
    });

    // Status lamp on a pole above the prism.
    const [lx, ly] = isoPoint(cam, gx, gz, height + 0.55);
    ctx.strokeStyle = L(6);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, ty - 4 * px);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    const lamp = lampLevel(node.status, state.t);
    const bright = Math.max(2, Math.round(lamp * 9));
    ctx.fillStyle = L(bright);
    const r = 3.2 * (px / 2);
    ctx.beginPath();
    ctx.arc(lx, ly - r, r, 0, Math.PI * 2);
    ctx.fill();
    if (bright >= 11) {
      // Glow ring at high brightness.
      ctx.strokeStyle = L(Math.max(2, bright - 6));
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lx, ly - r, r * 2.1, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (selected) {
      drawSelectionRing(ctx, cam, gx, gz, 0.66, state.t, 12);
      const [bx, by] = isoPoint(cam, gx, gz, height + 0.88);
      drawBrackets(ctx, bx - 24 * px, by - 6 * px, 48 * px, 34 * px, 7 * px, 15);
    }
  }

  // Second pass: crisp dark engraved labels on top faces.
  for (const label of labels) {
    ctx.fillStyle = L(label.selected ? 0 : 1);
    drawTextCentered(ctx, label.text, label.x, label.y, px);
  }
}

// ---------------------------------------------------------------- detail card

function drawCard(
  ctx: SceneCtx,
  ws: GlassesWorkspace,
  node: GlassesNode | null,
  t: number,
  px: number,
): void {
  const { x, y, w, h } = CARD;
  // Panel frame.
  ctx.strokeStyle = L(8);
  ctx.lineWidth = 2;
  ctx.strokeRect(x * px, y * px, w * px, h * px);
  // Corner accents.
  ctx.strokeStyle = L(14);
  ctx.lineWidth = 2.5;
  const c = 8 * px;
  ctx.beginPath();
  ctx.moveTo(x * px, y * px + c);
  ctx.lineTo(x * px, y * px);
  ctx.lineTo(x * px + c, y * px);
  ctx.moveTo((x + w) * px - c, (y + h) * px);
  ctx.lineTo((x + w) * px, (y + h) * px);
  ctx.lineTo((x + w) * px, (y + h) * px - c);
  ctx.stroke();

  const padX = (x + 10) * px;
  const maxW = (w - 20) * px;
  let cy = (y + 12) * px;
  const lineH = 12 * px;
  const footerY = (y + h - 14) * px;

  if (!node) {
    ctx.fillStyle = L(12);
    drawText(ctx, "NO NODE SELECTED", padX, cy, px);
    cy += lineH;
    ctx.fillStyle = L(7);
    drawText(
      ctx,
      fitText("SWIPE OR CLICK TO FOCUS", maxW / px),
      padX,
      cy,
      px,
    );
    cy += lineH * 1.4;
    drawSummaryLines(ctx, ws, padX, cy, maxW, px, t);
    ctx.fillStyle = L(5);
    drawText(ctx, "SWIPE NODE / HOLD MENU", padX, footerY, px);
    return;
  }

  // Header: status glyph + label.
  drawStatusGlyph(
    ctx,
    lampGlyph(node.status),
    padX + 3.5 * px,
    cy + 2.5 * px,
    3.6 * px,
    node.status === "crit" ? 15 : 13,
  );
  ctx.fillStyle = L(15);
  drawText(ctx, fitText(node.label.toUpperCase(), (maxW - 12 * px) / px), padX + 10 * px, cy, px);
  cy += lineH * 1.05;

  // Subtle divider under header.
  ctx.fillStyle = L(4);
  ctx.fillRect(padX, cy - 3 * px, maxW, px);
  cy += 4 * px;

  // Meta line: category · status · load.
  ctx.fillStyle = L(10);
  drawText(
    ctx,
    fitText(
      `${node.category} / ${node.status.toUpperCase()} / LOAD ${Math.round(node.load * 100)}%`,
      maxW / px,
    ),
    padX,
    cy,
    px,
  );
  cy += lineH * 0.9;

  // Load meter (generous blocks for readability on glasses).
  drawMeter(ctx, padX, cy, node.load, 18, 7 * px, 6 * px, 2.5 * px, 13, 3);
  cy += lineH * 1.2;

  // Metrics paired cleanly on dedicated rows.
  for (const m of node.metrics.slice(0, 2)) {
    const label = fitText(m.label, 36);
    const value = fitText(m.value, 60);
    ctx.fillStyle = L(8);
    drawText(ctx, label, padX, cy, px);
    ctx.fillStyle = L(14);
    drawTextRight(ctx, value, padX + maxW, cy, px);
    cy += lineH * 0.95;
  }
  cy += 2 * px;

  // Protocols.
  ctx.fillStyle = L(8);
  drawText(ctx, fitText(`PROTO: ${node.protocols.join(" + ").toUpperCase()}`, maxW / px), padX, cy, px);
  cy += lineH * 1.0;

  // Last event (wrap up to 2 lines).
  ctx.fillStyle = L(7);
  const evtLines = wrapText(node.lastEvent.toUpperCase(), Math.floor(maxW / (4 * px)), 2);
  for (const line of evtLines) {
    drawText(ctx, fitText(line, maxW / px), padX, cy, px);
    cy += lineH * 0.85;
  }

  // Footer hint + active node index (e.g. "2/8").
  const idx = ws.nodes.findIndex((n) => n.id === node.id);
  ctx.fillStyle = L(4);
  ctx.fillRect(padX, footerY - 6 * px, maxW, px);
  ctx.fillStyle = L(6);
  drawText(ctx, "SWIPE / CLICK · HOLD MENU", padX, footerY, px);
  if (idx >= 0) {
    ctx.fillStyle = L(11);
    drawTextRight(ctx, `${idx + 1}/${ws.nodes.length}`, padX + maxW, footerY, px);
  }
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      if (lines.length >= maxLines) return lines;
      cur = w;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function drawSummaryLines(
  ctx: SceneCtx,
  ws: GlassesWorkspace,
  padX: number,
  cy: number,
  maxW: number,
  px: number,
  t: number,
): void {
  const lineH = 12 * px;
  const running = ws.tasks.filter((x) => x.status === "running").length;
  const queued = ws.tasks.filter((x) => x.status === "queued").length;
  const worst = ws.incidents.length > 0 ? "ALERTS" : "NOMINAL";

  ctx.fillStyle = L(11);
  drawText(
    ctx,
    fitText(
      `${ws.nodes.length} NODES / ${running} RUN / ${queued} QUEUED`,
      maxW / px,
    ),
    padX,
    cy,
    px,
  );
  cy += lineH;
  ctx.fillStyle = L(ws.incidents.length > 0 ? 14 : 9);
  drawText(
    ctx,
    fitText(`${worst} / TOK ${ws.runtime.tokensPerSec}/S / ${ws.runtime.latencyMs}MS`, maxW / px),
    padX,
    cy,
    px,
  );
  cy += lineH * 1.1;
  // Activity sparkline from edge activities.
  const cells = 28;
  const barW = 4 * px;
  const step = 6.5 * px;
  for (let i = 0; i < cells; i++) {
    const e = ws.edges[i % Math.max(1, ws.edges.length)];
    const v = e ? e.activity * (0.6 + 0.4 * Math.sin(t * 2 + i)) : 0;
    const hCells = 2 + Math.round(v * 14);
    const lvl = Math.round(3 + v * 11);
    ctx.fillStyle = L(lvl);
    ctx.fillRect(padX + i * step, cy + (16 - hCells) * px, barW, hCells * px);
  }
  void textWidth;
}

// --------------------------------------------------------------- vitals view

function renderVitals(
  ctx: SceneCtx,
  w: number,
  h: number,
  state: SceneState,
  px: number,
): void {
  const ws = state.workspace;
  drawStarfield(ctx, w, h, state.t * 0.5, 11);

  ctx.fillStyle = L(8);
  drawText(ctx, state.live ? "VITALS · LIVE" : "VITALS", 10 * px, 8 * px, px);
  if (ws.forecastGlint) {
    ctx.fillStyle = L(12);
    drawText(ctx, ws.forecastGlint.slice(0, 30), 268 * px, 8 * px, px);
  }

  // Radar: left half, generously scaled for the full 576x262 scene.
  const rcx = 152 * px;
  const rcy = 136 * px;
  const rMax = 104 * px;
  const ySquash = 0.72;

  // Rings (flattened for the iso feel).
  for (let i = 1; i <= 3; i++) {
    ctx.strokeStyle = L(i === 3 ? 6 : 4);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(rcx, rcy, (rMax * i) / 3, (rMax * i) / 3 * ySquash, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Crosshair.
  ctx.strokeStyle = L(3);
  ctx.beginPath();
  ctx.moveTo(rcx - rMax, rcy);
  ctx.lineTo(rcx + rMax, rcy);
  ctx.moveTo(rcx, rcy - rMax * ySquash);
  ctx.lineTo(rcx, rcy + rMax * ySquash);
  ctx.stroke();

  // Sweep with fading trail.
  const sweep = (state.t * 0.9) % (Math.PI * 2);
  const trail = 14;
  for (let i = 0; i < trail; i++) {
    const a = sweep - i * 0.09;
    const lvl = Math.max(2, 12 - i);
    ctx.strokeStyle = L(lvl);
    ctx.lineWidth = i === 0 ? 2.5 : 2;
    ctx.beginPath();
    ctx.moveTo(rcx, rcy);
    ctx.lineTo(rcx + Math.cos(a) * rMax, rcy + Math.sin(a) * rMax * ySquash);
    ctx.stroke();
  }

  // Blips: nodes around the radar; radius by load, angle by index.
  ws.nodes.forEach((node, i) => {
    const angle = (i / Math.max(1, ws.nodes.length)) * Math.PI * 2 + state.headYaw;
    const radius = (0.25 + node.load * 0.75) * rMax;
    const bx = rcx + Math.cos(angle) * radius;
    const by = rcy + Math.sin(angle) * radius * ySquash;
    // Blip brightens when the sweep passes over it.
    const nodeAngle = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sweepAngle = ((sweep % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let delta = sweepAngle - nodeAngle;
    if (delta < 0) delta += Math.PI * 2;
    const glow = Math.max(0, 1 - delta / 1.4);
    const base = node.status === "crit" ? 15 : node.status === "warn" ? 13 : 9;
    const lvl = Math.round(base * (0.55 + 0.45 * glow));
    ctx.fillStyle = L(Math.max(3, lvl));
    const selected = node.id === state.selectedId;
    const r = (selected ? 5 : 3.5) * (px / 2);
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    if (selected) {
      ctx.strokeStyle = L(15);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bx, by, r * 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (selected || glow > 0.5) {
      ctx.fillStyle = L(selected ? 15 : 9);
      drawText(ctx, node.tag.slice(0, 4), bx + 7 * px, by - 2.5 * px, px);
    }
  });

  // Right column: meters + task strip.
  const colX = 314 * px;
  const maxW = 246 * px;
  let cy = 28 * px;
  const lineH = 14 * px;

  ctx.fillStyle = L(12);
  drawText(ctx, "RUNTIME", colX, cy, px);
  ctx.fillStyle = L(ws.runtime.governance === "approval" ? 13 : 8);
  drawTextRight(
    ctx,
    ws.runtime.governance.toUpperCase().slice(0, 12),
    colX + maxW,
    cy,
    px,
  );
  cy += lineH;

  const meters: [string, number, string][] = [
    ["TOKENS/S", Math.min(1, ws.runtime.tokensPerSec / 80), `${ws.runtime.tokensPerSec}`],
    ["LATENCY", Math.min(1, ws.runtime.latencyMs / 600), `${ws.runtime.latencyMs}MS`],
    ["ALERTS", Math.min(1, ws.incidents.length / 3), `${ws.incidents.length}`],
  ];
  for (const [label, value, readout] of meters) {
    ctx.fillStyle = L(9);
    drawText(ctx, label, colX, cy, px);
    ctx.fillStyle = L(14);
    drawTextRight(ctx, readout, colX + maxW, cy, px);
    cy += 8 * px;
    drawMeter(ctx, colX, cy, value, 26, 6 * px, 5 * px, 3 * px, 13, 3);
    cy += lineH * 1.15;
  }

  // Task strip.
  cy += 8 * px;
  ctx.fillStyle = L(12);
  drawText(ctx, "TASKS", colX, cy, px);
  cy += lineH;
  for (const task of ws.tasks.slice(0, 4)) {
    const glyph =
      task.status === "running" ? "play" : task.status === "done" ? "check" : task.status === "failed" ? "cross" : "openSquare";
    drawStatusGlyph(ctx, glyph, colX + 3.5 * px, cy + 2.5 * px, 3.2 * px, task.status === "running" ? 14 : 9);
    ctx.fillStyle = L(task.status === "failed" ? 14 : 10);
    drawText(ctx, fitText(task.title.toUpperCase(), (maxW - 14 * px) / px), colX + 10 * px, cy, px);
    cy += lineH * 0.9;
  }

  // Latest live headline pushed from Observatory pipelines (3D Holo Display / Data Store).
  const headline = ws.headlines?.[0];
  if (headline) {
    cy += 8 * px;
    ctx.fillStyle = L(12);
    drawText(ctx, `FEED · ${fitText(headline.source.toUpperCase(), 16)}`, colX, cy, px);
    cy += lineH * 0.9;
    ctx.fillStyle = L(10);
    const lines = wrapText(headline.title.toUpperCase(), Math.floor(maxW / (4 * px)), 2);
    for (const line of lines) {
      drawText(ctx, fitText(line, maxW / px), colX, cy, px);
      cy += lineH * 0.85;
    }
  }
}

// ------------------------------------------------------------------ vox view

function renderVox(
  ctx: SceneCtx,
  w: number,
  h: number,
  state: SceneState,
  px: number,
): void {
  const ws = state.workspace;
  const pad = 18 * px;
  const maxW = w - pad * 2;
  let y = 16 * px;

  ctx.fillStyle = L(13);
  drawText(ctx, "OBSERVATORY · VOX TELEPROMPTER", pad, y, px);
  ctx.fillStyle = L(state.live ? 14 : 7);
  drawTextRight(ctx, state.live ? "LIVE" : "STANDBY", w - pad, y, px);
  y += 18 * px;

  // 4-bit pixel waveform bar driven by relay level (or calm breathing when idle)
  const bars = 32;
  const bw = Math.floor((maxW - (bars - 1) * 3 * px) / bars);
  const lvl = Math.max(0.08, Math.min(1, ws.voxCaption?.level ?? 0.2));
  const waveMid = y + 18 * px;
  for (let i = 0; i < bars; i++) {
    const wave =
      Math.abs(Math.sin(state.t * 5.2 + i * 0.45)) * lvl * 16 * px + 2 * px;
    ctx.fillStyle = L(i % 2 === 0 ? 13 : 9);
    ctx.fillRect(pad + i * (bw + 3 * px), waveMid - wave, bw, wave * 2);
  }
  y += 48 * px;

  // User transcript line
  const userLine = ws.voxCaption?.user || ws.hudStatus?.text || "LISTENING FOR DIRECTIVE...";
  ctx.fillStyle = L(9);
  drawText(ctx, "YOU", pad, y, px);
  y += 12 * px;
  ctx.fillStyle = L(12);
  for (const ln of wrapText(userLine.toUpperCase(), Math.floor(maxW / (5 * px)), 2)) {
    drawText(ctx, ln, pad, y, px);
    y += 13 * px;
  }

  y += 8 * px;
  // Streaming Master Core reply
  const replyLine = ws.voxCaption?.reply || ws.headlines?.[0]?.title || "AWAITING VOICE TURN.";
  ctx.fillStyle = L(9);
  drawText(ctx, "CORE", pad, y, px);
  y += 12 * px;
  ctx.fillStyle = L(15);
  for (const ln of wrapText(replyLine.toUpperCase(), Math.floor(maxW / (5 * px)), 3)) {
    drawText(ctx, ln, pad, y, px);
    y += 13 * px;
  }

  // Pending Warden / Approval Gate banner at bottom if present
  if (ws.pendingApproval && h > 180 * px) {
    const by = h - 38 * px;
    drawBrackets(ctx, pad, by, maxW, 28 * px, 6 * px, 14);
    ctx.fillStyle = L(14);
    drawText(
      ctx,
      fitText(`GATE: ${ws.pendingApproval.title.toUpperCase()}`, (maxW - 12 * px) / px),
      pad + 6 * px,
      by + 9 * px,
      px,
    );
  }
}