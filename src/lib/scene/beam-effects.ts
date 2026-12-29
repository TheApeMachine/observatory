/**
 * Three.js visual effects builders for Observatory's 3D IsometricGrid:
 * - Shockwave rings, vertical uplink spires, construction bezier beams,
 *   delegation dual-orb arcs, and routed optical-fiber conduits.
 */
import { gsap } from "gsap";
import * as THREE from "three";
import type { ChannelRouter } from "../edge-router";
import type {
	ConstructionBeamEvent,
	DelegationBeamEvent,
	GraphEdge,
	GraphNode,
	UplinkBeamEvent,
} from "../graph-ir";
import { GRID_STEP } from "../isometric-scene-utils";
import type { BuiltPort } from "../mockup-catalog";

export interface MinimalNodeRig {
	node: GraphNode;
	holder: THREE.Group;
	model: {
		root: THREE.Object3D;
		extent: { y1: number };
		ports: BuiltPort[];
		palette: { body: string; accent: string };
	};
}

export interface ConduitRig {
	conn: GraphEdge;
	curve: THREE.CurvePath<THREE.Vector3>;
	tube: THREE.Mesh;
	tubeMat: THREE.ShaderMaterial;
	emissiveColor: THREE.Color;
	ambientPacket: THREE.Mesh;
	ambientT: number;
	speed: number;
	outPort: BuiltPort;
	inPort: BuiltPort;
}

export interface ActiveBeam {
	id: string;
	tube: THREE.Mesh;
	orb: THREE.Mesh;
	curve: THREE.QuadraticBezierCurve3;
	mat: THREE.MeshBasicMaterial;
	orbMat: THREE.MeshBasicMaterial;
	age: number;
	duration: number;
}

export interface ActiveDelegation {
	tube: THREE.Mesh;
	orbA: THREE.Mesh;
	orbB: THREE.Mesh;
	curve: THREE.QuadraticBezierCurve3;
	mat: THREE.MeshBasicMaterial;
	orbMat: THREE.MeshBasicMaterial;
	age: number;
	duration: number;
}

export interface ActiveUplink {
	group: THREE.Group;
	spireMat: THREE.MeshBasicMaterial;
	rings: Array<{
		mesh: THREE.Mesh;
		mat: THREE.MeshBasicMaterial;
		offset: number;
	}>;
	age: number;
	duration: number;
}

export interface ActiveShockwave {
	ring: THREE.Mesh;
	mat: THREE.MeshBasicMaterial;
	age: number;
	duration: number;
}

export function createShockwaveRing(
	gx: number,
	gz: number,
	color: string,
	beamsGroup: THREE.Group,
): ActiveShockwave {
	const mat = new THREE.MeshBasicMaterial({
		color,
		transparent: true,
		opacity: 0.9,
		side: THREE.DoubleSide,
	});
	const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 36), mat);
	ring.rotation.x = -Math.PI / 2;
	ring.position.set(gx * GRID_STEP, 0.06, gz * GRID_STEP);
	beamsGroup.add(ring);
	return { ring, mat, age: 0, duration: 1.1 };
}

export function spawnUplinkEffects(
	uplinks: UplinkBeamEvent[],
	seenUplinkIds: Set<string>,
	rigs: Map<string, MinimalNodeRig>,
	beamsGroup: THREE.Group,
	activeUplinks: ActiveUplink[],
): void {
	for (const u of uplinks) {
		if (seenUplinkIds.has(u.id)) continue;
		seenUplinkIds.add(u.id);
		const rig = rigs.get(u.nodeId);
		const origin = rig
			? new THREE.Vector3(
					rig.holder.position.x,
					rig.model.extent.y1 + 0.15,
					rig.holder.position.z,
				)
			: new THREE.Vector3(0, 2.2, 0);

		const group = new THREE.Group();
		group.position.copy(origin);
		const spireMat = new THREE.MeshBasicMaterial({
			color: u.color,
			transparent: true,
			opacity: 0.72,
		});
		const spire = new THREE.Mesh(
			new THREE.CylinderGeometry(0.03, 0.14, 8.5, 14, 1, true),
			spireMat,
		);
		spire.position.y = 4.25;
		group.add(spire);

		const rings: ActiveUplink["rings"] = [];
		for (let r = 0; r < 3; r++) {
			const rMat = new THREE.MeshBasicMaterial({
				color: u.color,
				transparent: true,
				opacity: 0.85,
			});
			const rMesh = new THREE.Mesh(
				new THREE.TorusGeometry(0.45, 0.032, 10, 32),
				rMat,
			);
			rMesh.rotation.x = Math.PI / 2;
			group.add(rMesh);
			rings.push({ mesh: rMesh, mat: rMat, offset: r * 0.28 });
		}

		beamsGroup.add(group);
		activeUplinks.push({ group, spireMat, rings, age: 0, duration: 2.3 });
	}
}

