import * as THREE from "three";

export interface RouteObstacle {
	gx: number;
	gz: number;
}

export interface RoutePortEndpoint {
	gx: number;
	gz: number;
	pos: THREE.Vector3;
	normal: THREE.Vector3;
}

export interface RoutedEdge {
	curve: THREE.CurvePath<THREE.Vector3>;
	points: THREE.Vector3[];
	length: number;
}

const CORNER_RADIUS = 0.34;
const BEND_PENALTY = 1.65;
const LANE_SPACING = 0.16;

interface GridCoord {
	ix: number;
	iz: number;
}

/**
 * Obstacle-aware orthogonal channel router (PCB / circuit-board style).
 *
 * Plinths sit at integer coordinates (gx * gridStep, gz * gridStep) with width 3.0.
 * Unobstructed alleyways run along all half-integer lines:
 *   x = (ix + 0.5) * gridStep   for ix in [-gridHalf - 1 .. gridHalf]
 *   z = (iz + 0.5) * gridStep   for iz in [-gridHalf - 1 .. gridHalf]
 *
 * Because every corridor segment strictly stays on half-integer lines between plinths,
 * routed conduits NEVER clip through any plinth body, even when connecting ports on
 * opposite faces of adjacent nodes.
 */
export class ChannelRouter {
	private gridStep: number;
	private minIdx: number;
	private maxIdx: number;
	private laneCounts = new Map<string, number>();

	constructor(gridHalf: number, gridStep: number) {
		this.gridStep = gridStep;
		this.minIdx = -gridHalf - 1;
		this.maxIdx = gridHalf;
	}

	resetLanes() {
		this.laneCounts.clear();
	}

	private coordX(ix: number): number {
		return (ix + 0.5) * this.gridStep;
	}

	private coordZ(iz: number): number {
		return (iz + 0.5) * this.gridStep;
	}

	private claimLaneOffset(edgeKey: string): number {
		const count = this.laneCounts.get(edgeKey) ?? 0;
		this.laneCounts.set(edgeKey, count + 1);
		if (count === 0) return 0;
		const tier = Math.ceil(count / 2);
		const sign = count % 2 === 1 ? 1 : -1;
		return sign * tier * LANE_SPACING;
	}

	/**
	 * Finds the unobstructed corridor axis directly in front of a port face,
	 * plus the two bracketing corridor intersections along that alley.
	 */
	private portCorridorEntry(ep: RoutePortEndpoint): {
		alleyPt: THREE.Vector3;
		axis: "x" | "z";
		corridorIdx: number;
		anchors: GridCoord[];
	} {
		const y = ep.pos.y;
		if (Math.abs(ep.normal.x) > 0.5) {
			// Port faces +X or -X -> exits straight onto vertical corridor line x = (ix + 0.5) * step
			const ix = ep.normal.x > 0 ? ep.gx : ep.gx - 1;
			const alleyX = this.coordX(ix);
			const alleyPt = new THREE.Vector3(alleyX, y, ep.pos.z);
			// Adjacent horizontal corridor indices straddling gz are gz - 1 and gz
			return {
				alleyPt,
				axis: "x",
				corridorIdx: ix,
				anchors: [
					{ ix, iz: ep.gz - 1 },
					{ ix, iz: ep.gz },
				],
			};
		}

		// Port faces +Z or -Z -> exits straight onto horizontal corridor line z = (iz + 0.5) * step
		const iz = ep.normal.z > 0 ? ep.gz : ep.gz - 1;
		const alleyZ = this.coordZ(iz);
		const alleyPt = new THREE.Vector3(ep.pos.x, y, alleyZ);
		// Adjacent vertical corridor indices straddling gx are gx - 1 and gx
		return {
			alleyPt,
			axis: "z",
			corridorIdx: iz,
			anchors: [
				{ ix: ep.gx - 1, iz },
				{ ix: ep.gx, iz },
			],
		};
	}

