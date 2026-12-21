/**
 * AudioWorkletProcessor that captures native browser microphone audio
 * (typically 48 kHz or 44.1 kHz Float32), applies a one-pole anti-alias
 * low-pass filter, carries `prevSample` seamlessly across 128-sample Web Audio
 * render blocks, and downsamples to 24 kHz mono signed 16-bit LE PCM frames
 * (960 samples = 40 ms) for crisp VAD, Smart Turn v3.2, and barge-in response.
 */
class Pcm24kProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.targetRate = 24000;
		this.frameSize = 960; // 40 ms @ 24 kHz
		this.outBuf = new Int16Array(this.frameSize);
		this.outIdx = 0;
		this.phase = 0;
		this.lpState = 0;
		this.prevSample = 0;
		this.filtered = new Float32Array(128);
		this.sumSq = 0;
		this.rmsCount = 0;
		// One-pole low-pass cutoff below 24 kHz Nyquist (~10.5 kHz)
		const dt = 1 / sampleRate;
		const rc = 1 / (2 * Math.PI * 10500);
		this.lpAlpha = Math.min(1, dt / (rc + dt));
	}

	process(inputs) {
		const input = inputs[0];
		if (!input || !input[0] || input[0].length === 0) return true;
		const ch = input[0];
		const len = ch.length;
		const ratio = sampleRate / this.targetRate;

		if (this.filtered.length < len) {
			this.filtered = new Float32Array(len);
		}
		const filt = this.filtered;
		const alpha = this.lpAlpha;
		let lp = this.lpState;
		for (let i = 0; i < len; i++) {
			lp += alpha * (ch[i] - lp);
			filt[i] = lp;
		}
		this.lpState = lp;

		// Linear resampling across block boundaries using `this.prevSample`
		// virtual index -1 maps to `this.prevSample`.
		let pos = this.phase;
		while (pos < len) {
			let val;
			if (pos < 0) {
				const frac = pos + 1; // in [0, 1)
				val = this.prevSample + (filt[0] - this.prevSample) * frac;
			} else {
				const idx = Math.floor(pos);
				const frac = pos - idx;
				const a = filt[idx];
				const b = idx + 1 < len ? filt[idx + 1] : a;
				val = a + (b - a) * frac;
			}
			const clamped = val < -1 ? -1 : val > 1 ? 1 : val;

			this.outBuf[this.outIdx++] =
				clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
			this.sumSq += clamped * clamped;
			this.rmsCount++;

			if (this.outIdx >= this.frameSize) {
				const rms = Math.sqrt(this.sumSq / Math.max(1, this.rmsCount));
				const level = Math.min(1, rms / 0.18);
				const payload = this.outBuf.slice(0);
				this.port.postMessage({ pcm: payload.buffer, level }, [payload.buffer]);
				this.outIdx = 0;
				this.sumSq = 0;
				this.rmsCount = 0;
			}
			pos += ratio;
		}

		this.prevSample = filt[len - 1];
		this.phase = pos - len;
		return true;
	}
}

registerProcessor("pcm-24k-processor", Pcm24kProcessor);
