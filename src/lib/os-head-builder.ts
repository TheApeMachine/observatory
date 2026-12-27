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
const DESIRED_HEAD_HEIGHT = 5.45;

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
	const triCount = index
		? Math.floor(index.count / 3)
		: Math.floor(pos.count / 3);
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
uniform float uMaterialize;
uniform float uMoodRipple;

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

	// Smooth 3D curl-like mood-transition wave across all 26,000 vertices
	if (uMoodRipple > 0.002) {
		float cn = sin(transformed.y * 4.2 + uTime * 7.5 + aSeed * 6.2831) * cos(transformed.x * 3.8 - uTime * 5.2);
		transformed += normal * (cn * 0.045 * uMoodRipple);
	}

	// Swirling particle-assembly materialization rising out of the slate Emitter Well on cold open
	float matT = clamp(1.0 - uMaterialize, 0.0, 1.0);
	if (matT > 0.001) {
		float delay = aSeed * 0.45 + aRegion.y * 0.35;
		float m = smoothstep(0.0, 1.0, clamp(matT * 1.65 - delay * 0.6, 0.0, 1.0));
		float swirl = m * (4.2 + aSeed * 3.5);
		float cs = cos(swirl);
		float sn = sin(swirl);
		vec2 xz = vec2(transformed.x * cs - transformed.z * sn, transformed.x * sn + transformed.z * cs);
		transformed.x = mix(transformed.x, xz.x * (1.0 - m * 0.45), m);
		transformed.z = mix(transformed.z, xz.y * (1.0 - m * 0.45), m);
		transformed.y -= m * (3.2 + aSeed * 1.8);
	}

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

	float baseSize = uPointSize * (0.76 + aSeed * 0.52);
	float vocalBoost = 1.0 + mouthBand * (uAudioRms * 0.68 + uAudioMid * 0.24);
	float rimBoost = 1.0 + rim * 0.34 + scan * 0.24;
	float listenBoost = 1.0 + uMicLevel * 0.22;
	gl_PointSize = clamp(baseSize * vocalBoost * rimBoost * listenBoost * uPixelRatio * (26.0 / max(3.5, -mvPosition.z)), 1.8, 12.5);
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
	// Crisp 3D-shaded holographic micro-cube voxel inside each point sprite
	vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0; // -1..1
	// Isometric hexagonal cube silhouette SDF
	vec2 q = abs(p);
	float hexDist = max(q.x * 0.866025 + q.y * 0.5, q.y);
	if (hexDist > 0.92) discard;

	// Subtle 3-face isometric voxel shading: top face brightest, left mid, right shaded
	float faceShade = 1.0;
	if (p.y > 0.0) {
		faceShade = p.x < 0.0 ? 0.86 : 0.68;
	} else {
		// Upper diamond cap of the micro-cube catches key light
		float cap = step(abs(p.x) * 0.57735, -p.y);
		faceShade = mix(p.x < 0.0 ? 0.88 : 0.70, 1.18, cap);
	}
	float bevel = 1.0 - smoothstep(0.72, 0.92, hexDist);
	float edgeSpec = smoothstep(0.68, 0.84, hexDist) * (1.0 - smoothstep(0.84, 0.92, hexDist));
	float alpha = (0.86 * bevel + 0.22 * edgeSpec) * uOpacity;

	// Sculpted volumetric contrast: rim & scan bright, soft fade toward rear
	float depthFade = mix(0.28, 1.0, smoothstep(0.08, 0.65, vRegion.z));
	float sculptural = (0.64 + 0.72 * vRim + 0.36 * vScan) * faceShade;
	alpha *= depthFade * (0.66 + 0.64 * vRim + 0.34 * vScan) * (0.84 + 0.16 * vShimmer);

	// Silver-white base blended with regional/hemispheric metric color waves
	vec3 waveCol = mix(uColorWaveA, uColorWaveB, smoothstep(0.15, 0.85, vWave));
	float regionalStrength = clamp(uWaveMix * (0.38 + 0.62 * vRim + 0.45 * vScan + 0.35 * smoothstep(0.42, 0.9, vRegion.x)), 0.0, 0.96);
	vec3 col = mix(uColorBase, waveCol, regionalStrength) * faceShade;

	// Subtle emissive lift along cube bevel, silhouette rim & active scanline
	col += waveCol * (vRim * 0.40 + vScan * 0.32 + edgeSpec * 0.24);

	// Vocal & listening regional accent glow (calm when idle!)
	float speakMask = vMouthBand * clamp(uAudioRms * 1.45, 0.0, 1.0);
	float browMask = smoothstep(0.68, 0.86, vRegion.y) * smoothstep(0.55, 0.9, vRegion.z) * clamp(uMicLevel * 1.05, 0.0, 0.9);
	col = mix(col, uColorAccent * 1.22, clamp(speakMask + browMask, 0.0, 1.0));

	gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