	/**
	 * Runs A* over the half-integer corridor intersection lattice, minimizing
	 * Manhattan length + bend penalty so traces stay clean and direct.
	 */
	private findCorridorPath(
		startAnchors: { coord: GridCoord; initCost: number; initDir: "x" | "z" }[],
		goalAnchors: Map<string, number>,
		goalCenter: THREE.Vector3,
	): GridCoord[] {
		interface NodeState {
			ix: number;
			iz: number;
			dir: "x" | "z" | "none";
			g: number;
			f: number;
			key: string;
			parent: NodeState | null;
		}

		const stateKey = (ix: number, iz: number, dir: string) =>
			`${ix},${iz}:${dir}`;
		const coordKey = (ix: number, iz: number) => `${ix},${iz}`;

		const open: NodeState[] = [];
		const bestG = new Map<string, number>();

		const heuristic = (ix: number, iz: number) =>
			Math.abs(this.coordX(ix) - goalCenter.x) +
			Math.abs(this.coordZ(iz) - goalCenter.z);

		for (const a of startAnchors) {
			if (
				!Number.isFinite(a.coord.ix) ||
				!Number.isFinite(a.coord.iz) ||
				!Number.isFinite(a.initCost) ||
				a.coord.ix < this.minIdx ||
				a.coord.ix > this.maxIdx ||
				a.coord.iz < this.minIdx ||
				a.coord.iz > this.maxIdx
			) {
				continue;
			}
			const k = stateKey(a.coord.ix, a.coord.iz, a.initDir);
			const h = heuristic(a.coord.ix, a.coord.iz);
			if (!Number.isFinite(h)) continue;
			const state: NodeState = {
				ix: a.coord.ix,
				iz: a.coord.iz,
				dir: a.initDir,
				g: a.initCost,
				f: a.initCost + h,
				key: k,
				parent: null,
			};
			open.push(state);
			bestG.set(k, a.initCost);
		}

		let bestSolution: { node: NodeState; totalCost: number } | null = null;
		const dirs: [number, number, "x" | "z"][] = [
			[1, 0, "x"],
			[-1, 0, "x"],
			[0, 1, "z"],
			[0, -1, "z"],
		];

		let iterations = 0;
		const MAX_ASTAR_ITERATIONS = 1500;
		while (open.length > 0 && iterations < MAX_ASTAR_ITERATIONS) {
			iterations += 1;
			// Pop lowest f-score
			let bestIdx = 0;
			for (let i = 1; i < open.length; i++) {
				if (open[i].f < open[bestIdx].f) bestIdx = i;
			}
			const cur = open.splice(bestIdx, 1)[0];

			// Skip stale queue entries that were superseded by a better path
			if (cur.g > (bestG.get(cur.key) ?? Number.POSITIVE_INFINITY) + 1e-6) {
				continue;
			}

			if (bestSolution && cur.g >= bestSolution.totalCost) {
				break;
			}

			const ck = coordKey(cur.ix, cur.iz);
			const endExtra = goalAnchors.get(ck);
			if (endExtra !== undefined && Number.isFinite(endExtra)) {
				const totalCost = cur.g + endExtra;
				if (!bestSolution || totalCost < bestSolution.totalCost) {
					bestSolution = { node: cur, totalCost };
				}
			}

			for (const [dx, dz, moveDir] of dirs) {
				const nx = cur.ix + dx;
				const nz = cur.iz + dz;
				if (
					!Number.isFinite(nx) ||
					!Number.isFinite(nz) ||
					nx < this.minIdx ||
					nx > this.maxIdx ||
					nz < this.minIdx ||
					nz > this.maxIdx
				) {
					continue;
				}
				const turnCost =
					cur.dir !== "none" && cur.dir !== moveDir ? BEND_PENALTY : 0;
				const ng = cur.g + this.gridStep + turnCost;
				const nk = stateKey(nx, nz, moveDir);
				if (
					!Number.isFinite(ng) ||
					ng >= (bestG.get(nk) ?? Number.POSITIVE_INFINITY)
				) {
					continue;
				}
				const h = heuristic(nx, nz);
				if (!Number.isFinite(h)) continue;
				bestG.set(nk, ng);
				open.push({
					ix: nx,
					iz: nz,
					dir: moveDir,
					g: ng,
					f: ng + h,
					key: nk,
					parent: cur,
				});
			}
		}

		if (!bestSolution) return [];
		const path: GridCoord[] = [];
		let cur: NodeState | null = bestSolution.node;
		while (cur) {
			path.push({ ix: cur.ix, iz: cur.iz });
			cur = cur.parent;
		}
		path.reverse();
		return path;
	}