export function spawnConstructionBeamEffects<T extends MinimalNodeRig>(
	beams: ConstructionBeamEvent[],
	seenBeamIds: Set<string>,
	rigs: Map<string, T>,
	beamsGroup: THREE.Group,
	activeBeams: ActiveBeam[],
	callbacks: {
		spawnShockwaveAt: (gx: number, gz: number, color: string) => void;
		spawnMatCageAt: (gx: number, gz: number, color: string) => void;
		aimRobotToward: (
			rig: T | undefined,
			tx: number,
			tz: number,
			holdMs: number,
		) => void;
	},
): void {
	for (const b of beams) {
		if (seenBeamIds.has(b.id)) continue;
		seenBeamIds.add(b.id);
		callbacks.spawnShockwaveAt(b.targetGrid[0], b.targetGrid[1], b.color);
		callbacks.spawnMatCageAt(b.targetGrid[0], b.targetGrid[1], b.color);
		const fromRig = rigs.get(b.fromNodeId);
		callbacks.aimRobotToward(
			fromRig,
			b.targetGrid[0] * GRID_STEP,
			b.targetGrid[1] * GRID_STEP,
			3200,
		);
		const start = fromRig
			? new THREE.Vector3(
					fromRig.holder.position.x,
					fromRig.model.extent.y1 + 0.3,
					fromRig.holder.position.z,
				)
			: new THREE.Vector3(0, 2.2, 0);
		const end = new THREE.Vector3(
			b.targetGrid[0] * GRID_STEP,
			0.4,
			b.targetGrid[1] * GRID_STEP,
		);
		const mid = start
			.clone()
			.lerp(end, 0.5)
			.add(new THREE.Vector3(0, 3.8, 0));
		const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
		const mat = new THREE.MeshBasicMaterial({
			color: b.color,
			transparent: true,
			opacity: 0.9,
		});
		const tube = new THREE.Mesh(
			new THREE.TubeGeometry(curve, 28, 0.055, 8, false),
			mat,
		);
		const orbMat = new THREE.MeshBasicMaterial({
			color: "#FFFFFF",
			transparent: true,
			opacity: 1,
		});
		const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), orbMat);
		orb.position.copy(start);
		beamsGroup.add(tube, orb);
		activeBeams.push({
			id: b.id,
			tube,
			orb,
			curve,
			mat,
			orbMat,
			age: 0,
			duration: 1.15,
		});
	}
}

