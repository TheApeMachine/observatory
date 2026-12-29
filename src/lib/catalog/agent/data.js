/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

import { THREE, ASSETS, APP, VERSION } from "./config.js";
import {
  box,
  cyl,
  ball,
  ring,
  lathe,
  knob,
  tube,
  cut,
  part,
  joint,
  group,
  named,
  emitter,
  tag,
  ease,
  pulse,
  FX,
} from "./utils.js";

const rad = THREE.MathUtils.degToRad;
const HALF = Math.PI / 2;

// Paint chart
export const PAINTS = [
  ["Signal red", "#c8321e"],
  ["Marigold", "#e0a021"],
  ["Sea green", "#2c7a6c"],
  ["Cobalt", "#2b4f9e"],
  ["Bone", "#e4dcc8"],
  ["Primer grey", "#8b9096"],
  ["Gunmetal", "#3a3f46"],
  ["Jet", "#17191c"],
];

// Materials. `tint: true` takes the part's colour; the others keep a colour of their own.
export const MATERIALS = {
  gloss: {
    name: "Gloss enamel",
    tint: true,
    metalness: 0,
    roughness: 0.22,
    clearcoat: 1,
  },
  satin: { name: "Satin paint", tint: true, metalness: 0.05, roughness: 0.5 },
  matte: { name: "Matt primer", tint: true, metalness: 0, roughness: 0.9 },
  plastic: {
    name: "Moulded plastic",
    tint: true,
    metalness: 0,
    roughness: 0.4,
    clearcoat: 0.2,
  },
  ceramic: {
    name: "Ceramic",
    tint: true,
    metalness: 0,
    roughness: 0.14,
    clearcoat: 1,
  },
  anodised: {
    name: "Anodised aluminium",
    tint: true,
    metalness: 0.92,
    roughness: 0.4,
  },
  rubber: { name: "Rubber", tint: true, metalness: 0, roughness: 0.92 },
  steel: {
    name: "Brushed steel",
    color: "#aeb4ba",
    metalness: 1,
    roughness: 0.36,
    worn: true,
  },
  chrome: { name: "Chrome", color: "#e8ebee", metalness: 1, roughness: 0.05 },
  brass: {
    name: "Brass",
    color: "#c9a04a",
    metalness: 1,
    roughness: 0.3,
    worn: true,
  },
  copper: {
    name: "Copper",
    color: "#c4764c",
    metalness: 1,
    roughness: 0.28,
    worn: true,
  },
  iron: {
    name: "Cast iron",
    color: "#34363a",
    metalness: 0.75,
    roughness: 0.68,
    worn: true,
  },
  carbon: {
    name: "Carbon fibre",
    color: "#3b3f45",
    metalness: 0.25,
    roughness: 0.34,
    clearcoat: 1,
    weave: true,
  },
  hazard: {
    name: "Hazard stripes",
    tint: true,
    metalness: 0,
    roughness: 0.55,
    stripes: true,
  },
  glass: {
    name: "Glass",
    tint: true,
    metalness: 0,
    roughness: 0.04,
    clearcoat: 1,
  },
  glow: { name: "Lamp", tint: true, metalness: 0, roughness: 0.3 },
};

// Which materials suit which kind of part
const PAINTED = ["gloss", "satin", "matte"];
const BODY = [
  ...PAINTED,
  "plastic",
  "ceramic",
  "anodised",
  "steel",
  "brass",
  "copper",
  "iron",
  "carbon",
  "hazard",
];
const CASING = [
  ...PAINTED,
  "plastic",
  "anodised",
  "steel",
  "brass",
  "chrome",
  "carbon",
];
const LIMB = [
  ...PAINTED,
  "plastic",
  "anodised",
  "steel",
  "brass",
  "copper",
  "carbon",
];
const SOFT = ["rubber", "plastic", "satin", "anodised", "steel", "copper"];
const BLADE = ["carbon", "plastic", "anodised", "steel", ...PAINTED];
const HOT = ["iron", "steel", "brass", "copper", "ceramic", "satin", "matte"];
const TRIM = ["steel", "chrome", "brass", "copper", "iron", "carbon"];
const TYRE = ["rubber", "plastic", "steel"];

// Setting kinds (the inspector builds one control per kind)
const range = (label, value, min, max, step, unit = "") => ({
  kind: "range",
  label,
  value,
  min,
  max,
  step,
  unit,
});
const paint = (label, value, of = "") => ({ kind: "paint", label, value, of });
const pick = (label, value, options) => ({
  kind: "pick",
  label,
  value,
  options,
});
const made = (label, value, ids) =>
  pick(
    label,
    value,
    ids.map((id) => [id, MATERIALS[id].name]),
  );
const coat = (color, material = "gloss", ids = BODY) => ({
  material: made("Material", material, ids),
  paint: paint("Colour", color, "material"),
});
const trim = (value = "steel", label = "Fittings") => ({
  trim: made(label, value, TRIM),
});
const spout = (value, ids) => ({
  effect: pick("Effect", value, [
    ["none", "None"],
    ...ids.map((id) => [id, FX[id].title]),
  ]),
});

// Inspector sections
const section = (name) => (params) =>
  Object.fromEntries(
    Object.entries(params).map(([key, p]) => [key, { ...p, section: name }]),
  );
const shape = section("Shape");
const surface = section("Surface");
const action = section("Behaviour");
const placing = section("Placement");

const SIZE = range("Size", 1, 0.4, 2.5, 0.05, "×");
const TURN = range("Turn", 0, -180, 180, 5, "°");

// Surfaces (the look decides how each is drawn)
const spec = (material, color) => ({
  color: MATERIALS[material].color || color,
  material,
});
const STEEL = spec("steel");
const CHROME = spec("chrome");
const DARK = spec("satin", "#24282d");
const RUBBER = spec("rubber", "#17191c");
const shell = (c, material = "material", color = "paint") =>
  spec(c[material], c[color]);
const metal = (c) => spec(c.trim);
const glow = (color, power = 2.6, map = null) => ({
  color,
  material: "glow",
  glow: power,
  map,
});
const glass = (color) => ({ color, material: "glass" });

// Effects: one emitter per part, reachable in tick as p.refs.fx. `flow` sets how hard it runs, 0 to 1 and beyond.
const vent = (c, color, placement) =>
  c.effect === "none" ? [] : [emitter({ type: c.effect, color }, placement)];
const flow = (p, level) => {
  if (p.refs.fx) p.refs.fx.emissionOverTime.value = level * p.refs.fx.rate;
};

// Connections
// plug: what a part is when it comes to attaching it. PLUGS finishes the sentence "<part> fits …".
export const PLUGS = {
  body: "the plate, or the neck collar of another chassis",
  head: "the neck collar on top of a chassis",
  sensor: "a chassis, a head, or the end of an arm",
  fitting: "the top or sides of a chassis, or a head",
  arm: "the left or right flank of a chassis",
  leg: "the flanks or the underside of a chassis",
  strut: "the sides of a chassis, all the way round",
  tendril: "the sides or the underside of a chassis",
  tool: "a wrist, a tentacle tip, a boom, or the underside of a chassis",
  boom: "the top of a chassis",
  wheel: "the left or right flank of a chassis",
  ball: "the underside of a chassis",
  thruster: "the sides or the underside of a chassis",
  rotor: "the top of a chassis",
  wing: "the top or sides of a chassis",
  weapon: "the top or sides of a chassis, or a wrist",
};

// ports: where a part takes others. A port with `from` and `aim` is one seat: the part snaps to it and it holds one part.
// A port with `face` is a zone: the part goes where it is dropped, anywhere on that face.
// Faces are top, bottom, side (any upright face), flank (the left and right sides only) and any.
const COLLAR = {
  id: "collar",
  name: "neck collar",
  plugs: ["head", "body"],
  from: [0, 1, 0],
  aim: [0, 0, 0],
};
const ZONES = [
  {
    face: "top",
    name: "top",
    plugs: ["sensor", "fitting", "rotor", "boom", "wing", "weapon"],
  },
  { face: "flank", name: "flank", plugs: ["arm", "leg", "wheel"] },
  {
    face: "side",
    name: "side",
    plugs: [
      "strut",
      "tendril",
      "sensor",
      "fitting",
      "thruster",
      "wing",
      "weapon",
    ],
  },
  {
    face: "bottom",
    name: "underside",
    plugs: ["leg", "tendril", "ball", "thruster", "tool", "sensor"],
  },
];
const HULL = [COLLAR, ...ZONES];
const HEAD = [{ face: "any", name: "casing", plugs: ["sensor", "fitting"] }];
const tip = (socket, from, name = "wrist") => [
  {
    id: "wrist",
    name,
    socket,
    plugs: ["tool", "sensor", "weapon"],
    from,
    aim: [0, 0, 0],
  },
];

// Carbon weave: a twill of light and dark squares, multiplied into the material's colour.
let twill;

const weave = () => {
  if (twill) return twill;
  const canvas = Object.assign(document.createElement("canvas"), {
    width: 64,
    height: 64,
  });
  const g = canvas.getContext("2d");
  Array.from({ length: 16 }, (_, i) => [i % 4, Math.floor(i / 4)]).forEach(
    ([x, y]) => {
      const over = (x + y) % 4 < 2;
      const band = g.createLinearGradient(
        x * 16,
        y * 16,
        x * 16 + (over ? 16 : 0),
        y * 16 + (over ? 0 : 16),
      );
      band.addColorStop(0, over ? "#8e9299" : "#5d6168");
      band.addColorStop(0.5, over ? "#ffffff" : "#a9adb3");
      band.addColorStop(1, over ? "#8e9299" : "#5d6168");
      g.fillStyle = band;
      g.fillRect(x * 16, y * 16, 16, 16);
    },
  );
  twill = new THREE.CanvasTexture(canvas);
  twill.colorSpace = THREE.SRGBColorSpace;
  twill.wrapS = THREE.RepeatWrapping;
  twill.wrapT = THREE.RepeatWrapping;
  twill.repeat.setScalar(7);
  twill.anisotropy = 8;
  return twill;
};

// Hazard stripes: black diagonals, multiplied into the material's colour.
let chevrons;

const stripes = () => {
  if (chevrons) return chevrons;
  const canvas = Object.assign(document.createElement("canvas"), {
    width: 64,
    height: 64,
  });
  const g = canvas.getContext("2d");
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "#16171a";
  [0, 32, 64, 96].forEach((c) => {
    g.beginPath();
    g.moveTo(c, 0);
    g.lineTo(c + 16, 0);
    g.lineTo(c - 48, 64);
    g.lineTo(c - 64, 64);
    g.fill();
  });
  chevrons = new THREE.CanvasTexture(canvas);
  chevrons.colorSpace = THREE.SRGBColorSpace;
  chevrons.wrapS = THREE.RepeatWrapping;
  chevrons.wrapT = THREE.RepeatWrapping;
  chevrons.repeat.setScalar(3);
  chevrons.anisotropy = 8;
  return chevrons;
};

// Monitor faces
const FACES = {
  cheerful: (g) => {
    [78, 178].forEach((x) => {
      g.beginPath();
      g.arc(x, 78, 20, 0, 7);
      g.fill();
    });
    g.beginPath();
    g.arc(128, 104, 46, 0.3, Math.PI - 0.3);
    g.stroke();
  },
  stern: (g) => {
    g.beginPath();
    g.moveTo(52, 62);
    g.lineTo(104, 84);
    g.moveTo(204, 62);
    g.lineTo(152, 84);
    g.moveTo(92, 140);
    g.lineTo(164, 140);
    g.stroke();
  },
  sleepy: (g) => {
    [78, 178].forEach((x) => {
      g.beginPath();
      g.arc(x, 74, 22, 0.2, Math.PI - 0.2);
      g.stroke();
    });
    g.beginPath();
    g.arc(128, 136, 9, 0, 7);
    g.fill();
  },
  scope: (g) => {
    g.beginPath();
    Array.from({ length: 49 }, (_, i) => i * 4 + 32).forEach((x, i) =>
      g[i ? "lineTo" : "moveTo"](
        x,
        96 - Math.sin(x / 15) * 44 * Math.sin((x - 32) / 61),
      ),
    );
    g.stroke();
  },
};

const faceMaps = new Map();

const faceMap = (id) => {
  if (faceMaps.has(id)) return faceMaps.get(id);
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const g = canvas.getContext("2d");
  g.fillRect(0, 0, 256, 192);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineWidth = 11;
  g.lineCap = "round";
  FACES[id](g);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  faceMaps.set(id, map);
  return map;
};

// Parts
// mount: 'upright' keeps world orientation, 'normal' points +Y out of the surface, 'hang' drops limbs along -Y with +X outward,
// 'aim' stands +Y out of the surface and keeps +Z facing the way the robot faces (out of the surface, on a front or back face).
// level: true keeps a 'normal' part's axis horizontal on a sloping surface, as an axle must be.
// fit: the part's usual spot on a host, offered when placing by keyboard. `from` is the approach direction, `aim` a point in the host's bounds (-1..1).
export const GROUPS = [
  ["A", "Chassis"],
  ["B", "Heads"],
  ["C", "Sensors"],
  ["D", "Limbs"],
  ["E", "Drive"],
  ["F", "Fittings"],
  ["G", "Tools"],
];

// How far a dial's needle travels, end to end
const SWEEP = 4.4;

const turns = (n) => Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2);

// Free-running spin: adds to a turn kept on the part, so a changing rate never makes it jump.
const wind = (p, by) => {
  p.turn = ((p.turn || 0) + by) % (Math.PI * 2);
  return p.turn;
};

// Crawler belt: a stadium loop in the XZ plane. at(s) gives [x, z, yaw] at distance s along it.
const lap = (c) => {
  const r = c.radius;
  const a = Math.max(0.02, c.length / 2 - r);
  const [run, bend] = [a * 2, Math.PI * r];
  const total = (run + bend) * 2;
  const at = (s) => {
    const d = ((s % total) + total) % total;
    const f = (d < run + bend ? d - run : d - run * 2 - bend) / r;
    if (d < run) return [r, d - a, 0];
    if (d < run + bend) return [r * Math.cos(f), a + r * Math.sin(f), -f];
    if (d < run * 2 + bend) return [-r, a - (d - run - bend), Math.PI];
    return [-r * Math.cos(f), -a - r * Math.sin(f), -f - Math.PI];
  };
  return { r, a, total, at };
};

const stadium = (r, a) => {
  const loop = new THREE.Shape();
  loop.moveTo(-r, -a);
  loop.lineTo(-r, a);
  loop.absarc(0, a, r, Math.PI, 0, true);
  loop.lineTo(r, -a);
  loop.absarc(0, -a, r, 0, Math.PI, true);
  return loop;
};

