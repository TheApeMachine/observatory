/**
 * Floating Point-Cloud Master OS Head (`facecap.glb`) + 3D Neural Thought Tree.
 *
 * Features:
 *   - Commanding upper-third scale with inner depth-only occlusion core
 *     (prevents back-facing particles from muddying the face!)
 *   - 26,000 area-weighted surface particles preserving ALL 52 ARKit morph
 *     targets on GPU (`USE_MORPHTARGETS`)
 *   - Multi-color metric shader blending silver-white base particles with
 *     regional/hemispheric color waves:
 *       idle       → silver-white + cool cyan sheen
 *       listening  → gold / amber wave
 *       thinking   → electric cyan / violet hemispheric wave
 *       auto_os    → emerald / aurora wave
 *       delegating → cyan + gold + magenta harmonic wave
 *       error      → crimson Warden alert wave
 *   - Volumetric hologram projection cone & emitter base ring
 *   - Procedural 3D Branching Neural Thought Tree (`TubeGeometry` cubic-bezier
 *     splines with animated traveling light-pulse shader + junction spheres)
 *     in cyan, magenta/coral, gold, and emerald
 *   - Live Task Delegation Arcs curving down from thought-tree terminals to
 *     target Sub-Agent node platforms (with downward & upward energy pulses!)
 */

import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { LipSyncMetrics } from "./audio-mixer";

export type OsHeadMood =
	| "idle"
	| "auto_os"
	| "listening"
	| "speaking"
	| "thinking"
	| "delegating"
	| "error";

export interface DelegationTarget {
	id: string;
	worldPos: THREE.Vector3;
	color: string;
	direction?: "down" | "up"; // down = delegating, up = completion return pulse
}

export interface OsHeadUpdateInput {
	time: number;
	dt: number;
	mood: OsHeadMood;
	lips: LipSyncMetrics;
	listening: boolean;
	lookTargetWorld?: THREE.Vector3 | null;
	delegationTargets?: DelegationTarget[];
	pixelRatio?: number;
}

export interface MasterOsHeadHandle {
	root: THREE.Group;
	getHudAnchorWorld: (out: THREE.Vector3) => THREE.Vector3;
	update: (input: OsHeadUpdateInput) => void;
	dispose: () => void;
	isReady: () => boolean;
}

const HEAD_MODEL_URL = "/models/facecap.glb";
const SURFACE_SAMPLES = 26000;
const DESIRED_HEAD_HEIGHT = 4.6;

/** Deterministic PRNG for reproducible cinematic particle distribution */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface BarycentricSample {
	i0: number;
	i1: number;
	i2: number;
	w0: number;
	w1: number;
	w2: number;
}

function sampleGeometryBarycentric(
	geo: THREE.BufferGeometry,
	sampleCount: number,
	seed = 42,
): BarycentricSample[] {
	const pos = geo.getAttribute("position") as THREE.BufferAttribute;
	const index = geo.getIndex();
	const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
	if (triCount === 0) return [];

	const cdf = new Float64Array(triCount);
	const a = new THREE.Vector3();
	const b = new THREE.Vector3();
	const c = new THREE.Vector3();
	const ab = new THREE.Vector3();
	const ac = new THREE.Vector3();
	const cross = new THREE.Vector3();

	let totalArea = 0;
	for (let t = 0; t < triCount; t++) {
		const i0 = index ? index.getX(t * 3) : t * 3;
		const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
		const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
		a.fromBufferAttribute(pos, i0);
		b.fromBufferAttribute(pos, i1);
		c.fromBufferAttribute(pos, i2);
		ab.subVectors(b, a);
		ac.subVectors(c, a);
		cross.crossVectors(ab, ac);
		totalArea += cross.length() * 0.5;
		cdf[t] = totalArea;
	}
	if (totalArea <= 0) return [];

	const rng = mulberry32(seed);
	const out: BarycentricSample[] = new Array(sampleCount);

	for (let s = 0; s < sampleCount; s++) {
		const target = rng() * totalArea;
		let lo = 0;
		let hi = triCount - 1;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (cdf[mid] < target) lo = mid + 1;
			else hi = mid;
		}
		const t = lo;
		const i0 = index ? index.getX(t * 3) : t * 3;
		const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
		const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

		let u = rng();
		let v = rng();
		if (u + v > 1) {
			u = 1 - u;
			v = 1 - v;
		}
		out[s] = { i0, i1, i2, w0: 1 - u - v, w1: u, w2: v };
	}
	return out;
}