export function spawnDelegationBeamEffects<T extends MinimalNodeRig>(
	beams: DelegationBeamEvent[],
	seenDelegationIds: Set<string>,
	rigs: Map<string, T>,
	beamsGroup: THREE.Group,
	activeDelegations: ActiveDelegation[],
	callbacks: {
		spawnShockwaveAt: (gx: number, gz: number, color: string) => void;
		aimRobotToward: (
			rig: T | undefined,
			tx: number,
			tz: number,
			holdMs: number,
		) => void;
	},
): void {
	for (const d of beams) {
		if (seenDelegationIds.has(d.id)) continue;
		seenDelegationIds.add(d.id);
		const fromRig = rigs.get(d.fromNodeId);
		const toRig = rigs.get(d.toNodeId);
		if (!fromRig || !toRig) continue;

		callbacks.aimRobotToward(
			fromRig,
			toRig.holder.position.x,
			toRig.holder.position.z,
			3600,
		);
		callbacks.aimRobotToward(
			toRig,
			fromRig.holder.position.x,
			fromRig.holder.position.z,
			3600,
		);
		callbacks.spawnShockwaveAt(toRig.node.grid[0], toRig.node.grid[1], "#FBBF24");

		const start = new THREE.Vector3(
			fromRig.holder.position.x,
			fromRig.model.extent.y1 + 0.32,
			fromRig.holder.position.z,
		);
		const end = new THREE.Vector3(
			toRig.holder.position.x,
			toRig.model.extent.y1 + 0.32,
			toRig.holder.position.z,
		);
		const mid = start
			.clone()
			.lerp(end, 0.5)
			.add(new THREE.Vector3(0, 4.4, 0));
		const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
		const mat = new THREE.MeshBasicMaterial({
			color: "#FBBF24",
			transparent: true,
			opacity: 0.92,
		});
		const tube = new THREE.Mesh(
			new THREE.TubeGeometry(curve, 32, 0.06, 8, false),
			mat,
		);
		const orbMat = new THREE.MeshBasicMaterial({
			color: "#FEF3C7",
			transparent: true,
			opacity: 1,
		});
		const orbA = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), orbMat);
		const orbB = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), orbMat);
		orbA.position.copy(start);
		orbB.position.copy(start);
		beamsGroup.add(tube, orbA, orbB);
		activeDelegations.push({
			tube,
			orbA,
			orbB,
			curve,
			mat,
			orbMat,
			age: 0,
			duration: 1.65,
		});
	}
}

export function portInWorldGroup(rig: MinimalNodeRig, port: BuiltPort) {
	const rotY = rig.model.root.rotation.y;
	const quat = new THREE.Quaternion().setFromAxisAngle(
		new THREE.Vector3(0, 1, 0),
		rotY,
	);
	const pos = port.pos
		.clone()
		.applyQuaternion(quat)
		.add(new THREE.Vector3(rig.holder.position.x, 0, rig.holder.position.z));
	const normal = port.normal.clone().applyQuaternion(quat).normalize();
	return { pos, normal };
}

