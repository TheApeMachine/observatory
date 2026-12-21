import type { ObservatoryPlugin } from "../types";

/**
 * "The Glass Cathedral" Architectural Frame Plugin.
 *
 * Places whisper-faint monumental observatory architecture near the horizon so
 * the floating tabletop commands physical scale:
 *   - Geodesic meridian arch dome catching faint rim light (radius 48)
 *   - Compass horizon ring with 36 precision optical degree ticks (radius 28)
 *   - Diagonal volumetric god-ray shaft slowly tracking the real local sun angle
 */
const plugin: ObservatoryPlugin = {
	id: "observatory-dome",
	name: "Glass Cathedral Dome & Compass Horizon",
	sceneLayer: {
		id: "observatory-dome",
		name: "Observatory Dome & God-Ray",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-observatory-dome";
			world.add(group);

			// 1. Delicate geodesic meridian arch dome
			const domeGeo = new THREE.WireframeGeometry(
				new THREE.SphereGeometry(48, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
			);
			const domeMat = new THREE.LineBasicMaterial({
				color: 0x3b4d70,
				transparent: true,
				opacity: 0.14,
				depthWrite: false,
			});
			const dome = new THREE.LineSegments(domeGeo, domeMat);
			dome.position.y = -2.2;
			group.add(dome);

			// 2. Compass horizon ring + 36 precision degree ticks
			const tickPts: number[] = [];
			const rInner = 27.2;
			const rOuterMinor = 28.0;
			const rOuterMajor = 29.4;
			for (let i = 0; i < 36; i++) {
				const a = (i / 36) * Math.PI * 2;
				const isMajor = i % 9 === 0;
				const rOut = isMajor ? rOuterMajor : rOuterMinor;
				tickPts.push(
					Math.cos(a) * rInner,
					-0.12,
					Math.sin(a) * rInner,
					Math.cos(a) * rOut,
					-0.12,
					Math.sin(a) * rOut,
				);
			}
			const tickGeo = new THREE.BufferGeometry();
			tickGeo.setAttribute("position", new THREE.Float32BufferAttribute(tickPts, 3));
			const tickMat = new THREE.LineBasicMaterial({
				color: 0x67a7d8,
				transparent: true,
				opacity: 0.24,
				depthWrite: false,
			});
			const ticks = new THREE.LineSegments(tickGeo, tickMat);
			group.add(ticks);

			// 3. Subtle diagonal volumetric god-ray shaft from dome skylight slit
			const rayGeo = new THREE.CylinderGeometry(3.2, 8.8, 38, 24, 1, true);
			const rayMat = new THREE.MeshBasicMaterial({
				color: 0x7db7ff,
				transparent: true,
				opacity: 0.022,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				side: THREE.DoubleSide,
			});
			const ray = new THREE.Mesh(rayGeo, rayMat);
			ray.position.set(6, 15, -4);
			ray.rotation.z = 0.28;
			ray.rotation.x = 0.14;
			group.add(ray);

			let lastCheck = -1;
			let dawnProgress = 1;
			return {
				tick(t, dt, state) {
					const isDream = Boolean(state?.dreamActive);
					const dawnActive = Boolean(state?.dawnActive);
					const density = String(state?.visualDensity ?? "balanced");
					const stock = state?.filmStock;
					if (dawnActive) {
						dawnProgress = Math.min(1, dawnProgress + dt * 0.22);
						if (dawnProgress >= 1) dawnProgress = 0.01;
					} else {
						dawnProgress = 1;
					}
					if (t - lastCheck > 8 && !dawnActive) {
						lastCheck = t;
						const now = new Date();
						const h = now.getHours() + now.getMinutes() / 60;
						const ang = ((h - 6) / 24) * Math.PI * 2;
						ray.position.set(Math.cos(ang) * 7, 15, Math.sin(ang) * 5 - 3);
						ray.rotation.z = Math.cos(ang) * 0.34;
					}
					if (dawnActive) {
						// Circadian morning god-ray sweeps gracefully across the dome
						ray.position.set(-14 + dawnProgress * 28, 15, -3);
						ray.rotation.z = 0.42 - dawnProgress * 0.84;
						rayMat.color.setHex(0xffe0a3);
						rayMat.opacity = density === "minimal" ? 0 : 0.055 * Math.sin(dawnProgress * Math.PI);
						domeMat.color.setHex(0x526b91);
						tickMat.color.setHex(0x93c5fd);
					} else if (stock === "andor") {
						rayMat.color.setHex(0xffb454);
						domeMat.color.setHex(0x6e553b);
						tickMat.color.setHex(0xf59e0b);
						rayMat.opacity = isDream ? 0.01 : density === "cinema" ? 0.04 : 0.022;
					} else if (stock === "oblivion") {
						rayMat.color.setHex(0xdceeff);
						domeMat.color.setHex(0x9cb2cc);
						tickMat.color.setHex(0x3b82f6);
						rayMat.opacity = density === "cinema" ? 0.044 : 0.026;
					} else {
						rayMat.color.setHex(0x7db7ff);
						domeMat.color.setHex(0x3b4d70);
						tickMat.color.setHex(0x67a7d8);
						rayMat.opacity = isDream ? 0.008 : density === "cinema" ? 0.036 : 0.018;
					}
					ray.visible = density !== "balanced" ? density === "cinema" || dawnActive : dawnActive || !isDream;
				},
				dispose() {
					world.remove(group);
					domeGeo.dispose();
					domeMat.dispose();
					tickGeo.dispose();
					tickMat.dispose();
					rayGeo.dispose();
					rayMat.dispose();
				},
			};
		},
	},
};

export default plugin;