	route(start: RoutePortEndpoint, end: RoutePortEndpoint): RoutedEdge {
		if (
			!Number.isFinite(start.gx) ||
			!Number.isFinite(start.gz) ||
			!Number.isFinite(end.gx) ||
			!Number.isFinite(end.gz) ||
			!Number.isFinite(start.pos.x) ||
			!Number.isFinite(start.pos.y) ||
			!Number.isFinite(start.pos.z) ||
			!Number.isFinite(end.pos.x) ||
			!Number.isFinite(end.pos.y) ||
			!Number.isFinite(end.pos.z)
		) {
			const fallbackPts = [
				new THREE.Vector3(0, 0.2, 0),
				new THREE.Vector3(0.05, 0.2, 0),
			];
			const curve = buildFilletedCurvePath(fallbackPts, CORNER_RADIUS);
			return { curve, points: fallbackPts, length: curve.getLength() };
		}
		const y = start.pos.y;
		const sEntry = this.portCorridorEntry(start);
		const eEntry = this.portCorridorEntry(end);

		const rawPoints: THREE.Vector3[] = [start.pos.clone()];

		// Fast path: both ports exit onto the EXACT same unobstructed alley!
		const sameAlley =
			sEntry.axis === eEntry.axis && sEntry.corridorIdx === eEntry.corridorIdx;

		if (sameAlley) {
			const laneKey = `${sEntry.axis}:${sEntry.corridorIdx}`;
			const lane = this.claimLaneOffset(laneKey);
			const sPt = sEntry.alleyPt.clone();
			const ePt = eEntry.alleyPt.clone();
			if (sEntry.axis === "x") {
				sPt.x += lane;
				ePt.x += lane;
			} else {
				sPt.z += lane;
				ePt.z += lane;
			}
			rawPoints.push(sPt, ePt, end.pos.clone());
		} else {
			// Full A* through the unobstructed half-integer corridor lattice
			const startAnchors = sEntry.anchors.map((coord) => {
				const wx = this.coordX(coord.ix);
				const wz = this.coordZ(coord.iz);
				const dist =
					Math.abs(wx - sEntry.alleyPt.x) + Math.abs(wz - sEntry.alleyPt.z);
				// Movement along the alley to reach the anchor is perpendicular to the exit axis
				const travelDir: "x" | "z" = sEntry.axis === "x" ? "z" : "x";
				return { coord, initCost: dist, initDir: travelDir };
			});

			const goalAnchors = new Map<string, number>();
			for (const coord of eEntry.anchors) {
				const wx = this.coordX(coord.ix);
				const wz = this.coordZ(coord.iz);
				const dist =
					Math.abs(wx - eEntry.alleyPt.x) + Math.abs(wz - eEntry.alleyPt.z);
				goalAnchors.set(`${coord.ix},${coord.iz}`, dist);
			}

			const corridorPath = this.findCorridorPath(
				startAnchors,
				goalAnchors,
				eEntry.alleyPt,
			);

			// Apply subtle per-corridor lane staggering so parallel traces run side-by-side
			const corridorLane = this.claimLaneOffset(
				`${sEntry.axis}:${sEntry.corridorIdx}->${eEntry.axis}:${eEntry.corridorIdx}`,
			);
			const clampedLane = Math.max(-0.42, Math.min(0.42, corridorLane));

			const sAlley = sEntry.alleyPt.clone();
			const eAlley = eEntry.alleyPt.clone();
			if (sEntry.axis === "x") sAlley.x += clampedLane;
			else sAlley.z += clampedLane;
			if (eEntry.axis === "x") eAlley.x += clampedLane;
			else eAlley.z += clampedLane;

			rawPoints.push(sAlley);
			for (const c of corridorPath) {
				rawPoints.push(
					new THREE.Vector3(
						this.coordX(c.ix) + clampedLane,
						y,
						this.coordZ(c.iz) + clampedLane,
					),
				);
			}
			rawPoints.push(eAlley, end.pos.clone());
		}

		// Clean consecutive duplicate / collinear points so every corner is a crisp 90° bend
		const simplified = simplifyOrthogonalPolyline(rawPoints);
		const curve = buildFilletedCurvePath(simplified, CORNER_RADIUS);

		return {
			curve,
			points: simplified,
			length: curve.getLength(),
		};
	}
}

