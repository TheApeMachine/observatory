/**
 * Lightweight streaming PCM resampling, Int16 chunking, and RMS helpers
 * for browser microphone capture -> Pipecat 16 kHz Int16 WebSocket frames.
 */

export function rms(samples: Float32Array): number {
	if (samples.length === 0) return 0;
	let sumSq = 0;
	for (let i = 0; i < samples.length; i++) {
		const v = samples[i];
		sumSq += v * v;
	}
	return Math.min(1, Math.sqrt(sumSq / samples.length) / 0.18);
}

export function floatToInt16(samples: Float32Array): Int16Array {
	const out = new Int16Array(samples.length);
	for (let i = 0; i < samples.length; i++) {
		const v = Math.max(-1, Math.min(1, samples[i]));
		out[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
	}
	return out;
}

export function int16ToFloat(samples: Int16Array): Float32Array {
	const out = new Float32Array(samples.length);
	for (let i = 0; i < samples.length; i++) {
		out[i] = samples[i] / 32768;
	}
	return out;
}

/** Stateful linear stream resampler carrying fractional phase across chunks. */
export class StreamResampler {
	private readonly srcRate: number;
	private readonly dstRate: number;
	private readonly step: number;
	private phase = 0;
	private prev = 0;
	private hasPrev = false;

	constructor(srcRate: number, dstRate: number) {
		this.srcRate = srcRate;
		this.dstRate = dstRate;
		this.step = srcRate / dstRate;
	}

	reset(): void {
		this.phase = 0;
		this.prev = 0;
		this.hasPrev = false;
	}

	push(input: Float32Array): Float32Array {
		if (input.length === 0) return new Float32Array(0);
		if (this.srcRate === this.dstRate) return input.slice();

		const est = Math.ceil((input.length + 2) / this.step) + 2;
		const out: number[] = [];
		out.length = 0;
		let pos = this.phase;
		const len = input.length;

		while (pos < len) {
			let s: number;
			if (pos < 0) {
				const frac = pos + 1;
				const p = this.hasPrev ? this.prev : input[0];
				s = p + (input[0] - p) * frac;
			} else {
				const i0 = Math.floor(pos);
				const frac = pos - i0;
				const a = input[i0];
				const b = i0 + 1 < len ? input[i0 + 1] : a;
				s = a + (b - a) * frac;
			}
			out.push(s);
			pos += this.step;
		}
		void est;
		this.prev = input[len - 1];
		this.hasPrev = true;
		this.phase = pos - len;
		return Float32Array.from(out);
	}
}

/** Accumulates variable-length Int16 samples into fixed-size frames. */
export class Int16Chunker {
	private readonly chunkSize: number;
	private buf: Int16Array;
	private used = 0;

	constructor(chunkSize = 512) {
		this.chunkSize = chunkSize;
		this.buf = new Int16Array(chunkSize);
	}

	reset(): void {
		this.used = 0;
	}

	push(samples: Int16Array): Int16Array[] {
		const out: Int16Array[] = [];
		let idx = 0;
		while (idx < samples.length) {
			const take = Math.min(samples.length - idx, this.chunkSize - this.used);
			this.buf.set(samples.subarray(idx, idx + take), this.used);
			this.used += take;
			idx += take;
			if (this.used >= this.chunkSize) {
				out.push(this.buf.slice());
				this.used = 0;
			}
		}
		return out;
	}
}
