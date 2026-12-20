/**
 * Container geometry for the G2 page (576x288 canvas).
 *
 * SCOPE / VITALS layout (full-height 2.5D scene, no bottom menu):
 *   ┌────────────────────────────────────────────┐ y0
 *   │ status bar (text, LVGL font, input capture)│ h26
 *   ├──────────────────────┬─────────────────────┤ y26
 *   │ tileTL (288x131)     │ tileTR (288x131)    │
 *   ├──────────────────────┼─────────────────────┤ y157
 *   │ tileBL (288x131)     │ tileBR (288x131)    │
 *   └──────────────────────┴─────────────────────┘ y288
 *
 * CATALOG layout: status bar + full-height list (no images).
 *
 * SDK 0.0.16 limits: ≤4 image containers per page, each ≤288x144.
 * A 2x2 grid of 288x131 tiles covers the entire 576x262 scene area.
 * Every container on a page sets zOrderIndex (all-or-nothing firmware rule).
 */

export const CANVAS = { w: 576, h: 288 } as const;

/** Scene area below the status bar, final pixels. */
export const SCENE = { x: 0, y: 26, w: 576, h: 262 } as const;

export const STATUS_BAR = {
  id: 1,
  name: "statusbar",
  x: 0,
  y: 0,
  w: 576,
  h: 26,
  z: 10,
} as const;

export const TILE_W = 288;
export const TILE_H = 131;

export const TILE_TL = {
  id: 2,
  name: "tileTL",
  x: 0,
  y: SCENE.y,
  w: TILE_W,
  h: TILE_H,
  z: 1,
} as const;

export const TILE_TR = {
  id: 3,
  name: "tileTR",
  x: TILE_W,
  y: SCENE.y,
  w: TILE_W,
  h: TILE_H,
  z: 2,
} as const;

export const TILE_BL = {
  id: 5,
  name: "tileBL",
  x: 0,
  y: SCENE.y + TILE_H,
  w: TILE_W,
  h: TILE_H,
  z: 3,
} as const;

export const TILE_BR = {
  id: 6,
  name: "tileBR",
  x: TILE_W,
  y: SCENE.y + TILE_H,
  w: TILE_W,
  h: TILE_H,
  z: 4,
} as const;

export const TILES = [TILE_TL, TILE_TR, TILE_BL, TILE_BR] as const;

/** Catalog view: list takes the whole canvas under the status bar. */
export const FEED_FULL = {
  id: 4,
  name: "feed",
  x: 0,
  y: 28,
  w: 576,
  h: 256,
  z: 5,
} as const;

/** Supersample factor for the offscreen scene canvas. */
export const SS = 2;

export const CONTAINER_IDS = {
  status: STATUS_BAR.id,
  tileTL: TILE_TL.id,
  tileTR: TILE_TR.id,
  tileBL: TILE_BL.id,
  tileBR: TILE_BR.id,
  feed: FEED_FULL.id,
} as const;