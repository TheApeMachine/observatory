/**
 * Procedural Spatial Web Audio Soundscape for Observatory OS.
 *
 * Zero external audio assets — synthesizes restrained, cinematic sci-fi tactile
 * feedback routed through a shared 1.4s procedural stereo convolution reverb
 * bus (18% wet, 3.5 kHz low-pass) so every node drop, port snap, and uplink
 * feels grounded inside a physical room. Includes an opt-in reactive ambient
 * OS room-tone harmonic bed.
 */
export class ObservatorySoundEngine {
	private ctx: AudioContext | null = null;
	private dryBus: GainNode | null = null;
	private wetSend: GainNode | null = null;
	private enabled = true;
	private ambientOscA: OscillatorNode | null = null;
	private ambientOscB: OscillatorNode | null = null;
	private ambientGain: GainNode | null = null;
	private foleyGain: GainNode | null = null;
	private foleyOscA: OscillatorNode | null = null;
	private foleyOscB: OscillatorNode | null = null;
	private foleyFilter: BiquadFilterNode | null = null;
	private lastEscapementTick = 0;

	setEnabled(on: boolean) {
		this.enabled = on;
		if (!on && this.ambientGain && this.ctx) {
			this.ambientGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
		}
		if (!on && this.foleyGain && this.ctx) {
			this.foleyGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.15);
		}
	}

	isEnabled() {
		return this.enabled;
	}

	/** Opt-in ultra-quiet generative room-tone harmonic bed matching film stock. */
	setAmbientBed(
		on: boolean,
		mood: "idle" | "busy" | "dream" = "idle",
		filmStock: "observatory" | "andor" | "oblivion" = "observatory",
	) {
		if (!on) {
			if (this.ambientGain && this.ctx) {
				this.ambientGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);
			}
			return;
		}
		const ctx = this.ensureCtx();
		if (!ctx || !this.wetSend) return;
		if (!this.ambientOscA) {
			const oscA = ctx.createOscillator();
			const oscB = ctx.createOscillator();
			const filter = ctx.createBiquadFilter();
			const gain = ctx.createGain();
			oscA.type = "sine";
			oscB.type = "triangle";
			filter.type = "lowpass";
			filter.frequency.value = 320;
			gain.gain.value = 0.0001;
			oscA.connect(filter);
			oscB.connect(filter);
			filter.connect(gain);
			gain.connect(this.wetSend);
			oscA.start();
			oscB.start();
			this.ambientOscA = oscA;
			this.ambientOscB = oscB;
			this.ambientGain = gain;
		}
		const now = ctx.currentTime;
		const baseFreq =
			filmStock === "andor"
				? 55
				: filmStock === "oblivion"
					? 73.42
					: mood === "dream"
						? 55
						: mood === "busy"
							? 65.41
							: 58.27;
		const ratio =
			filmStock === "andor"
				? 1.189 // Dorian minor third
				: filmStock === "oblivion"
					? 1.414 // Lydian shimmer
					: 1.5; // Open fifth
		this.ambientOscA.frequency.setTargetAtTime(baseFreq, now, 1.2);
		this.ambientOscB?.frequency.setTargetAtTime(baseFreq * ratio, now, 1.2);
		this.ambientGain?.gain.setTargetAtTime(this.enabled ? 0.014 : 0.0001, now, 0.8);
	}

	/** Automatic sidechain ducking (-18 dB when speaking, smooth 900ms bloom back). */
	duckAmbient(ducked: boolean) {
		if (!this.ambientGain || !this.ctx || !this.enabled) return;
		const now = this.ctx.currentTime;
		const target = ducked ? 0.0018 : 0.014;
		this.ambientGain.gain.setTargetAtTime(target, now, ducked ? 0.08 : 0.45);
	}

	private buildImpulseResponse(ctx: AudioContext, durationSec = 1.4): AudioBuffer {
		const len = Math.floor(ctx.sampleRate * durationSec);
		const buf = ctx.createBuffer(2, len, ctx.sampleRate);
		for (let ch = 0; ch < 2; ch++) {
			const data = buf.getChannelData(ch);
			for (let i = 0; i < len; i++) {
				const t = i / len;
				const decay = Math.pow(1 - t, 2.8);
				data[i] = (Math.random() * 2 - 1) * decay;
			}
		}
		return buf;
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
			const dry = this.ctx.createGain();
			dry.gain.value = 0.86;
			dry.connect(this.ctx.destination);

			const conv = this.ctx.createConvolver();
			conv.buffer = this.buildImpulseResponse(this.ctx, 1.4);
			const lp = this.ctx.createBiquadFilter();
			lp.type = "lowpass";
			lp.frequency.value = 3500;
			const wetGain = this.ctx.createGain();
			wetGain.gain.value = 0.2;
			conv.connect(lp).connect(wetGain).connect(this.ctx.destination);

			const wetSend = this.ctx.createGain();
			wetSend.gain.value = 1.0;
			wetSend.connect(conv);

			this.dryBus = dry;
			this.wetSend = wetSend;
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
		if (!ctx || !this.dryBus || !this.wetSend) return;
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
			osc.connect(gain).connect(panner);
			panner.connect(this.dryBus);
			panner.connect(this.wetSend);
		} else {
			osc.connect(gain);
			gain.connect(this.dryBus);
			gain.connect(this.wetSend);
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

	/** Resonant mechanical lock-in clunk when a Forge Verification Iris passes */
	playGateLock(gateIndex = 0) {
		const pitch = 220 + gateIndex * 85;
		this.tone(pitch * 1.4, pitch * 0.6, 0.12, 0.065, "triangle", 0, 0);
		this.tone(pitch * 2.0, pitch * 2.0, 0.16, 0.032, "sine", 0.04, 0);
	}

	/** Downward tape-stop sweep + low sub release for Chrono-Rewind git rollbacks */
	playRewind() {
		this.tone(620, 92, 0.58, 0.09, "sawtooth", 0, -0.15);
		this.tone(310, 48, 0.65, 0.085, "triangle", 0.05, 0.15);
	}

	/** Whisper-crisp 35ms mechanical Leica shutter click for Hard Director's Cuts */
	playShutter() {
		const ctx = this.ensureCtx();
		if (!ctx || !this.dryBus) return;
		const now = ctx.currentTime;
		const len = Math.max(1, Math.floor(ctx.sampleRate * 0.035));
		const buf = ctx.createBuffer(1, len, ctx.sampleRate);
		const data = buf.getChannelData(0);
		for (let i = 0; i < len; i++) {
			const u = i / len;
			// Crisp dual-curtain mechanical transient
			const env = Math.exp(-u * 14) + (u > 0.38 ? 0.55 * Math.exp(-(u - 0.38) * 18) : 0);
			data[i] = (Math.random() * 2 - 1) * env * 0.32;
		}
		const src = ctx.createBufferSource();
		src.buffer = buf;
		const bp = ctx.createBiquadFilter();
		bp.type = "bandpass";
		bp.frequency.value = 2600;
		bp.Q.value = 1.6;
		const g = ctx.createGain();
		g.gain.value = 0.22;
		src.connect(bp).connect(g).connect(this.dryBus);
		src.start(now);
	}

	/** Single warm distant sonar ping for DMX Incident Red Alert cues */
	playSonarAlert() {
		this.tone(246.94, 240, 1.35, 0.055, "sine", 0, 0);
		this.tone(493.88, 488, 0.9, 0.02, "triangle", 0.02, 0.12);
	}

	/** Soft resolving major-9th chord when Auto-Heal clears an alert */
	playResolveChord() {
		this.tone(261.63, 261.63, 0.95, 0.036, "sine", 0, -0.2);
		this.tone(329.63, 329.63, 0.95, 0.03, "sine", 0.06, -0.05);
		this.tone(392.0, 392.0, 1.05, 0.03, "sine", 0.12, 0.1);
		this.tone(493.88, 493.88, 1.25, 0.024, "triangle", 0.18, 0.22);
		this.tone(587.33, 587.33, 1.35, 0.018, "sine", 0.24, 0.0);
	}

	/**
	 * Distance-gated close-up macro hardware foley (audible only when camDist < 7.5).
	 * Call gently from the render loop; dissolves cleanly to silence as camera pulls back.
	 */
	updateMacroFoley(active: boolean, kind: string | null, proximity: number) {
		const level = active && this.enabled ? Math.max(0, Math.min(1, proximity)) : 0;
		if (level <= 0.01) {
			if (this.foleyGain && this.ctx) {
				this.foleyGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.18);
			}
			return;
		}
		if (!this.ctx || !this.wetSend || this.ctx.state !== "running") return;
		const ctx = this.ctx;
		if (!this.foleyOscA || !this.foleyOscB || !this.foleyGain || !this.foleyFilter) {
			const oscA = ctx.createOscillator();
			const oscB = ctx.createOscillator();
			const filter = ctx.createBiquadFilter();
			const gain = ctx.createGain();
			oscA.type = "sine";
			oscB.type = "triangle";
			filter.type = "bandpass";
			filter.frequency.value = 1100;
			filter.Q.value = 3.2;
			gain.gain.value = 0.0001;
			oscA.connect(filter);
			oscB.connect(filter);
			filter.connect(gain);
			gain.connect(this.wetSend);
			oscA.start();
			oscB.start();
			this.foleyOscA = oscA;
			this.foleyOscB = oscB;
			this.foleyFilter = filter;
			this.foleyGain = gain;
		}
		const now = ctx.currentTime;
		if (kind === "cron-trigger") {
			// Delicate watch-escapement ticks (~4 Hz) when zoomed intimately close
			this.foleyGain.gain.setTargetAtTime(0.0001, now, 0.12);
			if (now - this.lastEscapementTick > 0.25) {
				this.lastEscapementTick = now;
				this.tone(2400, 1400, 0.018, 0.016 * level, "triangle", 0, 0);
			}
			return;
		}
		if (kind === "local-llm-provider") {
			this.foleyOscA.frequency.setTargetAtTime(392, now, 0.25);
			this.foleyOscB.frequency.setTargetAtTime(587.33, now, 0.25);
			this.foleyFilter.frequency.setTargetAtTime(1450, now, 0.25);
			this.foleyGain.gain.setTargetAtTime(0.009 * level, now, 0.2);
		} else if (kind === "world-globe") {
			this.foleyOscA.frequency.setTargetAtTime(523.25, now, 0.3);
			this.foleyOscB.frequency.setTargetAtTime(783.99, now, 0.3);
			this.foleyFilter.frequency.setTargetAtTime(1850, now, 0.3);
			this.foleyGain.gain.setTargetAtTime(0.007 * level, now, 0.22);
		} else {
			this.foleyOscA.frequency.setTargetAtTime(164.8, now, 0.3);
			this.foleyOscB.frequency.setTargetAtTime(246.9, now, 0.3);
			this.foleyFilter.frequency.setTargetAtTime(620, now, 0.3);
			this.foleyGain.gain.setTargetAtTime(0.005 * level, now, 0.22);
		}
	}

	/**
	 * Leap 5 — True Directional Workshop Foley (-1 left flank .. +1 right flank).
	 * Soft mechanical/glass cues panned in stereo space so the operator builds
	 * spatial muscle memory for where teammates finish work before looking.
	 */
	playDirectionalFoley(
		kind: "artifact_click" | "shard_chime" | "gate_pulse" | "gesture_snap",
		pan = 0,
	) {
		const ctx = this.ensureCtx();
		if (!ctx || !this.dryBus || !this.wetSend) return;
		const now = ctx.currentTime;
		const osc = ctx.createOscillator();
		const g = ctx.createGain();
		const clampedPan = Math.max(-1, Math.min(1, pan));
		const panner =
			typeof ctx.createStereoPanner === "function"
				? ctx.createStereoPanner()
				: null;
		if (panner) panner.pan.setValueAtTime(clampedPan, now);

		if (kind === "artifact_click") {
			osc.type = "triangle";
			osc.frequency.setValueAtTime(1480, now);
			osc.frequency.exponentialRampToValueAtTime(620, now + 0.055);
			g.gain.setValueAtTime(0.0001, now);
			g.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
			g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
		} else if (kind === "shard_chime") {
			osc.type = "sine";
			osc.frequency.setValueAtTime(880, now);
			osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.14);
			g.gain.setValueAtTime(0.0001, now);
			g.gain.exponentialRampToValueAtTime(0.032, now + 0.015);
			g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
		} else if (kind === "gate_pulse") {
			osc.type = "sine";
			osc.frequency.setValueAtTime(440, now);
			osc.frequency.exponentialRampToValueAtTime(329.6, now + 0.16);
			g.gain.setValueAtTime(0.0001, now);
			g.gain.exponentialRampToValueAtTime(0.038, now + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
		} else {
			osc.type = "triangle";
			osc.frequency.setValueAtTime(1120, now);
			osc.frequency.exponentialRampToValueAtTime(1760, now + 0.06);
			g.gain.setValueAtTime(0.0001, now);
			g.gain.exponentialRampToValueAtTime(0.036, now + 0.008);
			g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
		}

		osc.connect(g);
		if (panner) {
			g.connect(panner);
			panner.connect(this.dryBus);
			panner.connect(this.wetSend);
		} else {
			g.connect(this.dryBus);
			g.connect(this.wetSend);
		}
		osc.start(now);
		osc.stop(now + 0.25);
	}

	dispose() {
		try {
			this.ambientOscA?.stop();
			this.ambientOscB?.stop();
			this.foleyOscA?.stop();
			this.foleyOscB?.stop();
		} catch {
			// ignore
		}
		this.ambientOscA = null;
		this.ambientOscB = null;
		this.ambientGain = null;
		this.foleyOscA = null;
		this.foleyOscB = null;
		this.foleyFilter = null;
		this.foleyGain = null;
		this.dryBus = null;
		this.wetSend = null;
		if (this.ctx) {
			void this.ctx.close().catch(() => {});
			this.ctx = null;
		}
	}
}
