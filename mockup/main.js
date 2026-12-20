import * as THREE from "three";
import { gsap } from "gsap";
import { config } from "./config.js";
import { categories, components, protocols, levels } from "./data.js";
import {
  buildModel,
  disposeModel,
  applyState,
  highlightPort,
  runEffect,
  sendPacket,
  swapIn,
  turnTo,
  setRenderHook
} from "./components.js";

// DOM helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const make = (id) =>
  document.getElementById(id).content.cloneNode(true).firstElementChild;
const slot = (node, name) =>
  node.dataset.slot === name
    ? node
    : node.querySelector(`[data-slot="${name}"]`);
const fill = (node, values) => {
  Object.entries(values).forEach(([name, text]) => {
    slot(node, name).textContent = text;
  });
  return node;
};

const el = {
  index: $("#index"),
  search: $("#search"),
  filters: $("#filters"),
  count: $("#index-count"),
  list: $("#index-list"),
  empty: $("#index-empty"),
  emptyQuery: $("#empty-query"),
  clear: $("#clear-search"),
  open: $("#index-open"),
  close: $("#index-close"),
  scrim: $("#scrim"),
  stage: $("#stage"),
  viewport: $("#viewport"),
  canvas: $("#scene"),
  proxies: $("#proxies"),
  fallback: $("#fallback"),
  category: $("#stage-category"),
  name: $("#stage-name"),
  summary: $("#stage-summary"),
  angle: $("#angle"),
  ccw: $("#rotate-ccw"),
  cw: $("#rotate-cw"),
  sheet: $("#sheet"),
  sheetSummary: $("#sheet-summary"),
  defaultType: $("#default-type"),
  defaultState: $("#default-state"),
  defaultStatus: $("#default-status"),
  reset: $("#reset"),
  types: $("#types"),
  traits: $("#traits"),
  states: $("#states"),
  stateNote: $("#state-note"),
  indicators: $("#indicators"),
  actions: $("#actions"),
  inputs: $("#inputs"),
  outputs: $("#outputs"),
  protocols: $("#protocols"),
  announcer: $("#announcer")
};

// Data lookups
const byId = new Map(components.map((c) => [c.id, c]));
const catById = new Map(categories.map((c) => [c.id, c]));
const paletteOf = (catId) => {
  const cat = catById.get(catId);
  const fam = config.palette.families[cat.family];
  return { body: fam.body, deep: fam.deep, accent: fam.accents[cat.accent] };
};
const inCategory = (c, catId) =>
  c.cat === catId || (c.also ?? []).includes(catId);
const portsOf = (c) => [
  ...c.inputs.map((port, index) => ({ ...port, dir: "in", index })),
  ...c.outputs.map((port, index) => ({ ...port, dir: "out", index }))
];
const keyOf = (port) => `${port.dir}:${port.index}`;
const protocolIds = (c) => [...new Set(portsOf(c).flatMap((p) => p.via))];
const haystacks = new Map(
  components.map((c) => [
    c.id,
    [
      c.name,
      catById.get(c.cat).name,
      c.summary,
      ...c.types.map((t) => t.name),
      ...protocolIds(c).map((id) => protocols[id].name)
    ]
      .join(" ")
      .toLowerCase()
  ])
);

// Formatting
const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 2
});
const plain = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const fmt = (value, unit) => {
  const num = value >= 100000 ? compact.format(value) : plain.format(value);
  if (!unit) return num;
  return unit === "%" ? `${num}%` : `${num} ${unit}`;
};
const quarter = (turn) => ((turn % 4) + 4) % 4;

// State
const view = {
  id: null,
  type: 0,
  state: 0,
  turn: 0,
  category: "all",
  query: ""
};
let model = null;
let proxies = [];
const current = () => byId.get(view.id);
const currentState = () => current().states[view.state];

const motion = { reduced: false };
gsap.matchMedia().add(
  {
    reduced: "(prefers-reduced-motion: reduce)",
    full: "(prefers-reduced-motion: no-preference)"
  },
  (ctx) => {
    motion.reduced = Boolean(ctx.conditions.reduced);
    if (model) applyState(model, currentState().level, motion.reduced);
  }
);

Object.entries(config.palette.levels).forEach(([level, color]) => {
  document.documentElement.style.setProperty(`--lv-${level}`, color);
});

// Scene
const renderer = (() => {
  try {
    const r = new THREE.WebGLRenderer({
      canvas: el.canvas,
      antialias: true,
      alpha: true
    });
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    return r;
  } catch {
    return null;
  }
})();

