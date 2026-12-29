import { buildMemoryConstellationEdges } from "../../memory-graph";
import type { ObservatoryPlugin } from "../types";

/**
 * "The Memory Sky" — Living Constellation Vault.
 *
 * Every persistent OS memory (`preference`, `watch`, `fact`, `finding`) floats
 * overhead inside the Observatory Dome as a luminous star linked by semantic
 * similarity and explicit `links` constellation threads. Active/recalled
 * memories flare brightly and drop a vertical starlight beam to Master Core.
 */
interface MemoryStarMeta {
	id: string;
	category: string;
	key: string;
	value?: string;
	sourceAgent?: string;
	hitCount?: number;
	accessCount?: number;
	tags?: string[];
	links?: string[];
	embedding?: number[];
}

interface CuriosityThreadMeta {
	id: string;
	title: string;
	lifecycle: "spark" | "exploring" | "active" | "waiting_on_you" | "dormant";
	memoryIds?: string[];
}

interface MemoryRecallState {
	seq: number;
	memoryId?: string;
	key?: string;
}

const CAT_COLORS: Record<string, number> = {
	preference: 0xfbbf24,
	watch: 0x22d3ee,
	finding: 0x34d399,
	fact: 0xa78bfa,
};

const THREAD_COLORS: Record<string, number> = {
	spark: 0xc084fc,
	exploring: 0x38bdf8,
	active: 0x34d399,
	waiting_on_you: 0xfbbf24,
	dormant: 0x64748b,
};

function hashAngle(str: string, seed = 0): number {
	let h = seed + 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return ((h >>> 0) % 10000) / 10000;
}

const CAT_HEX: Record<string, string> = {
	preference: "#fbbf24",
	watch: "#22d3ee",
	finding: "#34d399",
	fact: "#a78bfa",
};

function drawRoundedRect(
	c: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	c.beginPath();
	c.moveTo(x + r, y);
	c.arcTo(x + w, y, x + w, y + h, r);
	c.arcTo(x + w, y + h, x, y + h, r);
	c.arcTo(x, y + h, x, y, r);
	c.arcTo(x, y, x + w, y, r);
	c.closePath();
}

function wrapCanvasText(
	c: CanvasRenderingContext2D,
	text: string,
	maxWidth: number,
	maxLines: number,
): string[] {
	const words = (text || "").replace(/\s+/g, " ").trim().split(" ");
	const lines: string[] = [];
	let cur = "";
	for (const w of words) {
		const test = cur ? `${cur} ${w}` : w;
		if (c.measureText(test).width > maxWidth && cur) {
			lines.push(cur);
			cur = w;
			if (lines.length >= maxLines) break;
		} else {
			cur = test;
		}
	}
	if (cur && lines.length < maxLines) lines.push(cur);
	if (lines.length === maxLines && words.length > 0) {
		const last = lines[maxLines - 1];
		if (last.length > 3 && !text.endsWith(last)) {
			lines[maxLines - 1] = `${last.slice(0, Math.max(0, last.length - 1))}…`;
		}
	}
	return lines;
}

