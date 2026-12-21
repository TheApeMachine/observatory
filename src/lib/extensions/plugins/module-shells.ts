import type { ObservatoryPlugin } from "../types";

/**
 * Collapsible 3D Module Plinth Shells (Pillar 7).
 *
 * Adds stacked translucent composite glass wafers under any collapsed
 * `module-group` node so operators immediately perceive encapsulated subgraphs.
 */
interface ModuleMeta {
	id: string;
	x: number;
	y: number;
	z: number;
	memberCount: number;
}

const plugin: ObservatoryPlugin = {
	id: "module-shells",
	name: "Collapsed 3D Module Shells",
	sceneLayer: {
		id: "module-shells",
		name: "Stacked Composite Module Auras",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-module-shells";
			world.add(group);

			const slabGeo = new THREE.BoxGeometry(2.95, 0.08, 2.95);
			const edgeGeo = new THREE.EdgesGeometry(slabGeo);
			const edgeMat = new THREE.LineBasicMaterial({
				color: 0x818cf8,
				transparent: true,
				opacity: 0.65,
			});
			const fillMat = new THREE.MeshBasicMaterial({
				color: 0x6366f1,
				transparent: true,
				opacity: 0.14,
				depthWrite: false,
			});

			const rigs = new Map<string, InstanceType<typeof THREE.Group>>();

			return {
				tick(t, _dt, state) {
					const mods = (state?.collapsedModules as ModuleMeta[] | undefined) ?? [];
					const ids = new Set<string>();
					for (const m of mods) {
						ids.add(m.id);
						let rig = rigs.get(m.id);
						if (!rig) {
							rig = new THREE.Group();
							const layers = Math.max(2, Math.min(4, m.memberCount));
							for (let i = 0; i < layers; i++) {
								const mesh = new THREE.Mesh(slabGeo, fillMat);
								mesh.add(new THREE.LineSegments(edgeGeo, edgeMat));
								mesh.position.y = 0.06 + i * 0.12;
								mesh.scale.setScalar(1 + i * 0.035);
								rig.add(mesh);
							}
							group.add(rig);
							rigs.set(m.id, rig);
						}
						rig.position.set(m.x, m.y + Math.sin(t * 1.4) * 0.015, m.z);
					}
					for (const [id, rig] of rigs) {
						if (!ids.has(id)) {
							group.remove(rig);
							rigs.delete(id);
						}
					}
				},
				dispose() {
					rigs.clear();
					slabGeo.dispose();
					edgeGeo.dispose();
					edgeMat.dispose();
					fillMat.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
