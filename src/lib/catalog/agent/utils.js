/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

import {
    THREE,
    QUARKS as Q,
    RoundedBoxGeometry,
    Brush,
    Evaluator,
    SUBTRACTION,
  } from "./config.js";
  
  // Math
  export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  export const ease = (k) => 1 - (1 - clamp(k, 0, 1)) ** 3;
  export const pulse = (t, every, length = 0.14) =>
    every > 0 && t % every < length ? 1 : 0;
  
  // Geometry
  export const box = (w, h, d, r = 0.03) =>
    new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
  export const cyl = (top, bottom, h, segments = 40) =>
    new THREE.CylinderGeometry(top, bottom, h, segments);
  export const ball = (r, sweep = Math.PI) =>
    new THREE.SphereGeometry(r, 40, 24, 0, Math.PI * 2, 0, sweep);
  export const ring = (r, tube) => new THREE.TorusGeometry(r, tube, 12, 56);
  export const lathe = (profile) =>
    new THREE.LatheGeometry(
      profile.map(([x, y]) => new THREE.Vector2(x, y)),
      56,
    );
  export const knob = (r) => new THREE.SphereGeometry(r, 20, 12);
  export const tube = (points, r) =>
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))),
      24,
      r,
      8,
    );
  
  const evaluator = new Evaluator();
  evaluator.useGroups = false;
  
  export const cut = (geometry, cutters) =>
    cutters.reduce((solid, [shape, at = [0, 0, 0]]) => {
      const a = new Brush(solid);
      const b = new Brush(shape);
      b.position.set(...at);
      a.updateMatrixWorld();
      b.updateMatrixWorld();
      return evaluator.evaluate(a, b, SUBTRACTION).geometry;
    }, geometry);
  
  // Scene graph (engine metadata lives in META so userData stays export-safe)
  export const META = new WeakMap();
  
  export const tag = (object, data) => {
    META.set(object, { ...META.get(object), ...data });
    return object;
  };
  
  const pose = (
    object,
    { at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {},
  ) => {
    object.position.set(...at);
    object.rotation.set(...rot);
    object.scale.set(...scale);
    return object;
  };
  
  export const part = (geometry, mat, options) => {
    const mesh = pose(new THREE.Mesh(geometry), options);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return tag(mesh, { mat });
  };
  
  export const joint = (name, children, options) => {
    const node = pose(new THREE.Group(), options);
    if (name) node.userData.joint = name;
    node.add(...children);
    return node;
  };
  
  export const group = (children, options) => joint("", children, options);
  
  export const named = (name, object) => Object.assign(object, { name });
  
  export const emitter = (fx, options) =>
    tag(pose(new THREE.Group(), options), { fx });
  
  // Particles
  let dot;
  
  const dotTexture = () => {
    if (dot) return dot;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext("2d");
    const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, "rgba(255,255,255,1)");
    fade.addColorStop(0.35, "rgba(255,255,255,0.55)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, 64, 64);
    dot = new THREE.CanvasTexture(canvas);
    return dot;
  };
  
  // Light adds to the picture (fire, sparks); haze covers it (steam, smoke), so it shows on any backdrop.
  const spray = (settings, haze = false) =>
    new Q.ParticleSystem({
      worldSpace: true,
      renderMode: Q.RenderMode.BillBoard,
      material: new THREE.MeshBasicMaterial({
        map: dotTexture(),
        transparent: true,
        blending: haze ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false,
      }),
      duration: 1,
      looping: true,
      emissionOverTime: new Q.ConstantValue(0),
      ...settings,
    });
  
  const rgb = (hex, gain = 1) => {
    const c = new THREE.Color(hex);
    return new Q.Vector3(c.r * gain, c.g * gain, c.b * gain);
  };
  
  const tint = (hex, gain, alpha = 1) => {
    const c = rgb(hex, gain);
    return new Q.ConstantColor(new Q.Vector4(c.x, c.y, c.z, alpha));
  };
  
  const between = (a, b) => new Q.IntervalValue(a, b);
  const curve = (...k) =>
    new Q.SizeOverLife(new Q.PiecewiseBezier([[new Q.Bezier(...k), 0]]));
  const shrink = () => curve(1, 0.9, 0.5, 0);
  const swell = () => curve(0.4, 0.9, 1, 1.15);
  const fall = (g) =>
    new Q.ApplyForce(new Q.Vector3(0, -1, 0), new Q.ConstantValue(g));
  // Colour and opacity through a particle's life: [[hex, gain, at], …] and [[alpha, at], …].
  const life = (colors, alphas) =>
    new Q.ColorOverLife(
      new Q.Gradient(
        colors.map(([hex, gain, at]) => [rgb(hex, gain), at]),
        alphas,
      ),
    );
  
  // Effects. `rate` is particles per second at full strength; a part's tick scales it.
  const fx = (name, rate, make) => Object.assign(make, { title: name, rate });
  
  export const FX = {
    flame: fx("Jet flame", 110, ({ color }) =>
      spray({
        maxParticle: 260,
        startLife: between(0.16, 0.38),
        startSpeed: between(2.4, 3.8),
        startSize: between(0.14, 0.26),
        startColor: tint(color, 1.6),
        shape: new Q.ConeEmitter({ radius: 0.05, angle: 0.1 }),
        behaviors: [shrink()],
      }),
    ),
    fire: fx("Fire", 70, ({ color }) =>
      spray({
        maxParticle: 240,
        startLife: between(0.5, 1),
        startSpeed: between(0.5, 1.1),
        startSize: between(0.16, 0.3),
        startColor: tint("#ffffff", 1),
        shape: new Q.ConeEmitter({ radius: 0.06, angle: 0.22 }),
        behaviors: [
          shrink(),
          fall(-1.4),
          life(
            [
              ["#fff1c4", 2.2, 0],
              [color, 1.5, 0.3],
              ["#b3260f", 0.9, 0.75],
              ["#2a0d06", 0.3, 1],
            ],
            [
              [0.9, 0],
              [0.8, 0.5],
              [0, 1],
            ],
          ),
        ],
      }),
    ),
    ion: fx("Ion stream", 150, ({ color }) =>
      spray({
        maxParticle: 320,
        startLife: between(0.25, 0.45),
        startSpeed: between(4.5, 6),
        startSize: between(0.05, 0.09),
        startColor: tint("#ffffff", 1),
        shape: new Q.ConeEmitter({ radius: 0.03, angle: 0.02 }),
        behaviors: [
          life(
            [
              ["#ffffff", 3, 0],
              [color, 2.4, 0.25],
              [color, 1.2, 1],
            ],
            [
              [1, 0],
              [0.6, 0.6],
              [0, 1],
            ],
          ),
        ],
      }),
    ),
    steam: fx("Steam", 16, () =>
      spray(
        {
          maxParticle: 140,
          startLife: between(1, 1.8),
          startSpeed: between(0.5, 0.9),
          startSize: between(0.14, 0.3),
          startColor: tint("#ffffff", 1),
          shape: new Q.ConeEmitter({ radius: 0.04, angle: 0.25 }),
          behaviors: [
            swell(),
            life(
              [
                ["#ffffff", 1, 0],
                ["#eef2f6", 1, 1],
              ],
              [
                [0, 0],
                [0.3, 0.12],
                [0.16, 0.6],
                [0, 1],
              ],
            ),
          ],
        },
        true,
      ),
    ),
    smoke: fx("Smoke", 14, () =>
      spray(
        {
          maxParticle: 160,
          startLife: between(1.6, 2.8),
          startSpeed: between(0.35, 0.7),
          startSize: between(0.2, 0.42),
          startColor: tint("#ffffff", 1),
          shape: new Q.ConeEmitter({ radius: 0.05, angle: 0.3 }),
          behaviors: [
            swell(),
            fall(-0.25),
            life(
              [
                ["#16171a", 1, 0],
                ["#3a3d42", 1, 0.5],
                ["#6b6f76", 1, 1],
              ],
              [
                [0, 0],
                [0.55, 0.1],
                [0.32, 0.6],
                [0, 1],
              ],
            ),
          ],
        },
        true,
      ),
    ),
    sparks: fx("Sparks", 46, ({ color }) =>
      spray({
        maxParticle: 160,
        startLife: between(0.35, 0.95),
        startSpeed: between(1.4, 3.6),
        startSize: between(0.025, 0.055),
        startColor: tint("#ffffff", 1),
        shape: new Q.ConeEmitter({ radius: 0.02, angle: 0.7 }),
        behaviors: [
          shrink(),
          fall(6),
          life(
            [
              ["#ffffff", 3, 0],
              [color, 2.4, 0.3],
              [color, 1, 1],
            ],
            [
              [1, 0],
              [1, 0.7],
              [0, 1],
            ],
          ),
        ],
      }),
    ),
    embers: fx("Embers", 12, ({ color }) =>
      spray({
        maxParticle: 90,
        startLife: between(1.4, 2.6),
        startSpeed: between(0.3, 0.8),
        startSize: between(0.02, 0.045),
        startColor: tint("#ffffff", 1),
        shape: new Q.ConeEmitter({ radius: 0.05, angle: 0.5 }),
        behaviors: [
          fall(-0.5),
          life(
            [
              [color, 3, 0],
              [color, 1.6, 0.6],
              ["#5a1608", 0.6, 1],
            ],
            [
              [1, 0],
              [0.9, 0.7],
              [0, 1],
            ],
          ),
        ],
      }),
    ),
    // One burst, played where a part is attached.
    weld: fx("Weld", 0, () =>
      spray({
        duration: 0.8,
        looping: false,
        maxParticle: 90,
        startLife: between(0.25, 0.75),
        startSpeed: between(1.2, 4.2),
        startSize: between(0.03, 0.07),
        startColor: tint("#ffc56b", 2.4),
        emissionBursts: [
          {
            time: 0,
            count: new Q.ConstantValue(34),
            cycle: 1,
            interval: 0.01,
            probability: 1,
          },
        ],
        shape: new Q.SphereEmitter({ radius: 0.03 }),
        behaviors: [shrink(), fall(7)],
      }),
    ),
  };
  
  // DOM
  export const $ = (selector, scope = document) => scope.querySelector(selector);
  export const slug = (text) =>
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "robot";
  