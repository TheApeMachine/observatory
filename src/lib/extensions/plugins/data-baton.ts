import type { ObservatoryPlugin } from "../types";

/**
 * Physical Data Baton Handoff & In-World Morning Reel Snapshot Billboard.
 *
 * - Launches a spinning polyhedral light-baton arcing from the delegating
 *   source to the receiving agent whenever `state.batonEvent` updates.
 * - During `▶ Morning Reel`, levitates a translucent glass snapshot billboard
 *   above the active tour stop showing the actual archived overnight PNG!
 */
const plugin: ObservatoryPlugin = {
	id: "data-baton-billboard",
	name: "Physical Data Baton & Reel Billboard",
	sceneLayer: {
		id: "data-baton-billboard",
		name: "Data Baton & Floating Snapshot",
		mount(ctx) {
			const { THREE, world, camera } = ctx;

			// 1. Spinning octahedron data baton
			const batonGeo = new THREE.OctahedronGeometry(0.18, 0);
			const batonMat = new THREE.MeshBasicMaterial({
				color: 0xfbbf24,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const baton = new THREE.Mesh(batonGeo, batonMat);
			baton.visible = false;
			world.add(baton);

			let lastBatonSeq = 0;
			let batonActive = false;
			let batonAge = 0;
			const batonDur = 0.72;
			const batonStart = new THREE.Vector3();
			const batonEnd = new THREE.Vector3();
			const batonPos = new THREE.Vector3();

			// 2. Floating glass Morning Reel Snapshot Billboard
			const boardGroup = new THREE.Group();
			boardGroup.visible = false;
			const boardGeo = new THREE.PlaneGeometry(3.2, 2.0);
			const boardMat = new THREE.MeshBasicMaterial({
				color: 0xffffff,
				transparent: true,
				opacity: 0,
				side: THREE.DoubleSide,
				depthWrite: false,
			});
			const boardMesh = new THREE.Mesh(boardGeo, boardMat);
			const borderGeo = new THREE.EdgesGeometry(boardGeo);
			const borderMat = new THREE.LineBasicMaterial({
				color: 0x34d399,
				transparent: true,
				opacity: 0,
			});
			const borderLine = new THREE.LineSegments(borderGeo, borderMat);
			boardGroup.add(boardMesh, borderLine);
			world.add(boardGroup);

			const loader = new THREE.TextureLoader();
			loader.setCrossOrigin("anonymous");
			let loadedUrl = "";
			let activeTex: InstanceType<typeof THREE.Texture> | null = null;

			return {
				tick(t, dt, state) {
					// Baton handoff
					const ev = state?.batonEvent as
						| {
								seq: number;
								from: { x: number; y: number; z: number };
								to: { x: number; y: number; z: number };
								color?: string;
						  }
						| undefined;
					if (ev && ev.seq > lastBatonSeq) {
						lastBatonSeq = ev.seq;
						batonStart.set(ev.from.x, ev.from.y, ev.from.z);
						batonEnd.set(ev.to.x, ev.to.y, ev.to.z);
						batonMat.color.set(ev.color ?? "#FBBF24");
						batonAge = 0;
						batonActive = true;
						baton.visible = true;
					}
					if (batonActive) {
						batonAge += dt;
						const k = Math.min(1, batonAge / batonDur);
						if (k >= 1) {
							batonActive = false;
							baton.visible = false;
							batonMat.opacity = 0;
						} else {
							batonPos.lerpVectors(batonStart, batonEnd, k);
							batonPos.y += Math.sin(k * Math.PI) * 2.2;
							baton.position.copy(batonPos);
							baton.rotation.set(t * 6.5, t * 8.2, 0);
							batonMat.opacity = Math.sin(k * Math.PI) * 0.95;
						}
					}

					// Morning Reel floating billboard
					const snapUrl = state?.reelSnapshotUrl as string | undefined;
					const reelPos = state?.reelWorldPos as
						| { x: number; y: number; z: number }
						| undefined;
					if (snapUrl && reelPos) {
						if (snapUrl !== loadedUrl) {
							loadedUrl = snapUrl;
							loader.load(
								snapUrl,
								(tex) => {
									tex.colorSpace = THREE.SRGBColorSpace;
									if (activeTex) activeTex.dispose();
									activeTex = tex;
									boardMat.map = tex;
									boardMat.needsUpdate = true;
								},
								undefined,
								() => {
									// ignore offline image
								},
							);
						}
						boardGroup.visible = true;
						boardGroup.position.set(reelPos.x, reelPos.y + 3.1 + Math.sin(t * 1.4) * 0.08, reelPos.z);
						boardGroup.lookAt(camera.position);
						boardMat.opacity += (0.92 - boardMat.opacity) * 0.08;
						borderMat.opacity += (0.85 - borderMat.opacity) * 0.08;
					} else {
						boardMat.opacity *= 0.88;
						borderMat.opacity *= 0.88;
						if (boardMat.opacity < 0.02) boardGroup.visible = false;
					}
				},
				dispose() {
					world.remove(baton, boardGroup);
					batonGeo.dispose();
					batonMat.dispose();
					boardGeo.dispose();
					boardMat.dispose();
					borderGeo.dispose();
					borderMat.dispose();
					activeTex?.dispose();
				},
			};
		},
	},
};

export default plugin;
