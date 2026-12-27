/**
 * Leap 5 — Zero-Hardware "Minority Report" Tabletop Hand Gesture Controller.
 *
 * Opt-in local webcam motion/cluster gesture recognizer requiring zero external
 * CDN downloads or hardware sensors:
 *   - palm_freeze      : sustained centered broad motion hold -> freeze room / mute
 *   - pinch_commit     : downward pull centroid trajectory -> solidify Idea Shard
 *   - flick_dismiss    : fast lateral swipe -> flick proposal/shard into void
 *   - two_hand_spread  : symmetric left+right outward motion -> expand Globe / Portal
 */

export type TabletopGesture =
	| "palm_freeze"
	| "pinch_commit"
	| "flick_dismiss"
	| "two_hand_spread";

export interface HandGestureEvent {
	gesture: TabletopGesture;
	pan: number; // -1 left .. +1 right for directional workshop foley
	confidence: number;
	at: number;
}

export class TabletopGestureController {
	private stream: MediaStream | null = null;
	private video: HTMLVideoElement | null = null;
	private canvas: HTMLCanvasElement | null = null;
	private ctx: CanvasRenderingContext2D | null = null;
	private prevLuma: Uint8Array | null = null;
	private raf = 0;
	private active = false;
	private lastFrameAt = 0;
	private lastEmitAt = 0;
	private holdFrames = 0;
	private prevCx = 0.5;
	private prevCy = 0.5;
	private prevSpread = 0;
	private onGesture: (ev: HandGestureEvent) => void;

	constructor(onGesture: (ev: HandGestureEvent) => void) {
		this.onGesture = onGesture;
	}

	get isActive(): boolean {
		return this.active;
	}

	async start(): Promise<{ ok: boolean; error?: string }> {
		if (this.active) return { ok: true };
		if (
			typeof navigator === "undefined" ||
			!navigator.mediaDevices?.getUserMedia
		) {
			return { ok: false, error: "Webcam unavailable for tabletop gestures." };
		}
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				video: { width: { ideal: 160 }, height: { ideal: 120 }, frameRate: { ideal: 15 } },
				audio: false,
			});
			const video = document.createElement("video");
			video.srcObject = stream;
			video.muted = true;
			video.playsInline = true;
			await video.play();

			const canvas = document.createElement("canvas");
			canvas.width = 64;
			canvas.height = 48;
			const ctx = canvas.getContext("2d", { willReadFrequently: true });
			if (!ctx) {
				for (const t of stream.getTracks()) t.stop();
				return { ok: false, error: "2D canvas unavailable." };
			}
			this.stream = stream;
			this.video = video;
			this.canvas = canvas;
			this.ctx = ctx;
			this.prevLuma = null;
			this.active = true;
			this.raf = requestAnimationFrame(this.tick);
			return { ok: true };
		} catch (err) {
			this.stop();
			return {
				ok: false,
				error: err instanceof Error ? err.message : "Could not start gesture webcam.",
			};
		}
	}

	stop(): void {
		this.active = false;
		if (this.raf) {
			cancelAnimationFrame(this.raf);
			this.raf = 0;
		}
		if (this.video) {
			this.video.pause();
			this.video.srcObject = null;
			this.video = null;
		}
		if (this.stream) {
			for (const t of this.stream.getTracks()) t.stop();
			this.stream = null;
		}
		this.canvas = null;
		this.ctx = null;
		this.prevLuma = null;
		this.holdFrames = 0;
	}

	private tick = (now: number): void => {
		if (!this.active || !this.video || !this.ctx || !this.canvas) return;
		this.raf = requestAnimationFrame(this.tick);
		if (now - this.lastFrameAt < 65) return; // ~15 Hz
		this.lastFrameAt = now;

		const w = this.canvas.width;
		const h = this.canvas.height;
		this.ctx.drawImage(this.video, 0, 0, w, h);
		const img = this.ctx.getImageData(0, 0, w, h).data;
		const luma = new Uint8Array(w * h);
		for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
			luma[i] = (img[p] * 77 + img[p + 1] * 150 + img[p + 2] * 29) >> 8;
		}
		const prev = this.prevLuma;
		this.prevLuma = luma;
		if (!prev) return;

		let activeCount = 0;
		let sumX = 0;
		let sumY = 0;
		let leftCount = 0;
		let rightCount = 0;
		let minX = w;
		let maxX = 0;
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const idx = y * w + x;
				if (Math.abs(luma[idx] - prev[idx]) > 24) {
					activeCount++;
					// Mirror X so user's right hand maps to +X
					const mx = w - 1 - x;
					sumX += mx;
					sumY += y;
					if (mx < minX) minX = mx;
					if (mx > maxX) maxX = mx;
					if (mx < w * 0.42) leftCount++;
					if (mx > w * 0.58) rightCount++;
				}
			}
		}

		const coverage = activeCount / (w * h);
		if (coverage < 0.03) {
			this.holdFrames = Math.max(0, this.holdFrames - 1);
			return;
		}
		const cx = sumX / activeCount / w;
		const cy = sumY / activeCount / h;
		const spread = (maxX - minX) / w;
		const dx = cx - this.prevCx;
		const dy = cy - this.prevCy;
		const dSpread = spread - this.prevSpread;
		this.prevCx = cx;
		this.prevCy = cy;
		this.prevSpread = spread;

		if (now - this.lastEmitAt < 1400) return;
		const pan = Math.max(-1, Math.min(1, (cx - 0.5) * 2));

		if (leftCount > 40 && rightCount > 40 && dSpread > 0.16 && spread > 0.62) {
			this.emit("two_hand_spread", 0, 0.86, now);
			return;
		}
		if (Math.abs(dx) > 0.22 && coverage > 0.06) {
			this.emit("flick_dismiss", pan, 0.82, now);
			return;
		}
		if (dy > 0.16 && Math.abs(dx) < 0.12 && coverage > 0.05) {
			this.emit("pinch_commit", pan, 0.8, now);
			return;
		}
		if (coverage > 0.22 && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
			this.holdFrames++;
			if (this.holdFrames >= 6) {
				this.holdFrames = 0;
				this.emit("palm_freeze", 0, 0.88, now);
			}
		} else {
			this.holdFrames = 0;
		}
	};

	private emit(
		gesture: TabletopGesture,
		pan: number,
		confidence: number,
		now: number,
	): void {
		this.lastEmitAt = now;
		this.onGesture({ gesture, pan, confidence, at: Date.now() });
	}
}
