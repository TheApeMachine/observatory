/**
 * AudioWorkletProcessor (`pcm-24k-playback-processor`) for silky-smooth,
 * zero-chop streaming playback of 24 kHz mono signed 16-bit LE PCM frames.
 *
 * Features:
 *   - 6-second lock-free Float32 circular ring buffer (144000 samples @ 24 kHz)
 *   - Sample-rate agnostic resampling (24 kHz -> 44.1 / 48 kHz) via fractional
 *     phase accumulator + linear interpolation
 *   - 120 ms pre-buffer jitter cushion (bypassed immediately on `{ type: "eos" }`)
 *   - 6 ms linear fade-out on `{ type: "flush" }` barge-in (zero pop/click)
 *   - 4 ms linear fade-out on mid-stream underrun before returning to buffering
 *   - ~15 Hz telemetry `{ type: "state", speaking, bufferedMs, playedMs }`
 */
class Pcm24kPlaybackProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.srcRate = 24000;
		this.capacity = 144000; // 6 s @ 24 kHz
		this.ring = new Float32Array(this.capacity);
		this.writeIdx = 0;
		this.readIdx = 0;
		this.buffered = 0;

		this.prebufferSamples = Math.round(this.srcRate * 0.12); // 120 ms
		this.state = "buffering"; // "buffering" | "playing" | "flushing"
		this.eosPending = false;

		this.phase = 0; // fractional position in [0, 1) between current & next sample
		this.curSample = 0;
		this.hasCurSample = false;

		this.playedSrcSamples = 0;
		this.flushFadeTotal = Math.max(1, Math.round(sampleRate * 0.006)); // 6 ms
		this.flushFadeLeft = 0;
		this.underrunFadeTotal = Math.max(1, Math.round(sampleRate * 0.004)); // 4 ms
		this.underrunFadeLeft = 0;
		this.lastOutput = 0;

		this.step = this.srcRate / sampleRate;
		this.stateEmitEvery = Math.max(1, Math.round(sampleRate / 15)); // ~15 Hz
		this.samplesSinceEmit = 0;
		this.lastSpeaking = false;

		this.port.onmessage = (ev) => this.handleMessage(ev.data);
	}

	handleMessage(msg) {
		if (!msg || typeof msg !== "object") return;
		if (msg.type === "pcm" && msg.samples) {
			const int16 = new Int16Array(msg.samples);
			this.pushInt16(int16);
			if (this.state === "buffering" && this.buffered >= this.prebufferSamples) {
				this.state = "playing";
				this.underrunFadeLeft = 0;
			}
			return;
		}
		if (msg.type === "eos") {
			this.eosPending = true;
			if (this.state === "buffering" && this.buffered > 0) {
				this.state = "playing";
				this.underrunFadeLeft = 0;
			}
			return;
		}
		if (msg.type === "flush") {
			this.eosPending = false;
			if (this.state === "playing" || Math.abs(this.lastOutput) > 1e-5) {
				this.state = "flushing";
				this.flushFadeLeft = this.flushFadeTotal;
			} else {
				this.resetBuffer();
			}
			this.emitState(true);
		}
	}

	pushInt16(int16) {
		const n = int16.length;
		if (n === 0) return;
		// Drop oldest samples if buffer overflows (protects latency)
		const free = this.capacity - this.buffered;
		if (n > free) {
			const drop = Math.min(this.buffered, n - free);
			this.readIdx = (this.readIdx + drop) % this.capacity;
			this.buffered -= drop;
		}
		let w = this.writeIdx;
		const cap = this.capacity;
		const ring = this.ring;
		for (let i = 0; i < n; i++) {
			ring[w] = int16[i] / 32768.0;
			w++;
			if (w === cap) w = 0;
		}
		this.writeIdx = w;
		this.buffered += n;
	}

	popSample() {
		if (this.buffered <= 0) return null;
		const s = this.ring[this.readIdx];
		this.readIdx++;
		if (this.readIdx === this.capacity) this.readIdx = 0;
		this.buffered--;
		this.playedSrcSamples++;
		return s;
	}

	resetBuffer() {
		this.readIdx = 0;
		this.writeIdx = 0;
		this.buffered = 0;
		this.phase = 0;
		this.curSample = 0;
		this.hasCurSample = false;
		this.playedSrcSamples = 0;
		this.flushFadeLeft = 0;
		this.underrunFadeLeft = 0;
		this.lastOutput = 0;
		this.eosPending = false;
		this.state = "buffering";
	}

	emitState(force = false) {
		const speaking = this.state === "playing" || this.state === "flushing";
		if (!force && speaking === this.lastSpeaking && this.samplesSinceEmit < this.stateEmitEvery) {
			return;
		}
		this.lastSpeaking = speaking;
		this.samplesSinceEmit = 0;
		this.port.postMessage({
			type: "state",
			speaking,
			bufferedMs: Math.round((this.buffered / this.srcRate) * 1000),
			playedMs: Math.round((this.playedSrcSamples / this.srcRate) * 1000),
		});
	}

	process(_inputs, outputs) {
		const out = outputs[0];
		if (!out || !out[0]) return true;
		const ch = out[0];
		const n = ch.length;

		for (let i = 0; i < n; i++) {
			let s = 0;

			if (this.state === "flushing") {
				if (this.flushFadeLeft > 0) {
					const gain = this.flushFadeLeft / this.flushFadeTotal;
					s = this.lastOutput * gain;
					this.flushFadeLeft--;
				} else {
					this.resetBuffer();
					s = 0;
				}
			} else if (this.state === "playing") {
				if (!this.hasCurSample) {
					const first = this.popSample();
					if (first !== null) {
						this.curSample = first;
						this.hasCurSample = true;
						this.phase = 0;
					} else {
						this.state = "buffering";
						this.eosPending = false;
						this.underrunFadeLeft = this.underrunFadeTotal;
					}
				}

				if (this.state === "playing" && this.hasCurSample) {
					const next = this.buffered > 0 ? this.ring[this.readIdx] : this.curSample;
					s = this.curSample + (next - this.curSample) * this.phase;

					this.phase += this.step;
					while (this.phase >= 1.0) {
						this.phase -= 1.0;
						const popped = this.popSample();
						if (popped === null) {
							if (this.eosPending) {
								this.eosPending = false;
								this.state = "buffering";
								this.playedSrcSamples = 0;
							} else {
								this.state = "buffering";
							}
							this.hasCurSample = false;
							this.phase = 0;
							this.underrunFadeLeft = this.underrunFadeTotal;
							break;
						}
						this.curSample = popped;
					}
				}
			} else if (this.underrunFadeLeft > 0) {
				const gain = this.underrunFadeLeft / this.underrunFadeTotal;
				s = this.lastOutput * gain;
				this.underrunFadeLeft--;
			}

			ch[i] = s;
			this.lastOutput = s;
		}

		// Copy mono output to any extra channels (e.g. stereo destination)
		for (let c = 1; c < out.length; c++) {
			out[c].set(ch);
		}

		this.samplesSinceEmit += n;
		this.emitState(false);
		return true;
	}
}

registerProcessor("pcm-24k-playback-processor", Pcm24kPlaybackProcessor);
