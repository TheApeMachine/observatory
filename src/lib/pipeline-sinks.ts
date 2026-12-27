import type {
	GraphEdge,
	GraphNode,
	HttpSinkDeliveryRecord,
	RuntimeStatus,
	WorldIntelItem,
} from "./graph-ir";

export function formatAudioTemplate(
	template: string | undefined,
	item: WorldIntelItem,
): string {
	const tpl = template?.trim() || "{title}. {summary}";
	return tpl
		.replaceAll("{title}", item.title)
		.replaceAll("{summary}", item.summary)
		.replaceAll("{source}", item.source)
		.replaceAll("{category}", item.category)
		.replaceAll("{region}", item.regionLabel ?? "")
		.replace(/\s+/g, " ")
		.trim();
}

export function formatWebhookBody(
	template: string | undefined,
	item: WorldIntelItem,
): string {
	const tpl =
		template?.trim() ||
		'{"title":"{title}","summary":"{summary}","source":"{source}","url":"{url}"}';
	const escapeJson = (s: string) => JSON.stringify(s).slice(1, -1);
	const looksJson = tpl.startsWith("{") || tpl.startsWith("[");
	const enc = (s: string) => (looksJson ? escapeJson(s) : s);
	return tpl
		.replaceAll("{json}", JSON.stringify(item))
		.replaceAll("{title}", enc(item.title))
		.replaceAll("{summary}", enc(item.summary))
		.replaceAll("{source}", enc(item.source))
		.replaceAll("{category}", enc(item.category))
		.replaceAll("{url}", enc(item.url ?? ""))
		.replaceAll("{region}", enc(item.regionLabel ?? ""))
		.replaceAll("{lat}", item.lat !== undefined ? String(item.lat) : "null")
		.replaceAll("{lng}", item.lng !== undefined ? String(item.lng) : "null");
}

export interface AudioOutputSinkDeps {
	announcedAudioKeys: Map<string, Set<string>>;
	lastAudioSpeakAt: Map<string, number>;
	isListening: () => boolean;
	isVoiceReplyEnabled: () => boolean;
	setNodeStatus: (nodeId: string, status: RuntimeStatus, lastEvent?: string) => void;
	playAlertChime: () => void;
	speakAsNode: (nodeId: string, text: string, resumeConv: boolean) => void;
	logWhisper: (msg: string) => void;
}

export function runAudioOutputSinks(
	curNodes: GraphNode[],
	audioMap: Record<string, WorldIntelItem[]>,
	deps: AudioOutputSinkDeps,
	forceSpeakNodeId?: string,
): void {
	const now = Date.now();
	for (const node of curNodes) {
		if (node.isGhost || node.specialKind !== "audio-output") continue;
		const list = audioMap[node.id] ?? [];
		if (list.length === 0) continue;

		const forced = forceSpeakNodeId === node.id;
		const seen = deps.announcedAudioKeys.get(node.id) ?? new Set<string>();
		const isFirstLoad = !deps.announcedAudioKeys.has(node.id);
		if (isFirstLoad) deps.announcedAudioKeys.set(node.id, seen);

		const mode = node.config.announceMode ?? "new-only";
		const cooldownMs = Math.max(2000, node.config.cooldownMs ?? 15000);
		const lastAt = deps.lastAudioSpeakAt.get(node.id) ?? 0;

		if (!forced && isFirstLoad && mode === "new-only") {
			for (const item of list) {
				seen.add(`${item.title}|${item.source}`.toLowerCase());
			}
			deps.setNodeStatus(
				node.id,
				"streaming",
				`Armed · ${list.length} records queued (waiting for new)`,
			);
			continue;
		}

		const candidates = forced
			? list
			: mode === "latest"
				? list
				: list.filter(
						(it) => !seen.has(`${it.title}|${it.source}`.toLowerCase()),
					);
		if (candidates.length === 0) continue;
		if (
			!forced &&
			(now - lastAt < cooldownMs ||
				deps.isListening() ||
				!deps.isVoiceReplyEnabled())
		) {
			continue;
		}

		const maxItems = Math.max(
			1,
			Math.min(3, node.config.maxSpokenItems ?? 1),
		);
		const toSpeak = candidates.slice(0, maxItems);
		for (const it of toSpeak) {
			seen.add(`${it.title}|${it.source}`.toLowerCase());
		}
		if (seen.size > 200) {
			const trimmed = [...seen].slice(-120);
			deps.announcedAudioKeys.set(node.id, new Set(trimmed));
		}

		const spoken = toSpeak
			.map((it) => formatAudioTemplate(node.config.speakTemplate, it))
			.filter(Boolean)
			.join(" Next: ");
		if (!spoken) continue;

		deps.lastAudioSpeakAt.set(node.id, now);
		if (node.config.playChime !== false) deps.playAlertChime();
		deps.speakAsNode(node.id, spoken, false);
		deps.setNodeStatus(
			node.id,
			"streaming",
			`Speaking: ${toSpeak[0].title.slice(0, 48)}`,
		);
		deps.logWhisper(`[${node.label}] ${toSpeak[0].title}`);
	}
}

