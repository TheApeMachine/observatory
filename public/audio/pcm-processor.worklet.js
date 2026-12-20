/**
 * AudioWorkletProcessor that captures native browser microphone audio
 * (typically 48 kHz or 44.1 kHz Float32) and downsamples it to 24 kHz mono
 * signed 16-bit LE PCM frames (1920 samples = 80 ms, matching Kyutai Mimi).
 */
class Pcm24kProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.targetRate = 24000;
		this.frameSize = 1920; // 80 ms @ 24 kHz
		this.outBuf = new Int16Array(this.frameSize);
		this.outIdx = 0;
		this.phase = 0;
		this.lpState = 0;
		this.sumSq = 0;
		this.rmsCount = 0;
		// Simple one-pole low-pass cutoff near Nyquist of 24 kHz (~10.5 kHz)
		const dt = 1 / sampleRate;
		const rc = 1 / (2 * Math.PI * 10500);
		this.lpAlpha = Math.min(1, dt / (rc + dt));
	}

	process(inputs) {
		const input = inputs[0];
		if (!input || !input[0] || input[0].length === 0) return true;
		const ch = input[0];
		const ratio = sampleRate / this.targetRate;

		for (let i = 0; i < ch.length; i++) {
			const s = ch[i];
			this.lpState += this.lpAlpha * (s - this.lpState);
		}

		// Linear resampling with filtered stream buffer
		let pos = this.phase;
		while (pos < ch.length) {
			const idx = Math.floor(pos);
			const frac = pos - idx;
			const a = ch[idx] ?? 0;
			const b = ch[Math.min(idx + 1, ch.length - 1)] ?? a;
			const val = a + (b - a) * frac;
			const clamped = Math.max(-1, Math.min(1, val));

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
		this.phase = pos - ch.length;
		return true;
	}
}

registerProcessor("pcm-24k-processor", Pcm24kProcessor);
