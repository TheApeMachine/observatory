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
	status?: string;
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

			// http-source: oscillating laser-aperture curtain inside gateway arch
			const apertureGeo = new THREE.PlaneGeometry(1.18, 1.42);
			const apertureMat = new THREE.MeshBasicMaterial({
				color: 0x22d3ee,
				transparent: true,
				opacity: 0.18,
				blending: THREE.AdditiveBlending,
				side: THREE.DoubleSide,
				depthWrite: false,
			});

			// data-transform: counter-rotating translucent glass prism rings
			const prismGeo = new THREE.TorusGeometry(0.74, 0.022, 6, 6);
			const prismMat = new THREE.MeshBasicMaterial({
				color: 0xc084fc,
				transparent: true,
				opacity: 0.56,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});

			// world-globe: 3D great-circle event arcs rising cleanly off the globe surface
			const buildGlobeEventArcs = () => {
				const arcPts: number[] = [];
				const R = 0.89;
				const pairs: Array<[number, number, number, number]> = [
					[0.5, -1.2, 0.9, 0.4],
					[-0.3, 0.2, 0.6, 2.1],
					[0.2, -2.1, -0.4, -0.6],
				];
				for (const [la1, lo1, la2, lo2] of pairs) {
					const a = new THREE.Vector3(
						Math.cos(la1) * Math.sin(lo1) * R,
						Math.sin(la1) * R,
						Math.cos(la1) * Math.cos(lo1) * R,
					);
					const b = new THREE.Vector3(
						Math.cos(la2) * Math.sin(lo2) * R,
						Math.sin(la2) * R,
						Math.cos(la2) * Math.cos(lo2) * R,
					);
					const mid = a
						.clone()
						.add(b)
						.normalize()
						.multiplyScalar(R * 1.48);
					const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
					const pts = curve.getPoints(18);
					for (let k = 0; k < pts.length - 1; k++) {
						arcPts.push(
							pts[k].x,
							pts[k].y,
							pts[k].z,
							pts[k + 1].x,
							pts[k + 1].y,
							pts[k + 1].z,
						);
					}
				}
				const g = new THREE.BufferGeometry();
				g.setAttribute("position", new THREE.Float32BufferAttribute(arcPts, 3));
				return g;
			};
			const globeArcsGeo = buildGlobeEventArcs();
			const globeArcsMat = new THREE.LineBasicMaterial({
				color: 0x38bdf8,
				transparent: true,
				opacity: 0.68,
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
					arcs?: InstanceType<typeof THREE.LineSegments>;
					wafers?: InstanceType<typeof THREE.Mesh>[];
					ringA?: InstanceType<typeof THREE.Mesh>;
					ringB?: InstanceType<typeof THREE.Mesh>;
					aperture?: InstanceType<typeof THREE.Mesh>;
					apertureMatLocal?: InstanceType<typeof THREE.MeshBasicMaterial>;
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
									const lo = 0.4 + ((ci * 0.9) % 2.2);
									const dot = new THREE.Mesh(cityGeo, cityMat);
									dot.position.set(
										Math.cos(la) * Math.sin(lo) * 0.886,
										Math.sin(la) * 0.886,
										Math.cos(la) * Math.cos(lo) * 0.886,
									);
									nightShell.add(dot);
								}
								const nowUtc = new Date();
								const utcHours =
									nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
								nightShell.rotation.y = ((utcHours - 12) / 24) * Math.PI * 2;
								const arcs = new THREE.LineSegments(globeArcsGeo, globeArcsMat);
								arcs.position.y = -0.31;
								root.add(orbA, satA, satB, nightShell, arcs);
								rig = { kind: "globe", root, satA, satB, arcs };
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
							} else if (h.specialKind === "http-source") {
								const localMat = apertureMat.clone();
								const aperture = new THREE.Mesh(apertureGeo, localMat);
								aperture.position.y = 1.05;
								root.add(aperture);
								rig = {
									kind: "http",
									root,
									aperture,
									apertureMatLocal: localMat,
								};
							} else if (h.specialKind === "data-transform") {
								const ringA = new THREE.Mesh(prismGeo, prismMat);
								const ringB = new THREE.Mesh(prismGeo, prismMat);
								ringA.rotation.x = Math.PI / 2;
								ringB.rotation.x = Math.PI / 2;
								ringA.position.y = 1.32;
								ringB.position.y = 1.62;
								ringB.scale.setScalar(0.78);
								root.add(ringA, ringB);
								rig = { kind: "transform", root, ringA, ringB };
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
							rig.satA.position.set(
								Math.cos(a1) * 1.42,
								Math.sin(a1) * 0.62,
								Math.sin(a1) * 1.42,
							);
							rig.satA.rotation.y = -a1;
							rig.satB.position.set(
								Math.cos(a2) * 1.55,
								Math.sin(a2) * -0.45,
								Math.sin(a2) * 1.55,
							);
							rig.satB.rotation.y = -a2;
							if (rig.arcs) {
								rig.arcs.rotation.y = t * 0.18;
							}
						} else if (
							rig.kind === "http" &&
							rig.aperture &&
							rig.apertureMatLocal
						) {
							rig.root.position.set(h.x, h.y, h.z);
							const isErr = h.status === "error";
							rig.apertureMatLocal.color.setHex(isErr ? 0xef4444 : 0x22d3ee);
							rig.apertureMatLocal.opacity =
								(h.active ? 0.24 : 0.1) +
								Math.sin(t * (h.active ? 5.2 : 1.8)) * 0.08;
							rig.aperture.scale.y = 0.88 + Math.sin(t * 2.6) * 0.1;
						} else if (rig.kind === "transform" && rig.ringA && rig.ringB) {
							rig.root.position.set(h.x, h.y, h.z);
							const spd = h.active ? 2.4 : 0.55;
							rig.ringA.rotation.z += dt * spd;
							rig.ringB.rotation.z -= dt * spd * 1.35;
							rig.ringB.position.y = 1.62 + Math.sin(t * 2.2) * 0.06;
						} else if (rig.kind === "store" && rig.wafers) {
							rig.root.position.set(h.x, h.y, h.z);
							const count = Math.max(
								1,
								Math.min(12, Math.ceil(Math.max(1, h.entityCount) / 4)),
							);
							for (let i = 0; i < rig.wafers.length; i++) {
								const wf = rig.wafers[i];
								wf.visible = i < count;
								if (wf.visible) {
									wf.rotation.y = t * 0.25 + i * 0.2;
									wf.position.y =
										0.85 + i * 0.14 + Math.sin(t * 1.8 + i) * 0.015;
								}
							}
						} else if (rig.kind === "llm" && rig.ringA && rig.ringB) {
							rig.root.position.set(
								h.x,
								h.y + 2.15 + Math.sin(t * 1.6) * 0.08,
								h.z,
							);
							const spd = h.active ? 3.2 : 0.75;
							rig.ringA.rotation.y += dt * spd;
							rig.ringA.rotation.x += dt * spd * 0.45;
							rig.ringB.rotation.z -= dt * spd * 1.1;
						}
					}
				},
				dispose() {
					for (const rig of nodeRigs.values()) {
						rig.apertureMatLocal?.dispose();
					}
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
					apertureGeo.dispose();
					apertureMat.dispose();
					prismGeo.dispose();
					prismMat.dispose();
					globeArcsGeo.dispose();
					globeArcsMat.dispose();
				},
			};
		},
	},
};

export default plugin;
