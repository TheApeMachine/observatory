/**
 * Head-Coupled Off-Axis Perspective ("Fish-Tank VR / 3D Window Mode")
 *
 * 100% local, zero-cloud webcam eye tracker using MediaPipe FaceLandmarker
 * hosted in `/public/mediapipe/` + Casiez's 1€ Filter + Kooima's generalized
 * off-axis perspective projection math.
 */

export interface HeadPose {
	/** Normalized horizontal eye offset from calibrated center (~[-0.65, +0.65]) */
	nx: number;
	/** Normalized vertical eye offset from calibrated center (~[-0.55, +0.55]) */
	ny: number;
	/** Relative viewing distance (1.0 = calibrated rest distance, <1 closer, >1 farther) */
	nz: number;
	/** True when a face is actively tracked */
	tracking: boolean;
	/** Timestamp of last valid face detection (ms) */
	lastSeenAt: number;
}

export interface OffAxisFrustumParams {
	/** Distance from base camera to OrbitControls target */
	targetDist: number;
	/** Base camera vertical FOV in degrees */
	fovDeg: number;
	/** Viewport width / height */
	aspect: number;
	/** Camera near clip plane */
	near: number;
	/** Camera far clip plane */
	far: number;
	/** Smoothed head pose */
	pose: Pick<HeadPose, "nx" | "ny" | "nz">;
	/** Parallax multiplier (default 1.0) */
	strength?: number;
	/** Fraction of targetDist where the virtual zero-parallax glass sits (default 0.82) */
	glassPlaneRatio?: number;
}

export interface OffAxisFrustumResult {
	/** Distance from base camera to virtual glass plane */
	glassDist: number;
	halfW: number;
	halfH: number;
	/** Eye translation in camera-local space */
	ex: number;
	ey: number;
	ez: number;
	/** Asymmetric frustum bounds at `near` for THREE.Matrix4.makePerspective(left, right, top, bottom, near, far) */
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/**
 * Pure Kooima / Johnny Chung Lee off-axis asymmetric frustum calculation.
 * Keeps all 4 corners of the virtual monitor glass locked 1:1 to screen bezels
 * while translating the camera eye without rotating it.
 */
export function computeOffAxisFrustum(
	p: OffAxisFrustumParams,
): OffAxisFrustumResult {
	const strength = p.strength ?? 1.0;
	const glassRatio = p.glassPlaneRatio ?? 0.82;
	const glassDist = Math.max(4, p.targetDist * glassRatio);
	const halfH = glassDist * Math.tan(((p.fovDeg * Math.PI) / 180) * 0.5);
	const halfW = halfH * Math.max(0.2, p.aspect);

	const clampedNx = Math.max(-0.75, Math.min(0.75, p.pose.nx));
	const clampedNy = Math.max(-0.65, Math.min(0.65, p.pose.ny));
	const clampedNz = Math.max(0.55, Math.min(1.65, p.pose.nz));

	const ex = clampedNx * (halfW * 2.0) * strength;
	const ey = clampedNy * (halfH * 2.0) * strength;
	// Scale depth delta gently around 1.0 by strength so z-parallax feels natural
	const ezRatio = 1 + (clampedNz - 1) * strength;
	const ez = Math.max(glassDist * 0.45, glassDist * ezRatio);

	const k = p.near / ez;
	return {
		glassDist,
		halfW,
		halfH,
		ex,
		ey,
		ez,
		left: k * (-halfW - ex),
		right: k * (halfW - ex),
		top: k * (halfH - ey),
		bottom: k * (-halfH - ey),
	};
}

/**
 * Casiez et al. (2012) One-Euro Filter (1€ Filter):
 * Rock-solid low-jitter at rest, low-latency responsiveness during quick head leans.
 */
export class OneEuroFilter {
	private minCutoff: number;
	private beta: number;
	private dCutoff: number;
	private xPrev: number | null = null;
	private dxPrev = 0;
	private tPrev: number | null = null;

	constructor(minCutoff = 1.4, beta = 0.35, dCutoff = 1.0) {
		this.minCutoff = minCutoff;
		this.beta = beta;
		this.dCutoff = dCutoff;
	}

	private alpha(cutoff: number, dt: number): number {
		const tau = 1 / (2 * Math.PI * cutoff);
		return 1 / (1 + tau / dt);
	}

	reset(): void {
		this.xPrev = null;
		this.dxPrev = 0;
		this.tPrev = null;
	}

