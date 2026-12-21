import type { ObservatoryPlugin } from "../types";

/**
 * 4D Time Machine Color-Coded Structural Diff Overlay (Pillar 4).
 *
 * - Amber translucent silhouette: nodes moved or config-changed since checkpoint.
 * - Crimson ghost wireframe: nodes that existed at checkpoint and were removed.
 * - Emerald ring pulse: nodes added after the scrubbed checkpoint.
 */
interface DiffState {
	changed: Array<{ id: string; grid: [number, number]; label: string }>;
	removed: Array<{ id: string; grid: [number, number]; label: string }>;
	added: Array<{ id: string; grid: [number, number]; label: string }>;
}

const plugin: ObservatoryPlugin = {
	id: "time-machine-diff",
	name: "Time Machine 3D Structural Diff",
	sceneLayer: {
		id: "time-machine-diff",
		name: "Amber / Crimson / Emerald Diff Ghosts",
		mount(ctx) {
			const { THREE, world, gridStep } = ctx;
			const group = new THREE.Group();
			group.name = "ext-time-machine-diff";
			world.add(group);

			const boxGeo = new THREE.BoxGeometry(2.6, 0.96, 2.6);
			const wireGeo = new THREE.EdgesGeometry(boxGeo);
			const ringGeo = new THREE.RingGeometry(1.45, 1.68, 40);

			const amberMat = new THREE.MeshBasicMaterial({
				color: 0xf59e0b,
				transparent: true,
				opacity: 0.22,
				depthWrite: false,
			});
			const amberEdgeMat = new THREE.LineBasicMaterial({
				color: 0xfbbf24,
				transparent: true,
				opacity: 0.72,
			});
			const crimsonEdgeMat = new THREE.LineBasicMaterial({
				color: 0xf43f5e,
				transparent: true,
				opacity: 0.85,
			});
			const emeraldMat = new THREE.MeshBasicMaterial({
				color: 0x34d399,
				transparent: true,
				opacity: 0.78,
				side: THREE.DoubleSide,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});

			let lastSig = "";
			const addedRings: Array<InstanceType<typeof THREE.Mesh>> = [];

			return {
				tick(t, _dt, state) {
					const diff = state?.timeMachineDiff as DiffState | undefined;
					if (!diff) {
						if (lastSig !== "") {
							lastSig = "";
							while (group.children.length > 0) group.remove(group.children[0]);
							addedRings.length = 0;
						}
						return;
					}
					const sig = [
						...diff.changed.map((c) => `c:${c.id}@${c.grid[0]},${c.grid[1]}`),
						...diff.removed.map((r) => `r:${r.id}@${r.grid[0]},${r.grid[1]}`),
						...diff.added.map((a) => `a:${a.id}@${a.grid[0]},${a.grid[1]}`),
					].join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						while (group.children.length > 0) group.remove(group.children[0]);
						addedRings.length = 0;

						for (const c of diff.changed) {
							const mesh = new THREE.Mesh(boxGeo, amberMat);
							mesh.add(new THREE.LineSegments(wireGeo, amberEdgeMat));
							mesh.position.set(c.grid[0] * gridStep, 0.56, c.grid[1] * gridStep);
							group.add(mesh);
						}
						for (const r of diff.removed) {
							const wire = new THREE.LineSegments(wireGeo, crimsonEdgeMat);
							wire.position.set(r.grid[0] * gridStep, 0.56, r.grid[1] * gridStep);
							group.add(wire);
						}
						for (const a of diff.added) {
							const ring = new THREE.Mesh(ringGeo, emeraldMat);
							ring.rotation.x = -Math.PI / 2;
							ring.position.set(a.grid[0] * gridStep, 0.08, a.grid[1] * gridStep);
							group.add(ring);
							addedRings.push(ring);
						}
					}

					const pulse = 1 + Math.sin(t * 4.5) * 0.09;
					for (const ring of addedRings) {
						ring.scale.setScalar(pulse);
					}
				},
				dispose() {
					while (group.children.length > 0) group.remove(group.children[0]);
					boxGeo.dispose();
					wireGeo.dispose();
					ringGeo.dispose();
					amberMat.dispose();
					amberEdgeMat.dispose();
					crimsonEdgeMat.dispose();
					emeraldMat.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