function renderMemoryScreenCanvas(
	canvas: HTMLCanvasElement,
	mem: MemoryStarMeta,
	neighbors: MemoryStarMeta[],
) {
	const W = canvas.width;
	const H = canvas.height;
	const c = canvas.getContext("2d");
	if (!c) return;
	c.clearRect(0, 0, W, H);

	const accent = CAT_HEX[mem.category] ?? "#93c5fd";

	// Glass slate background matching Observatory 3D Holo Reader Screens
	const bg = c.createLinearGradient(0, 0, 0, H);
	bg.addColorStop(0, "rgba(10, 18, 32, 0.92)");
	bg.addColorStop(1, "rgba(6, 12, 22, 0.96)");
	drawRoundedRect(c, 10, 10, W - 20, H - 20, 22);
	c.fillStyle = bg;
	c.fill();
	c.strokeStyle = `${accent}99`;
	c.lineWidth = 3;
	c.stroke();

	// Subtle horizontal holographic scanlines
	c.fillStyle = "rgba(148, 210, 255, 0.025)";
	for (let y = 24; y < H - 24; y += 6) {
		c.fillRect(16, y, W - 32, 2);
	}

	// Category pill (top-left)
	const badgeLabel = `MEMORY · ${(mem.category || "FACT").toUpperCase()}`;
	c.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
	const badgeW = Math.min(340, c.measureText(badgeLabel).width + 44);
	drawRoundedRect(c, 38, 36, badgeW, 40, 20);
	c.fillStyle = `${accent}24`;
	c.fill();
	c.strokeStyle = `${accent}aa`;
	c.lineWidth = 2;
	c.stroke();
	c.fillStyle = accent;
	c.textBaseline = "middle";
	c.fillText(badgeLabel, 60, 56);

	// Source / Hits metadata
	c.font = "500 18px ui-monospace, SFMono-Regular, Menlo, monospace";
	c.fillStyle = "rgba(148, 163, 184, 0.88)";
	const hits = mem.hitCount ?? mem.accessCount ?? 0;
	const meta = `HITS: ${hits}  ·  ${mem.sourceAgent || "Observatory OS"}`;
	c.fillText(meta, 38 + badgeW + 22, 56);

	// Close button (top-right, UV x: 0.90..0.97, y: 0.88..0.97)
	drawRoundedRect(c, W - 82, 34, 46, 44, 12);
	c.fillStyle = "rgba(30, 41, 59, 0.72)";
	c.fill();
	c.strokeStyle = "rgba(148, 163, 184, 0.45)";
	c.lineWidth = 2;
	c.stroke();
	c.font = "600 24px system-ui, -apple-system, sans-serif";
	c.fillStyle = "rgba(226, 232, 240, 0.92)";
	c.textAlign = "center";
	c.fillText("✕", W - 59, 57);
	c.textAlign = "left";

	// Title
	c.font = "700 38px system-ui, -apple-system, sans-serif";
	c.fillStyle = "#f8fafc";
	const titleLines = wrapCanvasText(c, mem.key, W - 84, 2);
	let yCur = 122;
	for (const tl of titleLines) {
		c.fillText(tl, 42, yCur);
		yCur += 46;
	}

	// Hairline divider
	c.strokeStyle = "rgba(148, 163, 184, 0.22)";
	c.lineWidth = 1.5;
	c.beginPath();
	c.moveTo(42, yCur + 4);
	c.lineTo(W - 42, yCur + 4);
	c.stroke();
	yCur += 36;

	// Body text
	c.font = "400 24px system-ui, -apple-system, sans-serif";
	c.fillStyle = "rgba(226, 232, 240, 0.92)";
	const bodyLines = wrapCanvasText(
		c,
		mem.value || "(No detail recorded)",
		W - 84,
		7,
	);
	for (const bl of bodyLines) {
		c.fillText(bl, 42, yCur);
		yCur += 34;
	}

	// Constellation neighbors strip
	if (neighbors.length > 0) {
		const nY = H - 156;
		c.font = "600 17px ui-monospace, SFMono-Regular, Menlo, monospace";
		c.fillStyle = "rgba(148, 163, 184, 0.82)";
		c.fillText("CONSTELLATION NEIGHBORS", 42, nY);
		c.font = "500 19px ui-monospace, SFMono-Regular, Menlo, monospace";
		c.fillStyle = `${accent}dd`;
		const nLine = neighbors
			.slice(0, 3)
			.map((n) => `✦ ${n.key}`)
			.join("   ");
		const clipped = wrapCanvasText(c, nLine, W - 84, 1)[0] ?? "";
		c.fillText(clipped, 42, nY + 30);
	}

	// Bottom 3D action bar (UV y: 0.04..0.16 -> canvas y: H*0.84 .. H*0.96)
	const btnY = Math.round(H * 0.845);
	const btnH = Math.round(H * 0.105);
	const drawBtn = (
		xFrac: number,
		wFrac: number,
		label: string,
		primary = false,
		danger = false,
	) => {
		const bx = Math.round(W * xFrac);
		const bw = Math.round(W * wFrac);
		drawRoundedRect(c, bx, btnY, bw, btnH, 14);
		c.fillStyle = primary
			? `${accent}36`
			: danger
				? "rgba(239, 68, 68, 0.2)"
				: "rgba(30, 41, 59, 0.72)";
		c.fill();
		c.strokeStyle = primary
			? accent
			: danger
				? "rgba(248, 113, 113, 0.65)"
				: "rgba(148, 163, 184, 0.42)";
		c.lineWidth = 2;
		c.stroke();
		c.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
		c.fillStyle = primary ? "#f8fafc" : danger ? "#fca5a5" : "#e2e8f0";
		c.textAlign = "center";
		c.fillText(label, bx + bw / 2, btnY + btnH / 2 + 1);
		c.textAlign = "left";
	};

	drawBtn(0.04, 0.34, "✦ SEND TO AGENT", true);
	drawBtn(0.4, 0.26, "NEXT STAR ▸");
	drawBtn(0.68, 0.16, "DELETE", false, true);
	drawBtn(0.86, 0.1, "✕");
}