export function buildRoutedConduitRigs(params: {
	edges: GraphEdge[];
	rigs: Map<string, MinimalNodeRig>;
	channelRouter: ChannelRouter;
	conduitsGroup: THREE.Group;
	packetGeo: THREE.BufferGeometry;
	animateTrace: boolean;
}): ConduitRig[] {
	const {
		edges,
		rigs,
		channelRouter,
		conduitsGroup,
		packetGeo,
		animateTrace,
	} = params;
	const result: ConduitRig[] = [];
	channelRouter.resetLanes();

	edges.forEach((conn, idx) => {
		try {
			const fromRig = rigs.get(conn.fromNode);
			const toRig = rigs.get(conn.toNode);
			if (!fromRig || !toRig) return;

			const outPort =
				fromRig.model.ports.find(
					(p) => p.dir === "out" && p.index === conn.fromPort,
				) ?? fromRig.model.ports.find((p) => p.dir === "out");
			const inPort =
				toRig.model.ports.find(
					(p) => p.dir === "in" && p.index === conn.toPort,
				) ?? toRig.model.ports.find((p) => p.dir === "in");
			if (!outPort || !inPort) return;

			const start = portInWorldGroup(fromRig, outPort);
			const end = portInWorldGroup(toRig, inPort);
			const routed = channelRouter.route(
				{
					gx: fromRig.node.grid[0],
					gz: fromRig.node.grid[1],
					pos: start.pos,
					normal: start.normal,
				},
				{
					gx: toRig.node.grid[0],
					gz: toRig.node.grid[1],
					pos: end.pos,
					normal: end.normal,
				},
			);

			const segs = Math.max(32, Math.min(180, Math.round(routed.length * 10)));
			const tubeGeo = new THREE.TubeGeometry(
				routed.curve,
				segs,
				conn.isGhost ? 0.052 : 0.064,
				8,
				false,
			);

			const isGeo = conn.contract === "geo_stream";
			const isControl = conn.contract === "os_graph_control";
			const baseColor = conn.isGhost
				? "#38BDF8"
				: isGeo
					? "#2DD4BF"
					: isControl
						? "#FF7A45"
						: fromRig.model.palette.body;
			const emissiveColor = conn.isGhost
				? "#38BDF8"
				: isGeo
					? "#52F2E2"
					: isControl
						? "#FFC845"
						: fromRig.model.palette.accent;

			const isLlm = conn.contract === "llm_provider";
			const isMcp = conn.contract === "tool_mcp";
			const opticalSpeed = isControl
				? 1.9
				: isLlm
					? 1.65
					: isGeo
						? 1.4
						: isMcp
							? 1.15
							: 0.85;
			const emCol = new THREE.Color(emissiveColor);
			const bCol = new THREE.Color(baseColor).multiplyScalar(0.32);
			const tubeMat = new THREE.ShaderMaterial({
				transparent: true,
				depthWrite: !conn.isGhost,
				uniforms: {
					uTime: { value: 0 },
					uSpeed: { value: opticalSpeed },
					uPulseIntensity: {
						value: conn.isGhost ? 0.85 : isGeo || isLlm ? 0.78 : 0.52,
					},
					uColor: { value: emCol },
					uBaseColor: { value: bCol },
					uAlpha: { value: conn.isGhost ? 0.58 : 0.95 },
				},
				vertexShader: `
					varying vec2 vUv;
					void main() {
						vUv = uv;
						gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
					}
				`,
				fragmentShader: `
					uniform float uTime;
					uniform float uSpeed;
					uniform float uPulseIntensity;
					uniform vec3 uColor;
					uniform vec3 uBaseColor;
					uniform float uAlpha;
					varying vec2 vUv;
					void main() {
						float waveA = pow(0.5 + 0.5 * sin((vUv.x * 16.0 - uTime * uSpeed * 4.5)), 5.0);
						float waveB = pow(0.5 + 0.5 * sin((vUv.x * 6.0 - uTime * uSpeed * 2.2) + 1.4), 3.0);
						float rim = smoothstep(0.0, 0.25, sin(vUv.y * 3.14159));
						vec3 col = uBaseColor + uColor * (0.28 * rim + (waveA * 0.95 + waveB * 0.45) * uPulseIntensity);
						gl_FragColor = vec4(col, uAlpha);
					}
				`,
			});
			const tube = new THREE.Mesh(tubeGeo, tubeMat);
			tube.castShadow = !conn.isGhost;
			tube.receiveShadow = !conn.isGhost;
			tube.userData.connectionId = conn.id;
			conduitsGroup.add(tube);

			if (animateTrace && tubeGeo.index) {
				const totalIdx = tubeGeo.index.count;
				const trace = { p: 0 };
				tubeGeo.setDrawRange(0, 0);
				gsap.to(trace, {
					p: 1,
					duration: 0.48,
					ease: "power2.out",
					onUpdate: () => {
						const count = Math.floor((totalIdx * trace.p) / 3) * 3;
						tubeGeo.setDrawRange(0, count);
					},
					onComplete: () => {
						tubeGeo.setDrawRange(0, totalIdx);
					},
				});
			}

			const ambientMat = new THREE.MeshStandardMaterial({
				color: emissiveColor,
				emissive: emissiveColor,
				emissiveIntensity: 1.5,
				roughness: 0.2,
			});
			const ambientPacket = new THREE.Mesh(packetGeo, ambientMat);
			if (conn.isGhost) ambientPacket.visible = false;
			conduitsGroup.add(ambientPacket);

			const baseSpeed = isGeo ? 3.5 : 2.3;
			const speed = baseSpeed / Math.max(routed.length, 2);

			result.push({
				conn,
				curve: routed.curve,
				tube,
				tubeMat,
				emissiveColor: emCol,
				ambientPacket,
				ambientT: (idx * 0.29) % 1,
				speed,
				outPort,
				inPort,
			});
		} catch (err) {
			console.error(
				`[IsometricGrid] Failed routing conduit "${conn.id}":`,
				err,
			);
		}
	});

	return result;
}