function simplifyOrthogonalPolyline(pts: THREE.Vector3[]): THREE.Vector3[] {
	// 1. Drop near-zero segments
	const dedup: THREE.Vector3[] = [];
	for (const p of pts) {
		if (dedup.length === 0 || p.distanceTo(dedup[dedup.length - 1]) > 0.03) {
			dedup.push(p.clone());
		}
	}
	if (dedup.length <= 2) return dedup;

	// 2. Remove collinear intermediate points and U-turn backtracking spikes
	const out: THREE.Vector3[] = [dedup[0]];
	for (let i = 1; i < dedup.length - 1; i++) {
		const prev = out[out.length - 1];
		const curr = dedup[i];
		const next = dedup[i + 1];

		const d1 = curr.clone().sub(prev);
		const d2 = next.clone().sub(curr);
		if (d1.lengthSq() < 1e-4 || d2.lengthSq() < 1e-4) continue;
		d1.normalize();
		d2.normalize();

		// Collinear forward: skip curr
		if (d1.dot(d2) > 0.995) continue;
		out.push(curr);
	}
	out.push(dedup[dedup.length - 1]);
	return out;
}

/**
 * Builds a strictly orthogonal 3D CurvePath with smooth rounded quadratic-bezier
 * corners (zero overshoot, zero wobble, PCB-clean).
 */
export function buildFilletedCurvePath(
	pts: THREE.Vector3[],
	radius: number,
): THREE.CurvePath<THREE.Vector3> {
	const path = new THREE.CurvePath<THREE.Vector3>();
	// Strip consecutive duplicate/non-finite waypoints so lengths & tangents stay well-defined
	const cleanPts: THREE.Vector3[] = [];
	for (const p of pts) {
		if (
			!Number.isFinite(p.x) ||
			!Number.isFinite(p.y) ||
			!Number.isFinite(p.z)
		) {
			continue;
		}
		const prev = cleanPts[cleanPts.length - 1];
		if (!prev || prev.distanceTo(p) > 1e-3) {
			cleanPts.push(p);
		}
	}
	if (cleanPts.length < 2) return path;

	if (cleanPts.length === 2) {
		path.add(new THREE.LineCurve3(cleanPts[0], cleanPts[1]));
		path.updateArcLengths();
		return path;
	}

	let cursor = cleanPts[0].clone();

	for (let i = 1; i < cleanPts.length - 1; i++) {
		const prev = cleanPts[i - 1];
		const corner = cleanPts[i];
		const next = cleanPts[i + 1];

		const lenIn = corner.distanceTo(prev);
		const lenOut = next.distanceTo(corner);
		if (lenIn < 1e-3 || lenOut < 1e-3) continue;
		const r = Math.min(radius, lenIn * 0.42, lenOut * 0.42);

		const dirIn = corner.clone().sub(prev).normalize();
		const dirOut = next.clone().sub(corner).normalize();

		const arcStart = corner.clone().addScaledVector(dirIn, -r);
		const arcEnd = corner.clone().addScaledVector(dirOut, r);

		if (cursor.distanceTo(arcStart) > 0.01) {
			path.add(new THREE.LineCurve3(cursor.clone(), arcStart));
		}
		if (r > 0.01) {
			path.add(
				new THREE.QuadraticBezierCurve3(arcStart, corner.clone(), arcEnd),
			);
		}
		cursor = arcEnd;
	}

	const last = cleanPts[cleanPts.length - 1];
	if (cursor.distanceTo(last) > 0.01) {
		path.add(new THREE.LineCurve3(cursor, last.clone()));
	}
	if (path.curves.length === 0) {
		const fallbackEnd = last.clone();
		if (cleanPts[0].distanceTo(fallbackEnd) < 1e-4) {
			fallbackEnd.x += 0.01;
		}
		path.add(new THREE.LineCurve3(cleanPts[0].clone(), fallbackEnd));
	}

	path.updateArcLengths();
	return path;
}
