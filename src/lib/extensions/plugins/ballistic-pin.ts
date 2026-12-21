import type { ObservatoryPlugin } from "../types";

/**
 * Ballistic "Story-to-Globe" Pin Arc Plugin.
 *
 * When a user clicks `◎ PIN` on a 3D Holo Display (or pins via voice), fires a
 * glowing teal ballistic arc soaring across the tabletop from the display
 * straight into the 3D World Globe with an expanding shockwave ripple.
 */
const plugin: ObservatoryPlugin = {
	id: "ballistic-pin-arc",
	name: "Ballistic Story-to-Globe Pin Arc",
	sceneLayer: {
		id: "ballistic-pin-arc",
		name: "Pin Projectile & Shockwave",
		mount(ctx) {
			const { THREE, world } = ctx;
			const orbGeo = new THREE.SphereGeometry(0.14, 16, 16);
			const orbMat = new THREE.MeshBasicMaterial({
				color: 0x2dd4bf,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const orb = new THREE.Mesh(orbGeo, orbMat);
			orb.visible = false;

			const waveGeo = new THREE.RingGeometry(0.3, 0.44, 48);
			const waveMat = new THREE.MeshBasicMaterial({
				color: 0x5eead4,
				transparent: true,
				opacity: 0,
				side: THREE.DoubleSide,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const wave = new THREE.Mesh(waveGeo, waveMat);
			wave.rotation.x = -Math.PI / 2;
			wave.visible = false;

			world.add(orb, wave);

			let lastSeq = 0;
			let active = false;
			let age = 0;
			let waveAge = 99;
			const start = new THREE.Vector3();
			const end = new THREE.Vector3();
			const cur = new THREE.Vector3();

			return {
				tick(_t, dt, state) {
					const ev = state?.pinArcEvent as
						| {
								seq: number;
								from: { x: number; y: number; z: number };
								to: { x: number; y: number; z: number };
						  }
						| undefined;
					if (ev && ev.seq > lastSeq) {
						lastSeq = ev.seq;
						start.set(ev.from.x, ev.from.y + 1.5, ev.from.z);
						end.set(ev.to.x, ev.to.y + 1.55, ev.to.z);
						age = 0;
						active = true;
						orb.visible = true;
					}
					if (active) {
						age += dt;
						const k = Math.min(1, age / 0.55);
						cur.lerpVectors(start, end, k);
						cur.y += Math.sin(k * Math.PI) * 3.1;
						orb.position.copy(cur);
						orbMat.opacity = 1;
						if (k >= 1) {
							active = false;
							orb.visible = false;
							orbMat.opacity = 0;
							waveAge = 0;
							wave.position.set(end.x, end.y, end.z);
							wave.visible = true;
						}
					}
					if (wave.visible) {
						waveAge += dt;
						const wk = waveAge / 0.65;
						if (wk >= 1) {
							wave.visible = false;
							waveMat.opacity = 0;
						} else {
							wave.scale.setScalar(1 + wk * 4.2);
							waveMat.opacity = (1 - wk) * 0.72;
						}
					}
				},
				dispose() {
					world.remove(orb, wave);
					orbGeo.dispose();
					orbMat.dispose();
					waveGeo.dispose();
					waveMat.dispose();
				},
			};
		},
	},
};

export default plugin;
