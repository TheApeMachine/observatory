import type * as THREE from "three";

export interface SceneExtensionContext {
	THREE: typeof THREE;
	world: THREE.Group;
	scene: THREE.Scene;
	camera: THREE.PerspectiveCamera;
	gridStep: number;
	gridHalf: number;
}

export interface SceneExtensionHandle {
	tick?: (time: number, dt: number, state: Record<string, unknown>) => void;
	dispose: () => void;
}

export interface SceneLayerExtension {
	id: string;
	name: string;
	mount: (ctx: SceneExtensionContext) => SceneExtensionHandle;
}

export interface BlueprintPatternExtension {
	id: string;
	name: string;
	category: string;
	description: string;
	nodeKinds: string[];
}

export interface HudWidgetExtension {
	id: string;
	label: string;
	getValue: () => string;
	level?: () => "ok" | "busy" | "warn" | "crit" | "off";
}

export interface ObservatoryPlugin {
	id: string;
	name: string;
	sceneLayer?: SceneLayerExtension;
	blueprintPattern?: BlueprintPatternExtension;
	hudWidget?: HudWidgetExtension;
}