	filter(x: number, timestampSec: number): number {
		if (this.xPrev === null || this.tPrev === null) {
			this.xPrev = x;
			this.tPrev = timestampSec;
			return x;
		}
		const dt = Math.max(1 / 240, timestampSec - this.tPrev);
		this.tPrev = timestampSec;

		const dx = (x - this.xPrev) / dt;
		const aD = this.alpha(this.dCutoff, dt);
		const dxHat = aD * dx + (1 - aD) * this.dxPrev;
		this.dxPrev = dxHat;

		const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
		const a = this.alpha(cutoff, dt);
		const xHat = a * x + (1 - a) * this.xPrev;
		this.xPrev = xHat;
		return xHat;
	}
}

interface RawEyeSample {
	/** 0..1 normalized webcam frame coordinates (unmirrored) */
	cx: number;
	cy: number;
	/** Inter-ocular distance in normalized width units */
	ipd: number;
}

/**
 * Extracts eye-midpoint and inter-ocular distance from MediaPipe 478-point face landmarks.
 * Prefers iris centers (468 & 473); falls back to eye-corner midpoints (33/133 & 362/263).
 */
export function extractEyeSampleFromLandmarks(
	landmarks: Array<{ x: number; y: number; z?: number }>,
): RawEyeSample | null {
	if (!landmarks || landmarks.length < 363) return null;
	let lx: number;
	let ly: number;
	let rx: number;
	let ry: number;
	if (landmarks.length >= 474 && landmarks[468] && landmarks[473]) {
		lx = landmarks[468].x;
		ly = landmarks[468].y;
		rx = landmarks[473].x;
		ry = landmarks[473].y;
	} else {
		const lOut = landmarks[33];
		const lIn = landmarks[133];
		const rIn = landmarks[362];
		const rOut = landmarks[263];
		if (!lOut || !lIn || !rIn || !rOut) return null;
		lx = (lOut.x + lIn.x) * 0.5;
		ly = (lOut.y + lIn.y) * 0.5;
		rx = (rOut.x + rIn.x) * 0.5;
		ry = (rOut.y + rIn.y) * 0.5;
	}
	const cx = (lx + rx) * 0.5;
	const cy = (ly + ry) * 0.5;
	const ipd = Math.hypot(rx - lx, ry - ly);
	if (!Number.isFinite(ipd) || ipd < 0.015) return null;
	return { cx, cy, ipd };
}

export class HeadTrackerController {
	private stream: MediaStream | null = null;
	private video: HTMLVideoElement | null = null;
	private landmarker: {
		detectForVideo: (
			video: HTMLVideoElement,
			timestampMs: number,
		) => { faceLandmarks?: Array<Array<{ x: number; y: number; z?: number }>> };
		close: () => void;
	} | null = null;
	private rafId: number | null = null;
	private running = false;
	private lastVideoTime = -1;

	private filterX = new OneEuroFilter(1.2, 0.42, 1.0);
	private filterY = new OneEuroFilter(1.2, 0.42, 1.0);
	private filterZ = new OneEuroFilter(0.9, 0.25, 1.0);

	private restSample: RawEyeSample | null = null;
	private lastRawSample: RawEyeSample | null = null;

	private pose: HeadPose = {
		nx: 0,
		ny: 0,
		nz: 1.0,
		tracking: false,
		lastSeenAt: 0,
	};

	private onStatusChange?: (status: {
		active: boolean;
		tracking: boolean;
		detail?: string;
	}) => void;

	constructor(
		onStatusChange?: (status: {
			active: boolean;
			tracking: boolean;
			detail?: string;
		}) => void,
	) {
		this.onStatusChange = onStatusChange;
	}

	isActive(): boolean {
		return this.running;
	}

	/** Synchronous pose getter for zero-overhead 60fps Three.js tick(). */
	getPose(): HeadPose {
		if (
			this.pose.tracking &&
			Date.now() - this.pose.lastSeenAt > 650
		) {
			// Smoothly decay back to neutral if user steps away
			this.pose.nx *= 0.94;
			this.pose.ny *= 0.94;
			this.pose.nz += (1.0 - this.pose.nz) * 0.06;
			if (
				Math.abs(this.pose.nx) < 0.004 &&
				Math.abs(this.pose.ny) < 0.004 &&
				Math.abs(this.pose.nz - 1.0) < 0.005
			) {
				this.pose.nx = 0;
				this.pose.ny = 0;
				this.pose.nz = 1.0;
				this.pose.tracking = false;
				this.onStatusChange?.({ active: this.running, tracking: false });
			}
		}
		return this.pose;
	}

	/** Sets current sitting head position & IPD as neutral (0, 0, 1.0). */
	recenter(): boolean {
		if (!this.lastRawSample) {
			this.restSample = null;
			return false;
		}
		this.restSample = { ...this.lastRawSample };
		this.filterX.reset();
		this.filterY.reset();
		this.filterZ.reset();
		this.pose.nx = 0;
		this.pose.ny = 0;
		this.pose.nz = 1.0;
		return true;
	}

