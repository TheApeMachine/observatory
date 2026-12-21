import type { ObservatoryPlugin } from "../types";

/**
 * Approval Gate Amber Containment Beacons (Pillar 1).
 *
 * Lights up an amber containment halo and hovering rotating diamond above any
 * `approval-gate` node that has packets paused awaiting human/G2 authorization.
 */
interface GateBeaconMeta {
	id: string;
	x: number;
	y: number;
	z: number;
	pendingCount: number;
}

const plugin: ObservatoryPlugin = {
	id: "approval-gate-beacons",
	name: "Approval Gate Containment Beacons",
	sceneLayer: {
		id: "approval-gate-beacons",
		name: "Amber Pause Halo & Diamond",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-approval-gate-beacons";
			world.add(group);

			const ringGeo = new THREE.TorusGeometry(1.45, 0.036, 10, 48);
			const diamondGeo = new THREE.OctahedronGeometry(0.22, 0);
			const ringMat = new THREE.MeshBasicMaterial({
				color: 0xf59e0b,
				transparent: true,
				opacity: 0.8,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const diamondMat = new THREE.MeshBasicMaterial({
				color: 0xfde68a,
				transparent: true,
				opacity: 0.92,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});

			const rigs = new Map<
				string,
				{
					root: InstanceType<typeof THREE.Group>;
					ring: InstanceType<typeof THREE.Mesh>;
					diamond: InstanceType<typeof THREE.Mesh>;
				}
			>();

			return {
				tick(t, _dt, state) {
					const gates = (state?.approvalGates as GateBeaconMeta[] | undefined) ?? [];
					const activeIds = new Set<string>();

					for (const g of gates) {
						if (g.pendingCount <= 0) continue;
						activeIds.add(g.id);
						let rig = rigs.get(g.id);
						if (!rig) {
							const root = new THREE.Group();
							const ring = new THREE.Mesh(ringGeo, ringMat);
							ring.rotation.x = Math.PI / 2;
							ring.position.y = 0.6;
							const diamond = new THREE.Mesh(diamondGeo, diamondMat);
							diamond.position.y = 2.0;
							root.add(ring, diamond);
							group.add(root);
							rig = { root, ring, diamond };
							rigs.set(g.id, rig);
						}
						rig.root.position.set(g.x, g.y, g.z);
						const pulse = 1 + Math.sin(t * 4.2) * 0.08;
						rig.ring.scale.setScalar(pulse);
						rig.diamond.rotation.y = t * 1.9;
						rig.diamond.position.y = 2.0 + Math.sin(t * 3.1) * 0.14;
					}

					for (const [id, rig] of rigs) {
						if (!activeIds.has(id)) {
							group.remove(rig.root);
							rigs.delete(id);
						}
					}
				},
				dispose() {
					rigs.clear();
					ringGeo.dispose();
					diamondGeo.dispose();
					ringMat.dispose();
					diamondMat.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
