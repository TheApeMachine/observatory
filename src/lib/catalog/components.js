import * as THREE from "three";
import { gsap } from "gsap";
import { config } from "./config.js";

// Render hook
const hooks = { render: () => {} };
export const setRenderHook = (fn) => {
  hooks.render = fn;
};

// Geometry
const TAU = Math.PI * 2;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const cache = new Map();
const memo = (key, make) =>
  cache.has(key) ? cache.get(key) : cache.set(key, make()).get(key);

const roundedRect = (w, d, r) => {
  const s = new THREE.Shape();
  const x = w / 2 - r;
  const y = d / 2 - r;
  s.absarc(x, y, r, 0, Math.PI / 2);
  s.absarc(-x, y, r, Math.PI / 2, Math.PI);
  s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  s.absarc(x, -y, r, Math.PI * 1.5, TAU);
  return s;
};

// A box with rounded corners and chamfered edges, base at y = 0
const slab = (w, h, d, r = 0.06) =>
  memo(`slab:${w}:${h}:${d}:${r}`, () => {
    const b = Math.min(r * 0.6, h * 0.3, w * 0.2, d * 0.2, 0.05);
    const cr = Math.max(Math.min(r, w / 2, d / 2) - b, 0.004);
    const geo = new THREE.ExtrudeGeometry(
      roundedRect(
        w - b * 2,
        d - b * 2,
        Math.min(cr, (w - b * 2) / 2 - 0.001, (d - b * 2) / 2 - 0.001)
      ),
      {
        depth: Math.max(h - b * 2, 0.001),
        bevelEnabled: true,
        bevelThickness: b,
        bevelSize: b,
        bevelSegments: 2,
        curveSegments: 5
      }
    );
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, b, 0);
    return geo;
  });

// A cylinder with a rounded top and bottom edge, base at y = 0
const disc = (r, h, b = 0.04, seg = 48) =>
  memo(`disc:${r}:${h}:${b}`, () => {
    const arc = (cx, cy, from) =>
      range(5).map((i) => {
        const t = from + (i / 4) * (Math.PI / 2);
        return new THREE.Vector2(cx + Math.cos(t) * b, cy + Math.sin(t) * b);
      });
    const pts = [
      new THREE.Vector2(0, 0),
      ...arc(r - b, b, -Math.PI / 2),
      ...arc(r - b, h - b, 0),
      new THREE.Vector2(0, h)
    ];
    return new THREE.LatheGeometry(pts, seg);
  });

// A faceted prism, base at y = 0
const facet = (r, h, sides) =>
  memo(`facet:${r}:${h}:${sides}`, () => {
    const geo = new THREE.CylinderGeometry(r, r, h, sides).toNonIndexed();
    geo.rotateY(Math.PI / sides);
    geo.translate(0, h / 2, 0);
    geo.computeVertexNormals();
    return geo;
  });

const sphere = (r) =>
  memo(`sphere:${r}`, () => new THREE.SphereGeometry(r, 32, 16));
const dome = (r) =>
  memo(
    `dome:${r}`,
    () => new THREE.SphereGeometry(r, 40, 14, 0, TAU, 0, Math.PI / 2)
  );
const torus = (R, t, arc = TAU) =>
  memo(
    `torus:${R}:${t}:${arc}`,
    () => new THREE.TorusGeometry(R, t, 12, 56, arc)
  );
const rod = (r, h) =>
  memo(`rod:${r}:${h}`, () =>
    new THREE.CylinderGeometry(r, r, h, 16).translate(0, h / 2, 0)
  );
const beam = (r) =>
  memo(`beam:${r}`, () => new THREE.CylinderGeometry(r, r, 1, 10));
const dish = (r, depth) =>
  memo(
    `dish:${r}:${depth}`,
    () =>
      new THREE.LatheGeometry(
        range(9).map(
          (i) => new THREE.Vector2((i / 8) * r, depth * (i / 8) ** 2)
        ),
        40
      )
  );

// Meshes
const add = (
  parent,
  geo,
  mat,
  [x = 0, y = 0, z = 0] = [],
  [rx = 0, ry = 0, rz = 0] = [],
  shadow = true
) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
};

const group = (
  parent,
  [x = 0, y = 0, z = 0] = [],
  [rx = 0, ry = 0, rz = 0] = [],
  order = "XYZ"
) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(rx, ry, rz, order);
  parent.add(g);
  return g;
};

const UP = new THREE.Vector3(0, 1, 0);
const link = (parent, a, b, r, mat) => {
  const va = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(va);
  const m = add(parent, beam(r), mat, [], [], false);
  m.scale.set(1, dir.length(), 1);
  m.position.copy(va).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.clone().normalize());
  return m;
};

// Materials
const standard = (color, opts = {}) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: 0.52,
    metalness: 0.05,
    side: THREE.DoubleSide,
    ...opts
  });

const makeMaterials = (palette) => ({
  body: standard(palette.body),
  deep: standard(palette.deep),
  accent: standard(palette.accent, {
    roughness: 0.3,
    emissive: palette.accent,
    emissiveIntensity: 0
  }),
  trim: standard(config.palette.graphite, { roughness: 0.4, metalness: 0.35 }),
  paper: standard(config.palette.paper, { roughness: 0.6 }),
  plinth: new THREE.MeshPhysicalMaterial({
    color: config.palette.plinth,
    roughness: 0.38,
    metalness: 0.44,
    clearcoat: 0.42,
    clearcoatRoughness: 0.22,
    side: THREE.DoubleSide
  }),
  band: standard(palette.deep, { roughness: 0.45 }),
  light: standard(config.palette.levels.ok, {
    roughness: 0.3,
    emissive: config.palette.levels.ok,
    emissiveIntensity: 1.4
  })
});

// Emblems
const poly = (pts) =>
  new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
const ngon = (n, r, rot = 0) =>
  poly(
    range(n).map((i) => [
      Math.cos(rot + (i / n) * TAU) * r,
      Math.sin(rot + (i / n) * TAU) * r
    ])
  );
const rect = (w, h, cx = 0, cy = 0, a = 0) =>
  poly(
    [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2]
    ].map(([x, y]) => [
      cx + x * Math.cos(a) - y * Math.sin(a),
      cy + x * Math.sin(a) + y * Math.cos(a)
    ])
  );
const circle = (r, cx = 0, cy = 0, hole = 0) => {
  const s = new THREE.Shape();
  s.absarc(cx, cy, r, 0, TAU);
  if (hole) s.holes.push(new THREE.Path().absarc(cx, cy, hole, 0, TAU, true));
  return s;
};
const waveEdge = (dy) =>
  range(13).map((i) => {
    const x = -0.34 + (i / 12) * 0.68;
    return [x, Math.sin(x * 11) * 0.11 + dy];
  });

const marks = {
  hex: () => [ngon(6, 0.32, Math.PI / 6)],
  tri: () => [ngon(3, 0.36, Math.PI / 2)],
  diamond: () => [ngon(4, 0.34, Math.PI / 2)],
  ring: () => [circle(0.3, 0, 0, 0.17)],
  cross: () => [
    rect(0.64, 0.13, 0, 0, Math.PI / 4),
    rect(0.64, 0.13, 0, 0, -Math.PI / 4)
  ],
  plus: () => [rect(0.6, 0.15), rect(0.15, 0.6)],
  bars: () => [
    rect(0.12, 0.3, -0.2, -0.15),
    rect(0.12, 0.45, 0, -0.075),
    rect(0.12, 0.6, 0.2, 0)
  ],
  chevron: () => [
    poly([
      [-0.34, 0.26],
      [-0.16, 0.26],
      [0.06, 0],
      [-0.16, -0.26],
      [-0.34, -0.26],
      [-0.12, 0]
    ]),
    poly([
      [-0.04, 0.26],
      [0.14, 0.26],
      [0.36, 0],
      [0.14, -0.26],
      [-0.04, -0.26],
      [0.18, 0]
    ])
  ],
  dot: () => [circle(0.2)],
  bolt: () => [
    poly([
      [0.08, 0.36],
      [-0.22, -0.02],
      [-0.02, -0.02],
      [-0.1, -0.36],
      [0.22, 0.06],
      [0.02, 0.06]
    ])
  ],
  key: () => [
    circle(0.16, -0.16, 0, 0.07),
    rect(0.42, 0.09, 0.14, 0),
    rect(0.07, 0.15, 0.3, -0.09),
    rect(0.07, 0.11, 0.17, -0.07)
  ],
  wave: () => [poly([...waveEdge(0.05), ...waveEdge(-0.07).reverse()])],
  star: () => [
    poly(
      range(10).map((i) => {
        const r = i % 2 ? 0.15 : 0.36;
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        return [Math.cos(a) * r, Math.sin(a) * r];
      })
    )
  ],
  check: () => [
    poly([
      [-0.32, 0.02],
      [-0.19, 0.15],
      [-0.07, 0.03],
      [0.2, 0.3],
      [0.33, 0.17],
      [-0.07, -0.23]
    ])
  ]
};

