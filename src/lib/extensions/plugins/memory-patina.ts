import type { ObservatoryPlugin } from "../types";

/**
 * Temporal Soul — Physicalized Memory Decay & Patina 3D Layer.
 *
 * Untouched nodes gradually gather cool slate patina rings and slow upward
 * archive motes, signaling that they are drifting toward the outer Memory Sky.
 */
interface PatinaNodeMeta {
	id: string;
	x: number;
	y: number;
	z: number;
	patina: number; // 0..1
}

const plugin: ObservatoryPlugin = {
	id: "memory-patina",
	name: "Temporal Patina & Archive Drift",
	sceneLayer: {
		id: "memory-patina",
		name: "Aging Node Patina Rings & Archive Motes",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-memory-patina";
			world.add(group);

			const ringGeo = new THREE.RingGeometry(0.75, 0.92, 24);
			const moteGeo = new THREE.SphereGeometry(0.055, 6, 6);
			const disposables: Array<{ dispose: () => void }> = [];
			const motes: Array<{
				mesh: InstanceType<typeof THREE.Mesh>;
				baseY: number;
				phase: number;
				patina: number;
			}> = [];
			let lastSig = "";

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				motes.length = 0;
			};

			return {
				tick(t, _dt, state) {
					const items = ((state?.patinaNodes as PatinaNodeMeta[] | undefined) ?? []).filter(
						(p) => p.patina >= 0.25,
					);
					const sig = items
						.map((p) => `${p.id}:${p.x.toFixed(1)},${p.z.toFixed(1)}:${p.patina.toFixed(1)}`)
						.join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						for (let i = 0; i < items.length; i++) {
							const it = items[i];
							const rMat = new THREE.MeshBasicMaterial({
								color: 0x64748b,
								transparent: true,
								opacity: 0.16 + it.patina * 0.28,
								side: THREE.DoubleSide,
								depthWrite: false,
							});
							const ring = new THREE.Mesh(ringGeo, rMat);
							ring.rotation.x = -Math.PI / 2;
							ring.position.set(it.x, it.y + 0.03, it.z);
							group.add(ring);
							disposables.push(rMat);

							const mMat = new THREE.MeshBasicMaterial({
								color: 0x94a3b8,
								transparent: true,
								opacity: 0.3 + it.patina * 0.4,
								blending: THREE.AdditiveBlending,
								depthWrite: false,
							});
							const mote = new THREE.Mesh(moteGeo, mMat);
							mote.position.set(it.x, it.y + 0.6, it.z);
							group.add(mote);
							disposables.push(mMat);
							motes.push({
								mesh: mote,
								baseY: it.y + 0.5,
								phase: i * 1.4,
								patina: it.patina,
							});
						}
					}

					for (const m of motes) {
						const rise = ((t * 0.28 + m.phase) % 2.4);
						m.mesh.position.y = m.baseY + rise * (0.6 + m.patina);
					}
				},
				dispose() {
					clear();
					ringGeo.dispose();
					moteGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
