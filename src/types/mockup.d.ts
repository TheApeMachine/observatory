declare module "*catalog/config.js" {
	export interface PaletteFamily {
		body: string;
		deep: string;
		accents: string[];
	}

	export interface MockupConfig {
		palette: {
			families: Record<string, PaletteFamily>;
			graphite: string;
			plinth: string;
			paper: string;
			levels: Record<"ok" | "busy" | "warn" | "crit" | "off", string>;
		};
		lamp: Record<
			"ok" | "busy" | "warn" | "crit" | "off",
			{ period: number; peak: number; low: number }
		>;
		camera: {
			azimuth: number;
			elevation: number;
			distance: number;
			padding: number;
			shift: number;
		};
		renderer: { maxPixelRatio: number; shadowMapSize: number };
		lights: {
			hemi: { sky: string; ground: string; intensity: number };
			key: { position: [number, number, number]; intensity: number };
			contactShadow: number;
		};
		plinth: { size: number; height: number; portSpacing: number };
		motion: {
			turn: number;
			swap: number;
			action: number;
			packet: number;
			packetTravel: number;
			packetTrain: number;
			meter: number;
			sheet: number;
		};
	}

	export const config: MockupConfig;
}

declare module "*catalog/data.js" {
	export type LevelKey = "ok" | "busy" | "warn" | "crit" | "off";

	export interface MockupCategory {
		id: string;
		name: string;
		family: string;
		accent: number;
	}

	export interface MockupProtocol {
		name: string;
		layer: string;
		note: string;
	}

	export interface MockupPortDef {
		name: string;
		note: string;
		via: string[];
	}

	export interface MockupTypeDef {
		name: string;
		note: string;
		traits: string[];
		model?: Record<string, unknown>;
	}

	export interface MockupStateDef {
		name: string;
		level: LevelKey;
		note: string;
		values: number[];
	}

	export interface MockupIndicatorDef {
		name: string;
		unit: string;
		max: number;
	}

	export interface MockupActionDef {
		name: string;
		note: string;
		fx: string;
	}

	export interface MockupComponent {
		id: string;
		name: string;
		cat: string;
		also?: string[];
		summary: string;
		model: { kind: string; [key: string]: unknown };
		types: MockupTypeDef[];
		states: MockupStateDef[];
		indicators: MockupIndicatorDef[];
		actions: MockupActionDef[];
		inputs: MockupPortDef[];
		outputs: MockupPortDef[];
	}

	export const categories: MockupCategory[];
	export const levels: Record<LevelKey, { label: string; pattern: string }>;
	export const protocols: Record<string, MockupProtocol>;
	export const components: MockupComponent[];
}

declare module "*catalog/components.js" {
	import type * as THREE from "three";
	import type {
		LevelKey,
		MockupComponent,
		MockupPortDef,
	} from "*catalog/data.js";

	export interface ModelPalette {
		body: string;
		deep: string;
		accent: string;
	}

	export interface BuiltPort extends MockupPortDef {
		dir: "in" | "out";
		index: number;
		collar: THREE.Mesh;
		inner: THREE.MeshStandardMaterial;
		pos: THREE.Vector3;
		normal: THREE.Vector3;
	}

	export interface BuiltModel {
		root: THREE.Group;
		body: THREE.Group;
		mats: Record<string, THREE.MeshStandardMaterial>;
		palette: ModelPalette;
		ports: BuiltPort[];
		parts: THREE.Object3D[];
		top: THREE.Vector3;
		spin: { target: THREE.Object3D; axis: string };
		extent: { s: number; y0: number; y1: number };
		bodyBox: THREE.Box3;
		ctx: { revert: () => void; add: (fn: () => void) => void };
		stateTween: { kill: () => void } | null;
		/** Optional cleanup hook for custom builders with uncached geometries/textures/BVH */
		disposeCustom?: () => void;
	}

	export function setRenderHook(fn: () => void): void;
	export function buildModel(
		component: MockupComponent,
		typeIndex: number,
		palette: ModelPalette,
	): BuiltModel;
	export function disposeModel(model: BuiltModel): void;
	export function applyState(
		model: BuiltModel,
		level: LevelKey,
		reduced: boolean,
	): void;
	export function highlightPort(port: BuiltPort | undefined, on: boolean): void;
	export function runEffect(
		model: BuiltModel,
		fx: string,
		reduced: boolean,
	): unknown;
	export function sendPacket(
		model: BuiltModel,
		port: BuiltPort,
		reduced: boolean,
	): unknown;
	export function swapIn(model: BuiltModel, reduced: boolean): void;
	export function turnTo(
		model: BuiltModel,
		turn: number,
		reduced: boolean,
	): void;
}
