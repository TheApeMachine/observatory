/**
 * Leap 1 — The "Napkin-to-Hologram" Loop (Physical Reality Coupling).
 *
 * Opt-in single-frame webcam / iPhone Continuity Camera glance, opt-in
 * monitor/screen glance, and optional local Home Assistant / Matter lighting bridge.
 * Camera/screen tracks are stopped immediately after grabbing one frame.
 */

export interface VisionGlanceResult {
	ok: boolean;
	imageDataUrl?: string;
	width?: number;
	height?: number;
	error?: string;
}

async function grabSingleFrameFromStream(
	stream: MediaStream,
	maxWidth = 1280,
): Promise<VisionGlanceResult> {
	const video = document.createElement("video");
	video.srcObject = stream;
	video.muted = true;
	video.playsInline = true;
	try {
		await video.play();
		// Wait briefly for camera auto-exposure to settle
		await new Promise<void>((r) => window.setTimeout(r, 220));
		const vw = video.videoWidth || 1280;
		const vh = video.videoHeight || 720;
		const scale = vw > maxWidth ? maxWidth / vw : 1;
		const w = Math.max(1, Math.round(vw * scale));
		const h = Math.max(1, Math.round(vh * scale));
		const canvas = document.createElement("canvas");
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext("2d");
		if (!ctx) return { ok: false, error: "Canvas 2D context unavailable." };
		ctx.drawImage(video, 0, 0, w, h);
		const imageDataUrl = canvas.toDataURL("image/jpeg", 0.84);
		return { ok: true, imageDataUrl, width: w, height: h };
	} finally {
		video.pause();
		video.srcObject = null;
		for (const track of stream.getTracks()) track.stop();
	}
}

/** Grab a single frame from the desk webcam or iPhone Continuity Camera. */
export async function captureWebcamFrame(): Promise<VisionGlanceResult> {
	if (
		typeof navigator === "undefined" ||
		!navigator.mediaDevices?.getUserMedia
	) {
		return { ok: false, error: "Camera API unavailable in this browser." };
	}
	try {
		const stream = await navigator.mediaDevices.getUserMedia({
			video: { width: { ideal: 1280 }, height: { ideal: 720 } },
			audio: false,
		});
		return await grabSingleFrameFromStream(stream, 1280);
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Could not open camera.",
		};
	}
}

/** Grab a single frame from another monitor / window via getDisplayMedia. */
export async function captureScreenGlance(): Promise<VisionGlanceResult> {
	if (
		typeof navigator === "undefined" ||
		!navigator.mediaDevices?.getDisplayMedia
	) {
		return { ok: false, error: "Screen capture API unavailable in this browser." };
	}
	try {
		const stream = await navigator.mediaDevices.getDisplayMedia({
			video: { width: { ideal: 1600 }, height: { ideal: 1000 } },
			audio: false,
		});
		return await grabSingleFrameFromStream(stream, 1440);
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Screen glance cancelled.",
		};
	}
}

export type RoomLightingScene =
	| "eclipse"
	| "warm_tungsten"
	| "approval_pulse"
	| "daylight"
	| "midnight";

/**
 * Best-effort physical room lighting coupling (Matter / Home Assistant / Hue webhook).
 * Silently no-ops if no local roomBridgeUrl is configured.
 */
export async function triggerRoomLightingBridge(
	bridgeUrl: string | undefined,
	scene: RoomLightingScene,
	meta?: { durationMin?: number; reason?: string },
): Promise<{ sent: boolean; detail: string }> {
	const clean = (bridgeUrl ?? "").trim();
	if (!clean) {
		return {
			sent: false,
			detail: `Shifted 3D Observatory dome to ${scene} (no physical Matter/Hue bridge URL configured).`,
		};
	}
	try {
		const res = await fetch(clean, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				source: "observatory-os",
				scene,
				durationMin: meta?.durationMin,
				reason: meta?.reason,
				at: Date.now(),
			}),
		});
		return {
			sent: res.ok,
			detail: res.ok
				? `Synced physical room lighting (${scene}) via ${clean}.`
				: `Room bridge returned HTTP ${res.status}.`,
		};
	} catch {
		return {
			sent: false,
			detail: `Shifted 3D dome to ${scene}; physical room bridge unreachable.`,
		};
	}
}
