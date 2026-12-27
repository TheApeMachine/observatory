import { buildMemoryConstellationEdges } from "../../memory-graph";
import type { ObservatoryPlugin } from "../types";

/**
 * "The Memory Sky" — Living Constellation Vault.
 *
 * Every persistent OS memory (`preference`, `watch`, `fact`, `finding`) floats
 * overhead inside the Observatory Dome as a luminous star linked by semantic
 * similarity and explicit `links` constellation threads. Active/recalled
 * memories flare brightly and drop a vertical starlight beam to Master Core.
 */
interface MemoryStarMeta {
	id: string;
	category: string;
	key: string;
	value?: string;
	tags?: string[];
	links?: string[];
	embedding?: number[];
}

interface CuriosityThreadMeta {
	id: string;
	title: string;
	lifecycle: "spark" | "exploring" | "active" | "waiting_on_you" | "dormant";
	memoryIds?: string[];
}

interface MemoryRecallState {
	seq: number;
	memoryId?: string;
	key?: string;
}

const CAT_COLORS: Record<string, number> = {
	preference: 0xfbbf24,
	watch: 0x22d3ee,
	finding: 0x34d399,
	fact: 0xa78bfa,
};

const THREAD_COLORS: Record<string, number> = {
	spark: 0xc084fc,
	exploring: 0x38bdf8,
	active: 0x34d399,
	waiting_on_you: 0xfbbf24,
	dormant: 0x64748b,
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

			// Separate recall beam group in world space (connects dome star directly to Master Core crown)
			const beamGroup = new THREE.Group();
			beamGroup.name = "ext-memory-sky-beam";
			world.add(beamGroup);

			const starGeo = new THREE.SphereGeometry(0.14, 10, 10);
			const threadGeo = new THREE.OctahedronGeometry(0.26, 0);
			const threadHaloGeo = new THREE.TorusGeometry(0.42, 0.025, 8, 24);
			const beamGeo = new THREE.CylinderGeometry(0.02, 0.085, 1, 10, 1, true);
			const beamMat = new THREE.MeshBasicMaterial({
				color: 0xe0f2fe,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
				side: THREE.DoubleSide,
			});
			const beamMesh = new THREE.Mesh(beamGeo, beamMat);
			beamMesh.visible = false;
			beamGroup.add(beamMesh);

			const flareGeo = new THREE.SphereGeometry(0.32, 12, 12);
			const flareMat = new THREE.MeshBasicMaterial({
				color: 0xfde68a,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const flareMesh = new THREE.Mesh(flareGeo, flareMat);
			flareMesh.visible = false;
			beamGroup.add(flareMesh);

			let lastSig = "";
			let lastRecallSeq = 0;
			let activeRecallStarIdx = -1;
			let recallAge = 99;
			const RECALL_DURATION = 2.6;
			const tmpStarWorld = new THREE.Vector3();
			const tmpTarget = new THREE.Vector3();
			const tmpMid = new THREE.Vector3();
			const tmpDir = new THREE.Vector3();
			const upAxis = new THREE.Vector3(0, 1, 0);

			const disposables: Array<{ dispose: () => void }> = [];
			const starMeshes: Array<{
				id: string;
				key: string;
				category: string;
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
				tick(t, dt, state) {
					const memories = (state?.memories as MemoryStarMeta[] | undefined) ?? [];
					const threads = (state?.threads as CuriosityThreadMeta[] | undefined) ?? [];
					const skyViewActive = Boolean(state?.skyViewActive);
					const sig =
						memories.map((m) => `${m.id}:${m.category}`).join("|") +
						"##" +
						threads.map((th) => `${th.id}:${th.lifecycle}`).join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						const pts: InstanceType<typeof THREE.Vector3>[] = [];
						const idToPt = new Map<string, InstanceType<typeof THREE.Vector3>>();
						for (let i = 0; i < memories.length; i++) {
							const m = memories[i];
							const az = hashAngle(m.id, 1) * Math.PI * 2;
							const rad = 10 + hashAngle(m.id, 2) * 14;
							const y = 11.2 + hashAngle(m.id, 3) * 7.8;
							const p = new THREE.Vector3(Math.cos(az) * rad, y, Math.sin(az) * rad);
							pts.push(p);
							idToPt.set(m.id, p);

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
							starMeshes.push({
								id: m.id,
								key: m.key,
								category: m.category,
								mesh,
								mat,
								phase: i * 1.1,
							});
						}

						// Pillar 3: Living Curiosity Thread constellation nodes
						const threadLinePts: number[] = [];
						for (let i = 0; i < threads.length; i++) {
							const th = threads[i];
							const az = hashAngle(th.id, 7) * Math.PI * 2;
							const rad = 8.5 + hashAngle(th.id, 9) * 11;
							const y = 12.0 + hashAngle(th.id, 11) * 6.5;
							const tp = new THREE.Vector3(Math.cos(az) * rad, y, Math.sin(az) * rad);
							const tMat = new THREE.MeshBasicMaterial({
								color: THREAD_COLORS[th.lifecycle] ?? 0xc084fc,
								transparent: true,
								opacity: th.lifecycle === "dormant" ? 0.35 : 0.9,
								blending: THREE.AdditiveBlending,
								depthWrite: false,
							});
							const tMesh = new THREE.Mesh(threadGeo, tMat);
							tMesh.position.copy(tp);
							group.add(tMesh);
							disposables.push(tMat);
							starMeshes.push({
								id: th.id,
								key: th.title,
								category: th.lifecycle,
								mesh: tMesh,
								mat: tMat,
								phase: i * 1.7 + 0.5,
							});

							if (th.lifecycle === "waiting_on_you" || th.lifecycle === "active" || th.lifecycle === "exploring") {
								const hMat = new THREE.MeshBasicMaterial({
									color: THREAD_COLORS[th.lifecycle] ?? 0x38bdf8,
									transparent: true,
									opacity: 0.55,
									blending: THREE.AdditiveBlending,
									depthWrite: false,
								});
								const halo = new THREE.Mesh(threadHaloGeo, hMat);
								halo.position.copy(tp);
								halo.rotation.x = Math.PI * 0.45;
								group.add(halo);
								disposables.push(hMat);
							}

							for (const mid of th.memoryIds ?? []) {
								const mp = idToPt.get(mid);
								if (mp) {
									threadLinePts.push(tp.x, tp.y, tp.z, mp.x, mp.y, mp.z);
								}
							}
						}
						if (threadLinePts.length > 0) {
							const tlGeo = new THREE.BufferGeometry();
							tlGeo.setAttribute("position", new THREE.Float32BufferAttribute(threadLinePts, 3));
							const tlMat = new THREE.LineBasicMaterial({
								color: 0xc084fc,
								transparent: true,
								opacity: 0.42,
								depthWrite: false,
							});
							group.add(new THREE.LineSegments(tlGeo, tlMat));
							disposables.push(tlGeo, tlMat);
						}

						// True semantic + explicit-link constellation threads (clustered by category!)
						if (memories.length > 1) {
							const memEdges = buildMemoryConstellationEdges(
								memories.map((m) => ({
									id: m.id,
									key: m.key,
									value: m.value ?? "",
									category: (m.category as "fact" | "preference" | "watch" | "finding") || "fact",
									tags: m.tags,
									links: m.links,
									embedding: m.embedding,
									updatedAt: 0,
								})),
								0.22,
							);
							const linePts: number[] = [];
							for (const edge of memEdges) {
								const pa = idToPt.get(edge.fromId);
								const pb = idToPt.get(edge.toId);
								if (pa && pb) {
									linePts.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
								}
							}
							if (linePts.length > 0) {
								const lGeo = new THREE.BufferGeometry();
								lGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePts, 3));
								const lMat = new THREE.LineBasicMaterial({
									color: 0x93c5fd,
									transparent: true,
									opacity: 0.24,
									depthWrite: false,
								});
								const lines = new THREE.LineSegments(lGeo, lMat);
								group.add(lines);
								disposables.push(lGeo, lMat);
							}
						}
					}

					// Check for starlight recall pulse
					const recall = state?.memoryRecall as MemoryRecallState | undefined;
					if (recall && recall.seq > lastRecallSeq && starMeshes.length > 0) {
						lastRecallSeq = recall.seq;
						recallAge = 0;
						const idxById = recall.memoryId
							? starMeshes.findIndex((s) => s.id === recall.memoryId)
							: -1;
						const idxByKey =
							idxById < 0 && recall.key
								? starMeshes.findIndex(
										(s) =>
											s.key.toLowerCase().includes(recall.key!.toLowerCase()) ||
											recall.key!.toLowerCase().includes(s.key.toLowerCase()),
									)
								: -1;
						activeRecallStarIdx =
							idxById >= 0
								? idxById
								: idxByKey >= 0
									? idxByKey
									: starMeshes.length - 1;
					}

					// Gentle twinkle breathing + extra clarity during Sky View planetarium mode
					for (let i = 0; i < starMeshes.length; i++) {
						const s = starMeshes[i];
						const isRecalling = i === activeRecallStarIdx && recallAge < RECALL_DURATION;
						const baseOp = skyViewActive ? 0.92 : 0.6;
						s.mat.opacity = isRecalling
							? 1.0
							: Math.min(1, baseOp + 0.28 * Math.sin(t * 1.6 + s.phase));
						const sc = isRecalling
							? 2.25 - (recallAge / RECALL_DURATION) * 0.9
							: (skyViewActive ? 1.3 : 0.88) + 0.24 * Math.sin(t * 1.2 + s.phase);
						s.mesh.scale.setScalar(sc);
					}
					group.rotation.y = t * (skyViewActive ? 0.004 : 0.008);

					// Animate vertical starlight filament dropping from dome star to Master Core crown
					if (recallAge < RECALL_DURATION && activeRecallStarIdx >= 0 && activeRecallStarIdx < starMeshes.length) {
						recallAge += Math.min(0.05, Math.max(0, dt));
						const p = recallAge / RECALL_DURATION;
						const star = starMeshes[activeRecallStarIdx];
						group.updateMatrixWorld(true);
						star.mesh.getWorldPosition(tmpStarWorld);
						const mPos = state?.masterWorldPos as
							| { x: number; y?: number; z: number }
							| undefined;
						tmpTarget.set(mPos?.x ?? 0, (mPos?.y ?? 5.1) + 1.05, mPos?.z ?? -3.5);
						tmpDir.copy(tmpStarWorld).sub(tmpTarget);
						const len = Math.max(0.2, tmpDir.length());
						tmpMid.copy(tmpTarget).add(tmpStarWorld).multiplyScalar(0.5);

						beamMesh.visible = true;
						beamMesh.position.copy(tmpMid);
						beamMesh.scale.set(1 + (1 - p) * 0.6, len, 1 + (1 - p) * 0.6);
						beamMesh.quaternion.setFromUnitVectors(upAxis, tmpDir.normalize());
						beamMat.color.copy(star.mat.color);
						beamMat.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.72;

						flareMesh.visible = true;
						flareMesh.position.copy(tmpStarWorld);
						flareMesh.scale.setScalar(1.2 + Math.sin(p * Math.PI) * 1.6);
						flareMat.color.copy(star.mat.color);
						flareMat.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.65;
					} else {
						beamMesh.visible = false;
						flareMesh.visible = false;
						beamMat.opacity = 0;
						flareMat.opacity = 0;
					}

					// Publish live world coordinates for Sky View monospace labels
					const publish = state?.onMemoryStars as
						| ((stars: Array<{ id: string; key: string; category: string; x: number; y: number; z: number }>) => void)
						| undefined;
					if (publish && skyViewActive) {
						group.updateMatrixWorld(true);
						publish(
							starMeshes.slice(-18).map((s) => {
								s.mesh.getWorldPosition(tmpStarWorld);
								return {
									id: s.id,
									key: s.key,
									category: s.category,
									x: tmpStarWorld.x,
									y: tmpStarWorld.y,
									z: tmpStarWorld.z,
								};
							}),
						);
					}
				},
				dispose() {
					clear();
					starGeo.dispose();
					threadGeo.dispose();
					threadHaloGeo.dispose();
					beamGeo.dispose();
					beamMat.dispose();
					flareGeo.dispose();
					flareMat.dispose();
					world.remove(group);
					world.remove(beamGroup);
				},
			};
		},
	},
};

export default plugin;
