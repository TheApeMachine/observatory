/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

import { APP, VERSION } from "./config.js";
import { PARTS } from "./data.js";
import { clamp } from "./utils.js";

const defById = Object.fromEntries(PARTS.map((def) => [def.id, def]));
const isVector = (v, n) =>
  Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const round = (n) => Math.round(n * 1e5) / 1e5;

const fail = (why) => {
  throw new Error(why);
};

// Config
const checks = {
  range: (p, v) => (Number.isFinite(v) ? clamp(v, p.min, p.max) : p.value),
  paint: (p, v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : p.value),
  pick: (p, v) => (p.options.some(([id]) => id === v) ? v : p.value),
};

// Format 1 files had a paint finish where format 2 has a material.
const LEGACY = {
  gloss: "gloss",
  satin: "satin",
  matte: "matte",
  metal: "anodised",
  chrome: "chrome",
};

export const cleanConfig = (def, config = {}) => {
  const given = { material: LEGACY[config.finish], ...config };
  return Object.fromEntries(
    Object.entries(def.params).map(([key, p]) => [
      key,
      checks[p.kind](p, given[key]),
    ]),
  );
};

// Export
export const serialize = ({ name }, parts) => ({
  app: APP,
  version: VERSION,
  name,
  parts: parts.map((p) => ({
    id: p.id,
    type: p.def.id,
    parent: p.parent,
    socket: p.socket,
    port: p.port,
    position: p.pivot.position.toArray().map(round),
    quaternion: p.pivot.quaternion.toArray().map(round),
    normal: p.normal.toArray().map(round),
    mirror: p.mirror,
    config: p.cfg,
  })),
});

// Import
export const parseDesign = (text) => {
  const d = (() => {
    try {
      return JSON.parse(text);
    } catch {
      return fail("That file is not readable JSON.");
    }
  })();
  if (!d || d.app !== APP)
    fail("That file was not exported from Robot Workshop.");
  if (!(d.version <= VERSION))
    fail(
      `That design uses format ${d.version}. This bench reads up to format ${VERSION}.`,
    );
  if (!Array.isArray(d.parts)) fail("That design has no parts list.");
  const ids = d.parts.map((p) => p && p.id);
  const parts = d.parts.map((p, i) => {
    const label = `Part ${i + 1}`;
    const def =
      defById[p && p.type] ||
      fail(`${label} is a type this bench does not stock: "${p && p.type}".`);
    if (typeof p.id !== "string" || ids.indexOf(p.id) !== i)
      fail(`${label} needs its own id.`);
    if (i > 0 && !ids.slice(0, i).includes(p.parent))
      fail(`${label} is attached to a part that is not listed before it.`);
    const stored = isVector(p.position, 3) && isVector(p.quaternion, 4);
    const host = i > 0 && defById[d.parts[ids.indexOf(p.parent)].type];
    const seat =
      host &&
      !stored &&
      host.ports.find((port) => port.from && port.id === p.port);
    const fit =
      p.fit && isVector(p.fit.from, 3) && isVector(p.fit.aim, 3)
        ? p.fit
        : seat || null;
    if (i > 0 && !fit && !stored) fail(`${label} has no usable position.`);
    return {
      id: p.id,
      type: def.id,
      parent: i ? p.parent : null,
      socket: typeof p.socket === "string" ? p.socket : "",
      port: typeof p.port === "string" ? p.port : "",
      fit: fit && {
        from: fit.from,
        aim: fit.aim,
        socket: typeof fit.socket === "string" ? fit.socket : "",
      },
      position: p.position,
      quaternion: p.quaternion,
      normal: isVector(p.normal, 3) ? p.normal : [0, 1, 0],
      mirror: p.mirror === true,
      config: cleanConfig(def, p.config),
    };
  });
  return {
    name: String(d.name || "").slice(0, 32),
    parts,
  };
};
