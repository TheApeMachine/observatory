declare module "*catalog/agent/data.js" {
	import type * as THREE from "three";

	export interface AgentPartPort {
		id: string;
		name?: string;
		from?: [number, number, number];
		aim?: [number, number, number];
		socket?: string;
		face?: string;
		plugs: string[];
	}

	export interface AgentPartDef {
		id: string;
		name: string;
		group: string;
		plug: string;
		mount: string;
		level?: boolean;
		ports?: AgentPartPort[];
		params: Record<string, { value: unknown }>;
		build: (cfg: Record<string, unknown>) => THREE.Object3D;
		tick?: (
			p: {
				cfg: Record<string, unknown>;
				refs: Record<string, THREE.Object3D>;
				joints: Record<string, THREE.Object3D[]>;
				phase: number;
				turn?: number;
			},
			ctx: {
				t: number;
				dt: number;
				signal: { drive: number; boost: number; power: number };
			},
		) => void;
	}

	export interface AgentDesignPart {
		id: string;
		type: string;
		parent?: string;
		socket?: string;
		port?: string;
		mirror?: boolean;
		fit?: {
			from: [number, number, number];
			aim: [number, number, number];
			socket?: string;
		};
		position?: [number, number, number];
		quaternion?: [number, number, number, number];
		normal?: [number, number, number];
		config?: Record<string, unknown>;
	}

	export interface AgentLibraryEntry {
		id: string;
		name: string;
		note?: string;
		parts: AgentDesignPart[];
	}

	export const PARTS: AgentPartDef[];
	export const MATERIALS: Record<
		string,
		{
			name: string;
			color?: string;
			tint?: boolean;
			metalness: number;
			roughness: number;
			clearcoat?: number;
			worn?: boolean;
			weave?: boolean;
			stripes?: boolean;
		}
	>;
	export const LOOK: {
		material: (
			spec: Record<string, unknown>,
			matDef: Record<string, unknown> | undefined,
			tex: { scratches: THREE.Texture | null },
		) => THREE.Material;
	};
	export const LIBRARY: AgentLibraryEntry[];
}

declare module "*catalog/agent/utils.js" {
	import type * as THREE from "three";

	export const META: WeakMap<THREE.Object3D, Record<string, unknown>>;
	export function tag(
		obj: THREE.Object3D,
		data: Record<string, unknown>,
	): THREE.Object3D;
}

declare module "*catalog/agent/schemas.js" {
	import type { AgentDesignPart, AgentPartDef } from "*catalog/agent/data.js";

	export function cleanConfig(
		def: AgentPartDef,
		config?: Record<string, unknown>,
	): Record<string, unknown>;
	export function parseDesign(text: string): {
		name: string;
		parts: AgentDesignPart[];
	};
}