function renderHoverPlateCanvas(
	canvas: HTMLCanvasElement,
	category: string,
	key: string,
) {
	const W = canvas.width;
	const H = canvas.height;
	const c = canvas.getContext("2d");
	if (!c) return;
	c.clearRect(0, 0, W, H);
	const accent = CAT_HEX[category] ?? "#93c5fd";
	drawRoundedRect(c, 8, 8, W - 16, H - 16, 18);
	c.fillStyle = "rgba(6, 12, 24, 0.88)";
	c.fill();
	c.strokeStyle = `${accent}cc`;
	c.lineWidth = 3;
	c.stroke();

	c.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
	c.fillStyle = accent;
	c.textBaseline = "middle";
	c.fillText(`✦ ${category.toUpperCase()}`, 26, H * 0.34);

	c.font = "600 24px system-ui, -apple-system, sans-serif";
	c.fillStyle = "#f8fafc";
	const title = key.length > 28 ? `${key.slice(0, 27)}…` : key;
	c.fillText(title, 26, H * 0.68);
}

const plugin: ObservatoryPlugin = {
	id: "memory-sky",
	name: "Memory Sky Constellations",
	sceneLayer: {
		id: "memory-sky",
		name: "Overhead OS Memory Stars",
		mount(ctx) {
			const { THREE, world, camera } = ctx;
			const group = new THREE.Group();
			group.name = "ext-memory-sky";
			world.add(group);

			// Separate recall beam group in world space (connects dome star directly to Master Core crown)
			const beamGroup = new THREE.Group();
			beamGroup.name = "ext-memory-sky-beam";
			world.add(beamGroup);

			// 3D Diegetic Holographic Memory Screen (materializes in 3D space when a star is clicked!)
			const screenGroup = new THREE.Group();
			screenGroup.name = "ext-memory-sky-screen";
			screenGroup.visible = false;
			world.add(screenGroup);

			const screenCanvas = document.createElement("canvas");
			screenCanvas.width = 1024;
			screenCanvas.height = 660;
			const screenTex = new THREE.CanvasTexture(screenCanvas);
			screenTex.colorSpace = THREE.SRGBColorSpace;
			const screenPlaneGeo = new THREE.PlaneGeometry(7.2, 4.65);
			const screenPlaneMat = new THREE.MeshBasicMaterial({
				map: screenTex,
				transparent: true,
				opacity: 0.96,
				side: THREE.DoubleSide,
				fog: false,
				depthWrite: false,
			});
			const screenPlane = new THREE.Mesh(screenPlaneGeo, screenPlaneMat);
			screenPlane.renderOrder = 12;
			screenGroup.add(screenPlane);

			const screenFrameGeo = new THREE.EdgesGeometry(screenPlaneGeo);
			const screenFrameMat = new THREE.LineBasicMaterial({
				color: 0x38bdf8,
				transparent: true,
				opacity: 0.72,
				blending: THREE.AdditiveBlending,
				fog: false,
			});
			const screenFrame = new THREE.LineSegments(
				screenFrameGeo,
				screenFrameMat,
			);
			screenGroup.add(screenFrame);

			// Starlight tether connecting the selected star to its 3D Holo Memory Screen
			const tetherGeo = new THREE.BufferGeometry();
			tetherGeo.setAttribute(
				"position",
				new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3),
			);
			const tetherMat = new THREE.LineBasicMaterial({
				color: 0x38bdf8,
				transparent: true,
				opacity: 0.55,
				blending: THREE.AdditiveBlending,
				fog: false,
				depthWrite: false,
			});
			const tetherLine = new THREE.Line(tetherGeo, tetherMat);
			tetherLine.visible = false;
			beamGroup.add(tetherLine);

			// 3D Hover Plate Sprite rendered right beside the hovered star in WebGL (zero 2D DOM!)
			const hoverCanvas = document.createElement("canvas");
			hoverCanvas.width = 512;
			hoverCanvas.height = 112;
			const hoverTex = new THREE.CanvasTexture(hoverCanvas);
			hoverTex.colorSpace = THREE.SRGBColorSpace;
			const hoverSpriteMat = new THREE.SpriteMaterial({
				map: hoverTex,
				transparent: true,
				opacity: 0.94,
				fog: false,
				depthTest: false,
				depthWrite: false,
			});
			const hoverSprite = new THREE.Sprite(hoverSpriteMat);
			hoverSprite.scale.set(4.2, 0.92, 1);
			hoverSprite.visible = false;
			hoverSprite.renderOrder = 14;
			beamGroup.add(hoverSprite);

			let lastScreenSig = "";
			let screenScale = 0;
			let lastHoverSpriteId: string | null = null;
			const tmpScreenPos = new THREE.Vector3();
			const tmpToCam = new THREE.Vector3();

			const starGeo = new THREE.OctahedronGeometry(0.24, 0);
			const starHaloGeo = new THREE.TorusGeometry(0.42, 0.02, 8, 28);
			const starHitGeo = new THREE.SphereGeometry(0.75, 8, 8);
			const starHitMat = new THREE.MeshBasicMaterial({
				transparent: true,
				opacity: 0,
				depthWrite: false,
			});
			const threadGeo = new THREE.OctahedronGeometry(0.32, 0);
			const threadHaloGeo = new THREE.TorusGeometry(0.52, 0.028, 8, 28);
			const beamGeo = new THREE.CylinderGeometry(0.02, 0.085, 1, 10, 1, true);
			const beamMat = new THREE.MeshBasicMaterial({
				color: 0xe0f2fe,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
				side: THREE.DoubleSide,
			});
			const beamMesh = new THREE.Mesh(beamGeo, beamMat);
			beamMesh.visible = false;
			beamGroup.add(beamMesh);

			const flareGeo = new THREE.SphereGeometry(0.32, 12, 12);
			const flareMat = new THREE.MeshBasicMaterial({
				color: 0xfde68a,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const flareMesh = new THREE.Mesh(flareGeo, flareMat);
			flareMesh.visible = false;
			beamGroup.add(flareMesh);

			let lastSig = "";
			let lastRecallSeq = 0;
			let activeRecallStarIdx = -1;
			let recallAge = 99;
			const RECALL_DURATION = 2.6;
			const tmpStarWorld = new THREE.Vector3();
			const tmpTarget = new THREE.Vector3();
			const tmpMid = new THREE.Vector3();
			const tmpDir = new THREE.Vector3();
			const upAxis = new THREE.Vector3(0, 1, 0);

			const disposables: Array<{ dispose: () => void }> = [];
			const starMeshes: Array<{
				id: string;
				key: string;
				category: string;
				mesh: InstanceType<typeof THREE.Mesh>;
				mat: InstanceType<typeof THREE.MeshBasicMaterial>;
				phase: number;
				baseScale: number;
			}> = [];

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				starMeshes.length = 0;
			};

			return {
				tick(t, dt, state) {
					const memories =
						(state?.memories as MemoryStarMeta[] | undefined) ?? [];
					const threads =
						(state?.threads as CuriosityThreadMeta[] | undefined) ?? [];
					const skyViewActive = Boolean(state?.skyViewActive);
					const sig =
						memories.map((m) => `${m.id}:${m.category}`).join("|") +
						"##" +
						threads.map((th) => `${th.id}:${th.lifecycle}`).join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						const pts: InstanceType<typeof THREE.Vector3>[] = [];
						const idToPt = new Map<
							string,
							InstanceType<typeof THREE.Vector3>
						>();
						for (let i = 0; i < memories.length; i++) {
							const m = memories[i];
							const az = hashAngle(m.id, 1) * Math.PI * 2;
							const rad = 11.5 + hashAngle(m.id, 2) * 10.5;
							const y = 8.4 + hashAngle(m.id, 3) * 5.2;
							const p = new THREE.Vector3(
								Math.cos(az) * rad,
								y,
								Math.sin(az) * rad,
							);
							pts.push(p);
							idToPt.set(m.id, p);

							const tags = Array.isArray(m.tags) ? m.tags : [];
							const isCalEmerald = tags.includes("calibration-emerald");
							const isCalAmber = tags.includes("calibration-amber");
							const isCalStar = tags.includes("calibration") || isCalEmerald || isCalAmber;
							const col = isCalEmerald
								? 0x10b981
								: isCalAmber
									? 0xf59e0b
									: (CAT_COLORS[m.category] ?? 0xe2e8f0);
							const mat = new THREE.MeshBasicMaterial({
								color: col,
								transparent: true,
								opacity: isCalStar ? 0.98 : 0.9,
								blending: THREE.AdditiveBlending,
								fog: false,
								depthWrite: false,
							});
							const mesh = new THREE.Mesh(starGeo, mat);
							mesh.position.copy(p);
							if (isCalStar) mesh.scale.setScalar(1.38);
							mesh.userData = {
								memoryStarId: m.id,
								memoryStarKey: m.key,
								memoryStarCategory: m.category,
								memoryStarValue: m.value ?? "",
							};
							group.add(mesh);

							const hitMesh = new THREE.Mesh(starHitGeo, starHitMat);
							hitMesh.position.copy(p);
							hitMesh.userData = mesh.userData;
							group.add(hitMesh);

							const haloMat = new THREE.MeshBasicMaterial({
								color: col,
								transparent: true,
								opacity: 0.34,
								blending: THREE.AdditiveBlending,
								fog: false,
								depthWrite: false,
							});
							const halo = new THREE.Mesh(starHaloGeo, haloMat);
							halo.position.copy(p);
							halo.rotation.x = Math.PI * 0.42;
							group.add(halo);

							disposables.push(mat, haloMat);
							starMeshes.push({
								id: m.id,
								key: m.key,
								category: m.category,
								mesh,
								mat,
								phase: i * 1.1,
								baseScale: isCalStar ? 1.38 : 1.0,
							});
						}

						// Pillar 3: Living Curiosity Thread constellation nodes
						const threadLinePts: number[] = [];
						for (let i = 0; i < threads.length; i++) {
							const th = threads[i];
							const az = hashAngle(th.id, 7) * Math.PI * 2;
							const rad = 9.5 + hashAngle(th.id, 9) * 9.0;
							const y = 9.0 + hashAngle(th.id, 11) * 4.8;
							const tp = new THREE.Vector3(
								Math.cos(az) * rad,
								y,
								Math.sin(az) * rad,
							);
							const tMat = new THREE.MeshBasicMaterial({
								color: THREAD_COLORS[th.lifecycle] ?? 0xc084fc,
								transparent: true,
								opacity: th.lifecycle === "dormant" ? 0.45 : 0.96,
								blending: THREE.AdditiveBlending,
								fog: false,
								depthWrite: false,
							});
							const tMesh = new THREE.Mesh(threadGeo, tMat);
							tMesh.position.copy(tp);
							group.add(tMesh);
							disposables.push(tMat);
							starMeshes.push({
								id: th.id,
								key: th.title,
								category: th.lifecycle,
								mesh: tMesh,
								mat: tMat,
								phase: i * 1.7 + 0.5,
								baseScale: 1.0,
							});

							if (
								th.lifecycle === "waiting_on_you" ||
								th.lifecycle === "active" ||
								th.lifecycle === "exploring"
							) {
								const hMat = new THREE.MeshBasicMaterial({
									color: THREAD_COLORS[th.lifecycle] ?? 0x38bdf8,
									transparent: true,
									opacity: 0.55,
									blending: THREE.AdditiveBlending,
									depthWrite: false,
								});
								const halo = new THREE.Mesh(threadHaloGeo, hMat);
								halo.position.copy(tp);
								halo.rotation.x = Math.PI * 0.45;
								group.add(halo);
								disposables.push(hMat);
							}

							for (const mid of th.memoryIds ?? []) {
								const mp = idToPt.get(mid);
								if (mp) {
									threadLinePts.push(tp.x, tp.y, tp.z, mp.x, mp.y, mp.z);
								}
							}
						}
						if (threadLinePts.length > 0) {
							const tlGeo = new THREE.BufferGeometry();
							tlGeo.setAttribute(
								"position",
								new THREE.Float32BufferAttribute(threadLinePts, 3),
							);
							const tlMat = new THREE.LineBasicMaterial({
								color: 0xd8b4fe,
								transparent: true,
								opacity: 0.58,
								blending: THREE.AdditiveBlending,
								fog: false,
								depthWrite: false,
							});
							group.add(new THREE.LineSegments(tlGeo, tlMat));
							disposables.push(tlGeo, tlMat);
						}

						// True semantic + explicit-link constellation threads (clustered by category!)
						if (memories.length > 1) {
							const memEdges = buildMemoryConstellationEdges(
								memories.map((m) => ({
									id: m.id,
									key: m.key,
									value: m.value ?? "",
									category:
										(m.category as
											| "fact"
											| "preference"
											| "watch"
											| "finding") || "fact",
									tags: m.tags,
									links: m.links,
									embedding: m.embedding,
									updatedAt: 0,
								})),
								0.22,
							);
							const linePts: number[] = [];
							const arcMid = new THREE.Vector3();
							for (const edge of memEdges) {
								const pa = idToPt.get(edge.fromId);
								const pb = idToPt.get(edge.toId);
								if (pa && pb) {
									arcMid.copy(pa).add(pb).multiplyScalar(0.5);
									arcMid.y += Math.min(2.4, pa.distanceTo(pb) * 0.14);
									const curve = new THREE.QuadraticBezierCurve3(pa, arcMid, pb);
									const curvePts = curve.getPoints(10);
									for (let k = 0; k < curvePts.length - 1; k++) {
										linePts.push(
											curvePts[k].x,
											curvePts[k].y,
											curvePts[k].z,
											curvePts[k + 1].x,
											curvePts[k + 1].y,
											curvePts[k + 1].z,
										);
									}
								}
							}
							if (linePts.length > 0) {
								const lGeo = new THREE.BufferGeometry();
								lGeo.setAttribute(
									"position",
									new THREE.Float32BufferAttribute(linePts, 3),
								);
								const lMat = new THREE.LineBasicMaterial({
									color: 0x93c5fd,
									transparent: true,
									opacity: 0.22,
									blending: THREE.AdditiveBlending,
									fog: false,
									depthWrite: false,
								});
								const lines = new THREE.LineSegments(lGeo, lMat);
								group.add(lines);
								disposables.push(lGeo, lMat);
							}
						}
					}

					// Check for starlight recall pulse
					const recall = state?.memoryRecall as MemoryRecallState | undefined;
					if (recall && recall.seq > lastRecallSeq && starMeshes.length > 0) {
						lastRecallSeq = recall.seq;
						recallAge = 0;
						const idxById = recall.memoryId
							? starMeshes.findIndex((s) => s.id === recall.memoryId)
							: -1;
						const recallKeyLower = recall.key?.toLowerCase() ?? "";
						const idxByKey =
							idxById < 0 && recallKeyLower
								? starMeshes.findIndex(
										(s) =>
											s.key.toLowerCase().includes(recallKeyLower) ||
											recallKeyLower.includes(s.key.toLowerCase()),
									)
								: -1;
						activeRecallStarIdx =
							idxById >= 0
								? idxById
								: idxByKey >= 0
									? idxByKey
									: starMeshes.length - 1;
					}

					// Gentle twinkle breathing + hover flare + extra clarity during Sky View planetarium mode
					const hoveredStarId =
						typeof state?.hoveredMemoryStarId === "string"
							? state.hoveredMemoryStarId
							: null;
					for (let i = 0; i < starMeshes.length; i++) {
						const s = starMeshes[i];
						const isRecalling =
							i === activeRecallStarIdx && recallAge < RECALL_DURATION;
						const isHovered = hoveredStarId === s.id;
						const baseOp = skyViewActive ? 0.92 : 0.68;
						s.mat.opacity =
							isRecalling || isHovered
								? 1.0
								: Math.min(1, baseOp + 0.24 * Math.sin(t * 1.6 + s.phase));
						const sc = isRecalling
							? 2.25 - (recallAge / RECALL_DURATION) * 0.9
							: isHovered
								? 1.7
								: (skyViewActive ? 1.25 : 0.95) +
									0.2 * Math.sin(t * 1.2 + s.phase);
						s.mesh.scale.setScalar(sc * s.baseScale);
						s.mesh.rotation.y = t * 0.6 + s.phase;
					}
					group.rotation.y = t * (skyViewActive ? 0.004 : 0.008);

					// 3D Hover Plate Sprite directly next to hovered Memory Sky star
					const hoveredStarObj = hoveredStarId
						? starMeshes.find((s) => s.id === hoveredStarId)
						: undefined;
					if (hoveredStarObj && state?.selectedMemoryId !== hoveredStarObj.id) {
						if (lastHoverSpriteId !== hoveredStarObj.id) {
							lastHoverSpriteId = hoveredStarObj.id;
							renderHoverPlateCanvas(
								hoverCanvas,
								hoveredStarObj.category,
								hoveredStarObj.key,
							);
							hoverTex.needsUpdate = true;
						}
						group.updateMatrixWorld(true);
						hoveredStarObj.mesh.getWorldPosition(tmpStarWorld);
						hoverSprite.position.set(
							tmpStarWorld.x,
							tmpStarWorld.y + 1.05,
							tmpStarWorld.z,
						);
						hoverSprite.visible = true;
					} else {
						hoverSprite.visible = false;
					}

					// 3D Diegetic Holographic Memory Screen (replaces 2D MemoryLens DOM overlay!)
					const selectedMemoryId =
						typeof state?.selectedMemoryId === "string"
							? state.selectedMemoryId
							: null;
					const selectedMem = selectedMemoryId
						? memories.find((m) => m.id === selectedMemoryId)
						: undefined;
					const selectedStar = selectedMem
						? starMeshes.find((s) => s.id === selectedMem.id)
						: undefined;

					if (selectedMem && selectedStar) {
						const scrSig = `${selectedMem.id}:${selectedMem.key}:${selectedMem.value ?? ""}:${selectedMem.hitCount ?? selectedMem.accessCount ?? 0}:${selectedMem.sourceAgent ?? ""}`;
						if (scrSig !== lastScreenSig) {
							lastScreenSig = scrSig;
							const neighbors = memories
								.filter(
									(m) =>
										m.id !== selectedMem.id &&
										m.category === selectedMem.category,
								)
								.slice(0, 4);
							renderMemoryScreenCanvas(screenCanvas, selectedMem, neighbors);
							screenTex.needsUpdate = true;
							const catCol = CAT_COLORS[selectedMem.category] ?? 0x38bdf8;
							screenFrameMat.color.setHex(catCol);
							tetherMat.color.setHex(catCol);
							screenPlane.userData = {
								isMemoryScreen: true,
								memoryScreenId: selectedMem.id,
							};
						}
						group.updateMatrixWorld(true);
						selectedStar.mesh.getWorldPosition(tmpStarWorld);

						// Position the 3D screen smoothly in front of the star, pulled comfortably toward camera
						tmpToCam.copy(camera.position).sub(tmpStarWorld);
						const dist = tmpToCam.length();
						if (dist > 0.01) tmpToCam.normalize();
						const pullDist = Math.min(Math.max(4.5, dist * 0.42), dist - 9.5);
						tmpScreenPos
							.copy(tmpStarWorld)
							.addScaledVector(tmpToCam, Math.max(2.2, pullDist));
						tmpScreenPos.y = Math.max(5.8, Math.min(11.5, tmpScreenPos.y));

						screenScale += (1 - screenScale) * Math.min(1, dt * 10);
						screenGroup.visible = true;
						if (screenScale < 0.15) {
							screenGroup.position.copy(tmpScreenPos);
						} else {
							screenGroup.position.lerp(tmpScreenPos, Math.min(1, dt * 8));
						}
						screenGroup.scale.setScalar(Math.max(0.01, screenScale));
						screenGroup.lookAt(camera.position);

						// Update starlight tether line from star to 3D screen
						const tAttr = tetherGeo.getAttribute("position") as InstanceType<
							typeof THREE.BufferAttribute
						>;
						tAttr.setXYZ(0, tmpStarWorld.x, tmpStarWorld.y, tmpStarWorld.z);
						tAttr.setXYZ(
							1,
							screenGroup.position.x,
							screenGroup.position.y,
							screenGroup.position.z,
						);
						tAttr.needsUpdate = true;
						tetherLine.visible = true;
					} else {
						screenScale += (0 - screenScale) * Math.min(1, dt * 12);
						if (screenScale < 0.03) {
							screenGroup.visible = false;
							tetherLine.visible = false;
						} else {
							screenGroup.scale.setScalar(screenScale);
						}
					}

					// Animate vertical starlight filament dropping from dome star to Master Core crown
					if (
						recallAge < RECALL_DURATION &&
						activeRecallStarIdx >= 0 &&
						activeRecallStarIdx < starMeshes.length
					) {
						recallAge += Math.min(0.05, Math.max(0, dt));
						const p = recallAge / RECALL_DURATION;
						const star = starMeshes[activeRecallStarIdx];
						group.updateMatrixWorld(true);
						star.mesh.getWorldPosition(tmpStarWorld);
						const mPos = state?.masterWorldPos as
							| { x: number; y?: number; z: number }
							| undefined;
						tmpTarget.set(
							mPos?.x ?? 0,
							(mPos?.y ?? 5.1) + 1.05,
							mPos?.z ?? -3.5,
						);
						tmpDir.copy(tmpStarWorld).sub(tmpTarget);
						const len = Math.max(0.2, tmpDir.length());
						tmpMid.copy(tmpTarget).add(tmpStarWorld).multiplyScalar(0.5);

						beamMesh.visible = true;
						beamMesh.position.copy(tmpMid);
						beamMesh.scale.set(1 + (1 - p) * 0.6, len, 1 + (1 - p) * 0.6);
						beamMesh.quaternion.setFromUnitVectors(upAxis, tmpDir.normalize());
						beamMat.color.copy(star.mat.color);
						beamMat.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.72;

						flareMesh.visible = true;
						flareMesh.position.copy(tmpStarWorld);
						flareMesh.scale.setScalar(1.2 + Math.sin(p * Math.PI) * 1.6);
						flareMat.color.copy(star.mat.color);
						flareMat.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.65;
					} else {
						beamMesh.visible = false;
						flareMesh.visible = false;
						beamMat.opacity = 0;
						flareMat.opacity = 0;
					}

					// Publish live world coordinates for Sky View monospace labels
					const publish = state?.onMemoryStars as
						| ((
								stars: Array<{
									id: string;
									key: string;
									category: string;
									x: number;
									y: number;
									z: number;
								}>,
						  ) => void)
						| undefined;
					if (publish && skyViewActive) {
						group.updateMatrixWorld(true);
						publish(
							starMeshes.slice(-18).map((s) => {
								s.mesh.getWorldPosition(tmpStarWorld);
								return {
									id: s.id,
									key: s.key,
									category: s.category,
									x: tmpStarWorld.x,
									y: tmpStarWorld.y,
									z: tmpStarWorld.z,
								};
							}),
						);
					}
				},
				dispose() {
					clear();
					starGeo.dispose();
					starHaloGeo.dispose();
					starHitGeo.dispose();
					starHitMat.dispose();
					threadGeo.dispose();
					threadHaloGeo.dispose();
					beamGeo.dispose();
					beamMat.dispose();
					flareGeo.dispose();
					flareMat.dispose();
					screenPlaneGeo.dispose();
					screenPlaneMat.dispose();
					screenTex.dispose();
					screenFrameGeo.dispose();
					screenFrameMat.dispose();
					tetherGeo.dispose();
					tetherMat.dispose();
					hoverSpriteMat.dispose();
					hoverTex.dispose();
					world.remove(group);
					world.remove(beamGroup);
					world.remove(screenGroup);
				},
			};
		},
	},
};

export default plugin;