const markGeo = (name) =>
  memo(`mark:${name}`, () => {
    const geo = new THREE.ExtrudeGeometry(marks[name](), {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 1,
      curveSegments: 16
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.015, 0);
    return geo;
  });

// Archetypes
// Each one builds a body inside group g and returns its repeated parts, the emblem anchor,
// and optionally the piece an action spins.
const archetypes = {
  tower: (g, m, p) => {
    const h = p.h ?? 2.1;
    const w = 1.3;
    const d = 1.1;
    const n = p.n ?? 4;
    const pitch = (h - 0.55) / n;
    add(g, slab(w + 0.14, 0.12, d + 0.14, 0.06), m.trim);
    add(g, slab(w, h, d, 0.1), m.body, [0, 0.1, 0]);
    add(g, slab(w + 0.08, 0.12, d + 0.08, 0.07), m.deep, [0, h + 0.06, 0]);
    range(5).forEach((i) =>
      add(g, slab(0.05, h * 0.55, 0.07, 0.02), m.trim, [
        w / 2,
        h * 0.3,
        -0.3 + i * 0.15
      ])
    );
    const parts = range(n).map((i) => {
      const bay = group(g, [0, 0.42 + i * pitch, d / 2]);
      add(
        bay,
        slab(w - 0.24, pitch * 0.64, 0.07, 0.03),
        p.drawers ? m.deep : m.trim,
        [0, 0, 0]
      );
      add(
        bay,
        slab(0.16, 0.05, 0.04, 0.015),
        m.light,
        [w / 2 - 0.3, pitch * 0.3, 0.05],
        [],
        false
      );
      if (p.drawers)
        add(
          bay,
          slab(0.3, 0.05, 0.04, 0.015),
          m.accent,
          [-0.12, pitch * 0.3, 0.05],
          [],
          false
        );
      return bay;
    });
    if (p.pod) {
      const pod = group(g, [w / 2 + 0.5, 0, 0.1]);
      add(pod, slab(0.56, 1.1, 0.62, 0.08), m.deep);
      add(
        pod,
        slab(0.12, 0.05, 0.04, 0.015),
        m.light,
        [0, 0.85, 0.32],
        [],
        false
      );
      add(pod, slab(0.6, 0.08, 0.66, 0.05), m.accent, [0, 1.1, 0]);
      link(g, [w / 2 - 0.05, 0.5, 0.1], [w / 2 + 0.25, 0.5, 0.1], 0.06, m.trim);
      parts.push(pod);
    }
    return { parts, top: [0, h + 0.18, 0] };
  },

  rack: (g, m, p) => {
    const n = p.n ?? 4;
    const uh = 0.28;
    const gap = 0.07;
    const w = 1.7;
    const d = 1.3;
    const H = n * (uh + gap) + 0.12;
    [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ].forEach(([sx, sz]) =>
      add(g, slab(0.12, H + 0.1, 0.12, 0.03), m.trim, [
        sx * (w / 2 + 0.02),
        0,
        sz * (d / 2 - 0.04)
      ])
    );
    add(g, slab(w + 0.22, 0.1, d + 0.06, 0.04), m.trim, [0, H, 0]);
    const parts = range(n).map((i) => {
      const u = group(g, [0, 0.1 + i * (uh + gap), 0]);
      add(u, slab(w - 0.08, uh, d - 0.12, 0.04), p.chips ? m.deep : m.body);
      add(
        u,
        slab(w - 0.6, 0.05, 0.03, 0.015),
        m.light,
        [-0.14, uh * 0.5 - 0.025, (d - 0.12) / 2],
        [],
        false
      );
      add(u, slab(0.2, uh * 0.56, 0.04, 0.02), m.accent, [
        w / 2 - 0.3,
        uh * 0.22,
        (d - 0.12) / 2
      ]);
      if (p.chips)
        range(3).forEach((k) =>
          add(u, slab(0.06, uh * 0.6, 0.5, 0.02), m.trim, [
            w / 2 - 0.04,
            uh * 0.2,
            -0.35 + k * 0.3
          ])
        );
      return u;
    });
    return { parts, top: [0, H + 0.1, 0] };
  },

  cylinder: (g, m, p) => {
    const n = p.n ?? 3;
    const r = 0.92;
    const dh = 0.44;
    const gap = 0.07;
    const f = r * Math.SQRT1_2;
    const parts = range(n).map((i) => {
      const s = group(g, [0, i * (dh + gap), 0]);
      add(s, disc(r, dh, 0.05), m.body);
      add(s, disc(r + 0.012, 0.05, 0.02), m.deep, [0, dh * 0.34, 0]);
      add(
        s,
        slab(0.3, 0.05, 0.04, 0.015),
        m.light,
        [f, dh * 0.66, f],
        [0, Math.PI / 4, 0],
        false
      );
      if (i < n - 1)
        add(g, disc(r - 0.12, gap + 0.02, 0.01), m.trim, [
          0,
          i * (dh + gap) + dh - 0.01,
          0
        ]);
      return s;
    });
    return { parts, top: [0, n * (dh + gap) - gap, 0] };
  },

  tray: (g, m, p) => {
    const n = p.n ?? 4;
    const th = 0.18;
    const gap = 0.14;
    add(g, slab(1.6, 0.1, 1.2, 0.05), m.trim);
    const parts = range(n).map((i) => {
      const t = group(g, [i % 2 ? 0.06 : -0.06, 0.1 + i * (th + gap), 0]);
      add(t, slab(1.9, th, 1.45, 0.08), i % 2 ? m.deep : m.body);
      add(
        t,
        slab(1.0, 0.05, 0.03, 0.015),
        m.light,
        [-0.2, th * 0.5 - 0.025, 0.725],
        [],
        false
      );
      add(t, slab(0.08, th * 0.7, 0.5, 0.02), m.accent, [0.95, th * 0.15, 0]);
      if (i < n - 1)
        [-0.6, 0.6].forEach((x) =>
          add(g, slab(0.14, gap + 0.02, 0.9, 0.02), m.trim, [
            x,
            0.1 + i * (th + gap) + th - 0.01,
            0
          ])
        );
      return t;
    });
    return { parts, top: [0, 0.1 + n * (th + gap) - gap, 0] };
  },

  hub: (g, m, p) => {
    const n = p.n ?? 6;
    add(g, facet(1.0, 0.5, 8), m.body);
    add(g, facet(0.66, 0.34, 8), m.deep, [0, 0.5, 0]);
    add(g, torus(0.8, 0.03), m.light, [0, 0.5, 0], [Math.PI / 2, 0, 0], false);
    const parts = range(n).map((i) => {
      const a = (i / n) * TAU + Math.PI / n;
      const fin = group(
        g,
        [Math.sin(a) * 1.02, 0.06, Math.cos(a) * 1.02],
        [0, a, 0]
      );
      add(fin, slab(0.1, 0.36, 0.42, 0.03), m.trim);
      add(fin, slab(0.11, 0.05, 0.2, 0.015), m.accent, [0, 0.36, 0.06]);
      return fin;
    });
    return { parts, top: [0, 0.84, 0] };
  },

  gate: (g, m, p) => {
    const h = p.h ?? 1.9;
    const w = p.w ?? 2.1;
    const pw = 0.42;
    const d = 0.9;
    const inner = w - pw * 2;
    const pillars = [-1, 1].map((s) =>
      add(g, slab(pw, h, d, 0.08), m.body, [s * (w / 2 - pw / 2), 0, 0])
    );
    add(g, slab(w + 0.12, 0.38, d + 0.1, 0.08), m.deep, [0, h, 0]);
    add(
      g,
      slab(inner, 0.06, 0.04, 0.02),
      m.light,
      [0, h - 0.08, d / 2 - 0.04],
      [],
      false
    );
    add(g, slab(inner, 0.06, d, 0.02), m.trim);
    [-1, 1].forEach((s) =>
      add(g, slab(0.06, h * 0.6, 0.05, 0.02), m.accent, [
        s * (w / 2 - pw / 2),
        h * 0.2,
        d / 2
      ])
    );
    const n = p.n ?? 0;
    const bars = range(n).map((i) =>
      add(g, rod(0.045, h), m.trim, [
        -inner / 2 + ((i + 1) * inner) / (n + 1),
        0,
        0
      ])
    );
    return { parts: n ? bars : pillars, top: [0, h + 0.38, 0] };
  },

  switch: (g, m, p) => {
    const n = p.n ?? 1;
    const w = Math.max(1.3, n * 0.44 + 0.5);
    add(g, slab(w, 0.7, 1.2, 0.1), m.body);
    add(g, slab(w - 0.2, 0.06, 0.86, 0.04), m.deep, [0, 0.7, 0]);
    const parts = range(n).map((i) => {
      const x = (i - (n - 1) / 2) * 0.44;
      add(g, slab(0.16, 0.05, 0.5, 0.03), m.trim, [x, 0.75, 0]);
      add(g, sphere(0.05), m.light, [x, 0.77, 0.36], [], false);
      const lever = group(g, [x, 0.78, 0], [i % 2 ? 0.5 : -0.5, 0, 0]);
      add(lever, rod(0.04, 0.55), m.trim);
      add(lever, sphere(0.1), m.accent, [0, 0.58, 0]);
      return lever;
    });
    return { parts, top: [0, 0.76, -0.42] };
  },

  shard: (g, m) => {
    add(g, disc(0.78, 0.2, 0.05), m.deep);
    add(g, torus(0.5, 0.03), m.light, [0, 0.24, 0], [Math.PI / 2, 0, 0], false);
    const prism = group(g, [0, 0.52, 0]);
    add(prism, facet(0.62, 1.2, 6), m.body);
    add(prism, facet(0.645, 0.09, 6), m.accent, [0, 0.84, 0]);
    add(prism, facet(0.645, 0.05, 6), m.deep, [0, 0.2, 0]);
    return {
      parts: [prism],
      top: [0, 1.73, 0],
      spin: { target: prism, axis: "y" }
    };
  },

  cluster: (g, m, p) => {
    const n = p.n ?? 9;
    const cols = Math.ceil(Math.sqrt(n));
    const size = cols * 0.62 + 0.32;
    const heights = [0.9, 1.3, 0.7, 1.1, 1.5, 0.8, 1.2, 0.6, 1.0];
    add(g, slab(size, 0.18, size, 0.08), m.deep);
    const parts = range(n).map((i) => {
      const x = ((i % cols) - (cols - 1) / 2) * 0.62;
      const z = (Math.floor(i / cols) - (cols - 1) / 2) * 0.62;
      const h = heights[i % 9] * (p.tall ?? 1);
      const node = group(g, [x, 0.18, z]);
      add(node, slab(0.48, h, 0.48, 0.06), m.body);
      add(node, slab(0.5, 0.05, 0.5, 0.05), m.accent, [0, h * 0.72, 0]);
      add(
        node,
        slab(0.16, 0.04, 0.03, 0.01),
        m.light,
        [0, h * 0.4, 0.245],
        [],
        false
      );
      return node;
    });
    return { parts, top: [0, 0.18 + 1.5 * (p.tall ?? 1) + 0.05, 0] };
  },

  clock: (g, m) => {
    add(g, disc(1.0, 0.42, 0.1), m.body);
    add(g, disc(0.84, 0.06, 0.02), m.paper, [0, 0.42, 0]);
    add(g, torus(0.86, 0.035), m.deep, [0, 0.46, 0], [Math.PI / 2, 0, 0]);
    range(12).forEach((i) => {
      const a = (i / 12) * TAU;
      add(
        g,
        slab(i % 3 ? 0.04 : 0.08, 0.03, 0.14, 0.01),
        i % 3 ? m.trim : m.accent,
        [Math.sin(a) * 0.7, 0.48, Math.cos(a) * 0.7],
        [0, a, 0],
        false
      );
    });
    const hour = group(g, [0, 0.5, 0], [0, 0.9, 0]);
    add(hour, slab(0.08, 0.04, 0.42, 0.02), m.trim, [0, 0, 0.17]);
    const minute = group(g, [0, 0.54, 0], [0, -2.2, 0]);
    add(minute, slab(0.06, 0.04, 0.62, 0.02), m.light, [0, 0, 0.27], [], false);
    add(g, disc(0.08, 0.14, 0.02), m.trim, [0, 0.46, 0]);
    add(
      g,
      slab(0.36, 0.05, 0.03, 0.015),
      m.light,
      [0.64, 0.24, 0.64],
      [0, Math.PI / 4, 0],
      false
    );
    return {
      parts: [hour, minute],
      top: [0, 0.62, 0],
      spin: { target: minute, axis: "y" }
    };
  },

  columns: (g, m, p) => {
    const n = p.n ?? 5;
    const free = [1.4, 0.9, 1.8, 1.1, 1.6, 1.0, 1.3];
    const hs = range(n).map((i) =>
      p.sorted ? 1.9 - i * (1.3 / Math.max(n - 1, 1)) : free[i % free.length]
    );
    add(g, slab(n * 0.42 + 0.34, 0.14, 1.1, 0.06), m.trim);
    const parts = range(n).map((i) => {
      const col = group(g, [(i - (n - 1) / 2) * 0.42, 0.14, 0]);
      add(col, slab(0.34, hs[i], 0.9, 0.06), i % 2 ? m.deep : m.body);
      add(
        col,
        slab(0.2, 0.05, 0.03, 0.015),
        m.light,
        [0, hs[i] - 0.18, 0.45],
        [],
        false
      );
      if (p.sorted && i === 0)
        add(col, slab(0.36, 0.08, 0.92, 0.04), m.accent, [0, hs[i], 0]);
      return col;
    });
    return { parts, top: [0, Math.max(...hs) + 0.14, 0] };
  },

  nodes: (g, m, p) => {
    const dag = p.layout === "dag";
    if (dag) add(g, slab(2.4, 0.14, 1.5, 0.08), m.deep);
    else add(g, disc(1.15, 0.14, 0.04), m.deep);
    const pts = dag
      ? [
          [-0.9, 0.55, 0],
          [0, 0.95, -0.42],
          [0, 0.55, 0.42],
          [0.9, 0.75, 0]
        ]
      : [
          [0, 1.25, 0],
          [-0.72, 0.62, -0.3],
          [0.62, 0.82, -0.52],
          [0.52, 0.55, 0.6],
          [-0.42, 0.92, 0.62]
        ];
    const edges = dag
      ? [
          [0, 1],
          [0, 2],
          [1, 3],
          [2, 3]
        ]
      : [
          [0, 1],
          [0, 2],
          [0, 3],
          [0, 4],
          [1, 4],
          [2, 3]
        ];
    pts.forEach(([x, y, z]) => link(g, [x, 0.14, z], [x, y, z], 0.03, m.trim));
    edges.forEach(([a, b]) => link(g, pts[a], pts[b], 0.035, m.light));
    const parts = pts.map(([x, y, z], i) => {
      const node = group(g, [x, y, z]);
      if (dag)
        add(
          node,
          slab(0.46, 0.34, 0.46, 0.08),
          i === 3 ? m.accent : m.body,
          [0, -0.17, 0]
        );
      else add(node, sphere(i === 0 ? 0.3 : 0.22), i === 0 ? m.accent : m.body);
      return node;
    });
    return { parts, top: dag ? [-0.9, 0.75, 0] : [0, 1.58, 0] };
  },

  lattice: (g, m, p) => {
    const n = p.n ?? 3;
    const s = 1.5;
    const y0 = 0.26;
    add(g, slab(1.95, 0.2, 1.95, 0.08), m.deep);
    const c = [-s / 2, s / 2];
    const corners = c.flatMap((x) =>
      c.flatMap((z) => [
        [x, y0, z],
        [x, y0 + s, z]
      ])
    );
    corners.forEach(([x, y, z]) => {
      if (y === y0) link(g, [x, y, z], [x, y + s, z], 0.025, m.trim);
      else {
        link(g, [x, y, z], [-x, y, z], 0.025, m.trim);
        link(g, [x, y, z], [x, y, -z], 0.025, m.trim);
      }
    });
    const step = s / (n + 1);
    const parts = range(n).map((ly) => {
      const layer = group(g, [0, y0 + (ly + 1) * step, 0]);
      range(n * n).forEach((k) => {
        const ix = k % n;
        const iz = Math.floor(k / n);
        const lit = (ix + iz + ly) % 4 === 0;
        add(
          layer,
          sphere(0.1),
          lit ? m.light : (k + ly) % 3 ? m.body : m.accent,
          [(ix + 1) * step - s / 2, 0, (iz + 1) * step - s / 2],
          [],
          !lit
        );
      });
      return layer;
    });
    return { parts, top: [0, y0 + s + 0.03, 0] };
  },

  cards: (g, m, p) => {
    const n = p.n ?? 5;
    const depth = n * 0.2 + 0.4;
    add(g, slab(1.7, 0.42, depth, 0.08), m.deep);
    add(
      g,
      slab(1.2, 0.05, 0.03, 0.015),
      m.light,
      [0, 0.18, depth / 2],
      [],
      false
    );
    const parts = range(n).map((i) => {
      const t = i - (n - 1) / 2;
      const card = group(
        g,
        [p.fan ? t * 0.08 : 0, 0.12, t * 0.2],
        [0, 0, p.fan ? -t * 0.16 : 0]
      );
      add(card, slab(1.36, 1.2, 0.05, 0.03), m.paper);
      add(card, slab(0.36, 0.16, 0.05, 0.03), i % 2 ? m.body : m.accent, [
        ((i % 3) - 1) * 0.4,
        1.2,
        0
      ]);
      add(
        card,
        slab(0.9, 0.04, 0.052, 0.01),
        m.trim,
        [-0.14, 0.95, 0],
        [],
        false
      );
      return card;
    });
    return { parts, top: [0, 1.6, 0] };
  },

  queue: (g, m, p) => {
    const n = p.n ?? 5;
    const L = p.log ? 2.6 : 2.3;
    add(g, slab(L, 0.22, 1.0, 0.08), m.deep);
    [-0.48, 0.48].forEach((z) =>
      add(g, slab(L, 0.34, 0.1, 0.03), m.trim, [0, 0, z])
    );
    add(g, slab(0.24, 0.8, 1.12, 0.06), m.accent, [L / 2 - 0.12, 0, 0]);
    add(
      g,
      slab(0.05, 0.36, 0.04, 0.015),
      m.light,
      [L / 2 - 0.12, 0.3, 0.56],
      [],
      false
    );
    const seg = p.log ? (L - 0.3) / n : 0.44;
    const parts = range(n).map((i) => {
      const x = p.log ? -L / 2 + 0.05 + seg * (i + 0.5) : L / 2 - 0.5 - i * seg;
      const block = group(g, [x, 0.22, 0]);
      add(
        block,
        slab(p.log ? seg - 0.03 : 0.34, p.log ? 0.3 : 0.42, 0.66, 0.05),
        i % 2 && p.log ? m.paper : m.body
      );
      return block;
    });
    return { parts, top: [-L / 2 + 0.5, 0.22, 0] };
  },

  fan: (g, m, p) => {
    const n = p.n ?? 4;
    add(g, disc(0.42, 0.22, 0.06), m.deep);
    add(g, rod(0.11, 1.2), m.trim, [0, 0.22, 0]);
    add(g, disc(0.34, 0.26, 0.06), m.body, [0, 1.3, 0]);
    add(
      g,
      torus(0.35, 0.03),
      m.light,
      [0, 1.44, 0],
      [Math.PI / 2, 0, 0],
      false
    );
    const parts = range(n).map((i) => {
      const a = (i / n) * TAU + Math.PI / 4;
      const arm = group(g, [0, 1.36, 0], [0, a, 0]);
      add(arm, slab(0.1, 0.08, 0.86, 0.03), m.body, [0, 0, 0.62]);
      add(arm, rod(0.03, 0.3), m.trim, [0, -0.3, 1.02]);
      add(arm, disc(0.2, 0.18, 0.05), m.accent, [0, -0.48, 1.02]);
      add(arm, sphere(0.05), m.light, [0, -0.29, 1.02], [], false);
      return arm;
    });
    return { parts, top: [0, 1.56, 0] };
  },

  crates: (g, m, p) => {
    const n = p.n ?? 6;
    const slots = [
      [-0.42, 0, -0.42],
      [0.42, 0, -0.42],
      [-0.42, 0, 0.42],
      [0.42, 0, 0.42],
      [-0.42, 0.78, -0.42],
      [0.42, 0.78, -0.42],
      [-0.42, 0.78, 0.42],
      [0.42, 0.78, 0.42]
    ];
    add(g, slab(1.86, 0.1, 1.86, 0.06), m.trim);
    const parts = slots.slice(0, n).map(([x, y, z], i) => {
      const crate = group(g, [x, y + 0.1, z]);
      add(crate, slab(0.76, 0.72, 0.76, 0.07), i % 3 === 1 ? m.deep : m.body);
      add(crate, slab(0.78, 0.08, 0.78, 0.07), m.accent, [0, 0.5, 0]);
      add(
        crate,
        slab(0.2, 0.04, 0.03, 0.01),
        m.light,
        [0, 0.24, 0.385],
        [],
        false
      );
      return crate;
    });
    return { parts, top: [0, (n > 4 ? 1.6 : 0.82) + 0.02, 0] };
  },

  pipeline: (g, m, p) => {
    const n = p.n ?? 3;
    const heights = [1.0, 1.45, 0.8, 1.2];
    const span = 2.2;
    const xs = range(n).map((i) => -span / 2 + (i * span) / Math.max(n - 1, 1));
    xs.slice(1).forEach((x, i) => {
      link(g, [xs[i], 0.45, 0], [x, 0.45, 0], 0.1, m.trim);
      if (p.flow) link(g, [xs[i], 0.45, 0.1], [x, 0.45, 0.1], 0.03, m.light);
      else
        add(
          g,
          torus(0.12, 0.025),
          m.light,
          [(xs[i] + x) / 2, 0.45, 0],
          [0, Math.PI / 2, 0],
          false
        );
    });
    const parts = xs.map((x, i) => {
      const h = heights[i % heights.length];
      const st = group(g, [x, 0, 0]);
      add(st, slab(0.6, h, 0.78, 0.08), m.body);
      add(st, slab(0.64, 0.1, 0.82, 0.06), i === n - 1 ? m.accent : m.deep, [
        0,
        h,
        0
      ]);
      add(
        st,
        slab(0.3, 0.05, 0.03, 0.015),
        m.light,
        [0, h - 0.25, 0.39],
        [],
        false
      );
      return st;
    });
    return {
      parts,
      top: [xs[n - 1], heights[(n - 1) % heights.length] + 0.1, 0]
    };
  },

  silo: (g, m) => {
    add(g, disc(0.88, 1.72, 0.08), m.body);
    const cap = add(g, dome(0.88), m.deep, [0, 1.72, 0]);
    cap.scale.y = 0.45;
    const f = 0.89 * Math.SQRT1_2;
    add(
      g,
      slab(0.3, 0.5, 0.06, 0.03),
      m.accent,
      [f, 0.2, f],
      [0, Math.PI / 4, 0]
    );
    add(g, sphere(0.06), m.light, [f, 1.5, f], [], false);
    const parts = [0.42, 0.9, 1.38].map((y) =>
      add(g, torus(0.9, 0.035), m.trim, [0, y, 0], [Math.PI / 2, 0, 0])
    );
    return { parts, top: [0, 2.12, 0] };
  },

  basin: (g, m, p) => {
    const n = p.n ?? 4;
    const wall = memo(
      "basin-wall",
      () =>
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(1.04, 0.56),
            new THREE.Vector2(1.04, 0.2),
            new THREE.Vector2(0, 0.2),
            new THREE.Vector2(0, 0),
            new THREE.Vector2(1.22, 0),
            new THREE.Vector2(1.22, 0.56),
            new THREE.Vector2(1.04, 0.56)
          ],
          56
        )
    );
    add(g, wall, m.body);
    add(g, torus(1.13, 0.05), m.deep, [0, 0.56, 0], [Math.PI / 2, 0, 0]);
    add(g, disc(1.04, 0.22, 0.01), m.accent, [0, 0.2, 0]);
    add(g, sphere(0.06), m.light, [0.8, 0.6, 0.8], [], false);
    const spots = [
      [-0.45, -0.2],
      [0.3, -0.45],
      [0.4, 0.3],
      [-0.2, 0.45],
      [0, 0]
    ];
    const parts = spots
      .slice(0, n)
      .map(([x, z], i) =>
        add(g, slab(0.3, 0.1, 0.3, 0.04), m.paper, [x, 0.4, z], [0, i * 0.5, 0])
      );
    return { parts, top: [0, 0.62, 0] };
  },

  ring: (g, m, p) => {
    const n = p.n ?? 5;
    add(g, disc(1.2, 0.16, 0.05), m.deep);
    const parts = range(n).map((i) => {
      const a = (i / n) * TAU + Math.PI / 4;
      const tall = i === 0 && !p.core;
      const node = group(g, [Math.sin(a) * 0.9, 0.16, Math.cos(a) * 0.9]);
      add(
        node,
        slab(0.34, tall ? 1.15 : 0.8, 0.34, 0.06),
        tall ? m.accent : m.body
      );
      add(
        node,
        slab(0.16, 0.04, 0.16, 0.03),
        m.light,
        [0, tall ? 1.15 : 0.8, 0],
        [],
        false
      );
      return node;
    });
    if (p.core) {
      const core = group(g, [0, 0.8, 0]);
      add(core, sphere(0.36), m.accent);
      add(
        core,
        torus(0.5, 0.025),
        m.light,
        [],
        [Math.PI / 2 - 0.3, 0, 0.2],
        false
      );
      parts.forEach((node) =>
        link(
          g,
          [0, 0.8, 0],
          [node.position.x, 0.75, node.position.z],
          0.025,
          m.trim
        )
      );
      return { parts, top: [0, 1.2, 0], spin: { target: core, axis: "y" } };
    }
    add(g, disc(0.4, 0.06, 0.02), m.light, [0, 0.16, 0], [], false);
    return { parts, top: [0, 0.24, 0] };
  },

  lock: (g, m) => {
    add(g, slab(1.36, 1.1, 0.74, 0.14), m.body);
    add(g, slab(1.4, 0.1, 0.78, 0.08), m.deep, [0, 0.5, 0]);
    const shackle = group(g, [0, 1.06, 0]);
    add(shackle, torus(0.4, 0.09, Math.PI), m.trim);
    [-0.4, 0.4].forEach((x) =>
      add(shackle, rod(0.09, 0.2), m.trim, [x, -0.2, 0])
    );
    add(
      g,
      disc(0.12, 0.05, 0.02),
      m.trim,
      [0, 0.74, 0.37],
      [Math.PI / 2, 0, 0]
    );
    add(g, slab(0.07, 0.2, 0.05, 0.02), m.trim, [0, 0.52, 0.38]);
    add(g, slab(0.5, 0.05, 0.03, 0.015), m.light, [0, 0.2, 0.37], [], false);
    add(g, slab(0.07, 0.4, 0.04, 0.02), m.accent, [0.56, 0.6, 0.37]);
    return { parts: [shackle], top: [0, 1.1, 0.2] };
  },

  vault: (g, m) => {
    add(g, slab(1.6, 0.12, 1.4, 0.06), m.trim);
    add(g, slab(1.6, 1.5, 1.3, 0.12), m.body, [0, 0.1, 0]);
    add(g, disc(0.54, 0.1, 0.03), m.deep, [0, 0.82, 0.65], [Math.PI / 2, 0, 0]);
    const dial = group(g, [0, 0.82, 0.74], [Math.PI / 2, 0, 0]);
    add(dial, disc(0.18, 0.08, 0.02), m.accent);
    range(3).forEach((i) =>
      add(
        dial,
        slab(0.05, 0.05, 0.62, 0.015),
        m.trim,
        [0, 0.06, 0],
        [0, (i / 3) * Math.PI, 0]
      )
    );
    [0.55, 1.1].forEach((y) =>
      add(g, slab(0.08, 0.18, 0.08, 0.02), m.trim, [-0.5, y, 0.68])
    );
    add(g, slab(0.44, 0.05, 0.03, 0.015), m.light, [0, 1.4, 0.65], [], false);
    return {
      parts: [dial],
      top: [0, 1.62, 0],
      spin: { target: dial, axis: "y" }
    };
  },

  screen: (g, m, p) => {
    add(g, slab(1.1, 0.12, 0.8, 0.06), m.trim);
    add(g, rod(0.07, 0.72), m.trim, [0, 0.12, 0]);
    const panel = group(g, [0, 1.25, 0], [-0.22, Math.PI / 4, 0], "YXZ");
    add(panel, slab(2.0, 1.26, 0.12, 0.08), m.body, [0, -0.63, -0.06]);
    add(panel, slab(1.82, 1.08, 0.02, 0.04), m.deep, [0, -0.54, 0.06]);
    add(
      panel,
      slab(0.3, 0.04, 0.03, 0.015),
      m.light,
      [0.72, -0.6, 0.06],
      [],
      false
    );
    const at = (w, h, x, y, mat) =>
      add(panel, slab(w, h, 0.03, 0.01), mat, [x, y, 0.08], [], false);
    const styles = {
      bars: () =>
        [0.3, 0.55, 0.42, 0.78, 0.62, 0.9].map((h, i) =>
          at(0.16, h, -0.6 + i * 0.24, -0.46, i === 3 ? m.accent : m.paper)
        ),
      lines: () =>
        [1.4, 0.9, 1.2, 0.6, 1.3, 1.0].map((w, i) =>
          at(
            w,
            0.07,
            -0.78 + w / 2,
            0.32 - i * 0.14,
            i === 2 ? m.accent : m.paper
          )
        ),
      waterfall: () =>
        [
          [1.4, 0],
          [0.7, 0.1],
          [0.5, 0.35],
          [0.9, 0.3],
          [0.3, 0.95]
        ].map(([w, x], i) =>
          at(
            w,
            0.1,
            -0.78 + x + w / 2,
            0.3 - i * 0.17,
            i === 3 ? m.accent : m.paper
          )
        ),
      curve: () =>
        range(9).map((i) =>
          at(
            0.12,
            0.08,
            -0.72 + i * 0.18,
            0.3 - (1 - Math.exp(-i * 0.4)) * 0.7,
            i === 8 ? m.accent : m.paper
          )
        ),
      grid: () =>
        range(12).map((i) =>
          at(
            0.3,
            0.2,
            -0.6 + (i % 4) * 0.4,
            0.22 - Math.floor(i / 4) * 0.3,
            i === 6 ? m.accent : m.paper
          )
        ),
      wave: () =>
        range(11).map((i) =>
          at(
            0.1,
            0.1,
            -0.75 + i * 0.15,
            -0.15 + Math.sin(i * 0.9) * 0.28 + (i > 6 ? (i - 6) * 0.08 : 0),
            i > 7 ? m.accent : m.paper
          )
        )
    };
    return { parts: styles[p.style ?? "bars"](), top: [0, 1.4, 0] };
  },

  monolith: (g, m) => {
    add(g, slab(1.3, 0.12, 0.8, 0.06), m.trim);
    add(g, slab(1.0, 2.3, 0.55, 0.08), m.body, [0, 0.12, 0]);
    add(g, slab(1.04, 0.1, 0.59, 0.05), m.accent, [0, 2.42, 0]);
    add(g, slab(0.06, 1.7, 0.03, 0.02), m.light, [0.28, 0.4, 0.28], [], false);
    add(g, slab(0.46, 0.46, 0.03, 0.04), m.deep, [-0.12, 1.5, 0.28]);
    add(g, slab(0.46, 0.08, 0.03, 0.02), m.deep, [-0.12, 1.2, 0.28]);
    return { parts: [], top: [0, 2.52, 0] };
  },

  chip: (g, m, p) => {
    add(g, slab(2.0, 0.2, 2.0, 0.1), m.deep);
    range(24).forEach((i) => {
      const side = Math.floor(i / 6);
      const t = ((i % 6) - 2.5) * 0.24;
      const pos = [
        [t, 1.0],
        [1.0, t],
        [t, -1.0],
        [-1.0, t]
      ][side];
      add(
        g,
        slab(side % 2 ? 0.2 : 0.08, 0.06, side % 2 ? 0.08 : 0.2, 0.015),
        m.trim,
        [pos[0], 0.2, pos[1]],
        [],
        false
      );
    });
    add(g, slab(1.2, 0.3, 1.2, 0.08), m.body, [0, 0.2, 0]);
    add(g, sphere(0.06), m.accent, [0.82, 0.22, 0.82]);
    const n = p.fins ?? 0;
    if (!n) {
      add(g, slab(0.74, 0.03, 0.74, 0.04), m.light, [0, 0.5, 0], [], false);
      return { parts: [], top: [0, 0.54, 0] };
    }
    add(g, slab(1.0, 0.04, 0.04, 0.015), m.light, [0, 0.36, 0.6], [], false);
    const parts = range(n).map((i) =>
      add(g, slab(0.06, 0.6, 1.0, 0.02), m.trim, [
        (i - (n - 1) / 2) * 0.17,
        0.5,
        0
      ])
    );
    add(g, slab(1.06, 0.06, 1.06, 0.04), m.accent, [0, 1.1, 0]);
    return { parts, top: [0, 1.16, 0] };
  },

  device: (g, m, p) => {
    const n = p.n ?? 4;
    if (p.variant === "sensor") {
      add(g, slab(1.0, 0.62, 1.0, 0.14), m.body);
      add(g, dome(0.3), m.accent, [0, 0.62, 0]);
      add(g, slab(0.2, 0.05, 0.03, 0.015), m.light, [0, 0.4, 0.5], [], false);
      const antennas = range(n).map((i) => {
        const ant = group(g, [-0.32 + i * 0.64, 0.62, -0.32]);
        add(ant, rod(0.03, 0.95), m.trim);
        add(ant, sphere(0.07), m.light, [0, 0.98, 0], [], false);
        return ant;
      });
      range(4).forEach((i) =>
        add(g, slab(0.05, 0.3, 0.06, 0.02), m.trim, [0.5, 0.16, -0.3 + i * 0.2])
      );
      return { parts: antennas, top: [0.3, 0.64, 0.3] };
    }
    const phone = p.variant === "phone";
    const [w, h] = phone ? [0.86, 1.66] : [2.0, 1.28];
    if (phone) add(g, slab(1.1, 0.18, 0.7, 0.08), m.body);
    else {
      add(g, slab(0.9, 0.08, 0.6, 0.05), m.trim);
      add(g, slab(0.12, 0.62, 0.12, 0.04), m.trim, [0, 0.08, 0]);
    }
    const panel = group(
      g,
      phone ? [0, 0.12, 0] : [0, 0.62, 0],
      [phone ? -0.26 : -0.1, Math.PI / 4, 0],
      "YXZ"
    );
    add(
      panel,
      slab(w, h, 0.1, phone ? 0.12 : 0.06),
      phone ? m.trim : m.body,
      [0, 0, -0.05]
    );
    add(panel, slab(w - 0.12, h - 0.14, 0.02, 0.05), m.paper, [0, 0.07, 0.05]);
    add(
      panel,
      slab(w - 0.12, 0.12, 0.022, 0.02),
      m.body,
      [0, h - 0.19, 0.05],
      [],
      false
    );
    add(
      panel,
      slab(0.14, 0.05, 0.03, 0.015),
      m.light,
      [w / 2 - 0.16, h - 0.16, 0.06],
      [],
      false
    );
    const rows = Math.max(n, 1);
    const parts = range(rows).map((i) => {
      const bh = (h - 0.5) / rows - 0.06;
      return add(
        panel,
        slab((w - 0.3) * (i % 2 ? 0.7 : 1), bh, 0.025, 0.02),
        i === 0 ? m.accent : m.deep,
        [
          -(w - 0.3) * (i % 2 ? 0.15 : 0),
          h - 0.32 - (i + 1) * (bh + 0.06),
          0.06
        ],
        [],
        false
      );
    });
    return { parts, top: phone ? [0.4, 0.2, -0.1] : [0, 1.95, 0] };
  },

  beacon: (g, m, p) => {
    add(g, slab(1.2, 0.3, 1.2, 0.1), m.body);
    add(g, slab(0.8, 0.2, 0.8, 0.08), m.deep, [0, 0.3, 0]);
    add(g, slab(0.36, 0.05, 0.03, 0.015), m.light, [0, 0.14, 0.6], [], false);
    if (p.top === "siren") {
      add(g, disc(0.5, 0.12, 0.03), m.trim, [0, 0.5, 0]);
      const lamp = group(g, [0, 0.62, 0]);
      add(lamp, dome(0.42), m.light, [], [], false);
      range(4).forEach((i) =>
        add(
          lamp,
          torus(0.44, 0.02, Math.PI),
          m.trim,
          [],
          [0, (i / 4) * Math.PI, 0]
        )
      );
      add(g, sphere(0.06), m.accent, [0, 1.08, 0]);
      return {
        parts: [lamp],
        top: [0, 1.1, 0],
        spin: { target: lamp, axis: "y" }
      };
    }
    add(g, rod(0.08, 1.1), m.trim, [0, 0.5, 0]);
    const head = group(g, [0, 1.6, 0], [0.55, Math.PI / 4, 0], "YXZ");
    if (p.top === "dish") {
      add(head, dish(0.62, 0.22), m.body);
      add(head, rod(0.025, 0.42), m.trim);
      add(head, sphere(0.07), m.light, [0, 0.44, 0], [], false);
      add(head, torus(0.62, 0.03), m.accent, [0, 0.22, 0], [Math.PI / 2, 0, 0]);
    } else {
      add(head, rod(0.035, 0.5), m.trim);
      [0.12, 0.28].forEach((y, i) =>
        link(
          head,
          [-0.34 + i * 0.1, y, 0],
          [0.34 - i * 0.1, y, 0],
          0.025,
          m.trim
        )
      );
      add(head, sphere(0.09), m.light, [0, 0.54, 0], [], false);
      add(head, torus(0.18, 0.02), m.accent, [0, 0.54, 0], [Math.PI / 2, 0, 0]);
    }
    return {
      parts: [head],
      top: [0, 0.5, 0],
      spin: { target: head, axis: "y" }
    };
  },

  globe: (g, m, p) => {
    const n = p.n ?? 3;
    add(g, disc(0.52, 0.2, 0.05), m.deep);
    add(g, rod(0.07, 0.36), m.trim, [0, 0.2, 0]);
    add(g, sphere(0.82), m.body, [0, 1.36, 0]);
    add(g, torus(0.83, 0.02), m.deep, [0, 1.36, 0], [Math.PI / 2, 0, 0]);
    add(g, torus(0.83, 0.02), m.deep, [0, 1.36, 0], [0, Math.PI / 4, 0]);
    const ring = group(g, [0, 1.36, 0], [0.36, 0, 0.22]);
    add(ring, torus(1.14, 0.035), m.accent, [], [Math.PI / 2, 0, 0]);
    const parts = range(n).map((i) => {
      const a = (i / n) * TAU;
      return add(
        ring,
        sphere(0.09),
        m.light,
        [Math.sin(a) * 1.14, 0, Math.cos(a) * 1.14],
        [],
        false
      );
    });
    return { parts, top: [0, 2.2, 0], spin: { target: ring, axis: "y" } };
  }
};

