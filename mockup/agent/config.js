/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

// Pinned dependencies (one three.js instance shared by every plugin)
import * as THREE from "https://esm.sh/three@0.186.1";
import * as CANNON from "https://esm.sh/cannon-es@0.20.0";
import * as QUARKS from "https://esm.sh/three.quarks@0.17.1?deps=three@0.186.1";
import * as POST from "https://esm.sh/postprocessing@6.39.5?deps=three@0.186.1";

export { THREE, CANNON, QUARKS, POST };
export { RoundedBoxGeometry } from "https://esm.sh/three@0.186.1/examples/jsm/geometries/RoundedBoxGeometry.js";
export { RoomEnvironment } from "https://esm.sh/three@0.186.1/examples/jsm/environments/RoomEnvironment.js";
export { HDRLoader } from "https://esm.sh/three@0.186.1/examples/jsm/loaders/HDRLoader.js";
export { GLTFLoader } from "https://esm.sh/three@0.186.1/examples/jsm/loaders/GLTFLoader.js";
export { GLTFExporter } from "https://esm.sh/three@0.186.1/examples/jsm/exporters/GLTFExporter.js";
export {
  computeBoundsTree,
  disposeBoundsTree,
  acceleratedRaycast,
} from "https://esm.sh/three-mesh-bvh@0.9.15?deps=three@0.186.1";
export {
  Brush,
  Evaluator,
  SUBTRACTION,
} from "https://esm.sh/three-bvh-csg@0.0.18?deps=three@0.186.1,three-mesh-bvh@0.9.15";

// Hotlinked assets (three.js repository, pinned to the r186 release tag)
const REPO = "https://raw.githubusercontent.com/mrdoob/three.js/r186/examples";

export const ASSETS = {
  studio: `${REPO}/textures/equirectangular/monochrome_studio_02_1k.hdr`,
  scratches: `${REPO}/textures/pbr/Scratched_gold/Scratched_gold_01_1K_Normal.png`,
  helmet: `${REPO}/models/gltf/DamagedHelmet/glTF/DamagedHelmet.gltf`,
};

// File format
export const APP = "robot-workshop";
export const VERSION = 2;