function buildMorphedPointGeometry(
	sourceGeo: THREE.BufferGeometry,
	sampleCount: number,
): THREE.BufferGeometry {
	const posAttr = sourceGeo.getAttribute("position") as THREE.BufferAttribute;
	const samples = sampleGeometryBarycentric(sourceGeo, sampleCount, 1337);
	const totalCount = samples.length;

	const newPos = new Float32Array(totalCount * 3);
	const seedAttr = new Float32Array(totalCount);
	const normAttr = new Float32Array(totalCount * 3);
	const srcNorm = sourceGeo.getAttribute("normal") as
		| THREE.BufferAttribute
		| undefined;

	const rng = mulberry32(9001);
	for (let s = 0; s < samples.length; s++) {
		const { i0, i1, i2, w0, w1, w2 } = samples[s];
		newPos[s * 3] =
			posAttr.getX(i0) * w0 + posAttr.getX(i1) * w1 + posAttr.getX(i2) * w2;
		newPos[s * 3 + 1] =
			posAttr.getY(i0) * w0 + posAttr.getY(i1) * w1 + posAttr.getY(i2) * w2;
		newPos[s * 3 + 2] =
			posAttr.getZ(i0) * w0 + posAttr.getZ(i1) * w1 + posAttr.getZ(i2) * w2;

		if (srcNorm) {
			const nx =
				srcNorm.getX(i0) * w0 + srcNorm.getX(i1) * w1 + srcNorm.getX(i2) * w2;
			const ny =
				srcNorm.getY(i0) * w0 + srcNorm.getY(i1) * w1 + srcNorm.getY(i2) * w2;
			const nz =
				srcNorm.getZ(i0) * w0 + srcNorm.getZ(i1) * w1 + srcNorm.getZ(i2) * w2;
			const len = Math.hypot(nx, ny, nz) || 1;
			normAttr[s * 3] = nx / len;
			normAttr[s * 3 + 1] = ny / len;
			normAttr[s * 3 + 2] = nz / len;
		} else {
			normAttr[s * 3 + 2] = 1;
		}
		seedAttr[s] = rng();
	}

	const outGeo = new THREE.BufferGeometry();
	outGeo.setAttribute("position", new THREE.BufferAttribute(newPos, 3));
	outGeo.setAttribute("normal", new THREE.BufferAttribute(normAttr, 3));
	outGeo.setAttribute("aSeed", new THREE.BufferAttribute(seedAttr, 1));

	const srcMorphs = sourceGeo.morphAttributes.position ?? [];
	const dstMorphs: THREE.BufferAttribute[] = [];
	for (let m = 0; m < srcMorphs.length; m++) {
		const mAttr = srcMorphs[m] as THREE.BufferAttribute;
		const arr = new Float32Array(totalCount * 3);
		for (let s = 0; s < samples.length; s++) {
			const { i0, i1, i2, w0, w1, w2 } = samples[s];
			arr[s * 3] =
				mAttr.getX(i0) * w0 + mAttr.getX(i1) * w1 + mAttr.getX(i2) * w2;
			arr[s * 3 + 1] =
				mAttr.getY(i0) * w0 + mAttr.getY(i1) * w1 + mAttr.getY(i2) * w2;
			arr[s * 3 + 2] =
				mAttr.getZ(i0) * w0 + mAttr.getZ(i1) * w1 + mAttr.getZ(i2) * w2;
		}
		const attr = new THREE.BufferAttribute(arr, 3);
		attr.name = mAttr.name;
		dstMorphs.push(attr);
	}
	outGeo.morphAttributes.position = dstMorphs;
	outGeo.morphTargetsRelative = sourceGeo.morphTargetsRelative;

	outGeo.computeBoundingBox();
	const box = outGeo.boundingBox ?? new THREE.Box3();
	const minX = box.min.x;
	const spanX = Math.max(0.0001, box.max.x - box.min.x);
	const minY = box.min.y;
	const spanY = Math.max(0.0001, box.max.y - box.min.y);
	const minZ = box.min.z;
	const spanZ = Math.max(0.0001, box.max.z - box.min.z);

	const regionAttr = new Float32Array(totalCount * 3);
	for (let i = 0; i < totalCount; i++) {
		regionAttr[i * 3] = (newPos[i * 3] - minX) / spanX; // horizontal 0..1 (hemispheric wave)
		regionAttr[i * 3 + 1] = (newPos[i * 3 + 1] - minY) / spanY; // vertical 0..1
		regionAttr[i * 3 + 2] = (newPos[i * 3 + 2] - minZ) / spanZ; // depth 0..1
	}
	outGeo.setAttribute("aRegion", new THREE.BufferAttribute(regionAttr, 3));
	return outGeo;
}

const HEAD_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
uniform float uPointSize;
uniform float uAudioRms;
uniform float uAudioMid;
uniform float uMicLevel;

attribute float aSeed;
attribute vec3 aRegion;

varying vec3 vRegion;
varying float vShimmer;
varying float vMouthBand;
varying float vRim;
varying float vScan;
varying float vWave;

#include <common>
#include <morphtarget_pars_vertex>

