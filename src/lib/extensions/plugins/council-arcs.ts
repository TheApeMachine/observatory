import type { ObservatoryPlugin } from "../types";

/**
 * Spatial Council War-Room Arcs (Pillar 2).
 *
 * When Master Core convenes a 2–3 robot Spatial Council, renders luminous
 * turn-taking floor rings and a gentle speaker beam linking Master Core to
 * the currently speaking persona.
 */
interface CouncilVisualState {
	active: boolean;
	speakerPos?: { x: number; y: number; z: number };
	participants: Array<{ x: number; y: number; z: number }>;
}

const plugin: ObservatoryPlugin = {
	id: "council-arcs",
	name: "Spatial Council War-Room Arcs",
	sceneLayer: {
		id: "council-arcs",
		name: "Council Speaker Beam & Rings",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-council-arcs";
			group.visible = false;
			world.add(group);

			const ringGeo = new THREE.RingGeometry(1.18, 1.32, 48);
			const ringMat = new THREE.MeshBasicMaterial({
				color: 0xa78bfa,
				transparent: true,
				opacity: 0.72,
				side: THREE.DoubleSide,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const ringMesh = new THREE.Mesh(ringGeo, ringMat);
			ringMesh.rotation.x = -Math.PI / 2;
			group.add(ringMesh);

			const beamGeo = new THREE.CylinderGeometry(0.03, 0.12, 1, 12, 1, true);
			const beamMat = new THREE.MeshBasicMaterial({
				color: 0xc4b5fd,
				transparent: true,
				opacity: 0.45,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
				side: THREE.DoubleSide,
			});
			const beamMesh = new THREE.Mesh(beamGeo, beamMat);
			group.add(beamMesh);

			const tmpStart = new THREE.Vector3();
			const tmpEnd = new THREE.Vector3();
			const tmpDir = new THREE.Vector3();
			const upAxis = new THREE.Vector3(0, 1, 0);

			return {
				tick(t, _dt, state) {
					const council = state?.councilState as CouncilVisualState | undefined;
					if (!council?.active || !council.speakerPos) {
						group.visible = false;
						return;
					}
					group.visible = true;
					const sp = council.speakerPos;
					ringMesh.position.set(sp.x, 0.05, sp.z);
					const sc = 1 + Math.sin(t * 5.2) * 0.1;
					ringMesh.scale.setScalar(sc);

					const mPos = state?.masterWorldPos as
						| { x: number; y?: number; z: number }
						| undefined;
					tmpStart.set(mPos?.x ?? 0, (mPos?.y ?? 5.1) - 0.6, mPos?.z ?? -3.5);
					tmpEnd.set(sp.x, sp.y + 1.4, sp.z);
					tmpDir.copy(tmpStart).sub(tmpEnd);
					const len = Math.max(0.2, tmpDir.length());
					beamMesh.position.copy(tmpStart).add(tmpEnd).multiplyScalar(0.5);
					beamMesh.scale.set(1, len, 1);
					beamMesh.quaternion.setFromUnitVectors(upAxis, tmpDir.normalize());
					beamMat.opacity = 0.34 + 0.18 * Math.sin(t * 4.5);
				},
				dispose() {
					ringGeo.dispose();
					ringMat.dispose();
					beamGeo.dispose();
					beamMat.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