export interface HttpSinkDeps {
	dispatchedSinkKeys: Map<string, Set<string>>;
	lastSinkDispatchAt: Map<string, number>;
	sinkFailureStreaks: Map<string, number>;
	setNodeStatus: (nodeId: string, status: RuntimeStatus, lastEvent?: string) => void;
	executeHttpSink: (req: {
		url: string;
		method: "POST" | "PUT" | "PATCH";
		headersJson?: string;
		body: string;
	}) => Promise<{
		ok: boolean;
		status: number;
		latencyMs: number;
		error?: string;
	}>;
	appendSinkDelivery: (nodeId: string, entry: HttpSinkDeliveryRecord) => void;
	updateNodes: (updater: (prev: GraphNode[]) => GraphNode[]) => void;
	getEdges: () => GraphEdge[];
	pulseEdge: (edgeId: string) => void;
}

export async function runHttpOutputSinks(
	curNodes: GraphNode[],
	sinkMap: Record<string, WorldIntelItem[]>,
	deps: HttpSinkDeps,
	forceNodeId?: string,
): Promise<void> {
	const now = Date.now();
	for (const node of curNodes) {
		if (node.isGhost || node.specialKind !== "http-sink") continue;
		const url = node.config.webhookUrl?.trim() ?? "";
		const list = sinkMap[node.id] ?? [];
		if (!url || list.length === 0) continue;

		const forced = forceNodeId === node.id;
		const seen = deps.dispatchedSinkKeys.get(node.id) ?? new Set<string>();
		const isFirstLoad = !deps.dispatchedSinkKeys.has(node.id);
		if (isFirstLoad) deps.dispatchedSinkKeys.set(node.id, seen);

		const mode = node.config.sendMode ?? "new-only";
		const baseCooldown = Math.max(2000, node.config.cooldownMs ?? 15000);
		const streak = deps.sinkFailureStreaks.get(node.id) ?? 0;
		const backoffMs =
			streak > 0
				? Math.min(300_000, baseCooldown * 2 ** Math.min(streak, 4))
				: baseCooldown;
		const lastAt = deps.lastSinkDispatchAt.get(node.id) ?? 0;

		if (!forced && isFirstLoad && mode === "new-only") {
			for (const it of list) {
				seen.add(`${it.title}|${it.source}`.toLowerCase());
			}
			deps.setNodeStatus(
				node.id,
				"streaming",
				`Armed · ${list.length} records seen (waiting for new)`,
			);
			continue;
		}

		const candidates = forced
			? list
			: mode === "latest"
				? list
				: list.filter(
						(it) => !seen.has(`${it.title}|${it.source}`.toLowerCase()),
					);
		if (candidates.length === 0) continue;
		if (!forced && now - lastAt < backoffMs) continue;

		const maxItems = Math.max(1, Math.min(3, node.config.maxSentItems ?? 1));
		const toSend = candidates.slice(0, maxItems);
		deps.lastSinkDispatchAt.set(node.id, now);
		for (const it of toSend) {
			seen.add(`${it.title}|${it.source}`.toLowerCase());
		}
		if (seen.size > 200) {
			deps.dispatchedSinkKeys.set(node.id, new Set([...seen].slice(-120)));
		}

		for (const it of toSend) {
			try {
				const res = await deps.executeHttpSink({
					url,
					method: node.config.webhookMethod ?? "POST",
					headersJson: node.config.webhookHeadersJson,
					body: formatWebhookBody(node.config.bodyTemplate, it),
				});
				const entry: HttpSinkDeliveryRecord = {
					at: Date.now(),
					ok: res.ok,
					status: res.status,
					latencyMs: res.latencyMs,
					title: it.title,
					error: res.error,
				};
				deps.appendSinkDelivery(node.id, entry);
				if (res.ok) {
					deps.sinkFailureStreaks.set(node.id, 0);
					deps.updateNodes((prev) =>
						prev.map((n) => {
							if (n.id !== node.id) return n;
							const m = (n.runtimeState.metrics ?? {}) as Record<
								string,
								unknown
							>;
							const sentCount =
								(typeof m.sentCount === "number" ? m.sentCount : 0) + 1;
							return {
								...n,
								runtimeState: {
									...n.runtimeState,
									status: "streaming",
									metrics: {
										...m,
										sentCount,
									} as typeof n.runtimeState.metrics,
									lastEvent: `HTTP ${res.status} (${res.latencyMs}ms) · ${it.title.slice(0, 36)}`,
									error: undefined,
									lastUpdatedAt: Date.now(),
								},
							};
						}),
					);
					for (const e of deps.getEdges()) {
						if (e.fromNode === node.id) deps.pulseEdge(e.id);
					}
				} else {
					const nextStreak = (deps.sinkFailureStreaks.get(node.id) ?? 0) + 1;
					deps.sinkFailureStreaks.set(node.id, nextStreak);
					const retrySec = Math.round(
						Math.min(300_000, backoffMs * 2) / 1000,
					);
					deps.updateNodes((prev) =>
						prev.map((n) => {
							if (n.id !== node.id) return n;
							const m = (n.runtimeState.metrics ?? {}) as Record<
								string,
								unknown
							>;
							const deliveryErrors =
								(typeof m.deliveryErrors === "number" ? m.deliveryErrors : 0) +
								1;
							return {
								...n,
								runtimeState: {
									...n.runtimeState,
									status: "error",
									metrics: {
										...m,
										deliveryErrors,
									} as typeof n.runtimeState.metrics,
									lastEvent: `${res.error ?? `HTTP ${res.status}`} (retry in ${retrySec}s)`,
									error: res.error ?? `HTTP ${res.status} dispatch error`,
									lastUpdatedAt: Date.now(),
								},
							};
						}),
					);
				}
			} catch (err) {
				const nextStreak = (deps.sinkFailureStreaks.get(node.id) ?? 0) + 1;
				deps.sinkFailureStreaks.set(node.id, nextStreak);
				const errMsg =
					err instanceof Error ? err.message : "Webhook dispatch failed";
				deps.appendSinkDelivery(node.id, {
					at: Date.now(),
					ok: false,
					status: 0,
					latencyMs: 0,
					title: it.title,
					error: errMsg,
				});
				deps.updateNodes((prev) =>
					prev.map((n) => {
						if (n.id !== node.id) return n;
						const m = (n.runtimeState.metrics ?? {}) as Record<
							string,
							unknown
						>;
						const deliveryErrors =
							(typeof m.deliveryErrors === "number" ? m.deliveryErrors : 0) + 1;
						return {
							...n,
							runtimeState: {
								...n.runtimeState,
								status: "error",
								metrics: {
									...m,
									deliveryErrors,
								} as typeof n.runtimeState.metrics,
								lastEvent: errMsg,
								error: errMsg,
								lastUpdatedAt: Date.now(),
							},
						};
					}),
				);
			}
		}
	}
}
