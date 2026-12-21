/**
 * Transparent 3D Holographic Glass Status Screen for Observatory OS nodes.
 *
 * Replaces permanent floating 2D HTML pill labels (`iso-node-pill`) with crisp,
 * low-profile translucent glass panels directly in 3D space—matching the look
 * of the `intel-reader-display` holographic display sheet.
 *
 * Redraws its `CanvasTexture` strictly when title, status, badge, error text,
 * or selection state changes (zero per-frame canvas overhead).
 */

import * as THREE from "three";
import type { RuntimeStatus } from "./graph-ir";

export interface HoloScreenUpdate {
	title: string;
	status: RuntimeStatus;
	subBadge?: string;
	errorText?: string;
	selected: boolean;
}

export interface NodeHoloScreenHandle {
	group: THREE.Group;
	update: (info: HoloScreenUpdate, cameraPos: THREE.Vector3, holderPos: THREE.Vector3) => void;
	dispose: () => void;
}

const CANVAS_W = 512;
const CANVAS_H = 148;
const PLANE_W = 1.98;
const PLANE_H = 0.57;

const STATUS_STYLE: Record<
	RuntimeStatus,
	{ accent: string; dot: string; label: string; glow: string }
> = {
	idle: {
		accent: "#38BDF8",
		dot: "#60A5FA",
		label: "IDLE",
		glow: "rgba(56, 189, 248, 0.28)",
	},
	streaming: {
		accent: "#34D399",
		dot: "#34D399",
		label: "LIVE",
		glow: "rgba(52, 211, 153, 0.34)",
	},
	thinking: {
		accent: "#A78BFA",
		dot: "#C4B5FD",
		label: "THINK",
		glow: "rgba(167, 139, 250, 0.38)",
	},
	retrieving: {
		accent: "#22D3EE",
		dot: "#67E8F9",
		label: "FETCH",
		glow: "rgba(34, 211, 238, 0.36)",
	},
	tool_calling: {
		accent: "#FBBF24",
		dot: "#FDE047",
		label: "TOOL",
		glow: "rgba(251, 191, 36, 0.36)",
	},
	mutating_graph: {
		accent: "#FB923C",
		dot: "#FDBA74",
		label: "BUILD",
		glow: "rgba(251, 146, 60, 0.42)",
	},
	awaiting_approval: {
		accent: "#FBBF24",
		dot: "#FDE047",
		label: "CHECK",
		glow: "rgba(251, 191, 36, 0.38)",
	},
	error: {
		accent: "#EF4444",
		dot: "#F87171",
		label: "ERR",
		glow: "rgba(239, 68, 68, 0.48)",
	},
};