const scene = new THREE.Scene();
const stageGroup = new THREE.Group();
scene.add(stageGroup);

const aimCamera = (cam) => {
  const az = THREE.MathUtils.degToRad(config.camera.azimuth);
  const elv = THREE.MathUtils.degToRad(config.camera.elevation);
  cam.position
    .set(
      Math.sin(az) * Math.cos(elv),
      Math.sin(elv),
      Math.cos(az) * Math.cos(elv)
    )
    .multiplyScalar(config.camera.distance);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
};
const camera = aimCamera(new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100));
const thumbCamera = aimCamera(
  new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
);

const contactShadow = () => {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  grad.addColorStop(0, `rgba(16, 20, 28, ${config.lights.contactShadow})`);
  grad.addColorStop(1, "rgba(16, 20, 28, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(
      config.plinth.size * 1.75,
      config.plinth.size * 1.75
    ),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.002;
  return mesh;
};

const light = (target) => {
  const { hemi, key } = config.lights;
  const reach = config.plinth.size * 1.15;
  const sun = new THREE.DirectionalLight("#FFFFFF", key.intensity);
  sun.position.set(...key.position);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(config.renderer.shadowMapSize);
  Object.assign(sun.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near: 0.5,
    far: 20
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  target.add(
    new THREE.HemisphereLight(hemi.sky, hemi.ground, hemi.intensity),
    sun,
    contactShadow()
  );
  return target;
};
light(scene);
const thumbScene = light(new THREE.Scene());

const frame = (cam, ext, aspect, pad, shift = 0) => {
  const pts = [-1, 1].flatMap((sx) =>
    [-1, 1].flatMap((sz) =>
      [ext.y0, ext.y1].map((y) =>
        new THREE.Vector3(sx * ext.s, y, sz * ext.s).applyMatrix4(
          cam.matrixWorldInverse
        )
      )
    )
  );
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const halfH =
    Math.max(
      (Math.max(...ys) - Math.min(...ys)) / 2,
      (Math.max(...xs) - Math.min(...xs)) / 2 / aspect
    ) * pad;
  const halfW = halfH * aspect;
  Object.assign(cam, {
    left: cx - halfW,
    right: cx + halfW,
    top: cy + halfH * (1 + shift),
    bottom: cy - halfH * (1 - shift)
  });
  cam.updateProjectionMatrix();
};

// Rendering
const size = { w: 0, h: 0 };
let dirty = true;
const invalidate = () => {
  dirty = true;
};
setRenderHook(invalidate);

const toCamera = new THREE.Vector3();
const scratch = new THREE.Vector3();
const facing = new THREE.Vector3();
const placeProxies = () => {
  if (!model) return;
  camera.getWorldDirection(toCamera).negate();
  proxies.forEach(({ port, btn }) => {
    facing.copy(port.normal).applyQuaternion(model.root.quaternion);
    scratch.copy(port.pos);
    model.root.localToWorld(scratch).project(camera);
    Object.assign(btn.style, {
      transform: `translate(${((scratch.x + 1) / 2) * size.w}px, ${((1 - scratch.y) / 2) * size.h}px)`
    });
    Object.assign(btn, { hidden: facing.dot(toCamera) < 0.1 });
  });
};

const draw = () => {
  renderer.render(scene, camera);
  placeProxies();
};

const resize = () => {
  const rect = el.viewport.getBoundingClientRect();
  if (!renderer || !rect.width || !rect.height) return;
  Object.assign(size, { w: rect.width, h: rect.height });
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, config.renderer.maxPixelRatio)
  );
  renderer.setSize(size.w, size.h, false);
  if (model)
    frame(
      camera,
      model.extent,
      size.w / size.h,
      config.camera.padding,
      config.camera.shift
    );
  invalidate();
};

if (renderer) {
  gsap.ticker.add(() => {
    if (!dirty) return;
    dirty = false;
    draw();
  });
  new ResizeObserver(resize).observe(el.viewport);
}

// Thumbnails
const thumbs = new Map();
const thumbRenderer =
  renderer &&
  (() => {
    try {
      const r = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true
      });
      r.setClearColor(0x000000, 0);
      r.setPixelRatio(
        Math.min(window.devicePixelRatio, config.renderer.maxPixelRatio)
      );
      r.setSize(config.thumb.size, config.thumb.size, false);
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFShadowMap;
      return r;
    } catch {
      return null;
    }
  })();

