/**
 * Generates public/widget/icon.png — the 24x24 monochrome widget/store icon.
 *
 * Designed on a 12x12 grid and scaled 2x, so every lit pixel is part of a
 * 2x2 block (the store-icon validator's rule). Subject: observatory dome
 * with slit + a star. Pure black/white, no anti-aliasing.
 *
 * Usage: npm run icon
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";

// 12x12 design grid. '#' = lit. Every design cell becomes a 2x2 pixel
// block, satisfying the store icon's 2x2-block rule by construction.
const DESIGN = [
  "........##..",
  "........##..",
  "...####.....",
  "..######....",
  ".########...",
  ".###..###...",
  ".###..###...",
  ".########...",
  ".########...",
  "###########.",
  "###########.",
  "............",
];

const SIZE = 24;
const SCALE = 2;

const canvas = createCanvas(SIZE, SIZE);
const ctx = canvas.getContext("2d");
ctx.fillStyle = "#000000";
ctx.fillRect(0, 0, SIZE, SIZE);
ctx.fillStyle = "#ffffff";

for (let row = 0; row < DESIGN.length; row++) {
  const line = DESIGN[row];
  for (let col = 0; col < line.length; col++) {
    if (line[col] === "#") {
      ctx.fillRect(col * SCALE, row * SCALE, SCALE, SCALE);
    }
  }
}

const out = new URL("../public/widget/icon.png", import.meta.url).pathname;
mkdirSync(new URL("../public/widget/", import.meta.url).pathname, {
  recursive: true,
});
writeFileSync(out, canvas.toBuffer("image/png"));
console.log(`wrote ${out}`);