/** Volumetric hologram projection cone shader with Fresnel edge falloff (zero hard cylinder edges) */
const CONE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;
void main() {
	vUv = uv;
	vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
	vViewNormal = normalize(normalMatrix * normal);
	vViewDir = normalize(-mvPos.xyz);
	gl_Position = projectionMatrix * mvPos;
}
`;

const CONE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;
void main() {
	// vUv.y: 0 = bottom emitter, 1 = head base
	float vert = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
	float fresnelSoft = pow(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 1.65);
	float stripes = 0.74 + 0.26 * sin(vUv.y * 42.0 - uTime * 3.2);
	float shimmer = 0.84 + 0.16 * sin(vUv.x * 25.1327 + uTime * 1.4);
	float alpha = vert * fresnelSoft * stripes * shimmer * uIntensity;
	gl_FragColor = vec4(uColor * 1.15, alpha);
}
`;

/** Audio-reactive slate caustic / interference ripple projected onto the tabletop beneath Master Core */
const CAUSTIC_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CAUSTIC_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uRms;
varying vec2 vUv;
void main() {
	vec2 p = (vUv - 0.5) * 2.0;
	float r = length(p);
	if (r > 1.0) discard;
	float ang = atan(p.y, p.x);
	float waveA = sin(r * 18.0 - uTime * (2.6 + uRms * 5.0) + sin(ang * 5.0 + uTime) * 0.9);
	float waveB = cos(r * 12.0 + uTime * 1.8 - cos(ang * 3.0 - uTime * 0.7) * 1.1);
	float caustic = smoothstep(0.25, 0.96, 0.5 + 0.5 * waveA * waveB);
	float env = smoothstep(1.0, 0.22, r) * smoothstep(0.06, 0.24, r);
	float alpha = caustic * env * (0.09 + uRms * 0.26);
	gl_FragColor = vec4(uColor * 1.25, alpha);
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
	const coneGeo = new THREE.CylinderGeometry(2.75, 0.86, 5.1, 48, 1, true);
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
	coneMesh.position.set(0, -2.55, 0);
	root.add(coneMesh);

	// Subtle upper orbital halo + deck-flush recessed holographic emitter lens (world y ≈ 0.04)
	const haloGeoA = new THREE.RingGeometry(2.45, 2.52, 96);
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

	// 1b. Audio-reactive slate caustic / interference disk on the dark tabletop around emitter well
	const causticGeo = new THREE.PlaneGeometry(7.6, 7.6);
	const causticMat = new THREE.ShaderMaterial({
		vertexShader: CAUSTIC_VERTEX_SHADER,
		fragmentShader: CAUSTIC_FRAGMENT_SHADER,
		uniforms: {
			uColor: { value: new THREE.Color("#38BDF8") },
			uTime: { value: 0 },
			uRms: { value: 0 },
		},
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending,
	});
	const causticMesh = new THREE.Mesh(causticGeo, causticMat);
	causticMesh.rotation.x = -Math.PI / 2;
	causticMesh.position.y = -5.04;
	root.add(causticMesh);

	// 1c. Deep internal synaptic lattice core + subtle eye-gaze specular glints inside headPivot
	const synapseGeo = new THREE.IcosahedronGeometry(1.18, 1);
	const synapseEdges = new THREE.EdgesGeometry(synapseGeo);
	const synapseMat = new THREE.LineBasicMaterial({
		color: 0x38bdf8,
		transparent: true,
		opacity: 0.16,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const synapseCore = new THREE.LineSegments(synapseEdges, synapseMat);
	synapseCore.position.set(0, 0.35, -0.15);
	headPivot.add(synapseCore);

	const eyeGlintGeo = new THREE.SphereGeometry(0.065, 10, 10);
	const eyeGlintMat = new THREE.MeshBasicMaterial({
		color: 0xe0f2fe,
		transparent: true,
		opacity: 0.72,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	const eyeGlintL = new THREE.Mesh(eyeGlintGeo, eyeGlintMat);
	const eyeGlintR = new THREE.Mesh(eyeGlintGeo, eyeGlintMat);
	eyeGlintL.position.set(-0.56, 0.38, 1.48);
	eyeGlintR.position.set(0.56, 0.38, 1.48);
	headPivot.add(eyeGlintL, eyeGlintR);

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
			{
				start: [-1.45, 0.75, -0.35],
				dir: [-3.4, 2.2, -1.2],
				ambient: true,
				color: "#22D3EE",
			},
			{
				start: [1.45, 0.75, -0.35],
				dir: [3.4, 2.1, -1.1],
				ambient: true,
				color: "#34D399",
			},
			{
				start: [0.0, 2.15, -0.65],
				dir: [0.35, 3.2, -1.6],
				ambient: true,
				color: "#A78BFA",
			},
			// Dramatic reasoning / goal / delegation fan branches
			{
				start: [-1.6, 0.25, -0.4],
				dir: [-4.6, 1.35, -1.8],
				ambient: false,
				color: "#FB7185",
			},
			{
				start: [-1.25, 1.45, -0.5],
				dir: [-3.6, 3.4, -2.0],
				ambient: false,
				color: "#FBBF24",
			},
			{
				start: [-0.6, 2.05, -0.55],
				dir: [-2.1, 3.85, -1.8],
				ambient: false,
				color: "#22D3EE",
			},
			{
				start: [0.6, 2.05, -0.55],
				dir: [2.2, 3.75, -1.7],
				ambient: false,
				color: "#FB7185",
			},
			{
				start: [1.25, 1.45, -0.5],
				dir: [3.7, 3.35, -1.9],
				ambient: false,
				color: "#FBBF24",
			},
			{
				start: [1.6, 0.25, -0.4],
				dir: [4.7, 1.25, -1.6],
				ambient: false,
				color: "#34D399",
			},
			{
				start: [0.15, 2.1, -0.7],
				dir: [-0.85, 3.9, -2.6],
				ambient: false,
				color: "#A78BFA",
			},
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
			const geo = new THREE.TubeGeometry(
				curve,
				26,
				def.ambient ? 0.036 : 0.042,
				6,
				false,
			);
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
			const forkMid1 = forkOrigin
				.clone()
				.lerp(forkEnd, 0.4)
				.add(new THREE.Vector3(0, 0.35, 0));
			const forkMid2 = forkOrigin.clone().lerp(forkEnd, 0.75);
			const forkCurve = new THREE.CubicBezierCurve3(
				forkOrigin,
				forkMid1,
				forkMid2,
				forkEnd,
			);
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
	let materializeProgress = 0;
	let moodRipple = 0;
	let lastMood: OsHeadMood = "idle";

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
			headOcclusionMesh?.morphTargetInfluences &&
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
					uPointSize: { value: 2.35 },
					uAudioRms: { value: 0 },
					uAudioMid: { value: 0 },
					uMicLevel: { value: 0 },
					uMaterialize: { value: 0 },
					uMoodRipple: { value: 0 },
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

			// Subtle inner depth-only occlusion core (DoubleSide so mirrored Reflector camera also occludes back particles!)
			occlusionMat = new THREE.MeshBasicMaterial({
				colorWrite: false,
				depthWrite: true,
				side: THREE.DoubleSide,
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
			// Prevent 26k additive micro-cubes from over-accumulating inside the 512x512 planar Reflector pass
			headPoints.onBeforeRender = (r) => {
				if (!headShaderMat) return;
				const rt = r.getRenderTarget();
				const isReflectorPass = Boolean(rt && rt.width <= 768);
				headShaderMat.uniforms.uPointSize.value = isReflectorPass ? 0.85 : 2.35;
				headShaderMat.uniforms.uOpacity.value = isReflectorPass ? 0.22 : 0.9;
			};
			headPoints.morphTargetDictionary = {
				...(hm.morphTargetDictionary ?? {}),
			};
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
			innerWrap.updateMatrixWorld(true);

			// Center precisely on X=0, Y=0, Z=0 in headPivot local space so the face sits
			// dead-center inside the vertical projection cone regardless of GLB pivot offset.
			const wrapperBox = new THREE.Box3().setFromObject(headPoints);
			const wCenter = wrapperBox.getCenter(new THREE.Vector3());
			innerWrap.position.set(-wCenter.x, -wCenter.y + 0.12, -wCenter.z);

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
			out.set(0, 4.25, 0);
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

			// Volumetric cone + orbital rings + audio-reactive slate caustics
			coneMat.uniforms.uColor.value.copy(curCone);
			coneMat.uniforms.uTime.value = time;
			coneMat.uniforms.uIntensity.value =
				0.14 + lips.rms * 0.16 + (listening ? lips.micLevel * 0.12 : 0);

			causticMat.uniforms.uColor.value.copy(curWaveA);
			causticMat.uniforms.uTime.value = time;
			causticMat.uniforms.uRms.value = lips.rms;

			// Inner synaptic lattice pulses during thinking/delegating/speaking
			synapseCore.rotation.y = time * 0.28;
			synapseCore.rotation.x = Math.sin(time * 0.4) * 0.18;
			synapseMat.color.lerp(curWaveB, colorRate);
			const synapseTargetOp =
				mood === "thinking" || mood === "delegating"
					? 0.44 + Math.sin(time * 5.2) * 0.14
					: mood === "speaking"
						? 0.28 + lips.rms * 0.25
						: 0.12;
			synapseMat.opacity += (synapseTargetOp - synapseMat.opacity) * 0.1;

			// Subtle eye-gaze specular glints shift slightly with gaze yaw/pitch
			eyeGlintL.position.set(
				-0.56 + curYaw * 0.08,
				0.38 - curPitch * 0.08,
				1.48,
			);
			eyeGlintR.position.set(
				0.56 + curYaw * 0.08,
				0.38 - curPitch * 0.08,
				1.48,
			);
			eyeGlintMat.opacity = ready ? 0.55 + lips.rms * 0.3 : 0;

			// Cold-open swirling particle materialization + mood-transition curl ripple
			if (ready && materializeProgress < 1) {
				materializeProgress = Math.min(1, materializeProgress + dt * 0.55);
			}
			if (mood !== lastMood) {
				lastMood = mood;
				moodRipple = 1.0;
			} else if (moodRipple > 0) {
				moodRipple = Math.max(0, moodRipple - dt * 1.4);
			}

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
				headShaderMat.uniforms.uMaterialize.value = materializeProgress;
				headShaderMat.uniforms.uMoodRipple.value = moodRipple;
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

			// Multi-viseme spectral + syllable-phase ARKit lip-sync (avoids constant "O" shape)
			const speaking = lips.speaking && lips.rms > 0.015;
			const energy = speaking ? Math.min(1, lips.rms * 1.45) : 0;
			// Organic syllable oscillator so consecutive words cycle naturally through visemes
			const phA = Math.sin(time * 9.4 + lips.mid * 4.5);
			const phB = Math.cos(time * 6.8 - lips.high * 3.8);
			const phC = Math.sin(time * 13.2 + lips.low * 5.0);

			// 5 distinct viseme weights derived from low/mid/high spectral balance
			const wOpen =
				energy * Math.max(0, 0.55 + 0.45 * phA) * (0.45 + lips.low * 0.75); // AA / AH
			const wWide =
				energy *
				Math.max(0, 0.5 + 0.5 * phB) *
				(0.35 + lips.high * 0.95 + lips.mid * 0.45); // EE / IH
			const wRound =
				energy *
				Math.max(0, 0.45 - 0.55 * phB) *
				Math.max(0, lips.low - lips.high * 0.55) *
				1.15; // OO / OH (only on low-heavy rounded syllables!)
			const wFricative =
				energy * Math.max(0, lips.high - 0.14) * (0.5 + 0.5 * Math.max(0, phC)); // S / F / V
			const wClosure =
				speaking && lips.rms < 0.085 && phC < -0.25
					? Math.min(0.65, (0.09 - lips.rms) * 8.0)
					: 0; // P / B / M

			const jawTarget = Math.min(
				0.78,
				wOpen * 0.72 + wWide * 0.24 + wRound * 0.34 - wClosure * 0.4,
			);
			const lipRate = Math.min(1, dt * 24);
			const softRate = Math.min(1, dt * 11);

			driveMorph("jawOpen", Math.max(0, jawTarget), lipRate);
			driveMorph("mouthClose", wClosure * 0.72, lipRate);
			driveMorph("mouthFunnel", Math.min(0.42, wRound * 0.55), lipRate * 0.85);
			driveMorph("mouthPucker", Math.min(0.48, wRound * 0.68), lipRate * 0.85);
			driveMorph("mouthStretch_L", Math.min(0.62, wWide * 0.72), lipRate * 0.9);
			driveMorph("mouthStretch_R", Math.min(0.62, wWide * 0.72), lipRate * 0.9);
			driveMorph(
				"mouthSmile_L",
				Math.min(0.38, wWide * 0.42 + (speaking ? 0.08 : 0.04)),
				softRate,
			);
			driveMorph(
				"mouthSmile_R",
				Math.min(0.38, wWide * 0.42 + (speaking ? 0.08 : 0.04)),
				softRate,
			);
			driveMorph("mouthDimple_L", Math.min(0.32, wWide * 0.35), softRate);
			driveMorph("mouthDimple_R", Math.min(0.32, wWide * 0.35), softRate);
			driveMorph(
				"mouthLowerDown_L",
				Math.min(0.55, wOpen * 0.62 + wFricative * 0.28),
				lipRate,
			);
			driveMorph(
				"mouthLowerDown_R",
				Math.min(0.55, wOpen * 0.62 + wFricative * 0.28),
				lipRate,
			);
			driveMorph(
				"mouthUpperUp_L",
				Math.min(0.42, wOpen * 0.34 + wFricative * 0.48),
				lipRate,
			);
			driveMorph(
				"mouthUpperUp_R",
				Math.min(0.42, wOpen * 0.34 + wFricative * 0.48),
				lipRate,
			);
			driveMorph(
				"mouthPress_L",
				Math.min(0.52, wClosure * 0.65 + wFricative * 0.22),
				lipRate,
			);
			driveMorph(
				"mouthPress_R",
				Math.min(0.52, wClosure * 0.65 + wFricative * 0.22),
				lipRate,
			);
			driveMorph(
				"mouthRollLower",
				Math.min(0.42, wFricative * 0.55 + wClosure * 0.25),
				lipRate,
			);
			driveMorph("mouthRollUpper", Math.min(0.32, wClosure * 0.45), lipRate);
			driveMorph(
				"mouthShrugLower",
				Math.min(0.34, wFricative * 0.38 + wRound * 0.18),
				softRate,
			);
			driveMorph(
				"cheekSquint_L",
				Math.min(0.32, wWide * 0.36 + (speaking ? 0.06 : 0)),
				softRate,
			);
			driveMorph(
				"cheekSquint_R",
				Math.min(0.32, wWide * 0.36 + (speaking ? 0.06 : 0)),
				softRate,
			);
			// Subtle organic jaw asymmetry during speech
			const jawShift = speaking ? Math.sin(time * 4.3) * 0.06 * energy : 0;
			driveMorph("jawLeft", Math.max(0, jawShift), softRate);
			driveMorph("jawRight", Math.max(0, -jawShift), softRate);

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

			// Expressive prosody & state micro-expressions
			const isFocused = mood === "thinking" || mood === "delegating";
			const prosodyLift = speaking
				? Math.min(0.34, lips.mid * 0.42 + lips.high * 0.22)
				: 0;
			const browInnerTarget = listening
				? 0.42 + lips.micLevel * 0.32
				: speaking
					? 0.12 + prosodyLift
					: 0.04;
			const browOuterTarget = speaking
				? prosodyLift * 0.85
				: listening
					? 0.24
					: 0;
			const browDownTarget = isFocused ? 0.48 : mood === "error" ? 0.68 : 0;
			const eyeWideTarget = listening
				? 0.24 + lips.micLevel * 0.2
				: prosodyLift * 0.35;
			const eyeSquintTarget = isFocused ? 0.34 : mood === "error" ? 0.42 : 0;
			const noseSneerTarget = mood === "error" ? 0.38 : 0;

			const exprRate = Math.min(1, dt * 7);
			driveMorph("browInnerUp", browInnerTarget, exprRate);
			driveMorph("browOuterUp_L", browOuterTarget, exprRate);
			driveMorph("browOuterUp_R", browOuterTarget, exprRate);
			driveMorph("browDown_L", browDownTarget, exprRate);
			driveMorph("browDown_R", browDownTarget, exprRate);
			driveMorph("eyeWide_L", eyeWideTarget, exprRate);
			driveMorph("eyeWide_R", eyeWideTarget, exprRate);
			driveMorph("eyeSquint_L", eyeSquintTarget, exprRate);
			driveMorph("eyeSquint_R", eyeSquintTarget, exprRate);
			driveMorph("noseSneer_L", noseSneerTarget, exprRate);
			driveMorph("noseSneer_R", noseSneerTarget, exprRate);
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
			causticGeo.dispose();
			causticMat.dispose();
			synapseGeo.dispose();
			synapseEdges.dispose();
			synapseMat.dispose();
			eyeGlintGeo.dispose();
			eyeGlintMat.dispose();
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