const snapshot = (component) => {
  const m = buildModel(component, 0, paletteOf(component.cat));
  applyState(m, component.states[0].level, true);
  frame(thumbCamera, m.extent, 1, config.thumb.padding);
  thumbScene.add(m.root);
  thumbRenderer.render(thumbScene, thumbCamera);
  disposeModel(m);
  return thumbRenderer.domElement.toDataURL("image/png");
};

const showThumb = (tile) => {
  const url = thumbs.get(tile.dataset.id);
  if (!url) return;
  $("img", tile).src = url;
  tile.setAttribute("data-ready", "");
};

const queue = [];
const pump = { running: false };
const runQueue = () => {
  const tile = queue.shift();
  if (!tile) {
    pump.running = false;
    return;
  }
  const { id } = tile.dataset;
  if (!thumbs.has(id)) thumbs.set(id, snapshot(byId.get(id)));
  showThumb(tile);
  requestAnimationFrame(runQueue);
};

const observer =
  thumbRenderer &&
  new IntersectionObserver(
    (entries) => {
      entries
        .filter((e) => e.isIntersecting)
        .forEach((e) => {
          observer.unobserve(e.target);
          queue.push(e.target);
        });
      if (queue.length && !pump.running) {
        pump.running = true;
        requestAnimationFrame(runQueue);
      }
    },
    { root: el.list, rootMargin: "240px 0px" }
  );

// Index
const tiles = new Map();
const groups = categories.map((cat) => ({
  cat,
  ids: components.filter((c) => c.cat === cat.id).map((c) => c.id)
}));

const renderFilters = () => {
  const chip = (value, label, count, tint) => {
    const node = fill(make("tpl-chip"), { label, count });
    const input = $("input", node);
    input.value = value;
    input.checked = value === view.category;
    if (tint) node.style.setProperty("--tint", tint);
    else node.setAttribute("data-all", "");
    return node;
  };
  el.filters.replaceChildren(
    chip("all", el.filters.dataset.allLabel, components.length),
    ...categories.map((cat) =>
      chip(
        cat.id,
        cat.name,
        components.filter((c) => inCategory(c, cat.id)).length,
        paletteOf(cat.id).body
      )
    )
  );
};

const renderIndex = () => {
  el.list.replaceChildren(
    ...groups.map(({ cat, ids }) => {
      const section = fill(make("tpl-group"), {
        name: cat.name,
        count: ids.length
      });
      section.style.setProperty("--tint", paletteOf(cat.id).body);
      section.dataset.category = cat.id;
      $(".tiles", section).append(
        ...ids.map((id) => {
          const c = byId.get(id);
          const names = protocolIds(c).map((p) => protocols[p].name);
          const more = names.length > 2 ? ` +${names.length - 2}` : "";
          const li = fill(make("tpl-tile"), {
            name: c.name,
            meta: `${names.slice(0, 2).join(" · ")}${more}`
          });
          const tile = $(".tile", li);
          tile.href = `#${id}`;
          tile.dataset.id = id;
          tiles.set(id, li);
          if (observer) observer.observe(tile);
          else tile.setAttribute("data-ready", "");
          return li;
        })
      );
      return section;
    })
  );
};

const matches = (c) => {
  const terms = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return (
    (view.category === "all" || inCategory(c, view.category)) &&
    terms.every((t) => haystacks.get(c.id).includes(t))
  );
};

const applyFilter = () => {
  const shown = new Set(components.filter(matches).map((c) => c.id));
  tiles.forEach((li, id) => {
    Object.assign(li, { hidden: !shown.has(id) });
  });
  $$(".group", el.list).forEach((section) => {
    const { ids } = groups.find((g) => g.cat.id === section.dataset.category);
    Object.assign(section, { hidden: !ids.some((id) => shown.has(id)) });
  });
  el.count.textContent = `${shown.size} ${shown.size === 1 ? el.count.dataset.one : el.count.dataset.many}`;
  el.empty.hidden = shown.size > 0;
  el.emptyQuery.textContent = view.query.trim();
};

const markCurrent = () => {
  tiles.forEach((li, id) => {
    const tile = $(".tile", li);
    if (id === view.id) tile.setAttribute("aria-current", "page");
    else tile.removeAttribute("aria-current");
  });
  if (!overlay.matches)
    $(".tile", tiles.get(view.id)).scrollIntoView({ block: "nearest" });
};

