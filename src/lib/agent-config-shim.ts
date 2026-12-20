import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
	Brush as BaseBrush,
	Evaluator as BaseEvaluator,
	type CSGOperation,
	SUBTRACTION,
} from "three-bvh-csg";
import {
	acceleratedRaycast,
	computeBoundsTree,
	disposeBoundsTree,
} from "three-mesh-bvh";

function withoutMaxLeafWarn<R>(fn: () => R): R {
	const origWarn = console.warn;
	console.warn = (...args: unknown[]) => {
		if (typeof args[0] === "string" && args[0].includes("maxLeafSize")) {
			return;
		}
		origWarn.apply(console, args);
	};
	try {
		return fn();
	} finally {
		console.warn = origWarn;
	}
}

/**
 * Wraps three-bvh-csg Brush & Evaluator to suppress only the internal 3rd-party
 * `three-bvh-csg@0.0.18` -> `three-mesh-bvh@0.9.15` `maxLeafSize` deprecation
 * noise during synchronous CSG cuts without affecting any other warnings.
 */
class Brush extends BaseBrush {
	override prepareGeometry() {
		withoutMaxLeafWarn(() => super.prepareGeometry());
	}
}

class Evaluator extends BaseEvaluator {
	override evaluate(
		a: BaseBrush,
		b: BaseBrush,
		operation: CSGOperation,
		targetBrush?: BaseBrush,
	): BaseBrush;
	override evaluate(
		a: BaseBrush,
		b: BaseBrush,
		operations: CSGOperation[],
		targetBrushes: BaseBrush[],
	): BaseBrush[];
	override evaluate(
		a: BaseBrush,
		b: BaseBrush,
		operation: CSGOperation | CSGOperation[],
		targetBrush?: BaseBrush | BaseBrush[],
	): BaseBrush | BaseBrush[] {
		return withoutMaxLeafWarn(() => {
			if (Array.isArray(operation)) {
				return super.evaluate(a, b, operation, targetBrush as BaseBrush[]);
			}
			return super.evaluate(
				a,
				b,
				operation,
				targetBrush as BaseBrush | undefined,
			);
		});
	}
}

export {
	THREE,
	RoundedBoxGeometry,
	Brush,
	Evaluator,
	SUBTRACTION,
	computeBoundsTree,
	disposeBoundsTree,
	acceleratedRaycast,
};

// Minimal stub for three.quarks so mockup/agent/utils.js FX descriptors initialize cleanly
class DummyVal {
	value: unknown;
	constructor(...args: unknown[]) {
		this.value = args[0];
	}
}

export const QUARKS = {
	RenderMode: { BillBoard: 0 },
	ParticleSystem: class {
		emitter = new THREE.Group();
		emissionOverTime = { value: 0 };
		dispose() {}
	},
	ConstantValue: DummyVal,
	IntervalValue: DummyVal,
	ConstantColor: DummyVal,
	Vector3: THREE.Vector3,
	Vector4: THREE.Vector4,
	SizeOverLife: DummyVal,
	PiecewiseBezier: DummyVal,
	Bezier: DummyVal,
	ApplyForce: DummyVal,
	ColorOverLife: DummyVal,
	Gradient: DummyVal,
	ConeEmitter: DummyVal,
};

export const ASSETS = {
	studio: "",
	scratches: "",
	helmet: "",
};

export const APP = "robot-workshop";
export const VERSION = 2;
