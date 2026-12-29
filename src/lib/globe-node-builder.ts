import { gsap } from "gsap";
import * as THREE from "three";
import type { AgentBuiltModel } from "./agent-builder";
import {
	type GeoAlert,
	type GeoEntity,
	SPECIAL_NODES,
	type TypedPortDef,
} from "./graph-ir";
import { type BuiltPort, config, type ModelPalette } from "./mockup-catalog";

export interface GlobeBuiltModel extends AgentBuiltModel {
	updateGlobeData?: (
		entities: GeoEntity[],
		alerts: GeoAlert[],
		focusLng?: number,
	) => void;
}

const GLOBE_RADIUS = 0.86;
const GLOBE_CENTER_Y = 1.24;

let cachedGlobeTexture: THREE.CanvasTexture | null = null;

function getGlobeTexture(): THREE.CanvasTexture {
	if (cachedGlobeTexture) return cachedGlobeTexture;
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 256;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		// Deep tactical ocean base
		const grad = ctx.createLinearGradient(0, 0, 0, 256);
		grad.addColorStop(0, "#0b1a2a");
		grad.addColorStop(0.5, "#0f2438");
		grad.addColorStop(1, "#091624");
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, 512, 256);

		// Stylized continental landmasses (equirectangular approx)
		ctx.fillStyle = "#1b4459";
		ctx.strokeStyle = "#2fd3c8";
		ctx.lineWidth = 1;
		const landmasses: Array<Array<[number, number]>> = [
			// North America
			[
				[-135, 60],
				[-95, 65],
				[-60, 48],
				[-80, 25],
				[-105, 20],
				[-125, 38],
			],
			// South America
			[
				[-80, 10],
				[-35, -5],
				[-55, -50],
				[-72, -45],
				[-81, -5],
			],
			// Europe
			[
				[-10, 36],
				[30, 36],
				[42, 62],
				[10, 68],
				[-8, 52],
			],
			// Africa
			[
				[-17, 16],
				[10, 35],
				[40, 30],
				[50, 10],
				[32, -33],
				[16, -34],
				[8, 4],
			],
			// Asia + Japan
			[
				[35, 68],
				[140, 66],
				[145, 42],
				[122, 22],
				[102, 2],
				[75, 10],
				[45, 28],
			],
			[
				[130, 31],
				[142, 35],
				[145, 44],
				[139, 41],
				[135, 34],
			],
			// Australia
			[
				[114, -22],
				[153, -25],
				[148, -38],
				[116, -34],
			],
		];
		for (const poly of landmasses) {
			ctx.beginPath();
			poly.forEach(([lng, lat], i) => {
				const x = ((lng + 180) / 360) * 512;
				const y = ((90 - lat) / 180) * 256;
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			});
			ctx.closePath();
			ctx.fill();
			ctx.stroke();
		}

		// Latitude / longitude graticule
		ctx.strokeStyle = "rgba(82, 242, 226, 0.2)";
		ctx.lineWidth = 0.7;
		for (let lng = -180; lng <= 180; lng += 30) {
			const x = ((lng + 180) / 360) * 512;
			ctx.beginPath();
			ctx.moveTo(x, 0);
			ctx.lineTo(x, 256);
			ctx.stroke();
		}
		for (let lat = -60; lat <= 60; lat += 30) {
			const y = ((90 - lat) / 180) * 256;
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(512, y);
			ctx.stroke();
		}
	}

	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.needsUpdate = true;
	cachedGlobeTexture = tex;
	return tex;
}

function latLngToSphere(
	lat: number,
	lng: number,
	radius: number,
): THREE.Vector3 {
	const phi = THREE.MathUtils.degToRad(90 - lat);
	const theta = THREE.MathUtils.degToRad(lng + 180);
	return new THREE.Vector3(
		-radius * Math.sin(phi) * Math.cos(theta),
		radius * Math.cos(phi),
		radius * Math.sin(phi) * Math.sin(theta),
	);
}

function createPlinthSlab(w: number, h: number, d: number, r = 0.16) {
	const shape = new THREE.Shape();
	const x = w / 2 - r;
	const y = d / 2 - r;
	shape.absarc(x, y, r, 0, Math.PI / 2, false);
	shape.absarc(-x, y, r, Math.PI / 2, Math.PI, false);
	shape.absarc(-x, -y, r, Math.PI, Math.PI * 1.5, false);
	shape.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2, false);

	const b = Math.min(r * 0.45, h * 0.28, 0.04);
	const geo = new THREE.ExtrudeGeometry(shape, {
		depth: Math.max(h - b * 2, 0.01),
		bevelEnabled: true,
		bevelThickness: b,
		bevelSize: b,
		bevelSegments: 2,
		curveSegments: 6,
	});
	geo.rotateX(-Math.PI / 2);
	geo.translate(0, b, 0);
	return geo;
}

