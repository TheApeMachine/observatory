import { gsap } from "gsap";
import * as THREE from "three";
import {
	acceleratedRaycast,
	computeBoundsTree,
	disposeBoundsTree,
} from "three-mesh-bvh";
import {
	type AgentDesignPart,
	type AgentLibraryEntry,
	type AgentPartDef,
	LIBRARY,
	LOOK,
	MATERIALS,
	PARTS,
} from "./catalog/agent/data.js";
import { parseDesign } from "./catalog/agent/schemas.js";
import { META, tag } from "./catalog/agent/utils.js";
import type { BuiltModel, BuiltPort, ModelPalette } from "./mockup-catalog";
import { config } from "./mockup-catalog";

// Register three-mesh-bvh on Three.js prototypes exactly like mockup/agent/main.js
let bvhPatched = false;
function ensureBvhPatched() {
	if (bvhPatched) return;
	bvhPatched = true;
	const proto = THREE.BufferGeometry.prototype as THREE.BufferGeometry & {
		computeBoundsTree?: typeof computeBoundsTree;
		disposeBoundsTree?: typeof disposeBoundsTree;
	};
	proto.computeBoundsTree = computeBoundsTree;
	proto.disposeBoundsTree = disposeBoundsTree;
	THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

const PART_BY_ID = new Map<string, AgentPartDef>(PARTS.map((p) => [p.id, p]));
const LIBRARY_BY_ID = new Map<string, AgentLibraryEntry>(
	LIBRARY.map((r) => [r.id, r]),
);

const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rad = THREE.MathUtils.degToRad;

export interface AgentPortSpec {
	name: string;
	note: string;
	via: string[];
}

export type AgentMotionMood =
	| "idle"
	| "thinking"
	| "tool_calling"
	| "mutating_graph"
	| "speaking"
	| "celebrating"
	| "error";

export interface AgentBuiltModel extends BuiltModel {
	tickAgent?: (
		t: number,
		dt: number,
		mood?: AgentMotionMood,
		moodAge?: number,
		facingOffsetY?: number,
		speakingRms?: number,
	) => void;
}

export const FEATURED_AGENT_PRESETS = [
	"biscuit",
	"vesper",
	"warden",
	"sparky",
	"pathfinder",
	"zeta",
	"kestrel",
	"paladin",
	"bulwark",
	"skitter",
	"kettle",
	"pearl",
]
	.map((id) => LIBRARY_BY_ID.get(id))
	.filter((x): x is AgentLibraryEntry => Boolean(x));

export function getAgentPreset(id: string): AgentLibraryEntry {
	return LIBRARY_BY_ID.get(id) ?? LIBRARY[0];
}

interface MountedPart {
	id: string;
	def: AgentPartDef;
	cfg: Record<string, unknown>;
	parent: string | null;
	socket: string;
	port: string;
	mirror: boolean;
	phase: number;
	turn?: number;
	normal: THREE.Vector3;
	base: THREE.Quaternion;
	pivot: THREE.Group;
	body: THREE.Group;
	joints: Record<string, THREE.Object3D[]>;
	refs: Record<string, THREE.Object3D>;
}

function meta(obj: THREE.Object3D): Record<string, unknown> {
	return META.get(obj) ?? {};
}

function walkOwn(node: THREE.Object3D, visit: (o: THREE.Object3D) => void) {
	for (const child of node.children) {
		if (meta(child).part) continue;
		visit(child);
		walkOwn(child, visit);
	}
}

function meshesUnder(node: THREE.Object3D): THREE.Mesh[] {
	const out: THREE.Mesh[] = [];
	walkOwn(node, (o) => {
		if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
	});
	return out;
}

function socketNode(host: MountedPart, name: string): THREE.Object3D {
	const [role, idx] = name.split(":");
	return host.joints[role]?.[Number(idx)] ?? host.body;
}

function socketOf(host: MountedPart, o: THREE.Object3D | null): string {
	if (!o || o === host.body) return "";
	const role = o.userData.joint as string | undefined;
	if (role && host.joints[role]) {
		return `${role}:${host.joints[role].indexOf(o)}`;
	}
	return socketOf(host, o.parent);
}

function boundsIn(node: THREE.Object3D, meshes: THREE.Mesh[]): THREE.Box3 {
	const inverse = new THREE.Matrix4().copy(node.matrixWorld).invert();
	const box = new THREE.Box3();
	for (const m of meshes) {
		if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
		if (m.geometry.boundingBox) {
			box.union(
				m.geometry.boundingBox
					.clone()
					.applyMatrix4(
						new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld),
					),
			);
		}
	}
	return box;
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

function buildPlinthPorts(
	root: THREE.Group,
	trimMat: THREE.MeshStandardMaterial,
	accentColor: string,
	list: AgentPortSpec[],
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
			...port,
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
 * Builds an original procedural 3D robot from mockup/agent/data.js LIBRARY
 * using the exact parseDesign + CSG + BVH raycast + restPose pipeline from
 * mockup/agent/main.js, mounted on an Observatory plinth with IN/OUT ports.
 */
export function buildAgentModel(
	presetId: string,
	palette: ModelPalette,
	inputs: AgentPortSpec[],
	outputs: AgentPortSpec[],
): AgentBuiltModel {
	ensureBvhPatched();

	const P = config.plinth;
	const rawDesign = getAgentPreset(presetId);
	// Run the original schema parser so `seat("torso", "collar")`, `seat("arm-r", "wrist")`, etc.
	// resolve into exact `fit` probes and validated configs identical to mockup/agent/main.js!
	const design = parseDesign(JSON.stringify(rawDesign));

	const mats: Record<string, THREE.MeshStandardMaterial> = {
		body: new THREE.MeshStandardMaterial({
			color: palette.body,
			roughness: 0.5,
		}),
		deep: new THREE.MeshStandardMaterial({
			color: palette.deep,
			roughness: 0.5,
		}),
		accent: new THREE.MeshStandardMaterial({
			color: palette.accent,
			roughness: 0.3,
			emissive: palette.accent,
			emissiveIntensity: 0,
		}),
		trim: new THREE.MeshStandardMaterial({
			color: config.palette.graphite,
			roughness: 0.4,
			metalness: 0.35,
		}),
		plinth: new THREE.MeshStandardMaterial({
			color: config.palette.plinth,
			roughness: 0.7,
		}),
		band: new THREE.MeshStandardMaterial({
			color: palette.deep,
			roughness: 0.45,
		}),
		light: new THREE.MeshStandardMaterial({
			color: config.palette.levels.ok,
			roughness: 0.3,
			emissive: config.palette.levels.ok,
			emissiveIntensity: 1.4,
		}),
	};

	const root = new THREE.Group();

	// Standard 3x3 beveled plinth matching mockup/components.js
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

	// Status lamp dome on the front corner of the plinth
	const lamp = new THREE.Mesh(
		new THREE.SphereGeometry(0.08, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
		mats.light,
	);
	lamp.position.set(P.size / 2 - 0.22, P.height, P.size / 2 - 0.22);
	root.add(lamp);

	// Assemble the original procedural robot from mockup/agent/data.js
	const robotGroup = new THREE.Group();
	const partsMap = new Map<string, MountedPart>();
	const raycaster = new THREE.Raycaster() as THREE.Raycaster & {
		firstHitOnly?: boolean;
	};
	raycaster.firstHitOnly = true;
	const tex = { scratches: null as THREE.Texture | null };
	const matCache = new Map<string, THREE.Material>();

	const materialFor = (spec: Record<string, unknown> | undefined) => {
		if (!spec) return mats.trim;
		const mapObj = spec.map as { uuid?: string } | undefined;
		const srcObj = spec.source as { uuid?: string } | undefined;
		const key = [
			spec.color,
			spec.material,
			spec.glow,
			mapObj?.uuid,
			srcObj?.uuid,
		].join("|");
		const cached = matCache.get(key);
		if (cached) return cached;
		const matName = String(spec.material ?? "satin");
		const created = LOOK.material(spec, MATERIALS[matName], tex);
		matCache.set(key, created);
		return created;
	};

	const fixScale = (p: MountedPart) => {
		if (!p.pivot.parent) return;
		const s = Math.abs(p.pivot.parent.getWorldScale(V()).y) || 1;
		p.pivot.scale.set((p.mirror ? -1 : 1) / s, 1 / s, 1 / s);
	};

	const orient = (
		p: MountedPart,
		inverse: THREE.Matrix4,
		normal: THREE.Vector3,
		point: THREE.Vector3,
		mount: string,
	) => {
		const local = (x: number, y: number, z: number) =>
			V(x, y, z).transformDirection(inverse);
		const n = normal.clone().transformDirection(inverse);
		if (mount === "normal") {
			p.base.setFromUnitVectors(UP, n);
			return;
		}
		if (mount === "aim") {
			const ahead = local(0, 0, 1);
			const steep = Math.abs(n.dot(ahead)) > 0.8;
			const up = steep ? local(0, 1, 0) : n;
			const face = (steep ? n : ahead)
				.clone()
				.addScaledVector(up, -(steep ? n : ahead).dot(up))
				.normalize();
			p.base.setFromRotationMatrix(
				new THREE.Matrix4().makeBasis(up.clone().cross(face), up, face),
			);
			return;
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
		p.mirror = flip;
		p.base.setFromRotationMatrix(
			new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)),
		);
	};

	const levelNormal = (n: THREE.Vector3) =>
		Math.hypot(n.x, n.z) > 0.2 ? n.clone().setY(0).normalize() : n;

	const place = (
		p: MountedPart,
		host: MountedPart | null,
		socket: string,
		point: THREE.Vector3,
		normal: THREE.Vector3,
		port = "",
	) => {
		const node = host ? socketNode(host, socket) : robotGroup;
		node.add(p.pivot);
		node.updateWorldMatrix(true, false);
		const inverse = new THREE.Matrix4().copy(node.matrixWorld).invert();
		p.parent = host ? host.id : null;
		p.socket = host ? socket : "";
		p.mirror = false;
		p.port = port;

		orient(
			p,
			inverse,
			p.def.level && host ? levelNormal(normal) : normal,
			point,
			host ? p.def.mount : "upright",
		);
		p.pivot.quaternion
			.copy(p.base)
			.multiply(
				new THREE.Quaternion().setFromAxisAngle(
					UP,
					rad(Number(p.cfg.turn ?? 0)),
				),
			);
		p.pivot.position.copy(point).applyMatrix4(inverse);
		p.normal.copy(normal).transformDirection(inverse);
		fixScale(p);

		if (host && p.def.mount === "upright") {
			p.pivot.updateWorldMatrix(true, true);
			const low = boundsIn(p.pivot, meshesUnder(p.pivot)).min.y;
			if (Number.isFinite(low)) {
				p.pivot.position.add(
					V(0, -low * p.pivot.scale.y, 0).applyQuaternion(p.pivot.quaternion),
				);
			}
		}
	};

	const probe = (
		host: MountedPart,
		fit: NonNullable<AgentDesignPart["fit"]>,
	) => {
		robotGroup.updateMatrixWorld(true);
		const node = socketNode(host, fit.socket ?? "");
		const meshes = meshesUnder(node);
		if (meshes.length === 0) return null;
		const bounds = boundsIn(node, meshes);
		const half = bounds.getSize(V()).multiplyScalar(0.5);
		const aim = V(fit.aim[0], fit.aim[1], fit.aim[2])
			.multiply(half)
			.add(bounds.getCenter(V()))
			.applyMatrix4(node.matrixWorld);
		const from = V(fit.from[0], fit.from[1], fit.from[2]).transformDirection(
			node.matrixWorld,
		);
		raycaster.set(aim.clone().addScaledVector(from, 30), from.clone().negate());
		const hit = raycaster.intersectObjects(meshes, false)[0];
		if (!hit || !hit.face) return null;
		const normal = hit.face.normal
			.clone()
			.applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld))
			.normalize();
		return {
			point: hit.point,
			normal,
			socket: socketOf(host, hit.object),
		};
	};

	for (const spec of design.parts) {
		const def = PART_BY_ID.get(spec.type);
		if (!def) continue;

		const cfg = spec.config ?? {};
		const pivot = new THREE.Group();
		const body = new THREE.Group();
		pivot.add(body);

		const mounted: MountedPart = {
			id: spec.id,
			def,
			cfg,
			parent: null,
			socket: "",
			port: "",
			mirror: false,
			phase: Math.random() * 6,
			normal: UP.clone(),
			base: new THREE.Quaternion(),
			pivot,
			body,
			joints: {},
			refs: {},
		};
		tag(pivot, { part: mounted });

		const built = def.build(cfg);
		body.add(built);
		body.scale.setScalar(Number(cfg.size ?? 1));

		built.traverse((o) => {
			const role = o.userData.joint as string | undefined;
			if (role) {
				mounted.joints[role] = [...(mounted.joints[role] ?? []), o];
				tag(o, { rest: o.quaternion.clone() });
			}
			if (o.name) mounted.refs[o.name] = o;
			if ((o as THREE.Mesh).isMesh) {
				const mesh = o as THREE.Mesh;
				const geo = mesh.geometry as THREE.BufferGeometry & {
					boundsTree?: unknown;
					computeBoundsTree?: () => void;
				};
				if (!geo.boundsTree && geo.computeBoundsTree) {
					geo.computeBoundsTree();
				}
				mesh.material = materialFor(
					meta(mesh).mat as Record<string, unknown> | undefined,
				);
			}
		});

		partsMap.set(spec.id, mounted);

		const host = spec.parent ? (partsMap.get(spec.parent) ?? null) : null;
		if (!host) {
			place(mounted, null, "", ORIGIN, UP);
		} else if (spec.fit) {
			const hit = probe(host, spec.fit);
			place(
				mounted,
				host,
				hit ? hit.socket : "",
				hit ? hit.point : host.pivot.getWorldPosition(V()),
				hit ? hit.normal : UP,
				spec.port ?? "",
			);
		} else {
			socketNode(host, spec.socket ?? "").add(mounted.pivot);
			mounted.parent = host.id;
			mounted.socket = spec.socket ?? "";
			mounted.port = spec.port ?? "";
			mounted.mirror = Boolean(spec.mirror);
			if (spec.position) mounted.pivot.position.fromArray(spec.position);
			if (spec.quaternion) {
				mounted.pivot.quaternion.fromArray(spec.quaternion).normalize();
				mounted.base
					.copy(mounted.pivot.quaternion)
					.multiply(
						new THREE.Quaternion().setFromAxisAngle(
							UP,
							-rad(Number(mounted.cfg.turn ?? 0)),
						),
					);
			}
			if (spec.normal) mounted.normal.fromArray(spec.normal);
			fixScale(mounted);
		}
	}

	// Compute joint side & roll metadata in robot space (matches settle() in mockup/agent/main.js)
	const mountedParts = [...partsMap.values()];
	robotGroup.updateMatrixWorld(true);
	for (const p of mountedParts) {
		for (const list of Object.values(p.joints)) {
			for (const j of list) {
				j.userData.side = j.getWorldPosition(V()).x < -0.001 ? -1 : 1;
				j.userData.roll =
					Math.sign(V(0, 1, 0).transformDirection(j.matrixWorld).x) || 1;
			}
		}
	}

	// Normalize & ground the assembled robot cleanly on top of the 3x3 plinth
	const rBox = new THREE.Box3().setFromObject(robotGroup);
	const rSize = rBox.getSize(V());
	const rCenter = rBox.getCenter(V());
	const maxDim = Math.max(rSize.x, rSize.y, rSize.z, 0.5);
	const scale = Math.min(2.15 / maxDim, 1.05);
	const restY = -rBox.min.y * scale + 0.02;

	const bodyHolder = new THREE.Group();
	bodyHolder.position.set(0, P.height, 0);
	robotGroup.scale.setScalar(scale);
	robotGroup.position.set(-rCenter.x * scale, restY, -rCenter.z * scale);
	bodyHolder.add(robotGroup);
	root.add(bodyHolder);

	// Standard plinth ports so agents wire directly into infrastructure nodes!
	const ports = [
		...buildPlinthPorts(root, mats.trim, palette.accent, inputs, "in"),
		...buildPlinthPorts(root, mats.trim, palette.accent, outputs, "out"),
	];

	const fullBox = new THREE.Box3().setFromObject(root);
	const s = Math.max(
		...[fullBox.min.x, fullBox.max.x, fullBox.min.z, fullBox.max.z].map(
			Math.abs,
		),
	);
	const bodyBox = new THREE.Box3().setFromObject(bodyHolder);

	// Pre-collect joints for expressive story-driven acting (idle, thinking, building, waving, error)
	const restJoints: Array<{ node: THREE.Object3D; rest: THREE.Quaternion }> =
		[];
	const neckJoints: THREE.Object3D[] = [];
	const shoulderJoints: Array<{
		node: THREE.Object3D;
		side: number;
		partId: string;
	}> = [];
	const elbowJoints: Array<{
		node: THREE.Object3D;
		side: number;
		partId: string;
	}> = [];
	for (const p of mountedParts) {
		for (const [role, list] of Object.entries(p.joints)) {
			for (const j of list) {
				const rest = meta(j).rest as THREE.Quaternion | undefined;
				if (rest) restJoints.push({ node: j, rest });
				if (role === "neck") neckJoints.push(j);
				if (role === "shoulder") {
					shoulderJoints.push({
						node: j,
						side: Number(j.userData.side ?? 1),
						partId: p.id,
					});
				}
				if (role === "elbow") {
					elbowJoints.push({
						node: j,
						side: Number(j.userData.side ?? 1),
						partId: p.id,
					});
				}
			}
		}
	}

	const signal = { drive: 0, boost: 0, power: 1 };
	const tickAgent = (
		t: number,
		dt: number,
		mood: AgentMotionMood = "idle",
		moodAge = 0,
		facingOffsetY = 0,
		speakingRms = 0,
	) => {
		const clampedDt = Math.min(0.05, Math.max(0, dt));

		// 1. Reset every joint back to its rest quaternion before applying relative rotations
		for (const item of restJoints) {
			item.node.quaternion.copy(item.rest);
		}
		robotGroup.rotation.set(0, facingOffsetY, 0);

		// 2. Expressive story-driven body language based on live OS cognitive state
		signal.drive = 0;
		signal.boost = 0;
		signal.power = 1;

		if (mood === "thinking") {
			// Curious head tilt + active scanning + heightened pulse
			signal.drive = 0.22;
			robotGroup.position.y = restY + Math.sin(t * 2.8) * 0.016 * scale;
			for (let i = 0; i < neckJoints.length; i++) {
				neckJoints[i].rotateY(Math.sin(t * 2.1 + i) * 0.34);
				neckJoints[i].rotateZ(Math.sin(t * 1.4) * 0.12);
			}
			for (const sh of shoulderJoints) {
				const gait = sh.side > 0 ? 0 : Math.PI;
				sh.node.rotateX(Math.sin(t * 2.8 + gait) * 0.1 - 0.12);
			}
		} else if (mood === "tool_calling") {
			// Focused forward scan & antenna uplink posture
			signal.drive = 0.3;
			signal.boost = 0.35;
			robotGroup.position.y = restY + Math.sin(t * 3.6) * 0.02 * scale;
			for (const n of neckJoints) {
				n.rotateY(Math.sin(t * 3.4) * 0.42);
				n.rotateX(-0.14);
			}
			for (const sh of shoulderJoints) {
				sh.node.rotateX(-0.35 + Math.sin(t * 5) * 0.08);
				sh.node.rotateZ(0.18);
			}
		} else if (mood === "mutating_graph") {
			// Heroic builder gesture: right arm raised forward aiming the construction beam!
			signal.drive = 0.35;
			signal.boost = 0.65;
			robotGroup.position.y =
				restY + Math.abs(Math.sin(t * 4.5)) * 0.03 * scale;
			const builderArm =
				shoulderJoints.find((s) => s.side > 0) ?? shoulderJoints[0];
			if (builderArm) {
				builderArm.node.rotateX(-1.32 + Math.sin(t * 7) * 0.08);
				builderArm.node.rotateZ(0.24);
				for (const el of elbowJoints) {
					if (el.partId === builderArm.partId) {
						el.node.rotateX(-0.28);
					}
				}
			}
			for (const n of neckJoints) {
				n.rotateX(-0.08);
				n.rotateY(Math.sin(t * 2.4) * 0.12);
			}
		} else if (mood === "speaking") {
			// Syllable-locked conversational nods, gestures, and visor glow driven by Kokoro RMS
			const rms = Math.max(0, Math.min(1, speakingRms));
			const amp = 0.28 + rms * 1.45;
			signal.drive = 0.14 + rms * 0.52;
			signal.boost = rms * 0.95;
			robotGroup.position.y =
				restY + (Math.sin(t * 4.4) * 0.012 + rms * 0.032) * scale;
			for (const n of neckJoints) {
				n.rotateX(Math.sin(t * 6.5) * 0.08 * amp - 0.03 - rms * 0.14);
				n.rotateY(Math.sin(t * 2.3) * 0.14 * (0.7 + rms * 0.5));
				n.rotateZ(Math.sin(t * 3.1) * 0.06 * amp);
			}
			for (const sh of shoulderJoints) {
				const phase = sh.side > 0 ? 0 : Math.PI * 0.7;
				sh.node.rotateX(-0.36 + Math.sin(t * 4.6 + phase) * 0.14 * amp - rms * 0.12);
				sh.node.rotateZ(0.14 + Math.sin(t * 3.4 + phase) * 0.09 * amp);
			}
			for (const el of elbowJoints) {
				el.node.rotateX(-0.28 + Math.sin(t * 5.2) * 0.12 * amp - rms * 0.16);
			}
		} else if (mood === "celebrating") {
			// Authentic friendly Wave from mockup/agent/data.js!
			const lift = Math.min(
				1,
				Math.max(0, Math.min(moodAge / 0.4, (3.2 - moodAge) / 0.5)),
			);
			robotGroup.position.y =
				restY + Math.abs(Math.sin(t * 5.2)) * 0.045 * lift * scale;
			const waveArm =
				shoulderJoints.find((s) => s.side > 0) ?? shoulderJoints[0];
			if (waveArm) {
				waveArm.node.rotateZ(2.35 * lift);
				for (const el of elbowJoints) {
					if (el.partId === waveArm.partId) {
						el.node.rotateZ((0.42 + Math.sin(t * 10) * 0.45) * lift);
					}
				}
			} else {
				robotGroup.rotation.z = Math.sin(t * 8) * 0.08 * lift;
			}
			for (const n of neckJoints) {
				n.rotateZ(-0.14 * lift);
				n.rotateY(Math.sin(t * 2.5) * 0.1 * lift);
			}
		} else if (mood === "error") {
			// Quick double head-shake
			robotGroup.position.y = restY;
			for (const n of neckJoints) {
				n.rotateY(Math.sin(t * 14) * 0.28);
			}
		} else {
			// Calm original "idle" breathing & gentle look-around
			robotGroup.position.y = restY + Math.sin(t * 1.6) * 0.012 * scale;
			for (let i = 0; i < neckJoints.length; i++) {
				neckJoints[i].rotateY(Math.sin(t * 0.8 + i) * 0.14);
			}
			for (const sh of shoulderJoints) {
				const gait = sh.side > 0 ? 0 : Math.PI;
				sh.node.rotateX(Math.sin(t * 1.6 + gait) * 0.04);
			}
		}

		// 3. Run each part's authentic tick behavior (blinking screen, antenna sway,
		//    smooth radar dish sweep, glowing core pulse, gauge flutter)
		for (const p of mountedParts) {
			if (p.def.tick) {
				try {
					p.def.tick(p, { t, dt: clampedDt, signal });
				} catch {
					// Ignore optional fx-only ticks
				}
			}
		}
	};

	return {
		root,
		body: bodyHolder,
		mats,
		palette,
		ports,
		parts: [robotGroup],
		top: new THREE.Vector3(0, fullBox.max.y + 0.05, 0),
		spin: { target: robotGroup, axis: "y" },
		extent: { s, y0: fullBox.min.y, y1: fullBox.max.y },
		bodyBox,
		ctx: gsap.context(() => {}),
		stateTween: null,
		tickAgent,
		disposeCustom: () => {
			const geos = new Set<THREE.BufferGeometry>();
			root.traverse((o) => {
				const geo = (o as THREE.Mesh).geometry;
				if (geo) geos.add(geo);
			});
			geos.forEach((g) => {
				const withBvh = g as THREE.BufferGeometry & {
					disposeBoundsTree?: () => void;
				};
				if (typeof withBvh.disposeBoundsTree === "function") {
					withBvh.disposeBoundsTree();
				}
				g.dispose();
			});
		},
	};
}
