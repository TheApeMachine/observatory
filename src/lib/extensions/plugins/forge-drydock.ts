import type { ObservatoryPlugin } from "../types";

/**
 * Forge Drydock & 4 Physical Verification Irises Extension.
 *
 * When a Forge coding mission is active (`state.forgeMission`), raises four
 * concentric glowing verification iris rings (`static`, `tests`, `shadow`,
 * `canary`) and orbiting diff ribbons around the Forge 3D workstation.
 */
const STAGES = ["static", "tests", "shadow", "canary"] as const;

const plugin: ObservatoryPlugin = {
	id: "forge-drydock",
	name: "Forge Drydock & Verification Irises",
	sceneLayer: {
		id: "forge-drydock",
		name: "Holographic Drydock Lattice",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-forge-drydock";
			group.visible = false;
			world.add(group);

			const irisRings = STAGES.map((stage, i) => {
				const r = 1.68 + i * 0.22;
				const geo = new THREE.TorusGeometry(r, 0.024, 8, 64);
				const mat = new THREE.MeshBasicMaterial({
					color: 0xf43f5e,
					transparent: true,
					opacity: 0.4,
					blending: THREE.AdditiveBlending,
					depthWrite: false,
				});
				const mesh = new THREE.Mesh(geo, mat);
				mesh.rotation.x = Math.PI / 2;
				mesh.position.y = 0.25 + i * 0.55;
				group.add(mesh);
				return { stage, geo, mat, mesh };
			});

			// Orbiting code-diff ribbon bars (abstract emerald `+` / coral `-` ticks)
			const ribbonGroup = new THREE.Group();
			group.add(ribbonGroup);
			const barGeo = new THREE.BoxGeometry(0.16, 0.035, 0.035);
			const barMats: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
			for (let i = 0; i < 12; i++) {
				const isAdd = i % 3 !== 0;
				const mat = new THREE.MeshBasicMaterial({
					color: isAdd ? 0x34d399 : 0xfb7185,
					transparent: true,
					opacity: 0.65,
					blending: THREE.AdditiveBlending,
					depthWrite: false,
				});
				barMats.push(mat);
				const bar = new THREE.Mesh(barGeo, mat);
				const ang = (i / 12) * Math.PI * 2;
				bar.position.set(Math.cos(ang) * 2.25, 0.9 + (i % 4) * 0.32, Math.sin(ang) * 2.25);
				bar.rotation.y = -ang;
				ribbonGroup.add(bar);
			}

			const passedCol = new THREE.Color(0x34d399);
			const runningCol = new THREE.Color(0xfbbf24);
			const failedCol = new THREE.Color(0xef4444);
			const idleCol = new THREE.Color(0xf43f5e);

			return {
				tick(t, _dt, state) {
					const pos = state?.forgeWorldPos as
						| { x: number; y: number; z: number }
						| undefined;
					const mission = state?.forgeMission as
						| { phase?: string; stages?: Record<string, string> }
						| undefined;
					const active =
						Boolean(pos) &&
						Boolean(mission) &&
						(mission?.phase === "queued" ||
							mission?.phase === "coding" ||
							mission?.phase === "verifying" ||
							mission?.phase === "awaiting_canary");

					group.visible = active;
					if (!active || !pos || !mission) return;

					group.position.set(pos.x, pos.y, pos.z);
					ribbonGroup.rotation.y = t * 0.85;

					for (let i = 0; i < irisRings.length; i++) {
						const ring = irisRings[i];
						const st = mission.stages?.[ring.stage] ?? "pending";
						const targetCol =
							st === "passed"
								? passedCol
								: st === "running"
									? runningCol
									: st === "failed" || st === "rolled_back"
										? failedCol
										: idleCol;
						ring.mat.color.lerp(targetCol, 0.12);
						ring.mat.opacity =
							st === "running"
								? 0.65 + 0.25 * Math.sin(t * 7.0)
								: st === "passed"
									? 0.72
									: 0.28;
						ring.mesh.position.y =
							0.25 + i * 0.55 + (st === "running" ? Math.sin(t * 4.0) * 0.08 : 0);
					}
				},
				dispose() {
					world.remove(group);
					for (const r of irisRings) {
						r.geo.dispose();
						r.mat.dispose();
					}
					barGeo.dispose();
					for (const m of barMats) m.dispose();
				},
			};
		},
	},
};

export default plugin;
