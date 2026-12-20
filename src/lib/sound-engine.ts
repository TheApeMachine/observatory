/**
 * Procedural Spatial Web Audio Soundscape for Observatory OS.
 * Zero external audio assets — synthesizes warm, restrained, cinematic sci-fi
 * tactile feedback (sub-thumps, crystalline chimes, radar sweeps, magnetic clicks).
 */
export class ObservatorySoundEngine {
	private ctx: AudioContext | null = null;
	private enabled = true;

	setEnabled(on: boolean) {
		this.enabled = on;
	}

	isEnabled() {
		return this.enabled;
	}

	private ensureCtx(): AudioContext | null {
		if (!this.enabled || typeof window === "undefined") return null;
		if (!this.ctx) {
			const Ctor =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext })
					.webkitAudioContext;
			if (!Ctor) return null;
			try {
				this.ctx = new Ctor();
			} catch {
				return null;
			}
		}
		if (this.ctx.state === "suspended") {
			void this.ctx.resume().catch(() => {});
		}
		return this.ctx;
	}

	private tone(
		freqStart: number,
		freqEnd: number,
		duration: number,
		gainPeak: number,
		type: OscillatorType = "sine",
		delay = 0,
		pan = 0,
	) {
		const ctx = this.ensureCtx();
		if (!ctx) return;
		const now = ctx.currentTime + delay;

		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = type;
		osc.frequency.setValueAtTime(freqStart, now);
		if (freqEnd !== freqStart) {
			osc.frequency.exponentialRampToValueAtTime(
				Math.max(20, freqEnd),
				now + duration,
			);
		}

		gain.gain.setValueAtTime(0.0001, now);
		gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.014);
		gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

		if (typeof ctx.createStereoPanner === "function") {
			const panner = ctx.createStereoPanner();
			panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
			osc.connect(gain).connect(panner).connect(ctx.destination);
		} else {
			osc.connect(gain).connect(ctx.destination);
		}

		osc.start(now);
		osc.stop(now + duration + 0.02);
	}

	/** Warm resonant drop-in thump + crystal harmonic when a 3D node materializes */
	playSpawn(pan = 0) {
		this.tone(135, 58, 0.24, 0.11, "sine", 0, pan);
		this.tone(523.25, 783.99, 0.28, 0.055, "triangle", 0.05, pan);
		this.tone(1046.5, 1046.5, 0.22, 0.03, "sine", 0.11, pan);
	}

	/** Crisp magnetic port snap + ascending fifth when a 3D cable connects */
	playConnect(pan = 0) {
		this.tone(440, 659.25, 0.14, 0.06, "triangle", 0, pan);
		this.tone(880, 987.77, 0.18, 0.04, "sine", 0.06, pan);
	}

	/** Soft low neural hum pulse when an agent starts a Responses API turn */
	playThinking() {
		this.tone(196, 220, 0.28, 0.04, "sine", 0, -0.15);
		this.tone(293.66, 329.63, 0.32, 0.028, "triangle", 0.06, 0.15);
	}

	/** Sleek skyward sonar sweep when an external web/news/HTTP uplink fires */
	playUplink() {
		this.tone(420, 1280, 0.34, 0.05, "sine", 0, 0);
		this.tone(840, 1680, 0.26, 0.028, "triangle", 0.08, 0.2);
	}

	/** Golden dual chime when one robot delegates a mission to a peer robot */
	playDelegate() {
		this.tone(587.33, 880, 0.18, 0.055, "triangle", 0, -0.2);
		this.tone(880, 1174.66, 0.22, 0.05, "sine", 0.09, 0.2);
	}

	/** Subtle tactical double ping when a globe alert or quake pins */
	playAlert() {
		this.tone(740, 740, 0.11, 0.06, "triangle", 0, 0);
		this.tone(987.77, 987.77, 0.14, 0.055, "triangle", 0.13, 0);
	}

	/** Pleasant 3-note cinematic completion chord */
	playComplete() {
		this.tone(523.25, 523.25, 0.24, 0.045, "sine", 0, -0.15);
		this.tone(659.25, 659.25, 0.26, 0.045, "sine", 0.07, 0);
		this.tone(783.99, 783.99, 0.34, 0.05, "triangle", 0.14, 0.15);
	}

	/** Delicate tactile detent click when rotating the 3D Circular Ring */
	playRingTick() {
		this.tone(920, 540, 0.045, 0.035, "triangle", 0, 0);
	}

	/** Gentle airy chime when microphone arms / disarms */
	playMicStart() {
		this.tone(520, 780, 0.14, 0.055, "sine", 0, 0);
	}

	playMicStop() {
		this.tone(680, 440, 0.12, 0.045, "sine", 0, 0);
	}

	dispose() {
		if (this.ctx) {
			void this.ctx.close().catch(() => {});
			this.ctx = null;
		}
	}
}