export const archetypeNames = Object.keys(archetypes);
export const markNames = Object.keys(marks);

// Model assembly
const P = config.plinth;

const buildPorts = (root, mats, list, dir) =>
  list.map((port, index) => {
    const offset = (index - (list.length - 1) / 2) * P.portSpacing;
    const y = P.height * 0.5;
    const outward =
      dir === "in" ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const face = P.size / 2;
    const base = dir === "in" ? [offset, y, face] : [face, y, -offset];
    const rot = dir === "in" ? [Math.PI / 2, 0, 0] : [0, 0, -Math.PI / 2];
    const inner = standard(
      dir === "in" ? config.palette.paper : mats.accent.color,
      {
        roughness: 0.3,
        emissive: dir === "in" ? config.palette.paper : mats.accent.color,
        emissiveIntensity: 0
      }
    );
    const collar = add(
      root,
      disc(0.12, 0.07, 0.02),
      mats.trim,
      base,
      rot,
      false
    );
    add(collar, disc(0.075, 0.03, 0.008), inner, [0, 0.06, 0], [], false);
    const tip = new THREE.Vector3(...base).addScaledVector(outward, 0.09);
    return { ...port, dir, index, collar, inner, pos: tip, normal: outward };
  });

export const buildModel = (component, typeIndex, palette) => {
  const params = {
    ...component.model,
    ...(component.types[typeIndex]?.model ?? {})
  };
  const mats = makeMaterials(palette);
  const root = new THREE.Group();
  add(root, slab(P.size, P.height, P.size, 0.16), mats.plinth);
  add(
    root,
    slab(P.size + 0.03, 0.06, P.size + 0.03, 0.17),
    mats.band,
    [0, P.height * 0.32, 0],
    [],
    false
  );
  add(
    root,
    dome(0.08),
    mats.light,
    [P.size / 2 - 0.22, P.height, P.size / 2 - 0.22],
    [],
    false
  );

  const body = group(root, [0, P.height, 0]);
  const built = archetypes[params.kind](body, mats, params);
  const mark = params.mark ? group(body, built.top, [0, Math.PI / 4, 0]) : null;
  if (mark) add(mark, markGeo(params.mark), mats.accent);

  const ports = [
    ...buildPorts(root, mats, component.inputs, "in"),
    ...buildPorts(root, mats, component.outputs, "out")
  ];

  const box = new THREE.Box3().setFromObject(root);
  const s = Math.max(
    ...[box.min.x, box.max.x, box.min.z, box.max.z].map(Math.abs)
  );
  const bodyBox = new THREE.Box3().setFromObject(body);

  return {
    root,
    body,
    mats,
    palette,
    ports,
    parts: built.parts,
    top: new THREE.Vector3(...built.top).add(body.position),
    spin:
      built.spin ??
      (mark ? { target: mark, axis: "y" } : { target: body, axis: "y" }),
    extent: { s, y0: box.min.y, y1: box.max.y },
    bodyBox,
    ctx: gsap.context(() => {}),
    stateTween: null
  };
};

