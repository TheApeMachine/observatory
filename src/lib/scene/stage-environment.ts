/**
 * Architectural 3D stage environment for Observatory's IsometricGrid:
 * - Nocturnal obsidian-indigo skydome shader
 * - Procedural brushed slate tabletop PBR textures + planar reflector
 * - Contact AO decals, sculpted pedestal, chamfer skirt & perimeter light trough
 * - Coordinate ruler ticks, Master Core emitter well, blueprint scan grid
 * - Corner telemetry brackets, concentric radar rings, orbital motes
 * - Slot grid, live placement/move ghost reticle, and hover cell outline
 * - Dynamic control-plane resize with GSAP transitions & full GPU disposal
 */
import gsap from "gsap";
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { GRID_HALF, GRID_STEP, PLINTH_HALF, PORT_Y } from "../isometric-scene-utils";
import { config } from "../mockup-catalog";

export interface StageEnvironmentHandle {
	skyMat: THREE.ShaderMaterial;
	baseHorizonColor: THREE.Color;
	targetHorizonColor: THREE.Color;
	floorMesh: THREE.Mesh;
	floorMat: THREE.MeshStandardMaterial;
	tableReflector: Reflector;
	contactAoGeo: THREE.PlaneGeometry;
	contactAoMat: THREE.MeshBasicMaterial;
	pedestalMesh: THREE.Mesh;
	pedestalMat: THREE.MeshStandardMaterial;
	perimeterTroughLine: THREE.LineSegments;
	troughMat: THREE.LineBasicMaterial;
	rulerTicks: THREE.LineSegments;
	rulerMat: THREE.LineBasicMaterial;
	emitterWellGroup: THREE.Group;
	emitterWellOuter: THREE.Mesh;
	emitterWellInner: THREE.Mesh;
	irisOuterMat: THREE.MeshBasicMaterial;
	irisInnerMat: THREE.MeshBasicMaterial;
	blueprintScanGrid: THREE.LineSegments;
	bpGridMat: THREE.LineBasicMaterial;
	rimLine: THREE.LineSegments;
	rimMat: THREE.LineBasicMaterial;
	cornerBracketMat: THREE.MeshBasicMaterial;
	radarRingA: THREE.Mesh;
	radarRingAMat: THREE.MeshBasicMaterial;
	radarRingB: THREE.Mesh;
	radarRingBMat: THREE.MeshBasicMaterial;
	motesPoints: THREE.Points;
	motesMat: THREE.PointsMaterial;
	slotBorderMat: THREE.LineBasicMaterial;
	slotGeo: THREE.EdgesGeometry;
	slotsGroup: THREE.Group;
	ghostGroup: THREE.Group;
	ghostPlinthMat: THREE.MeshStandardMaterial;
	ghostWireMat: THREE.LineBasicMaterial;
	hoverCellMesh: THREE.LineSegments;
	hoverCellMat: THREE.LineBasicMaterial;
	getPlateSpan: () => number;
	getGridHalf: () => number;
	resizeControlPlane: (
		nextHalf: number,
		animate: boolean,
		reducedMotion: boolean,
	) => { plateSpan: number; headTargetY: number; headTargetZ: number } | null;
	applyThemePalette: (
		mode: string,
		highContrast: boolean,
		hemi: THREE.HemisphereLight,
		sun: THREE.DirectionalLight,
		plinthMaterials: Array<{ isGhost: boolean; color: THREE.Color }>,
	) => void;
	dispose: () => void;
}

const computePlateSpan = (half: number) => (half * 2 + 1) * GRID_STEP + 1.4;

