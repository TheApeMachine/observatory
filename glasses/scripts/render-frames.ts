/**
 * Headless frame verification — renders the glasses scenes to PNGs without
 * a browser or the simulator, using @napi-rs/canvas.
 *
 * Usage: npm run frames   →  out/frames/*.png
 *
 * Outputs, per view and timestamp:
 *   - raw 576x144 quantized frame (exactly what gets tiled to the glasses)
 *   - 2x nearest-neighbor upscale for human/vision inspection
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { GlassesCore } from "../src/glasses/core";
import { SCENE, SS } from "../src/glasses/layout";
import type { SceneCtx } from "../src/render/iso";

const OUT = new URL("../out/frames/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const core = new GlassesCore();
core.source.start();

const canvas = createCanvas(SCENE.w * SS, SCENE.h * SS);
const ctx = canvas.getContext("2d") as unknown as SceneCtx;

function upscale2x(): Buffer {
  const up = createCanvas(SCENE.w * 2, SCENE.h * 2);
  const uctx = up.getContext("2d");
  uctx.imageSmoothingEnabled = false;
  uctx.drawImage(canvas, 0, 0, SCENE.w * 2, SCENE.h * 2);
  return up.toBuffer("image/png");
}

function rawPng(frame: Uint8Array): Buffer {
  // frame is 0..15 greyscale; expand to 8-bit for a viewable PNG.
  const c = createCanvas(SCENE.w, SCENE.h);
  const cctx = c.getContext("2d");
  const img = cctx.createImageData(SCENE.w, SCENE.h);
  for (let i = 0; i < SCENE.w * SCENE.h; i++) {
    const v = frame[i] * 17;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  cctx.putImageData(img, 0, 0);
  return c.toBuffer("image/png");
}

const scenes: Array<{ view: "scope" | "vitals" | "vox"; name: string }> = [
  { view: "scope", name: "scope" },
  { view: "vitals", name: "vitals" },
  { view: "vox", name: "vox" },
];

let index = 0;
for (const scene of scenes) {
  core.view = scene.view;
  core.selectedId = scene.view === "scope" ? "architect" : null;
  for (const t of [0.8, 2.6, 5.1]) {
    const { frame } = core.renderFrame(ctx, t);
    const base = `${String(index).padStart(2, "0")}-${scene.name}-t${String(t).replace(".", "_")}`;
    writeFileSync(`${OUT}${base}-raw.png`, rawPng(frame));
    writeFileSync(`${OUT}${base}-2x.png`, upscale2x());
    index++;
    console.log(`wrote ${base}`);
  }
}
core.stop();
console.log("done");