export const disposeModel = (model) => {
  model.ctx.revert();
  model.stateTween?.kill();
  if (typeof model.disposeCustom === "function") {
    try {
      model.disposeCustom();
    } catch {
      // ignore custom disposal error
    }
  }
  const materials = new Set();
  model.root.traverse((o) => {
    if (o.material) materials.add(o.material);
  });
  Object.values(model.mats).forEach((mat) => materials.add(mat));
  materials.forEach((mat) => mat.dispose());
  model.root.removeFromParent();
};

// State
export const applyState = (model, level, reduced) => {
  const color = config.palette.levels[level];
  const pattern = config.lamp[level];
  const { light } = model.mats;
  model.stateTween?.kill();
  light.color.set(color);
  light.emissive.set(level === "off" ? "#000000" : color);
  light.emissiveIntensity = pattern.peak;
  model.stateTween =
    !reduced && pattern.period
      ? gsap.to(light, {
          emissiveIntensity: pattern.low,
          duration: pattern.period / 2,
          repeat: -1,
          yoyo: true,
          ease: level === "crit" ? "steps(1)" : "sine.inOut",
          onUpdate: hooks.render
        })
      : null;
  hooks.render();
};

export const highlightPort = (port, on) => {
  if (!port) return;
  port.inner.emissiveIntensity = on ? 1.1 : 0;
  port.collar.scale.setScalar(on ? 1.25 : 1);
  hooks.render();
};

