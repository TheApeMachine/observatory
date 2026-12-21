import type { ObservatoryPlugin } from "../types";

/**
 * Even Realities G2 Operator Gaze Reticle Plugin.
 *
 * Projects a delicate phosphor-green targeting ring around the currently
 * focused node whenever G2 smart-glasses synchronization is active, visually
 * uniting the monochrome waveguide HUD with the 3D desktop world.
 */
const plugin: ObservatoryPlugin = {
	id: "g2-operator-reticle",
	name: "G2 Operator Lock Reticle",
	sceneLayer: {
		id: "g2-operator-reticle",
		name: "Phosphor-Green G2 Lock",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-g2-reticle";
			group.visible = false;

			const ringGeo = new THREE.RingGeometry(1.92, 2.02, 4);
			const ringMat = new THREE.MeshBasicMaterial({
				color: 0x39ff6a,
				transparent: true,
				opacity: 0.55,
				side: THREE.DoubleSide,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const ring = new THREE.Mesh(ringGeo, ringMat);
			ring.rotation.x = -Math.PI / 2;
			ring.position.y = 0.06;
			group.add(ring);
			world.add(group);

			return {
				tick(t, _dt, state) {
					const pos = state?.g2FocusWorldPos as
						| { x: number; y: number; z: number }
						| undefined;
					if (!pos || !state?.g2Active) {
						group.visible = false;
						return;
					}
					group.visible = true;
					group.position.set(pos.x, pos.y, pos.z);
					ring.rotation.z = Math.PI / 4 + Math.sin(t * 1.1) * 0.08;
					ringMat.opacity = 0.42 + 0.18 * Math.sin(t * 3.2);
				},
				dispose() {
					world.remove(group);
					ringGeo.dispose();
					ringMat.dispose();
				},
			};
		},
	},
};

export default plugin;