function buildGlobePorts(
	root: THREE.Group,
	trimMat: THREE.MeshStandardMaterial,
	accentColor: string,
	list: TypedPortDef[],
	dir: "in" | "out",
): BuiltPort[] {
	const P = config.plinth;
	return list.map((port, index) => {
		const offset = (index - (list.length - 1) / 2) * P.portSpacing;
		const y = P.height * 0.5;
		const outward =
			dir === "in" ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
		const face = P.size / 2;
		const base: [number, number, number] =
			dir === "in" ? [offset, y, face] : [face, y, -offset];
		const rot: [number, number, number] =
			dir === "in" ? [Math.PI / 2, 0, 0] : [0, 0, -Math.PI / 2];

		const innerColor = dir === "in" ? config.palette.paper : accentColor;
		const inner = new THREE.MeshStandardMaterial({
			color: innerColor,
			roughness: 0.3,
			emissive: innerColor,
			emissiveIntensity: 0,
		});

		const collar = new THREE.Mesh(
			new THREE.CylinderGeometry(0.11, 0.12, 0.07, 20),
			trimMat,
		);
		collar.position.set(...base);
		collar.rotation.set(...rot);
		root.add(collar);

		const core = new THREE.Mesh(
			new THREE.CylinderGeometry(0.072, 0.072, 0.03, 16),
			inner,
		);
		core.position.set(0, 0.04, 0);
		collar.add(core);

		const tip = new THREE.Vector3(...base).addScaledVector(outward, 0.09);
		return {
			name: port.name,
			note: port.note,
			via: port.via,
			dir,
			index,
			collar,
			inner,
			pos: tip,
			normal: outward,
		};
	});
}

/**
 * Builds the first-class 3D World Globe node mounted on a standard Observatory
 * 3x3 plinth, complete with live spherical entity blips & pulsing alert rings.
 */
