/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

import {
    THREE,
    CANNON,
    POST,
    QUARKS,
    RoomEnvironment,
    HDRLoader,
    GLTFLoader,
    computeBoundsTree,
    disposeBoundsTree,
    acceleratedRaycast,
    ASSETS,
    APP,
    VERSION,
  } from "./config.js";
  import {
    PARTS,
    GROUPS,
    LOOK,
    MOTIONS,
    MATERIALS,
    PLUGS,
    LIBRARY,
  } from "./data.js";
  import { parseDesign, serialize, cleanConfig } from "./schemas.js";
  import {
    detectFormats,
    stillBlob,
    movieBlob,
    modelBlob,
    jsonBlob,
    download,
  } from "./api.js";
  import {
    icon,
    trayHTML,
    inspectorHTML,
    sharedParams,
    formatValue,
    fraction,
    deckHTML,
    exportHTML,
    docsHTML,
    libraryHTML,
    viewWidgetHTML,
    drawViewWidget,
  } from "./components.js";
  import { $, META, FX, tag, clamp, ease, slug } from "./utils.js";
  
  // Setup
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
  
  const byId = (list) => Object.fromEntries(list.map((item) => [item.id, item]));
  const PART = byId(PARTS);
  const MOTION = byId(MOTIONS);
  const UP = new THREE.Vector3(0, 1, 0);
  const ORIGIN = new THREE.Vector3();
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const rad = THREE.MathUtils.degToRad;
  const meta = (object) => META.get(object) || {};
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const plural = (n, word = "part") => `${n} ${word}${n === 1 ? "" : "s"}`;
  
  const el = {
    bench: $("#bench"),
    canvas: $("#view"),
    stage: $(".stage"),
    fig: $("#fig"),
    say: $("#say"),
    docs: $("#docs"),
    tray: $("#tray"),
    slip: $("#slip"),
    deck: $("#deck"),
    deckBar: $("#deckBar"),
    tools: $("#tools"),
    axis: $("#axis"),
    cam: $("#cam"),
    name: $("#botName"),
    ghost: $("#ghost"),
    exportBtn: $("#exportBtn"),
    importFile: $("#importFile"),
    sheet: $("#exportSheet"),
    sheetBody: $("#exportBody"),
    sheetSay: $("#exportSay"),
    sheetBar: $("#exportBar"),
    shelf: $("#librarySheet"),
    shelfBody: $("#libraryBody"),
  };
  
  const bot = { name: "", parts: new Map() };
  const docs = { list: [], at: "", serial: 0, drawn: "", thumbs: null };
  const view = { theta: 0.6, phi: 1.25, radius: 9, target: V(0, 1, 0) };
  const goal = { theta: 0.6, phi: 1.25, radius: 9, target: V(0, 1, 0) };
  const ground = { y: 0, goal: 0, height: 2, width: 2 };
  const signal = { drive: 0, boost: 0, power: 1 };
  const clock = { last: 0, dt: 0, t: 0, power: 1 };
  const tex = { scratches: null };
  const env = { room: null, studio: null };
  const heap = { world: null, items: [], from: null, done: false };
  const state = {
    picks: [],
    drag: null,
    press: null,
    pull: null,
    armed: null,
    play: null,
    take: null,
    busy: false,
    serial: 0,
    hush: false,
    hold: false,
    turn: null,
    spin: null,
    shooting: false,
    wanted: undefined,
  };
  
  const say = (text, tone = "note") => {
    if (el.say.textContent !== text && !calm)
      el.say.animate(
        [
          { opacity: 0, transform: "translateY(3px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    el.say.textContent = text;
    el.say.dataset.tone = tone;
  };
  
  // Scene
  const renderer = new THREE.WebGLRenderer({
    canvas: el.canvas,
    antialias: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 140);
  const robot = new THREE.Group();
  const loose = new THREE.Group();
  const hemi = new THREE.HemisphereLight();
  const key = new THREE.DirectionalLight();
  const rim = new THREE.DirectionalLight();
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(70, 72),
    new THREE.MeshStandardMaterial(),
  );
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.58, 0.08, 96));
  const raycaster = new THREE.Raycaster();
  const batch = new QUARKS.BatchedRenderer();
  const sparks = FX.weld();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const composer = new POST.EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: Math.min(4, renderer.capabilities.maxSamples),
  });
  const outline = { pick: null, hint: null, pass: null };
  
  const plateMap = () => {
    const canvas = Object.assign(document.createElement("canvas"), {
      width: 1024,
      height: 1024,
    });
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 1024, 1024);
    g.translate(512, 512);
    g.strokeStyle = "#3d4348";
    g.fillStyle = "#3d4348";
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, 470, 0, 7);
    g.stroke();
    Array.from({ length: 72 }, (_, i) => i * 5).forEach((deg) => {
      const a = (deg * Math.PI) / 180;
      const inner = deg % 15 ? 452 : 430;
      g.beginPath();
      g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      g.lineTo(Math.cos(a) * 470, Math.sin(a) * 470);
      g.stroke();
    });
    g.rotate(-Math.PI / 2);
    g.fillStyle = "#ff7a45";
    g.beginPath();
    g.moveTo(-16, 366);
    g.lineTo(16, 366);
    g.lineTo(0, 384);
    g.fill();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return map;
  };
  
  const plateTop = new THREE.MeshStandardMaterial({
    map: plateMap(),
    roughness: 0.6,
  });
  
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {
    left: -6,
    right: 6,
    top: 7,
    bottom: -5,
    near: 0.5,
    far: 32,
  });
  Object.assign(key.shadow, { bias: -0.0003, normalBias: 0.03, radius: 5 });
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.08;
  floor.receiveShadow = true;
  plate.position.y = -0.04;
  plate.receiveShadow = true;
  raycaster.firstHitOnly = true;
  sparks.pause();
  batch.addSystem(sparks);
  scene.add(hemi, key, rim, floor, plate, robot, loose, batch, sparks.emitter);
  composer.addPass(new POST.RenderPass(scene, camera));
  env.room = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  
  // Parts: tree helpers
  const walkOwn = (node, visit) =>
    node.children.forEach((child) => {
      if (meta(child).part) return;
      visit(child);
      walkOwn(child, visit);
    });
  
  const meshesUnder = (node) => {
    const found = [];
    walkOwn(node, (o) => o.isMesh && found.push(o));
    return found;
  };
  
  const ownMeshes = (p) => meshesUnder(p.pivot);
  const allParts = () => [...bot.parts.values()];
  const allMeshes = () => allParts().flatMap(ownMeshes);
  const rootPart = () => allParts().find((p) => p.parent === null);
  const hostOf = (p) => bot.parts.get(p.parent);
  const kidsOf = (p) => allParts().filter((k) => k.parent === p.id);
  const treeOf = (p) => (p ? [p, ...kidsOf(p).flatMap(treeOf)] : []);
  const partOf = (o) => (o ? meta(o).part || partOf(o.parent) : null);
  const primary = () => state.picks[state.picks.length - 1] || null;
  
  const socketNode = (host, name) => {
    const [role, index] = name.split(":");
    return (host.joints[role] && host.joints[role][+index]) || host.body;
  };
  
  const socketOf = (host, o) => {
    if (o === host.body) return "";
    const role = o.userData.joint;
    return role
      ? `${role}:${host.joints[role].indexOf(o)}`
      : socketOf(host, o.parent);
  };
  
  const boundsIn = (node, meshes) => {
    const inverse = new THREE.Matrix4().copy(node.matrixWorld).invert();
    return meshes.reduce((bounds, m) => {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      return bounds.union(
        new THREE.Box3()
          .copy(m.geometry.boundingBox)
          .applyMatrix4(
            new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld),
          ),
      );
    }, new THREE.Box3());
  };
  
  const worldNormal = (hit) =>
    hit.face.normal
      .clone()
      .applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld))
      .normalize();
  
  const fixScale = (p) => {
    const s = Math.abs(p.pivot.parent.getWorldScale(V()).y);
    p.pivot.scale.set((p.mirror ? -1 : 1) / s, 1 / s, 1 / s);
  };
  
  // Materials and the look
  const matCache = new Map();
  
  const materialFor = (spec) => {
    const id = [
      spec.color,
      spec.material,
      spec.glow,
      spec.map && spec.map.uuid,
      spec.source && spec.source.uuid,
    ].join("|");
    if (!matCache.has(id)) {
      const material = LOOK.material(spec, MATERIALS[spec.material], tex);
      if (spec.material === "glow")
        material.userData.glow = material.emissive
          ? material.emissiveIntensity
          : material.color.clone();
      matCache.set(id, material);
    }
    return matCache.get(id);
  };
  
  const skin = (p) =>
    ownMeshes(p).forEach((m) =>
      Object.assign(m, { material: materialFor(meta(m).mat) }),
    );
  
  const dim = (power) =>
    matCache.forEach((m) => {
      const base = m.userData.glow;
      if (base === undefined) return;
      if (m.emissive) Object.assign(m, { emissiveIntensity: base * power });
      else m.color.copy(base).multiplyScalar(power);
    });
  
  const reskin = () => {
    const { scene: look } = LOOK;
    matCache.forEach((m) => !m.userData.keep && m.dispose());
    matCache.clear();
    clock.power = 1;
    allParts().forEach(skin);
    plateTop.color.set(look.plate.color);
    plate.material = [materialFor(look.plate), plateTop, materialFor(look.plate)];
    floor.material.dispose();
    floor.material = new THREE.MeshStandardMaterial({
      color: look.floor.color,
      roughness: look.floor.roughness,
    });
  };
  
  // Two outlines: tangerine for what is selected or being moved, periwinkle for the parts that can take it.
  const buildPost = (post) => {
    if (outline.pass) {
      composer.removePass(outline.pass);
      outline.pass.dispose();
    }
    const rimmed = (color, strength, xRay) =>
      new POST.OutlineEffect(scene, camera, {
        blendFunction: POST.BlendFunction.SCREEN,
        edgeStrength: strength,
        visibleEdgeColor: color,
        hiddenEdgeColor: color,
        xRay,
      });
    const [pick, hint] = [
      rimmed("#ff8a52", 5, true),
      rimmed("#8da2ff", 2.5, false),
    ];
    const effects = [
      post.bloom &&
        new POST.BloomEffect({
          intensity: post.bloom[0],
          luminanceThreshold: post.bloom[1],
          luminanceSmoothing: 0.2,
          mipmapBlur: true,
        }),
      new POST.ToneMappingEffect({ mode: POST.ToneMappingMode[post.tone] }),
      post.vignette &&
        new POST.VignetteEffect({ darkness: post.vignette, offset: 0.3 }),
      hint,
      pick,
    ].filter(Boolean);
    Object.assign(outline, {
      pick,
      hint,
      pass: new POST.EffectPass(camera, ...effects),
    });
    composer.addPass(outline.pass);
  };
  
  const markOutlines = () => {
    if (!outline.pick) return;
    const { drag } = state;
    const lit = drag
      ? drag.p.pivot.visible && drag.p.pivot.parent
        ? [drag.p]
        : []
      : state.picks;
    outline.pick.selection.set(state.hush ? [] : lit.flatMap(ownMeshes));
    outline.hint.selection.set(
      drag && !state.hush ? drag.open.flatMap(ownMeshes) : [],
    );
  };
  
  const dress = () => {
    const { scene: look, post } = LOOK;
    scene.background = new THREE.Color(look.backdrop);
    scene.fog = new THREE.Fog(look.backdrop, 18, 62);
    scene.environment = env.room;
    scene.environmentIntensity = look.envPower;
    hemi.color.set(look.hemi[0]);
    hemi.groundColor.set(look.hemi[1]);
    hemi.intensity = look.hemi[2];
    [
      [key, look.key],
      [rim, look.rim],
    ].forEach(([light, [color, power, at]]) => {
      light.color.set(color);
      light.position.set(...at);
      Object.assign(light, { intensity: power });
    });
    reskin();
    buildPost(post);
  };
  
  const loadAssets = () => {
    const lamps = new HDRLoader().loadAsync(ASSETS.studio).then((hdr) => {
      env.studio = pmrem.fromEquirectangular(hdr).texture;
      hdr.dispose();
      scene.environment = env.studio;
    });
    const scuffs = new THREE.TextureLoader()
      .loadAsync(ASSETS.scratches)
      .then((t) => {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(3, 3);
        tex.scratches = t;
        reskin();
      });
    Promise.allSettled([lamps, scuffs]).then((results) => {
      if (results.some((r) => r.status === "rejected"))
        say("Some studio textures did not load. Stand-ins are in use.", "error");
    });
  };
  
  // Parts: build
  const models = new Map();
  
  const loadModel = (url) => {
    if (!models.has(url))
      models.set(
        url,
        new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene),
      );
    return models.get(url);
  };
  
  const strip = (p) => {
    p.fx.forEach((system) => system.dispose());
    ownMeshes(p)
      .filter((m) => !m.geometry.userData.shared)
      .forEach((m) => {
        m.geometry.disposeBoundsTree();
        m.geometry.dispose();
      });
    p.body.clear();
  };
  
  const index = (p, o) => {
    const { fx } = meta(o);
    if (o.userData.joint) {
      p.joints[o.userData.joint] = [...(p.joints[o.userData.joint] || []), o];
      tag(o, { rest: o.quaternion.clone() });
    }
    if (o.name) p.refs[o.name] = o;
    if (o.isMesh && !o.geometry.boundsTree) o.geometry.computeBoundsTree();
    if (fx) {
      const system = Object.assign(FX[fx.type](fx), { rate: FX[fx.type].rate });
      o.add(system.emitter);
      batch.addSystem(system);
      p.fx.push(system);
      p.refs.fx = system;
    }
  };
  
  const swapModel = (p, slot) =>
    loadModel(meta(slot).model.url).then(
      (source) => {
        if (!slot.parent) return;
        const { height, mat } = meta(slot).model;
        const copy = source.clone(true);
        const bounds = new THREE.Box3().setFromObject(copy);
        const centre = bounds.getCenter(V());
        const s = height / (bounds.max.y - bounds.min.y);
        copy.scale.setScalar(s);
        copy.position.set(-centre.x * s, -bounds.min.y * s + 0.06, -centre.z * s);
        copy.traverse((m) => {
          if (!m.isMesh) return;
          Object.assign(m, { castShadow: true, receiveShadow: true });
          Object.assign(m.geometry.userData, { shared: true });
          Object.assign(m.material.userData, { keep: true });
          if (!m.geometry.boundsTree) m.geometry.computeBoundsTree();
          tag(m, { mat: { ...mat, source: m.material } });
        });
        meshesUnder(slot).forEach((m) => m.geometry.dispose());
        slot.clear();
        slot.add(copy);
        skin(p);
        settle();
      },
      () =>
        say(
          `The ${p.def.name.toLowerCase()} model did not load. Its stand-in shape stays on.`,
          "error",
        ),
    );
  
  const rebuild = (p) => {
    const kids = kidsOf(p);
    kids.forEach((k) => k.pivot.removeFromParent());
    strip(p);
    const built = p.def.build(p.cfg);
    Object.assign(p, { joints: {}, refs: {}, fx: [] });
    p.body.add(built);
    p.body.scale.setScalar(p.cfg.size);
    built.traverse((o) => index(p, o));
    kids.forEach((k) => {
      socketNode(p, k.socket).add(k.pivot);
      fixScale(k);
    });
    skin(p);
    built.traverse((o) => meta(o).model && swapModel(p, o));
  };
  
  const nextId = () => {
    state.serial += 1;
    return bot.parts.has(`p${state.serial}`) ? nextId() : `p${state.serial}`;
  };
  
  const addPart = (type, config, id = nextId()) => {
    const def = PART[type];
    const p = {
      id,
      def,
      cfg: cleanConfig(def, config),
      parent: undefined,
      socket: "",
      port: "",
      normal: UP.clone(),
      base: new THREE.Quaternion(),
      mirror: false,
      phase: Math.random() * 10,
      pivot: new THREE.Group(),
      body: new THREE.Group(),
      joints: {},
      refs: {},
      fx: [],
    };
    tag(p.pivot, { part: p });
    p.pivot.add(p.body);
    bot.parts.set(id, p);
    rebuild(p);
    return p;
  };
  
  // Connections: which part goes where. A host's ports are seats (one fixed spot, one part) or zones (anywhere on a face).
  const facesOf = (n) =>
    n.y > 0.5
      ? ["top"]
      : n.y < -0.5
        ? ["bottom"]
        : Math.abs(n.x) > 0.7
          ? ["side", "flank"]
          : ["side"];
  const portOf = (host, id) =>
    host.def.ports.find((port) => port.from && port.id === id);
  const seatFree = (host, port, p) =>
    !kidsOf(host).some((k) => k !== p && k.port === port.id);
  const zoneFor = (host, plug, normal) =>
    host.def.ports.find(
      (port) =>
        port.face &&
        port.plugs.includes(plug) &&
        (port.face === "any" || facesOf(normal).includes(port.face)),
    );
  const takes = (host, p) =>
    host.def.ports.some(
      (port) =>
        port.plugs.includes(p.def.plug) && (port.face || seatFree(host, port, p)),
    );
  const whyNot = (p) =>
    `${rootPart() ? "" : "Start with a chassis. "}${p.def.name} fits ${PLUGS[p.def.plug]}.`;
  
  // Placement
  const twist = (p) =>
    p.pivot.quaternion
      .copy(p.base)
      .multiply(new THREE.Quaternion().setFromAxisAngle(UP, rad(p.cfg.turn)));
  
  const orient = (p, inverse, normal, point, mount) => {
    const local = (x, y, z) => V(x, y, z).transformDirection(inverse);
    const n = normal.clone().transformDirection(inverse);
    if (mount === "normal") return p.base.setFromUnitVectors(UP, n);
    if (mount === "aim") {
      // On a front or back face there is no "forward" left to keep, so the part stays upright and faces out of it.
      const ahead = local(0, 0, 1);
      const steep = Math.abs(n.dot(ahead)) > 0.8;
      const up = steep ? local(0, 1, 0) : n;
      const face = (steep ? n : ahead)
        .clone()
        .addScaledVector(up, -(steep ? n : ahead).dot(up))
        .normalize();
      return p.base.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(up.clone().cross(face), up, face),
      );
    }
    const hang = mount === "hang";
    const y = local(0, 1, 0);
    const sideways = hang && Math.hypot(normal.x, normal.z) > 0.35;
    const x = sideways
      ? n.clone()
      : local(hang && point.x < -0.01 ? -1 : 1, 0, 0);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const flip =
      hang &&
      x
        .clone()
        .cross(y)
        .dot(local(0, 0, 1)) < -0.01;
    if (flip) x.negate();
    Object.assign(p, { mirror: flip });
    return p.base.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)),
    );
  };
  
  // Wheels and tracks keep their axle level, whatever the slope of the surface they are bolted to.
  const level = (normal) =>
    Math.hypot(normal.x, normal.z) > 0.2
      ? normal.clone().setY(0).normalize()
      : normal;
  
  // A chassis is modelled about its centre, so one stacked on another is lifted to stand on the seat.
  const stand = (p) => {
    p.pivot.updateWorldMatrix(true, true);
    const low = boundsIn(p.pivot, ownMeshes(p)).min.y;
    p.pivot.position.add(
      V(0, -low * p.pivot.scale.y, 0).applyQuaternion(p.pivot.quaternion),
    );
  };
  
  const place = (p, host, socket, point, normal, port = "") => {
    const node = host ? socketNode(host, socket) : robot;
    node.add(p.pivot);
    node.updateWorldMatrix(true, false);
    const inverse = new THREE.Matrix4().copy(node.matrixWorld).invert();
    Object.assign(p, {
      parent: host ? host.id : null,
      socket: host ? socket : "",
      mirror: false,
      port,
    });
    orient(
      p,
      inverse,
      p.def.level && host ? level(normal) : normal,
      point,
      host ? p.def.mount : "upright",
    );
    twist(p);
    p.pivot.position.copy(point).applyMatrix4(inverse);
    p.normal.copy(normal).transformDirection(inverse);
    fixScale(p);
    if (host && p.def.mount === "upright") stand(p);
  };
  
  // Casts onto a host from the `from` direction toward `aim`, a point in the host's bounds (-1..1 on each axis).
  const probe = (host, fit, flip = 1) => {
    robot.updateMatrixWorld(true);
    const node = socketNode(host, fit.socket || "");
    const meshes = meshesUnder(node);
    const bounds = boundsIn(node, meshes);
    const half = bounds.getSize(V()).multiplyScalar(0.5);
    const aim = V(fit.aim[0] * flip, fit.aim[1], fit.aim[2])
      .multiply(half)
      .add(bounds.getCenter(V()))
      .applyMatrix4(node.matrixWorld);
    const from = V(
      fit.from[0] * flip,
      fit.from[1],
      fit.from[2],
    ).transformDirection(node.matrixWorld);
    raycaster.set(aim.clone().addScaledVector(from, 30), from.clone().negate());
    const hit = raycaster.intersectObjects(meshes, false)[0];
    return hit
      ? {
          point: hit.point,
          normal: worldNormal(hit),
          socket: socketOf(host, hit.object),
        }
      : null;
  };
  
  const pose = (p) => ({
    node: p.pivot.parent,
    parent: p.parent,
    socket: p.socket,
    port: p.port,
    mirror: p.mirror,
    position: p.pivot.position.clone(),
    quaternion: p.pivot.quaternion.clone(),
    scale: p.pivot.scale.clone(),
    base: p.base.clone(),
    normal: p.normal.clone(),
  });
  
  const restore = (p, was) => {
    was.node.add(p.pivot);
    Object.assign(p, {
      parent: was.parent,
      socket: was.socket,
      port: was.port,
      mirror: was.mirror,
    });
    p.pivot.position.copy(was.position);
    p.pivot.quaternion.copy(was.quaternion);
    p.pivot.scale.copy(was.scale);
    p.base.copy(was.base);
    p.normal.copy(was.normal);
  };
  
  // Puts a part back on its seat, or back against its host's surface, after either of them changes shape.
  const reseat = (p) => {
    const host = hostOf(p);
    const port = host && portOf(host, p.port);
    const hit = port && probe(host, port);
    if (hit) return place(p, host, hit.socket, hit.point, hit.normal, port.id);
    if (!host || port) return null;
    robot.updateMatrixWorld(true);
    const n = p.normal.clone().transformDirection(p.pivot.parent.matrixWorld);
    raycaster.set(
      p.pivot.getWorldPosition(V()).addScaledVector(n, 4),
      n.clone().negate(),
    );
    const touch = raycaster.intersectObjects(ownMeshes(host), false)[0];
    return (
      touch &&
      place(
        p,
        host,
        socketOf(host, touch.object),
        touch.point,
        worldNormal(touch),
      )
    );
  };
  
  const restPose = () =>
    bot.parts.forEach((p) =>
      Object.values(p.joints).forEach((list) =>
        list.forEach((j) => j.quaternion.copy(meta(j).rest)),
      ),
    );
  
  const summary = () => ({ name: bot.name, parts: bot.parts.size });
  const doc = () => docs.list.find((d) => d.id === docs.at);
  
  const refresh = () => {
    const count = bot.parts.size;
    const [s, d] = [primary(), doc()];
    if (!s && $("#sumName")) {
      const sum = summary();
      $("#sumName").textContent = sum.name || "Untitled robot";
      $("#sumParts").textContent = plural(sum.parts);
    }
    const host = s && hostOf(s);
    const where = host
      ? `, on the ${host.def.name.toLowerCase()}`
      : ", the base part";
    const tally = count ? `${plural(count)} on the plate` : "Empty plate";
    el.fig.textContent =
      state.picks.length > 1
        ? `${state.picks.length} parts selected`
        : s
          ? `${s.def.gate} ${s.def.name}${where}`
          : tally;
    el.exportBtn.disabled = count === 0;
    $("#clearBtn").disabled = count === 0;
    $("#undoBtn").disabled = !d || d.past.length < 2;
    $("#redoBtn").disabled = !d || !d.future.length;
    $("#mirrorBtn").disabled = !s || state.picks.some((p) => !hostOf(p));
    $("#removeBtn").disabled = !s;
    el.deck
      .querySelectorAll(".key")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          !!state.play && b.dataset.motion === state.play.id,
        ),
      );
    const placed = {};
    bot.parts.forEach((p) => {
      placed[p.def.id] = (placed[p.def.id] || 0) + 1;
    });
    el.tray.querySelectorAll(".gate[data-part]").forEach((gate) => {
      const n = placed[gate.dataset.part] || 0;
      const armed = !!state.armed && state.armed.type === gate.dataset.part;
      $("[data-count]", gate).textContent = n ? `×${n}` : "";
      gate.classList.toggle(
        "is-active",
        state.picks.some((p) => p.def.id === gate.dataset.part),
      );
      gate.classList.toggle("is-armed", armed);
      gate.setAttribute("aria-pressed", armed);
    });
    el.stage.classList.toggle("is-armed", !!state.armed);
  };
  
  const settle = () => {
    restPose();
    robot.position.set(0, 0, 0);
    robot.rotation.set(0, 0, 0);
    robot.updateMatrixWorld(true);
    const bounds = allMeshes().reduce(
      (b, m) => b.expandByObject(m),
      new THREE.Box3(),
    );
    const size = bounds.isEmpty() ? V(2, 2, 2) : bounds.getSize(V());
    Object.assign(ground, {
      goal: bounds.isEmpty() ? 0 : -bounds.min.y,
      height: size.y,
      width: Math.max(size.x, size.z),
    });
    goal.target.set(0, size.y * 0.42, 0);
    if (framing() > goal.radius) goal.radius = framing();
    allParts().forEach((p) =>
      Object.values(p.joints)
        .flat()
        .forEach((j) =>
          Object.assign(j.userData, {
            side: j.getWorldPosition(V()).x < -0.001 ? -1 : 1,
            roll: Math.sign(V(0, 1, 0).transformDirection(j.matrixWorld).x) || 1,
          }),
        ),
    );
    if (matCache.size > 90) reskin();
    markOutlines();
    refresh();
  };
  
  // The distance at which the whole robot fits the view.
  const framing = () =>
    clamp(
      (Math.max(ground.height, ground.width / camera.aspect) * 0.78) /
        Math.tan(rad(camera.fov / 2)) +
        ground.width * 0.5,
      3,
      40,
    );
  
  // Selection and editing
  const setTab = (tab) => {
    el.bench.dataset.tab = tab;
    document
      .querySelectorAll(".tabs button")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === tab));
  };
  
  const stopMotion = () => {
    if (!state.play) return;
    state.play = null;
    physics.restore();
    el.deckBar.style.transform = "scaleX(0)";
    el.deck.style.setProperty("--k", 0);
    refresh();
  };
  
  const drawInspector = () => {
    const s = primary();
    const host = s && hostOf(s);
    el.slip.innerHTML = inspectorHTML(
      state.picks,
      host && host.def.name,
      summary(),
    );
  };
  
  const select = (list = []) => {
    state.picks = list.filter((p) => p && bot.parts.get(p.id) === p);
    if (state.picks.length) stopMotion();
    drawInspector();
    markOutlines();
    refresh();
  };
  
  const weld = (p, seat = "") => {
    const host = hostOf(p);
    say(
      host
        ? `${p.def.name} attached to the ${host.def.name.toLowerCase()}${seat ? `, on its ${seat}` : ""}.`
        : `${p.def.name} set on the plate.`,
    );
    if (calm) return;
    sparks.emitter.position.copy(p.pivot.getWorldPosition(V()));
    sparks.restart();
  };
  
  const removePart = (p) => {
    treeOf(p).forEach((q) => {
      strip(q);
      bot.parts.delete(q.id);
    });
    p.pivot.removeFromParent();
  };
  
  // Copies everything a part carries onto its twin. The twin's own mirroring turns the copies over with it.
  const copyKids = (from, to) =>
    kidsOf(from).forEach((k) => {
      const twin = addPart(k.def.id, k.cfg);
      socketNode(to, k.socket).add(twin.pivot);
      Object.assign(twin, {
        parent: to.id,
        socket: k.socket,
        port: k.port,
        mirror: k.mirror,
      });
      twin.pivot.position.copy(k.pivot.position);
      twin.pivot.quaternion.copy(k.pivot.quaternion);
      twin.base.copy(k.base);
      twin.normal.copy(k.normal);
      fixScale(twin);
      copyKids(k, twin);
    });
  
  const mirrorPart = (p) => {
    const host = hostOf(p);
    if (p.port)
      return `${p.def.name} sits on the ${portOf(host, p.port).name}, which has no opposite side.`;
    robot.updateMatrixWorld(true);
    const point = p.pivot.getWorldPosition(V());
    const normal = p.normal
      .clone()
      .transformDirection(p.pivot.parent.matrixWorld);
    point.setX(-point.x);
    normal.setX(-normal.x);
    raycaster.set(
      point.clone().addScaledVector(normal, 0.5),
      normal.clone().negate(),
    );
    const hit = raycaster.intersectObjects(ownMeshes(host), false)[0];
    if (!hit || hit.distance > 1 || !zoneFor(host, p.def.plug, worldNormal(hit)))
      return `The ${host.def.name.toLowerCase()} has no matching spot on the other side. Mirror the part it is attached to instead.`;
    if (hit.point.distanceTo(p.pivot.getWorldPosition(V())) < 0.04)
      return `${p.def.name} is on the centreline. Move it to one side first.`;
    const twin = addPart(p.def.id, { ...p.cfg, turn: -p.cfg.turn });
    place(twin, host, socketOf(host, hit.object), hit.point, worldNormal(hit));
    copyKids(p, twin);
    return twin;
  };
  
  const setConfig = (p, name, value) => {
    Object.assign(p.cfg, { [name]: value });
    if (name === "turn") return twist(p);
    if (name === "size") {
      p.body.scale.setScalar(value);
      kidsOf(p).forEach(fixScale);
    } else {
      rebuild(p);
      if (p.def.params[name].kind === "range") kidsOf(p).forEach(reseat);
    }
    return p.def.mount === "upright" && reseat(p);
  };
  
  // Design files
  const clearPlate = () => {
    stopMotion();
    allParts().forEach((p) => {
      strip(p);
      p.pivot.removeFromParent();
    });
    bot.parts.clear();
    state.picks = [];
  };
  
  const home = () => {
    Object.assign(goal, { theta: 0.6, phi: 1.3, radius: framing() });
    view.theta =
      goal.theta +
      Math.round((view.theta - goal.theta) / (Math.PI * 2)) * Math.PI * 2;
  };
  
  const loadDesign = (design, reframe = true) => {
    clearPlate();
    Object.assign(bot, { name: design.name });
    el.name.value = design.name;
    design.parts.forEach((s) => {
      const p = addPart(s.type, s.config, s.id);
      const host = bot.parts.get(s.parent);
      const hit = host && s.fit && probe(host, s.fit);
      if (!host) place(p, null, "", ORIGIN, UP);
      else if (s.fit)
        place(
          p,
          host,
          hit ? hit.socket : "",
          hit ? hit.point : host.pivot.getWorldPosition(V()),
          hit ? hit.normal : UP,
          s.port,
        );
      else {
        socketNode(host, s.socket).add(p.pivot);
        Object.assign(p, {
          parent: host.id,
          socket: s.socket,
          port: s.port,
          mirror: s.mirror,
        });
        p.pivot.position.fromArray(s.position);
        p.pivot.quaternion.fromArray(s.quaternion).normalize();
        p.base
          .copy(p.pivot.quaternion)
          .multiply(
            new THREE.Quaternion().setFromAxisAngle(UP, -rad(p.cfg.turn)),
          );
        p.normal.fromArray(s.normal);
        fixScale(p);
      }
    });
    settle();
    drawInspector();
    if (!reframe) return;
    ground.y = ground.goal;
    home();
  };
  
  // History and workspaces. A workspace is a stack of design snapshots: the top of `past` is the robot as it stands.
  const snapshot = () => JSON.stringify(serialize(bot, treeOf(rootPart())));
  const blank = () => ({ app: APP, version: VERSION, name: "", parts: [] });
  
  const drawDocs = () => {
    const html = docsHTML(docs.list, docs.at);
    if (html === docs.drawn) return;
    docs.drawn = html;
    el.docs.innerHTML = html;
    $(".doc.is-active", el.docs).scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  };
  
  const commit = () => {
    const d = doc();
    const snap = snapshot();
    d.name = bot.name;
    if (snap !== d.past[d.past.length - 1]) {
      d.past = [...d.past.slice(-79), snap];
      d.future = [];
    }
    drawDocs();
    refresh();
  };
  
  const travel = (dir) => {
    const d = doc();
    if (state.busy || (dir < 0 ? d.past.length < 2 : !d.future.length)) return;
    if (dir < 0) d.future.push(d.past.pop());
    else d.past.push(d.future.pop());
    const ids = state.picks.map((p) => p.id);
    disarm();
    loadDesign(parseDesign(d.past[d.past.length - 1]), false);
    d.name = bot.name;
    select(ids.map((id) => bot.parts.get(id)));
    drawDocs();
    say(dir < 0 ? "Undone." : "Redone.");
  };
  
  const showDoc = (id) => {
    const from = doc();
    if (from)
      from.view = { theta: goal.theta, phi: goal.phi, radius: goal.radius };
    docs.at = id;
    const d = doc();
    disarm();
    loadDesign(parseDesign(d.past[d.past.length - 1]), !d.view);
    if (d.view) Object.assign(goal, d.view);
    Object.assign(view, {
      theta: goal.theta,
      phi: goal.phi,
      radius: goal.radius,
    });
    view.target.copy(goal.target);
    select([]);
    drawDocs();
  };
  
  // Opens a design in a workspace of its own, or in the current one if that is still an untouched blank.
  const openDoc = (design) => {
    const now = doc();
    const idle =
      now && !bot.parts.size && now.past.length === 1 && !now.future.length;
    const d = idle
      ? now
      : {
          id: `d${(docs.serial += 1)}`,
          past: [],
          future: [],
          view: null,
          name: "",
        };
    if (!idle) {
      if (now)
        now.view = { theta: goal.theta, phi: goal.phi, radius: goal.radius };
      docs.list.push(d);
    }
    docs.at = d.id;
    disarm();
    loadDesign(design);
    Object.assign(d, {
      past: [snapshot()],
      future: [],
      view: null,
      name: bot.name,
    });
    select([]);
    drawDocs();
  };
  
  const closeDoc = (id) => {
    const at = docs.list.findIndex((d) => d.id === id);
    const shown = id === docs.at;
    docs.list.splice(at, 1);
    if (!docs.list.length) {
      docs.at = "";
      openDoc(parseDesign(JSON.stringify(blank())));
    } else if (shown) {
      docs.at = "";
      showDoc(docs.list[Math.min(at, docs.list.length - 1)].id);
    }
    drawDocs();
  };
  
  // Motion and physics
  const rig = (role) =>
    allParts().flatMap((p) =>
      (p.joints[role] || []).map((node) => ({
        node,
        part: p,
        side: node.userData.side,
      })),
    );
  
  const physics = {
    scatter: () => {
      if (!heap.world) {
        robot.updateMatrixWorld(true);
        const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
        const slab = new CANNON.Body({
          type: CANNON.Body.STATIC,
          shape: new CANNON.Plane(),
        });
        slab.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
        world.addBody(slab);
        const items = treeOf(rootPart()).map((p) => ({
          p,
          bounds: boundsIn(p.pivot, ownMeshes(p)),
          home: {
            node: p.pivot.parent,
            position: p.pivot.position.clone(),
            quaternion: p.pivot.quaternion.clone(),
            scale: p.pivot.scale.clone(),
          },
        }));
        items.forEach(({ p }) => loose.attach(p.pivot));
        heap.items = items.map((item) => {
          const { pivot } = item.p;
          const size = item.bounds.getSize(V()).multiply(pivot.scale);
          const offset = item.bounds.getCenter(V()).multiply(pivot.scale);
          const centre = offset
            .clone()
            .applyQuaternion(pivot.quaternion)
            .add(pivot.position);
          const body = new CANNON.Body({
            mass: Math.max(0.3, Math.abs(size.x * size.y * size.z) * 9),
            shape: new CANNON.Box(
              new CANNON.Vec3(
                ...size.toArray().map((n) => Math.max(0.03, Math.abs(n) / 2)),
              ),
            ),
          });
          body.position.copy(centre);
          body.quaternion.copy(pivot.quaternion);
          body.velocity.set(
            centre.x * 1.3 + Math.random() - 0.5,
            1.2 + Math.random(),
            centre.z * 1.3 + Math.random() - 0.5,
          );
          body.angularVelocity.set(
            Math.random() * 4 - 2,
            Math.random() * 4 - 2,
            Math.random() * 4 - 2,
          );
          world.addBody(body);
          return { ...item, body, offset };
        });
        heap.world = world;
      }
      heap.world.step(1 / 60, clock.dt, 15);
      heap.items.forEach(({ p, body, offset }) => {
        p.pivot.quaternion.copy(body.quaternion);
        p.pivot.position
          .copy(body.position)
          .sub(offset.clone().applyQuaternion(p.pivot.quaternion));
      });
    },
    gather: (k) => {
      if (!heap.world) return;
      if (!heap.from) {
        heap.items.forEach(({ p, home: h }) => h.node.attach(p.pivot));
        heap.from = heap.items.map(({ p }) => ({
          position: p.pivot.position.clone(),
          quaternion: p.pivot.quaternion.clone(),
          scale: p.pivot.scale.clone(),
        }));
      }
      const e = ease(k);
      heap.items.forEach(({ p, home: h }, i) => {
        const from = heap.from[i];
        p.pivot.position.lerpVectors(from.position, h.position, e);
        p.pivot.quaternion.slerpQuaternions(from.quaternion, h.quaternion, e);
        p.pivot.scale.lerpVectors(from.scale, h.scale, e);
      });
      if (k >= 1 && !heap.done && !calm) {
        heap.done = true;
        sparks.emitter.position.set(0, ground.height / 2, 0);
        sparks.restart();
      }
    },
    restore: () => {
      if (!heap.world) return;
      heap.items.forEach(({ p, home: h }) => {
        h.node.add(p.pivot);
        p.pivot.position.copy(h.position);
        p.pivot.quaternion.copy(h.quaternion);
        p.pivot.scale.copy(h.scale);
      });
      Object.assign(heap, { world: null, items: [], from: null, done: false });
    },
  };
  
  // A motion either poses the rig itself or is a routine: steps of other motions played in order.
  const startPlay = (id, cycles = Infinity) => {
    select([]);
    disarm();
    const motion = MOTION[id];
    const steps = motion.steps
      ? motion.steps.map(([step, seconds]) => [MOTION[step], seconds])
      : [[motion, motion.loop ? motion.seconds * cycles : motion.seconds]];
    state.play = {
      id,
      steps,
      step: 0,
      t: 0,
      done: 0,
      total: steps.reduce((sum, [, s]) => sum + s, 0),
    };
    refresh();
  };
  
  const stepMotion = () => {
    const { play } = state;
    if (!play) return;
    play.t += clock.dt;
    if (play.t >= play.steps[play.step][1]) {
      physics.restore();
      Object.assign(play, {
        done: play.done + play.steps[play.step][1],
        step: play.step + 1,
        t: 0,
      });
    }
    if (play.step >= play.steps.length) {
      stopMotion();
      return;
    }
    const [motion] = play.steps[play.step];
    const u = play.t % motion.seconds;
    motion.update({
      t: play.t,
      u,
      k: u / motion.seconds,
      seconds: motion.seconds,
      robot,
      joints: rig,
      signal,
      physics,
    });
    const k = Number.isFinite(play.total)
      ? (play.done + play.t) / play.total
      : u / motion.seconds;
    el.deckBar.style.transform = `scaleX(${k})`;
    el.deck.style.setProperty("--k", k.toFixed(4));
  };
  
  // View
  const project = (axis, sign) =>
    V(...["x", "y", "z"].map((a) => (a === axis ? sign : 0)))
      .applyQuaternion(camera.quaternion.clone().invert())
      .toArray();
  
  const lookFrom = (axis, sign) => {
    const turn = { x: (sign * Math.PI) / 2, z: sign > 0 ? 0 : Math.PI }[axis];
    if (axis === "y") goal.phi = sign > 0 ? 0.08 : 1.52;
    else
      Object.assign(goal, {
        phi: 1.5,
        theta:
          view.theta +
          Math.atan2(Math.sin(turn - view.theta), Math.cos(turn - view.theta)),
      });
  };
  
  const orbit = (dTheta, dPhi) =>
    Object.assign(goal, {
      theta: goal.theta + dTheta,
      phi: clamp(goal.phi + dPhi, 0.08, 1.52),
    });
  const zoom = (factor) =>
    Object.assign(goal, { radius: clamp(goal.radius * factor, 2.2, 40) });
  
  const moveCamera = () => {
    const k = calm ? 1 : 1 - Math.exp(-clock.dt * 11);
    ["theta", "phi", "radius"].forEach((prop) => {
      view[prop] += (goal[prop] - view[prop]) * k;
    });
    view.target.lerp(goal.target, k);
    camera.position
      .setFromSphericalCoords(view.radius, view.phi, view.theta)
      .add(view.target);
    camera.lookAt(view.target);
    if (view.drawn && camera.quaternion.equals(view.drawn)) return;
    view.drawn = camera.quaternion.clone();
    drawViewWidget($("svg", el.axis), project);
    const az =
      ((Math.round(THREE.MathUtils.radToDeg(view.theta)) % 360) + 360) % 360;
    const elv = Math.round(90 - THREE.MathUtils.radToDeg(view.phi));
    el.cam.innerHTML = `<span><small>AZ</small>${String(az).padStart(3, "0")}°</span><span><small>EL</small>${elv}°</span><span><small>Z</small>${(9 / view.radius).toFixed(2)}×</span>`;
  };
  
  // Pointer: placing and moving parts
  const aim = (e) => {
    const box = el.canvas.getBoundingClientRect();
    const [x, y] = [
      (e.clientX - box.left) / box.width,
      (e.clientY - box.top) / box.height,
    ];
    raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
    return x >= 0 && x <= 1 && y >= 0 && y <= 1;
  };
  
  const beginDrag = (p, fresh) => {
    stopMotion();
    const moving = treeOf(p);
    const hosts = allParts().filter((q) => !moving.includes(q));
    const seats = hosts
      .flatMap((host) =>
        host.def.ports
          .filter(
            (port) =>
              port.from &&
              port.plugs.includes(p.def.plug) &&
              seatFree(host, port, p),
          )
          .map((port) => ({
            host,
            port: port.id,
            name: port.name,
            ...probe(host, port),
          })),
      )
      .filter((s) => s.point);
    state.drag = {
      p,
      fresh,
      was: fresh ? null : pose(p),
      targets: hosts.flatMap(ownMeshes),
      seats,
      open: hosts.filter((host) => takes(host, p)),
      ok: !fresh,
      seat: "",
    };
    p.pivot.visible = !fresh;
    el.stage.classList.add("is-dropping");
    markOutlines();
  };
  
  // A spot on one of a host's zones, for a pointer whose ray passes the host at `near`. This is what lets a part reach
  // a face the camera cannot see: a leg held below a chassis finds its underside.
  const reach = (host, zone, plug, near) => {
    const meshes = ownMeshes(host);
    const bounds = meshes.reduce((b, m) => b.expandByObject(m), new THREE.Box3());
    const [centre, half] = [
      bounds.getCenter(V()),
      bounds.getSize(V()).multiplyScalar(0.5),
    ];
    const away = near.clone().sub(centre);
    // Across the face, the part follows the pointer sideways and up and down, along whichever of the host's own axes
    // runs across the screen. It stays centred in depth, which the pointer cannot express.
    const right = V()
      .setFromMatrixColumn(camera.matrixWorld, 0)
      .setY(0)
      .normalize();
    const slide =
      Math.abs(right.x) >= Math.abs(right.z)
        ? V(Math.sign(right.x), 0, 0)
        : V(0, 0, Math.sign(right.z));
    const wish = centre
      .clone()
      .addScaledVector(slide, away.dot(right))
      .setY(near.y)
      .clamp(
        centre.clone().addScaledVector(half, -0.8),
        centre.clone().addScaledVector(half, 0.8),
      );
    const level =
      away.clone().setY(0).lengthSq() > 1e-4
        ? away.clone().setY(0).normalize()
        : camera.position.clone().sub(centre).setY(0).normalize();
    const toward = (out) =>
      away.lengthSq() > 1e-4 ? out.dot(away.clone().normalize()) : 0;
    // An edge of the face may be rounded off or belong to another face, so a spot that misses is pulled in toward
    // the middle of the face until it lands.
    return [1, 0.75, 0.5, 0.25, 0].reduce((found, k) => {
      if (found) return found;
      const inside = centre.clone().lerp(wish, k);
      const [out, from] = {
        top: [V(0, 1, 0), inside.clone().setY(centre.y)],
        bottom: [V(0, -1, 0), inside.clone().setY(centre.y)],
        flank: [V(Math.sign(away.x) || 1, 0, 0), inside.clone().setX(centre.x)],
        side: [level, centre.clone().setY(inside.y)],
        any: [
          away.lengthSq() > 1e-4 ? away.clone().normalize() : level,
          centre.clone(),
        ],
      }[zone.face];
      raycaster.set(
        from.addScaledVector(out, half.length() + 5),
        out.clone().negate(),
      );
      const hit = raycaster.intersectObjects(meshes, false)[0];
      const normal = hit && worldNormal(hit);
      return hit && zoneFor(host, plug, normal)
        ? {
            host,
            socket: socketOf(host, hit.object),
            point: hit.point,
            normal,
            port: "",
            name: zone.name,
            toward: toward(out),
          }
        : null;
    }, null);
  };
  
  // Where the part would go for this pointer position, or null if nothing on the robot can take it. Anywhere over
  // the plate finds a spot when one exists, so a drop is only refused for a reason worth telling the person.
  // First the surface under the pointer, looking through parts that cannot take it. Failing that, the nearest spot
  // on screen that can: a free seat, or, on each host, the face that looks toward the pointer (the underside when
  // the pointer is below the host, a flank when it is beside it).
  const land = (drag) => {
    const { p } = drag;
    const root = rootPart();
    if (!root || root === p) return p.def.plug === "body" ? { host: null } : null;
    const ray = raycaster.ray.clone();
    const hits = raycaster.intersectObjects(drag.targets, false);
    const direct = hits.reduce((found, hit) => {
      if (found) return found;
      const host = partOf(hit.object);
      const normal = worldNormal(hit);
      const zone = zoneFor(host, p.def.plug, normal);
      if (zone)
        return {
          host,
          socket: socketOf(host, hit.object),
          point: hit.point,
          normal,
          port: "",
          name: zone.name,
        };
      return (
        drag.seats
          .filter((s) => s.host === host)
          .sort(
            (a, b) =>
              a.point.distanceToSquared(hit.point) -
              b.point.distanceToSquared(hit.point),
          )[0] || null
      );
    }, null);
    if (direct) return direct;
    const zones = drag.open
      .map((host) => {
        const centre = ownMeshes(host)
          .reduce((b, m) => b.expandByObject(m), new THREE.Box3())
          .getCenter(V());
        const near = ray.closestPointToPoint(centre, V());
        return host.def.ports
          .filter((port) => port.face && port.plugs.includes(p.def.plug))
          .map((zone) => reach(host, zone, p.def.plug, near))
          .filter(Boolean)
          .sort((a, b) => b.toward - a.toward)[0];
      })
      .filter(Boolean);
    const { clientWidth: w, clientHeight: h } = el.canvas;
    const pointer = ray.origin.clone().add(ray.direction).project(camera);
    const gap = (spot) => {
      const at = spot.point.clone().project(camera);
      return Math.hypot(
        ((at.x - pointer.x) * w) / 2,
        ((at.y - pointer.y) * h) / 2,
      );
    };
    // A seat is one exact spot made for the part, so it wins over a face unless the face is much nearer.
    const [best] = [
      ...drag.seats.map((spot) => [spot, gap(spot) * 0.4]),
      ...zones.map((spot) => [spot, gap(spot)]),
    ].sort((a, b) => a[1] - b[1]);
    return best ? best[0] : null;
  };
  
  const putAt = (drag, spot) => {
    const { p } = drag;
    Object.assign(drag, { ok: !!spot, seat: spot ? spot.name || "" : "" });
    if (spot && spot.host)
      place(p, spot.host, spot.socket, spot.point, spot.normal, spot.port);
    else if (spot) place(p, null, "", ORIGIN, UP);
    else if (drag.was) restore(p, drag.was);
    else {
      p.pivot.removeFromParent();
      Object.assign(p, { parent: undefined, port: "" });
    }
    p.pivot.visible = !!spot || !drag.fresh;
    el.stage.classList.toggle("is-refusing", !spot);
    markOutlines();
  };
  
  const moveDrag = (e) => {
    aim(e);
    putAt(state.drag, land(state.drag));
  };
  
  const endDrag = (keep, quiet = false) => {
    const { p, fresh, was, ok, seat } = state.drag;
    const moved = !fresh && p.pivot.visible && ok;
    state.drag = null;
    el.stage.classList.remove("is-dropping", "is-refusing");
    p.pivot.visible = true;
    if (keep && ok) {
      select([p]);
      settle();
      weld(p, seat);
      commit();
      return true;
    }
    if (!quiet) say(whyNot(p));
    if (fresh) removePart(p);
    else if (moved || was) restore(p, was);
    select(fresh ? [] : [p]);
    settle();
    return false;
  };
  
  // Picking a part up from the catalog, then choosing where it goes: by pointer, or spot by spot from the keyboard.
  const disarm = () => {
    if (state.drag && state.drag.fresh && !state.pull) endDrag(false, true);
    if (!state.armed) return;
    state.armed = null;
    refresh();
  };
  
  const arm = (type) => {
    disarm();
    select([]);
    state.armed = { type, spots: null, at: -1 };
    say(
      rootPart() || PART[type].plug === "body"
        ? `${PART[type].name} picked up. Click where it goes: it fits ${PLUGS[PART[type].plug]}. Arrow keys step through the spots.`
        : whyNot({ def: PART[type] }),
    );
    refresh();
  };
  
  const spotsFor = (drag) => {
    const { p } = drag;
    const root = rootPart();
    if (!root || root === p) return p.def.plug === "body" ? [{ host: null }] : [];
    const zones = drag.open.flatMap((host) =>
      [1, -1]
        .map((flip) => {
          const hit = probe(host, p.def.fit, flip);
          const zone = hit && zoneFor(host, p.def.plug, hit.normal);
          return zone && { host, ...hit, port: "", name: zone.name };
        })
        .filter(
          (spot, i, all) =>
            spot &&
            (i === 0 || !all[0] || spot.point.distanceTo(all[0].point) > 0.01),
        ),
    );
    return [...drag.seats, ...zones];
  };
  
  const stepSpot = (dir) => {
    const { armed } = state;
    if (!state.drag) beginDrag(addPart(armed.type), true);
    if (!armed.spots) armed.spots = spotsFor(state.drag);
    const n = armed.spots.length;
    if (!n) {
      say(whyNot(state.drag.p));
      return;
    }
    armed.at = (armed.at + dir + n) % n;
    const spot = armed.spots[armed.at];
    putAt(state.drag, spot);
    say(
      `Spot ${armed.at + 1} of ${n}${spot.host ? `: the ${spot.host.def.name.toLowerCase()}'s ${spot.name}` : ""}. Enter places it, Escape cancels.`,
    );
  };
  
  el.canvas.addEventListener("pointerdown", (e) => {
    if (state.busy || e.button) return;
    if (state.armed) {
      if (!state.drag) beginDrag(addPart(state.armed.type), true);
      moveDrag(e);
      if (endDrag(true)) disarm();
      return;
    }
    aim(e);
    const hit = raycaster.intersectObjects(allMeshes(), false)[0];
    const p = hit ? partOf(hit.object) : null;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      if (p)
        select(
          state.picks.includes(p)
            ? state.picks.filter((q) => q !== p)
            : [...state.picks, p],
        );
      return;
    }
    select(p ? [p] : []);
    if (p) setTab("part");
    if (!p && raycaster.intersectObject(plate, false).length)
      state.spin = { x: e.clientX, y: e.clientY };
    if (p && hostOf(p)) state.press = { p, x: e.clientX, y: e.clientY };
    if (state.spin || state.press) el.canvas.setPointerCapture(e.pointerId);
  });
  
  el.canvas.addEventListener("pointermove", (e) => {
    const { press, drag, armed } = state;
    if (armed && !state.pull && e.pointerType !== "touch") {
      if (!drag) beginDrag(addPart(armed.type), true);
      armed.spots = null;
      moveDrag(e);
      return;
    }
    if (state.spin) {
      orbit(
        (state.spin.x - e.clientX) * 0.008,
        (state.spin.y - e.clientY) * 0.006,
      );
      Object.assign(state.spin, { x: e.clientX, y: e.clientY });
      return;
    }
    if (!press && !drag && e.pointerType !== "touch") {
      aim(e);
      const over = raycaster.intersectObjects(allMeshes(), false)[0];
      const turntable = !over && raycaster.intersectObject(plate, false).length;
      el.canvas.style.cursor = over
        ? hostOf(partOf(over.object))
          ? "grab"
          : "pointer"
        : turntable
          ? "ew-resize"
          : "";
    }
    if (
      press &&
      !drag &&
      Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6
    )
      beginDrag(press.p, false);
    if (state.drag && !state.drag.fresh) moveDrag(e);
  });
  
  el.canvas.addEventListener("pointerleave", () => {
    if (state.armed && state.drag && !state.pull && state.armed.at < 0)
      endDrag(false, true);
  });
  
  ["pointerup", "pointercancel"].forEach((type) =>
    el.canvas.addEventListener(type, () => {
      if (state.drag && !state.drag.fresh) endDrag(type === "pointerup");
      Object.assign(state, { press: null, spin: null });
    }),
  );
  
  el.canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.1 : 0.91);
    },
    { passive: false },
  );
  
  // Pointer: dragging parts out of the catalog
  el.tray.addEventListener("pointerdown", (e) => {
    const gate = e.target.closest(".gate[data-part]");
    if (gate && !e.button && !state.busy)
      state.pull = {
        type: gate.dataset.part,
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        live: false,
        img: $("img", gate),
      };
  });
  
  window.addEventListener("pointermove", (e) => {
    const { pull } = state;
    if (!pull || e.pointerId !== pull.id) return;
    if (!pull.live && Math.hypot(e.clientX - pull.x, e.clientY - pull.y) < 8)
      return;
    if (!pull.live) disarm();
    pull.live = true;
    const over = aim(e);
    if (over && !state.drag) beginDrag(addPart(pull.type), true);
    if (over && state.drag) moveDrag(e);
    el.ghost.src = pull.img ? pull.img.src : "";
    el.ghost.hidden = over && !!state.drag && state.drag.ok;
    el.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  });
  
  ["pointerup", "pointercancel"].forEach((type) =>
    window.addEventListener(type, (e) => {
      const { pull } = state;
      if (!pull || e.pointerId !== pull.id) return;
      state.pull = null;
      el.ghost.hidden = true;
      if (state.drag) endDrag(type === "pointerup" && aim(e));
      if (pull.live) {
        state.hold = true;
        setTimeout(() => {
          state.hold = false;
        }, 60);
      }
    }),
  );
  
  el.tray.addEventListener("click", (e) => {
    const gate = e.target.closest(".gate[data-part]");
    if (!gate || state.hold || state.busy) return;
    if (state.armed && state.armed.type === gate.dataset.part) {
      disarm();
      say("Put back in the catalog.");
    } else arm(gate.dataset.part);
  });
  
  // Controls
  el.slip.addEventListener("submit", (e) => e.preventDefault());
  
  el.slip.addEventListener("input", (e) => {
    const { name, value, type } = e.target;
    const param = Object.fromEntries(sharedParams(state.picks))[name];
    if (!param) return;
    const next = param.kind === "range" ? +value : value;
    if (param.kind === "range") {
      $(`[data-out="${name}"]`, el.slip).innerHTML = formatValue(next, param);
      e.target.style.setProperty("--p", fraction(next, param));
    }
    if (param.kind === "paint") {
      el.slip.querySelectorAll(`[name="${name}"]`).forEach((input) => {
        if (input.type === "radio")
          Object.assign(input, { checked: input.value === next });
        else if (type === "radio") Object.assign(input, { value: next });
      });
    }
    param.who.forEach((p) => setConfig(p, name, next));
    settle();
  });
  
  // A change is one finished edit: the end of a slider drag, a menu choice, a colour picked.
  el.slip.addEventListener("change", (e) => {
    commit();
    if (e.target.tagName !== "SELECT") return;
    drawInspector();
    const again = $(`select[name="${e.target.name}"]`, el.slip);
    if (again) again.focus();
  });
  
  el.slip.addEventListener("dblclick", (e) => {
    const input = e.target.closest('input[type="range"]');
    const p = primary();
    if (!input || !p) return;
    input.value = p.def.params[input.name].value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  
  el.slip.addEventListener(
    "click",
    (e) => e.target.closest("#deselectBtn") && select([]),
  );
  
  el.deck.addEventListener("click", (e) => {
    const button = e.target.closest(".key");
    if (!button || state.busy) return;
    if (state.play && state.play.id === button.dataset.motion) stopMotion();
    else startPlay(button.dataset.motion);
  });
  
  const edits = {
    undoBtn: () => travel(-1),
    redoBtn: () => travel(1),
    mirrorBtn: () => {
      const made = state.picks
        .filter((p) => bot.parts.get(p.id) === p)
        .map(mirrorPart);
      const twins = made.filter((twin) => typeof twin !== "string");
      if (!twins.length) return say(made[0]);
      select(twins);
      settle();
      weld(twins[twins.length - 1]);
      if (twins.length > 1 || made.length > twins.length)
        say(
          `${plural(twins.length)} mirrored${made.length > twins.length ? `, ${made.length - twins.length} left where they were` : ""}.`,
        );
      return commit();
    },
    removeBtn: () => {
      const gone = state.picks.filter((p) => bot.parts.get(p.id) === p);
      const before = bot.parts.size;
      gone.forEach((p) => bot.parts.get(p.id) === p && removePart(p));
      const extra = before - bot.parts.size - gone.length;
      select([]);
      settle();
      say(
        `${gone.length === 1 ? gone[0].def.name : plural(gone.length)} removed${extra > 0 ? `, with ${extra} attached` : ""}.`,
      );
      commit();
    },
  };
  
  el.tools.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (button && !button.disabled && !state.busy) edits[button.id]();
  });
  
  document
    .querySelector(".tabs")
    .addEventListener(
      "click",
      (e) => e.target.dataset.tab && setTab(e.target.dataset.tab),
    );
  
  window.addEventListener("keydown", (e) => {
    if (
      e.altKey ||
      el.sheet.open ||
      el.shelf.open ||
      state.busy ||
      state.shooting
    )
      return;
    if (
      /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) &&
      e.target.type !== "range" &&
      e.target.type !== "radio"
    )
      return;
    const name = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const some = state.picks.length > 0;
    const placing = !!state.armed && !!state.drag && state.drag.ok;
    const chords = {
      z: () => travel(e.shiftKey ? 1 : -1),
      y: () => travel(1),
      a: () => select(allParts()),
    };
    const keys = state.armed
      ? {
          ArrowRight: () => stepSpot(1),
          ArrowDown: () => stepSpot(1),
          ArrowLeft: () => stepSpot(-1),
          ArrowUp: () => stepSpot(-1),
          Enter: placing && (() => endDrag(true) && disarm()),
          Escape: () => {
            disarm();
            say("Put back in the catalog.");
          },
        }
      : {
          Escape: some && (() => select([])),
          Delete: some && edits.removeBtn,
          Backspace: some && edits.removeBtn,
          m: some && (() => $("#mirrorBtn").click()),
          f: home,
        };
    const run = (e.metaKey || e.ctrlKey ? chords : keys)[name];
    if (!run || (state.armed && e.target === el.axis && name.startsWith("Arrow")))
      return;
    e.preventDefault();
    run();
  });
  
  el.name.addEventListener("input", () => {
    bot.name = el.name.value;
    doc().name = bot.name;
    drawDocs();
    refresh();
  });
  
  el.name.addEventListener("change", commit);
  
  $("#zoomIn").addEventListener("click", () => zoom(0.84));
  $("#zoomOut").addEventListener("click", () => zoom(1.19));
  $("#homeBtn").addEventListener("click", home);
  
  el.axis.addEventListener("pointerdown", (e) => {
    el.axis.setPointerCapture(e.pointerId);
    state.turn = {
      x: e.clientX,
      y: e.clientY,
      moved: false,
      ball: e.target.closest("[data-axis]"),
    };
  });
  
  el.axis.addEventListener("pointermove", (e) => {
    const { turn } = state;
    if (!turn) return;
    const [dx, dy] = [e.clientX - turn.x, e.clientY - turn.y];
    if (!turn.moved && Math.hypot(dx, dy) < 4) return;
    orbit(-dx * 0.014, -dy * 0.014);
    Object.assign(turn, { x: e.clientX, y: e.clientY, moved: true });
  });
  
  ["pointerup", "pointercancel"].forEach((type) =>
    el.axis.addEventListener(type, () => {
      const { turn } = state;
      state.turn = null;
      if (turn && !turn.moved && turn.ball)
        lookFrom(turn.ball.dataset.axis, +turn.ball.dataset.sign);
    }),
  );
  
  el.axis.addEventListener("keydown", (e) => {
    const moves = {
      ArrowLeft: () => orbit(-0.26, 0),
      ArrowRight: () => orbit(0.26, 0),
      ArrowUp: () => orbit(0, -0.2),
      ArrowDown: () => orbit(0, 0.2),
      "+": () => zoom(0.84),
      "=": () => zoom(0.84),
      "-": () => zoom(1.19),
      Home: home,
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    moves[e.key]();
  });
  
  // Workspaces
  el.docs.addEventListener("click", (e) => {
    if (state.busy) return;
    const { doc: open, close } = e.target.closest("button")?.dataset || {};
    if (close) closeDoc(close);
    else if (open && open !== docs.at) showDoc(open);
    else if (e.target.closest("#newDoc"))
      openDoc(parseDesign(JSON.stringify(blank())));
    if (close || open || e.target.closest("#newDoc"))
      say(
        bot.parts.size
          ? `${bot.name || "Untitled robot"} is on the plate.`
          : "Empty plate. Drag a chassis onto it, or open the library.",
      );
  });
  
  // Library. Each robot is built once on the plate to take its picture, one robot a frame, while the view holds still.
  const shootLibrary = async () => {
    const keep = snapshot();
    const picks = state.picks.map((p) => p.id);
    const shot = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    const set = new THREE.Scene();
    const lens = new THREE.PerspectiveCamera(24, 4 / 3, 0.1, 80);
    const lamp = new THREE.DirectionalLight("#fff1e0", 2.4);
    const lights = new THREE.PMREMGenerator(shot);
    shot.setSize(480, 360, false);
    shot.toneMapping = THREE.ACESFilmicToneMapping;
    lamp.position.set(4, 7, 5);
    set.environment = lights.fromScene(new RoomEnvironment(), 0.04).texture;
    set.add(new THREE.HemisphereLight("#dfe6ff", "#4a4f63", 0.5), lamp);
    Object.assign(state, { shooting: true, wanted: undefined });
    el.bench.inert = true;
    await LIBRARY.reduce(
      (before, entry) =>
        before.then(() => {
          if (state.wanted !== undefined || docs.thumbs[entry.id]) return null;
          loadDesign(parseDesign(JSON.stringify(entry)), false);
          robot.position.set(0, 0, 0);
          set.add(robot);
          robot.updateMatrixWorld(true);
          const bounds = new THREE.Box3().setFromObject(robot);
          const centre = bounds.getCenter(V());
          const size = bounds.getSize(V());
          lens.position
            .setFromSphericalCoords(
              (Math.max(size.y, Math.hypot(size.x, size.z) * 0.72) * 0.6) /
                Math.tan(rad(12)),
              1.26,
              0.62,
            )
            .add(centre);
          lens.lookAt(centre);
          shot.render(set, lens);
          docs.thumbs[entry.id] = shot.domElement.toDataURL("image/png");
          scene.add(robot);
          const slot = $(`[data-robot="${entry.id}"] .card__shot`, el.shelfBody);
          if (slot)
            slot.innerHTML = `<img src="${docs.thumbs[entry.id]}" alt="">`;
          return new Promise((next) => {
            setTimeout(next, 16);
          });
        }),
      Promise.resolve(),
    );
    lights.dispose();
    shot.dispose();
    shot.forceContextLoss();
    loadDesign(parseDesign(keep), false);
    select(picks.map((id) => bot.parts.get(id)));
    state.shooting = false;
    el.bench.inert = false;
  };
  
  const pickRobot = (id) => {
    const entry = LIBRARY.find((r) => r.id === id);
    el.shelf.close();
    openDoc(parseDesign(JSON.stringify(entry || blank())));
    say(
      entry
        ? `${entry.name} is on the plate. Change anything: it is your copy.`
        : "Empty plate. Drag a chassis onto it to start.",
    );
  };
  
  $("#libraryBtn").addEventListener("click", () => {
    if (state.busy || state.shooting) return;
    stopMotion();
    disarm();
    docs.thumbs = docs.thumbs || {};
    el.shelfBody.innerHTML = libraryHTML(LIBRARY, docs.thumbs);
    el.shelf.showModal();
    if (LIBRARY.every((r) => docs.thumbs[r.id])) return;
    shootLibrary()
      .catch(() => {
        scene.add(robot);
        state.shooting = false;
        el.bench.inert = false;
      })
      .then(() => state.wanted !== undefined && pickRobot(state.wanted));
  });
  
  // A robot chosen while the pictures are still being taken opens as soon as the plate is free again.
  el.shelfBody.addEventListener("click", (e) => {
    const card = e.target.closest("[data-robot]");
    if (!card) return;
    if (!state.shooting) return pickRobot(card.dataset.robot);
    state.wanted = card.dataset.robot;
    return el.shelf.close();
  });
  
  $("#libraryClose").addEventListener("click", () => el.shelf.close());
  
  // Import and export
  const fileName = () => slug(bot.name);
  
  const cleanFrame = () => {
    state.hush = true;
    markOutlines();
  };
  
  const exporters = {
    json: async () =>
      download(
        jsonBlob(serialize(bot, treeOf(rootPart()))),
        `${fileName()}.json`,
      ),
    glb: async () => download(await modelBlob(robot), `${fileName()}.glb`),
    still: async ({ mime, ext }) => {
      composer.render(0);
      download(await stillBlob(el.canvas, mime), `${fileName()}.${ext}`);
    },
    movie: async ({ mime, ext }) => {
      const id = $("#takeSelect").value;
      startPlay(
        id,
        MOTION[id].steps ? 1 : Math.max(1, Math.round(3.4 / MOTION[id].seconds)),
      );
      cleanFrame();
      state.take = { from: clock.t, seconds: state.play.total };
      const blob = await movieBlob(el.canvas, mime, state.take.seconds);
      download(blob, `${fileName()}.${ext}`);
    },
  };
  
  const runExport = async (button) => {
    const keep = state.picks;
    const buttons = [...el.sheetBody.querySelectorAll("button")];
    Object.assign(state, { busy: true });
    stopMotion();
    disarm();
    select([]);
    cleanFrame();
    buttons.forEach((b) => Object.assign(b, { disabled: true }));
    button.setAttribute("aria-busy", "true");
    el.sheetSay.dataset.tone = "note";
    el.sheetSay.textContent =
      button.dataset.export === "movie"
        ? "Rolling. Keep this tab in front until the take ends."
        : "Packing…";
    try {
      await exporters[button.dataset.export](button.dataset);
      el.sheetSay.textContent = `${button.textContent.trim()} saved as ${fileName()}.`;
    } catch (err) {
      el.sheetSay.dataset.tone = "error";
      el.sheetSay.textContent = `Export failed. ${err.message || "The browser could not write this format."}`;
    }
    Object.assign(state, { busy: false, take: null, hush: false });
    stopMotion();
    buttons.forEach((b) => Object.assign(b, { disabled: false }));
    button.removeAttribute("aria-busy");
    el.sheetBar.style.transform = "scaleX(0)";
    select(keep);
  };
  
  el.exportBtn.addEventListener("click", () => {
    el.sheetSay.textContent = "";
    el.sheet.showModal();
  });
  
  el.sheetBody.addEventListener("click", (e) => {
    const button = e.target.closest("[data-export]");
    if (button && !state.busy) runExport(button);
  });
  
  el.sheet.addEventListener("cancel", (e) => state.busy && e.preventDefault());
  $("#exportClose").addEventListener(
    "click",
    () => !state.busy && el.sheet.close(),
  );
  $("#importBtn").addEventListener("click", () => el.importFile.click());
  
  el.importFile.addEventListener("change", async () => {
    const [file] = el.importFile.files;
    el.importFile.value = "";
    if (!file) return;
    try {
      openDoc(parseDesign(await file.text()));
      say(
        `${bot.name || "The robot"} is on the plate, in a workspace of its own.`,
      );
    } catch (err) {
      say(`Import stopped. ${err.message}`, "error");
    }
  });
  
  $("#clearBtn").addEventListener("click", () => {
    if (!bot.parts.size || state.busy) return;
    disarm();
    clearPlate();
    select([]);
    settle();
    commit();
    say("Plate cleared. Undo brings the robot back.");
  });
  
  // Thumbnails (parts rendered as unpainted kit plastic)
  const makeThumbs = () => {
    try {
      const shot = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
      const set = new THREE.Scene();
      const lens = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
      const lamp = new THREE.DirectionalLight("#ffffff", 2.6);
      shot.setSize(176, 176, false);
      lamp.position.set(2, 4, 3);
      set.add(new THREE.HemisphereLight("#ffffff", "#3a3f44", 2), lamp);
      set.overrideMaterial = new THREE.MeshStandardMaterial({
        color: "#c3c8c7",
        roughness: 0.6,
      });
      const thumbs = Object.fromEntries(
        PARTS.map((def) => {
          const model = def.build(cleanConfig(def));
          set.add(model);
          const bounds = new THREE.Box3().setFromObject(model);
          const centre = bounds.getCenter(V());
          const reach = bounds.getSize(V()).length();
          lens.position.set(
            centre.x + reach * 0.9,
            centre.y + reach * 0.8,
            centre.z + reach * 1.6,
          );
          lens.lookAt(centre);
          shot.render(set, lens);
          const url = shot.domElement.toDataURL("image/png");
          set.remove(model);
          model.traverse((o) => o.isMesh && o.geometry.dispose());
          return [def.id, url];
        }),
      );
      shot.dispose();
      shot.forceContextLoss();
      return thumbs;
    } catch (err) {
      return {};
    }
  };
  
  // Loop
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (state.shooting) return;
    clock.dt = Math.min(1, (now - clock.last) / 1000 || 0);
    clock.last = now;
    clock.t += clock.dt;
    moveCamera();
    restPose();
    ground.y +=
      (ground.goal - ground.y) * (calm ? 1 : 1 - Math.exp(-clock.dt * 10));
    robot.position.set(0, ground.y, 0);
    robot.rotation.set(0, 0, 0);
    Object.assign(signal, { drive: 0, boost: 0, power: 1 });
    stepMotion();
    bot.parts.forEach(
      (p) => p.def.tick && p.def.tick(p, { t: clock.t, dt: clock.dt, signal }),
    );
    if (signal.power !== clock.power) {
      dim(signal.power);
      clock.power = signal.power;
    }
    if (state.take)
      el.sheetBar.style.transform = `scaleX(${clamp((clock.t - state.take.from) / state.take.seconds, 0, 1)})`;
    batch.update(clock.dt);
    composer.render(clock.dt);
  };
  
  // Boot
  document
    .querySelectorAll("[data-icon]")
    .forEach((node) =>
      node.insertAdjacentHTML("afterbegin", icon(node.dataset.icon)),
    );
  el.tray.innerHTML = trayHTML(GROUPS, PARTS, makeThumbs());
  el.deck.innerHTML = deckHTML(MOTIONS);
  el.axis.innerHTML = viewWidgetHTML();
  el.sheetBody.innerHTML = exportHTML(detectFormats(), MOTIONS);
  
  new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = el.stage;
    if (!w || !h) return;
    composer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }).observe(el.stage);
  
  dress();
  openDoc(parseDesign(JSON.stringify(LIBRARY[0])));
  loadAssets();
  say(
    "Drag a part from the catalog onto the robot, or pick one up and click where it goes.",
  );
  requestAnimationFrame(frame);
  document.body.dataset.state = "ready";
  