const overlay = window.matchMedia("(max-width: 1179.98px)");
const isOpen = () => el.index.dataset.open === "true";
const setOpen = (open, restoreFocus = true) => {
  el.index.dataset.open = String(open);
  el.open.setAttribute("aria-expanded", String(open));
  el.scrim.hidden = !open;
  document.body.dataset.lock = String(open);
  el.stage.inert = open;
  el.sheet.inert = open;
  if (open) el.search.focus({ preventScroll: true });
  else if (restoreFocus) el.open.focus({ preventScroll: true });
};
const openIndex = () => {
  if (overlay.matches) setOpen(true);
  else el.search.focus();
};

// Datasheet
const announce = (text) => {
  el.announcer.textContent = "";
  requestAnimationFrame(() => {
    el.announcer.textContent = text;
  });
};

const setMeters = (animate) => {
  const c = current();
  const s = currentState();
  $$(".readout--meter", el.indicators).forEach((row, i) => {
    const { unit, max } = c.indicators[i];
    const bar = $(".meter__fill", row);
    const scaleX = Math.min(s.values[i] / max, 1);
    fill(row, { value: fmt(s.values[i], unit) });
    if (animate && !motion.reduced)
      gsap.to(bar, {
        scaleX,
        duration: config.motion.meter,
        ease: "power2.out"
      });
    else gsap.set(bar, { scaleX });
  });
};

const updateFacets = (animate) => {
  const c = current();
  const t = c.types[view.type];
  const s = currentState();
  $$("input", el.types).forEach((input, i) => {
    Object.assign(input, { checked: i === view.type });
  });
  $$("input", el.states).forEach((input, i) => {
    Object.assign(input, { checked: i === view.state });
  });
  el.traits.replaceChildren(
    ...t.traits.map((text) => fill(make("tpl-trait"), { text }))
  );
  el.stateNote.textContent = s.note;
  const lamp = $(".readout--lamp", el.indicators);
  $(".lamp", lamp).dataset.level = s.level;
  fill(lamp, { value: `${s.name} · ${levels[s.level].pattern}` });
  setMeters(animate);
  const isDefault =
    view.type === 0 && view.state === 0 && quarter(view.turn) === 0;
  el.reset.disabled = isDefault;
  el.defaultStatus.textContent = isDefault
    ? el.defaultStatus.dataset.default
    : el.defaultStatus.dataset.modified;
  el.angle.value = `${quarter(view.turn) * 90}°`;
  el.canvas.setAttribute("aria-label", `${c.name}: ${t.name}, ${s.name}`);
};

const portItem = (port) => {
  const li = fill(make("tpl-port"), { name: port.name, note: port.note });
  Object.assign($(".port", li).dataset, { dir: port.dir, index: port.index });
  $(".port__via", li).append(
    ...port.via.map((id) =>
      Object.assign(make("tpl-via"), { textContent: protocols[id].name })
    )
  );
  return li;
};

const renderSheet = () => {
  const c = current();
  const ports = portsOf(c);
  el.types.replaceChildren(
    ...c.types.map((t, i) => {
      const node = fill(make("tpl-type"), { name: t.name, note: t.note });
      $("input", node).value = i;
      return node;
    })
  );
  el.states.replaceChildren(
    ...c.states.map((s, i) => {
      const node = fill(make("tpl-state"), {
        name: s.name,
        level: levels[s.level].label
      });
      $("input", node).value = i;
      $(".glyph", node).dataset.level = s.level;
      return node;
    })
  );
  el.indicators.replaceChildren(
    make("tpl-lamp"),
    ...c.indicators.map((ind) => fill(make("tpl-meter"), { name: ind.name }))
  );
  el.actions.replaceChildren(
    ...c.actions.map((a, i) => {
      const li = fill(make("tpl-action"), { name: a.name, note: a.note });
      $(".action", li).dataset.index = i;
      return li;
    })
  );
  el.inputs.replaceChildren(
    ...ports.filter((p) => p.dir === "in").map(portItem)
  );
  el.outputs.replaceChildren(
    ...ports.filter((p) => p.dir === "out").map(portItem)
  );
  const used = protocolIds(c);
  el.protocols.replaceChildren(
    ...used.map((id) => {
      const li = fill(make("tpl-protocol"), protocols[id]);
      $(".protocol", li).dataset.protocol = id;
      $$(".dir-tag", li).forEach((tag) => {
        Object.assign(tag, {
          hidden: !ports.some(
            (p) => p.dir === tag.dataset.dir && p.via.includes(id)
          )
        });
      });
      return li;
    })
  );
  [
    ["types", c.types],
    ["states", c.states],
    ["actions", c.actions],
    ["inputs", c.inputs],
    ["outputs", c.outputs],
    ["protocols", used]
  ].forEach(([name, list]) => {
    $(`#${name}-count`).textContent = list.length;
  });
  el.defaultType.textContent = c.types[0].name;
  el.defaultState.textContent = c.states[0].name;
  updateFacets(false);
};

