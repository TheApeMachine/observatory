/** Drops stale streamed LLM tokens that arrive after user barge-in. */
export class AnswerGate {
	private interrupted = false;

	userStarted(): void {
		this.interrupted = true;
	}

	responseStarted(): void {
		this.interrupted = false;
	}

	accepts(): boolean {
		return !this.interrupted;
	}
}