function buildDeckTextures() {
	const sz = 512;
	const colCanvas = document.createElement("canvas");
	colCanvas.width = sz;
	colCanvas.height = sz;
	const cctx = colCanvas.getContext("2d");
	const rghCanvas = document.createElement("canvas");
	rghCanvas.width = sz;
	rghCanvas.height = sz;
	const rctx = rghCanvas.getContext("2d");
	if (cctx && rctx) {
		cctx.fillStyle = "#141a26";
		cctx.fillRect(0, 0, sz, sz);
		rctx.fillStyle = "#b8b8b8";
		rctx.fillRect(0, 0, sz, sz);
		for (let i = 0; i < 4200; i++) {
			const x = Math.random() * sz;
			const y = Math.random() * sz;
			const a = Math.random() * 0.04;
			cctx.fillStyle =
				Math.random() > 0.5
					? `rgba(180,210,255,${a})`
					: `rgba(0,0,0,${a * 1.4})`;
			cctx.fillRect(x, y, 2 + Math.random() * 6, 1);
			const rv = 155 + Math.floor(Math.random() * 55);
			rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
			rctx.fillRect(x, y, 3, 2);
		}
		cctx.strokeStyle = "rgba(120, 165, 225, 0.08)";
		cctx.lineWidth = 1;
		for (let p = 0; p <= sz; p += 64) {
			cctx.beginPath();
			cctx.moveTo(p, 0);
			cctx.lineTo(p, sz);
			cctx.moveTo(0, p);
			cctx.lineTo(sz, p);
			cctx.stroke();
		}
		rctx.strokeStyle = "#707070";
		rctx.lineWidth = 2;
		for (let p = 0; p <= sz; p += 128) {
			rctx.strokeRect(p - 6, p - 6, 12, 12);
		}
	}
	const map = new THREE.CanvasTexture(colCanvas);
	map.wrapS = map.wrapT = THREE.RepeatWrapping;
	map.repeat.set(3, 3);
	map.colorSpace = THREE.SRGBColorSpace;
	const roughnessMap = new THREE.CanvasTexture(rghCanvas);
	roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
	roughnessMap.repeat.set(3, 3);
	return { map, roughnessMap };
}

function buildAoTexture() {
	const c = document.createElement("canvas");
	c.width = 128;
	c.height = 128;
	const g = c.getContext("2d");
	if (g) {
		const grad = g.createRadialGradient(64, 64, 18, 64, 64, 62);
		grad.addColorStop(0, "rgba(0,0,0,0.62)");
		grad.addColorStop(0.65, "rgba(0,0,0,0.28)");
		grad.addColorStop(1, "rgba(0,0,0,0)");
		g.fillStyle = grad;
		g.fillRect(0, 0, 128, 128);
	}
	return new THREE.CanvasTexture(c);
}

function buildTroughGeo(span: number) {
	const box = new THREE.BoxGeometry(span + 0.34, 0.04, span + 0.34);
	const edges = new THREE.EdgesGeometry(box);
	box.dispose();
	return edges;
}

