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

			// 1. Expansive architectural Glass Cathedral ribs (radius 56, zero triangulated cage diagonals)
			const R = 56;
			const ribPts: number[] = [];
			const MERIDIANS = 8;
			const SEGMENTS = 40;
			const minPhi = 0.24; // open zenith oculus
			const maxPhi = Math.PI * 0.51;
			for (let m = 0; m < MERIDIANS; m++) {
				const theta = (m / MERIDIANS) * Math.PI * 2 + Math.PI / 8;
				const cosT = Math.cos(theta);
				const sinT = Math.sin(theta);
				for (let s = 0; s < SEGMENTS; s++) {
					const p0 = minPhi + (s / SEGMENTS) * (maxPhi - minPhi);
					const p1 = minPhi + ((s + 1) / SEGMENTS) * (maxPhi - minPhi);
					ribPts.push(
						R * Math.sin(p0) * cosT,
						R * Math.cos(p0) - 2.4,
						R * Math.sin(p0) * sinT,
						R * Math.sin(p1) * cosT,
						R * Math.cos(p1) - 2.4,
						R * Math.sin(p1) * sinT,
					);
				}
			}
			const domeGeo = new THREE.BufferGeometry();
			domeGeo.setAttribute(
				"position",
				new THREE.Float32BufferAttribute(ribPts, 3),
			);
			const domeMat = new THREE.LineBasicMaterial({
				color: 0x7dd3fc,
				transparent: true,
				opacity: 0.14,
				blending: THREE.AdditiveBlending,
				fog: false,
				depthWrite: false,
			});
			const dome = new THREE.LineSegments(domeGeo, domeMat);
			group.add(dome);

			// 1b. Precision zenith oculus + upper gallery latitude ring (expansive, airy framing)
			const oculusRadius = R * Math.sin(minPhi);
			const oculusY = R * Math.cos(minPhi) - 2.4;
			const oculusGeo = new THREE.TorusGeometry(oculusRadius, 0.06, 8, 72);
			const oculusMat = new THREE.MeshBasicMaterial({
				color: 0x93c5fd,
				transparent: true,
				opacity: 0.18,
				blending: THREE.AdditiveBlending,
				fog: false,
				depthWrite: false,
			});
			const oculus = new THREE.Mesh(oculusGeo, oculusMat);
			oculus.rotation.x = Math.PI / 2;
			oculus.position.y = oculusY;
			group.add(oculus);

			const crownPhi = Math.PI * 0.36;
			const crownGeo = new THREE.TorusGeometry(
				R * Math.sin(crownPhi),
				0.045,
				8,
				96,
			);
			const crownMat = new THREE.MeshBasicMaterial({
				color: 0x67a7d8,
				transparent: true,
				opacity: 0.13,
				blending: THREE.AdditiveBlending,
				fog: false,
				depthWrite: false,
			});
			const crown = new THREE.Mesh(crownGeo, crownMat);
			crown.rotation.x = Math.PI / 2;
			crown.position.y = R * Math.cos(crownPhi) - 2.4;
			group.add(crown);

			// 2. Precision optical compass horizon ticks (wide, open perimeter)
			const tickPts: number[] = [];
			const rInner = 29.0;
			const rOuterMinor = 29.8;
			const rOuterMajor = 31.4;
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
			tickGeo.setAttribute(
				"position",
				new THREE.Float32BufferAttribute(tickPts, 3),
			);
			const tickMat = new THREE.LineBasicMaterial({
				color: 0x7dd3fc,
				transparent: true,
				opacity: 0.24,
				blending: THREE.AdditiveBlending,
				fog: false,
				depthWrite: false,
			});
			const ticks = new THREE.LineSegments(tickGeo, tickMat);
			group.add(ticks);

			// 3. Whisper-soft atmospheric skylight shaft (only in cinema/dawn, no harsh cylinder)
			const rayGeo = new THREE.CylinderGeometry(5.5, 13.5, 48, 32, 1, true);
			const rayMat = new THREE.MeshBasicMaterial({
				color: 0x7db7ff,
				transparent: true,
				opacity: 0.012,
				fog: false,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				side: THREE.DoubleSide,
			});
			const ray = new THREE.Mesh(rayGeo, rayMat);
			ray.position.set(10, 20, -8);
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
						ray.position.set(Math.cos(ang) * 11, 20, Math.sin(ang) * 8 - 6);
						ray.rotation.z = Math.cos(ang) * 0.32;
					}
					const domeOp = density === "cinema" ? 0.18 : 0.13;
					if (dawnActive) {
						ray.position.set(-16 + dawnProgress * 32, 20, -6);
						ray.rotation.z = 0.42 - dawnProgress * 0.84;
						rayMat.color.setHex(0xffe0a3);
						rayMat.opacity =
							density === "minimal"
								? 0
								: 0.032 * Math.sin(dawnProgress * Math.PI);
						domeMat.color.setHex(0xfde68a);
						domeMat.opacity = domeOp;
						oculusMat.color.setHex(0xfef08a);
						crownMat.color.setHex(0xfbbf24);
						tickMat.color.setHex(0xfde68a);
					} else if (stock === "andor") {
						rayMat.color.setHex(0xffb454);
						domeMat.color.setHex(0xd97706);
						domeMat.opacity = domeOp * 0.9;
						oculusMat.color.setHex(0xfbbf24);
						crownMat.color.setHex(0xd97706);
						tickMat.color.setHex(0xf59e0b);
						rayMat.opacity = isDream
							? 0.008
							: density === "cinema"
								? 0.02
								: 0.012;
					} else if (stock === "oblivion") {
						rayMat.color.setHex(0xdceeff);
						domeMat.color.setHex(0xbae6fd);
						domeMat.opacity = domeOp;
						oculusMat.color.setHex(0xe0f2fe);
						crownMat.color.setHex(0x93c5fd);
						tickMat.color.setHex(0x7dd3fc);
						rayMat.opacity = density === "cinema" ? 0.022 : 0.013;
					} else {
						rayMat.color.setHex(0x7db7ff);
						domeMat.color.setHex(0x7dd3fc);
						domeMat.opacity = domeOp;
						oculusMat.color.setHex(0x93c5fd);
						crownMat.color.setHex(0x67a7d8);
						tickMat.color.setHex(0x7dd3fc);
						rayMat.opacity = isDream
							? 0.006
							: density === "cinema"
								? 0.018
								: 0.011;
					}
					ray.visible = density === "cinema" || dawnActive;
				},
				dispose() {
					world.remove(group);
					domeGeo.dispose();
					domeMat.dispose();
					oculusGeo.dispose();
					oculusMat.dispose();
					crownGeo.dispose();
					crownMat.dispose();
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
