/**
 * Frame pipeline: supersampled canvas → 576-level greyscale → 4-bit tiles.
 *
 * The glasses image pipeline wants 8-bit greyscale bytes (row-major, the
 * host converts to its 4-bit green levels). We render at 2x, box-downsample
 * for clean edges, snap flat areas to exact levels (no dither noise), and
 * apply ordered (Bayer 4x4) dithering only where the source has real
 * gradients (sweep trails, glows, shadows).
 */

/** Bayer 4x4 ordered-dither threshold matrix, values 0..15. */
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export interface RasterOptions {
  /** Apply ordered dithering in gradient areas. Default true. */
  dither?: boolean;
  /** Gamma applied before quantizing (1.0 = linear). Default 0.9. */
  gamma?: number;
}

/**
 * Downsample an RGBA ImageData by `factor` (box filter) and quantize to
 * 16 greyscale levels. Returns a Uint8Array of length (w/f)*(h/f) with
 * values 0..15.
 */
export function rasterize(
  data: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  factor: number,
  opts: RasterOptions = {},
): Uint8Array {
  const dither = opts.dither ?? true;
  const gamma = opts.gamma ?? 0.9;
  const w = Math.floor(srcW / factor);
  const h = Math.floor(srcH / factor);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Box-average the factor×factor source block.
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let minL = 255;
      let maxL = 0;
      for (let dy = 0; dy < factor; dy++) {
        const row = ((y * factor + dy) * srcW + x * factor) * 4;
        for (let dx = 0; dx < factor; dx++) {
          const i = row + dx * 4;
          rSum += data[i];
          gSum += data[i + 1];
          bSum += data[i + 2];
          // Luma for variance check.
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
        }
      }
      const n = factor * factor;
      const lum = (0.299 * rSum + 0.587 * gSum + 0.114 * bSum) / n;
      const v = Math.pow(Math.max(0, Math.min(255, lum)) / 255, gamma) * 15;
      const flat = maxL - minL < 26; // uniform block → no dither
      let level: number;
      if (!dither || flat) {
        level = Math.round(v);
      } else {
        const base = Math.floor(v);
        const frac = v - base;
        const threshold = BAYER4[y % 4][x % 4] / 16;
        level = frac > threshold ? base + 1 : base;
      }
      out[y * w + x] = Math.max(0, Math.min(15, level));
    }
  }
  return out;
}

/**
 * Extract a tile (x/y rectangle) from a quantized frame and pack it as
 * 8-bit greyscale bytes (row-major) — the format `updateImageRawData`
 * expects. Values are expanded 0..15 → 0..255.
 */
export function tileToGray8(
  frame: Uint8Array,
  frameW: number,
  tileX: number,
  tileY: number,
  tileW: number,
  tileH: number,
): number[] {
  const out: number[] = new Array(tileW * tileH);
  for (let y = 0; y < tileH; y++) {
    const srcRow = (tileY + y) * frameW + tileX;
    const dstRow = y * tileW;
    for (let x = 0; x < tileW; x++) {
      out[dstRow + x] = frame[srcRow + x] * 17;
    }
  }
  return out;
}

/**
 * Fallback packing: 4-bit, two pixels per byte (high nibble first),
 * row-major — in case a host build expects pre-packed gray4.
 */
export function tileToGray4Packed(
  frame: Uint8Array,
  frameW: number,
  tileX: number,
  tileY: number,
  tileW: number,
  tileH: number,
): number[] {
  const out: number[] = new Array(Math.ceil((tileW * tileH) / 2));
  for (let i = 0; i < tileW * tileH; i++) {
    const x = i % tileW;
    const y = Math.floor(i / tileW);
    const v = frame[(tileY + y) * frameW + tileX + x] & 0x0f;
    const byteIndex = Math.floor(i / 2);
    out[byteIndex] =
      i % 2 === 0 ? (out[byteIndex] ?? 0) | (v << 4) : (out[byteIndex] ?? 0) | v;
  }
  return out;
}

/** Full-frame preview as an RGBA Uint8ClampedArray (for on-screen mirrors). */
export function frameToRgba(frame: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = frame[i] * 17;
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}