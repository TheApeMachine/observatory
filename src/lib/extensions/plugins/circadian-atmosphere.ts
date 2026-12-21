import type { ObservatoryPlugin } from "../types";

/**
 * Circadian Lighting & Dream Mode "Night Shift" Extension.
 *
 * - Gently shifts a secondary key directional light across the real local clock
 *   (crisp morning -> warm golden hour -> deep obsidian night).
 * - When `state.mood === "dream"` (Night Shift), shines a warm tungsten 2 AM
 *   task-lamp cone down onto the active Forge workstation.
 */
const plugin: ObservatoryPlugin = {
	id: "circadian-atmosphere",
	name: "Circadian Lighting & Night Shift",
	sceneLayer: {
		id: "circadian-atmosphere",
		name: "Circadian Solar Arc & Dream Task Lamp",
		mount(ctx) {
			const { THREE, world, scene } = ctx;

			const solarKey = new THREE.DirectionalLight(0xcbe4ff, 0.35);
			solarKey.position.set(12, 16, 8);
			scene.add(solarKey);

			const lampSpot = new THREE.SpotLight(0xffb454, 0, 14, Math.PI * 0.28, 0.85, 1.5);
			lampSpot.position.set(0, 6.2, 0);
			lampSpot.target.position.set(0, 0, 0);
			world.add(lampSpot, lampSpot.target);

			const coneGeo = new THREE.ConeGeometry(2.1, 5.4, 32, 1, true);
			const coneMat = new THREE.MeshBasicMaterial({
				color: 0xffb454,
				transparent: true,
				opacity: 0,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				side: THREE.DoubleSide,
			});
			const coneMesh = new THREE.Mesh(coneGeo, coneMat);
			coneMesh.position.set(0, 2.7, 0);
			world.add(coneMesh);

			const morningCol = new THREE.Color(0xcbe4ff);
			const goldenCol = new THREE.Color(0xffb074);
			const nightCol = new THREE.Color(0x5b7cfa);
			let lastHourUpdate = -1;

			// Concentric acoustic ripple rings expanding across the tabletop as Master Core speaks
			const ripples: Array<{ mesh: InstanceType<typeof THREE.Mesh>; mat: InstanceType<typeof THREE.MeshBasicMaterial>; age: number; active: boolean }> = [];
			const rippleGeo = new THREE.RingGeometry(0.65, 0.78, 64);
			for (let i = 0; i < 3; i++) {
				const rMat = new THREE.MeshBasicMaterial({
					color: 0x38bdf8,
					transparent: true,
					opacity: 0,
					side: THREE.DoubleSide,
					blending: THREE.AdditiveBlending,
					depthWrite: false,
				});
				const rMesh = new THREE.Mesh(rippleGeo, rMat);
				rMesh.rotation.x = -Math.PI / 2;
				rMesh.position.y = 0.025;
				world.add(rMesh);
				ripples.push({ mesh: rMesh, mat: rMat, age: 10, active: false });
			}
			let lastRippleSpawn = 0;

			return {
				tick(t, dt, state) {
					// Update solar arc gently once per 10 seconds of wall time
					if (t - lastHourUpdate > 10) {
						lastHourUpdate = t;
						const now = new Date();
						const h = now.getHours() + now.getMinutes() / 60;
						const angle = ((h - 6) / 24) * Math.PI * 2;
						solarKey.position.set(
							Math.cos(angle) * 18,
							8 + Math.max(0, Math.sin(angle)) * 12,
							Math.sin(angle) * 14,
						);
						if (h >= 6 && h < 11) {
							solarKey.color.copy(morningCol);
							solarKey.intensity = 0.42;
						} else if (h >= 16 && h < 20) {
							solarKey.color.copy(goldenCol);
							solarKey.intensity = 0.46;
						} else if (h >= 20 || h < 6) {
							solarKey.color.copy(nightCol);
							solarKey.intensity = 0.16;
						} else {
							solarKey.color.setHex(0xeef4ff);
							solarKey.intensity = 0.36;
						}
					}

					const isDream = Boolean(state?.dreamActive) && !Boolean(state?.dawnActive);
					const density = String(state?.visualDensity ?? "balanced");
					const forgePos = state?.forgeWorldPos as
						| { x: number; y: number; z: number }
						| undefined;
					if (isDream && forgePos) {
						lampSpot.position.set(forgePos.x, 6.2, forgePos.z);
						lampSpot.target.position.set(forgePos.x, 0, forgePos.z);
						coneMesh.position.set(forgePos.x, 2.7, forgePos.z);
						lampSpot.intensity += (3.6 - lampSpot.intensity) * 0.06;
						coneMat.opacity += (0.085 - coneMat.opacity) * 0.06;
					} else {
						lampSpot.intensity *= 0.9;
						coneMat.opacity *= 0.88;
					}

					// Master Core acoustic ripples across the reflective deck (suppressed in minimal mode)
					const allowRipples = density === "cinema";
					const lipsRms = allowRipples ? Number(state?.lipsRms ?? 0) : 0;
					const mPos = state?.masterWorldPos as { x: number; z: number } | undefined;
					if (mPos && lipsRms > 0.1 && t - lastRippleSpawn > 0.42) {
						const slot = ripples.find((r) => !r.active);
						if (slot) {
							lastRippleSpawn = t;
							slot.active = true;
							slot.age = 0;
							slot.mesh.position.set(mPos.x, 0.025, mPos.z);
							slot.mesh.scale.setScalar(1);
						}
					}
					const stepDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
					for (const r of ripples) {
						if (!r.active) continue;
						r.age += stepDt;
						const p = r.age / 1.45;
						if (p >= 1) {
							r.active = false;
							r.mat.opacity = 0;
						} else {
							r.mesh.scale.setScalar(1 + p * 6.5);
							r.mat.opacity = (1 - p) * 0.28;
						}
					}
				},
				dispose() {
					scene.remove(solarKey);
					world.remove(lampSpot, lampSpot.target, coneMesh);
					coneGeo.dispose();
					coneMat.dispose();
					rippleGeo.dispose();
					for (const r of ripples) {
						world.remove(r.mesh);
						r.mat.dispose();
					}
				},
			};
		},
	},
};

export default plugin;
