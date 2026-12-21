import type { ObservatoryPlugin } from "../types";

/**
 * "Ghost Rehearsal" Blueprint Fast-Forward Simulation Plugin.
 *
 * While a `ghostProposal` sits behind Warden's Hex-Shield, races translucent
 * cyan phantom-packets at 2x speed along the proposed blueprint links so the
 * operator sees the workflow rehearsed before approving it.
 */
interface RehearsalLink {
	from: { x: number; y: number; z: number };
	to: { x: number; y: number; z: number };
}

const plugin: ObservatoryPlugin = {
	id: "ghost-rehearsal",
	name: "Ghost Blueprint Rehearsal",
	sceneLayer: {
		id: "ghost-rehearsal",
		name: "Phantom Packet Dry-Run",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-ghost-rehearsal";
			world.add(group);

			const orbGeo = new THREE.SphereGeometry(0.11, 10, 10);
			const orbMat = new THREE.MeshBasicMaterial({
				color: 0x22d3ee,
				transparent: true,
				opacity: 0.85,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const orbs: InstanceType<typeof THREE.Mesh>[] = [];
			for (let i = 0; i < 8; i++) {
				const m = new THREE.Mesh(orbGeo, orbMat);
				m.visible = false;
				group.add(m);
				orbs.push(m);
			}

			return {
				tick(t, _dt, state) {
					const links = (state?.ghostLinks as RehearsalLink[] | undefined) ?? [];
					for (let i = 0; i < orbs.length; i++) {
						const orb = orbs[i];
						if (i >= links.length) {
							orb.visible = false;
							continue;
						}
						const l = links[i];
						const u = (t * 1.45 + i * 0.25) % 1;
						orb.visible = true;
						orb.position.set(
							l.from.x + (l.to.x - l.from.x) * u,
							l.from.y + (l.to.y - l.from.y) * u + 0.65 + Math.sin(u * Math.PI) * 0.4,
							l.from.z + (l.to.z - l.from.z) * u,
						);
					}
				},
				dispose() {
					world.remove(group);
					orbGeo.dispose();
					orbMat.dispose();
				},
			};
		},
	},
};

export default plugin;