export const PARTS = [
  {
    id: "box",
    name: "Box chassis",
    group: "A",
    plug: "body",
    ports: HULL,
    mount: "upright",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        width: range("Width", 1.1, 0.5, 2.2, 0.05, "m"),
        height: range("Height", 1.2, 0.3, 2.4, 0.05, "m"),
        depth: range("Depth", 0.8, 0.4, 2.2, 0.05, "m"),
        corner: range("Corners", 0.09, 0.02, 0.3, 0.01, "m"),
      }),
      ...surface({ ...coat("#2c7a6c"), ...trim() }),
    },
    build: (c) => {
      const { width: w, height: h, depth: d } = c;
      const collar = Math.min(w, d) * 0.28;
      const hull = cut(box(w, h, d, c.corner), [
        [box(w * 0.64, h * 0.44, 0.14, 0.03), [0, h * 0.1, d / 2]],
      ]);
      return group([
        part(hull, shell(c)),
        part(box(w * 0.6, h * 0.4, 0.03, 0.01), DARK, {
          at: [0, h * 0.1, d / 2 - 0.06],
        }),
        ...[-1, 0, 1].map((i) =>
          part(box(w * 0.5, h * 0.045, 0.03, 0.012), metal(c), {
            at: [0, h * (0.1 + i * 0.11), d / 2 - 0.04],
          }),
        ),
        ...[-1, 1].flatMap((x) =>
          [-1, 1].map((y) =>
            part(cyl(0.024, 0.024, 0.03, 12), metal(c), {
              at: [x * w * 0.4, h * (0.1 + y * 0.29), d / 2],
              rot: [HALF, 0, 0],
            }),
          ),
        ),
        part(cyl(collar * 0.9, collar, 0.08), metal(c), {
          at: [0, h / 2 + 0.03, 0],
        }),
        part(box(w * 0.86, 0.1, d * 0.86, 0.04), DARK, {
          at: [0, -h / 2 - 0.03, 0],
        }),
      ]);
    },
  },
  {
    id: "drum",
    name: "Drum chassis",
    group: "A",
    plug: "body",
    ports: HULL,
    mount: "upright",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        radius: range("Radius", 0.55, 0.3, 1.1, 0.05, "m"),
        height: range("Height", 1.2, 0.3, 2.4, 0.05, "m"),
        hoops: range("Hoops", 3, 0, 6, 1),
      }),
      ...surface({ ...coat("#e0a021", "satin"), ...trim() }),
    },
    build: (c) => {
      const { radius: r, height: h, hoops } = c;
      return group([
        part(
          lathe([
            [0, -h / 2],
            [r * 0.84, -h / 2],
            [r, -h / 2 + 0.1],
            [r, h / 2 - 0.1],
            [r * 0.84, h / 2],
            [0, h / 2],
          ]),
          shell(c),
        ),
        ...Array.from({ length: hoops }, (_, i) =>
          part(ring(r + 0.004, 0.028), metal(c), {
            at: [0, ((i + 1) / (hoops + 1) - 0.5) * (h - 0.3), 0],
            rot: [HALF, 0, 0],
          }),
        ),
        part(cyl(r * 0.5, r * 0.56, 0.07), metal(c), {
          at: [0, h / 2 + 0.025, 0],
        }),
        part(cyl(r * 0.7, r * 0.7, 0.08), DARK, { at: [0, -h / 2 - 0.03, 0] }),
      ]);
    },
  },
  {
    id: "orb",
    name: "Orb chassis",
    group: "A",
    plug: "body",
    ports: HULL,
    mount: "upright",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        radius: range("Radius", 0.6, 0.3, 1.2, 0.05, "m"),
        squash: range("Squash", 0.9, 0.6, 1.3, 0.05, "×"),
        eye: range("Porthole", 0.3, 0.12, 0.5, 0.01, "×"),
      }),
      ...surface({
        ...coat("#c8321e"),
        ...trim(),
        port: paint("Porthole lamp", "#7fe0ff"),
      }),
    },
    build: (c) => {
      const { radius: r, squash: s, eye: e } = c;
      const out = r * Math.sqrt(1 - 0.09) * 0.975;
      return group([
        part(ball(r), shell(c), { scale: [1, s, 1] }),
        part(ring(r * 1.004, 0.035), metal(c), { rot: [HALF, 0, 0] }),
        part(ring(r * e, 0.04), metal(c), { at: [0, r * s * 0.3, out] }),
        part(cyl(r * e * 0.97, r * e * 0.97, 0.04), glow(c.port, 2.2), {
          at: [0, r * s * 0.3, out - 0.01],
          rot: [HALF, 0, 0],
        }),
      ]);
    },
  },
  {
    id: "dome",
    name: "Dome head",
    group: "B",
    plug: "head",
    ports: HEAD,
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        radius: range("Dome", 0.29, 0.18, 0.6, 0.01, "m"),
        rise: range("Rise", 1.25, 0.6, 2, 0.05, "×"),
      }),
      ...surface({
        tint: paint("Glass tint", "#bfe6e0"),
        core: paint("Core lamp", "#ffb347"),
        ...trim(),
      }),
      ...action({ pulse: range("Core pulse", 2, 0, 8, 0.5, "Hz") }),
    },
    build: (c) => {
      const r = c.radius;
      const lift = r * c.rise;
      return joint("neck", [
        part(cyl(r * 1.03, r * 1.17, 0.12), metal(c), { at: [0, 0.06, 0] }),
        part(ring(r * 1.03, 0.025), DARK, {
          at: [0, 0.12, 0],
          rot: [HALF, 0, 0],
        }),
        part(cyl(0.03, 0.06, lift * 0.45), DARK, {
          at: [0, 0.12 + lift * 0.225, 0],
        }),
        named(
          "core",
          part(ball(r * 0.38), glow(c.core, 3), {
            at: [0, 0.12 + lift * 0.55, 0],
          }),
        ),
        part(ball(r, HALF), glass(c.tint), {
          at: [0, 0.12, 0],
          scale: [1, c.rise, 1],
        }),
      ]);
    },
    tick: (p, { t }) =>
      p.refs.core.scale.setScalar(1 + Math.sin(t * p.cfg.pulse * 3.1) * 0.14),
  },
  {
    id: "monitor",
    name: "Monitor head",
    group: "B",
    plug: "head",
    ports: HEAD,
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        width: range("Width", 0.78, 0.4, 1.4, 0.02, "m"),
        height: range("Height", 0.6, 0.3, 1.1, 0.02, "m"),
        depth: range("Depth", 0.56, 0.3, 1, 0.02, "m"),
      }),
      ...surface({
        face: pick("Face", "cheerful", [
          ["cheerful", "Cheerful"],
          ["stern", "Stern"],
          ["sleepy", "Sleepy"],
          ["scope", "Oscilloscope"],
        ]),
        screen: paint("Screen glow", "#7fe0ff"),
        ...coat("#e4dcc8", "gloss", CASING),
        ...trim(),
      }),
      ...action({ blink: range("Blink every", 3.5, 0, 10, 0.5, "s") }),
    },
    build: (c) => {
      const { width: w, height: h, depth: d } = c;
      const casing = cut(box(w, h, d, 0.07), [
        [box(w * 0.8, h * 0.72, 0.1, 0.05), [0, 0.02, d / 2]],
      ]);
      return joint("neck", [
        part(cyl(0.11, 0.15, 0.12), metal(c), { at: [0, 0.06, 0] }),
        group(
          [
            part(casing, shell(c)),
            part(box(w * 0.78, h * 0.7, 0.02, 0.008), DARK, {
              at: [0, 0.02, d / 2 - 0.055],
            }),
            named(
              "face",
              part(
                new THREE.PlaneGeometry(w * 0.72, h * 0.62),
                glow(c.screen, 2.4, faceMap(c.face)),
                { at: [0, 0.02, d / 2 - 0.042] },
              ),
            ),
            ...[-1, 1].map((x) =>
              part(cyl(0.05, 0.05, 0.05, 20), metal(c), {
                at: [x * (w / 2 + 0.015), -0.08, 0],
                rot: [0, 0, HALF],
              }),
            ),
            part(box(w * 0.5, 0.03, d * 0.5, 0.01), DARK, {
              at: [0, h / 2 + 0.005, 0],
            }),
          ],
          { at: [0, 0.12 + h / 2, 0] },
        ),
      ]);
    },
    tick: (p, { t }) => {
      p.refs.face.scale.y = 1 - pulse(t + p.phase, p.cfg.blink) * 0.9;
    },
  },
  {
    id: "helmet",
    name: "Salvaged helmet",
    group: "B",
    plug: "head",
    ports: HEAD,
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: { ...surface({ ...trim() }) },
    build: (c) => {
      const mat = spec("anodised", "#8b9096");
      const stand = group([
        part(ball(0.4), mat, { at: [0, 0.42, 0], scale: [1, 1.05, 1.1] }),
        part(box(0.5, 0.16, 0.2, 0.05), DARK, { at: [0, 0.44, 0.34] }),
      ]);
      return joint("neck", [
        part(cyl(0.16, 0.2, 0.08), metal(c), { at: [0, 0.04, 0] }),
        tag(stand, { model: { url: ASSETS.helmet, height: 0.85, mat } }),
      ]);
    },
  },
  {
    id: "optic",
    name: "Optic",
    group: "C",
    plug: "sensor",
    mount: "normal",
    fit: { from: [0, 0, 1], aim: [0, 0.45, 0] },
    params: {
      ...shape({
        bore: range("Lens", 0.11, 0.06, 0.25, 0.01, "m"),
        barrel: range("Barrel", 0.16, 0.06, 0.5, 0.02, "m"),
        aperture: range("Aperture", 0.7, 0.3, 1, 0.05, "×"),
      }),
      ...surface({
        iris: paint("Iris lamp", "#ff5a3c"),
        ...coat("#3a3f46", "satin", CASING),
        ...trim(),
      }),
      ...action({ blink: range("Blink every", 4, 0, 10, 0.5, "s") }),
    },
    build: (c) => {
      const { bore: b, barrel: l } = c;
      return group([
        part(cyl(b * 1.18, b * 1.36, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(b, b * 1.09, l), shell(c), { at: [0, 0.04 + l / 2, 0] }),
        part(ring(b * 0.95, 0.018), metal(c), {
          at: [0, 0.04 + l, 0],
          rot: [HALF, 0, 0],
        }),
        part(cyl(b * 0.91, b * 0.91, 0.01), DARK, { at: [0, 0.026 + l, 0] }),
        named(
          "iris",
          part(
            cyl(b * 0.86 * c.aperture, b * 0.86 * c.aperture, 0.012),
            glow(c.iris, 3.2),
            { at: [0, 0.032 + l, 0] },
          ),
        ),
        part(ball(b * 0.91, HALF), glass("#e8f6ff"), {
          at: [0, 0.035 + l, 0],
          scale: [1, 0.4, 1],
        }),
      ]);
    },
    tick: (p, { t }) => {
      p.refs.iris.scale.z = 1 - pulse(t + p.phase, p.cfg.blink) * 0.92;
    },
  },
  {
    id: "antenna",
    name: "Whip antenna",
    group: "C",
    plug: "sensor",
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0.55, 0, -0.3] },
    params: {
      ...shape({
        length: range("Length", 0.7, 0.2, 1.6, 0.05, "m"),
        bead: range("Tip", 0.04, 0.02, 0.1, 0.01, "m"),
      }),
      ...surface({
        tip: paint("Tip lamp", "#ff5a3c"),
        ...trim("chrome", "Whip"),
      }),
      ...action({
        strobe: range("Strobe every", 1.5, 0, 5, 0.25, "s"),
        sway: range("Sway", 0.12, 0, 0.5, 0.02, "rad"),
        ...spout("none", ["sparks", "embers"]),
      }),
    },
    build: (c) =>
      group([
        part(cyl(0.04, 0.06, 0.06), DARK, { at: [0, 0.03, 0] }),
        joint(
          "whip",
          [
            part(cyl(0.008, 0.014, c.length, 10), metal(c), {
              at: [0, c.length / 2, 0],
            }),
            named(
              "tip",
              part(ball(c.bead), glow(c.tip, 3.4), { at: [0, c.length, 0] }),
            ),
            ...vent(c, c.tip, { at: [0, c.length, 0], rot: [-HALF, 0, 0] }),
          ],
          { at: [0, 0.06, 0] },
        ),
      ]),
    tick: (p, { t, signal }) => {
      const flash = pulse(t + p.phase, p.cfg.strobe, 0.12);
      p.joints.whip[0].rotateZ(
        Math.sin(t * 3.3 + p.phase) * p.cfg.sway * (1 + signal.drive * 1.5),
      );
      p.refs.tip.scale.setScalar(1 + flash * 0.9);
      flow(p, (p.cfg.strobe ? flash * 3 : 0.6) * signal.power);
    },
  },
  {
    id: "arm",
    name: "Servo arm",
    group: "D",
    plug: "arm",
    ports: tip("elbow:0", [0, -1, 0]),
    mount: "hang",
    fit: { from: [1, 0, 0], aim: [0, 0.62, 0] },
    params: {
      ...shape({
        length: range("Length", 1.05, 0.5, 2.2, 0.05, "m"),
        girth: range("Girth", 0.12, 0.07, 0.3, 0.01, "m"),
        split: range("Elbow at", 0.46, 0.3, 0.7, 0.02, "×"),
        bend: range("Elbow bend", 16, 0, 110, 2, "°"),
      }),
      ...surface({ ...coat("#e4dcc8", "gloss", LIMB), ...trim() }),
    },
    build: (c) => {
      const g = c.girth;
      const [upper, lower] = [c.length * c.split, c.length * (1 - c.split)];
      return group([
        part(cyl(g * 0.95, g * 0.95, g * 0.5), DARK, {
          at: [g * 0.25, 0, 0],
          rot: [0, 0, HALF],
        }),
        joint(
          "shoulder",
          [
            part(ball(g * 1.15), metal(c)),
            part(box(g * 1.7, upper, g * 1.7, g * 0.5), shell(c), {
              at: [0, -upper / 2 - g * 0.5, 0],
            }),
            joint(
              "elbow",
              [
                part(cyl(g, g, g * 2.1), metal(c), { rot: [0, 0, HALF] }),
                part(cyl(g * 0.82, g * 0.62, lower), shell(c), {
                  at: [0, -lower / 2 - g * 0.4, 0],
                }),
                part(cyl(g * 0.95, g * 0.95, g * 0.35), DARK, {
                  at: [0, -lower - g * 0.5, 0],
                }),
              ],
              { at: [0, -upper - g * 1.1, 0], rot: [-rad(c.bend), 0, 0] },
            ),
          ],
          { at: [g * 1.5, 0, 0] },
        ),
      ]);
    },
  },
  {
    id: "claw",
    name: "Gripper",
    group: "D",
    plug: "tool",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        fingers: range("Fingers", 3, 2, 5, 1),
        reach: range("Reach", 0.22, 0.12, 0.5, 0.01, "m"),
        splay: range("Splay", 22, 0, 60, 2, "°"),
        palm: range("Palm", 0.1, 0.06, 0.2, 0.01, "m"),
      }),
      ...surface({
        ...coat("#aeb4ba", "steel", LIMB),
        ...trim(),
        arc: paint("Arc colour", "#8fd0ff"),
      }),
      ...action({
        ...spout("none", ["sparks", "flame", "ion"]),
        power: range("Arc power", 0.6, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) =>
      group([
        part(cyl(c.palm, c.palm, 0.07), DARK, { at: [0, 0.035, 0] }),
        ...vent(c, c.arc, { at: [0, 0.09, 0], rot: [-HALF, 0, 0] }),
        ...turns(c.fingers).map((turn) =>
          joint(
            "finger",
            [
              part(box(0.04, c.reach * 0.6, 0.055, 0.012), shell(c), {
                at: [0, c.reach * 0.3, 0],
              }),
              part(box(0.034, c.reach * 0.5, 0.05, 0.012), shell(c), {
                at: [-c.reach * 0.1, c.reach * 0.78, 0],
                rot: [0, 0, 0.5],
              }),
              part(cyl(0.026, 0.026, 0.064, 14), metal(c), {
                rot: [HALF, 0, 0],
              }),
            ],
            {
              at: [
                Math.cos(turn) * c.palm * 0.7,
                0.08,
                Math.sin(turn) * c.palm * 0.7,
              ],
              rot: [0, -turn, -rad(c.splay)],
            },
          ),
        ),
      ]),
    tick: (p, { signal }) => flow(p, p.cfg.power * signal.power),
  },
  {
    id: "leg",
    name: "Piston leg",
    group: "D",
    plug: "leg",
    mount: "hang",
    fit: { from: [0, -1, 0], aim: [0.5, 0, 0] },
    params: {
      ...shape({
        length: range("Length", 1.1, 0.4, 2.4, 0.05, "m"),
        girth: range("Girth", 0.14, 0.08, 0.3, 0.01, "m"),
        split: range("Knee at", 0.45, 0.3, 0.7, 0.02, "×"),
        foot: range("Foot", 0.3, 0.15, 0.6, 0.01, "m"),
      }),
      ...surface({
        ...coat("#e4dcc8", "gloss", LIMB),
        ...trim(),
        sole: made("Sole", "rubber", TYRE),
      }),
    },
    build: (c) => {
      const g = c.girth;
      const [thigh, shin] = [c.length * c.split, c.length * (1 - c.split)];
      return joint("hip", [
        part(ball(g * 1.1), metal(c), { at: [0, -g * 0.3, 0] }),
        part(cyl(g, g * 0.85, thigh), shell(c), {
          at: [0, -thigh / 2 - g * 0.6, 0],
        }),
        joint(
          "knee",
          [
            part(cyl(g * 0.95, g * 0.95, g * 2.2), metal(c), {
              rot: [0, 0, HALF],
            }),
            part(cyl(g * 0.4, g * 0.4, shin, 24), CHROME, {
              at: [0, -shin / 2, 0],
            }),
            part(cyl(g * 0.82, g * 0.9, shin * 0.55), shell(c), {
              at: [0, -shin * 0.36, 0],
            }),
            part(box(c.foot * 0.75, g * 0.7, c.foot * 1.35, 0.04), shell(c), {
              at: [0, -shin - g * 0.05, c.foot * 0.22],
            }),
            part(
              box(c.foot * 0.8, 0.05, c.foot * 1.4, 0.02),
              spec(c.sole, "#17191c"),
              { at: [0, -shin - g * 0.42, c.foot * 0.22] },
            ),
          ],
          { at: [0, -thigh - g * 1.1, 0] },
        ),
      ]);
    },
  },
  {
    id: "wheel",
    name: "Road wheel",
    group: "E",
    plug: "wheel",
    mount: "normal",
    level: true,
    fit: { from: [1, 0, 0], aim: [0, -0.75, 0] },
    params: {
      ...shape({
        radius: range("Radius", 0.4, 0.15, 1, 0.05, "m"),
        width: range("Width", 0.22, 0.08, 0.6, 0.02, "m"),
        lugs: range("Lugs", 5, 3, 8, 1),
      }),
      ...surface({
        ...coat("#e0a021", "gloss", CASING),
        tyre: made("Tyre", "rubber", TYRE),
        ...trim(),
      }),
      ...action({ speed: range("Drive speed", 1, 0, 3, 0.1, "×") }),
    },
    build: (c) => {
      const { radius: r, width: w } = c;
      const tyre = [
        [r * 0.6, -w / 2],
        [r * 0.93, -w / 2],
        [r, -w * 0.32],
        [r * 0.96, -w * 0.2],
        [r, -w * 0.08],
        [r, w * 0.08],
        [r * 0.96, w * 0.2],
        [r, w * 0.32],
        [r * 0.93, w / 2],
        [r * 0.6, w / 2],
      ];
      return group([
        part(cyl(r * 0.16, r * 0.16, 0.08, 20), metal(c), { at: [0, 0.04, 0] }),
        joint(
          "spin",
          [
            part(lathe(tyre), spec(c.tyre, "#17191c")),
            part(cyl(r * 0.62, r * 0.62, w * 0.86), shell(c)),
            part(cyl(r * 0.2, r * 0.24, 0.04, 24), metal(c), {
              at: [0, w * 0.45, 0],
            }),
            ...turns(c.lugs).map((a) =>
              part(cyl(r * 0.05, r * 0.05, 0.03, 6), metal(c), {
                at: [Math.cos(a) * r * 0.4, w * 0.44, Math.sin(a) * r * 0.4],
              }),
            ),
          ],
          { at: [0, 0.07 + w / 2, 0] },
        ),
      ]);
    },
    tick: (p, { t, signal }) => {
      const spin = p.joints.spin[0];
      spin.rotateY(t * 5 * p.cfg.speed * signal.drive * spin.userData.roll);
    },
  },
  {
    id: "thruster",
    name: "Thruster",
    group: "E",
    plug: "thruster",
    mount: "normal",
    fit: { from: [0, 0, -1], aim: [0, -0.2, 0] },
    params: {
      ...shape({ bell: range("Bell", 1, 0.6, 1.8, 0.05, "×") }),
      ...surface({
        ...coat("#3a3f46", "satin", HOT),
        ...trim("steel", "Nozzle"),
        flame: paint("Exhaust colour", "#59c7ff"),
      }),
      ...action({
        ...spout("flame", ["flame", "fire", "ion", "smoke", "steam", "sparks"]),
        thrust: range("Idle thrust", 0.35, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) => {
      const b = c.bell;
      return group([
        part(cyl(0.16, 0.2, 0.06), shell(c), { at: [0, 0.03, 0] }),
        part(ball(0.12), metal(c), { at: [0, 0.13, 0] }),
        part(
          lathe([
            [0.08, 0.16],
            [0.1, 0.24],
            [0.2 * b, 0.52],
            [0.215 * b, 0.56],
            [0.19 * b, 0.53],
            [0.08, 0.27],
            [0, 0.25],
          ]),
          metal(c),
        ),
        named(
          "core",
          part(cyl(0.07, 0.07, 0.02, 24), glow(c.flame, 4), {
            at: [0, 0.27, 0],
          }),
        ),
        ...vent(c, c.flame, { at: [0, 0.32, 0], rot: [-HALF, 0, 0] }),
      ]);
    },
    tick: (p, { signal }) => {
      const burn = p.cfg.thrust + signal.boost * 1.6;
      flow(p, burn * signal.power);
      p.refs.core.scale.setScalar(0.6 + burn * 0.5);
    },
  },
  {
    id: "vent",
    name: "Louvre plate",
    group: "F",
    plug: "fitting",
    mount: "normal",
    fit: { from: [0, 0, 1], aim: [0, -0.55, 0] },
    params: {
      ...shape({
        width: range("Width", 0.5, 0.2, 1.2, 0.02, "m"),
        height: range("Height", 0.32, 0.12, 0.9, 0.02, "m"),
        slots: range("Slots", 4, 1, 8, 1),
      }),
      ...surface({ ...coat("#8b9096", "satin", BODY), ...trim() }),
      ...action({
        ...spout("none", ["steam", "smoke", "embers", "sparks"]),
        puff: range("Output", 0.5, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) => {
      const { width: w, height: h, slots } = c;
      const pitch = (h * 0.8) / slots;
      const plate = cut(
        box(w, 0.05, h, 0.012),
        Array.from({ length: slots }, (_, i) => [
          box(w * 0.74, 0.2, pitch * 0.5, 0.008),
          [0, 0, (i - (slots - 1) / 2) * pitch],
        ]),
      );
      return group([
        part(plate, shell(c), { at: [0, 0.025, 0] }),
        part(box(w * 0.9, 0.012, h * 0.9, 0.004), DARK, { at: [0, 0.008, 0] }),
        ...[-1, 1].flatMap((x) =>
          [-1, 1].map((z) =>
            part(cyl(0.014, 0.014, 0.016, 10), metal(c), {
              at: [x * w * 0.44, 0.052, z * h * 0.42],
            }),
          ),
        ),
        ...vent(c, "#ff8a3c", { at: [0, 0.06, 0], rot: [-HALF, 0, 0] }),
      ]);
    },
    tick: (p, { signal }) =>
      flow(p, p.cfg.puff * (0.5 + signal.drive + signal.boost) * signal.power),
  },
  {
    id: "tank",
    name: "Pressure tank",
    group: "F",
    plug: "fitting",
    mount: "normal",
    fit: { from: [0, 0, -1], aim: [0, 0.35, 0] },
    params: {
      ...shape({
        length: range("Length", 0.6, 0.2, 1.6, 0.05, "m"),
        radius: range("Radius", 0.15, 0.08, 0.4, 0.01, "m"),
      }),
      ...surface({
        ...coat("#c8321e", "gloss", BODY),
        ...trim("chrome", "Valve"),
        gauge: paint("Gauge lamp", "#9dff8a"),
      }),
      ...action({
        ...spout("none", ["steam", "smoke", "fire"]),
        leak: range("Valve output", 0.4, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) => {
      const { length: l, radius: r } = c;
      return group([
        part(new THREE.CapsuleGeometry(r, l, 10, 32), shell(c), {
          at: [0, r + 0.03, 0],
          rot: [HALF, 0, 0],
        }),
        ...[-1, 1].map((z) =>
          part(ring(r + 0.004, 0.018), DARK, {
            at: [0, r + 0.03, z * l * 0.3],
          }),
        ),
        ...[-1, 1].map((z) =>
          part(box(r * 0.7, 0.06, 0.05, 0.01), DARK, {
            at: [0, 0.03, z * l * 0.3],
          }),
        ),
        part(cyl(0.025, 0.035, 0.08, 16), metal(c), {
          at: [0, r + 0.03, l / 2 + r + 0.03],
          rot: [HALF, 0, 0],
        }),
        part(cyl(0.035, 0.035, 0.012, 20), glow(c.gauge, 2.2), {
          at: [0, r * 2 + 0.034, 0],
        }),
        ...vent(c, "#ff8a3c", { at: [0, r + 0.03, l / 2 + r + 0.08] }),
      ]);
    },
    tick: (p, { signal }) => flow(p, p.cfg.leak * signal.power),
  },
  {
    id: "disc",
    name: "Disc chassis",
    group: "A",
    plug: "body",
    ports: HULL,
    mount: "upright",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        radius: range("Radius", 0.8, 0.4, 1.4, 0.05, "m"),
        height: range("Height", 0.34, 0.2, 0.8, 0.02, "m"),
        arc: range("Light bar", 0.8, 0.2, 6.2, 0.1, "rad"),
      }),
      ...surface({
        ...coat("#e4dcc8"),
        ...trim(),
        lamp: paint("Light bar lamp", "#9dff8a"),
      }),
    },
    build: (c) => {
      const { radius: r, height: h } = c;
      return group([
        part(
          lathe([
            [0, -h / 2],
            [r * 0.88, -h / 2],
            [r * 0.96, -h * 0.4],
            [r * 0.96, h * 0.08],
            [0, h * 0.08],
          ]),
          DARK,
        ),
        part(
          lathe([
            [r * 0.5, h * 0.06],
            [r * 0.93, h * 0.06],
            [r * 0.93, h * 0.2],
            [r * 0.86, h * 0.4],
            [r * 0.6, h / 2],
            [0, h / 2],
          ]),
          shell(c),
        ),
        part(ring(r * 0.97, h * 0.1), RUBBER, {
          at: [0, -h * 0.2, 0],
          rot: [HALF, 0, 0],
        }),
        part(
          new THREE.TorusGeometry(r * 0.945, h * 0.07, 10, 48, c.arc),
          glow(c.lamp, 2.4),
          { at: [0, h * 0.2, 0], rot: [HALF, 0, HALF - c.arc / 2] },
        ),
        part(cyl(r * 0.3, r * 0.32, 0.03), metal(c), {
          at: [0, h / 2 + 0.01, 0],
        }),
        part(cyl(r * 0.12, r * 0.12, 0.02, 24), DARK, {
          at: [0, h / 2 + 0.03, 0],
        }),
      ]);
    },
  },
  {
    id: "frame",
    name: "Frame chassis",
    group: "A",
    plug: "body",
    ports: HULL,
    mount: "upright",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        width: range("Width", 1.2, 0.6, 2.4, 0.05, "m"),
        height: range("Height", 0.9, 0.4, 2.2, 0.05, "m"),
        depth: range("Depth", 1, 0.5, 2.4, 0.05, "m"),
        tube: range("Tube", 0.04, 0.03, 0.08, 0.01, "m"),
        core: range("Core", 0.5, 0.2, 0.8, 0.05, "×"),
      }),
      ...surface({
        ...coat("#e0a021", "satin"),
        ...trim(),
        lamp: paint("Core lamp", "#7fe0ff"),
      }),
    },
    build: (c) => {
      const { width: w, height: h, depth: d, tube: t, core: k } = c;
      const [x, y, z] = [w / 2, h / 2, d / 2];
      const ends = [-1, 1];
      const bar = (length, at, rot) =>
        part(cyl(t, t, length, 14), shell(c), { at, rot });
      return group([
        ...ends.flatMap((i) =>
          ends.flatMap((j) => [
            bar(h, [i * x, 0, j * z]),
            bar(w, [0, i * y, j * z], [0, 0, HALF]),
            bar(d, [i * x, j * y, 0], [HALF, 0, 0]),
            ...ends.map((n) =>
              part(knob(t * 1.6), metal(c), { at: [i * x, j * y, n * z] }),
            ),
          ]),
        ),
        ...ends.map((i) =>
          part(box(w * 0.9, 0.04, d * 0.9, 0.015), DARK, { at: [0, i * y, 0] }),
        ),
        ...ends.flatMap((i) => [
          part(box(0.03, h * 0.4, d * 0.72, 0.012), DARK, {
            at: [i * (x + t), h * 0.22, 0],
          }),
          part(box(0.03, h * 0.3, d * 0.72, 0.012), DARK, {
            at: [i * (x + t), -h * 0.37, 0],
          }),
        ]),
        part(box(w * k, h * (k + 0.06), d * (k + 0.06), 0.05), metal(c)),
        part(box(w * k * 0.6, h * 0.06, 0.02, 0.008), glow(c.lamp, 2.4), {
          at: [0, h * 0.14, (d * (k + 0.06)) / 2 + 0.004],
        }),
      ]);
    },
  },
  {
    id: "segmented",
    name: "Segmented chassis",
    group: "A",
    plug: "body",
    // The collar sits on the leading segment, so a head rides the front and sways with the spine.
    ports: [{ ...COLLAR, aim: [0, 0, 0.8] }, ...ZONES],
    mount: "upright",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        segments: range("Segments", 4, 2, 7, 1),
        length: range("Length", 2.2, 1, 4.4, 0.1, "m"),
        girth: range("Girth", 0.34, 0.2, 0.7, 0.02, "m"),
      }),
      ...surface({ ...coat("#2b4f9e"), ...trim() }),
      ...action({ sway: range("Sway when driven", 0.14, 0, 0.4, 0.02, "rad") }),
    },
    build: (c) => {
      const { segments: n, girth: g } = c;
      const l = c.length / n;
      const [fore, aft] = [Math.ceil((n - 1) / 2), Math.floor((n - 1) / 2)];
      const hull = (z) => [
        part(box(g * 2, g * 1.7, l * 0.8, g * 0.5), shell(c), {
          at: [0, 0, z],
        }),
        part(box(g * 0.9, 0.04, l * 0.5, 0.015), metal(c), {
          at: [0, g * 0.85, z],
        }),
        ...[-1, 1].map((x) =>
          part(cyl(g * 0.16, g * 0.16, 0.04, 16), metal(c), {
            at: [x * g, 0, z],
            rot: [0, 0, HALF],
          }),
        ),
      ];
      const cap = (dir, z) =>
        part(ball(g * 0.8, HALF), DARK, {
          at: [0, 0, z],
          rot: [dir * HALF, 0, 0],
          scale: [1.05, 0.6, 0.9],
        });
      const chain = (left, dir, z) =>
        joint(
          "spine",
          [
            part(cyl(g * 0.6, g * 0.6, l * 0.3, 24), DARK, {
              rot: [HALF, 0, 0],
            }),
            ...hull((dir * l) / 2),
            left > 1 ? chain(left - 1, dir, dir * l) : cap(dir, dir * l * 0.9),
          ],
          { at: [0, 0, z] },
        );
      return group(
        [
          ...hull(0),
          fore ? chain(fore, 1, l / 2) : cap(1, l * 0.4),
          aft ? chain(aft, -1, -l / 2) : cap(-1, -l * 0.4),
        ],
        { at: [0, 0, ((aft - fore) * l) / 2] },
      );
    },
    tick: (p, { t, signal }) =>
      p.joints.spine.forEach((j, i) =>
        j.rotateY(Math.sin(t * 5.5 + i * 1.2) * p.cfg.sway * signal.drive),
      ),
  },
  {
    id: "visor",
    name: "Visor head",
    group: "B",
    plug: "head",
    ports: HEAD,
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        radius: range("Head", 0.34, 0.2, 0.6, 0.01, "m"),
        stretch: range("Stretch", 1.1, 0.8, 1.5, 0.05, "×"),
      }),
      ...surface({
        scan: paint("Scanner lamp", "#ff5a3c"),
        ...coat("#e4dcc8", "gloss", CASING),
        ...trim(),
      }),
      ...action({ sweep: range("Sweep rate", 1, 0, 4, 0.25, "Hz") }),
    },
    build: (c) => {
      const r = c.radius;
      const y = 0.16 + r * c.stretch;
      return joint("neck", [
        part(cyl(0.12, 0.16, 0.08), metal(c), { at: [0, 0.04, 0] }),
        part(cyl(0.09, 0.09, 0.12, 24), DARK, { at: [0, 0.12, 0] }),
        part(ball(r), shell(c), { at: [0, y, 0], scale: [1, c.stretch, 1] }),
        part(
          new THREE.SphereGeometry(r * 1.015, 40, 8, HALF - 1.5, 3, 1.18, 0.46),
          DARK,
          { at: [0, y, 0], scale: [1, c.stretch, 1] },
        ),
        named(
          "scan",
          group(
            [
              part(box(r * 0.3, 0.036, 0.02, 0.01), glow(c.scan, 3.4), {
                at: [0, 0, r * 1.005],
              }),
            ],
            { at: [0, y + r * c.stretch * 0.16, 0] },
          ),
        ),
        ...[-1, 1].map((x) =>
          part(cyl(r * 0.22, r * 0.22, 0.05, 24), metal(c), {
            at: [x * r, y - 0.02, 0],
            rot: [0, 0, HALF],
          }),
        ),
      ]);
    },
    tick: (p, { t }) => {
      p.refs.scan.rotation.y =
        Math.sin((t + p.phase) * p.cfg.sweep * Math.PI) * 0.9;
    },
  },
  {
    id: "binocular",
    name: "Binocular head",
    group: "B",
    plug: "head",
    ports: HEAD,
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        neck: range("Neck", 0.3, 0.1, 0.9, 0.02, "m"),
        spread: range("Eye spacing", 0.36, 0.26, 0.7, 0.02, "m"),
        barrel: range("Barrel", 0.3, 0.16, 0.6, 0.02, "m"),
        tilt: range("Tilt", 8, -30, 40, 2, "°"),
      }),
      ...surface({
        lens: paint("Lens lamp", "#7fe0ff"),
        ...coat("#e0a021", "gloss", CASING),
        ...trim(),
      }),
      ...action({ blink: range("Blink every", 5, 0, 10, 0.5, "s") }),
    },
    build: (c) => {
      const l = c.barrel;
      const front = 0.02 + l / 2;
      return joint("neck", [
        part(cyl(0.1, 0.13, 0.06), DARK, { at: [0, 0.03, 0] }),
        part(cyl(0.035, 0.045, c.neck, 20), CHROME, {
          at: [0, 0.06 + c.neck / 2, 0],
        }),
        part(cyl(0.06, 0.065, c.neck * 0.45, 24), metal(c), {
          at: [0, 0.06 + c.neck * 0.225, 0],
        }),
        group(
          [
            part(cyl(0.05, 0.05, c.spread, 20), metal(c), {
              rot: [0, 0, HALF],
            }),
            part(box(0.1, 0.1, 0.1, 0.03), DARK),
            ...[-1, 1].map((x, i) =>
              group(
                [
                  part(cyl(0.11, 0.1, l, 32), shell(c), {
                    at: [0, 0, 0.02],
                    rot: [HALF, 0, 0],
                  }),
                  part(cyl(0.125, 0.125, 0.06, 32), DARK, {
                    at: [0, 0, front - 0.01],
                    rot: [HALF, 0, 0],
                  }),
                  named(
                    `lens${i}`,
                    part(cyl(0.095, 0.095, 0.012, 32), glow(c.lens, 2.8), {
                      at: [0, 0, front + 0.016],
                      rot: [HALF, 0, 0],
                    }),
                  ),
                  part(ball(0.095, HALF), glass("#e8f6ff"), {
                    at: [0, 0, front + 0.02],
                    rot: [HALF, 0, 0],
                    scale: [1, 0.35, 1],
                  }),
                  part(box(0.27, 0.02, l * 0.8, 0.008), shell(c), {
                    at: [0, 0.13, front - l * 0.4 + 0.03],
                    rot: [0.14, 0, 0],
                  }),
                ],
                { at: [(x * c.spread) / 2, 0, 0] },
              ),
            ),
          ],
          { at: [0, 0.16 + c.neck, 0], rot: [rad(c.tilt), 0, 0] },
        ),
      ]);
    },
    tick: (p, { t }) =>
      [0, 1].forEach((i) => {
        p.refs[`lens${i}`].scale.z = 1 - pulse(t + p.phase, p.cfg.blink) * 0.92;
      }),
  },
  {
    id: "hound",
    name: "Hound head",
    group: "B",
    plug: "head",
    ports: HEAD,
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        snout: range("Snout", 0.34, 0.15, 0.6, 0.01, "m"),
        ears: range("Ears", 0.26, 0.08, 0.5, 0.01, "m"),
        jaw: range("Jaw", 8, 0, 40, 2, "°"),
      }),
      ...surface({
        eyes: paint("Eye lamp", "#7fe0ff"),
        ...coat("#e4dcc8", "gloss", CASING),
        ...trim(),
        nose: made("Nose", "rubber", TYRE),
      }),
      ...action({ twitch: range("Ear twitch every", 3, 0, 10, 0.5, "s") }),
    },
    build: (c) => {
      const s = c.snout;
      return joint("neck", [
        part(cyl(0.13, 0.16, 0.08), metal(c), { at: [0, 0.04, 0] }),
        part(cyl(0.1, 0.11, 0.1, 24), DARK, { at: [0, 0.12, 0] }),
        part(box(0.46, 0.38, 0.44, 0.15), shell(c), { at: [0, 0.34, 0.02] }),
        part(box(0.38, 0.12, 0.08, 0.035), DARK, { at: [0, 0.4, 0.21] }),
        ...[-1, 1].map((x) =>
          part(cyl(0.036, 0.036, 0.012, 20), glow(c.eyes, 3), {
            at: [x * 0.1, 0.4, 0.252],
            rot: [HALF, 0, 0],
          }),
        ),
        part(box(0.25, 0.15, s, 0.055), shell(c), {
          at: [0, 0.29, 0.2 + s / 2],
        }),
        part(box(0.11, 0.07, 0.05, 0.022), spec(c.nose, "#17191c"), {
          at: [0, 0.33, 0.2 + s],
        }),
        joint(
          "jaw",
          [
            part(box(0.21, 0.06, s * 0.92, 0.025), DARK, {
              at: [0, -0.03, s * 0.46],
            }),
          ],
          { at: [0, 0.215, 0.2], rot: [rad(c.jaw), 0, 0] },
        ),
        ...[-1, 1].map((x) =>
          joint(
            "ear",
            [
              part(cyl(0.012, 0.085, c.ears, 4), shell(c), {
                at: [0, c.ears / 2, 0],
                scale: [1, 1, 0.4],
              }),
            ],
            { at: [x * 0.17, 0.5, -0.08], rot: [-0.18, 0, -x * 0.3] },
          ),
        ),
      ]);
    },
    tick: (p, { t, signal }) => {
      const flick = pulse(t + p.phase, p.cfg.twitch, 0.2) * 0.4;
      p.joints.ear.forEach((j, i) => j.rotateZ(i ? -flick : flick));
      p.joints.jaw[0].rotateX(Math.abs(Math.sin(t * 7)) * 0.18 * signal.drive);
    },
  },
  {
    id: "lidar",
    name: "Lidar turret",
    group: "C",
    plug: "sensor",
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0, 0, 0.5] },
    params: {
      ...shape({
        mast: range("Mast", 0.08, 0.02, 0.6, 0.02, "m"),
        drum: range("Drum", 0.13, 0.08, 0.3, 0.01, "m"),
      }),
      ...surface({
        beam: paint("Beam", "#ff5a3c"),
        ...coat("#3a3f46", "satin", CASING),
        ...trim(),
      }),
      ...action({ rate: range("Spin rate", 1, 0, 4, 0.25, "Hz") }),
    },
    build: (c) => {
      const d = c.drum;
      return group([
        part(cyl(d * 0.92, d * 1.08, 0.04), DARK, { at: [0, 0.02, 0] }),
        part(cyl(0.045, 0.055, c.mast, 20), metal(c), {
          at: [0, 0.04 + c.mast / 2, 0],
        }),
        joint(
          "turret",
          [
            part(cyl(d, d, 0.12, 48), shell(c), { at: [0, 0.06, 0] }),
            part(cyl(d * 1.023, d * 1.023, 0.05, 48), DARK, {
              at: [0, 0.062, 0],
            }),
            part(box(d * 0.54, 0.034, 0.02, 0.006), glow(c.beam, 3.4), {
              at: [0, 0.062, d * 0.977],
            }),
            part(cyl(0.024, 0.024, 0.014, 16), CHROME, {
              at: [0, 0.062, -d],
              rot: [HALF, 0, 0],
            }),
            part(cyl(d * 0.77, d * 0.96, 0.02, 48), metal(c), {
              at: [0, 0.13, 0],
            }),
          ],
          { at: [0, 0.04 + c.mast, 0] },
        ),
      ]);
    },
    tick: (p, { dt, signal }) =>
      p.joints.turret[0].rotateY(
        wind(p, dt * p.cfg.rate * Math.PI * 2 * signal.power),
      ),
  },
  {
    id: "dish",
    name: "Dish antenna",
    group: "C",
    plug: "sensor",
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [-0.5, 0, -0.4] },
    params: {
      ...shape({
        span: range("Span", 0.32, 0.15, 0.8, 0.01, "m"),
        tilt: range("Elevation", 40, 0, 90, 5, "°"),
      }),
      ...surface({
        ...coat("#e4dcc8", "gloss", CASING),
        ...trim(),
        lamp: paint("Feed lamp", "#9dff8a"),
      }),
      ...action({ sweep: range("Sweep", 6, 0, 30, 1, "rpm") }),
    },
    build: (c) => {
      const s = c.span;
      const radii = Array.from({ length: 9 }, (_, i) => (i / 8) * s);
      const bowl = (r) => s * 0.3 * (r / s) ** 2;
      const focus = s * 0.75;
      return group([
        part(cyl(0.07, 0.1, 0.06), DARK, { at: [0, 0.03, 0] }),
        joint(
          "pan",
          [
            part(cyl(0.035, 0.045, s * 0.95, 16), metal(c), {
              at: [0, s * 0.475, 0],
            }),
            part(knob(0.06), metal(c), { at: [0, s * 0.95, 0] }),
            group(
              [
                part(
                  lathe([
                    ...radii.map((r) => [r, bowl(r)]),
                    ...[...radii].reverse().map((r) => [r, bowl(r) + 0.014]),
                  ]),
                  shell(c),
                ),
                part(cyl(0.012, 0.012, focus, 10), CHROME, {
                  at: [0, focus / 2, 0],
                }),
                named(
                  "feed",
                  part(knob(0.032), glow(c.lamp, 3), { at: [0, focus, 0] }),
                ),
              ],
              { at: [0, s * 0.95, 0], rot: [rad(90 - c.tilt), 0, 0] },
            ),
          ],
          { at: [0, 0.06, 0] },
        ),
      ]);
    },
    tick: (p, { t, dt, signal }) => {
      p.joints.pan[0].rotateY(wind(p, dt * p.cfg.sweep * 0.105 * signal.power));
      p.refs.feed.scale.setScalar(1 + pulse(t + p.phase, 1, 0.1) * 0.8);
    },
  },
  {
    id: "feelers",
    name: "Feelers",
    group: "C",
    plug: "sensor",
    mount: "normal",
    fit: { from: [0, 0, 1], aim: [0, 0.7, 0] },
    params: {
      ...shape({
        length: range("Length", 0.6, 0.2, 1.4, 0.05, "m"),
        spread: range("Spread", 30, 5, 80, 5, "°"),
        curl: range("Curl", 0.5, 0, 1, 0.05, "×"),
        tip: range("Bead", 0.03, 0.01, 0.08, 0.01, "m"),
      }),
      ...surface({
        bead: paint("Bead colour", "#c8321e"),
        ...trim("chrome", "Wire"),
      }),
      ...action({ twitch: range("Twitch every", 2.5, 0, 8, 0.5, "s") }),
    },
    build: (c) => {
      const { length: l, curl: k } = c;
      const line = [
        [0, 0, 0],
        [0, l * 0.35, 0],
        [0, l * 0.68, k * l * 0.12],
        [0, l * (0.9 - k * 0.08), k * l * 0.34],
        [0, l * (1 - k * 0.3), k * l * 0.62],
      ];
      return group([
        part(box(0.2, 0.05, 0.1, 0.02), DARK, { at: [0, 0.025, 0] }),
        ...[-1, 1].map((x) =>
          joint(
            "feeler",
            [
              part(cyl(0.026, 0.034, 0.05, 16), STEEL, { at: [0, 0.02, 0] }),
              part(tube(line, 0.009), metal(c)),
              part(knob(c.tip), spec("gloss", c.bead), { at: line[4] }),
            ],
            { at: [x * 0.06, 0.04, 0], rot: [0, 0, -x * rad(c.spread)] },
          ),
        ),
      ]);
    },
    tick: (p, { t }) =>
      p.joints.feeler.forEach((j, i) =>
        j.rotateX(
          Math.sin(t * 2.1 + p.phase + i * 1.7) * 0.06 +
            pulse(t + p.phase + i * 0.4, p.cfg.twitch, 0.16) * 0.35,
        ),
      ),
  },
  {
    id: "tentacle",
    name: "Tentacle",
    group: "D",
    plug: "tendril",
    ports: tip("coil:6", [0, -1, 0], "tip"),
    mount: "hang",
    fit: { from: [1, 0, 0], aim: [0, 0.3, 0] },
    params: {
      ...shape({
        length: range("Length", 1.3, 0.5, 2.8, 0.05, "m"),
        girth: range("Girth", 0.11, 0.05, 0.25, 0.01, "m"),
        taper: range("Taper", 0.68, 0.2, 0.9, 0.02, "×"),
        curl: range("Curl", 40, -90, 180, 5, "°"),
      }),
      ...surface({
        ...coat("#2c7a6c", "rubber", SOFT),
        knuckle: paint("Joints", "#24282d"),
        ...trim(),
      }),
      ...action({ writhe: range("Writhe", 0.06, 0, 0.3, 0.01, "rad") }),
    },
    build: (c) => {
      const [n, g] = [8, c.girth];
      const l = c.length / n;
      const girth = (i) => g * (1 - (i / n) * c.taper);
      const link = (i) =>
        joint(
          i ? "coil" : "shoulder",
          [
            part(
              knob(girth(i) * 1.12),
              i ? spec("satin", c.knuckle) : metal(c),
            ),
            part(cyl(girth(i), girth(i + 1), l, 24), shell(c), {
              at: [0, -l / 2, 0],
            }),
            i < n - 1
              ? link(i + 1)
              : part(knob(girth(n)), shell(c), { at: [0, -l, 0] }),
          ],
          {
            at: i ? [0, -l, 0] : [g * 1.4, 0, 0],
            rot: [i ? -rad(c.curl) / (n - 1) : 0, 0, 0],
          },
        );
      return group([
        part(cyl(g * 0.95, g * 0.95, g * 0.5), DARK, {
          at: [g * 0.25, 0, 0],
          rot: [0, 0, HALF],
        }),
        link(0),
      ]);
    },
    tick: (p, { t }) =>
      p.joints.coil.forEach((j, i) => {
        j.rotateX(Math.sin(t * 1.8 + p.phase - i * 0.7) * p.cfg.writhe);
        j.rotateZ(Math.cos(t * 1.3 + p.phase - i * 0.6) * p.cfg.writhe * 0.6);
      }),
  },
  {
    id: "spider",
    name: "Spider leg",
    group: "D",
    plug: "strut",
    mount: "hang",
    fit: { from: [1, 0, 0], aim: [0, -0.3, 0] },
    params: {
      ...shape({
        reach: range("Reach", 0.7, 0.3, 1.6, 0.05, "m"),
        drop: range("Drop", 1, 0.3, 2.2, 0.05, "m"),
        girth: range("Girth", 0.08, 0.04, 0.2, 0.01, "m"),
        arch: range("Arch", 35, 0, 70, 5, "°"),
      }),
      ...surface({
        ...coat("#e0a021", "gloss", LIMB),
        ...trim(),
        sole: made("Foot", "rubber", TYRE),
      }),
    },
    // The knee is turned so that its X axis runs fore and aft: the walk's knee bend then lifts the foot outward.
    build: (c) => {
      const { reach, drop, girth: g } = c;
      return group([
        part(cyl(g * 1.2, g * 1.2, g * 0.6), DARK, {
          at: [g * 0.3, 0, 0],
          rot: [0, 0, HALF],
        }),
        joint(
          "hip",
          [
            part(knob(g * 1.35), metal(c)),
            group(
              [
                part(box(reach, g * 1.5, g * 1.5, g * 0.5), shell(c), {
                  at: [reach / 2, 0, 0],
                }),
                part(cyl(g * 0.3, g * 0.3, reach * 0.7, 12), CHROME, {
                  at: [reach * 0.5, g * 1.05, 0],
                  rot: [0, 0, HALF],
                }),
                joint(
                  "knee",
                  [
                    group(
                      [
                        part(cyl(g * 1.15, g * 1.15, g * 2.1, 24), metal(c), {
                          rot: [HALF, 0, 0],
                        }),
                        group(
                          [
                            part(cyl(g * 0.8, g * 0.28, drop, 20), shell(c), {
                              at: [0, -drop / 2, 0],
                            }),
                            part(knob(g * 0.45), spec(c.sole, "#17191c"), {
                              at: [0, -drop, 0],
                            }),
                          ],
                          { rot: [0, 0, rad(12 - c.arch)] },
                        ),
                      ],
                      { rot: [0, HALF, 0] },
                    ),
                  ],
                  { at: [reach, 0, 0], rot: [0, -HALF, 0] },
                ),
              ],
              { rot: [0, 0, rad(c.arch)] },
            ),
          ],
          { at: [g * 1.3, 0, 0] },
        ),
      ]);
    },
  },
  {
    id: "boom",
    name: "Boom arm",
    group: "D",
    plug: "boom",
    ports: tip("wrist:0", [0, 0, 1]),
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0.55, 0, 0.2] },
    params: {
      ...shape({
        reach: range("Reach", 0.9, 0.4, 2, 0.05, "m"),
        raise: range("Raise", 35, 0, 90, 5, "°"),
        extend: range("Extend", 0.4, 0, 1, 0.05, "×"),
      }),
      ...surface({ ...coat("#e0a021", "gloss", LIMB), ...trim() }),
      ...action({ pan: range("Idle pan", 0.2, 0, 1, 0.05, "rad") }),
    },
    build: (c) => {
      const [outer, rod] = [c.reach * 0.6, c.reach * 0.7];
      const end = outer - 0.1 + c.reach * (0.1 + c.extend * 0.5);
      return group([
        part(cyl(0.2, 0.24, 0.1), DARK, { at: [0, 0.05, 0] }),
        joint(
          "turret",
          [
            part(cyl(0.17, 0.19, 0.16), shell(c), { at: [0, 0.08, 0] }),
            ...[-1, 1].map((x) =>
              part(box(0.04, 0.24, 0.18, 0.015), metal(c), {
                at: [x * 0.13, 0.26, 0],
              }),
            ),
            joint(
              "elbow",
              [
                part(cyl(0.1, 0.1, 0.3, 24), metal(c), { rot: [0, 0, HALF] }),
                part(box(0.18, 0.18, outer, 0.04), shell(c), {
                  at: [0, 0, outer / 2 - 0.1],
                }),
                part(box(0.2, 0.2, 0.16, 0.03), DARK, { at: [0, 0, -0.17] }),
                part(cyl(0.06, 0.06, rod, 20), CHROME, {
                  at: [0, 0, end - rod / 2],
                  rot: [HALF, 0, 0],
                }),
                joint(
                  "wrist",
                  [
                    part(knob(0.085), metal(c)),
                    part(cyl(0.075, 0.075, 0.05, 24), DARK, {
                      at: [0, 0, 0.07],
                      rot: [HALF, 0, 0],
                    }),
                  ],
                  { at: [0, 0, end] },
                ),
              ],
              { at: [0, 0.3, 0], rot: [-rad(c.raise), 0, 0] },
            ),
          ],
          { at: [0, 0.1, 0] },
        ),
      ]);
    },
    tick: (p, { t }) =>
      p.joints.turret[0].rotateY(Math.sin(t * 0.6 + p.phase) * p.cfg.pan),
  },
  {
    id: "track",
    name: "Crawler track",
    group: "E",
    plug: "wheel",
    mount: "normal",
    level: true,
    fit: { from: [1, 0, 0], aim: [0, -0.7, 0] },
    params: {
      ...shape({
        length: range("Length", 1.2, 0.5, 2.6, 0.05, "m"),
        radius: range("Radius", 0.22, 0.1, 0.5, 0.01, "m"),
        width: range("Width", 0.26, 0.1, 0.6, 0.02, "m"),
      }),
      ...surface({
        ...coat("#e0a021", "gloss", CASING),
        belt: made("Belt", "rubber", TYRE),
        ...trim("steel", "Grousers"),
      }),
      ...action({ speed: range("Drive speed", 1, 0, 3, 0.1, "×") }),
    },
    build: (c) => {
      const { r, a, total, at } = lap(c);
      const w = c.width;
      const band = r * 0.16;
      const [hub, mid] = [r - band, 0.06 + w / 2];
      const idler = hub * 0.38;
      const loop = stadium(r, a);
      loop.holes.push(stadium(hub, a));
      const count = Math.max(8, Math.round(total / 0.12));
      const gaps = Math.max(1, Math.round((a * 2) / (hub * 1.3)));
      const rollers = Array.from(
        { length: gaps - 1 },
        (_, i) => ((i + 1) / gaps - 0.5) * a * 2,
      );
      return group([
        part(cyl(r * 0.3, r * 0.3, 0.07, 20), STEEL, { at: [0, 0.035, 0] }),
        part(
          new THREE.ExtrudeGeometry(loop, {
            depth: w,
            bevelEnabled: false,
            curveSegments: 16,
          }),
          spec(c.belt, "#17191c"),
          { at: [0, 0.06 + w, 0], rot: [HALF, 0, 0] },
        ),
        named(
          "belt",
          group(
            Array.from({ length: count }, (_, i) => {
              const [x, z, yaw] = at((i / count) * total);
              return part(box(band * 1.3, w * 1.04, 0.05, 0.012), metal(c), {
                at: [x, mid, z],
                rot: [0, yaw, 0],
              });
            }),
          ),
        ),
        part(box(hub * 0.9, w * 0.5, a * 2, 0.03), DARK, { at: [0, mid, 0] }),
        ...rollers.flatMap((z) =>
          [-1, 1].map((x) =>
            part(cyl(idler, idler, w * 0.7, 20), metal(c), {
              at: [x * (hub - idler), mid, z],
            }),
          ),
        ),
        ...[-1, 1].map((z) =>
          joint(
            "spin",
            [
              part(cyl(hub, hub, w * 0.8, 32), shell(c)),
              part(cyl(hub * 0.36, hub * 0.4, w * 0.9, 20), metal(c)),
              ...turns(5).map((t) =>
                part(cyl(hub * 0.08, hub * 0.08, w * 0.86, 6), metal(c), {
                  at: [Math.cos(t) * hub * 0.66, 0, Math.sin(t) * hub * 0.66],
                }),
              ),
            ],
            { at: [0, mid, z * a] },
          ),
        ),
      ]);
    },
    tick: (p, { t, signal }) => {
      const turn =
        t * 5 * p.cfg.speed * signal.drive * p.joints.spin[0].userData.roll;
      if (!turn) return;
      const { r, total, at } = lap(p.cfg);
      p.joints.spin.forEach((j) => j.rotateY(turn));
      p.refs.belt.children.forEach((m, i, all) => {
        const [x, z, yaw] = at((i / all.length) * total - turn * r);
        m.position.setX(x).setZ(z);
        m.rotation.y = yaw;
      });
    },
  },
  {
    id: "rotor",
    name: "Rotor",
    group: "E",
    plug: "rotor",
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [0.7, 0, 0] },
    params: {
      ...shape({
        span: range("Span", 0.5, 0.2, 1.2, 0.05, "m"),
        blades: range("Blades", 3, 2, 6, 1),
        mast: range("Mast", 0.12, 0.04, 0.8, 0.02, "m"),
        guard: pick("Guard", "ring", [
          ["ring", "Ring guard"],
          ["none", "Open"],
        ]),
      }),
      ...surface({ ...coat("#3a3f46", "satin", BLADE), ...trim() }),
      ...action({ idle: range("Idle spin", 0.3, 0, 1, 0.05, "×") }),
    },
    build: (c) => {
      const { span: s, mast: m } = c;
      const top = 0.05 + m;
      const stay = Math.hypot(s * 1.05, 0.08);
      return group([
        part(cyl(0.07, 0.1, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(0.03, 0.04, m, 16), metal(c), { at: [0, 0.05 + m / 2, 0] }),
        part(cyl(0.07, 0.06, 0.1, 24), shell(c), { at: [0, top + 0.03, 0] }),
        ...(c.guard === "ring"
          ? [
              part(ring(s * 1.05, 0.014), metal(c), {
                at: [0, top + 0.11, 0],
                rot: [HALF, 0, 0],
              }),
              ...turns(3).map((t) =>
                group(
                  [
                    part(cyl(0.01, 0.01, stay, 8), metal(c), {
                      at: [stay / 2, 0, 0],
                      rot: [0, 0, HALF],
                    }),
                  ],
                  {
                    at: [0, top + 0.03, 0],
                    rot: [0, t, Math.atan2(0.08, s * 1.05)],
                  },
                ),
              ),
            ]
          : []),
        joint(
          "spin",
          [
            part(cyl(0.02, 0.05, 0.07, 20), CHROME, { at: [0, 0.035, 0] }),
            ...turns(c.blades).map((t) =>
              group(
                [
                  part(box(s * 0.92, 0.012, s * 0.15, 0.005), shell(c), {
                    at: [s * 0.5, 0.03, 0],
                    rot: [0.2, 0, 0],
                  }),
                ],
                { rot: [0, t, 0] },
              ),
            ),
          ],
          { at: [0, top + 0.08, 0] },
        ),
      ]);
    },
    tick: (p, { dt, signal }) =>
      p.joints.spin[0].rotateY(
        wind(p, dt * (p.cfg.idle * 14 + signal.boost * 34) * signal.power),
      ),
  },
  {
    id: "roller",
    name: "Ball drive",
    group: "E",
    plug: "ball",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({ radius: range("Radius", 0.45, 0.15, 1, 0.05, "m") }),
      ...surface({
        ...coat("#e4dcc8", "gloss", BODY),
        accent: paint("Accent", "#e0a021", "material"),
        ...trim("steel", "Cradle"),
      }),
      ...action({ speed: range("Drive speed", 1, 0, 3, 0.1, "×") }),
    },
    build: (c) => {
      const r = c.radius;
      const faces = [
        [
          [0, 1, 0],
          [0, 0, 0],
        ],
        [
          [0, -1, 0],
          [0, 0, 0],
        ],
        [
          [1, 0, 0],
          [0, 0, HALF],
        ],
        [
          [-1, 0, 0],
          [0, 0, HALF],
        ],
        [
          [0, 0, 1],
          [HALF, 0, 0],
        ],
        [
          [0, 0, -1],
          [HALF, 0, 0],
        ],
      ];
      return group([
        part(cyl(r * 0.5, r * 0.6, 0.06), DARK, { at: [0, 0.03, 0] }),
        part(
          lathe([
            [r * 0.5, 0.05],
            [r * 0.86, 0.06 + r * 0.12],
            [r * 0.88, 0.06 + r * 0.4],
            [r * 0.84, 0.06 + r * 0.4],
            [r * 0.82, 0.06 + r * 0.14],
            [r * 0.5, 0.09],
          ]),
          metal(c),
        ),
        joint(
          "spin",
          [
            part(ball(r), shell(c)),
            ...faces.map(([d, rot]) =>
              part(
                cyl(r * 0.4, r * 0.4, 0.02, 32),
                shell(c, "material", "accent"),
                { at: d.map((n) => n * r * 0.925), rot },
              ),
            ),
          ],
          { at: [0, 0.08 + r, 0] },
        ),
      ]);
    },
    tick: (p, { t, signal }) =>
      p.joints.spin[0].rotateX(-t * 4 * p.cfg.speed * signal.drive),
  },
  {
    id: "key",
    name: "Wind-up key",
    group: "F",
    plug: "fitting",
    mount: "normal",
    fit: { from: [0, 0, -1], aim: [0, 0.1, 0] },
    params: {
      ...shape({
        span: range("Span", 0.3, 0.15, 0.7, 0.01, "m"),
        stem: range("Stem", 0.2, 0.08, 0.6, 0.02, "m"),
      }),
      ...surface({
        ...coat("#e0a021", "brass", [
          "brass",
          "steel",
          "chrome",
          "copper",
          "anodised",
          "gloss",
          "plastic",
        ]),
        ...trim("steel", "Stem"),
      }),
      ...action({ speed: range("Turn rate", 1, 0, 4, 0.25, "×") }),
    },
    build: (c) => {
      const { span: s, stem } = c;
      return group([
        part(cyl(0.06, 0.075, 0.03, 24), DARK, { at: [0, 0.015, 0] }),
        joint(
          "spin",
          [
            part(cyl(0.022, 0.022, stem, 16), metal(c), {
              at: [0, stem / 2, 0],
            }),
            part(knob(0.04), shell(c), { at: [0, stem, 0] }),
            ...[-1, 1].map((x) =>
              part(ring(s * 0.24, 0.022), shell(c), {
                at: [x * s * 0.27, stem + s * 0.2, 0],
              }),
            ),
          ],
          { at: [0, 0.03, 0] },
        ),
      ]);
    },
    tick: (p, { dt, signal }) =>
      p.joints.spin[0].rotateY(
        wind(p, dt * p.cfg.speed * (0.8 + signal.drive * 3) * signal.power),
      ),
  },
  {
    id: "solar",
    name: "Solar wing",
    group: "F",
    plug: "wing",
    mount: "normal",
    fit: { from: [1, 0, 0], aim: [0, 0.5, -0.5] },
    params: {
      ...shape({
        length: range("Length", 0.9, 0.3, 2, 0.05, "m"),
        width: range("Width", 0.4, 0.2, 1, 0.05, "m"),
        fold: range("Fold", 0, 0, 90, 5, "°"),
      }),
      ...surface({
        ...coat("#aeb4ba", "anodised", [
          "anodised",
          "steel",
          "carbon",
          "plastic",
          "satin",
          "matte",
        ]),
        cells: paint("Cells", "#2b4f9e"),
        ...trim(),
      }),
    },
    build: (c) => {
      const { length: l, width: w } = c;
      const [cols, rows] = [
        Math.max(1, Math.round(w / 0.2)),
        Math.max(1, Math.round(l / 0.2)),
      ];
      const [cw, ch] = [(w - 0.04) / cols, (l - 0.04) / rows];
      return group([
        part(cyl(0.05, 0.065, 0.04, 20), DARK, { at: [0, 0.02, 0] }),
        part(cyl(0.022, 0.022, 0.12, 12), metal(c), { at: [0, 0.1, 0] }),
        joint(
          "hinge",
          [
            part(cyl(0.03, 0.03, w * 0.5, 16), metal(c), { rot: [0, 0, HALF] }),
            part(box(w, l, 0.025, 0.008), shell(c), {
              at: [0, l / 2 + 0.03, 0],
            }),
            ...Array.from({ length: cols * rows }, (_, i) =>
              part(
                new THREE.BoxGeometry(cw - 0.012, ch - 0.012, 0.01),
                spec("ceramic", c.cells),
                {
                  at: [
                    ((i % cols) + 0.5) * cw - (w - 0.04) / 2,
                    (Math.floor(i / cols) + 0.5) * ch + 0.05,
                    0.014,
                  ],
                },
              ),
            ),
          ],
          { at: [0, 0.16, 0], rot: [-rad(c.fold), 0, 0] },
        ),
      ]);
    },
  },
  {
    id: "stack",
    name: "Smokestack",
    group: "F",
    plug: "fitting",
    mount: "normal",
    fit: { from: [0, 1, 0], aim: [-0.55, 0, -0.45] },
    params: {
      ...shape({
        height: range("Height", 0.5, 0.2, 1.4, 0.05, "m"),
        bore: range("Bore", 0.09, 0.05, 0.2, 0.01, "m"),
      }),
      ...surface({
        ...coat("#3a3f46", "matte", HOT),
        ...trim("steel", "Cap"),
        ember: paint("Fire colour", "#ff8a3c"),
      }),
      ...action({
        ...spout("steam", ["steam", "smoke", "fire", "embers", "sparks"]),
        steam: range("Output", 0.5, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) => {
      const { height: h, bore: b } = c;
      return group([
        part(cyl(b * 1.5, b * 1.8, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(b, b * 1.15, h), shell(c), { at: [0, 0.05 + h / 2, 0] }),
        part(ring(b * 1.1, 0.014), metal(c), {
          at: [0, 0.05 + h * 0.3, 0],
          rot: [HALF, 0, 0],
        }),
        part(
          lathe([
            [b * 0.98, 0],
            [b * 1.5, 0.07],
            [b * 1.55, 0.1],
            [b * 1.3, 0.1],
            [b * 0.9, 0.02],
          ]),
          metal(c),
          { at: [0, 0.05 + h, 0] },
        ),
        part(cyl(b * 0.9, b * 0.9, 0.01, 24), spec("matte", "#0b0b0c"), {
          at: [0, 0.07 + h, 0],
        }),
        ...vent(c, c.ember, { at: [0, 0.15 + h, 0], rot: [-HALF, 0, 0] }),
      ]);
    },
    tick: (p, { signal }) =>
      flow(p, p.cfg.steam * (0.5 + signal.drive + signal.boost) * signal.power),
  },
  {
    id: "hover",
    name: "Hover pad",
    group: "E",
    plug: "ball",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        radius: range("Radius", 0.45, 0.2, 1, 0.05, "m"),
        drop: range("Drop", 0.12, 0.04, 0.6, 0.02, "m"),
      }),
      ...surface({
        ...coat("#e4dcc8", "ceramic", BODY),
        ...trim("chrome"),
        lamp: paint("Lift ring", "#59c7ff"),
      }),
      ...action({
        ...spout("ion", ["ion", "flame", "steam", "embers"]),
        lift: range("Idle lift", 0.4, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) => {
      const { radius: r, drop: d } = c;
      return group([
        part(cyl(r * 0.3, r * 0.36, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(r * 0.16, r * 0.2, d, 20), metal(c), {
          at: [0, 0.05 + d / 2, 0],
        }),
        part(
          lathe([
            [0, 0],
            [r * 0.5, 0.01],
            [r * 0.9, 0.07],
            [r, 0.14],
            [r * 0.94, 0.17],
            [r * 0.82, 0.12],
            [r * 0.4, 0.07],
            [0, 0.06],
          ]),
          shell(c),
          { at: [0, 0.04 + d, 0] },
        ),
        named(
          "ring",
          part(ring(r * 0.86, 0.022), glow(c.lamp, 3.2), {
            at: [0, 0.2 + d, 0],
            rot: [HALF, 0, 0],
          }),
        ),
        part(cyl(r * 0.2, r * 0.26, 0.05, 24), metal(c), {
          at: [0, 0.12 + d, 0],
        }),
        ...vent(c, c.lamp, { at: [0, 0.16 + d, 0], rot: [-HALF, 0, 0] }),
      ]);
    },
    tick: (p, { t, signal }) => {
      const lift = p.cfg.lift + signal.boost * 1.2 + signal.drive * 0.3;
      flow(p, lift * signal.power);
      p.refs.ring.scale.setScalar(
        1 + Math.sin(t * 6 + p.phase) * 0.012 * (1 + lift),
      );
    },
  },
  {
    id: "wing",
    name: "Jet wing",
    group: "F",
    plug: "wing",
    mount: "aim",
    fit: { from: [1, 0, 0], aim: [0, 0.3, 0] },
    params: {
      ...shape({
        span: range("Span", 1.2, 0.3, 2.6, 0.05, "m"),
        chord: range("Chord", 0.6, 0.2, 1.4, 0.05, "m"),
        taper: range("Taper", 0.45, 0.1, 1, 0.05, "×"),
        sweep: range("Sweep", 28, -20, 60, 2, "°"),
      }),
      ...surface({
        ...coat("#e4dcc8", "gloss", BLADE),
        ...trim(),
        lamp: paint("Tip lamp", "#ff5a3c"),
      }),
    },
    // Drawn flat as chord by span, then stood up so the span runs along +Y and the chord along Z.
    build: (c) => {
      const { span: s, chord: k } = c;
      const back = s * Math.tan(rad(c.sweep));
      const tipChord = k * c.taper;
      const plan = new THREE.Shape();
      plan.moveTo(-k / 2, 0);
      plan.lineTo(k / 2, 0);
      plan.lineTo(back + tipChord / 2, s);
      plan.lineTo(back - tipChord / 2, s);
      plan.closePath();
      const skin = new THREE.ExtrudeGeometry(plan, {
        depth: 0.03,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2,
      });
      return group([
        part(box(0.1, 0.07, k * 0.8, 0.02), DARK, { at: [0, 0.035, 0] }),
        group(
          [
            part(skin, shell(c), { at: [0, 0, -0.015] }),
            part(box(k * 0.5, s * 0.02, 0.07, 0.006), DARK, {
              at: [k * 0.2 + back * 0.4, s * 0.4, 0],
            }),
            part(box(tipChord * 0.8, 0.03, 0.075, 0.01), metal(c), {
              at: [back, s, 0],
            }),
            part(knob(0.03), glow(c.lamp, 3), {
              at: [back - tipChord / 2, s, 0],
            }),
          ],
          { at: [0, 0.05, 0], rot: [0, HALF, 0] },
        ),
      ]);
    },
  },
  {
    id: "cannon",
    name: "Cannon",
    group: "G",
    plug: "weapon",
    mount: "aim",
    fit: { from: [0, 1, 0], aim: [0.6, 0, 0] },
    params: {
      ...shape({
        length: range("Barrel", 0.7, 0.2, 1.8, 0.05, "m"),
        bore: range("Bore", 0.07, 0.03, 0.18, 0.01, "m"),
        barrels: range("Barrels", 1, 1, 3, 1),
        raise: range("Elevation", 0, -30, 80, 2, "°"),
      }),
      ...surface({
        ...coat("#3a3f46", "satin", CASING),
        ...trim(),
        flash: paint("Muzzle", "#ffb347"),
      }),
      ...action({
        ...spout("none", ["flame", "fire", "ion", "sparks", "smoke"]),
        power: range("Rate of fire", 0.5, 0, 1, 0.05, "×"),
      }),
    },
    build: (c) => {
      const { length: l, bore: b, barrels: n } = c;
      const row = Array.from(
        { length: n },
        (_, i) => (i - (n - 1) / 2) * b * 2.6,
      );
      const end = b * 2.2 + l;
      return group([
        part(cyl(b * 1.8, b * 2.2, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(b, b * 1.1, b * 1.6, 20), metal(c), {
          at: [0, 0.05 + b * 0.8, 0],
        }),
        joint(
          "pitch",
          [
            part(box(b * 2.6 * n + b * 0.8, b * 3, b * 4.4, b * 0.7), shell(c)),
            part(box(b * 2.6 * n + b * 0.2, b * 0.5, b * 2.6, b * 0.2), DARK, {
              at: [0, b * 1.6, -b * 0.3],
            }),
            ...row.flatMap((x) => [
              part(cyl(b, b * 1.12, l, 24), metal(c), {
                at: [x, 0, b * 2.2 + l / 2],
                rot: [HALF, 0, 0],
              }),
              part(cyl(b * 1.4, b * 1.4, l * 0.3, 24), shell(c), {
                at: [x, 0, b * 2.2 + l * 0.2],
                rot: [HALF, 0, 0],
              }),
              part(cyl(b * 1.3, b * 1.45, b * 1.6, 24), DARK, {
                at: [x, 0, end - b * 0.8],
                rot: [HALF, 0, 0],
              }),
              part(cyl(b * 0.72, b * 0.72, 0.012, 20), glow(c.flash, 2.6), {
                at: [x, 0, end + 0.004],
                rot: [HALF, 0, 0],
              }),
            ]),
            ...vent(c, c.flash, { at: [0, 0, end + 0.04] }),
          ],
          { at: [0, 0.05 + b * 3, 0], rot: [-rad(c.raise), 0, 0] },
        ),
      ]);
    },
    tick: (p, { t, signal }) =>
      flow(
        p,
        p.cfg.power * (0.4 + pulse(t + p.phase, 0.5, 0.2) * 1.6) * signal.power,
      ),
  },
  {
    id: "pod",
    name: "Missile pod",
    group: "G",
    plug: "weapon",
    mount: "aim",
    fit: { from: [0, 1, 0], aim: [-0.6, 0, -0.2] },
    params: {
      ...shape({
        cols: range("Across", 3, 1, 5, 1),
        rows: range("Up", 2, 1, 4, 1),
        cell: range("Tube", 0.09, 0.05, 0.2, 0.01, "m"),
        depth: range("Depth", 0.45, 0.2, 1, 0.05, "m"),
        raise: range("Elevation", 10, -20, 80, 2, "°"),
      }),
      ...surface({
        ...coat("#3a3f46", "satin", CASING),
        ...trim(),
        tips: paint("Warheads", "#c8321e"),
      }),
    },
    build: (c) => {
      const { cols, rows, cell: k, depth: d } = c;
      const [w, h] = [cols * k * 1.3 + k * 0.5, rows * k * 1.3 + k * 0.5];
      const tubes = Array.from({ length: cols * rows }, (_, i) => [
        ((i % cols) - (cols - 1) / 2) * k * 1.3,
        (Math.floor(i / cols) - (rows - 1) / 2) * k * 1.3,
      ]);
      return group([
        part(cyl(k * 1.2, k * 1.5, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(k * 0.7, k * 0.8, k, 20), metal(c), {
          at: [0, 0.05 + k / 2, 0],
        }),
        joint(
          "pitch",
          [
            part(box(w, h, d, k * 0.3), shell(c)),
            part(box(w * 1.04, h * 0.2, d * 0.3, 0.01), DARK, {
              at: [0, 0, -d * 0.2],
            }),
            ...tubes.flatMap(([x, y]) => [
              part(cyl(k * 0.5, k * 0.5, 0.02, 20), DARK, {
                at: [x, y, d / 2 + 0.002],
                rot: [HALF, 0, 0],
              }),
              part(ball(k * 0.36, HALF), spec("gloss", c.tips), {
                at: [x, y, d / 2 + 0.006],
                rot: [HALF, 0, 0],
              }),
            ]),
            ...[-1, 1].flatMap((x) =>
              [-1, 1].map((y) =>
                part(cyl(0.014, 0.014, 0.014, 8), metal(c), {
                  at: [x * (w / 2 - 0.03), y * (h / 2 - 0.03), d / 2 + 0.004],
                  rot: [HALF, 0, 0],
                }),
              ),
            ),
          ],
          { at: [0, 0.05 + k + h / 2, 0], rot: [-rad(c.raise), 0, 0] },
        ),
      ]);
    },
  },
  {
    id: "drill",
    name: "Drill",
    group: "G",
    plug: "tool",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        length: range("Length", 0.5, 0.2, 1.4, 0.05, "m"),
        radius: range("Radius", 0.14, 0.05, 0.4, 0.01, "m"),
        turns: range("Flutes", 3, 1, 6, 1),
      }),
      ...surface({ ...coat("#e0a021", "gloss", LIMB), ...trim() }),
      ...action({ speed: range("Spin", 1, 0, 4, 0.25, "×") }),
    },
    build: (c) => {
      const { length: l, radius: r } = c;
      const flute = Array.from({ length: 49 }, (_, i) => i / 48).map((k) => [
        Math.cos(k * c.turns * Math.PI * 2) * r * (1 - k) * 1.01,
        k * l,
        Math.sin(k * c.turns * Math.PI * 2) * r * (1 - k) * 1.01,
      ]);
      return group([
        part(cyl(r * 0.9, r * 0.9, 0.05), DARK, { at: [0, 0.025, 0] }),
        part(cyl(r * 1.15, r * 1.05, r * 1.2, 32), shell(c), {
          at: [0, 0.05 + r * 0.6, 0],
        }),
        part(ring(r * 1.1, 0.016), metal(c), {
          at: [0, 0.05 + r * 1.2, 0],
          rot: [HALF, 0, 0],
        }),
        joint(
          "spin",
          [
            part(cyl(0.006, r, l, 32), metal(c), { at: [0, l / 2, 0] }),
            part(tube(flute, Math.max(0.008, r * 0.09)), DARK),
          ],
          { at: [0, 0.05 + r * 1.2, 0] },
        ),
      ]);
    },
    tick: (p, { dt, signal }) =>
      p.joints.spin[0].rotateY(
        wind(p, dt * p.cfg.speed * (3 + signal.drive * 9) * signal.power),
      ),
  },
  {
    id: "blade",
    name: "Energy blade",
    group: "G",
    plug: "tool",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        length: range("Length", 1, 0.3, 2.4, 0.05, "m"),
        width: range("Width", 0.09, 0.03, 0.3, 0.01, "m"),
        guard: range("Guard", 0.22, 0.08, 0.6, 0.02, "m"),
      }),
      ...surface({
        beam: paint("Blade", "#59c7ff"),
        ...coat("#3a3f46", "anodised", CASING),
        ...trim("brass"),
      }),
      ...action({ hum: range("Flicker", 0.5, 0, 1, 0.05, "×") }),
    },
    build: (c) => {
      const { length: l, width: w } = c;
      const edge = new THREE.Shape();
      edge.moveTo(-w / 2, 0);
      edge.lineTo(w / 2, 0);
      edge.lineTo(w / 2, l - w);
      edge.lineTo(0, l);
      edge.lineTo(-w / 2, l - w);
      edge.closePath();
      return group([
        part(cyl(0.045, 0.05, 0.22, 20), shell(c), { at: [0, 0.11, 0] }),
        ...[0.05, 0.11, 0.17].map((y) =>
          part(ring(0.05, 0.008), DARK, { at: [0, y, 0], rot: [HALF, 0, 0] }),
        ),
        part(box(c.guard, 0.035, 0.07, 0.012), metal(c), { at: [0, 0.235, 0] }),
        named(
          "beam",
          group(
            [
              part(
                new THREE.ExtrudeGeometry(edge, {
                  depth: 0.012,
                  bevelEnabled: false,
                }),
                glow(c.beam, 3.6),
                { at: [0, 0, -0.006] },
              ),
              part(box(w * 0.22, l * 0.88, 0.02, 0.008), glow(c.beam, 5), {
                at: [0, l * 0.45, 0],
              }),
            ],
            { at: [0, 0.255, 0] },
          ),
        ),
      ]);
    },
    tick: (p, { t }) => {
      p.refs.beam.scale.x = 1 + Math.sin(t * 31 + p.phase) * 0.08 * p.cfg.hum;
    },
  },
  {
    id: "gauge",
    name: "Dial gauge",
    group: "F",
    plug: "fitting",
    mount: "normal",
    fit: { from: [0, 0, 1], aim: [0, -0.6, 0] },
    params: {
      ...shape({
        radius: range("Dial", 0.1, 0.05, 0.3, 0.01, "m"),
        ticks: range("Marks", 9, 3, 15, 1),
      }),
      ...surface({
        face: paint("Dial lamp", "#fff1c4"),
        needle: paint("Needle", "#c8321e"),
        ...trim("brass", "Bezel"),
      }),
      ...action({
        level: range("Reading", 0.6, 0, 1, 0.05, "×"),
        flutter: range("Flutter", 0.3, 0, 1, 0.05, "×"),
      }),
    },
    // On an upright face +Z points down, so the marks and the needle are drawn about -Z: the gap sits at the bottom
    // and the needle rests mid-sweep, pointing up. A higher reading turns it clockwise.
    build: (c) => {
      const r = c.radius;
      return group([
        part(cyl(r * 1.12, r * 1.2, 0.04, 40), metal(c), { at: [0, 0.02, 0] }),
        part(ring(r * 1.05, 0.014), metal(c), {
          at: [0, 0.044, 0],
          rot: [HALF, 0, 0],
        }),
        part(cyl(r, r, 0.012, 40), glow(c.face, 0.9), { at: [0, 0.036, 0] }),
        ...Array.from(
          { length: c.ticks },
          (_, i) => SWEEP * (i / (c.ticks - 1) - 0.5),
        ).map((a) =>
          part(box(r * 0.08, 0.008, r * 0.24, 0.002), DARK, {
            at: [-Math.sin(a) * r * 0.82, 0.044, -Math.cos(a) * r * 0.82],
            rot: [0, a, 0],
          }),
        ),
        joint(
          "needle",
          [
            part(
              box(r * 0.11, 0.012, r * 0.86, 0.004),
              spec("gloss", c.needle),
              { at: [0, 0, -r * 0.3] },
            ),
            part(knob(r * 0.13), metal(c)),
          ],
          { at: [0, 0.054, 0] },
        ),
        part(ball(r * 0.98, HALF), glass("#e8f6ff"), {
          at: [0, 0.04, 0],
          scale: [1, 0.22, 1],
        }),
      ]);
    },
    tick: (p, { t, signal }) => {
      const reading =
        Math.min(
          1,
          p.cfg.level * (0.85 + signal.drive * 0.25 + signal.boost * 0.4),
        ) * signal.power;
      const flutter =
        Math.sin(t * 9 + p.phase) *
        Math.sin(t * 2.3 + p.phase * 2) *
        0.04 *
        p.cfg.flutter *
        signal.power;
      p.joints.needle[0].rotateY(-SWEEP * (reading + flutter - 0.5));
    },
  },
  {
    id: "plate",
    name: "Armour plate",
    group: "F",
    plug: "fitting",
    mount: "normal",
    fit: { from: [0, 0, 1], aim: [0, 0.3, 0] },
    params: {
      ...shape({
        width: range("Width", 0.5, 0.15, 1.8, 0.05, "m"),
        height: range("Height", 0.4, 0.1, 1.6, 0.05, "m"),
        curve: range("Curve", 20, 0, 70, 5, "°"),
        point: range("Point", 0, 0, 1, 0.05, "×"),
        flare: range("Tilt", 0, -60, 60, 5, "°"),
        lift: range("Stand-off", 0.06, 0.02, 0.4, 0.01, "m"),
        band: range("Stripe width", 0, 0, 0.5, 0.05, "×"),
      }),
      ...surface({
        ...coat("#8b9096", "satin", BODY),
        stripe: paint("Stripe", "#e0a021"),
        ...trim(),
      }),
    },
    // Drawn flat in XZ: a centre panel and two wings that fold back toward the surface. On an upright face +Z is
    // down, so the point is the lower edge.
    build: (c) => {
      const { width: w, height: h, lift } = c;
      const [a, t] = [w * 0.3, 0.03];
      const [b, k, j] = [w / 2 - a, c.point * h * 0.4, h * 0.1];
      const slab = (points) => {
        const outline = new THREE.Shape();
        points.forEach(([x, z], i) => outline[i ? "lineTo" : "moveTo"](x, z));
        outline.closePath();
        return new THREE.ExtrudeGeometry(outline, {
          depth: t,
          bevelEnabled: true,
          bevelThickness: 0.006,
          bevelSize: 0.006,
          bevelSegments: 1,
        });
      };
      const flat = { rot: [HALF, 0, 0], at: [0, t, 0] };
      return group([
        part(box(a * 1.2, 0.03, h * 0.5, 0.01), DARK, { at: [0, 0.015, 0] }),
        ...[-1, 1].map((z) =>
          part(cyl(0.022, 0.028, lift, 12), metal(c), {
            at: [0, lift / 2, z * h * 0.18],
          }),
        ),
        group(
          [
            part(
              slab([
                [-a, -h / 2],
                [a, -h / 2],
                [a, h / 2 - k],
                [0, h / 2],
                [-a, h / 2 - k],
              ]),
              shell(c),
              flat,
            ),
            ...[-1, 1].map((x) =>
              group(
                [
                  part(
                    slab([
                      [0, -h / 2],
                      [x * b, -h / 2 + j],
                      [x * b, h / 2 - k - j],
                      [0, h / 2 - k],
                    ]),
                    shell(c),
                    flat,
                  ),
                ],
                { at: [x * a, 0, 0], rot: [0, 0, -x * rad(c.curve)] },
              ),
            ),
            ...(c.band
              ? [
                  part(
                    box(a * 2, 0.006, h * c.band, 0.002),
                    spec("gloss", c.stripe),
                    {
                      at: [
                        0,
                        t + 0.008,
                        -h * 0.5 + h * c.band * 0.5 + h * 0.12,
                      ],
                    },
                  ),
                ]
              : []),
            ...[-1, 1].flatMap((x) =>
              [-h / 2 + 0.05, h / 2 - k - 0.05].map((z) =>
                part(knob(0.016), metal(c), {
                  at: [x * a * 0.78, t + 0.008, z],
                }),
              ),
            ),
          ],
          { at: [0, lift, 0], rot: [0, 0, rad(c.flare)] },
        ),
      ]);
    },
  },
  {
    id: "fist",
    name: "Fist",
    group: "G",
    plug: "tool",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        span: range("Span", 0.3, 0.15, 0.8, 0.01, "m"),
        knuckles: range("Knuckles", 4, 2, 5, 1),
      }),
      ...surface({
        ...coat("#c8321e", "gloss", LIMB),
        ...trim("steel", "Knuckles"),
      }),
    },
    // Fingers curl over the front (+Z) of the block, with the thumb folded across them.
    build: (c) => {
      const { span: s, knuckles: n } = c;
      const row = Array.from(
        { length: n },
        (_, i) => ((i + 0.5) / n - 0.5) * s * 0.94,
      );
      const top = s * 1.02;
      return group([
        part(cyl(s * 0.34, s * 0.4, s * 0.24, 24), DARK, {
          at: [0, s * 0.12, 0],
        }),
        part(ring(s * 0.4, s * 0.035), metal(c), {
          at: [0, s * 0.24, 0],
          rot: [HALF, 0, 0],
        }),
        part(box(s, s * 0.72, s * 0.74, s * 0.14), shell(c), {
          at: [0, s * 0.6, 0],
        }),
        ...row.flatMap((x) => [
          part(box((s * 0.84) / n, s * 0.42, s * 0.5, s * 0.07), shell(c), {
            at: [x, top - s * 0.14, s * 0.2],
          }),
          part(knob(s * 0.085), metal(c), { at: [x, top + s * 0.02, s * 0.3] }),
        ]),
        part(box(s * 0.62, s * 0.2, s * 0.22, s * 0.07), shell(c), {
          at: [s * 0.1, s * 0.5, s * 0.42],
          rot: [0, 0, 0.12],
        }),
      ]);
    },
  },
  {
    id: "duster",
    name: "Feather duster",
    group: "G",
    plug: "tool",
    mount: "normal",
    fit: { from: [0, -1, 0], aim: [0, 0, 0] },
    params: {
      ...shape({
        handle: range("Handle", 0.16, 0.06, 0.6, 0.02, "m"),
        plume: range("Plume", 0.32, 0.15, 0.7, 0.01, "m"),
        feathers: range("Feathers", 14, 6, 24, 1),
      }),
      ...surface({
        fluff: paint("Feathers", "#c8321e"),
        ...coat("#e4dcc8", "plastic", LIMB),
        ...trim("chrome", "Ferrule"),
      }),
      ...action({ flick: range("Flutter", 0.5, 0, 1, 0.05, "×") }),
    },
    // Two rings of feathers: an upright inner ring and a wider outer one.
    build: (c) => {
      const { handle: h, plume: l, feathers: n } = c;
      const feather = (turn, lean, long) =>
        group(
          [
            group(
              [
                part(ball(0.5), spec("matte", c.fluff), {
                  at: [0, long / 2, 0],
                  scale: [long * 0.3, long, long * 0.07],
                }),
              ],
              { rot: [0, 0, -lean] },
            ),
          ],
          { rot: [0, turn, 0] },
        );
      return group([
        part(cyl(0.035, 0.045, h, 16), shell(c), { at: [0, h / 2, 0] }),
        part(cyl(0.05, 0.042, 0.05, 20), metal(c), { at: [0, h, 0] }),
        joint(
          "plume",
          [
            ...turns(Math.ceil(n / 2)).map((a) => feather(a, 0.16, l)),
            ...turns(Math.floor(n / 2)).map((a) =>
              feather(a + 0.4, 0.5, l * 0.82),
            ),
          ],
          { at: [0, h + 0.02, 0] },
        ),
      ]);
    },
    tick: (p, { t, signal }) => {
      const by = p.cfg.flick * (0.5 + signal.drive) * 0.12;
      p.joints.plume[0].rotateZ(Math.sin(t * 9 + p.phase) * by);
      p.joints.plume[0].rotateX(Math.cos(t * 7 + p.phase) * by);
    },
  },
].map((def, i, all) => ({
  ...def,
  ports: def.ports || [],
  params: { ...def.params, ...placing({ size: SIZE, turn: TURN }) },
  gate: `${def.group}${all.slice(0, i).filter((d) => d.group === def.group).length + 1}`,
}));

