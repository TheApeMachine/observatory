/**
 * AudioWorkletProcessor emitting 20 ms Float32 mono microphone blocks to the
 * page thread where resampling, AEC settle gating, and Int16 chunking run.
 */
class ObservatoryVoiceCapture extends AudioWorkletProcessor {
	constructor() {
		super();
		this.blockSize = Math.max(128, Math.round(sampleRate / 50));
		this.buf = new Float32Array(this.blockSize);
		this.offset = 0;
	}

	process(inputs) {
		const input = inputs[0];
		if (!input || !input[0] || input[0].length === 0) return true;
		const ch = input[0];
		let i = 0;
		while (i < ch.length) {
			const take = Math.min(ch.length - i, this.blockSize - this.offset);
			this.buf.set(ch.subarray(i, i + take), this.offset);
			this.offset += take;
			i += take;
			if (this.offset >= this.blockSize) {
				const out = this.buf.slice(0);
				this.port.postMessage(out, [out.buffer]);
				this.offset = 0;
			}
		}
		return true;
	}
}

registerProcessor("observatory-voice-capture", ObservatoryVoiceCapture);