export function buildGlobeNodeModel(): GlobeBuiltModel {
	const P = config.plinth;
	const spec = SPECIAL_NODES["world-globe"];
	const palette: ModelPalette = {
		body: spec.swatch,
		deep: "#0F6B64",
		accent: spec.accent,
	};

	const mats: Record<string, THREE.MeshStandardMaterial> = {
		body: new THREE.MeshStandardMaterial({
			color: palette.body,
			roughness: 0.4,
			metalness: 0.18,
		}),
		deep: new THREE.MeshStandardMaterial({
			color: palette.deep,
			roughness: 0.5,
			metalness: 0.25,
		}),
		accent: new THREE.MeshStandardMaterial({
			color: palette.accent,
			roughness: 0.25,
			emissive: palette.accent,
			emissiveIntensity: 0.35,
		}),
		trim: new THREE.MeshStandardMaterial({
			color: config.palette.graphite,
			roughness: 0.38,
			metalness: 0.45,
		}),
		plinth: new THREE.MeshStandardMaterial({
			color: config.palette.plinth,
			roughness: 0.7,
		}),
		band: new THREE.MeshStandardMaterial({
			color: palette.body,
			emissive: palette.body,
			emissiveIntensity: 0.25,
			roughness: 0.4,
		}),
		light: new THREE.MeshStandardMaterial({
			color: config.palette.levels.ok,
			roughness: 0.3,
			emissive: config.palette.levels.ok,
			emissiveIntensity: 1.4,
		}),
	};

	const root = new THREE.Group();

	const plinthMesh = new THREE.Mesh(
		createPlinthSlab(P.size, P.height, P.size, 0.16),
		mats.plinth,
	);
	plinthMesh.castShadow = true;
	plinthMesh.receiveShadow = true;
	root.add(plinthMesh);

	const bandMesh = new THREE.Mesh(
		createPlinthSlab(P.size + 0.03, 0.06, P.size + 0.03, 0.17),
		mats.band,
	);
	bandMesh.position.set(0, P.height * 0.32, 0);
	root.add(bandMesh);

	const lamp = new THREE.Mesh(
		new THREE.SphereGeometry(0.08, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
		mats.light,
	);
	lamp.position.set(P.size / 2 - 0.22, P.height, P.size / 2 - 0.22);
	root.add(lamp);

	const body = new THREE.Group();
	body.position.set(0, P.height, 0);
	root.add(body);

	// Pedestal cradle ring
	const cradle = new THREE.Mesh(
		new THREE.CylinderGeometry(0.68, 0.88, 0.2, 32),
		mats.trim,
	);
	cradle.position.y = 0.1;
	cradle.castShadow = true;
	cradle.receiveShadow = true;
	body.add(cradle);

	const cradleGlow = new THREE.Mesh(
		new THREE.TorusGeometry(0.7, 0.025, 10, 48),
		mats.accent,
	);
	cradleGlow.rotation.x = Math.PI / 2;
	cradleGlow.position.y = 0.2;
	body.add(cradleGlow);

	// Rotating orbital sphere assembly
	const spherePivot = new THREE.Group();
	spherePivot.position.y = GLOBE_CENTER_Y;
	body.add(spherePivot);

	const globeMat = new THREE.MeshStandardMaterial({
		map: getGlobeTexture(),
		roughness: 0.32,
		metalness: 0.15,
		emissive: "#0c3547",
		emissiveIntensity: 0.45,
	});
	const globeMesh = new THREE.Mesh(
		new THREE.SphereGeometry(GLOBE_RADIUS, 40, 28),
		globeMat,
	);
	globeMesh.castShadow = true;
	spherePivot.add(globeMesh);

	// Subtle holographic atmosphere shell
	const atmoMesh = new THREE.Mesh(
		new THREE.SphereGeometry(GLOBE_RADIUS * 1.055, 32, 20),
		new THREE.MeshBasicMaterial({
			color: "#52F2E2",
			transparent: true,
			opacity: 0.12,
			side: THREE.BackSide,
			depthWrite: false,
		}),
	);
	spherePivot.add(atmoMesh);

	// Outer tilted orbital gimbal ring
	const gimbal = new THREE.Mesh(
		new THREE.TorusGeometry(GLOBE_RADIUS * 1.24, 0.024, 10, 64),
		mats.accent,
	);
	gimbal.position.y = GLOBE_CENTER_Y;
	gimbal.rotation.set(Math.PI / 2.6, 0.3, 0);
	body.add(gimbal);

	// Container for live moving GeoEntity blips + alert rings on the miniature sphere
	const blipsGroup = new THREE.Group();
	spherePivot.add(blipsGroup);

	const blipGeo = new THREE.SphereGeometry(0.036, 10, 8);
	const aircraftMat = new THREE.MeshBasicMaterial({ color: "#38BDF8" });
	const vesselMat = new THREE.MeshBasicMaterial({ color: "#2DD4BF" });
	const otherMat = new THREE.MeshBasicMaterial({ color: "#FFC845" });
	const alertRingGeo = new THREE.RingGeometry(0.055, 0.095, 20);
	const alertMat = new THREE.MeshBasicMaterial({
		color: "#FF4A5C",
		side: THREE.DoubleSide,
		transparent: true,
		opacity: 0.9,
	});

	const alertRings: THREE.Mesh[] = [];
	let targetYaw: number | null = null;

	const updateGlobeData = (
		entities: GeoEntity[],
		alerts: GeoAlert[],
		focusLng?: number,
	) => {
		while (blipsGroup.children.length > 0) {
			blipsGroup.remove(blipsGroup.children[0]);
		}
		alertRings.length = 0;

		if (typeof focusLng === "number") {
			targetYaw = THREE.MathUtils.degToRad(-focusLng - 90);
		}

		for (const ent of entities.slice(0, 64)) {
			const mat =
				ent.category === "aircraft"
					? aircraftMat
					: ent.category === "vessel"
						? vesselMat
						: otherMat;
			const mesh = new THREE.Mesh(blipGeo, mat);
			const r =
				ent.category === "aircraft"
					? GLOBE_RADIUS + 0.055
					: GLOBE_RADIUS + 0.025;
			mesh.position.copy(latLngToSphere(ent.lat, ent.lng, r));
			blipsGroup.add(mesh);
		}

		for (const al of alerts.slice(0, 12)) {
			const ring = new THREE.Mesh(alertRingGeo, alertMat);
			const pos = latLngToSphere(al.lat, al.lng, GLOBE_RADIUS + 0.045);
			ring.position.copy(pos);
			ring.lookAt(pos.clone().multiplyScalar(2));
			blipsGroup.add(ring);
			alertRings.push(ring);
		}
	};

	const tickAgent = (t: number, dt: number) => {
		gimbal.rotation.z = t * 0.32;
		if (targetYaw !== null) {
			// Gently align focus longitude with subtle breathing drift
			const desired = targetYaw + Math.sin(t * 0.25) * 0.18;
			spherePivot.rotation.y += (desired - spherePivot.rotation.y) * 0.05;
		} else {
			spherePivot.rotation.y += dt * 0.28;
		}
		const pulse = 0.85 + Math.sin(t * 5.2) * 0.38;
		for (const r of alertRings) {
			r.scale.setScalar(pulse);
		}
	};

	const ports = [
		...buildGlobePorts(root, mats.trim, palette.accent, spec.inputs, "in"),
		...buildGlobePorts(root, mats.trim, palette.accent, spec.outputs, "out"),
	];

	const fullBox = new THREE.Box3().setFromObject(root);
	const s = Math.max(
		...[fullBox.min.x, fullBox.max.x, fullBox.min.z, fullBox.max.z].map(
			Math.abs,
		),
	);
	const bodyBox = new THREE.Box3().setFromObject(body);

	return {
		root,
		body,
		mats,
		palette,
		ports,
		parts: [spherePivot, gimbal],
		top: new THREE.Vector3(0, fullBox.max.y + 0.06, 0),
		spin: { target: spherePivot, axis: "y" },
		extent: { s, y0: fullBox.min.y, y1: fullBox.max.y },
		bodyBox,
		ctx: gsap.context(() => {}),
		stateTween: null,
		tickAgent,
		updateGlobeData,
		disposeCustom: () => {
			const geos = new Set<THREE.BufferGeometry>([blipGeo, alertRingGeo]);
			root.traverse((o) => {
				const geo = (o as THREE.Mesh).geometry;
				if (geo) geos.add(geo);
			});
			geos.forEach((g) => g.dispose());
			aircraftMat.dispose();
			vesselMat.dispose();
			otherMat.dispose();
			alertMat.dispose();
		},
	};
}
