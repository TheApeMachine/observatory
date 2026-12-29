import type { ObservatoryPlugin } from "../types";

/**
 * Leap 3 + I&W 3D Probability Orrery ("Epistemic Observatory").
 *
 * Encodes live epistemic & forecasting state directly in 3D geometry:
 *   - Radial Ring = Horizon (`24-72h` inner, `1-2w` mid, `30d` outer), drifting inward as `resolvesAt` nears
 *   - Altitude    = Probability (`p`), with a ghost wireframe shell at `baseRate`, a gold tick at `marketBenchmarkP`, and a vertical tether
 *   - Physical Evidence Filaments from tabletop `sourceNodeId` plinths straight up to each hypothesis crystal
 *   - Causal Belief Arcs between `linkedForecasts` crystals (emerald = amplifies, rose-amber = inhibits)
 *   - Contradicting Claims = pulsing amber friction arcs; Unknowns = hollow wireframe pedestals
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
	horizon?: "24-72h" | "1-2w" | "30d";
	status: "active" | "resolved" | "voided";
	probability: number;
	baseRate: number;
	resolvesAt?: number;
	independentSourceCount?: number;
	marketBenchmarks?: Array<{ p: number }>;
	evidence?: Array<{ sourceNodeId?: string; direction?: string }>;
	linkedForecasts?: Array<{
		targetId: string;
		direction: "amplifies" | "inhibits";
		strength?: number;
	}>;
}

interface WorldPosRef {
	id: string;
	x: number;
	y: number;
	z: number;
}

function hash01(str: string, seed = 0): number {
	let h = seed + 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return ((h >>> 0) % 10000) / 10000;
}

function orreryRadiusForForecast(f: ForecastNodeMeta, now: number): number {
	const baseRad =
		f.horizon === "24-72h" ? 4.3 : f.horizon === "30d" ? 8.5 : 6.4;
	if (!f.resolvesAt || !Number.isFinite(f.resolvesAt)) return baseRad;
	const hoursLeft = Math.max(0, (f.resolvesAt - now) / 3_600_000);
	const horizonHours =
		f.horizon === "24-72h" ? 72 : f.horizon === "30d" ? 720 : 336;
	const urgency = 1 - Math.min(1, hoursLeft / horizonHours);
	// Drifts inward up to 1.35 units as resolvesAt approaches
	return Math.max(3.1, baseRad - urgency * 1.35);
}

const plugin: ObservatoryPlugin = {
	id: "epistemic-tension",
	name: "Epistemic Orrery, Friction Arcs & Hollow Pedestals",
	sceneLayer: {
		id: "epistemic-tension",
		name: "3D Probability Orrery, Evidence Filaments & Hollow Pedestals",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-epistemic-tension";
			world.add(group);

			const claimGeo = new THREE.DodecahedronGeometry(0.24, 0);
			const ghostGeo = new THREE.IcosahedronGeometry(0.22, 0);
			const marketTickGeo = new THREE.TorusGeometry(0.28, 0.028, 8, 24);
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
					const claims =
						(state?.epistemicClaims as EpistemicClaimMeta[] | undefined) ?? [];
					const forecasts = (
						(state?.forecasts as ForecastNodeMeta[] | undefined) ?? []
					).filter((f) => f.status === "active");
					const nodePositions =
						(state?.patinaNodes as WorldPosRef[] | undefined) ?? [];
					const nodePosById = new Map<string, InstanceType<typeof THREE.Vector3>>();
					for (const np of nodePositions) {
						nodePosById.set(np.id, new THREE.Vector3(np.x, np.y + 0.5, np.z));
					}

					const forecastById = new Map<string, ForecastNodeMeta>();
					for (const f of forecasts) forecastById.set(f.id, f);

					const referencedSourcePos = [
						...new Set(
							forecasts.flatMap((f) =>
								(f.evidence ?? [])
									.map((e) => e.sourceNodeId)
									.filter((id): id is string => Boolean(id)),
							),
						),
					]
						.sort()
						.map((id) => {
							const p = nodePosById.get(id);
							return p ? `${id}@${p.x.toFixed(1)},${p.z.toFixed(1)}` : id;
						})
						.join(",");

					const sig =
						claims
							.map(
								(c) =>
									`${c.id}:${c.status}:${c.hypothesisId ?? ""}:${(c.contradictsIds ?? []).join(",")}`,
							)
							.join("|") +
						"##" +
						forecasts
							.map(
								(f) =>
									`${f.id}:${f.horizon ?? ""}:${f.probability.toFixed(2)}:${f.baseRate.toFixed(2)}:${f.evidence?.length ?? 0}:${f.linkedForecasts?.length ?? 0}`,
							)
							.join("|") +
						`##src:${referencedSourcePos}`;

					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						const now = Date.now();
						const posMap = new Map<string, InstanceType<typeof THREE.Vector3>>();
						const forecastCrystalPos = new Map<
							string,
							InstanceType<typeof THREE.Vector3>
						>();

						// 1. Place active ForecastHypothesis crystals in the 3D Probability Orrery
						for (let i = 0; i < forecasts.length; i++) {
							const f = forecasts[i];
							const ang = hash01(f.id, 3) * Math.PI * 2;
							const rad = orreryRadiusForForecast(f, now);
							const yProb = 1.65 + f.probability * 4.35;
							const yBase = 1.65 + f.baseRate * 4.35;
							const pos = new THREE.Vector3(
								Math.cos(ang) * rad,
								yProb,
								Math.sin(ang) * rad,
							);
							const basePos = new THREE.Vector3(
								Math.cos(ang) * rad,
								yBase,
								Math.sin(ang) * rad,
							);
							forecastCrystalPos.set(f.id, pos);
							posMap.set(`fc-claim-${f.id}`, pos);

							// Faint wireframe ghost shell at baseRate altitude + vertical tether
							const gMat = new THREE.MeshBasicMaterial({
								color: 0x94a3b8,
								transparent: true,
								opacity: 0.28,
								wireframe: true,
								depthWrite: false,
							});
							const ghost = new THREE.Mesh(ghostGeo, gMat);
							ghost.position.copy(basePos);
							group.add(ghost);
							disposables.push(gMat);

							const tetherGeo = new THREE.BufferGeometry().setFromPoints([
								basePos,
								pos,
							]);
							const tetherMat = new THREE.LineBasicMaterial({
								color: f.probability >= f.baseRate ? 0x34d399 : 0xf59e0b,
								transparent: true,
								opacity: 0.52,
								depthWrite: false,
							});
							group.add(new THREE.Line(tetherGeo, tetherMat));
							disposables.push(tetherGeo, tetherMat);

							// Optional gold market benchmark ring at marketP altitude
							const latestMkt =
								f.marketBenchmarks?.[f.marketBenchmarks.length - 1];
							if (latestMkt && Number.isFinite(latestMkt.p)) {
								const yMkt = 1.65 + latestMkt.p * 4.35;
								const mMat = new THREE.MeshBasicMaterial({
									color: 0xfbbf24,
									transparent: true,
									opacity: 0.85,
									depthWrite: false,
								});
								const ring = new THREE.Mesh(marketTickGeo, mMat);
								ring.rotation.x = Math.PI / 2;
								ring.position.set(Math.cos(ang) * rad, yMkt, Math.sin(ang) * rad);
								group.add(ring);
								disposables.push(mMat);
							}

							// Physical evidence filaments from tabletop sourceNodeId plinths up to the crystal
							const seenSources = new Set<string>();
							for (const ev of f.evidence ?? []) {
								if (!ev.sourceNodeId || seenSources.has(ev.sourceNodeId)) continue;
								const srcPos = nodePosById.get(ev.sourceNodeId);
								if (!srcPos) continue;
								seenSources.add(ev.sourceNodeId);
								const mid = srcPos.clone().add(pos).multiplyScalar(0.5);
								mid.y += 0.9;
								const curve = new THREE.QuadraticBezierCurve3(srcPos, mid, pos);
								const fGeo = new THREE.BufferGeometry().setFromPoints(
									curve.getPoints(16),
								);
								const fMat = new THREE.LineBasicMaterial({
									color: ev.direction === "contradicting" ? 0xf59e0b : 0x38bdf8,
									transparent: true,
									opacity: 0.44,
									depthWrite: false,
								});
								group.add(new THREE.Line(fGeo, fMat));
								disposables.push(fGeo, fMat);
							}
						}

						// 2. Render Epistemic Claims & Hollow Wireframe Pedestals
						for (let i = 0; i < claims.length; i++) {
							const c = claims[i];
							const linked = c.hypothesisId
								? forecastById.get(c.hypothesisId)
								: undefined;
							const existingCrystal =
								c.id.startsWith("fc-claim-") && c.hypothesisId
									? forecastCrystalPos.get(c.hypothesisId)
									: undefined;

							let pos: InstanceType<typeof THREE.Vector3>;
							if (existingCrystal) {
								pos = existingCrystal;
							} else if (c.status === "unknown") {
								// Place hollow unknown pedestals along the tabletop perimeter
								const ang = hash01(c.id, 3) * Math.PI * 2;
								const rad = 5.2 + (i % 3) * 0.95;
								pos = new THREE.Vector3(
									Math.cos(ang) * rad,
									0.38,
									Math.sin(ang) * rad,
								);
							} else {
								const ang = hash01(c.id, 3) * Math.PI * 2;
								const rad = 5.5 + hash01(c.id, 5) * 4.2;
								const y = 3.2 + hash01(c.id, 7) * 2.4;
								pos = new THREE.Vector3(
									Math.cos(ang) * rad,
									y,
									Math.sin(ang) * rad,
								);
							}
							posMap.set(c.id, pos);

							if (c.status === "unknown") {
								const pMat = new THREE.MeshBasicMaterial({
									color: 0x94a3b8,
									transparent: true,
									opacity: 0.48,
									wireframe: true,
									depthWrite: false,
								});
								const ped = new THREE.Mesh(pedestalGeo, pMat);
								ped.position.copy(pos);
								group.add(ped);
								disposables.push(pMat);
							} else {
								const shift = linked
									? Math.abs(linked.probability - linked.baseRate)
									: 0;
								const scale = linked ? 1 + Math.min(1.4, shift * 2.4) : 1;
								const opacity = linked
									? Math.min(0.98, 0.62 + shift * 0.9)
									: 0.82;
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

						// 3. Cross-hypothesis Causal Web energy arcs
						for (let i = 0; i < forecasts.length; i++) {
							const f = forecasts[i];
							const pa = forecastCrystalPos.get(f.id);
							if (!pa) continue;
							for (const link of f.linkedForecasts ?? []) {
								const pb = forecastCrystalPos.get(link.targetId);
								if (!pb) continue;
								const mid = pa.clone().add(pb).multiplyScalar(0.5);
								mid.y += 1.1;
								const curve = new THREE.QuadraticBezierCurve3(pa, mid, pb);
								const geo = new THREE.BufferGeometry().setFromPoints(
									curve.getPoints(18),
								);
								const mat = new THREE.LineBasicMaterial({
									color: link.direction === "inhibits" ? 0xf43f5e : 0x34d399,
									transparent: true,
									opacity: 0.55,
									depthWrite: false,
								});
								group.add(new THREE.Line(geo, mat));
								disposables.push(geo, mat);
								frictionLines.push({ mat, phase: i * 1.9 + 0.4 });
							}
						}

						// 4. Glowing amber friction arcs between contradicting claims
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
						fl.mat.opacity = 0.45 + 0.42 * Math.sin(t * 3.2 + fl.phase);
					}
				},
				dispose() {
					clear();
					claimGeo.dispose();
					ghostGeo.dispose();
					marketTickGeo.dispose();
					pedestalGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
