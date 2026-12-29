import type { ObservatoryPlugin } from "../types";

/**
 * Leap 3 — The "Epistemic Observatory" (Tension Maps & Hollow Pedestals).
 *
 * Visualizes structured knowledge across the 3D workshop:
 *   - Verified Claims      : crisp emerald-cyan floating nodes
 *   - Contested Claims     : glowing amber friction arcs connecting contradictions
 *   - Unknowns (Blindspots): dim wireframe hollow pedestals waiting for Pathfinder
 */
interface EpistemicClaimMeta {
	id: string;
	statement: string;
	status: "verified" | "contested" | "unknown";
	contradictsIds?: string[];
	hypothesisId?: string;
}

interface ForecastNodeMeta {
	id: string;
	question: string;
	status: "active" | "resolved" | "voided";
	probability: number;
	baseRate: number;
	independentSourceCount?: number;
}

function hash01(str: string, seed = 0): number {
	let h = seed + 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return ((h >>> 0) % 10000) / 10000;
}

const plugin: ObservatoryPlugin = {
	id: "epistemic-tension",
	name: "Epistemic Tension & Unknown Pedestals",
	sceneLayer: {
		id: "epistemic-tension",
		name: "Claim Constellations, Friction Arcs & Hollow Pedestals",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-epistemic-tension";
			world.add(group);

			const claimGeo = new THREE.DodecahedronGeometry(0.22, 0);
			const pedestalGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.65, 6, 1, true);
			const disposables: Array<{ dispose: () => void }> = [];
			const frictionLines: Array<{
				mat: InstanceType<typeof THREE.LineBasicMaterial>;
				phase: number;
			}> = [];
			let lastSig = "";

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				frictionLines.length = 0;
			};

			return {
				tick(t, _dt, state) {
					const claims = (state?.epistemicClaims as EpistemicClaimMeta[] | undefined) ?? [];
					const forecasts = ((state?.forecasts as ForecastNodeMeta[] | undefined) ?? []).filter(
						(f) => f.status === "active",
					);
					const forecastById = new Map<string, ForecastNodeMeta>();
					for (const f of forecasts) forecastById.set(f.id, f);

					const sig =
						claims
							.map((c) => `${c.id}:${c.status}:${c.hypothesisId ?? ""}:${(c.contradictsIds ?? []).join(",")}`)
							.join("|") +
						"##" +
						forecasts
							.map((f) => `${f.id}:${f.probability.toFixed(2)}:${f.baseRate.toFixed(2)}`)
							.join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						const posMap = new Map<string, InstanceType<typeof THREE.Vector3>>();
						for (let i = 0; i < claims.length; i++) {
							const c = claims[i];
							const ang = hash01(c.id, 3) * Math.PI * 2;
							const rad = 5.5 + hash01(c.id, 5) * 4.5;
							const y = c.status === "unknown" ? 0.42 : 3.2 + hash01(c.id, 7) * 2.4;
							const pos = new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
							posMap.set(c.id, pos);

							if (c.status === "unknown") {
								// Hollow wireframe pedestal visualizing an unverified blind spot
								const pMat = new THREE.MeshBasicMaterial({
									color: 0x94a3b8,
									transparent: true,
									opacity: 0.42,
									wireframe: true,
									depthWrite: false,
								});
								const ped = new THREE.Mesh(pedestalGeo, pMat);
								ped.position.copy(pos);
								group.add(ped);
								disposables.push(pMat);
							} else {
								// If linked to an active ForecastHypothesis, size & brighten by |p - baseRate|
								const linked = c.hypothesisId ? forecastById.get(c.hypothesisId) : undefined;
								const shift = linked ? Math.abs(linked.probability - linked.baseRate) : 0;
								const scale = linked ? 1 + Math.min(1.4, shift * 2.4) : 1;
								const opacity = linked ? Math.min(0.98, 0.58 + shift * 0.9) : 0.82;
								const cMat = new THREE.MeshBasicMaterial({
									color: c.status === "contested" ? 0xf59e0b : 0x34d399,
									transparent: true,
									opacity,
									blending: THREE.AdditiveBlending,
									depthWrite: false,
								});
								const mesh = new THREE.Mesh(claimGeo, cMat);
								mesh.position.copy(pos);
								mesh.scale.setScalar(scale);
								group.add(mesh);
								disposables.push(cMat);
							}
						}

						// Glowing amber friction arcs between contradicting claims
						const seen = new Set<string>();
						for (let i = 0; i < claims.length; i++) {
							const a = claims[i];
							const pa = posMap.get(a.id);
							if (!pa) continue;
							for (const bid of a.contradictsIds ?? []) {
								const key = [a.id, bid].sort().join("|");
								if (seen.has(key)) continue;
								const pb = posMap.get(bid);
								if (!pb) continue;
								seen.add(key);
								const mid = pa.clone().add(pb).multiplyScalar(0.5);
								mid.y += 1.6;
								const curve = new THREE.QuadraticBezierCurve3(pa, mid, pb);
								const pts = curve.getPoints(20);
								const geo = new THREE.BufferGeometry().setFromPoints(pts);
								const mat = new THREE.LineBasicMaterial({
									color: 0xf59e0b,
									transparent: true,
									opacity: 0.85,
									depthWrite: false,
								});
								group.add(new THREE.Line(geo, mat));
								disposables.push(geo, mat);
								frictionLines.push({ mat, phase: i * 1.3 });
							}
						}
					}

					for (const fl of frictionLines) {
						fl.mat.opacity = 0.48 + 0.42 * Math.sin(t * 3.4 + fl.phase);
					}
				},
				dispose() {
					clear();
					claimGeo.dispose();
					pedestalGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
