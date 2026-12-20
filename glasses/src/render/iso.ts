/**
 * Isometric projection + drawing primitives for the G2 scene renderer.
 *
 * True-isometric camera matching the Observatory mockup (azimuth 45°,
 * elevation 35.264° → the classic 2:1 diamond grid). Everything draws in
 * 16-level greyscale (0 = off, 15 = brightest green on the glasses); the
 * rasterizer maps these levels straight through.
 *
 * The renderer only uses this minimal canvas surface, so the exact same code
 * runs in the phone WebView (browser canvas) and in Node for headless frame
 * verification (@napi-rs/canvas).
 */

export interface SceneCtx {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    end: number,
  ): void;
  stroke(): void;
  fill(): void;
  setLineDash(segments: number[]): void;
  lineDashOffset: number;
  save(): void;
  restore(): void;
}

/** Greyscale level (0..15) → css color. 17 ≈ 255/15. */
export function L(level: number): string {
  const v = Math.max(0, Math.min(15, Math.round(level))) * 17;
  return `rgb(${v},${v},${v})`;
}

export interface IsoCamera {
  /** Screen x of the board origin. */
  cx: number;
  /** Screen y of the board origin (gy = 0 plane). */
  cy: number;
  /** Pixels per grid unit (in device px of the supersampled canvas). */
  scale: number;
  /** Azimuth rotation of the board, radians. 0 = classic iso axes. */
  azimuth: number;
  /** Vertical squash of the z axis (1 = true iso). */
  zScale: number;
}

export function makeCamera(
  cx: number,
  cy: number,
  scale: number,
  azimuth = 0,
  zScale = 0.9,
): IsoCamera {
  return { cx, cy, scale, azimuth, zScale };
}

const COS30 = 0.8660254;
const SIN30 = 0.5;

/**
 * Project a world point (grid x, grid z, height y) to screen coords.
 * Returns [sx, sy].
 */
export function isoPoint(
  cam: IsoCamera,
  gx: number,
  gz: number,
  gy: number,
): [number, number] {
  const ca = Math.cos(cam.azimuth);
  const sa = Math.sin(cam.azimuth);
  const rx = gx * ca - gz * sa;
  const rz = gx * sa + gz * ca;
  const sx = cam.cx + (rx - rz) * COS30 * cam.scale;
  const sy = cam.cy + (rx + rz) * SIN30 * cam.scale - gy * cam.zScale * cam.scale;
  return [sx, sy];
}

/** Depth key for painter's-algorithm sorting (larger = closer to camera). */
export function isoDepth(cam: IsoCamera, gx: number, gz: number): number {
  const ca = Math.cos(cam.azimuth);
  const sa = Math.sin(cam.azimuth);
  const rx = gx * ca - gz * sa;
  const rz = gx * sa + gz * ca;
  return rx + rz;
}

/** Four corners of a cell-centered square footprint at height gy. */
export function cellCorners(
  cam: IsoCamera,
  gx: number,
  gz: number,
  half: number,
  gy: number,
): [number, number][] {
  return [
    isoPoint(cam, gx - half, gz - half, gy),
    isoPoint(cam, gx + half, gz - half, gy),
    isoPoint(cam, gx + half, gz + half, gy),
    isoPoint(cam, gx - half, gz + half, gy),
  ];
}

