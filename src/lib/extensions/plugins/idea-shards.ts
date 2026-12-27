import type { ObservatoryPlugin } from "../types";

/**
 * Pillar 1 — Conversational Crystallization ("Idea Shards").
 *
 * Floating translucent crystals orbiting Master Core's Thought Tree:
 *  - Vapor  : soft violet-blue translucent octahedrons from casual brainstorming
 *  - Liquid : thickened cyan-emerald prisms with an orbiting evidence halo
 *  - Solid  : golden-white crystallized monolith flash when committed to the board
 */
interface IdeaShardMeta {
	id: string;
	title: string;
	stage: "vapor" | "liquid" | "solid";
	confidence?: number;
}

const STAGE_STYLE: Record<
	"vapor" | "liquid" | "solid",
	{ color: number; opacity: number; scale: number; ring: boolean }
> = {
	vapor: { color: 0xa78bfa, opacity: 0.44, scale: 0.24, ring: false },
	liquid: { color: 0x22d3ee, opacity: 0.78, scale: 0.36, ring: true },
	solid: { color: 0xfde68a, opacity: 0.94, scale: 0.46, ring: true },
};

const plugin: ObservatoryPlugin = {
	id: "idea-shards",
	name: "Conversational Idea Shards",
	sceneLayer: {
		id: "idea-shards",
		name: "Vapor / Liquid / Solid Idea Shards",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-idea-shards";
			world.add(group);

			const crystalGeo = new THREE.OctahedronGeometry(1, 0);
			const ringGeo = new THREE.TorusGeometry(1.45, 0.06, 8, 28);

			const disposables: Array<{ dispose: () => void }> = [];
			const items: Array<{
				id: string;
				stage: "vapor" | "liquid" | "solid";
				holder: InstanceType<typeof THREE.Group>;
				crystal: InstanceType<typeof THREE.Mesh>;
				ring?: InstanceType<typeof THREE.Mesh>;
				mat: InstanceType<typeof THREE.MeshBasicMaterial>;
				phase: number;
			}> = [];
			let lastSig = "";

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				items.length = 0;
			};

			return {
				tick(t, _dt, state) {
					const shards = (state?.ideaShards as IdeaShardMeta[] | undefined) ?? [];
					const active = shards.filter((s) => s.stage !== "solid").slice(-10);
					const sig = active.map((s) => `${s.id}:${s.stage}`).join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						for (let i = 0; i < active.length; i++) {
							const s = active[i];
							const st = STAGE_STYLE[s.stage] ?? STAGE_STYLE.vapor;
							const holder = new THREE.Group();
							const mat = new THREE.MeshBasicMaterial({
								color: st.color,
								transparent: true,
								opacity: st.opacity,
								blending: THREE.AdditiveBlending,
								depthWrite: false,
								wireframe: s.stage === "vapor",
							});
							const crystal = new THREE.Mesh(crystalGeo, mat);
							crystal.scale.set(st.scale * 0.72, st.scale * 1.28, st.scale * 0.72);
							holder.add(crystal);
							disposables.push(mat);

							let ring: InstanceType<typeof THREE.Mesh> | undefined;
							if (st.ring) {
								const rMat = new THREE.MeshBasicMaterial({
									color: 0x67e8f9,
									transparent: true,
									opacity: 0.52,
									blending: THREE.AdditiveBlending,
									depthWrite: false,
								});
								ring = new THREE.Mesh(ringGeo, rMat);
								ring.scale.setScalar(st.scale * 0.9);
								ring.rotation.x = Math.PI * 0.42;
								holder.add(ring);
								disposables.push(rMat);
							}

							group.add(holder);
							items.push({
								id: s.id,
								stage: s.stage,
								holder,
								crystal,
								ring,
								mat,
								phase: (i / Math.max(1, active.length)) * Math.PI * 2,
							});
						}
					}

					const mPos = state?.masterWorldPos as
						| { x: number; y?: number; z: number }
						| undefined;
					const cx = mPos?.x ?? 0;
					const cy = (mPos?.y ?? 5.1) + 0.35;
					const cz = mPos?.z ?? -3.5;

					for (let i = 0; i < items.length; i++) {
						const it = items[i];
						const radius = it.stage === "liquid" ? 2.55 : 2.05;
						const speed = it.stage === "liquid" ? 0.24 : 0.34;
						const angle = it.phase + t * speed;
						it.holder.position.set(
							cx + Math.cos(angle) * radius,
							cy + Math.sin(t * 1.4 + it.phase) * 0.26 + (it.stage === "liquid" ? 0.3 : 0.65),
							cz + Math.sin(angle) * radius,
						);
						it.crystal.rotation.y = t * 0.9 + it.phase;
						it.crystal.rotation.z = Math.sin(t * 0.7 + it.phase) * 0.18;
						if (it.ring) {
							it.ring.rotation.z = -t * 1.2 + it.phase;
						}
					}
				},
				dispose() {
					clear();
					crystalGeo.dispose();
					ringGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
