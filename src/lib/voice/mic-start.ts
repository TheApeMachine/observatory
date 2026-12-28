/**
 * First-seconds microphone & AEC priming helpers.
 *
 * Browser echo cancellation attenuates mic input during the initial ~7s of
 * output playback when no echo has been heard yet. Playing an inaudible
 * 20 Hz -36 dBFS tone for 6s when opening the mic primes AEC before the first
 * assistant reply, while FirstSpeechGuard silences 0.6s at reply onset so
 * speaker bleed never self-triggers barge-in.
 */

export const SETTLE_TONE_HZ = 20;
export const SETTLE_TONE_GAIN = 10 ** (-36 / 20);
export const SETTLE_TONE_SECS = 6;
export const SETTLE_TONE_FADE_SECS = 0.1;

export const FIRST_SPEECH_GUARD_SECS = 0.6;
export const FIRST_SPEECH_GUARD_MAX_SECS = 1.5;

export const HELD_MIC_SECS = 60;
const HELD_PLAYOUT_FACTOR = 8;

export class FirstSpeechGuard {
	private armed = false;
	private startAt = 0;
	private endAt = 0;

	arm(): void {
		this.armed = true;
	}

	speechStarts(at: number, outputLatencySecs = 0): void {
		if (!this.armed) return;
		this.armed = false;
		const latency =
			Number.isFinite(outputLatencySecs) && outputLatencySecs > 0
				? outputLatencySecs
				: 0;
		this.startAt = at;
		this.endAt =
			at + Math.min(FIRST_SPEECH_GUARD_SECS + latency, FIRST_SPEECH_GUARD_MAX_SECS);
	}

	silences(now: number): boolean {
		return now >= this.startAt && now < this.endAt;
	}

	reset(): void {
		this.armed = false;
		this.startAt = 0;
		this.endAt = 0;
	}
}

/** Bounded FIFO ring of Int16 mic frames recorded before the WS finishes connecting. */
export class HeldAudio {
	private readonly maxChunks: number;
	private readonly queue: Int16Array[] = [];

	constructor(maxChunks: number) {
		this.maxChunks = Math.max(1, maxChunks);
	}

	static forSeconds(seconds: number, sampleRate: number, chunkSamples: number): HeldAudio {
		return new HeldAudio(Math.ceil((seconds * sampleRate) / Math.max(1, chunkSamples)));
	}

	get length(): number {
		return this.queue.length;
	}

	push(chunk: Int16Array): void {
		this.queue.push(chunk);
		while (this.queue.length > this.maxChunks) {
			this.queue.shift();
		}
	}

	take(count: number): Int16Array[] {
		if (count <= 0 || this.queue.length === 0) return [];
		return this.queue.splice(0, Math.min(count, this.queue.length));
	}

	clear(): void {
		this.queue.length = 0;
	}
}

export function heldChunksDue(
	elapsedSecs: number,
	sampleRate: number,
	chunkSamples: number,
): number {
	const realTimeRate = sampleRate / Math.max(1, chunkSamples);
	return Math.max(1, Math.ceil(elapsedSecs * realTimeRate * HELD_PLAYOUT_FACTOR));
}