export function polygon(ctx: SceneCtx, pts: [number, number][]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

/**
 * Draw an extruded box (the node "prism") on the iso board.
 * `levels` picks brightness for top / left / right faces + edge highlight.
 */
export function drawPrism(
  ctx: SceneCtx,
  cam: IsoCamera,
  gx: number,
  gz: number,
  height: number,
  half: number,
  levels: { top: number; left: number; right: number; edge: number },
): void {
  const top = cellCorners(cam, gx, gz, half, height);
  const bottom = cellCorners(cam, gx, gz, half, 0);

  // Determine which two side faces are visible given the camera azimuth.
  // Face k connects corner k → k+1 of the top/bottom rings.
  const ca = Math.cos(cam.azimuth);
  const sa = Math.sin(cam.azimuth);
  // Outward normals of the four sides in world space (rotated frame):
  // side 0: -z, side 1: +x, side 2: +z, side 3: -x  (corner order above)
  const normals: [number, number][] = [
    [sa, -ca], // side 0 (-z rotated)
    [ca, sa], //  side 1 (+x rotated)
    [-sa, ca], //  side 2 (+z rotated)
    [-ca, -sa], //  side 3 (-x rotated)
  ];
  // Camera looks from +x/+z direction in world space after rotation; a side
  // is visible when its rotated normal points toward the viewer (down-screen).
  const visible: number[] = [];
  for (let k = 0; k < 4; k++) {
    // Viewer direction in rotated coords is (1, 1) normalized (sx grows with
    // rx+rz); side visible when normal · (1,1) > 0.
    const [nx, nz] = normals[k];
    if (nx + nz > 0.001) visible.push(k);
  }

  for (const k of visible) {
    const k2 = (k + 1) % 4;
    const quad: [number, number][] = [
      top[k],
      top[k2],
      bottom[k2],
      bottom[k],
    ];
    // Left-facing sides (normal x < z) get the brighter shade.
    const [nx, nz] = normals[k];
    const shade = nx < nz ? levels.left : levels.right;
    ctx.fillStyle = L(shade);
    polygon(ctx, quad);
    ctx.fill();
  }

  // Top face.
  ctx.fillStyle = L(levels.top);
  polygon(ctx, top);
  ctx.fill();

  // Highlight the two top edges facing the light (upper-left edges).
  ctx.strokeStyle = L(levels.edge);
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Corner order: 0=(-,-) 1=(+,-) 2=(+,+) 3=(-,+). Light from -x/-z:
  // edges 3→0 and 0→1 are the back-left ones; highlight edges 0→1 and 3→0.
  ctx.moveTo(top[3][0], top[3][1]);
  ctx.lineTo(top[0][0], top[0][1]);
  ctx.lineTo(top[1][0], top[1][1]);
  ctx.stroke();
}

/** Ground shadow ellipse under a node (contact shadow, mockup-style). */
export function drawShadow(
  ctx: SceneCtx,
  cam: IsoCamera,
  gx: number,
  gz: number,
  half: number,
  level: number,
): void {
  const [sx, sy] = isoPoint(cam, gx, gz, 0);
  ctx.fillStyle = L(level);
  ctx.beginPath();
  ctx.ellipse(
    sx,
    sy,
    half * cam.scale * 1.15,
    half * cam.scale * 0.62,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
}

/** A dashed rotating selection ring on the ground plane around a cell. */
export function drawSelectionRing(
  ctx: SceneCtx,
  cam: IsoCamera,
  gx: number,
  gz: number,
  radius: number,
  t: number,
  level: number,
): void {
  const [sx, sy] = isoPoint(cam, gx, gz, 0);
  ctx.strokeStyle = L(level);
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -t * 24;
  ctx.beginPath();
  ctx.ellipse(sx, sy, radius * cam.scale * 1.2, radius * cam.scale * 0.66, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

/** Corner brackets around a screen-space AABB (selection marker). */
export function drawBrackets(
  ctx: SceneCtx,
  x: number,
  y: number,
  w: number,
  h: number,
  arm: number,
  level: number,
): void {
  ctx.strokeStyle = L(level);
  ctx.lineWidth = 2;
  ctx.beginPath();
  // TL
  ctx.moveTo(x, y + arm);
  ctx.lineTo(x, y);
  ctx.lineTo(x + arm, y);
  // TR
  ctx.moveTo(x + w - arm, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + arm);
  // BR
  ctx.moveTo(x + w, y + h - arm);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - arm, y + h);
  // BL
  ctx.moveTo(x + arm, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - arm);
  ctx.stroke();
}

/** Filled status triangle (up/warn, down/crit) or circle (busy/idle). */
export function drawStatusGlyph(
  ctx: SceneCtx,
  kind: "up" | "down" | "circle" | "ring" | "cross" | "check" | "play" | "square" | "openSquare",
  cx: number,
  cy: number,
  r: number,
  level: number,
): void {
  ctx.fillStyle = L(level);
  ctx.strokeStyle = L(level);
  ctx.lineWidth = 2;
  switch (kind) {
    case "up":
      polygon(ctx, [
        [cx, cy - r],
        [cx + r, cy + r * 0.8],
        [cx - r, cy + r * 0.8],
      ]);
      ctx.fill();
      break;
    case "down":
      polygon(ctx, [
        [cx, cy + r],
        [cx + r, cy - r * 0.8],
        [cx - r, cy - r * 0.8],
      ]);
      ctx.fill();
      break;
    case "circle":
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "ring":
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case "cross":
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.7, cy - r * 0.7);
      ctx.lineTo(cx + r * 0.7, cy + r * 0.7);
      ctx.moveTo(cx + r * 0.7, cy - r * 0.7);
      ctx.lineTo(cx - r * 0.7, cy + r * 0.7);
      ctx.stroke();
      break;
    case "check":
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.8, cy);
      ctx.lineTo(cx - r * 0.2, cy + r * 0.6);
      ctx.lineTo(cx + r * 0.8, cy - r * 0.6);
      ctx.stroke();
      break;
    case "play":
      polygon(ctx, [
        [cx - r * 0.6, cy - r * 0.8],
        [cx + r * 0.8, cy],
        [cx - r * 0.6, cy + r * 0.8],
      ]);
      ctx.fill();
      break;
    case "square":
      ctx.fillRect(cx - r * 0.7, cy - r * 0.7, r * 1.4, r * 1.4);
      break;
    case "openSquare":
      ctx.strokeRect(cx - r * 0.7, cy - r * 0.7, r * 1.4, r * 1.4);
      break;
  }
}

/** Horizontal block meter (12 cells), fills by 0..1 value. */
export function drawMeter(
  ctx: SceneCtx,
  x: number,
  y: number,
  value: number,
  cells: number,
  cellW: number,
  cellH: number,
  gap: number,
  fillLevel: number,
  emptyLevel: number,
): void {
  const filled = Math.round(Math.max(0, Math.min(1, value)) * cells);
  for (let i = 0; i < cells; i++) {
    ctx.fillStyle = L(i < filled ? fillLevel : emptyLevel);
    ctx.fillRect(x + i * (cellW + gap), y, cellW, cellH);
  }
}

/** Deterministic starfield for depth (same stars every frame). */
export function drawStarfield(
  ctx: SceneCtx,
  w: number,
  h: number,
  t: number,
  seed = 7,
): void {
  // Simple LCG so stars are stable across frames.
  let s = seed;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const count = 46;
  for (let i = 0; i < count; i++) {
    const bx = rnd() * w;
    const by = rnd() * h * 0.55;
    const speed = 2 + rnd() * 5;
    const drift = (t * speed) % (w + 40);
    const x = (bx + drift) % (w + 40) - 20;
    const level = 2 + Math.floor(rnd() * 3);
    const size = rnd() > 0.85 ? 3 : 2;
    ctx.fillStyle = L(level);
    ctx.fillRect(Math.round(x), Math.round(by), size, size);
  }
}