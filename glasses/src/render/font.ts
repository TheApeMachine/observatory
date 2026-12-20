/**
 * 3x5 pixel font for in-scene labels on the G2 canvas.
 *
 * The glasses firmware font is not reachable from our renderer, so small
 * labels (node tags, card text, meters) are drawn with this embedded font.
 * Glyphs are 3 px wide, 5 px tall, 1 px spacing; the scene draws them at 2x
 * (supersampled) so they downsample crisply to the 576x288 framebuffer.
 *
 * Symbols (triangles, circles, blocks) are NOT in the font — the scene draws
 * those as vector primitives for cleaner shapes.
 */

const GLYPHS: Record<string, string[]> = {
  A: [".#.", "#.#", "###", "#.#", "#.#"],
  B: ["##.", "#.#", "##.", "#.#", "##."],
  C: [".##", "#..", "#..", "#..", ".##"],
  D: ["##.", "#.#", "#.#", "#.#", "##."],
  E: ["###", "#..", "##.", "#..", "###"],
  F: ["###", "#..", "##.", "#..", "#.."],
  G: [".##", "#..", "#.#", "#.#", ".##"],
  H: ["#.#", "#.#", "###", "#.#", "#.#"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  J: ["..#", "..#", "..#", "#.#", ".#."],
  K: ["#.#", "#.#", "##.", "#.#", "#.#"],
  L: ["#..", "#..", "#..", "#..", "###"],
  M: ["#.#", "###", "###", "#.#", "#.#"],
  N: ["##.", "#.#", "#.#", "#.#", "#.#"],
  O: [".#.", "#.#", "#.#", "#.#", ".#."],
  P: ["##.", "#.#", "##.", "#..", "#.."],
  Q: [".#.", "#.#", "#.#", "##.", ".##"],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  S: [".##", "#..", ".#.", "..#", "##."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  U: ["#.#", "#.#", "#.#", "#.#", "###"],
  V: ["#.#", "#.#", "#.#", "#.#", ".#."],
  W: ["#.#", "#.#", "###", "###", "#.#"],
  X: ["#.#", "#.#", ".#.", "#.#", "#.#"],
  Y: ["#.#", "#.#", ".#.", ".#.", ".#."],
  Z: ["###", "..#", ".#.", "#..", "###"],
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["##.", "..#", ".#.", "#..", "###"],
  "3": ["###", "..#", ".##", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": [".##", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", ".#.", "#..", "#.."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "##."],
  " ": ["...", "...", "...", "...", "..."],
  ".": ["...", "...", "...", "...", ".#."],
  ",": ["...", "...", "...", ".#.", "#.."],
  ":": ["...", ".#.", "...", ".#.", "..."],
  "-": ["...", "...", "###", "...", "..."],
  "_": ["...", "...", "...", "...", "###"],
  "/": ["..#", "..#", ".#.", "#..", "#.."],
  "·": ["...", "...", ".#.", "...", "..."],
  "%": ["#.#", "..#", ".#.", "#..", "#.#"],
  "+": ["...", ".#.", "###", ".#.", "..."],
  "=": ["...", "###", "...", "###", "..."],
  "(": [".#.", "#..", "#..", "#..", ".#."],
  ")": ["#..", ".#.", ".#.", ".#.", "#.."],
  "[": ["##.", "#..", "#..", "#..", "##."],
  "]": [".##", "..#", "..#", "..#", ".##"],
  "<": ["..#", ".#.", "#..", ".#.", "..#"],
  ">": ["#..", ".#.", "..#", ".#.", "#.."],
  "!": [".#.", ".#.", ".#.", "...", ".#."],
  "?": ["###", "..#", ".##", "...", ".#."],
  "'": [".#.", ".#.", "...", "...", "..."],
  '"': ["#.#", "#.#", "...", "...", "..."],
  "|": [".#.", ".#.", ".#.", ".#.", ".#."],
  "*": ["...", "#.#", ".#.", "#.#", "..."],
  "#": ["#.#", "###", "#.#", "###", "#.#"],
  "@": [".##", "#..", "#.#", "#..", ".##"],
  "°": ["##.", "#.#", "##.", "...", "..."],
};

export const FONT_W = 3;
export const FONT_H = 5;
/** Advance per glyph including 1px spacing, in font pixels. */
export const FONT_ADVANCE = FONT_W + 1;

export function glyphFor(ch: string): string[] | null {
  return GLYPHS[ch.toUpperCase()] ?? GLYPHS[ch] ?? null;
}

export function textWidth(text: string): number {
  if (text.length === 0) return 0;
  return text.length * FONT_ADVANCE - 1;
}

/** Truncate `text` so it fits `maxWidth` font pixels, appending "." if cut. */
export function fitText(text: string, maxWidth: number): string {
  if (textWidth(text) <= maxWidth) return text;
  let out = "";
  for (const ch of text) {
    if (textWidth(out + ch + ".") > maxWidth) break;
    out += ch;
  }
  return out.length > 0 ? `${out}.` : "";
}

/**
 * Draw `text` with the pixel font. `px` is the size of one font pixel in
 * device pixels. Coordinates are the top-left of the first glyph.
 * Unknown characters render as blank (keeps output deterministic).
 */
export function drawText(
  ctx: {
    fillRect(x: number, y: number, w: number, h: number): void;
  },
  text: string,
  x: number,
  y: number,
  px: number,
): void {
  let cursor = x;
  for (const ch of text) {
    const glyph = glyphFor(ch);
    if (glyph) {
      for (let row = 0; row < FONT_H; row++) {
        const line = glyph[row];
        for (let col = 0; col < FONT_W; col++) {
          if (line[col] === "#") {
            ctx.fillRect(cursor + col * px, y + row * px, px, px);
          }
        }
      }
    }
    cursor += FONT_ADVANCE * px;
  }
}

/** Draw text right-aligned to `rightX`. */
export function drawTextRight(
  ctx: { fillRect(x: number, y: number, w: number, h: number): void },
  text: string,
  rightX: number,
  y: number,
  px: number,
): void {
  drawText(ctx, text, rightX - textWidth(text) * px, y, px);
}

/** Draw text centered on `centerX`. */
export function drawTextCentered(
  ctx: { fillRect(x: number, y: number, w: number, h: number): void },
  text: string,
  centerX: number,
  y: number,
  px: number,
): void {
  drawText(ctx, text, centerX - (textWidth(text) * px) / 2, y, px);
}