// Motion
const timeline = (model) => {
  const tl = gsap.timeline({
    onUpdate: hooks.render,
    onComplete: hooks.render
  });
  model.ctx.add(() => tl);
  return tl;
};

const transient = (model, color, opacity) =>
  standard(color, {
    transparent: true,
    opacity,
    depthWrite: false,
    emissive: color,
    emissiveIntensity: 0.35,
    roughness: 0.4
  });

const discard = (obj) => {
  obj.removeFromParent();
  obj.traverse((o) => {
    if (o.isMesh) o.material.dispose();
  });
  hooks.render();
};

const ghost = (model) => {
  const g = model.body.clone(true);
  g.traverse((o) => {
    if (o.isMesh) {
      o.material = transient(model, model.palette.accent, 0.42);
      o.castShadow = false;
    }
  });
  model.root.add(g);
  return g;
};

const opacityOf = (obj) => {
  const mats = [];
  obj.traverse((o) => {
    if (o.isMesh) mats.push(o.material);
  });
  return mats;
};

const band = (model, color) => {
  const size = model.bodyBox.getSize(new THREE.Vector3());
  const mesh = new THREE.Mesh(
    slab(size.x + 0.24, 0.05, size.z + 0.24, 0.08),
    transient(model, color, 0)
  );
  model.body.add(mesh);
  return {
    mesh,
    from: model.bodyBox.min.y - model.body.position.y,
    to: model.bodyBox.max.y - model.body.position.y
  };
};