void main() {
	#include <begin_vertex>
	#include <morphtarget_vertex>

	float shimmer = 0.5 + 0.5 * sin(uTime * 1.9 + aSeed * 18.0 + aRegion.y * 5.0);
	float mouthBand =
		smoothstep(0.14, 0.25, aRegion.y) *
		(1.0 - smoothstep(0.32, 0.44, aRegion.y)) *
		smoothstep(0.55, 0.9, aRegion.z);

	// Delicate outward energy ripple when actively speaking
	float pulse = uAudioRms * mouthBand * 0.036;
	transformed += normal * pulse * sin(uTime * 22.0 + aSeed * 36.0);

	// Regional / hemispheric color wave sweeping across face
	float wave = 0.5 + 0.5 * sin(aRegion.x * 5.2 - uTime * 1.85 + aRegion.y * 2.4);
	float scanY = fract(uTime * 0.24);
	float scan = exp(-pow((aRegion.y - scanY) * 14.0, 2.0));

	vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
	gl_Position = projectionMatrix * mvPosition;

	vec3 viewNormal = normalize(normalMatrix * normal);
	vec3 viewDir = normalize(-mvPosition.xyz);
	float ndv = abs(dot(viewNormal, viewDir));
	float rim = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.6);

	vRegion = aRegion;
	vShimmer = shimmer;
	vMouthBand = mouthBand;
	vRim = rim;
	vScan = scan;
	vWave = wave;

	float baseSize = uPointSize * (0.72 + aSeed * 0.5);
	float vocalBoost = 1.0 + mouthBand * (uAudioRms * 0.72 + uAudioMid * 0.26);
	float rimBoost = 1.0 + rim * 0.35 + scan * 0.26;
	float listenBoost = 1.0 + uMicLevel * 0.24;
	gl_PointSize = clamp(baseSize * vocalBoost * rimBoost * listenBoost * uPixelRatio * (24.0 / max(3.5, -mvPosition.z)), 1.2, 8.5);
}
`;

const HEAD_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColorBase;
uniform vec3 uColorWaveA;
uniform vec3 uColorWaveB;
uniform vec3 uColorAccent;
uniform float uWaveMix;
uniform float uAudioRms;
uniform float uMicLevel;
uniform float uOpacity;

varying vec3 vRegion;
varying float vShimmer;
varying float vMouthBand;
varying float vRim;
varying float vScan;
varying float vWave;

void main() {
	vec2 uv = gl_PointCoord - vec2(0.5);
	float d = length(uv);
	if (d > 0.5) discard;

	// Crisp luminous Gaussian dot (plays beautifully with UnrealBloomPass!)
	float core = exp(-d * d * 15.0);
	float alpha = core * uOpacity;

	// Sculpted volumetric contrast: rim & scan bright, soft fade toward rear
	float depthFade = mix(0.28, 1.0, smoothstep(0.08, 0.65, vRegion.z));
	float sculptural = 0.66 + 0.72 * vRim + 0.38 * vScan;
	alpha *= depthFade * sculptural * (0.82 + 0.18 * vShimmer);

	// Silver-white base blended with regional/hemispheric metric color waves
	vec3 waveCol = mix(uColorWaveA, uColorWaveB, smoothstep(0.15, 0.85, vWave));
	float regionalStrength = clamp(uWaveMix * (0.38 + 0.62 * vRim + 0.45 * vScan + 0.35 * smoothstep(0.42, 0.9, vRegion.x)), 0.0, 0.96);
	vec3 col = mix(uColorBase, waveCol, regionalStrength);

	// Subtle emissive lift along silhouette rim & active scanline
	col += waveCol * (vRim * 0.42 + vScan * 0.35);

	// Vocal & listening regional accent glow (calm when idle!)
	float speakMask = vMouthBand * clamp(uAudioRms * 1.45, 0.0, 1.0);
	float browMask = smoothstep(0.68, 0.86, vRegion.y) * smoothstep(0.55, 0.9, vRegion.z) * clamp(uMicLevel * 1.05, 0.0, 0.9);
	col = mix(col, uColorAccent * 1.25, clamp(speakMask + browMask, 0.0, 1.0));

	gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

/** Volumetric hologram projection cone shader rising beneath the head */
const CONE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying float vNormalY;
void main() {
	vUv = uv;
	vNormalY = abs(normal.y);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CONE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
void main() {
	// vUv.y: 0 = bottom emitter, 1 = head base
	float vert = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
	float stripes = 0.72 + 0.28 * sin(vUv.y * 42.0 - uTime * 3.2);
	float shimmer = 0.82 + 0.18 * sin(vUv.x * 25.1327 + uTime * 1.4);
	float alpha = vert * stripes * shimmer * uIntensity;
	gl_FragColor = vec4(uColor * 1.15, alpha);
}
`;