function buildRulerGeo(span: number, half: number) {
	const pts: number[] = [];
	const rEdge = span * 0.5 + 0.08;
	for (let i = -half; i <= half; i++) {
		const pos = i * GRID_STEP;
		const tickLen = i === 0 ? 0.42 : 0.24;
		pts.push(pos, 0.012, -rEdge, pos, 0.012, -rEdge - tickLen);
		pts.push(pos, 0.012, rEdge, pos, 0.012, rEdge + tickLen);
		pts.push(-rEdge, 0.012, pos, -rEdge - tickLen, 0.012, pos);
		pts.push(rEdge, 0.012, pos, rEdge + tickLen, 0.012, pos);
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
	return geo;
}

function buildBlueprintGridGeo(span: number) {
	const pts: number[] = [];
	const half = span * 0.5;
	const step = span / 16;
	for (let i = 0; i <= 16; i++) {
		const c = -half + i * step;
		pts.push(c, 0.024, -half, c, 0.024, half);
		pts.push(-half, 0.024, c, half, 0.024, c);
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
	return geo;
}

export function createStageEnvironment(
	scene: THREE.Scene,
	world: THREE.Group,
): StageEnvironmentHandle {
	scene.fog = new THREE.FogExp2(0x040812, 0.0085);
	const skyGeo = new THREE.SphereGeometry(95, 32, 20);
	const skyMat = new THREE.ShaderMaterial({
		side: THREE.BackSide,
		depthWrite: false,
		uniforms: {
			uHorizonColor: { value: new THREE.Color(0x0c1c33) },
			uZenithColor: { value: new THREE.Color(0x04070f) },
		},
		vertexShader: `
			varying vec3 vWorldPos;
			void main() {
				vec4 wp = modelMatrix * vec4(position, 1.0);
				vWorldPos = wp.xyz;
				gl_Position = projectionMatrix * viewMatrix * wp;
			}
		`,
		fragmentShader: `
			uniform vec3 uHorizonColor;
			uniform vec3 uZenithColor;
			varying vec3 vWorldPos;
			void main() {
				float h = clamp(normalize(vWorldPos).y * 1.4 + 0.15, 0.0, 1.0);
				vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.72));
				gl_FragColor = vec4(col, 0.92);
			}
		`,
	});
	const skyMesh = new THREE.Mesh(skyGeo, skyMat);
	scene.add(skyMesh);
	const baseHorizonColor = new THREE.Color(0x0b1220);
	const targetHorizonColor = new THREE.Color(0x0b1220);

	const deckTex = buildDeckTextures();
	let currentGridHalf = GRID_HALF;
	let plateSpan = computePlateSpan(currentGridHalf);

	let floorGeo = new THREE.BoxGeometry(plateSpan, 0.28, plateSpan);
	const floorMat = new THREE.MeshStandardMaterial({
		color: 0xffffff,
		map: deckTex.map,
		roughnessMap: deckTex.roughnessMap,
		roughness: 0.62,
		metalness: 0.34,
		transparent: true,
		opacity: 0.78,
		depthWrite: false,
	});
	const floorMesh = new THREE.Mesh(floorGeo, floorMat);
	floorMesh.position.y = -0.145;
	floorMesh.renderOrder = -1;
	floorMesh.receiveShadow = true;
	world.add(floorMesh);

	let reflectorGeo = new THREE.PlaneGeometry(plateSpan - 0.16, plateSpan - 0.16);
	const tableReflector = new Reflector(reflectorGeo, {
		clipBias: 0.004,
		textureWidth: 512,
		textureHeight: 512,
		color: 0x222d42,
	});
	tableReflector.rotation.x = -Math.PI / 2;
	tableReflector.position.y = -0.014;
	tableReflector.renderOrder = -2;
	world.add(tableReflector);

	const contactAoTex = buildAoTexture();
	const contactAoGeo = new THREE.PlaneGeometry(
		config.plinth.size * 1.48,
		config.plinth.size * 1.48,
	);
	const contactAoMat = new THREE.MeshBasicMaterial({
		map: contactAoTex,
		transparent: true,
		depthWrite: false,
	});

	let pedestalGeo = new THREE.BoxGeometry(
		plateSpan + 1.5,
		0.44,
		plateSpan + 1.5,
	);
	const pedestalMat = new THREE.MeshStandardMaterial({
		color: 0x0c1018,
		roughness: 0.72,
		metalness: 0.28,
	});
	const pedestalMesh = new THREE.Mesh(pedestalGeo, pedestalMat);
	pedestalMesh.position.y = -0.52;
	pedestalMesh.receiveShadow = true;
	world.add(pedestalMesh);

	let troughGeo = buildTroughGeo(plateSpan);
	const troughMat = new THREE.LineBasicMaterial({
		color: 0x38bdf8,
		transparent: true,
		opacity: 0.52,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const perimeterTroughLine = new THREE.LineSegments(troughGeo, troughMat);
	perimeterTroughLine.position.y = -0.26;
	world.add(perimeterTroughLine);

	let rulerGeo = buildRulerGeo(plateSpan, GRID_HALF);
	const rulerMat = new THREE.LineBasicMaterial({
		color: 0x7dd3fc,
		transparent: true,
		opacity: 0.34,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const rulerTicks = new THREE.LineSegments(rulerGeo, rulerMat);
	world.add(rulerTicks);

	const emitterWellGroup = new THREE.Group();
	emitterWellGroup.position.set(0, 0.018, -3.5);
	const wellHousingGeo = new THREE.RingGeometry(0.92, 1.38, 64);
	const wellHousingMat = new THREE.MeshStandardMaterial({
		color: 0x0b111c,
		roughness: 0.32,
		metalness: 0.85,
		side: THREE.DoubleSide,
	});
	const wellHousing = new THREE.Mesh(wellHousingGeo, wellHousingMat);
	wellHousing.rotation.x = -Math.PI / 2;
	emitterWellGroup.add(wellHousing);

	const irisOuterGeo = new THREE.RingGeometry(
		1.18,
		1.24,
		48,
		1,
		0,
		Math.PI * 1.65,
	);
	const irisOuterMat = new THREE.MeshBasicMaterial({
		color: 0x38bdf8,
		transparent: true,
		opacity: 0.65,
		blending: THREE.AdditiveBlending,
		side: THREE.DoubleSide,
		depthWrite: false,
	});
	const emitterWellOuter = new THREE.Mesh(irisOuterGeo, irisOuterMat);
	emitterWellOuter.rotation.x = -Math.PI / 2;
	emitterWellOuter.position.y = 0.006;
	emitterWellGroup.add(emitterWellOuter);

	const irisInnerGeo = new THREE.RingGeometry(
		0.76,
		0.82,
		36,
		1,
		0,
		Math.PI * 1.4,
	);
	const irisInnerMat = new THREE.MeshBasicMaterial({
		color: 0xa78bfa,
		transparent: true,
		opacity: 0.58,
		blending: THREE.AdditiveBlending,
		side: THREE.DoubleSide,
		depthWrite: false,
	});
	const emitterWellInner = new THREE.Mesh(irisInnerGeo, irisInnerMat);
	emitterWellInner.rotation.x = -Math.PI / 2;
	emitterWellInner.position.y = 0.008;
	emitterWellGroup.add(emitterWellInner);
	world.add(emitterWellGroup);

	let bpGridGeo = buildBlueprintGridGeo(plateSpan);
	const bpGridMat = new THREE.LineBasicMaterial({
		color: 0x38bdf8,
		transparent: true,
		opacity: 0,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const blueprintScanGrid = new THREE.LineSegments(bpGridGeo, bpGridMat);
	blueprintScanGrid.visible = false;
	world.add(blueprintScanGrid);

	const initRimBox = new THREE.BoxGeometry(
		plateSpan + 0.06,
		0.29,
		plateSpan + 0.06,
	);
	let rimGeo = new THREE.EdgesGeometry(initRimBox);
	initRimBox.dispose();
	const rimMat = new THREE.LineBasicMaterial({
		color: 0x5c72a8,
		transparent: true,
		opacity: 0.42,
	});
	const rimLine = new THREE.LineSegments(rimGeo, rimMat);
	rimLine.position.y = -0.145;
	world.add(rimLine);

	const cornerBracketGeo = new THREE.BoxGeometry(0.95, 0.04, 0.09);
	const cornerBracketMat = new THREE.MeshBasicMaterial({
		color: 0x6384ff,
		transparent: true,
		opacity: 0.62,
	});
	const cornerSigns: Array<[number, number]> = [
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1],
	];
	const cornerBars: Array<{
		sx: number;
		sz: number;
		barX: THREE.Mesh;
		barZ: THREE.Mesh;
	}> = [];
	const positionCornerBrackets = (span: number) => {
		const cHalf = span * 0.5 - 0.18;
		for (const b of cornerBars) {
			b.barX.position.set(b.sx * (cHalf - 0.42), 0.015, b.sz * cHalf);
			b.barZ.position.set(b.sx * cHalf, 0.015, b.sz * (cHalf - 0.42));
		}
	};
	for (const [sx, sz] of cornerSigns) {
		const barX = new THREE.Mesh(cornerBracketGeo, cornerBracketMat);
		const barZ = new THREE.Mesh(cornerBracketGeo, cornerBracketMat);
		barZ.rotation.y = Math.PI / 2;
		world.add(barX, barZ);
		cornerBars.push({ sx, sz, barX, barZ });
	}
	positionCornerBrackets(plateSpan);

	let radarRingAGeo = new THREE.RingGeometry(
		plateSpan * 0.75,
		plateSpan * 0.754,
		96,
	);
	const radarRingAMat = new THREE.MeshBasicMaterial({
		color: 0x5b76b8,
		transparent: true,
		opacity: 0.18,
		side: THREE.DoubleSide,
	});
	const radarRingA = new THREE.Mesh(radarRingAGeo, radarRingAMat);
	radarRingA.rotation.x = -Math.PI / 2;
	radarRingA.position.y = -0.45;
	world.add(radarRingA);

	let radarRingBGeo = new THREE.RingGeometry(
		plateSpan * 0.92,
		plateSpan * 0.923,
		128,
	);
	const radarRingBMat = new THREE.MeshBasicMaterial({
		color: 0x38bdf8,
		transparent: true,
		opacity: 0.12,
		side: THREE.DoubleSide,
	});
	const radarRingB = new THREE.Mesh(radarRingBGeo, radarRingBMat);
	radarRingB.rotation.x = -Math.PI / 2;
	radarRingB.position.y = -0.7;
	world.add(radarRingB);

	const MOTE_COUNT = 160;
	const motePositions = new Float32Array(MOTE_COUNT * 3);
	for (let i = 0; i < MOTE_COUNT; i++) {
		const angle = (i / MOTE_COUNT) * Math.PI * 2 + ((i * 1.618033) % 1);
		const radius = 10.5 + ((i * 7.31) % 21);
		const y = -1.2 + ((i * 3.17) % 15.5);
		motePositions[i * 3] = Math.cos(angle) * radius;
		motePositions[i * 3 + 1] = y;
		motePositions[i * 3 + 2] = Math.sin(angle) * radius;
	}
	const motesGeo = new THREE.BufferGeometry();
	motesGeo.setAttribute(
		"position",
		new THREE.BufferAttribute(motePositions, 3),
	);
	const motesMat = new THREE.PointsMaterial({
		color: 0x7dd3fc,
		size: 0.16,
		transparent: true,
		opacity: 0.42,
		sizeAttenuation: true,
		depthWrite: false,
	});
	const motesPoints = new THREE.Points(motesGeo, motesMat);
	world.add(motesPoints);

	const slotBorderMat = new THREE.LineBasicMaterial({
		color: 0x4b5770,
		transparent: true,
		opacity: 0.32,
	});
	const slotBox = new THREE.BoxGeometry(
		config.plinth.size + 0.16,
		0.01,
		config.plinth.size + 0.16,
	);
	const slotGeo = new THREE.EdgesGeometry(slotBox);
	slotBox.dispose();
	const slotsGroup = new THREE.Group();
	world.add(slotsGroup);
	const rebuildSlotGrid = (half: number) => {
		while (slotsGroup.children.length > 0) {
			slotsGroup.remove(slotsGroup.children[0]);
		}
		for (let gx = -half; gx <= half; gx++) {
			for (let gz = -half; gz <= half; gz++) {
				const slotLine = new THREE.LineSegments(slotGeo, slotBorderMat);
				slotLine.position.set(gx * GRID_STEP, 0.006, gz * GRID_STEP);
				slotsGroup.add(slotLine);
			}
		}
	};
	rebuildSlotGrid(currentGridHalf);

	// Live 3D Placement / Move Ghost Reticle
	const ghostGroup = new THREE.Group();
	ghostGroup.visible = false;
	const ghostPlinthGeo = new THREE.BoxGeometry(
		config.plinth.size,
		config.plinth.height,
		config.plinth.size,
	);
	const ghostPlinthMat = new THREE.MeshStandardMaterial({
		color: 0x2fd38a,
		emissive: 0x2fd38a,
		emissiveIntensity: 0.45,
		transparent: true,
		opacity: 0.3,
		roughness: 0.3,
	});
	const ghostPlinth = new THREE.Mesh(ghostPlinthGeo, ghostPlinthMat);
	ghostPlinth.position.y = config.plinth.height / 2;
	ghostGroup.add(ghostPlinth);

	const ghostWireMat = new THREE.LineBasicMaterial({ color: 0x2fd38a });
	const ghostWireBox = new THREE.BoxGeometry(
		config.plinth.size + 0.08,
		1.5,
		config.plinth.size + 0.08,
	);
	const ghostWireGeo = new THREE.EdgesGeometry(ghostWireBox);
	ghostWireBox.dispose();
	const ghostWire = new THREE.LineSegments(ghostWireGeo, ghostWireMat);
	ghostWire.position.y = 0.76;
	ghostGroup.add(ghostWire);

	const arrowGeo = new THREE.ConeGeometry(0.18, 0.36, 4);
	const inArrowMat = new THREE.MeshBasicMaterial({ color: 0xfbfaf7 });
	const inArrow = new THREE.Mesh(arrowGeo, inArrowMat);
	inArrow.position.set(0, PORT_Y, PLINTH_HALF + 0.34);
	inArrow.rotation.x = -Math.PI / 2;
	ghostGroup.add(inArrow);

	const outArrowMat = new THREE.MeshBasicMaterial({ color: 0xffb547 });
	const outArrow = new THREE.Mesh(arrowGeo, outArrowMat);
	outArrow.position.set(PLINTH_HALF + 0.34, PORT_Y, 0);
	outArrow.rotation.z = -Math.PI / 2;
	ghostGroup.add(outArrow);
	world.add(ghostGroup);

	const hoverCellMat = new THREE.LineBasicMaterial({
		color: 0x7aa2ff,
		transparent: true,
		opacity: 0.75,
	});
	const hoverCellMesh = new THREE.LineSegments(slotGeo, hoverCellMat);
	hoverCellMesh.visible = false;
	hoverCellMesh.position.y = 0.014;
	world.add(hoverCellMesh);

	const resizeControlPlane = (
		nextHalf: number,
		animate: boolean,
		reducedMotion: boolean,
	) => {
		if (nextHalf === currentGridHalf) return null;
		const prevSpan = plateSpan;
		currentGridHalf = nextHalf;
		plateSpan = computePlateSpan(currentGridHalf);

		const oldFloor = floorGeo;
		floorGeo = new THREE.BoxGeometry(plateSpan, 0.28, plateSpan);
		floorMesh.geometry = floorGeo;
		oldFloor.dispose();

		const oldReflector = reflectorGeo;
		reflectorGeo = new THREE.PlaneGeometry(plateSpan - 0.16, plateSpan - 0.16);
		tableReflector.geometry = reflectorGeo;
		oldReflector.dispose();

		const oldPedestal = pedestalGeo;
		pedestalGeo = new THREE.BoxGeometry(
			plateSpan + 1.5,
			0.44,
			plateSpan + 1.5,
		);
		pedestalMesh.geometry = pedestalGeo;
		oldPedestal.dispose();

		const oldRim = rimGeo;
		const tmpRimBox = new THREE.BoxGeometry(
			plateSpan + 0.06,
			0.29,
			plateSpan + 0.06,
		);
		rimGeo = new THREE.EdgesGeometry(tmpRimBox);
		tmpRimBox.dispose();
		rimLine.geometry = rimGeo;
		oldRim.dispose();

		const oldTrough = troughGeo;
		troughGeo = buildTroughGeo(plateSpan);
		perimeterTroughLine.geometry = troughGeo;
		oldTrough.dispose();

		const oldRuler = rulerGeo;
		rulerGeo = buildRulerGeo(plateSpan, currentGridHalf);
		rulerTicks.geometry = rulerGeo;
		oldRuler.dispose();

		const oldBpGrid = bpGridGeo;
		bpGridGeo = buildBlueprintGridGeo(plateSpan);
		blueprintScanGrid.geometry = bpGridGeo;
		oldBpGrid.dispose();

		positionCornerBrackets(plateSpan);
		rebuildSlotGrid(currentGridHalf);

		const oldRingA = radarRingAGeo;
		radarRingAGeo = new THREE.RingGeometry(
			plateSpan * 0.75,
			plateSpan * 0.754,
			96,
		);
		radarRingA.geometry = radarRingAGeo;
		oldRingA.dispose();

		const oldRingB = radarRingBGeo;
		radarRingBGeo = new THREE.RingGeometry(
			plateSpan * 0.92,
			plateSpan * 0.923,
			128,
		);
		radarRingB.geometry = radarRingBGeo;
		oldRingB.dispose();

		const headTargetZ = -(currentGridHalf * GRID_STEP - 0.5);
		const headTargetY = 5.1;
		if (animate && !reducedMotion) {
			const startScale = prevSpan / plateSpan;
			gsap.fromTo(
				[floorMesh.scale, pedestalMesh.scale, rimLine.scale],
				{ x: startScale, z: startScale },
				{ x: 1, z: 1, duration: 0.65, ease: "power3.out" },
			);
			gsap.fromTo(
				rimMat,
				{ opacity: 0.95 },
				{ opacity: 0.42, duration: 0.9, ease: "power2.out" },
			);
			gsap.to(emitterWellGroup.position, {
				z: headTargetZ,
				duration: 0.75,
				ease: "power2.out",
			});
		} else {
			emitterWellGroup.position.z = headTargetZ;
		}
		return { plateSpan, headTargetY, headTargetZ };
	};

	const applyThemePalette = (
		m: string,
		hc: boolean,
		hemi: THREE.HemisphereLight,
		sun: THREE.DirectionalLight,
		plinthMaterials: Array<{ isGhost: boolean; color: THREE.Color }>,
	) => {
		if (m === "light") {
			floorMat.color.setHex(hc ? 0xe5e8ee : 0xd8dce5);
			pedestalMat.color.setHex(hc ? 0xcbd2e0 : 0xbfc7d6);
			rimMat.color.setHex(hc ? 0x2a3954 : 0x6c7c9c);
			rimMat.opacity = hc ? 0.65 : 0.44;
			cornerBracketMat.color.setHex(0x4f46e5);
			cornerBracketMat.opacity = 0.58;
			radarRingAMat.color.setHex(0x64748b);
			radarRingAMat.opacity = 0.16;
			radarRingBMat.color.setHex(0x0ea5e9);
			radarRingBMat.opacity = 0.12;
			motesMat.color.setHex(0x475569);
			motesMat.opacity = 0.28;
			slotBorderMat.color.setHex(hc ? 0x242b38 : 0x7b8496);
			slotBorderMat.opacity = hc ? 0.55 : 0.35;
			hemi.intensity = 1.45;
			sun.intensity = 2.05;
			for (const p of plinthMaterials) {
				if (!p.isGhost) p.color.set(hc ? "#FFFFFF" : config.palette.plinth);
			}
		} else if (m === "dim") {
			floorMat.color.setHex(hc ? 0x202736 : 0x222938);
			pedestalMat.color.setHex(hc ? 0x151b26 : 0x171d29);
			rimMat.color.setHex(hc ? 0x8ea0c4 : 0x6277a3);
			rimMat.opacity = hc ? 0.62 : 0.44;
			cornerBracketMat.color.setHex(0x60a5fa);
			cornerBracketMat.opacity = 0.62;
			radarRingAMat.color.setHex(0x6379a8);
			radarRingAMat.opacity = 0.18;
			radarRingBMat.color.setHex(0x38bdf8);
			radarRingBMat.opacity = 0.12;
			motesMat.color.setHex(0x93c5fd);
			motesMat.opacity = 0.38;
			slotBorderMat.color.setHex(hc ? 0x8ea0c4 : 0x5c6a85);
			slotBorderMat.opacity = hc ? 0.52 : 0.32;
			hemi.intensity = 1.25;
			sun.intensity = 1.95;
			for (const p of plinthMaterials) {
				if (!p.isGhost) p.color.set(hc ? "#384359" : "#2D3546");
			}
		} else {
			floorMat.color.setHex(hc ? 0x0d1017 : 0x131720);
			pedestalMat.color.setHex(hc ? 0x07090e : 0x0b0f17);
			rimMat.color.setHex(hc ? 0x8aa2d6 : 0x4f6491);
			rimMat.opacity = hc ? 0.64 : 0.42;
			cornerBracketMat.color.setHex(0x38bdf8);
			cornerBracketMat.opacity = 0.65;
			radarRingAMat.color.setHex(0x526b9e);
			radarRingAMat.opacity = 0.2;
			radarRingBMat.color.setHex(0x38bdf8);
			radarRingBMat.opacity = 0.13;
			motesMat.color.setHex(0x7dd3fc);
			motesMat.opacity = 0.45;
			slotBorderMat.color.setHex(hc ? 0x8a99b8 : 0x455069);
			slotBorderMat.opacity = hc ? 0.55 : 0.34;
			hemi.intensity = 1.15;
			sun.intensity = 1.95;
			for (const p of plinthMaterials) {
				if (!p.isGhost) p.color.set(hc ? "#242C3D" : "#1E2431");
			}
		}
	};

	const dispose = () => {
		floorGeo.dispose();
		floorMat.dispose();
		pedestalGeo.dispose();
		pedestalMat.dispose();
		rimGeo.dispose();
		rimMat.dispose();
		troughGeo.dispose();
		troughMat.dispose();
		rulerGeo.dispose();
		rulerMat.dispose();
		bpGridGeo.dispose();
		bpGridMat.dispose();
		wellHousingGeo.dispose();
		wellHousingMat.dispose();
		irisOuterGeo.dispose();
		irisOuterMat.dispose();
		irisInnerGeo.dispose();
		irisInnerMat.dispose();
		cornerBracketGeo.dispose();
		cornerBracketMat.dispose();
		radarRingAGeo.dispose();
		radarRingAMat.dispose();
		radarRingBGeo.dispose();
		radarRingBMat.dispose();
		motesGeo.dispose();
		motesMat.dispose();
		skyGeo.dispose();
		skyMat.dispose();
		deckTex.map.dispose();
		deckTex.roughnessMap.dispose();
		contactAoTex.dispose();
		contactAoGeo.dispose();
		contactAoMat.dispose();
		reflectorGeo.dispose();
		tableReflector.dispose();
		slotGeo.dispose();
		slotBorderMat.dispose();
		ghostPlinthGeo.dispose();
		ghostPlinthMat.dispose();
		ghostWireGeo.dispose();
		ghostWireMat.dispose();
		arrowGeo.dispose();
		inArrowMat.dispose();
		outArrowMat.dispose();
		hoverCellMat.dispose();
	};

	return {
		skyMat,
		baseHorizonColor,
		targetHorizonColor,
		floorMesh,
		floorMat,
		tableReflector,
		contactAoGeo,
		contactAoMat,
		pedestalMesh,
		pedestalMat,
		perimeterTroughLine,
		troughMat,
		rulerTicks,
		rulerMat,
		emitterWellGroup,
		emitterWellOuter,
		emitterWellInner,
		irisOuterMat,
		irisInnerMat,
		blueprintScanGrid,
		bpGridMat,
		rimLine,
		rimMat,
		cornerBracketMat,
		radarRingA,
		radarRingAMat,
		radarRingB,
		radarRingBMat,
		motesPoints,
		motesMat,
		slotBorderMat,
		slotGeo,
		slotsGroup,
		ghostGroup,
		ghostPlinthMat,
		ghostWireMat,
		hoverCellMesh,
		hoverCellMat,
		getPlateSpan: () => plateSpan,
		getGridHalf: () => currentGridHalf,
		resizeControlPlane,
		applyThemePalette,
		dispose,
	};
}
