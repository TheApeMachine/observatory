import { gsap } from "gsap";
import * as THREE from "three";
import type { GlobeBuiltModel } from "./globe-node-builder";
import {
	SPECIAL_NODES,
	type TypedPortDef,
	type WorldIntelItem,
} from "./graph-ir";
import { type BuiltPort, config, type ModelPalette } from "./mockup-catalog";

export interface SpatialNodeBuiltModel extends GlobeBuiltModel {
	updateReaderData?: (items: WorldIntelItem[], activeIndex: number) => void;
	tickReader?: (t: number, dt: number) => void;
}

const CAT_COLORS: Record<string, string> = {
	news: "#60A5FA",
	tech: "#38BDF8",
	science: "#A78BFA",
	seismic: "#FF7A45",
	geo: "#2DD4BF",
	weather: "#2DD4BF",
	markets: "#FBBF24",
	company: "#34D399",
	repo: "#818CF8",
	paper: "#C084FC",
	filing: "#F59E0B",
	research: "#818CF8",
	api: "#38BDF8",
};

function createPlinthSlab(w: number, h: number, d: number, r = 0.16) {
	const shape = new THREE.Shape();
	const x = w / 2 - r;
	const y = d / 2 - r;
	shape.absarc(x, y, r, 0, Math.PI / 2, false);
	shape.absarc(-x, y, r, Math.PI / 2, Math.PI, false);
	shape.absarc(-x, -y, r, Math.PI, Math.PI * 1.5, false);
	shape.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2, false);

	const b = Math.min(r * 0.45, h * 0.28, 0.04);
	const geo = new THREE.ExtrudeGeometry(shape, {
		depth: Math.max(h - b * 2, 0.01),
		bevelEnabled: true,
		bevelThickness: b,
		bevelSize: b,
		bevelSegments: 2,
		curveSegments: 6,
	});
	geo.rotateX(-Math.PI / 2);
	geo.translate(0, b, 0);
	return geo;
}

function buildReaderPorts(
	root: THREE.Group,
	trimMat: THREE.MeshStandardMaterial,
	accentColor: string,
	list: TypedPortDef[],
	dir: "in" | "out",
): BuiltPort[] {
	const P = config.plinth;
	return list.map((port, index) => {
		const offset = (index - (list.length - 1) / 2) * P.portSpacing;
		const y = P.height * 0.5;
		const outward =
			dir === "in" ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
		const face = P.size / 2;
		const base: [number, number, number] =
			dir === "in" ? [offset, y, face] : [face, y, -offset];
		const rot: [number, number, number] =
			dir === "in" ? [Math.PI / 2, 0, 0] : [0, 0, -Math.PI / 2];

		const innerColor = dir === "in" ? config.palette.paper : accentColor;
		const inner = new THREE.MeshStandardMaterial({
			color: innerColor,
			roughness: 0.3,
			emissive: innerColor,
			emissiveIntensity: 0,
		});

		const collar = new THREE.Mesh(
			new THREE.CylinderGeometry(0.11, 0.12, 0.07, 20),
			trimMat,
		);
		collar.position.set(...base);
		collar.rotation.set(...rot);
		root.add(collar);

		const core = new THREE.Mesh(
			new THREE.CylinderGeometry(0.072, 0.072, 0.03, 16),
			inner,
		);
		core.position.set(0, 0.04, 0);
		collar.add(core);

		const tip = new THREE.Vector3(...base).addScaledVector(outward, 0.09);
		return {
			name: port.name,
			note: port.note,
			via: port.via,
			dir,
			index,
			collar,
			inner,
			pos: tip,
			normal: outward,
		};
	});
}

function wrapCanvasText(
	ctx: CanvasRenderingContext2D,
	text: string,
	maxWidth: number,
	maxLines: number,
): string[] {
	const words = text.trim().split(/\s+/);
	const lines: string[] = [];
	let current = "";
	for (const w of words) {
		const candidate = current ? `${current} ${w}` : w;
		if (ctx.measureText(candidate).width <= maxWidth) {
			current = candidate;
		} else {
			if (current) lines.push(current);
			current = w;
			if (lines.length >= maxLines) break;
		}
	}
	if (current && lines.length < maxLines) lines.push(current);
	if (lines.length === maxLines && words.length > 0) {
		const last = lines[maxLines - 1];
		if (ctx.measureText(`${last}…`).width > maxWidth) {
			lines[maxLines - 1] = `${last.slice(0, Math.max(4, last.length - 4))}…`;
		}
	}
	return lines;
}

function drawRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.lineTo(x + w - r, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + r);
	ctx.lineTo(x + w, y + h - r);
	ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
	ctx.lineTo(x + r, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - r);
	ctx.lineTo(x, y + r);
	ctx.quadraticCurveTo(x, y, x + r, y);
	ctx.closePath();
}

function renderHoloScreen(
	ctx: CanvasRenderingContext2D,
	W: number,
	H: number,
	items: WorldIntelItem[],
	activeIndex: number,
) {
	// Deep translucent dark holographic glass backdrop
	const bg = ctx.createLinearGradient(0, 0, W, H);
	bg.addColorStop(0, "#091324");
	bg.addColorStop(0.55, "#0d1a30");
	bg.addColorStop(1, "#081222");
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, W, H);

	// Subtle horizontal holographic scanlines
	ctx.fillStyle = "rgba(56, 189, 248, 0.035)";
	for (let y = 0; y < H; y += 8) {
		ctx.fillRect(0, y, W, 2);
	}

	// Crisp glowing inner border frame
	ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
	ctx.lineWidth = 4;
	drawRoundedRect(ctx, 14, 14, W - 28, H - 28, 18);
	ctx.stroke();

	if (items.length === 0) {
		// Standby state — teaches user visually to wire a feed!
		ctx.fillStyle = "#38BDF8";
		ctx.font = "700 26px ui-monospace, SFMono-Regular, Menlo, monospace";
		ctx.fillText("OBSERVATORY · 3D HOLO DISPLAY", 54, 96);

		ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
		drawRoundedRect(ctx, 54, 140, W - 108, 280, 16);
		ctx.fill();
		ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
		ctx.lineWidth = 2;
		ctx.stroke();

		ctx.fillStyle = "#F8FAFC";
		ctx.font = "700 44px system-ui, -apple-system, sans-serif";
		ctx.fillText("Awaiting Wired Data Stream", 92, 242);

		ctx.fillStyle = "#94A3B8";
		ctx.font = "500 28px system-ui, -apple-system, sans-serif";
		ctx.fillText(
			"Wire an HTTP Poller, Data Wrangler, or Dataset Store into IN: Data",
			92,
			306,
		);
		ctx.fillText(
			"to visualize any live API, feed, company dataset, or agent stream.",
			92,
			348,
		);

		ctx.fillStyle = "#38BDF8";
		ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
		ctx.fillText("● STANDBY · READY FOR LIVE PACKETS", 54, H - 56);
		return;
	}

	const safeIdx = ((activeIndex % items.length) + items.length) % items.length;
	const item = items[safeIdx];
	const catColor = CAT_COLORS[item.category.toLowerCase()] ?? "#38BDF8";

	// Top status bar: Category Pill + Source + Counter
	ctx.fillStyle = `${catColor}2A`;
	drawRoundedRect(ctx, 44, 42, 166, 44, 22);
	ctx.fill();
	ctx.strokeStyle = catColor;
	ctx.lineWidth = 2.5;
	ctx.stroke();

	ctx.fillStyle = catColor;
	ctx.font = "800 23px ui-monospace, SFMono-Regular, Menlo, monospace";
	ctx.fillText(item.category.toUpperCase(), 68, 72);

	ctx.fillStyle = "#CBD5E1";
	ctx.font = "600 25px ui-monospace, SFMono-Regular, Menlo, monospace";
	ctx.fillText(item.source.slice(0, 26), 230, 72);

	const counterText = `${safeIdx + 1} / ${items.length}`;
	ctx.fillStyle = "#38BDF8";
	ctx.font = "700 24px ui-monospace, SFMono-Regular, Menlo, monospace";
	const cw = ctx.measureText(counterText).width;
	ctx.fillText(counterText, W - 48 - cw, 72);

	// Accent divider line
	ctx.fillStyle = "rgba(148, 163, 184, 0.22)";
	ctx.fillRect(44, 104, W - 88, 2);

	// Big crisp headline
	ctx.fillStyle = "#FFFFFF";
	ctx.font = "700 44px system-ui, -apple-system, sans-serif";
	const headLines = wrapCanvasText(ctx, item.title, W - 92, 3);
	let y = 166;
	for (const line of headLines) {
		ctx.fillText(line, 46, y);
		y += 54;
	}

	// Summary body (strip any raw RSS HTML tags & entities so 3D screens stay crisp)
	ctx.fillStyle = "#CBD5E1";
	ctx.font = "400 28px system-ui, -apple-system, sans-serif";
	const cleanSummary = (
		item.summary || "Live briefing streamed over Observatory 3D cable."
	)
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;|&apos;/gi, "'")
		.replace(/\s+/g, " ")
		.trim();
	const bodyLines = wrapCanvasText(
		ctx,
		cleanSummary || "Live briefing streamed over Observatory 3D cable.",
		W - 92,
		3,
	);
	y += 14;
	for (const line of bodyLines) {
		ctx.fillText(line, 46, y);
		y += 38;
	}

	// Geo coordinates badge if geolocated (shows it is synced with the 3D World Globe!)
	if (item.lat !== undefined && item.lng !== undefined) {
		const latStr = `${Math.abs(item.lat).toFixed(2)}°${item.lat >= 0 ? "N" : "S"}`;
		const lngStr = `${Math.abs(item.lng).toFixed(2)}°${item.lng >= 0 ? "E" : "W"}`;
		const geoTag = `GLOBE PIN · ${item.regionLabel ? `${item.regionLabel} · ` : ""}${latStr}, ${lngStr}`;
		ctx.fillStyle = "rgba(45, 212, 191, 0.16)";
		const gw = Math.min(W - 92, ctx.measureText(geoTag).width + 38);
		drawRoundedRect(ctx, 44, H - 144, gw, 40, 12);
		ctx.fill();
		ctx.strokeStyle = "#2DD4BF";
		ctx.lineWidth = 2;
		ctx.stroke();

		ctx.fillStyle = "#5EEAD4";
		ctx.font = "700 21px ui-monospace, SFMono-Regular, Menlo, monospace";
		ctx.fillText(geoTag, 62, H - 117);
	}

	// Interactive bottom control bar (PREV · NEXT ▸ · READ · PIN)
	// Hit UV zones match isometric-grid.tsx pickReaderActionAt():
	//   v <= 0.16: [0..0.17]=prev, [0.17..0.73]=next, [0.73..0.86]=read, [0.86..1]=globe
	const barY = H - 86;
	const barH = 54;

	// ◀ PREV button
	ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
	drawRoundedRect(ctx, 32, barY, 132, barH, 12);
	ctx.fill();
	ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
	ctx.lineWidth = 2;
	ctx.stroke();
	ctx.fillStyle = "#E0F2FE";
	ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
	ctx.fillText("◀ PREV", 52, barY + 34);

	// NEXT ▸ button + ticker preview
	ctx.fillStyle = "rgba(14, 116, 144, 0.28)";
	drawRoundedRect(ctx, 178, barY, 560, barH, 12);
	ctx.fill();
	ctx.strokeStyle = "rgba(56, 189, 248, 0.6)";
	ctx.lineWidth = 2;
	ctx.stroke();
	const nextItem = items[(safeIdx + 1) % items.length];
	const nextLabel =
		items.length > 1 ? `NEXT ▸ ${nextItem.title}` : `LIVE · ${item.source}`;
	ctx.fillStyle = "#7DD3FC";
	ctx.font = "700 21px ui-monospace, SFMono-Regular, Menlo, monospace";
	ctx.fillText(nextLabel.slice(0, 38), 198, barY + 34);

	// READ (Kokoro TTS) button
	ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
	drawRoundedRect(ctx, 752, barY, 120, barH, 12);
	ctx.fill();
	ctx.strokeStyle = "rgba(167, 139, 250, 0.58)";
	ctx.lineWidth = 2;
	ctx.stroke();
	ctx.fillStyle = "#DDD6FE";
	ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
	ctx.fillText("🔊 SAY", 772, barY + 34);

	// GLOBE PIN button
	const hasGeo = item.lat !== undefined && item.lng !== undefined;
	ctx.fillStyle = hasGeo
		? "rgba(13, 148, 136, 0.34)"
		: "rgba(15, 23, 42, 0.65)";
	drawRoundedRect(ctx, 886, barY, 106, barH, 12);
	ctx.fill();
	ctx.strokeStyle = hasGeo ? "#2DD4BF" : "rgba(100, 116, 139, 0.35)";
	ctx.lineWidth = 2;
	ctx.stroke();
	ctx.fillStyle = hasGeo ? "#99F6E4" : "#64748B";
	ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
	ctx.fillText("◎ PIN", 904, barY + 34);
}