const accentFlash = (tl, model, at = 0) =>
  tl
    .to(model.mats.accent, { emissiveIntensity: 0.9, duration: 0.18 }, at)
    .to(model.mats.accent, { emissiveIntensity: 0, duration: 0.5 }, at + 0.4);

const D = () => config.motion.action;

const effects = {
  pulse: (model, tl) =>
    tl
      .to(model.body.scale, {
        x: 1.03,
        y: 1.06,
        z: 1.03,
        duration: 0.18,
        ease: "power2.out"
      })
      .to(model.body.scale, {
        x: 1,
        y: 1,
        z: 1,
        duration: 0.55,
        ease: "power3.out"
      }),

  compress: (model, tl) =>
    tl
      .to(model.body.scale, {
        y: 0.86,
        x: 1.04,
        z: 1.04,
        duration: D() * 0.35,
        ease: "power2.in"
      })
      .to(model.body.scale, {
        y: 1,
        x: 1,
        z: 1,
        duration: D() * 0.6,
        ease: "power3.out"
      }),

  spin: (model, tl) =>
    tl.to(model.spin.target.rotation, {
      [model.spin.axis]: `+=${TAU}`,
      duration: D(),
      ease: "power2.inOut"
    }),

  replicate: (model, tl) => {
    const g = ghost(model);
    return tl
      .fromTo(
        g.position,
        { x: 0, z: 0 },
        { x: -0.7, z: -0.7, duration: D(), ease: "power2.out" }
      )
      .to(
        opacityOf(g),
        { opacity: 0, duration: D() * 0.5, ease: "none" },
        D() * 0.5
      )
      .add(() => discard(g));
  },

  scale: (model, tl) => {
    const ghosts = [1, -1].map((s) => [ghost(model), s]);
    ghosts.forEach(([g, s]) => {
      g.scale.setScalar(0.45);
      tl.fromTo(
        g.position,
        { x: 0, z: 0 },
        { x: s * 1.2, z: -s * 1.2, duration: D(), ease: "power3.out" },
        0
      ).to(opacityOf(g), { opacity: 0, duration: D() * 0.4 }, D() * 0.75);
    });
    return tl.add(() => ghosts.forEach(([g]) => discard(g)));
  },

  evict: (model, tl) => {
    const bits = range(6).map((i) => {
      const mesh = new THREE.Mesh(
        slab(0.14, 0.14, 0.14, 0.03),
        transient(model, model.palette.accent, 1)
      );
      mesh.position.copy(model.top);
      model.root.add(mesh);
      const a = (i / 6) * TAU + 0.4;
      tl.to(
        mesh.position,
        {
          x: model.top.x + Math.sin(a) * 0.9,
          y: model.top.y + 0.5 + (i % 3) * 0.2,
          z: model.top.z + Math.cos(a) * 0.9,
          duration: D(),
          ease: "power2.out"
        },
        i * 0.04
      )
        .to(
          mesh.material,
          { opacity: 0, duration: D() * 0.5 },
          D() * 0.55 + i * 0.04
        )
        .to(mesh.rotation, { x: 2, y: 1.5, duration: D() }, i * 0.04);
      return mesh;
    });
    return tl.add(() => bits.forEach(discard));
  },

  flush: (model, tl) => {
    const b = band(model, model.palette.accent);
    return tl
      .fromTo(
        b.mesh.position,
        { y: b.from },
        { y: b.to, duration: D(), ease: "power1.inOut" },
        0
      )
      .to(b.mesh.material, { opacity: 0.85, duration: 0.2 }, 0)
      .to(b.mesh.material, { opacity: 0, duration: 0.3 }, D() - 0.3)
      .add(() => discard(b.mesh));
  },

  scan: (model, tl) => {
    const b = band(model, config.palette.paper);
    return tl
      .fromTo(
        b.mesh.position,
        { y: b.to },
        { y: b.from, duration: D() * 1.2, ease: "sine.inOut" },
        0
      )
      .to(b.mesh.material, { opacity: 0.8, duration: 0.2 }, 0)
      .to(b.mesh.material, { opacity: 0, duration: 0.3 }, D() * 1.2 - 0.3)
      .add(() => discard(b.mesh));
  },

  shuffle: (model, tl) =>
    model.parts.length
      ? tl.to(
          model.parts.map((p) => p.position),
          {
            x: "+=0.14",
            z: "-=0.14",
            duration: 0.24,
            ease: "power2.out",
            yoyo: true,
            repeat: 1,
            stagger: 0.07
          }
        )
      : effects.pulse(model, tl),

  block: (model, tl) => {
    const wall = new THREE.Mesh(
      slab(P.size - 0.2, 1.2, 0.05, 0.03),
      transient(model, config.palette.levels.crit, 0.5)
    );
    wall.position.set(0, P.height, P.size / 2 + 0.3);
    wall.scale.y = 0.001;
    model.root.add(wall);
    return tl
      .to(wall.scale, { y: 1, duration: 0.3, ease: "power3.out" })
      .to(wall.material, { opacity: 0, duration: 0.4 }, "+=0.45")
      .add(() => discard(wall));
  },

  broadcast: (model, tl) => {
    const rings = range(3).map((i) => {
      const r = new THREE.Mesh(
        torus(0.5, 0.025),
        transient(model, model.palette.accent, 0.9)
      );
      r.position.copy(model.top);
      r.rotation.x = Math.PI / 2;
      model.root.add(r);
      tl.fromTo(
        r.scale,
        { x: 0.3, y: 0.3, z: 0.3 },
        { x: 3, y: 3, z: 3, duration: D(), ease: "power2.out" },
        i * 0.22
      ).to(
        r.material,
        { opacity: 0, duration: D() * 0.7 },
        i * 0.22 + D() * 0.3
      );
      return r;
    });
    return tl.add(() => rings.forEach(discard));
  }
};

