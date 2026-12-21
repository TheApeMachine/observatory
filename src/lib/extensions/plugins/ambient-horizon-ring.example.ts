import type { ObservatoryPlugin } from "../types";

/**
 * Reference example extension demonstrating the crash-isolated `sceneLayer`
 * contract. Forge can drop new standalone plugins right into this folder so
 * overnight evolutions never bloat `isometric-grid.tsx` or `index.tsx`.
 */
const plugin: ObservatoryPlugin = {
	id: "ambient-horizon-ring-example",
	name: "Ambient Horizon Reference Plugin",
	sceneLayer: {
		id: "ambient-horizon-ring-example",
		name: "Horizon Reference Pulse",
		mount(ctx) {
			const { THREE, world, gridHalf } = ctx;
			const geo = new THREE.RingGeometry(gridHalf * 1.42, gridHalf * 1.445, 72);
			const mat = new THREE.MeshBasicMaterial({
				color: 0x38bdf8,
				transparent: true,
				opacity: 0.08,
				side: THREE.DoubleSide,
				depthWrite: false,
			});
			const mesh = new THREE.Mesh(geo, mat);
			mesh.rotation.x = -Math.PI / 2;
			mesh.position.y = -0.34;
			mesh.name = "ext-ambient-horizon-ref";
			world.add(mesh);

			return {
				tick(t) {
					mat.opacity = 0.055 + 0.03 * Math.sin(t * 0.7);
				},
				dispose() {
					world.remove(mesh);
					geo.dispose();
					mat.dispose();
				},
			};
		},
	},
};

export default plugin;