/**
 * Builds the physical 3D Holographic News & Intel Reader Display node on a
 * standard Observatory plinth, rendering live routed stories right in 3D space.
 */
export function buildReaderNodeModel(): SpatialNodeBuiltModel {
	const P = config.plinth;
	const spec = SPECIAL_NODES["intel-reader-display"];
	const palette: ModelPalette = {
		body: spec.swatch,
		deep: "#312E81",
		accent: spec.accent,
	};

	const mats: Record<string, THREE.MeshStandardMaterial> = {
		body: new THREE.MeshStandardMaterial({
			color: palette.body,
			roughness: 0.38,
			metalness: 0.25,
		}),
		deep: new THREE.MeshStandardMaterial({
			color: palette.deep,
			roughness: 0.46,
			metalness: 0.35,
		}),
		accent: new THREE.MeshStandardMaterial({
			color: palette.accent,
			roughness: 0.22,
			emissive: palette.accent,
			emissiveIntensity: 0.65,
		}),
		trim: new THREE.MeshStandardMaterial({
			color: config.palette.graphite,
			roughness: 0.36,
			metalness: 0.5,
		}),
		plinth: new THREE.MeshStandardMaterial({
			color: config.palette.plinth,
			roughness: 0.7,
		}),
		band: new THREE.MeshStandardMaterial({
			color: palette.body,
			emissive: palette.accent,
			emissiveIntensity: 0.3,
			roughness: 0.4,
		}),
		light: new THREE.MeshStandardMaterial({
			color: config.palette.levels.ok,
			roughness: 0.3,
			emissive: config.palette.levels.ok,
			emissiveIntensity: 1.4,
		}),
	};

	const root = new THREE.Group();

	const plinthMesh = new THREE.Mesh(
		createPlinthSlab(P.size, P.height, P.size, 0.16),
		mats.plinth,
	);
	plinthMesh.castShadow = true;
	plinthMesh.receiveShadow = true;
	root.add(plinthMesh);

	// Glowing perimeter accent collar around plinth top
	const bandGeo = createPlinthSlab(P.size + 0.04, 0.055, P.size + 0.04, 0.17);
	const bandMesh = new THREE.Mesh(bandGeo, mats.band);
	bandMesh.position.y = P.height - 0.09;
	root.add(bandMesh);

	// Status beacon dot on plinth front-right corner
	const statusLed = new THREE.Mesh(
		new THREE.SphereGeometry(0.065, 14, 12),
		mats.light,
	);
	statusLed.position.set(P.size * 0.38, P.height + 0.03, P.size * 0.38);
	root.add(statusLed);

	const bodyGroup = new THREE.Group();
	root.add(bodyGroup);

	// Sleek projector dock pedestal + twin angled stanchions
	const dockBase = new THREE.Mesh(
		new THREE.BoxGeometry(2.1, 0.18, 0.72),
		mats.trim,
	);
	dockBase.position.set(0, P.height + 0.09, 0);
	dockBase.castShadow = true;
	bodyGroup.add(dockBase);

	// Glowing cyan holographic projector slit
	const emitterMat = new THREE.MeshBasicMaterial({
		color: "#38BDF8",
		transparent: true,
		opacity: 0.9,
	});
	const emitterBar = new THREE.Mesh(
		new THREE.BoxGeometry(1.86, 0.04, 0.14),
		emitterMat,
	);
	emitterBar.position.set(0, P.height + 0.19, 0.04);
	bodyGroup.add(emitterBar);

	// Subtle translucent holo projection cone rising from emitter to screen
	const beamMat = new THREE.MeshBasicMaterial({
		color: "#38BDF8",
		transparent: true,
		opacity: 0.14,
		side: THREE.DoubleSide,
		depthWrite: false,
	});
	const beamPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.42), beamMat);
	beamPlane.position.set(0, P.height + 0.38, 0.04);
	bodyGroup.add(beamPlane);

	// Floating Holographic Widescreen Display Assembly
	const screenHolder = new THREE.Group();
	screenHolder.position.set(0, P.height + 1.28, 0.02);
	screenHolder.rotation.x = -0.1;
	bodyGroup.add(screenHolder);

	// Dynamic 1024x640 high-DPI CanvasTexture for real live headlines in 3D space
	const canvas = document.createElement("canvas");
	canvas.width = 1024;
	canvas.height = 640;
	const ctx2d = canvas.getContext("2d");
	if (ctx2d) {
		renderHoloScreen(ctx2d, canvas.width, canvas.height, [], 0);
	}
	const screenTex = new THREE.CanvasTexture(canvas);
	screenTex.colorSpace = THREE.SRGBColorSpace;
	screenTex.anisotropy = 4;
	screenTex.needsUpdate = true;

	// Sleek dark metallic bezel backing
	const bezelMesh = new THREE.Mesh(
		new THREE.BoxGeometry(2.74, 1.74, 0.065),
		mats.deep,
	);
	bezelMesh.castShadow = true;
	screenHolder.add(bezelMesh);

	// Glowing top & bottom frame rails
	const topRail = new THREE.Mesh(
		new THREE.BoxGeometry(2.78, 0.045, 0.085),
		mats.accent,
	);
	topRail.position.y = 0.87;
	const botRail = new THREE.Mesh(
		new THREE.BoxGeometry(2.78, 0.045, 0.085),
		mats.accent,
	);
	botRail.position.y = -0.87;
	screenHolder.add(topRail, botRail);

	// Front & back glowing holographic display faces
	const screenMat = new THREE.MeshBasicMaterial({
		map: screenTex,
		toneMapped: false,
	});
	const frontFace = new THREE.Mesh(
		new THREE.PlaneGeometry(2.62, 1.62),
		screenMat,
	);
	frontFace.position.z = 0.036;
	frontFace.userData.holoScreenNode = true;
	screenHolder.add(frontFace);

	const backMat = new THREE.MeshBasicMaterial({
		map: screenTex,
		transparent: true,
		opacity: 0.45,
		toneMapped: false,
	});
	const backFace = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 1.62), backMat);
	backFace.rotation.y = Math.PI;
	backFace.position.z = -0.036;
	backFace.userData.holoScreenNode = true;
	screenHolder.add(backFace);

	// Typed 3D Cable Ports matching SPECIAL_NODES["intel-reader-display"]
	const inPorts = buildReaderPorts(
		root,
		mats.trim,
		palette.accent,
		spec.inputs,
		"in",
	);
	const outPorts = buildReaderPorts(
		root,
		mats.trim,
		palette.accent,
		spec.outputs,
		"out",
	);

	let lastFingerprint = "";
	const updateReaderData = (items: WorldIntelItem[], activeIndex: number) => {
		if (!ctx2d) return;
		const safeIdx =
			items.length > 0
				? ((activeIndex % items.length) + items.length) % items.length
				: 0;
		const cur = items[safeIdx];
		const fp = `${items.length}|${safeIdx}|${cur?.id ?? "none"}|${cur?.title ?? ""}`;
		if (fp === lastFingerprint) return;
		lastFingerprint = fp;
		renderHoloScreen(ctx2d, canvas.width, canvas.height, items, safeIdx);
		screenTex.needsUpdate = true;
	};

	const baseScreenY = P.height + 1.28;
	const tickReader = (t: number) => {
		screenHolder.position.y = baseScreenY + Math.sin(t * 2.1) * 0.035;
		beamMat.opacity = 0.11 + Math.sin(t * 3.4) * 0.04;
	};

	const bodyBox = new THREE.Box3().setFromObject(bodyGroup);
	const fullBox = new THREE.Box3().setFromObject(root);
	const s = Math.max(
		fullBox.max.x - fullBox.min.x,
		fullBox.max.y - fullBox.min.y,
		fullBox.max.z - fullBox.min.z,
	);

	return {
		root,
		body: bodyGroup,
		mats,
		palette,
		ports: [...inPorts, ...outPorts],
		parts: [screenHolder, emitterBar],
		top: new THREE.Vector3(0, fullBox.max.y + 0.08, 0),
		spin: { target: screenHolder, axis: "y" },
		extent: { s, y0: fullBox.min.y, y1: fullBox.max.y },
		bodyBox,
		ctx: gsap.context(() => {}),
		stateTween: null,
		disposeCustom: () => {
			screenTex.dispose();
			const geos = new Set<THREE.BufferGeometry>();
			root.traverse((o) => {
				if ((o as THREE.Mesh).geometry) {
					geos.add((o as THREE.Mesh).geometry);
				}
			});
			geos.forEach((g) => g.dispose());
		},
		updateReaderData,
		tickReader,
	};
}