export const effectNames = Object.keys(effects);

export const runEffect = (model, fx, reduced) => {
  const tl = timeline(model);
  if (reduced) {
    tl.set(model.mats.accent, { emissiveIntensity: 0.9 }).set(
      model.mats.accent,
      { emissiveIntensity: 0 },
      0.8
    );
    return tl;
  }
  accentFlash(tl, model);
  effects[fx](model, tl);
  return tl;
};

export const sendPacket = (model, port, reduced) => {
  const tl = timeline(model);
  const { packet, packetTravel, packetTrain } = config.motion;
  const far = port.pos.clone().addScaledVector(port.normal, packetTravel);
  const [from, to] = port.dir === "in" ? [far, port.pos] : [port.pos, far];
  const count = reduced ? 1 : packetTrain;
  const packets = range(count).map((i) => {
    const mesh = new THREE.Mesh(
      slab(0.16, 0.16, 0.16, 0.04),
      transient(
        model,
        port.dir === "in" ? config.palette.paper : model.palette.accent,
        reduced ? 1 : 0
      )
    );
    mesh.material.emissiveIntensity = 0.6;
    mesh.position.copy(reduced ? port.pos : from).y -= 0.08;
    model.root.add(mesh);
    if (!reduced) {
      const at = i * 0.2;
      tl.to(mesh.material, { opacity: 1, duration: 0.15 }, at)
        .to(
          mesh.position,
          { x: to.x, z: to.z, duration: packet, ease: "power1.inOut" },
          at
        )
        .to(mesh.material, { opacity: 0, duration: 0.2 }, at + packet - 0.2);
    }
    return mesh;
  });
  tl.set(port.inner, { emissiveIntensity: 1.1 }, 0)
    .set(
      port.inner,
      { emissiveIntensity: 0 },
      reduced ? 0.8 : packet + (count - 1) * 0.2
    )
    .add(
      () => packets.forEach(discard),
      reduced ? 0.8 : packet + (count - 1) * 0.2
    );
  return tl;
};

export const swapIn = (model, reduced) => {
  if (reduced) return;
  const tl = timeline(model);
  tl.from(
    model.body.position,
    { y: P.height - 0.25, duration: config.motion.swap, ease: "power3.out" },
    0
  ).from(
    model.body.scale,
    { y: 0.9, duration: config.motion.swap, ease: "power3.out" },
    0
  );
};

export const turnTo = (model, turn, reduced) => {
  const y = turn * (Math.PI / 2);
  if (reduced) {
    model.root.rotation.y = y;
    hooks.render();
    return;
  }
  model.ctx.add(() =>
    gsap.to(model.root.rotation, {
      y,
      duration: config.motion.turn,
      ease: "power3.inOut",
      onUpdate: hooks.render
    })
  );
};