// The look: one studio product shot for every robot. scene: backdrop, floor, lights [colour, intensity, position]
// and environment. post: screen-space finishing. material(surface, material, textures) returns the THREE material
// that draws one surface.
export const LOOK = {
  scene: {
    backdrop: "#2a2d3a",
    floor: { color: "#23262f", roughness: 0.55 },
    plate: { color: "#3a3e4c", material: "satin" },
    envPower: 1,
    hemi: ["#dfe6ff", "#4a4f63", 0.3],
    key: ["#fff1e0", 2.4, [4, 7, 5]],
    rim: ["#ffb088", 0.8, [-5, 4, -4]],
  },
  post: { tone: "ACES_FILMIC", bloom: [0.35, 1.1], vignette: 0.4 },
  material: (s, m, tex) => {
    if (s.source) return s.source;
    if (s.material === "glow")
      return new THREE.MeshStandardMaterial({
        color: "#0b0c0e",
        roughness: 0.3,
        emissive: s.color,
        emissiveMap: s.map,
        emissiveIntensity: s.glow,
      });
    if (s.material === "glass")
      return new THREE.MeshPhysicalMaterial({
        color: s.color,
        roughness: 0.04,
        clearcoat: 1,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
    return new THREE.MeshPhysicalMaterial({
      color: s.color,
      metalness: m.metalness,
      roughness: m.roughness,
      clearcoat: m.clearcoat || 0,
      clearcoatRoughness: 0.1,
      map: (m.weave && weave()) || (m.stripes && stripes()) || null,
      normalMap: m.worn ? tex.scratches : null,
      normalScale: new THREE.Vector2(0.22, 0.22),
    });
  },
};

// Motions
// update(ctx) poses the rig for one frame. Joints start each frame at rest, so a motion only adds rotation.
// ctx: t (seconds since start), u (seconds into this cycle), k (0..1 through the cycle), robot, joints(role), signal, physics.
// Hinges: rotateX(+) swings a limb backward, rotateZ(+) lifts it outward. signal feeds part behaviours (drive, boost, power).
const each = (list, fn) => list.forEach((j, i) => fn(j.node, j, i));
const gait = (j) => (j.side > 0 ? 0 : Math.PI);

export const MOTIONS = [
  {
    id: "idle",
    name: "Idle",
    seconds: 4,
    loop: true,
    update: ({ t, robot, joints }) => {
      robot.position.y += Math.sin(t * 1.6) * 0.012;
      each(joints("neck"), (n, j, i) =>
        n.rotateY(Math.sin(t * 0.8 + i) * 0.16),
      );
      each(joints("shoulder"), (n, j) =>
        n.rotateX(Math.sin(t * 1.6 + gait(j)) * 0.05),
      );
    },
  },
  {
    id: "wave",
    name: "Wave",
    seconds: 3.2,
    loop: true,
    update: ({ t, u, seconds, robot, joints }) => {
      const lift = ease(Math.min(u, seconds - u) / 0.5);
      const arms = joints("shoulder");
      const arm = arms.find((j) => j.side > 0) || arms[0];
      if (!arm) {
        robot.rotation.z = Math.sin(t * 8) * 0.07 * lift;
        return;
      }
      arm.node.rotateZ(2.45 * lift);
      joints("elbow")
        .filter((j) => j.part === arm.part)
        .forEach((j) => j.node.rotateZ((0.45 + Math.sin(t * 9) * 0.45) * lift));
      each(joints("neck"), (n) => n.rotateZ(-0.14 * lift));
    },
  },
  {
    id: "walk",
    name: "Walk on the spot",
    seconds: (Math.PI * 2) / 5.5,
    loop: true,
    update: ({ t, robot, joints, signal }) => {
      const w = t * 5.5;
      Object.assign(signal, { drive: 1 });
      each(joints("hip"), (n, j) => n.rotateX(Math.sin(w + gait(j)) * 0.55));
      each(joints("knee"), (n, j) =>
        n.rotateX(Math.max(0, Math.cos(w + gait(j))) * 0.75),
      );
      each(joints("shoulder"), (n, j) =>
        n.rotateX(Math.sin(w + gait(j) + Math.PI) * 0.4),
      );
      robot.position.y += Math.abs(Math.cos(w)) * 0.04;
      robot.rotation.z = Math.sin(w) * 0.025;
    },
  },
  {
    id: "dance",
    name: "Dance",
    seconds: (Math.PI * 4) / 6.2,
    loop: true,
    update: ({ t, robot, joints }) => {
      const b = t * 6.2;
      robot.position.y += Math.abs(Math.sin(b)) * 0.1;
      robot.rotation.y = Math.sin(b / 2) * 0.45;
      each(joints("shoulder"), (n, j) =>
        n.rotateZ(1.3 + Math.sin(b + gait(j)) * 0.5),
      );
      each(joints("elbow"), (n, j) =>
        n.rotateX(-0.8 - Math.sin(b + gait(j)) * 0.4),
      );
      each(joints("hip"), (n, j) =>
        n.rotateX(-Math.max(0, Math.sin(b + gait(j))) * 0.35),
      );
      each(joints("knee"), (n, j) =>
        n.rotateX(Math.max(0, Math.sin(b + gait(j))) * 0.6),
      );
      each(joints("neck"), (n) => n.rotateZ(Math.sin(b) * 0.16));
      each(joints("finger"), (n) => n.rotateZ(0.2 + Math.sin(b * 2) * 0.2));
    },
  },
  {
    id: "scan",
    name: "Look around",
    seconds: 4,
    loop: true,
    update: ({ t, robot, joints }) => {
      const turn = Math.sin((t * Math.PI) / 2);
      const necks = joints("neck");
      if (!necks.length) Object.assign(robot.rotation, { y: turn * 0.6 });
      each(necks, (n) => n.rotateY(turn * 0.9));
    },
  },
  {
    id: "boot",
    name: "Power up",
    seconds: 3,
    loop: false,
    update: ({ t, k, robot, joints, signal }) => {
      const slump = 1 - ease((k - 0.25) / 0.6);
      Object.assign(signal, {
        power:
          k < 0.25 ? (Math.sin(t * 40) > 0.3 ? 0.5 : 0.04) : 1 - slump * 0.85,
      });
      robot.position.y -= slump * 0.05;
      each(joints("neck"), (n) => n.rotateX(slump * 0.6));
      each(joints("shoulder"), (n) => n.rotateX(-slump * 0.12));
      each(joints("finger"), (n) => n.rotateZ(slump * 0.35));
    },
  },
  {
    id: "hover",
    name: "Lift off",
    seconds: 5,
    loop: true,
    update: ({ t, k, robot, joints, signal }) => {
      const lift = ease(k / 0.25) * ease((1 - k) / 0.2);
      Object.assign(signal, { boost: lift });
      robot.position.y += lift * (1.1 + Math.sin(t * 3) * 0.04);
      robot.rotation.x = Math.sin(t * 1.7) * 0.03 * lift;
      each(joints("hip"), (n) => n.rotateX(-0.25 * lift));
      each(joints("knee"), (n) => n.rotateX(0.5 * lift));
      each(joints("shoulder"), (n) => n.rotateZ(0.45 * lift));
    },
  },
  {
    id: "collapse",
    name: "Fall apart",
    seconds: 5.6,
    loop: false,
    update: ({ u, physics }) =>
      u < 3.6 ? physics.scatter() : physics.gather((u - 3.6) / 1.7),
  },
  // Routines: a motion made of other motions, as [motion id, seconds] steps played in order.
  {
    id: "greeting",
    name: "Greeting",
    steps: [
      ["boot", 3],
      ["scan", 4],
      ["wave", 3.2],
      ["idle", 2],
    ],
  },
  {
    id: "patrol",
    name: "Patrol",
    steps: [
      ["walk", 4.57],
      ["scan", 4],
      ["walk", 3.43],
    ],
  },
  {
    id: "showtime",
    name: "Showtime",
    steps: [
      ["dance", 4.05],
      ["hover", 5],
      ["wave", 3.2],
    ],
  },
  {
    id: "crash",
    name: "Crash test",
    steps: [
      ["walk", 2.28],
      ["collapse", 5.6],
      ["boot", 3],
    ],
  },
];

// Library: finished robots to open as they are or build on. Same format as an exported file, except that a part
// is placed by `port` (a seat on its host) or `fit` (a ray onto its host) rather than stored coordinates, so
// each design stays valid when part shapes change.
const robot = (id, name, note, parts) => ({
  id,
  note,
  app: APP,
  version: VERSION,
  name,
  parts,
});
const on = (parent, from, aim, socket = "") => ({
  parent,
  fit: { from, aim, socket },
});
const seat = (parent, port) => ({ parent, port });
const sides = (fn) => [1, -1].flatMap((x) => fn(x, x > 0 ? "r" : "l"));
const round = (n, fn) =>
  Array.from({ length: n }, (_, i) => fn(((i + 0.5) / n) * Math.PI * 2, i));
const TOP = [0, 1, 0];
const UNDER = [0, -1, 0];
const FRONT = [0, 0, 1];
const REAR = [0, 0, -1];

export const LIBRARY = [
  robot(
    "biscuit",
    "Biscuit Mk II",
    "Humanoid. The friendly household robot of a thousand picture books.",
    (() => {
      const bone = { paint: "#e4dcc8", material: "gloss" };
      const marigold = { paint: "#e0a021", material: "gloss" };
      return [
        {
          id: "torso",
          type: "box",
          config: {
            width: 1.25,
            height: 1.05,
            depth: 0.82,
            corner: 0.15,
            paint: "#2c7a6c",
            trim: "chrome",
          },
        },
        {
          id: "head",
          type: "monitor",
          ...seat("torso", "collar"),
          config: {
            ...bone,
            width: 0.88,
            height: 0.66,
            depth: 0.6,
            trim: "chrome",
          },
        },
        {
          id: "aerial",
          type: "antenna",
          ...on("head", TOP, [0.55, 0, -0.3], "neck:0"),
          config: { length: 0.5, bead: 0.045, tip: "#e0a021", sway: 0.16 },
        },
        {
          id: "dial",
          type: "gauge",
          ...on("torso", FRONT, [0, -0.62, 0]),
          config: { radius: 0.14, trim: "brass" },
        },
        {
          id: "battery",
          type: "tank",
          ...on("torso", REAR, [0, 0.3, 0]),
          config: {
            ...marigold,
            length: 0.5,
            radius: 0.17,
            trim: "chrome",
            turn: 90,
          },
        },
        {
          id: "louvre",
          type: "vent",
          ...on("torso", REAR, [0, -0.5, 0]),
          config: {
            width: 0.6,
            height: 0.22,
            slots: 3,
            paint: "#24564d",
            material: "satin",
            trim: "chrome",
          },
        },
        {
          id: "jet",
          type: "thruster",
          ...on("torso", UNDER, [0, 0, -0.2]),
          config: { bell: 0.8, thrust: 0, material: "steel", size: 0.75 },
        },
        ...sides((x, s) => [
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("torso", [x, 0, 0], [0, 0.55, 0]),
            config: { ...bone, length: 0.95, girth: 0.14, bend: 18 },
          },
          {
            id: `claw-${s}`,
            type: "claw",
            ...seat(`arm-${s}`, "wrist"),
            config: {
              ...marigold,
              fingers: 3,
              reach: 0.2,
              splay: 26,
              palm: 0.11,
              size: 1.2,
            },
          },
          {
            id: `leg-${s}`,
            type: "leg",
            ...on("torso", UNDER, [x * 0.56, 0, 0]),
            config: { ...bone, length: 0.95, girth: 0.18, foot: 0.42 },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "sparky",
    "Sparky",
    "Tin toy. A wind-up robot from a 1950s shop window, all primary colours and square shoulders.",
    [
      {
        id: "body",
        type: "box",
        config: {
          width: 0.95,
          height: 1.05,
          depth: 0.66,
          corner: 0.04,
          paint: "#c8321e",
          trim: "brass",
        },
      },
      {
        id: "head",
        type: "monitor",
        ...seat("body", "collar"),
        config: {
          width: 0.66,
          height: 0.56,
          depth: 0.52,
          face: "stern",
          screen: "#ffd23c",
          paint: "#2b4f9e",
          trim: "brass",
          blink: 0,
        },
      },
      {
        id: "ears",
        type: "feelers",
        ...on("head", TOP, [0, 0, 0], "neck:0"),
        config: {
          length: 0.3,
          spread: 55,
          curl: 0,
          tip: 0.045,
          bead: "#c8321e",
          trim: "brass",
        },
      },
      {
        id: "key",
        type: "key",
        ...on("body", REAR, [0, 0.25, 0]),
        config: { span: 0.52, stem: 0.3, speed: 1.5 },
      },
      {
        id: "spring",
        type: "gauge",
        ...on("body", REAR, [0, -0.5, 0]),
        config: {
          radius: 0.12,
          ticks: 7,
          level: 0.7,
          flutter: 0.6,
          face: "#ffd23c",
        },
      },
      {
        id: "window",
        type: "vent",
        ...on("body", FRONT, [0, -0.6, 0]),
        config: {
          width: 0.52,
          height: 0.2,
          slots: 3,
          paint: "#e0a021",
          material: "gloss",
          trim: "brass",
          effect: "sparks",
          puff: 0.7,
        },
      },
      ...sides((x, s) => [
        {
          id: `arm-${s}`,
          type: "arm",
          ...on("body", [x, 0, 0], [0, 0.6, 0]),
          config: {
            length: 0.72,
            girth: 0.12,
            bend: 80,
            paint: "#2b4f9e",
            trim: "brass",
          },
        },
        {
          id: `hand-${s}`,
          type: "claw",
          ...seat(`arm-${s}`, "wrist"),
          config: {
            fingers: 2,
            reach: 0.22,
            splay: 10,
            palm: 0.09,
            paint: "#e0a021",
            material: "gloss",
            trim: "brass",
            size: 1.25,
          },
        },
        {
          id: `leg-${s}`,
          type: "leg",
          ...on("body", UNDER, [x * 0.6, 0, 0]),
          config: {
            length: 0.62,
            girth: 0.17,
            split: 0.36,
            foot: 0.44,
            paint: "#2b4f9e",
            trim: "brass",
            sole: "steel",
          },
        },
      ]),
    ],
  ),
  robot(
    "paladin",
    "Paladin",
    "Super robot. The towering hero of Saturday-morning serials, with swept wings and a blade of light.",
    (() => {
      const [white, red, blue] = ["#e4dcc8", "#c8321e", "#2b4f9e"];
      return [
        {
          id: "hips",
          type: "box",
          config: {
            width: 1.15,
            height: 0.5,
            depth: 0.7,
            corner: 0.1,
            paint: red,
            trim: "brass",
          },
        },
        {
          id: "chest",
          type: "box",
          ...seat("hips", "collar"),
          config: {
            width: 1.6,
            height: 1,
            depth: 0.9,
            corner: 0.16,
            paint: blue,
            trim: "brass",
          },
        },
        {
          id: "head",
          type: "visor",
          ...seat("chest", "collar"),
          config: {
            radius: 0.25,
            stretch: 1.05,
            paint: white,
            scan: "#9dff8a",
            trim: "brass",
            sweep: 0.5,
          },
        },
        {
          id: "crest",
          type: "feelers",
          ...on("head", FRONT, [0, 0.75, 0], "neck:0"),
          config: {
            length: 0.42,
            spread: 50,
            curl: 0,
            tip: 0.02,
            bead: "#e0a021",
            trim: "brass",
            twitch: 0,
            turn: 0,
          },
        },
        {
          id: "emblem",
          type: "plate",
          ...on("chest", FRONT, [0, 0.2, 0]),
          config: {
            width: 1.15,
            height: 0.56,
            curve: 25,
            point: 1,
            lift: 0.05,
            material: "brass",
            trim: "brass",
          },
        },
        {
          id: "jewel",
          type: "optic",
          ...on("chest", FRONT, [0, 0.3, 0]),
          config: {
            bore: 0.11,
            barrel: 0.1,
            iris: "#9dff8a",
            material: "brass",
            trim: "brass",
            blink: 0,
          },
        },
        ...sides((x, s) => [
          {
            id: `pauldron-${s}`,
            type: "plate",
            ...on("chest", TOP, [x * 0.9, 0, 0]),
            config: {
              width: 0.8,
              height: 0.8,
              curve: 35,
              flare: x * -14,
              lift: 0.14,
              band: 0.2,
              paint: red,
              material: "gloss",
              stripe: "#e0a021",
              trim: "brass",
            },
          },
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("chest", [x, 0, 0], [0, 0.5, 0]),
            config: {
              length: 1.25,
              girth: 0.18,
              bend: 14,
              paint: white,
              trim: "brass",
            },
          },
          {
            id: `leg-${s}`,
            type: "leg",
            ...on("hips", UNDER, [x * 0.62, 0, 0]),
            config: {
              length: 1.5,
              girth: 0.24,
              foot: 0.52,
              paint: white,
              trim: "brass",
            },
          },
          {
            id: `wing-${s}`,
            type: "wing",
            ...on("chest", REAR, [x * 0.5, 0.45, 0]),
            config: {
              span: 1.3,
              chord: 0.5,
              taper: 0.3,
              sweep: 35,
              paint: red,
              trim: "brass",
              turn: x * 55,
              lamp: "#e0a021",
            },
          },
          {
            id: `jet-${s}`,
            type: "thruster",
            ...on("chest", REAR, [x * 0.4, -0.5, 0]),
            config: { bell: 0.8, thrust: 0.25, material: "steel" },
          },
        ]),
        {
          id: "fist",
          type: "fist",
          ...seat("arm-l", "wrist"),
          config: { span: 0.36, paint: blue, trim: "brass" },
        },
        {
          id: "blade",
          type: "blade",
          ...seat("arm-r", "wrist"),
          config: { length: 1.5, width: 0.12, guard: 0.34, beam: "#7fe0ff" },
        },
      ];
    })(),
  ),
  robot(
    "bulwark",
    "Bulwark",
    "Battle walker. A two-legged gun platform, the kind that stalks through the smoke in the third act.",
    (() => {
      const olive = { paint: "#56633f", material: "matte", trim: "iron" };
      const dark = { paint: "#3a3f46", material: "matte", trim: "iron" };
      return [
        {
          id: "hull",
          type: "box",
          config: {
            ...olive,
            width: 1.35,
            height: 0.95,
            depth: 1.9,
            corner: 0.2,
          },
        },
        {
          id: "eye",
          type: "optic",
          ...on("hull", FRONT, [0.78, 0.45, 0]),
          config: {
            ...dark,
            bore: 0.15,
            barrel: 0.14,
            iris: "#ff2a2a",
            blink: 0,
          },
        },
        {
          id: "spotter",
          type: "optic",
          ...on("hull", FRONT, [-0.8, 0.5, 0]),
          config: {
            ...dark,
            bore: 0.07,
            barrel: 0.08,
            iris: "#ff2a2a",
            blink: 6,
          },
        },
        {
          id: "glacis",
          type: "plate",
          ...on("hull", FRONT, [0, -0.6, 0]),
          config: {
            ...olive,
            paint: "#4a5636",
            width: 1.2,
            height: 0.36,
            curve: 30,
            lift: 0.08,
            band: 0.25,
            stripe: "#e0a021",
          },
        },
        {
          id: "lidar",
          type: "lidar",
          ...on("hull", TOP, [-0.55, 0, 0.7]),
          config: { ...dark, mast: 0.2, beam: "#ff2a2a", rate: 0.5 },
        },
        {
          id: "aerial",
          type: "antenna",
          ...on("hull", TOP, [0.75, 0, -0.8]),
          config: {
            length: 1.1,
            bead: 0.02,
            tip: "#ff2a2a",
            strobe: 2.5,
            sway: 0.06,
            trim: "iron",
          },
        },
        {
          id: "engine",
          type: "vent",
          ...on("hull", REAR, [0, -0.45, 0]),
          config: {
            ...dark,
            width: 0.7,
            height: 0.3,
            slots: 5,
            effect: "embers",
            puff: 0.5,
          },
        },
        ...sides((x, s) => [
          {
            id: `leg-${s}`,
            type: "leg",
            ...on("hull", [x, 0, 0], [0, -0.35, -0.1]),
            config: {
              ...olive,
              length: 1.9,
              girth: 0.26,
              split: 0.5,
              foot: 0.6,
              sole: "steel",
            },
          },
          {
            id: `gun-${s}`,
            type: "cannon",
            ...on("hull", [x, 0, 0], [0, 0.5, 0.3]),
            config: {
              ...dark,
              length: 1.1,
              bore: 0.09,
              barrels: 2,
              effect: "flame",
              power: 0.35,
              flash: "#ffb347",
            },
          },
          {
            id: `pod-${s}`,
            type: "pod",
            ...on("hull", TOP, [x * 0.55, 0, -0.1]),
            config: {
              ...olive,
              cols: 2,
              rows: 2,
              cell: 0.11,
              depth: 0.5,
              raise: 25,
            },
          },
          {
            id: `stack-${s}`,
            type: "stack",
            ...on("hull", TOP, [x * 0.35, 0, -0.82]),
            config: {
              height: 0.4,
              bore: 0.07,
              material: "iron",
              trim: "iron",
              effect: "smoke",
              steam: 0.6,
            },
          },
          {
            id: `drum-${s}`,
            type: "tank",
            ...on("hull", REAR, [x * 0.55, 0.4, 0]),
            config: {
              ...dark,
              length: 0.4,
              radius: 0.16,
              gauge: "#ffb347",
              turn: 90,
            },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "knuckle",
    "Knuckle",
    "Brawler. Barrel chest, fists like anvils and short legs, built for the ring and nothing else.",
    (() => {
      const red = { paint: "#c8321e", material: "gloss", trim: "steel" };
      const grey = { paint: "#3a3f46", material: "satin", trim: "steel" };
      return [
        {
          id: "hips",
          type: "box",
          config: {
            ...grey,
            width: 0.95,
            height: 0.42,
            depth: 0.66,
            corner: 0.1,
          },
        },
        {
          id: "chest",
          type: "box",
          ...seat("hips", "collar"),
          config: {
            ...red,
            width: 1.75,
            height: 1.05,
            depth: 1.05,
            corner: 0.28,
          },
        },
        {
          id: "head",
          type: "monitor",
          ...seat("chest", "collar"),
          config: {
            ...grey,
            width: 0.5,
            height: 0.34,
            depth: 0.42,
            face: "stern",
            screen: "#ffd23c",
          },
        },
        {
          id: "belt",
          type: "plate",
          ...on("hips", FRONT, [0, 0, 0]),
          config: {
            width: 0.7,
            height: 0.34,
            curve: 30,
            point: 0.6,
            lift: 0.05,
            material: "brass",
            trim: "steel",
          },
        },
        {
          id: "dial",
          type: "gauge",
          ...on("chest", FRONT, [0.62, -0.62, 0]),
          config: {
            radius: 0.11,
            level: 0.75,
            flutter: 0.5,
            face: "#ffd23c",
            trim: "steel",
          },
        },
        {
          id: "grille",
          type: "vent",
          ...on("chest", FRONT, [-0.25, -0.65, 0]),
          config: { ...grey, width: 0.6, height: 0.2, slots: 3 },
        },
        ...sides((x, s) => [
          {
            id: `pipe-${s}`,
            type: "stack",
            ...on("chest", TOP, [x * 0.5, 0, -0.7]),
            config: {
              height: 0.34,
              bore: 0.08,
              material: "steel",
              trim: "steel",
              effect: "steam",
              steam: 0.5,
            },
          },
          {
            id: `guard-${s}`,
            type: "plate",
            ...on("chest", TOP, [x * 0.9, 0, 0]),
            config: {
              width: 0.8,
              height: 0.9,
              curve: 40,
              flare: x * -12,
              lift: 0.12,
              band: 0.15,
              material: "steel",
              stripe: "#e0a021",
              trim: "steel",
            },
          },
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("chest", [x, 0, 0], [0, 0.45, 0]),
            config: { ...red, length: 1.6, girth: 0.22, split: 0.42, bend: 24 },
          },
          {
            id: `fist-${s}`,
            type: "fist",
            ...seat(`arm-${s}`, "wrist"),
            config: { ...grey, span: 0.56, knuckles: 4 },
          },
          {
            id: `leg-${s}`,
            type: "leg",
            ...on("hips", UNDER, [x * 0.6, 0, 0]),
            config: { ...grey, length: 0.75, girth: 0.2, foot: 0.5 },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "hoist",
    "Hoist",
    "Power loader. A walking forklift in safety yellow, built to be climbed into and fought in.",
    (() => {
      const yellow = { paint: "#e0a021", material: "satin", trim: "iron" };
      const hazard = { paint: "#e0a021", material: "hazard", trim: "iron" };
      return [
        {
          id: "cage",
          type: "frame",
          config: {
            ...yellow,
            width: 1.3,
            height: 1.5,
            depth: 1.05,
            tube: 0.07,
            core: 0.4,
            lamp: "#ffb347",
          },
        },
        {
          id: "beacon",
          type: "lidar",
          ...on("cage", TOP, [0.7, 0, -0.6]),
          config: {
            mast: 0.16,
            drum: 0.1,
            beam: "#ffb347",
            rate: 1.5,
            paint: "#e0a021",
            material: "gloss",
          },
        },
        {
          id: "pipe",
          type: "stack",
          ...on("cage", TOP, [-0.7, 0, -0.7]),
          config: {
            height: 0.6,
            bore: 0.07,
            material: "iron",
            effect: "smoke",
            steam: 0.5,
          },
        },
        {
          id: "weight",
          type: "tank",
          ...on("cage", REAR, [0, -0.1, 0]),
          config: {
            length: 0.7,
            radius: 0.22,
            paint: "#17191c",
            material: "iron",
            trim: "steel",
            gauge: "#ffb347",
            turn: 90,
          },
        },
        {
          id: "load",
          type: "gauge",
          ...on("cage", FRONT, [0.2, -0.2, 0]),
          config: {
            radius: 0.09,
            level: 0.35,
            flutter: 0.2,
            face: "#ffb347",
            trim: "steel",
          },
        },
        {
          id: "bumper",
          type: "plate",
          ...on("cage", FRONT, [0, -0.92, 0]),
          config: {
            ...hazard,
            width: 1.3,
            height: 0.26,
            curve: 15,
            lift: 0.08,
          },
        },
        ...sides((x, s) => [
          {
            id: `lamp-${s}`,
            type: "optic",
            ...on("cage", TOP, [x * 0.6, 0, 0.8]),
            config: {
              bore: 0.1,
              barrel: 0.1,
              iris: "#fff1c4",
              paint: "#17191c",
              material: "matte",
              blink: 0,
              turn: 0,
            },
          },
          {
            id: `door-${s}`,
            type: "plate",
            ...on("cage", [x, 0, 0], [0, -0.6, 0]),
            config: {
              ...hazard,
              width: 0.5,
              height: 0.8,
              curve: 0,
              lift: 0.05,
              turn: 90,
            },
          },
          {
            id: `leg-${s}`,
            type: "leg",
            ...on("cage", UNDER, [x * 0.62, 0, 0]),
            config: {
              ...yellow,
              length: 1.35,
              girth: 0.23,
              foot: 0.6,
              sole: "steel",
            },
          },
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("cage", [x, 0, 0], [0, 0.45, 0.2]),
            config: {
              ...yellow,
              length: 1.5,
              girth: 0.2,
              split: 0.4,
              bend: 80,
            },
          },
          {
            id: `fork-${s}`,
            type: "claw",
            ...seat(`arm-${s}`, "wrist"),
            config: {
              fingers: 2,
              reach: 0.5,
              splay: 8,
              palm: 0.16,
              material: "steel",
              trim: "iron",
              size: 1.5,
            },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "thimble",
    "Thimble",
    "Astromech. The stubby mechanic who rides in the back of the starfighter and saves the day.",
    (() => {
      const blue = { paint: "#2b4f9e", material: "anodised", trim: "chrome" };
      return [
        {
          id: "can",
          type: "drum",
          config: {
            radius: 0.46,
            height: 1,
            hoops: 2,
            paint: "#e4dcc8",
            material: "ceramic",
            trim: "chrome",
          },
        },
        {
          id: "dome",
          type: "dome",
          ...seat("can", "collar"),
          config: {
            radius: 0.44,
            rise: 0.8,
            tint: "#7fa8e0",
            core: "#59c7ff",
            pulse: 1,
            trim: "chrome",
          },
        },
        {
          id: "eye",
          type: "optic",
          ...on("can", FRONT, [0, 0.62, 0]),
          config: { ...blue, bore: 0.1, barrel: 0.08, iris: "#ff2a2a" },
        },
        {
          id: "holo",
          type: "optic",
          ...on("dome", [0.5, 0.6, 1], [0.3, 0.2, 0.3], "neck:0"),
          config: {
            ...blue,
            bore: 0.06,
            barrel: 0.06,
            iris: "#59c7ff",
            blink: 7,
          },
        },
        {
          id: "panel",
          type: "vent",
          ...on("can", FRONT, [0.3, -0.4, 0]),
          config: { ...blue, width: 0.26, height: 0.3, slots: 4 },
        },
        {
          id: "charge",
          type: "gauge",
          ...on("can", FRONT, [-0.45, -0.3, 0]),
          config: {
            radius: 0.08,
            ticks: 5,
            level: 0.85,
            flutter: 0.1,
            face: "#59c7ff",
            needle: "#17191c",
            trim: "chrome",
          },
        },
        {
          id: "probe",
          type: "tentacle",
          ...on("can", [-0.35, 0, 1], [-0.3, 0.15, 0]),
          config: {
            length: 0.6,
            girth: 0.05,
            taper: 0.4,
            curl: -70,
            material: "steel",
            trim: "chrome",
            writhe: 0.05,
          },
        },
        {
          id: "torch",
          type: "claw",
          ...seat("probe", "wrist"),
          config: {
            fingers: 2,
            reach: 0.12,
            splay: 16,
            palm: 0.06,
            material: "steel",
            trim: "chrome",
            effect: "sparks",
            power: 0.5,
            arc: "#8fd0ff",
            size: 0.7,
          },
        },
        {
          id: "aerial",
          type: "antenna",
          ...on("dome", TOP, [0.5, 0, -0.4], "neck:0"),
          config: { length: 0.3, bead: 0.02, tip: "#59c7ff", strobe: 2 },
        },
        {
          id: "foot",
          type: "roller",
          ...on("can", UNDER, [0, 0, 0]),
          config: { ...blue, radius: 0.2, accent: "#e4dcc8" },
        },
        ...sides((x, s) => [
          {
            id: `strut-${s}`,
            type: "leg",
            ...on("can", [x, 0, 0], [0, 0.45, 0]),
            config: { ...blue, length: 1, girth: 0.12, split: 0.36, foot: 0.4 },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "marble",
    "Marble",
    "Ball droid. A head that floats on a rolling sphere, impossible and instantly lovable.",
    [
      {
        id: "cap",
        type: "orb",
        config: {
          radius: 0.34,
          squash: 0.72,
          eye: 0.36,
          paint: "#f2efe6",
          material: "ceramic",
          trim: "chrome",
          port: "#17191c",
        },
      },
      {
        id: "ball",
        type: "roller",
        ...on("cap", UNDER, [0, 0, 0]),
        config: {
          radius: 0.78,
          paint: "#f2efe6",
          material: "ceramic",
          accent: "#e0762a",
          trim: "carbon",
        },
      },
      {
        id: "eye",
        type: "optic",
        ...on("cap", FRONT, [0.45, -0.15, 0]),
        config: {
          bore: 0.06,
          barrel: 0.06,
          iris: "#59c7ff",
          paint: "#17191c",
          material: "gloss",
          trim: "chrome",
          blink: 6,
        },
      },
      {
        id: "band",
        type: "vent",
        ...on("cap", REAR, [0, 0.1, 0]),
        config: {
          width: 0.3,
          height: 0.14,
          slots: 3,
          paint: "#e0762a",
          material: "gloss",
          trim: "chrome",
        },
      },
      {
        id: "aerial-a",
        type: "antenna",
        ...on("cap", TOP, [0.3, 0, -0.3]),
        config: {
          length: 0.5,
          bead: 0.02,
          tip: "#e0762a",
          strobe: 0,
          sway: 0.2,
        },
      },
      {
        id: "aerial-b",
        type: "antenna",
        ...on("cap", TOP, [-0.2, 0, -0.45]),
        config: {
          length: 0.28,
          bead: 0.02,
          tip: "#e0762a",
          strobe: 0,
          sway: 0.2,
        },
      },
    ],
  ),
  robot(
    "scrap",
    "Scrap",
    "Compactor. The last little worker on an empty planet, all eyes and treads and patience.",
    (() => {
      const rust = { paint: "#c98a1c", material: "matte", trim: "iron" };
      const grey = { paint: "#8b9096", material: "anodised", trim: "iron" };
      return [
        {
          id: "bin",
          type: "box",
          config: {
            ...rust,
            width: 1.1,
            height: 0.95,
            depth: 1.05,
            corner: 0.06,
          },
        },
        {
          id: "eyes",
          type: "binocular",
          ...seat("bin", "collar"),
          config: {
            ...grey,
            neck: 0.46,
            spread: 0.3,
            barrel: 0.32,
            tilt: 22,
            lens: "#cfe8ff",
            blink: 4,
          },
        },
        {
          id: "door",
          type: "plate",
          ...on("bin", FRONT, [0, -0.05, 0]),
          config: {
            paint: "#c98a1c",
            material: "hazard",
            trim: "iron",
            width: 0.86,
            height: 0.6,
            curve: 10,
            lift: 0.06,
          },
        },
        {
          id: "charge",
          type: "gauge",
          ...on("bin", FRONT, [0.72, 0.72, 0]),
          config: {
            radius: 0.07,
            ticks: 5,
            level: 0.3,
            flutter: 0.4,
            face: "#ffd23c",
            trim: "iron",
          },
        },
        {
          id: "cell",
          type: "solar",
          ...on("bin", TOP, [0, 0, -0.7]),
          config: {
            length: 0.5,
            width: 0.7,
            fold: 35,
            cells: "#2b4f9e",
            material: "steel",
            trim: "iron",
          },
        },
        {
          id: "tank",
          type: "tank",
          ...on("bin", REAR, [0, 0.1, 0]),
          config: {
            length: 0.5,
            radius: 0.14,
            material: "iron",
            trim: "iron",
            gauge: "#ffd23c",
            turn: 90,
          },
        },
        ...sides((x, s) => [
          {
            id: `tread-${s}`,
            type: "track",
            ...on("bin", [x, 0, 0], [0, -0.85, 0]),
            config: {
              length: 1.6,
              radius: 0.28,
              width: 0.32,
              paint: "#34363a",
              material: "matte",
              belt: "rubber",
              trim: "iron",
            },
          },
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("bin", [x, 0, 0], [0, 0.45, 0.25]),
            config: { ...grey, length: 0.85, girth: 0.1, bend: 85 },
          },
          {
            id: `hand-${s}`,
            type: "claw",
            ...seat(`arm-${s}`, "wrist"),
            config: {
              fingers: 3,
              reach: 0.22,
              splay: 30,
              material: "steel",
              trim: "iron",
              size: 1.15,
            },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "warden",
    "Warden",
    "Tank drone. Low, tracked and patient, with one long gun that never stops turning toward you.",
    (() => {
      const sand = { paint: "#b39a6b", material: "matte", trim: "iron" };
      const dark = { paint: "#3a3f46", material: "matte", trim: "iron" };
      return [
        {
          id: "hull",
          type: "box",
          config: {
            ...sand,
            width: 1.4,
            height: 0.5,
            depth: 2.2,
            corner: 0.12,
          },
        },
        {
          id: "turret",
          type: "box",
          ...seat("hull", "collar"),
          config: { ...sand, width: 1, height: 0.4, depth: 1.1, corner: 0.18 },
        },
        {
          id: "gun",
          type: "cannon",
          ...on("turret", FRONT, [0, 0, 0]),
          config: {
            ...dark,
            length: 1.8,
            bore: 0.1,
            effect: "smoke",
            power: 0.2,
          },
        },
        {
          id: "mantlet",
          type: "plate",
          ...on("turret", FRONT, [0, 0.75, 0]),
          config: {
            ...sand,
            paint: "#9c8558",
            width: 0.9,
            height: 0.16,
            curve: 35,
            lift: 0.07,
          },
        },
        {
          id: "sight",
          type: "lidar",
          ...on("turret", TOP, [0.5, 0, -0.3]),
          config: { ...dark, mast: 0.1, drum: 0.1, beam: "#ff2a2a", rate: 0.5 },
        },
        {
          id: "aerial",
          type: "antenna",
          ...on("turret", TOP, [-0.7, 0, -0.7]),
          config: {
            length: 1.1,
            bead: 0.02,
            tip: "#ff2a2a",
            strobe: 2,
            trim: "iron",
          },
        },
        {
          id: "eye",
          type: "optic",
          ...on("hull", FRONT, [0.6, 0.2, 0]),
          config: { ...dark, bore: 0.08, barrel: 0.08, iris: "#ff2a2a" },
        },
        {
          id: "glacis",
          type: "plate",
          ...on("hull", FRONT, [-0.25, -0.2, 0]),
          config: {
            ...sand,
            paint: "#9c8558",
            width: 0.8,
            height: 0.3,
            curve: 20,
            lift: 0.06,
            band: 0.2,
            stripe: "#c8321e",
          },
        },
        {
          id: "engine",
          type: "vent",
          ...on("hull", REAR, [0, 0, 0]),
          config: {
            ...dark,
            width: 0.9,
            height: 0.26,
            slots: 5,
            effect: "smoke",
            puff: 0.3,
          },
        },
        ...sides((x, s) => [
          {
            id: `track-${s}`,
            type: "track",
            ...on("hull", [x, 0, 0], [0, -0.3, 0]),
            config: {
              ...dark,
              length: 2.5,
              radius: 0.32,
              width: 0.42,
              belt: "steel",
            },
          },
          {
            id: `skirt-${s}`,
            type: "plate",
            ...on("hull", TOP, [x * 0.93, 0, 0]),
            config: {
              ...sand,
              width: 0.75,
              height: 1.6,
              curve: 50,
              flare: x * -8,
              lift: 0.05,
            },
          },
          {
            id: `pod-${s}`,
            type: "pod",
            ...on("turret", [x, 0, 0], [0, 0.2, -0.4]),
            config: {
              ...sand,
              cols: 1,
              rows: 2,
              cell: 0.1,
              depth: 0.5,
              raise: 20,
            },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "kettle",
    "Kettle",
    "Steam crawler. A boiler on tracks in copper, brass and cast iron, straight off a penny-dreadful cover.",
    [
      {
        id: "boiler",
        type: "drum",
        config: {
          radius: 0.62,
          height: 1.15,
          hoops: 4,
          material: "copper",
          trim: "brass",
        },
      },
      {
        id: "head",
        type: "visor",
        ...seat("boiler", "collar"),
        config: {
          radius: 0.28,
          material: "brass",
          trim: "copper",
          scan: "#ffb347",
          sweep: 0.5,
        },
      },
      {
        id: "firebox",
        type: "vent",
        ...on("boiler", FRONT, [0, -0.55, 0]),
        config: {
          width: 0.5,
          height: 0.28,
          slots: 4,
          material: "iron",
          trim: "brass",
          effect: "embers",
          puff: 0.7,
        },
      },
      {
        id: "pressure",
        type: "gauge",
        ...on("boiler", FRONT, [0, 0.35, 0]),
        config: {
          radius: 0.15,
          ticks: 11,
          level: 0.8,
          flutter: 0.7,
          trim: "brass",
        },
      },
      {
        id: "water",
        type: "gauge",
        ...on("boiler", [0.6, 0, 1], [0, 0.3, 0]),
        config: {
          radius: 0.08,
          ticks: 5,
          level: 0.45,
          flutter: 0.2,
          face: "#9dff8a",
          trim: "brass",
        },
      },
      ...sides((x, s) => [
        {
          id: `track-${s}`,
          type: "track",
          ...on("boiler", [x, 0, 0], [0, -0.82, 0]),
          config: {
            length: 1.8,
            radius: 0.25,
            width: 0.32,
            paint: "#34363a",
            material: "matte",
            belt: "steel",
            trim: "iron",
          },
        },
        {
          id: `arm-${s}`,
          type: "arm",
          ...on("boiler", [x, 0, 0], [0, 0.55, 0]),
          config: {
            length: 0.8,
            girth: 0.11,
            material: "brass",
            trim: "copper",
            bend: 60,
          },
        },
        {
          id: `claw-${s}`,
          type: "claw",
          ...seat(`arm-${s}`, "wrist"),
          config: {
            material: "steel",
            trim: "brass",
            fingers: 2,
            reach: 0.2,
            splay: 18,
            size: 1.2,
          },
        },
      ]),
      {
        id: "stack",
        type: "stack",
        ...on("boiler", TOP, [-0.5, 0, -0.5]),
        config: {
          height: 0.8,
          bore: 0.11,
          material: "iron",
          trim: "brass",
          effect: "smoke",
          steam: 0.7,
        },
      },
      {
        id: "whistle",
        type: "stack",
        ...on("boiler", TOP, [0.55, 0, -0.4]),
        config: {
          height: 0.25,
          bore: 0.05,
          material: "brass",
          trim: "brass",
          effect: "steam",
          steam: 0.5,
        },
      },
      {
        id: "tank",
        type: "tank",
        ...on("boiler", REAR, [0, 0.2, 0]),
        config: {
          length: 0.6,
          radius: 0.18,
          material: "brass",
          trim: "copper",
          effect: "steam",
          gauge: "#ffb347",
          turn: 90,
        },
      },
    ],
  ),
  robot(
    "fathom",
    "Fathom",
    "Diving suit. A brass giant from the sea floor, with a porthole for a face and a drill for a hand.",
    [
      {
        id: "hull",
        type: "orb",
        config: {
          radius: 0.74,
          squash: 1,
          eye: 0.36,
          material: "brass",
          trim: "copper",
          port: "#9dff8a",
        },
      },
      {
        id: "lamp",
        type: "dome",
        ...seat("hull", "collar"),
        config: {
          radius: 0.2,
          rise: 0.9,
          tint: "#bfe6e0",
          core: "#fff1c4",
          pulse: 0.5,
          trim: "copper",
        },
      },
      {
        id: "pipe",
        type: "stack",
        ...on("hull", TOP, [-0.45, 0, -0.45]),
        config: {
          height: 0.3,
          bore: 0.06,
          material: "copper",
          trim: "brass",
          effect: "steam",
          steam: 0.6,
        },
      },
      {
        id: "depth",
        type: "gauge",
        ...on("hull", FRONT, [0, -0.45, 0]),
        config: {
          radius: 0.11,
          ticks: 9,
          level: 0.9,
          flutter: 0.15,
          face: "#9dff8a",
          trim: "copper",
        },
      },
      {
        id: "ballast",
        type: "plate",
        ...on("hull", FRONT, [0, -0.8, 0]),
        config: {
          width: 0.6,
          height: 0.22,
          curve: 30,
          lift: 0.05,
          material: "iron",
          trim: "copper",
        },
      },
      ...sides((x, s) => [
        {
          id: `port-${s}`,
          type: "optic",
          ...on("hull", FRONT, [x * 0.66, 0.3, 0]),
          config: {
            bore: 0.11,
            barrel: 0.06,
            iris: "#9dff8a",
            material: "brass",
            trim: "copper",
            blink: 0,
          },
        },
        {
          id: `leg-${s}`,
          type: "leg",
          ...on("hull", UNDER, [x * 0.5, 0, 0]),
          config: {
            length: 0.95,
            girth: 0.22,
            foot: 0.56,
            material: "brass",
            trim: "copper",
            sole: "steel",
          },
        },
        {
          id: `arm-${s}`,
          type: "arm",
          ...on("hull", [x, 0, 0], [0, 0.25, 0]),
          config: {
            length: 1.1,
            girth: 0.18,
            bend: 35,
            material: "brass",
            trim: "copper",
          },
        },
        {
          id: `tank-${s}`,
          type: "tank",
          ...on("hull", REAR, [x * 0.4, 0.15, 0]),
          config: {
            length: 0.7,
            radius: 0.16,
            material: "copper",
            trim: "brass",
            gauge: "#9dff8a",
          },
        },
        {
          id: `jet-${s}`,
          type: "thruster",
          ...on("hull", REAR, [x * 0.5, -0.6, 0]),
          config: {
            bell: 0.7,
            thrust: 0.15,
            material: "copper",
            trim: "brass",
            effect: "steam",
            size: 0.7,
          },
        },
      ]),
      {
        id: "drill",
        type: "drill",
        ...seat("arm-r", "wrist"),
        config: {
          length: 0.75,
          radius: 0.22,
          turns: 4,
          material: "copper",
          trim: "steel",
          speed: 0.5,
        },
      },
      {
        id: "claw",
        type: "claw",
        ...seat("arm-l", "wrist"),
        config: {
          fingers: 3,
          reach: 0.32,
          splay: 25,
          palm: 0.14,
          material: "brass",
          trim: "copper",
          size: 1.25,
        },
      },
    ],
  ),
  robot(
    "pathfinder",
    "Pathfinder",
    "Rover. Six wheels, a mast camera and solar wings, alone on a red plain a hundred million miles out.",
    (() => {
      const white = { paint: "#e4dcc8", material: "anodised", trim: "brass" };
      return [
        {
          id: "deck",
          type: "frame",
          config: {
            ...white,
            width: 1.3,
            height: 0.42,
            depth: 2,
            core: 0.6,
            lamp: "#ffb347",
          },
        },
        {
          id: "mast",
          type: "binocular",
          ...seat("deck", "collar"),
          config: { ...white, neck: 0.8, tilt: 6 },
        },
        ...sides((x, s) => [
          ...[-0.66, 0, 0.66].map((z, i) => ({
            id: `wheel-${s}${i}`,
            type: "wheel",
            ...on("deck", [x, 0, 0], [0, -0.8, z]),
            config: {
              radius: 0.36,
              width: 0.28,
              paint: "#3a3f46",
              material: "anodised",
              tyre: "steel",
              lugs: 6,
            },
          })),
          {
            id: `wing-${s}`,
            type: "solar",
            ...on("deck", [x, 0, 0], [0, 0.5, -0.3]),
            config: {
              length: 1.1,
              width: 0.6,
              turn: x * -90,
              fold: 10,
              trim: "brass",
            },
          },
        ]),
        {
          id: "dish",
          type: "dish",
          ...on("deck", TOP, [-0.55, 0, -0.75]),
          config: { span: 0.36, tilt: 55, trim: "brass" },
        },
        {
          id: "target",
          type: "gauge",
          ...on("deck", TOP, [0.5, 0, -0.35]),
          config: {
            radius: 0.09,
            ticks: 12,
            level: 0.5,
            flutter: 0,
            face: "#f2efe6",
            needle: "#17191c",
            trim: "brass",
          },
        },
        {
          id: "rtg",
          type: "tank",
          ...on("deck", REAR, [0, 0.2, 0]),
          config: {
            length: 0.5,
            radius: 0.13,
            paint: "#17191c",
            material: "iron",
            trim: "brass",
            gauge: "#ffb347",
          },
        },
        {
          id: "boom",
          type: "boom",
          ...on("deck", TOP, [0.55, 0, 0.7]),
          config: { ...white, reach: 0.8, raise: 15, extend: 0.6 },
        },
        {
          id: "scoop",
          type: "drill",
          ...seat("boom", "wrist"),
          config: { length: 0.3, radius: 0.07, material: "steel", speed: 0.5 },
        },
        {
          id: "lidar",
          type: "lidar",
          ...on("deck", TOP, [-0.55, 0, 0.6]),
          config: { mast: 0.1, trim: "brass" },
        },
      ];
    })(),
  ),
  robot(
    "vesper",
    "Vesper",
    "Deep-space probe. Gold foil, a great dish and two blue wings, still calling home after forty years.",
    [
      {
        id: "bus",
        type: "frame",
        config: {
          width: 0.9,
          height: 0.8,
          depth: 0.9,
          tube: 0.03,
          core: 0.75,
          paint: "#e4dcc8",
          material: "anodised",
          trim: "brass",
          lamp: "#ffb347",
        },
      },
      {
        id: "dish",
        type: "dish",
        ...on("bus", TOP, [0, 0, 0]),
        config: {
          span: 0.8,
          tilt: 80,
          paint: "#f2efe6",
          material: "gloss",
          trim: "brass",
          lamp: "#ffb347",
          sweep: 1,
        },
      },
      {
        id: "boom",
        type: "antenna",
        ...on("bus", FRONT, [0.6, 0.6, 0]),
        config: {
          length: 1.5,
          bead: 0.04,
          tip: "#59c7ff",
          trim: "brass",
          strobe: 3,
          sway: 0.03,
        },
      },
      {
        id: "eye",
        type: "optic",
        ...on("bus", FRONT, [0.5, -0.4, 0]),
        config: {
          bore: 0.1,
          barrel: 0.2,
          iris: "#59c7ff",
          material: "brass",
          trim: "brass",
        },
      },
      {
        id: "record",
        type: "gauge",
        ...on("bus", FRONT, [-0.4, 0.05, 0]),
        config: {
          radius: 0.16,
          ticks: 3,
          level: 0.5,
          flutter: 0,
          face: "#e0a021",
          needle: "#c9a04a",
          trim: "brass",
        },
      },
      {
        id: "rtg",
        type: "tank",
        ...on("bus", REAR, [0, -0.2, 0]),
        config: {
          length: 0.9,
          radius: 0.11,
          paint: "#17191c",
          material: "iron",
          trim: "brass",
          gauge: "#ffb347",
        },
      },
      ...sides((x, s) => [
        {
          id: `wing-${s}`,
          type: "solar",
          ...on("bus", [x, 0, 0], [0, 0.22, 0]),
          config: {
            length: 1.9,
            width: 0.7,
            turn: x * -90,
            cells: "#2b4f9e",
            material: "anodised",
            trim: "brass",
          },
        },
        ...[1, -1].map((z, i) => ({
          id: `jet-${s}${i}`,
          type: "thruster",
          ...on("bus", UNDER, [x * 0.6, 0, z * 0.6]),
          config: {
            bell: 0.7,
            thrust: 0.15,
            effect: "ion",
            flame: "#59c7ff",
            material: "ceramic",
            paint: "#e4dcc8",
            trim: "brass",
            size: 0.8,
          },
        })),
      ]),
    ],
  ),
  robot(
    "zeta",
    "Zeta",
    "Flying saucer. Chrome, a green glass dome and a ring of lights, parked on three legs in a cornfield.",
    (() => {
      const chrome = { paint: "#c9ced3", material: "anodised", trim: "chrome" };
      return [
        {
          id: "disc",
          type: "disc",
          config: {
            ...chrome,
            radius: 1.15,
            height: 0.36,
            arc: 6.2,
            lamp: "#9dff8a",
          },
        },
        {
          id: "dome",
          type: "dome",
          ...seat("disc", "collar"),
          config: {
            radius: 0.44,
            rise: 0.75,
            tint: "#9dff8a",
            core: "#9dff8a",
            pulse: 1.5,
            trim: "chrome",
          },
        },
        {
          id: "aerial",
          type: "feelers",
          ...on("dome", TOP, [0, 0, 0], "neck:0"),
          config: {
            length: 0.3,
            spread: 30,
            curl: 0.2,
            tip: 0.03,
            bead: "#9dff8a",
            trim: "chrome",
          },
        },
        {
          id: "lift",
          type: "hover",
          ...on("disc", UNDER, [0, 0, 0]),
          config: {
            ...chrome,
            radius: 0.5,
            drop: 0.06,
            lamp: "#9dff8a",
            effect: "ion",
            lift: 0.6,
          },
        },
        {
          id: "ray",
          type: "cannon",
          ...on("disc", TOP, [0, 0, 0.72]),
          config: {
            ...chrome,
            material: "chrome",
            length: 0.3,
            bore: 0.04,
            flash: "#9dff8a",
            effect: "ion",
            power: 0.2,
          },
        },
        ...round(3, (a, i) => ({
          id: `port-${i}`,
          type: "optic",
          ...on("disc", TOP, [
            Math.sin(a + 1.05) * 0.62,
            0,
            Math.cos(a + 1.05) * 0.62,
          ]),
          config: {
            ...chrome,
            bore: 0.07,
            barrel: 0.06,
            iris: "#ff5a3c",
            blink: 2 + i,
          },
        })),
        ...round(3, (a, i) => ({
          id: `leg-${i}`,
          type: "leg",
          ...on("disc", UNDER, [Math.sin(a) * 0.62, 0, Math.cos(a) * 0.62]),
          config: {
            ...chrome,
            length: 0.7,
            girth: 0.08,
            split: 0.4,
            foot: 0.22,
            sole: "steel",
          },
        })),
      ];
    })(),
  ),
  robot(
    "gnat",
    "Gnat",
    "Quadcopter. Four rotors and a camera, the courier that buzzes between the towers of the future city.",
    [
      {
        id: "hull",
        type: "box",
        config: {
          width: 1.3,
          height: 0.32,
          depth: 1.3,
          corner: 0.14,
          paint: "#e0a021",
          material: "plastic",
        },
      },
      ...sides((x, s) =>
        [1, -1].flatMap((z, i) => [
          {
            id: `rotor-${s}${i}`,
            type: "rotor",
            ...on("hull", TOP, [x * 0.78, 0, z * 0.78]),
            config: {
              span: 0.42,
              mast: 0.2,
              blades: 2,
              material: "carbon",
              idle: 0.5,
            },
          },
          {
            id: `skid-${s}${i}`,
            type: "spider",
            ...on("hull", [x, 0, z * 0.02], [0, -0.2, z * 0.7]),
            config: {
              reach: 0.3,
              drop: 0.5,
              girth: 0.045,
              arch: 20,
              paint: "#3a3f46",
              material: "anodised",
            },
          },
        ]),
      ),
      ...sides((x, s) => [
        {
          id: `nav-${s}`,
          type: "optic",
          ...on("hull", [x, 0, 0], [0, 0.2, 0]),
          config: {
            bore: 0.06,
            barrel: 0.06,
            iris: x > 0 ? "#ff2a2a" : "#9dff8a",
            paint: "#17191c",
            material: "plastic",
            blink: 1,
          },
        },
      ]),
      {
        id: "camera",
        type: "optic",
        ...on("hull", FRONT, [0, 0, 0]),
        config: { bore: 0.12, barrel: 0.12, iris: "#7fe0ff" },
      },
      {
        id: "grab",
        type: "claw",
        ...on("hull", UNDER, [0, 0, 0]),
        config: {
          fingers: 4,
          reach: 0.3,
          splay: 32,
          palm: 0.12,
          paint: "#3a3f46",
          material: "anodised",
        },
      },
      {
        id: "tail",
        type: "vent",
        ...on("hull", REAR, [0, 0, 0]),
        config: {
          width: 0.6,
          height: 0.14,
          slots: 2,
          paint: "#17191c",
          material: "plastic",
        },
      },
      {
        id: "aerial",
        type: "antenna",
        ...on("hull", TOP, [0, 0, -0.75]),
        config: { length: 0.5, tip: "#7fe0ff" },
      },
      {
        id: "beacon",
        type: "dome",
        ...seat("hull", "collar"),
        config: { radius: 0.2, rise: 0.8, core: "#7fe0ff", tint: "#cfe8ff" },
      },
    ],
  ),
  robot(
    "kestrel",
    "Kestrel",
    "Jet. A swept-wing interceptor that folds its legs and is gone before the sound arrives.",
    (() => {
      const bone = { paint: "#e4dcc8", material: "gloss", trim: "steel" };
      const red = { paint: "#c8321e", material: "gloss", trim: "steel" };
      const gear = {
        length: 0.45,
        girth: 0.08,
        foot: 0.15,
        material: "steel",
        trim: "steel",
      };
      return [
        {
          id: "body",
          type: "segmented",
          config: { ...bone, segments: 3, length: 2.8, girth: 0.3, sway: 0 },
        },
        {
          id: "canopy",
          type: "dome",
          ...seat("body", "collar"),
          config: {
            radius: 0.24,
            rise: 0.7,
            tint: "#2b4f9e",
            core: "#ffb347",
            pulse: 0,
            trim: "steel",
          },
        },
        {
          id: "nose",
          type: "cannon",
          ...on("body", FRONT, [0, 0, 0]),
          config: { ...red, length: 0.8, bore: 0.05, flash: "#ff5a3c" },
        },
        {
          id: "burner",
          type: "thruster",
          ...on("body", REAR, [0, 0, 0]),
          config: {
            bell: 1.4,
            thrust: 0.6,
            effect: "flame",
            flame: "#59c7ff",
            material: "steel",
            size: 1.3,
          },
        },
        {
          id: "tail",
          type: "wing",
          ...on("body", TOP, [0, 0, -0.8]),
          config: { ...red, span: 0.8, chord: 0.65, taper: 0.4, sweep: 42 },
        },
        {
          id: "brake",
          type: "plate",
          ...on("body", TOP, [0, 0, -0.1]),
          config: {
            ...red,
            width: 0.4,
            height: 0.6,
            curve: 25,
            lift: 0.04,
            band: 0.2,
            stripe: "#e4dcc8",
          },
        },
        {
          id: "gear-n",
          type: "leg",
          ...on("body", UNDER, [0, 0, 0.7]),
          config: gear,
        },
        ...sides((x, s) => [
          {
            id: `wing-${s}`,
            type: "wing",
            ...on("body", [x, 0, 0], [0, 0, -0.15]),
            config: {
              ...bone,
              span: 1.8,
              chord: 1.05,
              taper: 0.22,
              sweep: 42,
              lamp: x > 0 ? "#ff2a2a" : "#9dff8a",
            },
          },
          {
            id: `plane-${s}`,
            type: "wing",
            ...on("body", [x, 0, 0], [0, 0, -0.85]),
            config: {
              ...red,
              span: 0.6,
              chord: 0.4,
              taper: 0.4,
              sweep: 38,
              lamp: "#e4dcc8",
            },
          },
          {
            id: `intake-${s}`,
            type: "vent",
            ...on("body", [x, 0, 0], [0, 0, 0.5]),
            config: {
              width: 0.26,
              height: 0.4,
              slots: 3,
              paint: "#17191c",
              material: "satin",
              trim: "steel",
            },
          },
          {
            id: `gear-${s}`,
            type: "leg",
            ...on("body", UNDER, [x * 0.6, 0, -0.4]),
            config: gear,
          },
        ]),
      ];
    })(),
  ),
  robot(
    "pearl",
    "Pearl",
    "Probe. A seamless white egg with one blue eye, sent from a ship that is far too clean.",
    (() => {
      const white = { paint: "#f2efe6", trim: "chrome" };
      return [
        {
          id: "shell",
          type: "orb",
          config: {
            ...white,
            material: "ceramic",
            radius: 0.5,
            squash: 1.3,
            eye: 0.24,
            port: "#59c7ff",
          },
        },
        {
          id: "lift",
          type: "hover",
          ...on("shell", UNDER, [0, 0, 0]),
          config: {
            ...white,
            material: "ceramic",
            radius: 0.24,
            drop: 0.04,
            lamp: "#59c7ff",
            effect: "ion",
            lift: 0.5,
          },
        },
        ...sides((x, s) => [
          {
            id: `arm-${s}`,
            type: "tentacle",
            ...on("shell", [x, 0, 0], [0, -0.25, 0]),
            config: {
              ...white,
              material: "satin",
              knuckle: "#f2efe6",
              length: 1,
              girth: 0.05,
              taper: 0.6,
              curl: 12,
              writhe: 0.03,
            },
          },
        ]),
        {
          id: "torch",
          type: "claw",
          ...seat("arm-r", "wrist"),
          config: {
            ...white,
            material: "gloss",
            fingers: 3,
            reach: 0.12,
            splay: 14,
            palm: 0.06,
            effect: "ion",
            arc: "#59c7ff",
            power: 0.4,
            size: 0.6,
          },
        },
      ];
    })(),
  ),
  robot(
    "rosalind",
    "Rosalind",
    "Housekeeper. Apron, feather-duster hands and a single wheel, straight out of the house of tomorrow.",
    (() => {
      const blue = { paint: "#6fa3b5", material: "gloss", trim: "chrome" };
      const white = { paint: "#f2efe6", material: "gloss", trim: "chrome" };
      return [
        {
          id: "body",
          type: "drum",
          config: { ...blue, radius: 0.42, height: 0.95, hoops: 0 },
        },
        {
          id: "head",
          type: "visor",
          ...seat("body", "collar"),
          config: {
            ...blue,
            radius: 0.27,
            stretch: 0.95,
            scan: "#ffd23c",
            sweep: 0.5,
          },
        },
        {
          id: "ears",
          type: "feelers",
          ...on("head", TOP, [0, 0, 0], "neck:0"),
          config: {
            length: 0.3,
            spread: 40,
            curl: 0.3,
            tip: 0.03,
            bead: "#c8321e",
            trim: "chrome",
          },
        },
        {
          id: "apron",
          type: "plate",
          ...on("body", FRONT, [0, -0.3, 0]),
          config: {
            ...white,
            width: 0.56,
            height: 0.6,
            curve: 40,
            point: 0.3,
            lift: 0.04,
            band: 0.1,
            stripe: "#c8321e",
          },
        },
        {
          id: "timer",
          type: "gauge",
          ...on("body", FRONT, [0, 0.62, 0]),
          config: {
            radius: 0.08,
            ticks: 12,
            level: 0.25,
            flutter: 0,
            face: "#f2efe6",
            needle: "#c8321e",
            trim: "chrome",
          },
        },
        {
          id: "wheel",
          type: "roller",
          ...on("body", UNDER, [0, 0, 0]),
          config: {
            radius: 0.3,
            paint: "#17191c",
            material: "plastic",
            accent: "#6fa3b5",
            trim: "chrome",
          },
        },
        {
          id: "bow",
          type: "key",
          ...on("body", REAR, [0, 0.3, 0]),
          config: { ...white, span: 0.44, stem: 0.1, speed: 0 },
        },
        ...sides((x, s) => [
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("body", [x, 0, 0], [0, 0.55, 0]),
            config: {
              ...white,
              length: 0.8,
              girth: 0.07,
              bend: x > 0 ? 95 : 45,
            },
          },
        ]),
        {
          id: "duster",
          type: "duster",
          ...seat("arm-r", "wrist"),
          config: {
            ...white,
            handle: 0.14,
            plume: 0.34,
            feathers: 16,
            fluff: "#c8321e",
          },
        },
        {
          id: "hand",
          type: "claw",
          ...seat("arm-l", "wrist"),
          config: { ...white, fingers: 5, reach: 0.16, splay: 34, palm: 0.07 },
        },
      ];
    })(),
  ),
  robot(
    "dachs",
    "Dachs",
    "Hound. A jointed spine on four legs, with a wind-up key and a whip for a tail.",
    (() => {
      const grey = { paint: "#8b9096", material: "ceramic", trim: "brass" };
      return [
        {
          id: "spine",
          type: "segmented",
          config: { ...grey, segments: 5, length: 2.5, girth: 0.28 },
        },
        {
          id: "head",
          type: "hound",
          ...seat("spine", "collar"),
          config: {
            ...grey,
            material: "gloss",
            eyes: "#ffb347",
            ears: 0.3,
            size: 0.95,
          },
        },
        {
          id: "tag",
          type: "gauge",
          ...on("spine", FRONT, [0, -0.3, 0]),
          config: {
            radius: 0.07,
            ticks: 3,
            level: 0.5,
            flutter: 0,
            face: "#c8321e",
            needle: "#c9a04a",
            trim: "brass",
          },
        },
        ...sides((x, s) =>
          [0.8, -0.8].map((z, i) => ({
            id: `leg-${s}${i}`,
            type: "leg",
            ...on("spine", [x, 0, 0], [0, -0.3, z]),
            config: {
              ...grey,
              material: "gloss",
              length: 0.5,
              girth: 0.1,
              foot: 0.2,
            },
          })),
        ),
        {
          id: "tail",
          type: "tentacle",
          ...on("spine", REAR, [0, 0.4, 0]),
          config: {
            length: 0.6,
            girth: 0.05,
            taper: 0.8,
            curl: -90,
            paint: "#17191c",
            material: "rubber",
            trim: "brass",
            writhe: 0.18,
          },
        },
        {
          id: "key",
          type: "key",
          ...on("spine", TOP, [0, 0, -0.2]),
          config: { span: 0.44, stem: 0.24 },
        },
      ];
    })(),
  ),
  robot(
    "rex",
    "Rex",
    "Raptor. Two legs, a snapping jaw and a row of back plates, loose in the theme park after dark.",
    (() => {
      const green = { paint: "#4f7a3a", material: "gloss", trim: "steel" };
      return [
        {
          id: "spine",
          type: "segmented",
          config: { ...green, segments: 4, length: 2.4, girth: 0.3, sway: 0.1 },
        },
        {
          id: "head",
          type: "hound",
          ...seat("spine", "collar"),
          config: {
            ...green,
            snout: 0.56,
            ears: 0.08,
            jaw: 30,
            eyes: "#ff2a2a",
            nose: "steel",
            twitch: 0,
            size: 1.2,
          },
        },
        {
          id: "tail",
          type: "tentacle",
          ...on("spine", REAR, [0, 0.1, 0]),
          config: {
            ...green,
            material: "plastic",
            knuckle: "#3a3f46",
            length: 1.9,
            girth: 0.2,
            taper: 0.85,
            curl: -90,
            writhe: 0.05,
          },
        },
        ...[0.35, 0, -0.35, -0.7].map((z, i) => ({
          id: `plate-${i}`,
          type: "wing",
          ...on("spine", TOP, [0, 0, z]),
          config: {
            span: 0.38 - Math.abs(i - 1) * 0.04,
            chord: 0.34,
            taper: 0.15,
            sweep: 20,
            paint: "#e0a021",
            lamp: "#e0a021",
          },
        })),
        ...sides((x, s) => [
          {
            id: `tag-${s}`,
            type: "plate",
            ...on("spine", [x, 0, 0], [0, 0.1, 0.3]),
            config: {
              paint: "#e0a021",
              material: "hazard",
              trim: "steel",
              width: 0.3,
              height: 0.5,
              curve: 0,
              lift: 0.04,
            },
          },
          {
            id: `leg-${s}`,
            type: "leg",
            ...on("spine", [x, 0, 0], [0, -0.2, -0.1]),
            config: {
              ...green,
              length: 1.6,
              girth: 0.22,
              split: 0.5,
              foot: 0.6,
              sole: "steel",
            },
          },
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("spine", [x, 0, 0], [0, -0.3, 0.72]),
            config: { ...green, length: 0.5, girth: 0.07, bend: 80 },
          },
          {
            id: `claw-${s}`,
            type: "claw",
            ...seat(`arm-${s}`, "wrist"),
            config: {
              fingers: 3,
              reach: 0.16,
              splay: 30,
              palm: 0.06,
              material: "steel",
            },
          },
        ]),
      ];
    })(),
  ),
  robot(
    "skitter",
    "Skitter",
    "Hexapod. Six red legs round a black disc: the thing that comes out of the vents on the derelict ship.",
    (() => {
      const eye = { iris: "#ff5a3c", paint: "#17191c", material: "gloss" };
      return [
        {
          id: "body",
          type: "disc",
          config: {
            radius: 0.75,
            height: 0.36,
            paint: "#17191c",
            material: "carbon",
            lamp: "#ff5a3c",
            arc: 1.6,
          },
        },
        ...round(6, (a, i) => ({
          id: `leg-${i}`,
          type: "spider",
          ...on("body", [Math.sin(a), 0, Math.cos(a)], [0, -0.1, 0]),
          config: {
            reach: 0.8,
            drop: 1,
            arch: 50,
            paint: "#c8321e",
            material: "anodised",
          },
        })),
        {
          id: "turret",
          type: "lidar",
          ...on("body", TOP, [0, 0, 0]),
          config: {
            mast: 0.02,
            drum: 0.13,
            beam: "#ff5a3c",
            paint: "#17191c",
            material: "carbon",
          },
        },
        {
          id: "mark",
          type: "plate",
          ...on("body", TOP, [0, 0, -0.55]),
          config: {
            paint: "#c8321e",
            material: "gloss",
            width: 0.3,
            height: 0.36,
            curve: 15,
            point: 1,
            lift: 0.03,
            turn: 180,
          },
        },
        {
          id: "feelers",
          type: "feelers",
          ...on("body", TOP, [0, 0, 0.68]),
          config: { length: 0.7, curl: 0.8, spread: 35 },
        },
        ...sides((x, s) => [
          {
            id: `eye-${s}`,
            type: "optic",
            ...on("body", TOP, [x * 0.2, 0, 0.5]),
            config: { ...eye, bore: 0.08, barrel: 0.08 },
          },
          {
            id: `spot-${s}`,
            type: "optic",
            ...on("body", TOP, [x * 0.46, 0, 0.36]),
            config: { ...eye, bore: 0.06, barrel: 0.06, blink: 2.5 },
          },
        ]),
        {
          id: "fang",
          type: "drill",
          ...on("body", UNDER, [0, 0, 0.5]),
          config: {
            length: 0.3,
            radius: 0.06,
            turns: 3,
            paint: "#17191c",
            material: "anodised",
            speed: 2,
          },
        },
      ];
    })(),
  ),
  robot(
    "stinger",
    "Stinger",
    "Scorpion. Crimson lacquer and gold, two crushing claws and a tail that ends in a blade of light.",
    (() => {
      const crimson = { paint: "#8a1626", material: "gloss", trim: "brass" };
      return [
        {
          id: "body",
          type: "segmented",
          config: {
            ...crimson,
            segments: 3,
            length: 1.8,
            girth: 0.34,
            sway: 0.08,
          },
        },
        {
          id: "tail",
          type: "boom",
          ...on("body", TOP, [0, 0, -0.85]),
          config: { ...crimson, reach: 1.5, raise: 62, extend: 0.9, pan: 0.15 },
        },
        {
          id: "sting",
          type: "blade",
          ...seat("tail", "wrist"),
          config: {
            length: 0.6,
            width: 0.1,
            guard: 0.14,
            beam: "#ffb347",
            trim: "brass",
          },
        },
        {
          id: "venom",
          type: "tank",
          ...on("body", REAR, [0, 0, 0]),
          config: {
            length: 0.3,
            radius: 0.12,
            material: "brass",
            trim: "brass",
            gauge: "#ffb347",
            turn: 90,
          },
        },
        ...[0.3, -0.25].map((z, i) => ({
          id: `shell-${i}`,
          type: "plate",
          ...on("body", TOP, [0, 0, z]),
          config: {
            ...crimson,
            width: 0.7,
            height: 0.5,
            curve: 45,
            lift: 0.04,
            band: 0.12,
            stripe: "#c9a04a",
          },
        })),
        {
          id: "feelers",
          type: "feelers",
          ...on("body", FRONT, [0, 0.3, 0]),
          config: {
            length: 0.3,
            spread: 25,
            curl: 0.4,
            tip: 0.02,
            bead: "#ffb347",
            trim: "brass",
          },
        },
        ...sides((x, s) => [
          {
            id: `eye-${s}`,
            type: "optic",
            ...on("body", TOP, [x * 0.35, 0, 0.85]),
            config: {
              bore: 0.06,
              barrel: 0.06,
              iris: "#ffb347",
              paint: "#17191c",
              material: "gloss",
              trim: "brass",
            },
          },
          {
            id: `arm-${s}`,
            type: "arm",
            ...on("body", [x, 0, 0], [0, 0.2, 0.8]),
            config: {
              ...crimson,
              length: 1.1,
              girth: 0.13,
              split: 0.3,
              bend: 100,
              turn: x * -30,
            },
          },
          {
            id: `claw-${s}`,
            type: "claw",
            ...seat(`arm-${s}`, "wrist"),
            config: {
              fingers: 2,
              reach: 0.46,
              splay: 30,
              palm: 0.13,
              paint: "#17191c",
              material: "gloss",
              trim: "brass",
              size: 1.6,
            },
          },
          ...[0.45, 0, -0.45].map((z, i) => ({
            id: `leg-${s}${i}`,
            type: "spider",
            ...on("body", [x, 0, 0], [0, -0.2, z]),
            config: {
              ...crimson,
              reach: 0.65,
              drop: 0.8,
              girth: 0.07,
              arch: 45,
            },
          })),
        ]),
      ];
    })(),
  ),
  robot(
    "scolo",
    "Scolo",
    "Centipede. Seven segments and fourteen legs rippling in sequence, hunting through the pipes.",
    (() => {
      const teal = { paint: "#2c7a6c", material: "gloss", trim: "copper" };
      const orange = { paint: "#e0762a", material: "anodised", trim: "copper" };
      return [
        {
          id: "body",
          type: "segmented",
          config: { ...teal, segments: 7, length: 4.2, girth: 0.22, sway: 0.2 },
        },
        {
          id: "shield",
          type: "plate",
          ...on("body", TOP, [0, 0, 0.9]),
          config: {
            ...teal,
            paint: "#1f5a50",
            width: 0.46,
            height: 0.5,
            curve: 35,
            point: 0.8,
            lift: 0.04,
          },
        },
        {
          id: "lamp",
          type: "optic",
          ...on("body", FRONT, [0, 0.1, 0]),
          config: {
            bore: 0.08,
            barrel: 0.06,
            iris: "#fff1c4",
            paint: "#17191c",
            material: "gloss",
            trim: "copper",
            blink: 0,
          },
        },
        {
          id: "feelers",
          type: "feelers",
          ...on("body", FRONT, [0, 0.6, 0]),
          config: {
            length: 0.7,
            spread: 40,
            curl: 0.6,
            tip: 0.03,
            bead: "#e0762a",
            trim: "copper",
          },
        },
        {
          id: "tail-a",
          type: "antenna",
          ...on("body", REAR, [0.5, 0.2, 0]),
          config: {
            length: 0.5,
            bead: 0.03,
            tip: "#e0762a",
            trim: "copper",
            strobe: 0,
            sway: 0.3,
            turn: 0,
          },
        },
        {
          id: "tail-b",
          type: "antenna",
          ...on("body", REAR, [-0.5, 0.2, 0]),
          config: {
            length: 0.5,
            bead: 0.03,
            tip: "#e0762a",
            trim: "copper",
            strobe: 0,
            sway: 0.3,
          },
        },
        ...sides((x, s) => [
          {
            id: `fang-${s}`,
            type: "tentacle",
            ...on("body", [x * 0.6, 0, 1], [x * 0.5, -0.4, 0]),
            config: {
              ...orange,
              knuckle: "#17191c",
              length: 0.5,
              girth: 0.06,
              taper: 0.8,
              curl: 70,
              writhe: 0.08,
            },
          },
          ...Array.from({ length: 7 }, (_, i) => ({
            id: `leg-${s}${i}`,
            type: "spider",
            ...on("body", [x, 0, 0], [0, -0.2, (i - 3) * 0.285]),
            config: {
              ...orange,
              reach: 0.42,
              drop: 0.5,
              girth: 0.05,
              arch: 40,
            },
          })),
        ]),
      ];
    })(),
  ),
  robot(
    "inkwell",
    "Inkwell",
    "Soft robot. Eight tentacles under a glass dome, rolling on a ball.",
    [
      {
        id: "bell",
        type: "orb",
        config: {
          radius: 0.62,
          squash: 0.8,
          paint: "#2b4f9e",
          material: "ceramic",
          port: "#9dff8a",
        },
      },
      {
        id: "dome",
        type: "dome",
        ...seat("bell", "collar"),
        config: {
          radius: 0.34,
          rise: 1.1,
          tint: "#bfe6e0",
          core: "#9dff8a",
          pulse: 1,
        },
      },
      ...round(8, (a, i) => ({
        id: `arm-${i}`,
        type: "tentacle",
        ...on("bell", [Math.sin(a), 0, Math.cos(a)], [0, -0.35, 0]),
        config: {
          length: 1.2 + (i % 3) * 0.3,
          girth: 0.11,
          curl: 70 - (i % 2) * 110,
          writhe: 0.1,
          paint: "#5b7fd0",
          knuckle: "#1c2f66",
        },
      })),
      {
        id: "nib",
        type: "drill",
        ...seat("arm-0", "wrist"),
        config: {
          length: 0.22,
          radius: 0.05,
          turns: 2,
          material: "steel",
          speed: 0.5,
        },
      },
      {
        id: "siphon",
        type: "thruster",
        ...on("bell", REAR, [0, -0.1, 0]),
        config: {
          bell: 0.7,
          thrust: 0.3,
          effect: "smoke",
          paint: "#1c2f66",
          material: "ceramic",
          flame: "#1c2f66",
          size: 0.7,
        },
      },
      {
        id: "ball",
        type: "roller",
        ...on("bell", UNDER, [0, 0, 0]),
        config: {
          radius: 0.5,
          paint: "#e4dcc8",
          material: "ceramic",
          accent: "#2b4f9e",
        },
      },
    ],
  ),
  robot(
    "lamprey",
    "Lamprey",
    "Hunter-killer. A cluster of red eyes trailing steel tentacles, swimming through the dark between hulls.",
    [
      {
        id: "core",
        type: "orb",
        config: {
          radius: 0.55,
          squash: 1.1,
          eye: 0.2,
          material: "iron",
          trim: "iron",
          port: "#ff2a2a",
        },
      },
      {
        id: "lift",
        type: "hover",
        ...on("core", UNDER, [0, 0, 0]),
        config: {
          radius: 0.2,
          drop: 0.6,
          material: "iron",
          trim: "iron",
          lamp: "#ff2a2a",
          effect: "embers",
          lift: 0.5,
        },
      },
      ...round(5, (a, i) => ({
        id: `eye-${i}`,
        type: "optic",
        ...on("core", FRONT, [Math.sin(a) * 0.5, 0.25 + Math.cos(a) * 0.45, 0]),
        config: {
          bore: 0.06 + (i % 2) * 0.03,
          barrel: 0.08,
          iris: "#ff2a2a",
          material: "steel",
          trim: "iron",
          blink: 2 + i,
        },
      })),
      ...round(8, (a, i) => ({
        id: `arm-${i}`,
        type: "tentacle",
        ...on(
          "core",
          [Math.sin(a), -0.5, Math.cos(a) * 0.9 - 0.2],
          [0, -0.3, 0],
        ),
        config: {
          length: 2 - (i % 2) * 0.5,
          girth: 0.08,
          taper: 0.8,
          curl: 30 + (i % 3) * 40,
          material: "steel",
          trim: "iron",
          writhe: 0.14,
        },
      })),
      ...[1, 4, 6].map((i) => ({
        id: `grip-${i}`,
        type: "claw",
        ...seat(`arm-${i}`, "wrist"),
        config: {
          fingers: 3,
          reach: 0.2,
          splay: 35,
          palm: 0.06,
          material: "steel",
          trim: "iron",
          size: 0.8,
        },
      })),
      {
        id: "cutter",
        type: "blade",
        ...seat("arm-3", "wrist"),
        config: {
          length: 0.4,
          width: 0.05,
          guard: 0.08,
          beam: "#ff2a2a",
          material: "steel",
          trim: "iron",
          size: 0.8,
        },
      },
      ...sides((x, s) => [
        {
          id: `jet-${s}`,
          type: "thruster",
          ...on("core", REAR, [x * 0.45, 0.1, 0]),
          config: {
            bell: 0.7,
            thrust: 0.3,
            effect: "ion",
            flame: "#ff2a2a",
            material: "iron",
            trim: "iron",
            size: 0.6,
          },
        },
      ]),
    ],
  ),
  robot(
    "stevedore",
    "Stevedore",
    "Bench arm. One long boom on a heavy base, welding through the night on a factory floor.",
    [
      {
        id: "base",
        type: "drum",
        config: {
          radius: 0.7,
          height: 0.7,
          hoops: 2,
          paint: "#3a3f46",
          material: "iron",
          trim: "iron",
        },
      },
      ...[-1, 1].map((x, i) => ({
        id: `guard-${i}`,
        type: "plate",
        ...on("base", [x, 0, 0.45], [0, -0.3, 0]),
        config: {
          paint: "#e0a021",
          material: "hazard",
          trim: "iron",
          width: 0.6,
          height: 0.3,
          curve: 25,
          lift: 0.05,
        },
      })),
      {
        id: "boom",
        type: "boom",
        ...on("base", TOP, [0, 0, 0]),
        config: {
          reach: 1.7,
          raise: 50,
          extend: 0.7,
          pan: 0.5,
          paint: "#e0a021",
          trim: "iron",
          size: 1.3,
        },
      },
      {
        id: "hand",
        type: "claw",
        ...seat("boom", "wrist"),
        config: {
          fingers: 3,
          reach: 0.3,
          splay: 30,
          material: "steel",
          trim: "iron",
          effect: "sparks",
          power: 0.8,
          size: 1.3,
        },
      },
      {
        id: "eye",
        type: "optic",
        ...on("base", FRONT, [0, 0.3, 0]),
        config: { iris: "#e0a021", paint: "#17191c", material: "matte" },
      },
      {
        id: "amps",
        type: "gauge",
        ...on("base", [0.6, 0, 1], [0, 0.3, 0]),
        config: {
          radius: 0.1,
          level: 0.65,
          flutter: 0.9,
          face: "#fff1c4",
          trim: "steel",
        },
      },
      {
        id: "beacon",
        type: "lidar",
        ...on("base", TOP, [-0.6, 0, -0.6]),
        config: {
          mast: 0.3,
          drum: 0.09,
          beam: "#ffb347",
          rate: 1.5,
          paint: "#e0a021",
          material: "gloss",
        },
      },
      {
        id: "fuel",
        type: "tank",
        ...on("base", REAR, [0.35, 0, 0]),
        config: {
          length: 0.36,
          radius: 0.13,
          paint: "#c8321e",
          gauge: "#9dff8a",
        },
      },
      {
        id: "oxygen",
        type: "tank",
        ...on("base", REAR, [-0.35, 0, 0]),
        config: {
          length: 0.36,
          radius: 0.13,
          paint: "#2b4f9e",
          gauge: "#9dff8a",
        },
      },
    ],
  ),
];
