/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

import { PAINTS, MATERIALS } from "./data.js";

// Icons (Lucide outlines, drawn inline)
const PATHS = {
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  library: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
  mirror: "M12 3v18M8 7l-5 5 5 5zM16 7l5 5-5 5z",
  trash:
    "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  clear:
    "m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21M22 21H7M5 11l9 9",
  play: "M7 4v16l13-8z",
  stop: "M6 6h12v12H6z",
  close: "M18 6 6 18M6 6l12 12",
};

const escape = (text) =>
  String(text || "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

export const icon = (name) =>
  `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

// Catalog. Each group carries its own hue, used for the letter tag and the tile ground.
const HUES = { A: 24, B: 268, C: 190, D: 340, E: 130, F: 48, G: 215 };

export const trayHTML = (groups, parts, thumbs) =>
  groups
    .map(
      ([letter, title]) => `
  <section class="runner" style="--h:${HUES[letter] ?? 220}">
    <h2 class="runner__tag"><b>${letter}</b>${title}</h2>
    <ul class="runner__frame">
      ${parts
        .filter((def) => def.group === letter)
        .map(
          (def) => `
        <li style="--i:${parts.indexOf(def)}">
          <button class="gate" type="button" data-part="${def.id}" aria-pressed="false" aria-label="${def.name}, part ${def.gate}. Drag it onto the robot, or press to pick it up and then choose where it goes.">
            ${thumbs[def.id] ? `<img src="${thumbs[def.id]}" alt="" draggable="false">` : ""}
            <span class="gate__no">${def.gate}</span>
            <span class="gate__n" data-count="${def.id}" aria-label="On the robot"></span>
            <span class="gate__name">${def.name}</span>
          </button>
        </li>`,
        )
        .join("")}
    </ul>
  </section>`,
    )
    .join("");

// Inspector
export const formatValue = (value, param) =>
  `${param.step < 1 ? value.toFixed(2) : value}<small>${param.unit}</small>`;
export const fraction = (value, param) =>
  ((value - param.min) / (param.max - param.min)).toFixed(4);

// A colour that belongs to a material is switched off while that material keeps a colour of its own.
const fixed = (p, cfg) => !!p.of && !MATERIALS[cfg[p.of]].tint;

const fields = {
  range: (key, p, v) => `
    <label class="fld fld--range">
      <span class="fld__k">${p.label}</span>
      <output class="fld__v" data-out="${key}">${formatValue(v, p)}</output>
      <input type="range" name="${key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${v}" style="--p:${fraction(v, p)}" title="Double-click to reset">
    </label>`,
  pick: (key, p, v) => `
    <label class="fld">
      <span class="fld__k">${p.label}</span>
      <select name="${key}">${p.options.map(([id, name]) => `<option value="${id}"${id === v ? " selected" : ""}>${name}</option>`).join("")}</select>
    </label>`,
  paint: (key, p, v, cfg) => `
    <fieldset class="fld fld--paint"${fixed(p, cfg) ? " disabled" : ""}>
      <legend class="fld__k">${p.label}${fixed(p, cfg) ? `<small>${MATERIALS[cfg[p.of]].name} keeps its own colour</small>` : ""}</legend>
      <div class="chips">
        ${PAINTS.map(
          ([name, hex]) => `
          <label class="chip" title="${name}">
            <input type="radio" name="${key}" value="${hex}"${hex === v ? " checked" : ""}>
            <span style="--c:${hex}"></span><span class="vh">${name}</span>
          </label>`,
        ).join("")}
        <label class="chip chip--mix" title="Mix your own">
          <input type="color" name="${key}" value="${v}"><span class="vh">Mix your own colour</span>
        </label>
      </div>
    </fieldset>`,
};

// With several parts selected, the last one picked sets the list. Each setting reaches every selected part that has
// the same control (`who`), and a menu is narrowed to the choices all of those offer.
const same = (a, b) =>
  !!a && ["kind", "label", "min", "max", "step"].every((k) => a[k] === b[k]);

export const sharedParams = (picks) => {
  const last = picks[picks.length - 1];
  return last
    ? Object.entries(last.def.params)
        .map(([key, p]) => {
          const who = picks.filter((q) => same(q.def.params[key], p));
          const options =
            p.options &&
            p.options.filter(([id]) =>
              who.every((q) =>
                q.def.params[key].options.some(([other]) => other === id),
              ),
            );
          return [key, { ...p, who, ...(options && { options }) }];
        })
        .filter(([, p]) => !p.options || p.options.length)
    : [];
};

const sections = (picks) => {
  const { cfg } = picks[picks.length - 1];
  const shown = sharedParams(picks).filter(
    ([, p]) => picks.length === 1 || p.who.length > 1,
  );
  const groups = shown.reduce(
    (map, [key, p]) =>
      map.set(p.section, [
        ...(map.get(p.section) || []),
        fields[p.kind](key, p, cfg[key], cfg),
      ]),
    new Map(),
  );
  return [...groups]
    .map(
      ([title, rows]) =>
        `<section class="sec"><h3>${title}</h3>${rows.join("")}</section>`,
    )
    .join("");
};

const KEYS = [
  ["M", "mirror"],
  ["⌫", "remove"],
  ["⌘Z", "undo"],
  ["⇧⌘Z", "redo"],
  ["⌘A", "select all"],
  ["⇧ click", "add to selection"],
  ["F", "reset view"],
];

export const inspectorHTML = (picks, host, sum = {}) => {
  const p = picks[picks.length - 1];
  if (!p) {
    return `
  <div class="slip__blank">
    <h2 id="sumName">${sum.name || "Untitled robot"}</h2>
    <p class="slip__sum"><span id="sumParts">${sum.parts || 0} parts</span></p>
    <p>Tap a part on the robot to tune it. To add one, drag it from the catalog, or pick it up and click where it goes.</p>
    <p class="slip__keys">${KEYS.map(([key, does]) => `<span><kbd>${key}</kbd> ${does}</span>`).join("")}</p>
  </div>`;
  }
  const many = picks.length > 1;
  return `
  <header class="slip__head">
    <span class="slip__no">${many ? `×${picks.length}` : p.def.gate}</span>
    <div class="slip__title"><h2>${many ? `${picks.length} parts` : p.def.name}</h2><small>${many ? "Changes reach every part that has the setting" : host ? `On the ${host.toLowerCase()}` : "Base part"}</small></div>
    <button class="btn btn--icon btn--quiet" id="deselectBtn" type="button" aria-label="Deselect" aria-keyshortcuts="Escape">${icon("close")}</button>
  </header>
  <form class="slip__form">${sections(picks) || '<p class="slip__none">These parts have no settings in common.</p>'}</form>`;
};

// Motion deck. A routine (a motion built from steps) shows how long it runs.
const seconds = (steps) => Math.round(steps.reduce((sum, [, s]) => sum + s, 0));

export const deckHTML = (motions) => `
  <div class="deck__set">
    <h2>Motion</h2>
    <div class="deck__row">${motions.map((m) => `<button class="key" type="button" data-motion="${m.id}" aria-pressed="false">${m.name}${m.steps ? `<small>${seconds(m.steps)} s</small>` : ""}</button>`).join("")}</div>
  </div>`;

// Workspace tabs
export const docsHTML = (list, at) => `
  <div class="docs__list" role="tablist" aria-label="Open robots">
    ${list
      .map(
        (d) => `
      <div class="doc${d.id === at ? " is-active" : ""}">
        <button class="doc__open" type="button" role="tab" aria-selected="${d.id === at}" data-doc="${d.id}">${escape(d.name) || "Untitled robot"}</button>
        <button class="doc__x" type="button" data-close="${d.id}" aria-label="Close ${escape(d.name) || "untitled robot"}">${icon("close")}</button>
      </div>`,
      )
      .join("")}
  </div>
  <button class="doc__new" id="newDoc" type="button" aria-label="New empty workspace" title="New empty workspace">${icon("plus")}</button>`;

// Library
export const libraryHTML = (library, thumbs) => `
  ${library
    .map(
      (r) => `
    <button class="card" type="button" data-robot="${r.id}">
      <span class="card__shot">${thumbs[r.id] ? `<img src="${thumbs[r.id]}" alt="">` : '<i class="card__wait"></i>'}</span>
      <b>${r.name}</b>
      <small>${r.note}</small>
      <span class="card__n">${r.parts.length} parts</span>
    </button>`,
    )
    .join("")}
  <button class="card card--blank" type="button" data-robot="">
    <span class="card__shot">${icon("plus")}</span>
    <b>Empty plate</b>
    <small>Start from a chassis and build your own.</small>
  </button>`;

// Export sheet
const exportButton = (kind, label, attrs = "") =>
  `<button class="btn" type="button" data-export="${kind}" ${attrs}>${icon("download")}${label}</button>`;

export const exportHTML = (formats, motions) => `
  <section class="out">
    <h3>Design file</h3>
    <p>Reopen it here with Import.</p>
    <div class="out__row">${exportButton("json", "JSON")}</div>
  </section>
  <section class="out">
    <h3>3D model</h3>
    <p>For other 3D tools. Carries the robot's materials.</p>
    <div class="out__row">${exportButton("glb", "GLB")}</div>
  </section>
  <section class="out">
    <h3>Still image</h3>
    <p>The view exactly as framed now.</p>
    <div class="out__row">${formats.still.map((f) => exportButton("still", f.label, `data-mime="${f.mime}" data-ext="${f.ext}"`)).join("")}</div>
  </section>
  <section class="out">
    <h3>Moving image</h3>
    ${
      formats.motion.length
        ? `
      <p>Records one take in real time, so a 5 second take needs 5 seconds.</p>
      <label class="fld">
        <span class="fld__k">Take</span>
        <select id="takeSelect">${motions.map((m) => `<option value="${m.id}">${m.name}</option>`).join("")}</select>
      </label>
      <div class="out__row">${formats.motion.map((f) => exportButton("movie", f.label, `data-mime="${f.mime}" data-ext="${f.ext}"`)).join("")}</div>`
        : `
      <p>This browser cannot record video on its own. Export a still image instead.</p>`
    }
  </section>`;

// View widget (axis gizmo)
const AXES = [
  ["x", "Right side"],
  ["y", "Top"],
  ["z", "Front"],
];

export const viewWidgetHTML = () => `
  <svg viewBox="-50 -50 100 100" aria-hidden="true">
    <circle class="axis__pad" r="48"/>
    ${AXES.map(([a]) => `<line data-line="${a}" x1="0" y1="0"/>`).join("")}
    ${AXES.flatMap(([a, title]) =>
      [1, -1].map(
        (sign) => `
      <g class="axis__ball${sign > 0 ? " axis__ball--pos" : ""}" data-axis="${a}" data-sign="${sign}">
        <title>${sign > 0 ? title : `Opposite ${title.toLowerCase()}`} view</title>
        <circle r="${sign > 0 ? 10 : 7}"/><text dy="4">${sign > 0 ? a.toUpperCase() : ""}</text>
      </g>`,
      ),
    ).join("")}
  </svg>`;

export const drawViewWidget = (svg, project) => {
  const balls = [...svg.querySelectorAll("[data-axis]")].map((ball) => {
    const { axis, sign } = ball.dataset;
    const [x, y, depth] = project(axis, +sign);
    ball.setAttribute(
      "transform",
      `translate(${(x * 34).toFixed(1)} ${(-y * 34).toFixed(1)})`,
    );
    ball.style.opacity = 0.55 + 0.45 * Math.max(0, depth + 0.6);
    if (+sign > 0) {
      const line = svg.querySelector(`[data-line="${axis}"]`);
      line.setAttribute("x2", (x * 34).toFixed(1));
      line.setAttribute("y2", (-y * 34).toFixed(1));
    }
    return [ball, depth];
  });
  balls.sort((a, b) => a[1] - b[1]).forEach(([ball]) => svg.append(ball));
};
