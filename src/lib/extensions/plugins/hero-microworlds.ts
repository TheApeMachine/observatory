import type { ObservatoryPlugin } from "../types";

/**
 * Diegetic Micro-Worlds Inside Hero Nodes (Zero-Chart System Telemetry).
 *
 * - 3D World Globe: 2 tiny orbiting telemetry satellites tracing tilted rings.
 * - Dataset Store (`data-store`): Growing crystalline translucent glass wafers
 *   stacked above the plinth proportional to live `entityCount`.
 * - AI Model (`local-llm-provider`): Hovering multi-ring Token Supercollider
 *   Core whose rotation speed scales live with streaming activity.
 */
interface HeroNodeMeta {
	id: string;
	specialKind?: string;
	x: number;
	y: number;
	z: number;
	entityCount: number;
	active: boolean;
}

const plugin: ObservatoryPlugin = {
	id: "hero-microworlds",
	name: "Diegetic Hero Micro-Worlds",
	sceneLayer: {
		id: "hero-microworlds",
		name: "Satellites, Data Strata & Token Core",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-hero-microworlds";
			world.add(group);

			// Shared reusable geometries
			const satGeo = new THREE.BoxGeometry(0.11, 0.05, 0.22);
			const satMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
			const orbitGeo = new THREE.TorusGeometry(1.42, 0.008, 6, 48);
			const orbitMat = new THREE.MeshBasicMaterial({
				color: 0x38bdf8,
				transparent: true,
				opacity: 0.24,
				depthWrite: false,
			});
			// Real-time UTC solar terminator night-hemisphere shell hugging Earth (GLOBE_RADIUS = 0.86)
			const termGeo = new THREE.SphereGeometry(0.878, 24, 16, 0, Math.PI);
			const termMat = new THREE.MeshBasicMaterial({
				color: 0x050a18,
				transparent: true,
				opacity: 0.46,
				depthWrite: false,
			});
			const cityGeo = new THREE.SphereGeometry(0.022, 6, 6);
			const cityMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

			const waferGeo = new THREE.CylinderGeometry(0.68, 0.72, 0.055, 6);
			const waferMat = new THREE.MeshBasicMaterial({
				color: 0xfbbf24,
				transparent: true,
				opacity: 0.26,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});

			const coreRingGeo = new THREE.TorusGeometry(0.62, 0.018, 8, 48);
			const coreRingMat = new THREE.MeshBasicMaterial({
				color: 0xa78bfa,
				transparent: true,
				opacity: 0.65,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});

			const nodeRigs = new Map<
				string,
				{
					kind: string;
					root: InstanceType<typeof THREE.Group>;
					satA?: InstanceType<typeof THREE.Mesh>;
					satB?: InstanceType<typeof THREE.Mesh>;
					wafers?: InstanceType<typeof THREE.Mesh>[];
					ringA?: InstanceType<typeof THREE.Mesh>;
					ringB?: InstanceType<typeof THREE.Mesh>;
				}
			>();

			return {
				tick(t, dt, state) {
					const heroes = (state?.heroNodes as HeroNodeMeta[] | undefined) ?? [];
					const liveIds = new Set(heroes.map((h) => h.id));

					for (const [id, rig] of nodeRigs) {
						if (!liveIds.has(id)) {
							group.remove(rig.root);
							nodeRigs.delete(id);
						}
					}

					for (const h of heroes) {
						let rig = nodeRigs.get(h.id);
						if (!rig) {
							const root = new THREE.Group();
							if (h.specialKind === "world-globe") {
								const orbA = new THREE.Mesh(orbitGeo, orbitMat);
								orbA.rotation.set(0.45, 0.3, 0);
								const satA = new THREE.Mesh(satGeo, satMat);
								const satB = new THREE.Mesh(satGeo, satMat);
								const nightShell = new THREE.Mesh(termGeo, termMat);
								// Align tightly to globe-node-builder GLOBE_CENTER_Y (1.24) vs rig.root (1.55)
								nightShell.position.y = -0.31;
								// Scatter subtle warm-amber city-light clusters on night hemisphere surface
								for (let ci = 0; ci < 9; ci++) {
									const la = (ci / 9) * Math.PI * 0.7 - 0.5;
									const lo = 0.4 + (ci * 0.9) % 2.2;
									const dot = new THREE.Mesh(cityGeo, cityMat);
									dot.position.set(
										Math.cos(la) * Math.sin(lo) * 0.886,
										Math.sin(la) * 0.886,
										Math.cos(la) * Math.cos(lo) * 0.886,
									);
									nightShell.add(dot);
								}
								const nowUtc = new Date();
								const utcHours = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
								nightShell.rotation.y = ((utcHours - 12) / 24) * Math.PI * 2;
								root.add(orbA, satA, satB, nightShell);
								rig = { kind: "globe", root, satA, satB };
							} else if (h.specialKind === "data-store") {
								const wafers: InstanceType<typeof THREE.Mesh>[] = [];
								for (let i = 0; i < 12; i++) {
									const w = new THREE.Mesh(waferGeo, waferMat);
									w.position.y = 0.9 + i * 0.14;
									w.visible = false;
									root.add(w);
									wafers.push(w);
								}
								rig = { kind: "store", root, wafers };
							} else if (h.specialKind === "local-llm-provider") {
								const ringA = new THREE.Mesh(coreRingGeo, coreRingMat);
								const ringB = new THREE.Mesh(coreRingGeo, coreRingMat);
								ringB.rotation.x = Math.PI / 2;
								ringB.scale.setScalar(0.78);
								root.add(ringA, ringB);
								rig = { kind: "llm", root, ringA, ringB };
							} else {
								continue;
							}
							group.add(root);
							nodeRigs.set(h.id, rig);
						}

						if (rig.kind === "globe" && rig.satA && rig.satB) {
							rig.root.position.set(h.x, h.y + 1.55, h.z);
							const a1 = t * 0.85;
							const a2 = t * -0.58 + 2.1;
							rig.satA.position.set(Math.cos(a1) * 1.42, Math.sin(a1) * 0.62, Math.sin(a1) * 1.42);
							rig.satA.rotation.y = -a1;
							rig.satB.position.set(Math.cos(a2) * 1.55, Math.sin(a2) * -0.45, Math.sin(a2) * 1.55);
							rig.satB.rotation.y = -a2;
						} else if (rig.kind === "store" && rig.wafers) {
							rig.root.position.set(h.x, h.y, h.z);
							const count = Math.max(1, Math.min(12, Math.ceil(Math.max(1, h.entityCount) / 4)));
							for (let i = 0; i < rig.wafers.length; i++) {
								const wf = rig.wafers[i];
								wf.visible = i < count;
								if (wf.visible) {
									wf.rotation.y = t * 0.25 + i * 0.2;
									wf.position.y = 0.85 + i * 0.14 + Math.sin(t * 1.8 + i) * 0.015;
								}
							}
						} else if (rig.kind === "llm" && rig.ringA && rig.ringB) {
							rig.root.position.set(h.x, h.y + 2.15 + Math.sin(t * 1.6) * 0.08, h.z);
							const spd = h.active ? 3.2 : 0.75;
							rig.ringA.rotation.y += dt * spd;
							rig.ringA.rotation.x += dt * spd * 0.45;
							rig.ringB.rotation.z -= dt * spd * 1.1;
						}
					}
				},
				dispose() {
					world.remove(group);
					nodeRigs.clear();
					satGeo.dispose();
					satMat.dispose();
					orbitGeo.dispose();
					orbitMat.dispose();
					termGeo.dispose();
					termMat.dispose();
					cityGeo.dispose();
					cityMat.dispose();
					waferGeo.dispose();
					waferMat.dispose();
					coreRingGeo.dispose();
					coreRingMat.dispose();
				},
			};
		},
	},
};

export default plugin;