/** Animated glowing pulse shader for 3D Neural Thought Tree splines & arcs */
const FILAMENT_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FILAMENT_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
uniform float uSpeed;
uniform float uDirection; // 1.0 = outward/down, -1.0 = return pulse up
varying vec2 vUv;
void main() {
	float travel = fract(vUv.x * 2.2 - uTime * uSpeed * uDirection);
	float pulse = pow(smoothstep(0.55, 0.98, travel), 2.4) * 1.6;
	float tail = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
	float glow = 0.42 + pulse;
	vec3 col = uColor * glow + vec3(0.45) * pulse;
	gl_FragColor = vec4(col, uOpacity * tail * (0.65 + pulse * 0.6));
}
`;

interface MoodPalette {
	base: THREE.Color;
	waveA: THREE.Color;
	waveB: THREE.Color;
	accent: THREE.Color;
	waveMix: number;
	cone: THREE.Color;
}

const MOOD_PALETTES: Record<OsHeadMood, MoodPalette> = {
	idle: {
		base: new THREE.Color("#E2E8F0"), // Silver-white core
		waveA: new THREE.Color("#38BDF8"),
		waveB: new THREE.Color("#818CF8"),
		accent: new THREE.Color("#F0F9FF"),
		waveMix: 0.48,
		cone: new THREE.Color("#38BDF8"),
	},
	auto_os: {
		base: new THREE.Color("#E2E8F0"),
		waveA: new THREE.Color("#10B981"), // Emerald aurora wave
		waveB: new THREE.Color("#22D3EE"),
		accent: new THREE.Color("#A7F3D0"),
		waveMix: 0.66,
		cone: new THREE.Color("#34D399"),
	},
	listening: {
		base: new THREE.Color("#F1F5F9"),
		waveA: new THREE.Color("#F59E0B"), // Gold / amber listening wave
		waveB: new THREE.Color("#FDE047"),
		accent: new THREE.Color("#FEF08A"),
		waveMix: 0.78,
		cone: new THREE.Color("#FBBF24"),
	},
	speaking: {
		base: new THREE.Color("#F8FAFC"),
		waveA: new THREE.Color("#22D3EE"),
		waveB: new THREE.Color("#A78BFA"),
		accent: new THREE.Color("#FDE68A"),
		waveMix: 0.72,
		cone: new THREE.Color("#38BDF8"),
	},
	thinking: {
		base: new THREE.Color("#E2E8F0"),
		waveA: new THREE.Color("#22D3EE"), // Electric cyan / violet LLM wave
		waveB: new THREE.Color("#A855F7"),
		accent: new THREE.Color("#E9D5FF"),
		waveMix: 0.85,
		cone: new THREE.Color("#8B5CF6"),
	},
	delegating: {
		base: new THREE.Color("#F1F5F9"),
		waveA: new THREE.Color("#22D3EE"),
		waveB: new THREE.Color("#F43F5E"), // Cyan + magenta/gold harmonic
		accent: new THREE.Color("#FDE047"),
		waveMix: 0.88,
		cone: new THREE.Color("#FB923C"),
	},
	error: {
		base: new THREE.Color("#FEE2E2"),
		waveA: new THREE.Color("#EF4444"), // Crimson Warden alert wave
		waveB: new THREE.Color("#FB923C"),
		accent: new THREE.Color("#FECACA"),
		waveMix: 0.92,
		cone: new THREE.Color("#EF4444"),
	},
};

const TREE_COLORS = ["#22D3EE", "#FB7185", "#FBBF24", "#34D399", "#A78BFA"];

interface ThoughtBranchRig {
	mesh: THREE.Mesh;
	mat: THREE.ShaderMaterial;
	nodeDot: THREE.Mesh;
	nodeMat: THREE.MeshBasicMaterial;
	ambient: boolean;
	phase: number;
}

interface DelegationArcRig {
	id: string;
	mesh: THREE.Mesh;
	mat: THREE.ShaderMaterial;
	tipDot: THREE.Mesh;
	tipMat: THREE.MeshBasicMaterial;
}

export function createMasterOsHead(
	renderer: THREE.WebGLRenderer,
): MasterOsHeadHandle {
	const root = new THREE.Group();
	root.name = "master-os-head";

	const headPivot = new THREE.Group();
	root.add(headPivot);

	// 1. Volumetric hologram projection cone rising cleanly from the deck emitter lens up to the head
	const coneGeo = new THREE.CylinderGeometry(2.35, 0.78, 4.9, 48, 1, true);
	const coneMat = new THREE.ShaderMaterial({
		vertexShader: CONE_VERTEX_SHADER,
		fragmentShader: CONE_FRAGMENT_SHADER,
		uniforms: {
			uColor: { value: new THREE.Color("#38BDF8") },
			uTime: { value: 0 },
			uIntensity: { value: 0.14 },
		},
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending,
		side: THREE.DoubleSide,
	});
	const coneMesh = new THREE.Mesh(coneGeo, coneMat);
	coneMesh.position.y = -2.62;
	root.add(coneMesh);

	// Subtle upper orbital halo + deck-flush recessed holographic emitter lens (world y ≈ 0.04)
	const haloGeoA = new THREE.RingGeometry(2.15, 2.21, 96);
	const haloMatA = new THREE.MeshBasicMaterial({
		color: 0x38bdf8,
		transparent: true,
		opacity: 0.34,
		side: THREE.DoubleSide,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const haloMeshA = new THREE.Mesh(haloGeoA, haloMatA);
	haloMeshA.rotation.x = -Math.PI / 2;
	haloMeshA.position.y = -2.35;
	root.add(haloMeshA);

	const haloGeoB = new THREE.RingGeometry(0.68, 0.88, 64);
	const haloMatB = new THREE.MeshBasicMaterial({
		color: 0x67e8f9,
		transparent: true,
		opacity: 0.52,
		side: THREE.DoubleSide,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const haloMeshB = new THREE.Mesh(haloGeoB, haloMatB);
	haloMeshB.rotation.x = -Math.PI / 2;
	haloMeshB.position.y = -5.06;
	root.add(haloMeshB);

	// 2. Procedural 3D Neural Thought Tree fanning from crown & sides of head
	const treeGroup = new THREE.Group();
	headPivot.add(treeGroup);
	const treeBranches: ThoughtBranchRig[] = [];
	const dotGeo = new THREE.SphereGeometry(0.11, 12, 12);

	const buildThoughtTree = () => {
		const rng = mulberry32(2026);
		const branchDefs: Array<{
			start: [number, number, number];
			dir: [number, number, number];
			ambient: boolean;
			color: string;
		}> = [
			// 3 subtle always-breathing ambient crown/temple threads
			{ start: [-1.45, 0.75, -0.35], dir: [-3.4, 2.2, -1.2], ambient: true, color: "#22D3EE" },
			{ start: [1.45, 0.75, -0.35], dir: [3.4, 2.1, -1.1], ambient: true, color: "#34D399" },
			{ start: [0.0, 2.15, -0.65], dir: [0.35, 3.2, -1.6], ambient: true, color: "#A78BFA" },
			// Dramatic reasoning / goal / delegation fan branches
			{ start: [-1.6, 0.25, -0.4], dir: [-4.6, 1.35, -1.8], ambient: false, color: "#FB7185" },
			{ start: [-1.25, 1.45, -0.5], dir: [-3.6, 3.4, -2.0], ambient: false, color: "#FBBF24" },
			{ start: [-0.6, 2.05, -0.55], dir: [-2.1, 3.85, -1.8], ambient: false, color: "#22D3EE" },
			{ start: [0.6, 2.05, -0.55], dir: [2.2, 3.75, -1.7], ambient: false, color: "#FB7185" },
			{ start: [1.25, 1.45, -0.5], dir: [3.7, 3.35, -1.9], ambient: false, color: "#FBBF24" },
			{ start: [1.6, 0.25, -0.4], dir: [4.7, 1.25, -1.6], ambient: false, color: "#34D399" },
			{ start: [0.15, 2.1, -0.7], dir: [-0.85, 3.9, -2.6], ambient: false, color: "#A78BFA" },
		];

		branchDefs.forEach((def, idx) => {
			const p0 = new THREE.Vector3(...def.start);
			const p3 = p0.clone().add(new THREE.Vector3(...def.dir));
			const p1 = p0
				.clone()
				.lerp(p3, 0.35)
				.add(new THREE.Vector3((rng() - 0.5) * 0.9, 0.75, (rng() - 0.5) * 0.5));
			const p2 = p0
				.clone()
				.lerp(p3, 0.72)
				.add(new THREE.Vector3((rng() - 0.5) * 1.1, 0.55, -0.35));

			const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
			const geo = new THREE.TubeGeometry(curve, 26, def.ambient ? 0.036 : 0.042, 6, false);
			const mat = new THREE.ShaderMaterial({
				vertexShader: FILAMENT_VERTEX_SHADER,
				fragmentShader: FILAMENT_FRAGMENT_SHADER,
				uniforms: {
					uColor: { value: new THREE.Color(def.color) },
					uTime: { value: 0 },
					uOpacity: { value: def.ambient ? 0.42 : 0.0 },
					uSpeed: { value: 0.7 + (idx % 3) * 0.22 },
					uDirection: { value: 1.0 },
				},
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
			});
			const mesh = new THREE.Mesh(geo, mat);
			treeGroup.add(mesh);

			const nodeMat = new THREE.MeshBasicMaterial({
				color: new THREE.Color(def.color),
				transparent: true,
				opacity: def.ambient ? 0.65 : 0.0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const nodeDot = new THREE.Mesh(dotGeo, nodeMat);
			nodeDot.position.copy(p3);
			nodeDot.scale.setScalar(def.ambient ? 0.85 : 1.05);
			treeGroup.add(nodeDot);

			treeBranches.push({
				mesh,
				mat,
				nodeDot,
				nodeMat,
				ambient: def.ambient,
				phase: idx * 0.9,
			});

			// Add 1 secondary sub-fork dendrite per main branch
			const forkOrigin = curve.getPoint(0.58);
			const forkEnd = forkOrigin
				.clone()
				.add(
					new THREE.Vector3(
						Math.sign(def.dir[0] || 1) * (0.95 + rng() * 0.6),
						0.85 + rng() * 0.55,
						-0.3 + (rng() - 0.5) * 0.5,
					),
				);
			const forkMid1 = forkOrigin.clone().lerp(forkEnd, 0.4).add(new THREE.Vector3(0, 0.35, 0));
			const forkMid2 = forkOrigin.clone().lerp(forkEnd, 0.75);
			const forkCurve = new THREE.CubicBezierCurve3(forkOrigin, forkMid1, forkMid2, forkEnd);
			const forkGeo = new THREE.TubeGeometry(forkCurve, 16, 0.025, 5, false);
			const forkColor = TREE_COLORS[(idx + 2) % TREE_COLORS.length];
			const forkMat = mat.clone();
			forkMat.uniforms = {
				uColor: { value: new THREE.Color(forkColor) },
				uTime: { value: 0 },
				uOpacity: { value: def.ambient ? 0.25 : 0.0 },
				uSpeed: { value: 1.05 },
				uDirection: { value: 1.0 },
			};
			const forkMesh = new THREE.Mesh(forkGeo, forkMat);
			treeGroup.add(forkMesh);

			const forkDotMat = new THREE.MeshBasicMaterial({
				color: new THREE.Color(forkColor),
				transparent: true,
				opacity: def.ambient ? 0.42 : 0.0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const forkDot = new THREE.Mesh(dotGeo, forkDotMat);
			forkDot.position.copy(forkEnd);
			forkDot.scale.setScalar(0.6);
			treeGroup.add(forkDot);

			treeBranches.push({
				mesh: forkMesh,
				mat: forkMat,
				nodeDot: forkDot,
				nodeMat: forkDotMat,
				ambient: def.ambient,
				phase: idx * 0.9 + 0.5,
			});
		});
	};
	buildThoughtTree();

	// 3. Live Task Delegation Arcs from Master OS down to Sub-Agent platforms
	const arcGroup = new THREE.Group();
	root.add(arcGroup);
	let arcKey = "";
	const delegationArcs: DelegationArcRig[] = [];

	const clearDelegationArcs = () => {
		for (const rig of delegationArcs) {
			arcGroup.remove(rig.mesh, rig.tipDot);
			rig.mesh.geometry.dispose();
			rig.mat.dispose();
			rig.tipMat.dispose();
		}
		delegationArcs.length = 0;
	};

	const rebuildDelegationArcs = (targets: DelegationTarget[]) => {
		clearDelegationArcs();
		targets.forEach((t, i) => {
			const endLocal = t.worldPos.clone();
			root.worldToLocal(endLocal);
			const side = endLocal.x >= 0 ? 1 : -1;
			const startLocal = new THREE.Vector3(side * 1.45, 0.25, -0.15);
			const ctrl1 = startLocal
				.clone()
				.add(new THREE.Vector3(side * 2.2, 0.9, 1.3 + (i % 2) * 0.6));
			const ctrl2 = endLocal
				.clone()
				.add(new THREE.Vector3(side * 0.7, 2.8, 0.45));

			const curve = new THREE.CubicBezierCurve3(
				startLocal,
				ctrl1,
				ctrl2,
				endLocal,
			);
			const geo = new THREE.TubeGeometry(curve, 32, 0.055, 8, false);
			const mat = new THREE.ShaderMaterial({
				vertexShader: FILAMENT_VERTEX_SHADER,
				fragmentShader: FILAMENT_FRAGMENT_SHADER,
				uniforms: {
					uColor: { value: new THREE.Color(t.color) },
					uTime: { value: 0 },
					uOpacity: { value: 0.92 },
					uSpeed: { value: 1.15 },
					uDirection: { value: t.direction === "up" ? -1.0 : 1.0 },
				},
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
			});
			const mesh = new THREE.Mesh(geo, mat);
			arcGroup.add(mesh);

			const tipMat = new THREE.MeshBasicMaterial({
				color: new THREE.Color(t.color),
				transparent: true,
				opacity: 0.92,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const tipDot = new THREE.Mesh(dotGeo, tipMat);
			tipDot.position.copy(endLocal);
			tipDot.scale.setScalar(1.35);
			arcGroup.add(tipDot);

			delegationArcs.push({ id: t.id, mesh, mat, tipDot, tipMat });
		});
	};

	let ready = false;
	let disposed = false;
	let headPoints: THREE.Points | null = null;
	let headOcclusionMesh: THREE.Mesh | null = null;
	let headShaderMat: THREE.ShaderMaterial | null = null;
	let occlusionMat: THREE.MeshBasicMaterial | null = null;
	let morphDict: Record<string, number> = {};
	let influences: number[] = [];

	const curMorph = new Map<string, number>();
	let nextBlinkAt = 2.6;
	let blinkAge = -1;
	let doubleBlinkPending = false;
	let curYaw = 0;
	let curPitch = 0;

	const curBase = MOOD_PALETTES.idle.base.clone();
	const curWaveA = MOOD_PALETTES.idle.waveA.clone();
	const curWaveB = MOOD_PALETTES.idle.waveB.clone();
	const curAccent = MOOD_PALETTES.idle.accent.clone();
	const curCone = MOOD_PALETTES.idle.cone.clone();
	let curWaveMix = MOOD_PALETTES.idle.waveMix;

	const driveMorph = (name: string, target: number, lerpAmt: number) => {
		const idx = morphDict[name];
		if (idx === undefined || idx < 0 || idx >= influences.length) return;
		const prev = curMorph.get(name) ?? 0;
		const next = prev + (target - prev) * Math.min(1, lerpAmt);
		curMorph.set(name, next);
		influences[idx] = next;
		if (
			headOcclusionMesh &&
			headOcclusionMesh.morphTargetInfluences &&
			idx < headOcclusionMesh.morphTargetInfluences.length
		) {
			headOcclusionMesh.morphTargetInfluences[idx] = next;
		}
	};

	const loader = new GLTFLoader();
	loader.setMeshoptDecoder(MeshoptDecoder);
	const ktx2 = new KTX2Loader();
	ktx2.setTranscoderPath("/basis/");
	ktx2.detectSupport(renderer);
	loader.setKTX2Loader(ktx2);

	loader.load(
		HEAD_MODEL_URL,
		(gltf) => {
			if (disposed) {
				ktx2.dispose();
				return;
			}
			gltf.scene.updateMatrixWorld(true);

			let headMesh: THREE.Mesh | null = null;
			gltf.scene.traverse((obj) => {
				if (!(obj as THREE.Mesh).isMesh) return;
				const mesh = obj as THREE.Mesh;
				const dict = mesh.morphTargetDictionary;
				if (dict && ("jawOpen" in dict || Object.keys(dict).length >= 40)) {
					headMesh = mesh;
				}
			});
			if (!headMesh) {
				ktx2.dispose();
				return;
			}

			const hm = headMesh as THREE.Mesh;
			const headGeo = buildMorphedPointGeometry(hm.geometry, SURFACE_SAMPLES);
			const worldMat = hm.matrixWorld.clone();

			const normBox = new THREE.Box3().setFromBufferAttribute(
				headGeo.getAttribute("position") as THREE.BufferAttribute,
			);
			const normCenter = normBox.getCenter(new THREE.Vector3());
			const normSize = normBox.getSize(new THREE.Vector3());
			const maxDim = Math.max(normSize.x, normSize.y, normSize.z, 0.0001);
			const s = DESIRED_HEAD_HEIGHT / maxDim;

			headShaderMat = new THREE.ShaderMaterial({
				vertexShader: HEAD_VERTEX_SHADER,
				fragmentShader: HEAD_FRAGMENT_SHADER,
				uniforms: {
					uTime: { value: 0 },
					uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
					uPointSize: { value: 1.45 },
					uAudioRms: { value: 0 },
					uAudioMid: { value: 0 },
					uMicLevel: { value: 0 },
					uOpacity: { value: 0.9 },
					uColorBase: { value: curBase.clone() },
					uColorWaveA: { value: curWaveA.clone() },
					uColorWaveB: { value: curWaveB.clone() },
					uColorAccent: { value: curAccent.clone() },
					uWaveMix: { value: curWaveMix },
				},
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
			});

			// Subtle inner depth-only occlusion core so back-facing particles don't muddy the face
			occlusionMat = new THREE.MeshBasicMaterial({
				colorWrite: false,
				depthWrite: true,
				side: THREE.FrontSide,
			});
			headOcclusionMesh = new THREE.Mesh(hm.geometry.clone(), occlusionMat);
			headOcclusionMesh.morphTargetDictionary = {
				...(hm.morphTargetDictionary ?? {}),
			};
			headOcclusionMesh.morphTargetInfluences = new Array(
				hm.geometry.morphAttributes.position?.length ?? 0,
			).fill(0);
			headOcclusionMesh.renderOrder = 0;

			headPoints = new THREE.Points(headGeo, headShaderMat);
			headPoints.name = "facecap-point-cloud";
			headPoints.renderOrder = 1;
			headPoints.morphTargetDictionary = { ...(hm.morphTargetDictionary ?? {}) };
			headPoints.morphTargetInfluences = new Array(
				headGeo.morphAttributes.position?.length ?? 0,
			).fill(0);
			morphDict = headPoints.morphTargetDictionary;
			influences = headPoints.morphTargetInfluences;

			const innerWrap = new THREE.Group();
			const rawQuat = new THREE.Quaternion();
			const rawPos = new THREE.Vector3();
			const rawScale = new THREE.Vector3();
			worldMat.decompose(rawPos, rawQuat, rawScale);

			headPoints.position.set(
				-normCenter.x * s,
				-normCenter.y * s,
				-normCenter.z * s,
			);
			headPoints.scale.setScalar(s);

			headOcclusionMesh.position.copy(headPoints.position);
			headOcclusionMesh.scale.setScalar(s * 0.965);

			innerWrap.quaternion.copy(rawQuat);
			innerWrap.add(headOcclusionMesh);
			innerWrap.add(headPoints);

			const wrapperBox = new THREE.Box3().setFromObject(innerWrap);
			const wCenter = wrapperBox.getCenter(new THREE.Vector3());
			innerWrap.position.sub(wCenter);

			headPivot.add(innerWrap);
			ready = true;
			ktx2.dispose();
		},
		undefined,
		() => {
			ktx2.dispose();
		},
	);

	const tmpLocal = new THREE.Vector3();
	const tmpTarget = new THREE.Vector3();

	return {
		root,
		isReady: () => ready,
		getHudAnchorWorld: (out: THREE.Vector3) => {
			out.set(0, 3.65, 0);
			return root.localToWorld(out);
		},
		update: (input: OsHeadUpdateInput) => {
			const { time, dt, mood, lips, listening } = input;
			const pal = MOOD_PALETTES[mood];
			const colorRate = Math.min(1, dt * 3.8);
			curBase.lerp(pal.base, colorRate);
			curWaveA.lerp(pal.waveA, colorRate);
			curWaveB.lerp(pal.waveB, colorRate);
			curAccent.lerp(pal.accent, colorRate);
			curCone.lerp(pal.cone, colorRate);
			curWaveMix += (pal.waveMix - curWaveMix) * colorRate;

			// Volumetric cone + orbital rings
			coneMat.uniforms.uColor.value.copy(curCone);
			coneMat.uniforms.uTime.value = time;
			coneMat.uniforms.uIntensity.value =
				0.11 + lips.rms * 0.14 + (listening ? lips.micLevel * 0.12 : 0);

			haloMatA.color.lerp(curWaveA, colorRate);
			haloMatA.opacity = 0.24 + lips.rms * 0.3 + Math.sin(time * 2.1) * 0.05;
			haloMeshA.rotation.z = time * 0.24;

			haloMatB.color.lerp(curWaveB, colorRate);
			haloMatB.opacity = 0.32 + (listening ? 0.25 : 0);
			haloMeshB.rotation.z = -time * 0.35;

			// Breathing vertical float
			headPivot.position.y = Math.sin(time * 1.35) * 0.16;
			const breatheScale = 1 + Math.sin(time * 1.35) * 0.012;
			headPivot.scale.setScalar(breatheScale);

			// Smooth gaze turn toward target Sub-Agent node or camera
			let targetYaw = Math.sin(time * 0.35) * 0.12;
			let targetPitch = Math.sin(time * 0.28) * 0.035;
			if (input.lookTargetWorld) {
				tmpTarget.copy(input.lookTargetWorld);
				root.worldToLocal(tmpTarget);
				tmpLocal.copy(tmpTarget).sub(headPivot.position);
				const horiz = Math.hypot(tmpLocal.x, tmpLocal.z) || 0.001;
				targetYaw = Math.max(
					-0.78,
					Math.min(0.78, Math.atan2(tmpLocal.x, tmpLocal.z)),
				);
				targetPitch = Math.max(
					-0.32,
					Math.min(0.24, -Math.atan2(tmpLocal.y, horiz) * 0.55),
				);
			}
			curYaw += (targetYaw - curYaw) * Math.min(1, dt * 3.4);
			curPitch += (targetPitch - curPitch) * Math.min(1, dt * 3.4);
			headPivot.rotation.y = curYaw;
			headPivot.rotation.x = curPitch;

			// Update head shader uniforms
			if (headShaderMat) {
				headShaderMat.uniforms.uTime.value = time;
				headShaderMat.uniforms.uAudioRms.value = lips.rms;
				headShaderMat.uniforms.uAudioMid.value = lips.mid;
				headShaderMat.uniforms.uMicLevel.value = listening ? lips.micLevel : 0;
				headShaderMat.uniforms.uColorBase.value.copy(curBase);
				headShaderMat.uniforms.uColorWaveA.value.copy(curWaveA);
				headShaderMat.uniforms.uColorWaveB.value.copy(curWaveB);
				headShaderMat.uniforms.uColorAccent.value.copy(curAccent);
				headShaderMat.uniforms.uWaveMix.value = curWaveMix;
				if (input.pixelRatio) {
					headShaderMat.uniforms.uPixelRatio.value = Math.min(
						input.pixelRatio,
						2,
					);
				}
			}

			// Animate 3D Neural Thought Tree branches (3 ambient threads always breathe!)
			const treeActive =
				mood === "thinking" ||
				mood === "delegating" ||
				mood === "speaking" ||
				mood === "listening" ||
				mood === "error";
			for (const b of treeBranches) {
				b.mat.uniforms.uTime.value = time;
				const breath = 0.72 + 0.28 * Math.sin(time * 2.1 + b.phase);
				const targetOp = b.ambient
					? treeActive
						? 0.78
						: mood === "auto_os"
							? 0.48 * breath
							: 0.34 * breath
					: treeActive
						? 0.68 * breath
						: 0.0;
				const prev = b.mat.uniforms.uOpacity.value as number;
				const next = prev + (targetOp - prev) * Math.min(1, dt * 4.5);
				b.mat.uniforms.uOpacity.value = next;
				b.nodeMat.opacity = Math.min(1, next * 1.25);
				b.nodeDot.scale.setScalar(
					(b.ambient ? 0.85 : 1.05) * (0.85 + 0.3 * breath),
				);
			}

			// Update Live Task Delegation Arcs to Sub-Agents
			const dTargets = input.delegationTargets ?? [];
			const nextKey = dTargets
				.map(
					(d) =>
						`${d.id}:${d.direction ?? "down"}:${d.worldPos.x.toFixed(1)},${d.worldPos.z.toFixed(1)}`,
				)
				.join("|");
			if (nextKey !== arcKey) {
				arcKey = nextKey;
				rebuildDelegationArcs(dTargets);
			}
			for (const rig of delegationArcs) {
				rig.mat.uniforms.uTime.value = time;
				rig.tipDot.scale.setScalar(1.2 + Math.sin(time * 5.2) * 0.28);
			}

			if (!ready) return;

			// Audio-driven lip-sync
			const jawTarget = Math.min(
				0.92,
				lips.rms * 0.92 + lips.low * 0.32 + Math.max(0, lips.mid - 0.22) * 0.22,
			);
			const funnelTarget = Math.min(0.75, lips.mid * 0.62 * (0.35 + lips.rms));
			const puckerTarget = Math.min(
				0.6,
				Math.max(0, lips.high - 0.2) * 0.72 + Math.max(0, lips.low - lips.mid) * 0.3,
			);
			const smileTarget = lips.speaking ? Math.min(0.14, lips.high * 0.16) : 0.0;
			const stretchTarget = Math.min(0.45, lips.high * 0.48 * lips.rms);

			const lipRate = Math.min(1, dt * 22);
			driveMorph("jawOpen", jawTarget, lipRate);
			driveMorph("mouthFunnel", funnelTarget, lipRate * 0.85);
			driveMorph("mouthPucker", puckerTarget, lipRate * 0.8);
			driveMorph("mouthSmile_L", smileTarget, Math.min(1, dt * 8));
			driveMorph("mouthSmile_R", smileTarget, Math.min(1, dt * 8));
			driveMorph("mouthStretch_L", stretchTarget, lipRate * 0.85);
			driveMorph("mouthStretch_R", stretchTarget, lipRate * 0.85);

			// Organic procedural eye blinks
			if (blinkAge < 0 && time >= nextBlinkAt) {
				blinkAge = 0;
				doubleBlinkPending = Math.random() < 0.22;
			}
			let blinkVal = 0;
			if (blinkAge >= 0) {
				blinkAge += dt;
				const dur = 0.16;
				if (blinkAge < dur) {
					blinkVal = Math.sin((blinkAge / dur) * Math.PI);
				} else {
					blinkAge = -1;
					nextBlinkAt = doubleBlinkPending
						? time + 0.18
						: time + 2.6 + Math.random() * 3.4;
					doubleBlinkPending = false;
				}
			}
			driveMorph("eyeBlink_L", blinkVal, 1);
			driveMorph("eyeBlink_R", blinkVal, 1);

			// State micro-expressions
			const isFocused = mood === "thinking" || mood === "delegating";
			const browInnerTarget = listening
				? 0.4 + lips.micLevel * 0.32
				: mood === "speaking"
					? 0.1 + lips.mid * 0.14
					: 0.0;
			const browDownTarget = isFocused ? 0.48 : mood === "error" ? 0.68 : 0;

			const exprRate = Math.min(1, dt * 6);
			driveMorph("browInnerUp", browInnerTarget, exprRate);
			driveMorph("browDown_L", browDownTarget, exprRate);
			driveMorph("browDown_R", browDownTarget, exprRate);
		},
		dispose: () => {
			disposed = true;
			clearDelegationArcs();
			for (const b of treeBranches) {
				b.mesh.geometry.dispose();
				b.mat.dispose();
				b.nodeMat.dispose();
			}
			dotGeo.dispose();
			coneGeo.dispose();
			coneMat.dispose();
			haloGeoA.dispose();
			haloMatA.dispose();
			haloGeoB.dispose();
			haloMatB.dispose();
			if (headPoints) {
				headPoints.geometry.dispose();
				headShaderMat?.dispose();
			}
			if (headOcclusionMesh) {
				headOcclusionMesh.geometry.dispose();
				occlusionMat?.dispose();
			}
			ktx2.dispose();
		},
	};
}