// Model
const renderProxies = () => {
  proxies = model
    ? model.ports.map((port) => {
        const btn = fill(make("tpl-proxy"), { label: port.name });
        Object.assign(btn.dataset, { dir: port.dir, index: port.index });
        btn.setAttribute(
          "aria-label",
          `${el.proxies.dataset[port.dir]}: ${port.name}`
        );
        return { port, btn };
      })
    : [];
  el.proxies.replaceChildren(...proxies.map((p) => p.btn));
};

const rebuild = () => {
  if (!renderer) return;
  const c = current();
  if (model) disposeModel(model);
  model = buildModel(c, view.type, paletteOf(c.cat));
  model.root.rotation.y = view.turn * (Math.PI / 2);
  stageGroup.add(model.root);
  applyState(model, currentState().level, motion.reduced);
  swapIn(model, motion.reduced);
  renderProxies();
  resize();
};

const select = (id) => {
  const next = byId.has(id) ? id : components[0].id;
  if (id !== next) window.history.replaceState(null, "", `#${next}`);
  if (next === view.id) return;
  Object.assign(view, {
    id: next,
    type: 0,
    state: 0,
    turn: 0
  });
  const c = current();
  const pal = paletteOf(c.cat);
  const root = document.documentElement.style;
  root.setProperty("--fam-body", pal.body);
  root.setProperty("--fam-deep", pal.deep);
  root.setProperty("--fam-accent", pal.accent);
  el.category.textContent = catById.get(c.cat).name;
  el.name.textContent = c.name;
  el.summary.textContent = c.summary;
  el.sheetSummary.textContent = c.summary;
  document.title = c.name;
  renderSheet();
  rebuild();
  markCurrent();
  el.sheet.scrollTop = 0;
};

const setType = (i) => {
  if (i === view.type) return;
  view.type = i;
  rebuild();
  updateFacets(true);
  const t = current().types[i];
  announce(`${t.name}. ${t.note}`);
};

const setState = (i) => {
  view.state = i;
  if (model) applyState(model, currentState().level, motion.reduced);
  updateFacets(true);
  announce(`${currentState().name}. ${currentState().note}`);
};

const rotate = (dir) => {
  view.turn += dir;
  if (model) turnTo(model, view.turn, motion.reduced);
  updateFacets(false);
};

const resetDefault = () => {
  const typeChanged = view.type !== 0;
  const q = quarter(view.turn);
  Object.assign(view, {
    type: 0,
    state: 0,
    turn: q <= 2 ? view.turn - q : view.turn + (4 - q)
  });
  if (typeChanged) rebuild();
  else if (model) {
    turnTo(model, view.turn, motion.reduced);
    applyState(model, currentState().level, motion.reduced);
  }
  updateFacets(true);
  announce(el.defaultStatus.dataset.default);
};

// Linked ports and protocols
const dataPort = (dir, index) =>
  portsOf(current()).find((p) => p.dir === dir && p.index === Number(index));
const linksFor = (node) => {
  const port = node.closest?.(".port, .proxy");
  if (port) {
    const p = dataPort(port.dataset.dir, port.dataset.index);
    return { keys: [keyOf(p)], via: p.via };
  }
  const proto = node.closest?.(".protocol");
  if (proto) {
    const id = proto.dataset.protocol;
    return {
      keys: portsOf(current())
        .filter((p) => p.via.includes(id))
        .map(keyOf),
      via: [id]
    };
  }
  return null;
};

const link = ({ keys, via }) => {
  if (model)
    model.ports.forEach((p) => highlightPort(p, keys.includes(keyOf(p))));
  $$(".port", el.sheet).forEach((b) =>
    b.classList.toggle(
      "is-linked",
      keys.includes(`${b.dataset.dir}:${b.dataset.index}`)
    )
  );
  proxies.forEach(({ port, btn }) =>
    btn.classList.toggle("is-linked", keys.includes(keyOf(port)))
  );
  $$(".protocol", el.sheet).forEach((b) =>
    b.classList.toggle("is-linked", via.includes(b.dataset.protocol))
  );
};
const unlink = () => link({ keys: [], via: [] });