function drawRoundRect(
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

function truncate(
	ctx: CanvasRenderingContext2D,
	text: string,
	maxW: number,
): string {
	const clean = text.trim();
	if (ctx.measureText(clean).width <= maxW) return clean;
	let out = clean;
	while (out.length > 3 && ctx.measureText(`${out}…`).width > maxW) {
		out = out.slice(0, -1);
	}
	return `${out}…`;
}

export function createNodeHoloScreen(plinthHalf: number): NodeHoloScreenHandle {
	const group = new THREE.Group();
	group.name = "node-holo-screen";

	const canvas = document.createElement("canvas");
	canvas.width = CANVAS_W;
	canvas.height = CANVAS_H;
	const ctx = canvas.getContext("2d");

	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;

	const geo = new THREE.PlaneGeometry(PLANE_W, PLANE_H);
	const mat = new THREE.MeshBasicMaterial({
		map: texture,
		transparent: true,
		opacity: 0.94,
		depthWrite: false,
		side: THREE.DoubleSide,
	});
	const mesh = new THREE.Mesh(geo, mat);
	// Tilt back gently like a floating holographic console plate
	mesh.rotation.x = -0.34;
	group.add(mesh);

	let lastSig = "";
	let lastDistLod: "far" | "near" = "near";
	const sparkHistory = new Float32Array(24);
	let sparkIdx = 0;
	let lastSparkSampleAt = 0;
	const offsetDir = new THREE.Vector3();
	const targetScaleVec = new THREE.Vector3(1, 1, 1);

	const redraw = (info: HoloScreenUpdate, isFar: boolean) => {
		if (!ctx) return;
		ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

		const st = STATUS_STYLE[info.status] ?? STATUS_STYLE.idle;
		const isError = info.status === "error" || Boolean(info.errorText);
		const borderCol = isError
			? "rgba(248, 113, 113, 0.85)"
			: info.selected
				? st.accent
				: "rgba(125, 211, 252, 0.34)";

		// Translucent glass sheet backing
		const bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
		if (isError) {
			bgGrad.addColorStop(0, "rgba(69, 10, 10, 0.56)");
			bgGrad.addColorStop(1, "rgba(24, 6, 12, 0.44)");
		} else if (info.selected) {
			bgGrad.addColorStop(0, "rgba(14, 28, 52, 0.62)");
			bgGrad.addColorStop(1, "rgba(8, 16, 34, 0.48)");
		} else {
			bgGrad.addColorStop(0, "rgba(12, 20, 38, 0.42)");
			bgGrad.addColorStop(1, "rgba(7, 11, 24, 0.28)");
		}
		drawRoundRect(ctx, 8, 8, CANVAS_W - 16, CANVAS_H - 16, 18);
		ctx.fillStyle = bgGrad;
		ctx.fill();

		// Subtle luminous glass edge highlight
		ctx.lineWidth = info.selected || isError ? 3 : 2;
		ctx.strokeStyle = borderCol;
		ctx.stroke();

		// Top hairline accent bar
		ctx.fillStyle = isError ? "#F87171" : st.accent;
		ctx.globalAlpha = info.selected || isError ? 0.92 : 0.62;
		drawRoundRect(ctx, 26, 10, 96, 4, 2);
		ctx.fill();
		ctx.globalAlpha = 1;

		// Subtle scanline texture
		ctx.fillStyle = "rgba(148, 210, 255, 0.035)";
		for (let y = 22; y < CANVAS_H - 14; y += 8) {
			ctx.fillRect(14, y, CANVAS_W - 28, 1);
		}

		// Status dot
		ctx.beginPath();
		ctx.arc(38, 56, 9, 0, Math.PI * 2);
		ctx.fillStyle = isError ? "#EF4444" : st.dot;
		ctx.shadowColor = isError ? "#EF4444" : st.accent;
		ctx.shadowBlur = 12;
		ctx.fill();
		ctx.shadowBlur = 0;

		// Node title
		ctx.font = "600 28px ui-sans-serif, -apple-system, BlinkMacSystemFont, sans-serif";
		ctx.fillStyle = "rgba(241, 245, 249, 0.96)";
		const titleMaxW = CANVAS_W - 84;
		ctx.fillText(truncate(ctx, info.title, titleMaxW), 62, 65);

		// Bottom status / telemetry / error line (simplified in far LOD)
		if (isFar && !info.selected && !isError) {
			ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
			ctx.fillStyle = st.accent;
			ctx.fillText(st.label, 62, 110);
			texture.needsUpdate = true;
			return;
		}

		const detailText = isError
			? (info.errorText?.trim() || info.subBadge || "ERROR").toUpperCase()
			: (info.subBadge?.trim() || st.label).toUpperCase();

		ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(28, 86);
		ctx.lineTo(CANVAS_W - 28, 86);
		ctx.stroke();

		ctx.font = "700 19px ui-monospace, SFMono-Regular, Menlo, monospace";
		ctx.fillStyle = isError
			? "#FCA5A5"
			: info.selected
				? st.accent
				: "rgba(186, 230, 253, 0.85)";
		ctx.fillText(truncate(ctx, detailText, CANVAS_W - 180), 30, 118);

		// Compact live sparkline waveform on right edge of active/streaming panels
		const sx0 = CANVAS_W - 140;
		const sw = 108;
		const syMid = 112;
		ctx.strokeStyle = isError ? "rgba(248,113,113,0.72)" : st.accent;
		ctx.globalAlpha = info.status === "idle" && !info.selected ? 0.35 : 0.85;
		ctx.lineWidth = 2.2;
		ctx.beginPath();
		for (let i = 0; i < sparkHistory.length; i++) {
			const val = sparkHistory[(sparkIdx + i) % sparkHistory.length];
			const px = sx0 + (i / (sparkHistory.length - 1)) * sw;
			const py = syMid - (val - 0.35) * 26;
			if (i === 0) ctx.moveTo(px, py);
			else ctx.lineTo(px, py);
		}
		ctx.stroke();
		ctx.globalAlpha = 1;

		texture.needsUpdate = true;
	};

	return {
		group,
		update: (info, cameraPos, holderPos) => {
			// Position at the camera-facing front lip of the plinth so it reads in true 3D
			// perspective from any orbit angle without overlapping the robot or head.
			offsetDir.set(
				cameraPos.x - holderPos.x,
				0,
				cameraPos.z - holderPos.z,
			);
			const len = offsetDir.length();
			if (len > 0.001) {
				offsetDir.divideScalar(len);
				const dist = plinthHalf + 0.34;
				group.position.set(
					offsetDir.x * dist,
					info.selected ? 0.56 : 0.42,
					offsetDir.z * dist,
				);
				group.rotation.y = Math.atan2(offsetDir.x, offsetDir.z);
			}

			const scale = info.selected ? 1.12 : 0.96;
			targetScaleVec.setScalar(scale);
			group.scale.lerp(targetScaleVec, 0.2);

			const camDist = cameraPos.distanceTo(holderPos);
			const isFar = camDist > 22 && !info.selected;
			const nextLod: "far" | "near" = isFar ? "far" : "near";

			// Update mini throughput sparkline smoothly on active nodes (~3 Hz)
			const nowMs = performance.now();
			const activeEnergy =
				info.status === "streaming" || info.status === "mutating_graph"
					? 0.72 + Math.sin(nowMs * 0.008) * 0.2
					: info.status === "thinking" || info.status === "retrieving" || info.status === "tool_calling"
						? 0.56 + Math.sin(nowMs * 0.011) * 0.25
						: info.status === "error"
							? 0.15 + Math.random() * 0.45
							: 0.22;
			let sparkTick = 0;
			if (!isFar && nowMs - lastSparkSampleAt > 360) {
				lastSparkSampleAt = nowMs;
				sparkHistory[sparkIdx] = activeEnergy;
				sparkIdx = (sparkIdx + 1) % sparkHistory.length;
				sparkTick = info.status === "idle" ? 0 : Math.floor(nowMs / 360);
			}

			const sig = `${info.title}|${info.status}|${info.subBadge ?? ""}|${info.errorText ?? ""}|${info.selected ? 1 : 0}|${nextLod}|${sparkTick}`;
			if (sig !== lastSig || nextLod !== lastDistLod) {
				lastSig = sig;
				lastDistLod = nextLod;
				redraw(info, isFar);
			}
		},
		dispose: () => {
			geo.dispose();
			mat.dispose();
			texture.dispose();
		},
	};
}
