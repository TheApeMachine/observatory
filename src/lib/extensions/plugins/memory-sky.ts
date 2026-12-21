import type { ObservatoryPlugin } from "../types";

/**
 * "The Memory Sky" — Living Constellation Vault.
 *
 * Every persistent OS memory (`preference`, `watch`, `fact`, `finding`) floats
 * overhead inside the Observatory Dome as a luminous star linked by hairline
 * constellation threads. Active/recent memories gently flare warmer/brighter.
 */
interface MemoryStarMeta {
	id: string;
	category: string;
	key: string;
}

const CAT_COLORS: Record<string, number> = {
	preference: 0xfbbf24,
	watch: 0x22d3ee,
	finding: 0x34d399,
	fact: 0xa78bfa,
};

function hashAngle(str: string, seed = 0): number {
	let h = seed + 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return ((h >>> 0) % 10000) / 10000;
}

const plugin: ObservatoryPlugin = {
	id: "memory-sky",
	name: "Memory Sky Constellations",
	sceneLayer: {
		id: "memory-sky",
		name: "Overhead OS Memory Stars",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-memory-sky";
			world.add(group);

			const starGeo = new THREE.SphereGeometry(0.14, 10, 10);
			let lastSig = "";
			const disposables: Array<{ dispose: () => void }> = [];
			const starMeshes: Array<{
				mesh: InstanceType<typeof THREE.Mesh>;
				mat: InstanceType<typeof THREE.MeshBasicMaterial>;
				phase: number;
			}> = [];

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				starMeshes.length = 0;
			};

			return {
				tick(t, _dt, state) {
					const memories = (state?.memories as MemoryStarMeta[] | undefined) ?? [];
					const sig = memories.map((m) => `${m.id}:${m.category}`).join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						const pts: InstanceType<typeof THREE.Vector3>[] = [];
						for (let i = 0; i < memories.length; i++) {
							const m = memories[i];
							const az = hashAngle(m.id, 1) * Math.PI * 2;
							const rad = 12 + hashAngle(m.id, 2) * 16;
							const y = 11.5 + hashAngle(m.id, 3) * 8.5;
							const p = new THREE.Vector3(Math.cos(az) * rad, y, Math.sin(az) * rad);
							pts.push(p);

							const mat = new THREE.MeshBasicMaterial({
								color: CAT_COLORS[m.category] ?? 0xe2e8f0,
								transparent: true,
								opacity: 0.78,
								blending: THREE.AdditiveBlending,
								depthWrite: false,
							});
							const mesh = new THREE.Mesh(starGeo, mat);
							mesh.position.copy(p);
							group.add(mesh);
							disposables.push(mat);
							starMeshes.push({ mesh, mat, phase: i * 1.1 });
						}

						// Hairline constellation threads between adjacent stars
						if (pts.length > 1) {
							const linePts: number[] = [];
							for (let i = 0; i < pts.length - 1; i++) {
								if (pts[i].distanceTo(pts[i + 1]) < 22) {
									linePts.push(
										pts[i].x, pts[i].y, pts[i].z,
										pts[i + 1].x, pts[i + 1].y, pts[i + 1].z,
									);
								}
							}
							if (linePts.length > 0) {
								const lGeo = new THREE.BufferGeometry();
								lGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePts, 3));
								const lMat = new THREE.LineBasicMaterial({
									color: 0x93c5fd,
									transparent: true,
									opacity: 0.16,
									depthWrite: false,
								});
								const lines = new THREE.LineSegments(lGeo, lMat);
								group.add(lines);
								disposables.push(lGeo, lMat);
							}
						}
					}

					// Gentle twinkle breathing
					for (const s of starMeshes) {
						s.mat.opacity = 0.55 + 0.32 * Math.sin(t * 1.6 + s.phase);
						const sc = 0.85 + 0.25 * Math.sin(t * 1.2 + s.phase);
						s.mesh.scale.setScalar(sc);
					}
					group.rotation.y = t * 0.008;
				},
				dispose() {
					clear();
					starGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