const fire = ({ keys }) => {
  if (!model) return;
  model.ports
    .filter((p) => keys.includes(keyOf(p)))
    .forEach((p) => sendPacket(model, p, motion.reduced));
};

const swipe = {
  x: 0,
  y: 0,
  active: false,
  moved: false
};

[el.sheet, el.proxies].forEach((host) => {
  ["pointerover", "focusin"].forEach((type) =>
    host.addEventListener(type, (e) => {
      const links = linksFor(e.target);
      if (links) link(links);
    })
  );
  ["pointerout", "focusout"].forEach((type) =>
    host.addEventListener(type, (e) => {
      if (linksFor(e.target)) unlink();
    })
  );
  host.addEventListener("click", (e) => {
    const links = linksFor(e.target);
    if (!links || (host === el.proxies && swipe.moved)) return;
    fire(links);
    const p = e.target.closest(".port, .proxy");
    if (p) announce(dataPort(p.dataset.dir, p.dataset.index).note);
  });
});

// Events
el.types.addEventListener("change", (e) => setType(Number(e.target.value)));
el.states.addEventListener("change", (e) => setState(Number(e.target.value)));
el.reset.addEventListener("click", resetDefault);
el.ccw.addEventListener("click", () => rotate(1));
el.cw.addEventListener("click", () => rotate(-1));

el.actions.addEventListener("click", (e) => {
  const btn = e.target.closest(".action");
  if (!btn) return;
  const a = current().actions[Number(btn.dataset.index)];
  if (model) runEffect(model, a.fx, motion.reduced);
  btn.setAttribute("data-running", "");
  gsap.delayedCall(config.motion.action, () =>
    btn.removeAttribute("data-running")
  );
  announce(`${a.name}. ${a.note}`);
});

el.viewport.addEventListener("pointerdown", (e) => {
  Object.assign(swipe, {
    x: e.clientX,
    y: e.clientY,
    active: true,
    moved: false
  });
});
el.viewport.addEventListener("pointerup", (e) => {
  if (!swipe.active) return;
  swipe.active = false;
  const dx = e.clientX - swipe.x;
  const dy = e.clientY - swipe.y;
  if (Math.abs(dx) < config.swipeThreshold || Math.abs(dx) < Math.abs(dy) * 1.5)
    return;
  swipe.moved = true;
  rotate(dx > 0 ? 1 : -1);
});
el.viewport.addEventListener("pointercancel", () => {
  swipe.active = false;
});

el.search.addEventListener("input", () => {
  view.query = el.search.value;
  applyFilter();
});
el.search.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const first = components.find(matches);
  if (!first) return;
  e.preventDefault();
  window.location.hash = first.id;
  if (isOpen()) setOpen(false, false);
});
el.clear.addEventListener("click", () => {
  el.search.value = "";
  view.query = "";
  applyFilter();
  el.search.focus();
});
el.filters.addEventListener("change", (e) => {
  view.category = e.target.value;
  applyFilter();
  el.list.scrollTop = 0;
});
el.list.addEventListener("click", (e) => {
  if (!e.target.closest(".tile") || !isOpen()) return;
  setOpen(false, false);
  window.scrollTo({ top: 0 });
  requestAnimationFrame(() => el.name.focus({ preventScroll: true }));
});
el.open.addEventListener("click", () => setOpen(true));
el.close.addEventListener("click", () => setOpen(false));
el.scrim.addEventListener("click", () => setOpen(false));
overlay.addEventListener("change", () => {
  if (!overlay.matches && isOpen()) setOpen(false, false);
});

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "Escape" && isOpen()) {
    setOpen(false);
    return;
  }
  if (e.target.matches('input[type="search"], input[type="text"], textarea'))
    return;
  const { search, rotateLeft, rotateRight, reset } = config.shortcuts;
  const shortcuts = {
    [search]: openIndex,
    [rotateLeft]: () => rotate(1),
    [rotateRight]: () => rotate(-1),
    [reset]: resetDefault
  };
  if (!shortcuts[e.key] || isOpen()) return;
  e.preventDefault();
  shortcuts[e.key]();
});

window.addEventListener("hashchange", () =>
  select(window.location.hash.slice(1))
);

// Start
if (!renderer) {
  el.fallback.hidden = false;
  el.proxies.hidden = true;
  $(".stage__foot").hidden = true;
}
renderFilters();
renderIndex();
applyFilter();
select(window.location.hash.slice(1));