	async start(): Promise<{ ok: boolean; detail: string }> {
		if (this.running) {
			return { ok: true, detail: "3D Window head tracking already active." };
		}
		if (
			typeof navigator === "undefined" ||
			!navigator.mediaDevices?.getUserMedia
		) {
			return {
				ok: false,
				detail: "Webcam access is unavailable in this browser.",
			};
		}

		try {
			this.stream = await navigator.mediaDevices.getUserMedia({
				video: {
					facingMode: "user",
					width: { ideal: 640 },
					height: { ideal: 360 },
					frameRate: { ideal: 60, min: 24 },
				},
				audio: false,
			});
			const video = document.createElement("video");
			video.srcObject = this.stream;
			video.muted = true;
			video.playsInline = true;
			await video.play();
			this.video = video;

			const vision = await import("@mediapipe/tasks-vision");
			const fileset = await vision.FilesetResolver.forVisionTasks(
				"/mediapipe/wasm",
			);

			const createLandmarker = async (delegate: "GPU" | "CPU") =>
				vision.FaceLandmarker.createFromOptions(fileset, {
					baseOptions: {
						modelAssetPath: "/mediapipe/face_landmarker.task",
						delegate,
					},
					runningMode: "VIDEO",
					numFaces: 1,
					minFaceDetectionConfidence: 0.45,
					minFacePresenceConfidence: 0.45,
					minTrackingConfidence: 0.45,
					outputFaceBlendshapes: false,
					outputFacialTransformationMatrixes: false,
				});

			let delegateUsed: "GPU" | "CPU" = "GPU";
			try {
				this.landmarker = await createLandmarker("GPU");
			} catch {
				delegateUsed = "CPU";
				this.landmarker = await createLandmarker("CPU");
			}

			this.running = true;
			this.restSample = null;
			this.lastRawSample = null;
			this.lastVideoTime = -1;
			this.filterX.reset();
			this.filterY.reset();
			this.filterZ.reset();
			this.onStatusChange?.({
				active: true,
				tracking: false,
				detail: `MediaPipe ${delegateUsed}`,
			});
			this.loop();
			return {
				ok: true,
				detail: `3D Window Mode active (local MediaPipe ${delegateUsed} FaceLandmarker).`,
			};
		} catch (err) {
			this.stop();
			return {
				ok: false,
				detail: `Head tracking unavailable: ${err instanceof Error ? err.message : String(err)}`,
			};
		}
	}

	private loop = (): void => {
		if (!this.running) return;
		const video = this.video;
		const lm = this.landmarker;
		if (
			video &&
			lm &&
			video.readyState >= 2 &&
			video.currentTime !== this.lastVideoTime
		) {
			this.lastVideoTime = video.currentTime;
			const nowMs = performance.now();
			try {
				const res = lm.detectForVideo(video, nowMs);
				const firstFace = res.faceLandmarks?.[0];
				const sample = firstFace
					? extractEyeSampleFromLandmarks(firstFace)
					: null;
				if (sample) {
					this.lastRawSample = sample;
					if (!this.restSample) {
						this.restSample = { ...sample };
					}
					const rest = this.restSample;
					// Mirror X so leaning physically left shifts eye left (-nx),
					// invert Y so raising head shifts eye up (+ny).
					const rawNx = -(sample.cx - rest.cx) * 1.45;
					const rawNy = -(sample.cy - rest.cy) * 1.35;
					const rawNz = Math.max(
						0.55,
						Math.min(1.65, rest.ipd / Math.max(0.02, sample.ipd)),
					);

					const tSec = nowMs * 0.001;
					const wasTracking = this.pose.tracking;
					this.pose.nx = this.filterX.filter(rawNx, tSec);
					this.pose.ny = this.filterY.filter(rawNy, tSec);
					this.pose.nz = this.filterZ.filter(rawNz, tSec);
					this.pose.tracking = true;
					this.pose.lastSeenAt = Date.now();
					if (!wasTracking) {
						this.onStatusChange?.({ active: true, tracking: true });
					}
				}
			} catch {
				// Ignore transient WebGL/video frame race
			}
		}
		this.rafId = requestAnimationFrame(this.loop);
	};

	stop(): void {
		this.running = false;
		if (this.rafId !== null) {
			cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
		try {
			this.landmarker?.close();
		} catch {
			// ignore
		}
		this.landmarker = null;
		if (this.stream) {
			for (const tr of this.stream.getTracks()) tr.stop();
			this.stream = null;
		}
		if (this.video) {
			this.video.srcObject = null;
			this.video = null;
		}
		this.restSample = null;
		this.lastRawSample = null;
		this.pose = {
			nx: 0,
			ny: 0,
			nz: 1.0,
			tracking: false,
			lastSeenAt: 0,
		};
		this.onStatusChange?.({ active: false, tracking: false });
	}
}
