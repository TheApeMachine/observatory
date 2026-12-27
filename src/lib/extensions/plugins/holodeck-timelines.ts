import type { ObservatoryPlugin } from "../types";

/**
 * Leap 2 — Counterfactual "Holodeck" Scenarios (Parallel Future Simulation).
 *
 * Splits the upper workspace into 3 translucent parallel Ghost Timeline lanes:
 *   - Baseline (cyan-emerald)
 *   - Optimistic (warm gold)
 *   - Warden Adversarial Stress Test (crimson-amber)
 * Scenario nodes shift green -> amber -> crimson as variables are poked.
 */
interface TimelineMeta {
	id: string;
	name: string;
	kind: "baseline" | "optimistic" | "adversarial";
	stressScore: number;
	nodes: Array<{ label: string; status: "ok" | "warn" | "crit" }>;
}

interface HolodeckState {
	active: boolean;
	timelines: TimelineMeta[];
}

const LANE_COLOR: Record<string, number> = {
	baseline: 0x38bdf8,
	optimistic: 0xfbbf24,
	adversarial: 0xf43f5e,
};

const NODE_STATUS_COLOR: Record<string, number> = {
	ok: 0x34d399,
	warn: 0xf59e0b,
	crit: 0xef4444,
};

const plugin: ObservatoryPlugin = {
	id: "holodeck-timelines",
	name: "Holodeck Counterfactual Timelines",
	sceneLayer: {
		id: "holodeck-timelines",
		name: "Parallel Ghost Simulation Lanes",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-holodeck-timelines";
			world.add(group);

			const plateGeo = new THREE.PlaneGeometry(6.4, 2.2);
			const nodeGeo = new THREE.OctahedronGeometry(0.24, 0);
			const disposables: Array<{ dispose: () => void }> = [];
			const animatedNodes: Array<{
				mesh: InstanceType<typeof THREE.Mesh>;
				status: string;
				baseY: number;
				phase: number;
			}> = [];
			let lastSig = "";

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				animatedNodes.length = 0;
			};

			return {
				tick(t, _dt, state) {
					const hd = state?.holodeck as HolodeckState | undefined;
					if (!hd || !hd.active || !hd.timelines?.length) {
						if (lastSig !== "") {
							lastSig = "";
							clear();
						}
						return;
					}
					const sig = hd.timelines
						.map(
							(tl) =>
								`${tl.id}:${tl.stressScore.toFixed(2)}:${tl.nodes.map((n) => n.status).join(",")}`,
						)
						.join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						const lanes = hd.timelines.slice(0, 3);
						for (let i = 0; i < lanes.length; i++) {
							const tl = lanes[i];
							const xOff = (i - (lanes.length - 1) / 2) * 7.4;
							const yBase = 4.6;
							const zOff = -5.4;
							const laneColor = LANE_COLOR[tl.kind] ?? 0x38bdf8;

							const pMat = new THREE.MeshBasicMaterial({
								color: laneColor,
								transparent: true,
								opacity: 0.14 + tl.stressScore * 0.14,
								side: THREE.DoubleSide,
								depthWrite: false,
							});
							const plane = new THREE.Mesh(plateGeo, pMat);
							plane.rotation.x = -Math.PI / 2;
							plane.position.set(xOff, yBase, zOff);
							group.add(plane);
							disposables.push(pMat);

							const edgesGeo = new THREE.EdgesGeometry(plateGeo);
							const edgesMat = new THREE.LineBasicMaterial({
								color: laneColor,
								transparent: true,
								opacity: 0.55,
								depthWrite: false,
							});
							const border = new THREE.LineSegments(edgesGeo, edgesMat);
							border.rotation.x = -Math.PI / 2;
							border.position.set(xOff, yBase + 0.01, zOff);
							group.add(border);
							disposables.push(edgesGeo, edgesMat);

							const nodes = tl.nodes.slice(0, 4);
							for (let j = 0; j < nodes.length; j++) {
								const n = nodes[j];
								const nx =
									xOff + (j - (nodes.length - 1) / 2) * 1.45;
								const nMat = new THREE.MeshBasicMaterial({
									color: NODE_STATUS_COLOR[n.status] ?? 0x34d399,
									transparent: true,
									opacity: 0.88,
									blending: THREE.AdditiveBlending,
									depthWrite: false,
								});
								const mesh = new THREE.Mesh(nodeGeo, nMat);
								mesh.position.set(nx, yBase + 0.55, zOff);
								group.add(mesh);
								disposables.push(nMat);
								animatedNodes.push({
									mesh,
									status: n.status,
									baseY: yBase + 0.55,
									phase: i * 1.7 + j * 0.9,
								});
							}
						}
					}

					for (const item of animatedNodes) {
						const speed = item.status === "crit" ? 4.2 : item.status === "warn" ? 2.4 : 1.1;
						item.mesh.rotation.y = t * speed + item.phase;
						item.mesh.position.y =
							item.baseY + Math.sin(t * speed + item.phase) * 0.12;
						const sc =
							item.status === "crit"
								? 1.15 + Math.sin(t * 6 + item.phase) * 0.18
								: 1.0;
						item.mesh.scale.setScalar(sc);
					}
				},
				dispose() {
					clear();
					plateGeo.dispose();
					nodeGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
