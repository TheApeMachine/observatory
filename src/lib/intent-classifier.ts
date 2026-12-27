/**
 * Parallel Intent Tap classifier: separates casual small-talk from actionable
 * OS goals/commands (used as fallback when the voice sidecar is in standby mode).
 */

export type UtteranceIntent = "chat" | "goal";

export interface IntentClassification {
	intent: UtteranceIntent;
	confidence: number;
	reason: string;
}

const ACTION_VERBS =
	/\b(build|create|spawn|add|wire|connect|link|remove|delete|drop|disconnect|track|monitor|watch|fetch|poll|probe|search|find|discover|browse|fix|repair|heal|debug|inspect|diagnose|analyze|summarize|report|configure|update|set|change|enable|disable|switch|focus|expand|open|close|run|trigger|fire|execute|deploy|export|import|remember|recall|schedule|delegate|alert|ping|route|transform|filter)\b/i;

const OS_NOUNS =
	/\b(biscuit|architect|warden|node|nodes|pipeline|graph|board|globe|earthquake|quakes?|usgs|rss|feed|api|endpoint|json|webhook|http|source|store|display|reader|holo|audio|sink|cron|trigger|blueprint|agent|robot|mcp|model|llm|memory|task|incident|error|alert|g2|glasses|hud|observatory)\b/i;

const SMALL_TALK_ONLY =
	/^(hi|hey|hello|yo|sup|thanks|thank you|cool|nice|awesome|great|okay|ok|got it|sure|yes|yeah|yep|no|nope|hmm|uh|um|what's up|how are you|who are you|good morning|good evening|good night|bye|goodbye|wait|hold on|never mind|stop|nevermind)[.!?,\s]*$/i;

export function heuristicClassifyIntent(rawText: string): IntentClassification {
	const text = rawText.trim();
	if (!text || text.length < 4) {
		return { intent: "chat", confidence: 0.95, reason: "too-short" };
	}
	if (SMALL_TALK_ONLY.test(text)) {
		return { intent: "chat", confidence: 0.96, reason: "small-talk" };
	}
	const hasVerb = ACTION_VERBS.test(text);
	const hasNoun = OS_NOUNS.test(text);

	if (hasVerb && hasNoun) {
		return { intent: "goal", confidence: 0.92, reason: "verb+os-noun" };
	}
	if (/^(hey |ok |okay )?biscuit[,:\s]/i.test(text) && hasVerb) {
		return { intent: "goal", confidence: 0.94, reason: "biscuit-command" };
	}
	if (hasVerb && text.split(/\s+/).length >= 5) {
		return { intent: "goal", confidence: 0.78, reason: "action-directive" };
	}
	if (
		/^(can you|could you|please|i want you to|i need you to|go ahead and)\b/i.test(
			text,
		) &&
		(hasVerb || hasNoun)
	) {
		return { intent: "goal", confidence: 0.85, reason: "polite-request" };
	}
	return { intent: "chat", confidence: 0.7, reason: "conversational" };
}

/**
 * Optionally confirm ambiguous utterances using the existing local OpenAI-
 * compatible LLM endpoint (e.g. mtpix-qwen4-35b-a3b) with a strict timeout.
 */
export async function classifyUtteranceIntent(
	text: string,
	opts?: {
		baseUrl?: string;
		model?: string;
		apiKey?: string;
	},
): Promise<IntentClassification> {
	const fast = heuristicClassifyIntent(text);
	if (fast.confidence >= 0.85) return fast;

	const baseUrl = opts?.baseUrl?.trim().replace(/\/+$/, "");
	const model = opts?.model?.trim();
	if (!baseUrl || !model || typeof fetch === "undefined") {
		return fast;
	}

	const endpoint = baseUrl.endsWith("/chat/completions")
		? baseUrl
		: baseUrl.endsWith("/v1")
			? `${baseUrl}/chat/completions`
			: `${baseUrl}/v1/chat/completions`;

	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 1600);
	try {
		const headers: Record<string, string> = {
			"Content-Type": "application/json",
		};
		if (opts?.apiKey?.trim()) {
			headers.Authorization = `Bearer ${opts.apiKey.trim()}`;
		}
		const res = await fetch(endpoint, {
			method: "POST",
			headers,
			signal: ctrl.signal,
			body: JSON.stringify({
				model,
				temperature: 0,
				messages: [
					{
						role: "system",
						content:
							"Classify the user utterance for a 3D Spatial OS voice assistant. Reply with exactly one word: GOAL (if requesting an action, lookup, monitoring, pipeline mutation, or OS command) or CHAT (if casual small-talk, greeting, or brief conversational remark).",
					},
					{ role: "user", content: text.slice(0, 320) },
				],
			}),
		});
		if (!res.ok) return fast;
		const json = (await res.json()) as {
			choices?: Array<{ message?: { content?: string } }>;
		};
		const rawContent = json.choices?.[0]?.message?.content ?? "";
		const stripped = rawContent
			.replace(/<think>[\s\S]*?<\/think>/gi, "")
			.replace(/<think>[\s\S]*$/gi, "")
			.trim();
		const label = stripped.toUpperCase();
		if (label.startsWith("GOAL") || /\bGOAL\b/.test(label)) {
			return { intent: "goal", confidence: 0.88, reason: `llm:${model}` };
		}
		if (label.startsWith("CHAT") || /\bCHAT\b/.test(label)) {
			return { intent: "chat", confidence: 0.88, reason: `llm:${model}` };
		}
		return fast;
	} catch {
		return fast;
	} finally {
		clearTimeout(timer);
	}
}
