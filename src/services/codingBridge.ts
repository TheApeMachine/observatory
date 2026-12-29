/**
 * Frontend SSE + HTTP Bridge to the external `coding-sidecar` daemon
 * (`http://127.0.0.1:8766`).
 *
 * Gracefully degrades to no-op if `coding-sidecar` is offline.
 */

import type {
	CodingMissionSummary,
	CodingMissionTier,
	GitRollbackPoint,
	ManagedMcpToolInfo,
} from "../lib/graph-ir";

export const DEFAULT_CODING_SIDECAR_URL = "http://127.0.0.1:8766";

export interface CodingLlmConfig {
	baseUrl: string;
	model: string;
	apiKey?: string;
	providerKind?: string;
	apiSchema?: string;
}

export interface PendingCanaryInfo {
	missionId: string;
	commitHash: string;
	preMergeRef: string;
	deadlineAt: number;
}

export interface McpToolReadyEvent {
	toolServerId: string;
	slug: string;
	label: string;
	mcpUrl: string;
	tools: Array<{
		name: string;
		description?: string;
		inputSchema?: Record<string, unknown>;
	}>;
	autoConnectToNodeId?: string;
}

export interface DreamConfig {
	enabled: boolean;
	intervalMinutes: number;
	maxCyclesPerRun: number;
	maxDiffLines: number;
	allowTier1: boolean;
	allowTier2: boolean;
	allowTier3: boolean;
	quietHoursVoice: boolean;
	pauseWhenUserActiveMinutes: number;
}

export interface DreamStatus {
	config: DreamConfig;
	phase: string;
	cycleIndex: number;
	nextCycleMode: string;
	nextCycleAt: number | null;
	quietVoiceActive: boolean;
	stats: {
		total: number;
		promoted: number;
		rejected: number;
		rolledBack: number;
	};
}

export interface DreamJournalEntry {
	seq: number;
	id: string;
	timestamp: number;
	cycleType: string;
	tier: string;
	title: string;
	rationale?: string;
	status: string;
	commitHash?: string;
	rollbackTag?: string;
	visualScore?: number | null;
	visualVerdict?: string | null;
	snapshotFile?: string | null;
	snapshotUrl?: string | null;
	filesChanged?: string[];
}

export interface CodingBridgeCallbacks {
	onConnectionChange?: (connected: boolean) => void;
	onMissionUpdate?: (mission: CodingMissionSummary) => void;
	onMissionLog?: (missionId: string, line: string) => void;
	onMissionStep?: (missionId: string, turn: number, label: string) => void;
	onMissionCompleted?: (ev: Record<string, unknown>) => void;
	onMissionFailed?: (missionId: string, error: string) => void;
	onMcpToolReady?: (ev: McpToolReadyEvent) => void;
	onSelfEvolutionMerged?: (ev: {
		missionId: string;
		commitHash: string;
		preMergeRef: string;
		title: string;
		diffStats?: { added: number; removed: number; files: string[] };
		deadlineAt: number;
	}) => void;
	onSelfEvolutionRolledBack?: (ev: {
		ref: string;
		reason: string;
		missionId?: string | null;
	}) => void;
	onAwaitingCleanTree?: (ev: {
		missionId: string;
		branch: string;
		error: string;
	}) => void;
	onDreamStatus?: (status: DreamStatus) => void;
	onDreamCycleComplete?: (entry: DreamJournalEntry) => void;
}

export class CodingBridge {
	private baseUrl: string;
	private authToken: string;
	private es: EventSource | null = null;
	private connecting = false;
	private connected = false;
	private cb: CodingBridgeCallbacks = {};
	private disposed = false;
	private lastLlmConfig: CodingLlmConfig | null = null;

	constructor(baseUrl = DEFAULT_CODING_SIDECAR_URL, authToken?: string) {
		this.baseUrl = baseUrl.replace(/\/+$/, "");
		const envToken =
			typeof import.meta !== "undefined"
				? (import.meta as unknown as { env?: Record<string, string | undefined> })
						.env?.VITE_OBSERVATORY_SIDECAR_TOKEN
				: undefined;
		this.authToken = String(authToken ?? envToken ?? "").trim();
	}

	setAuthToken(token: string): void {
		this.authToken = token.trim();
	}

	setCallbacks(cb: CodingBridgeCallbacks): void {
		this.cb = cb;
	}

	get isConnected(): boolean {
		return this.connected;
	}

	connect(): void {
		if (this.disposed || typeof window === "undefined") return;
		if (this.es || this.connecting) return;
		if (this.authToken) {
			this.connecting = true;
			void this.jsonReq<{ ok: boolean; ticket?: string }>("/api/sse-ticket", {
				method: "POST",
			})
				.then((res) => {
					this.connecting = false;
					if (this.disposed || this.es) return;
					const url = res?.ticket
						? `${this.baseUrl}/api/events?ticket=${encodeURIComponent(res.ticket)}`
						: `${this.baseUrl}/api/events`;
					this.openEventSource(url);
				})
				.catch(() => {
					this.connecting = false;
				});
			return;
		}
		this.openEventSource(`${this.baseUrl}/api/events`);
	}

	private openEventSource(eventsUrl: string): void {
		try {
			const es = new EventSource(eventsUrl);
			this.es = es;

			es.onopen = () => {
				this.connected = true;
				this.cb.onConnectionChange?.(true);
				if (this.lastLlmConfig) {
					void this.syncLlmConfig(this.lastLlmConfig);
				}
			};
			es.onerror = () => {
				if (this.connected) {
					this.connected = false;
					this.cb.onConnectionChange?.(false);
				}
			};

			const listen = (name: string, fn: (data: Record<string, unknown>) => void) => {
				es.addEventListener(name, (ev) => {
					try {
						fn(JSON.parse((ev as MessageEvent).data) as Record<string, unknown>);
					} catch {
						// ignore malformed event
					}
				});
			};

			listen("mission_created", (d) => {
				if (d.mission) this.cb.onMissionUpdate?.(d.mission as CodingMissionSummary);
			});
			listen("mission_update", (d) => {
				if (d.mission) this.cb.onMissionUpdate?.(d.mission as CodingMissionSummary);
			});
			listen("mission_log", (d) => {
				if (typeof d.missionId === "string" && typeof d.line === "string") {
					this.cb.onMissionLog?.(d.missionId, d.line);
				}
			});
			listen("mission_step", (d) => {
				if (typeof d.missionId === "string") {
					this.cb.onMissionStep?.(
						d.missionId,
						Number(d.turn ?? 0),
						String(d.label ?? ""),
					);
				}
			});
			listen("mission_completed", (d) => this.cb.onMissionCompleted?.(d));
			listen("mission_failed", (d) => {
				if (typeof d.missionId === "string") {
					this.cb.onMissionFailed?.(d.missionId, String(d.error ?? "Failed"));
				}
			});
			listen("mcp_tool_ready", (d) => {
				this.cb.onMcpToolReady?.(d as unknown as McpToolReadyEvent);
			});
			listen("self_evolution_merged", (d) => {
				this.cb.onSelfEvolutionMerged?.(
					d as unknown as {
						missionId: string;
						commitHash: string;
						preMergeRef: string;
						title: string;
						diffStats?: { added: number; removed: number; files: string[] };
						deadlineAt: number;
					},
				);
			});
			listen("self_evolution_rolled_back", (d) => {
				this.cb.onSelfEvolutionRolledBack?.(
					d as unknown as {
						ref: string;
						reason: string;
						missionId?: string | null;
					},
				);
			});
			listen("self_evolution_awaiting_clean_tree", (d) => {
				this.cb.onAwaitingCleanTree?.(
					d as unknown as {
						missionId: string;
						branch: string;
						error: string;
					},
				);
			});
			listen("dream_status", (d) => {
				this.cb.onDreamStatus?.(d as unknown as DreamStatus);
			});
			listen("dream_cycle_complete", (d) => {
				this.cb.onDreamCycleComplete?.(d as unknown as DreamJournalEntry);
			});
		} catch {
			this.connected = false;
		}
	}

	private async jsonReq<T>(
		path: string,
		init?: RequestInit,
	): Promise<T | null> {
		try {
			const res = await fetch(`${this.baseUrl}${path}`, {
				...init,
				headers: {
					"Content-Type": "application/json",
					...(this.authToken
						? { Authorization: `Bearer ${this.authToken}` }
						: {}),
					...(init?.headers ?? {}),
				},
			});
			if (!res.ok) return null;
			return (await res.json()) as T;
		} catch {
			return null;
		}
	}

	async syncLlmConfig(cfg: CodingLlmConfig): Promise<boolean> {
		this.lastLlmConfig = cfg;
		const r = await this.jsonReq<{ ok: boolean }>("/api/config/llm", {
			method: "POST",
			body: JSON.stringify(cfg),
		});
		return Boolean(r?.ok);
	}

	async deployMission(input: {
		tier: CodingMissionTier;
		title: string;
		specification: string;
		targetFiles?: string[];
		autoConnectToNodeId?: string;
		originNodeId?: string;
		userInitiated?: boolean;
	}): Promise<{ ok: boolean; mission?: CodingMissionSummary; error?: string }> {
		try {
			const res = await fetch(`${this.baseUrl}/api/missions`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...(this.authToken
						? { Authorization: `Bearer ${this.authToken}` }
						: {}),
				},
				body: JSON.stringify(input),
			});
			const data = (await res.json()) as {
				ok?: boolean;
				mission?: CodingMissionSummary;
				error?: string;
			};
			if (!res.ok) {
				return { ok: false, error: data.error ?? `HTTP ${res.status}` };
			}
			return { ok: Boolean(data.ok), mission: data.mission };
		} catch (err) {
			return {
				ok: false,
				error:
					err instanceof Error
						? `coding-sidecar offline (${err.message})`
						: "coding-sidecar offline",
			};
		}
	}

	async cancelMission(id: string): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>(`/api/missions/${id}/cancel`, {
			method: "POST",
		});
		return Boolean(r?.ok);
	}

	async listMissions(): Promise<CodingMissionSummary[]> {
		const r = await this.jsonReq<{ missions?: CodingMissionSummary[] }>("/api/missions");
		return r?.missions ?? [];
	}

	async listManagedTools(): Promise<ManagedMcpToolInfo[]> {
		const r = await this.jsonReq<{ tools?: ManagedMcpToolInfo[] }>("/api/tools");
		return r?.tools ?? [];
	}

	async restartTool(id: string): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>(`/api/tools/${id}/restart`, {
			method: "POST",
		});
		return Boolean(r?.ok);
	}

	async stopTool(id: string): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>(`/api/tools/${id}`, {
			method: "DELETE",
		});
		return Boolean(r?.ok);
	}

	async listRollbackPoints(): Promise<GitRollbackPoint[]> {
		const r = await this.jsonReq<{ rollbackPoints?: GitRollbackPoint[] }>(
			"/api/rollback-points",
		);
		return r?.rollbackPoints ?? [];
	}

	async rollback(ref?: string): Promise<{ ok: boolean; ref?: string; error?: string }> {
		const r = await this.jsonReq<{ ok: boolean; ref?: string; error?: string }>(
			"/api/rollback",
			{
				method: "POST",
				body: JSON.stringify(ref ? { ref } : {}),
			},
		);
		return r ?? { ok: false, error: "coding-sidecar offline" };
	}

	async getPendingCanary(): Promise<PendingCanaryInfo | null> {
		const r = await this.jsonReq<{ pending?: PendingCanaryInfo | null }>(
			"/api/canary/pending",
		);
		return r?.pending ?? null;
	}

	async sendCanaryHeartbeat(
		commitHash: string,
		ok: boolean,
		error?: string,
	): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>("/api/canary/heartbeat", {
			method: "POST",
			body: JSON.stringify({ commitHash, ok, error }),
		});
		return Boolean(r?.ok);
	}

	snapshotUrl(file: string): string {
		return `${this.baseUrl}/api/dream/snapshots/${encodeURIComponent(file)}`;
	}

	async getDreamStatus(): Promise<DreamStatus | null> {
		const r = await this.jsonReq<DreamStatus & { ok: boolean }>("/api/dream/status");
		return r?.ok ? r : null;
	}

	async updateDreamConfig(patch: Partial<DreamConfig>): Promise<DreamStatus | null> {
		const r = await this.jsonReq<DreamStatus & { ok: boolean }>("/api/dream/config", {
			method: "POST",
			body: JSON.stringify(patch),
		});
		return r?.ok ? r : null;
	}

	async triggerDreamNow(): Promise<{ ok: boolean; error?: string }> {
		const r = await this.jsonReq<{ ok: boolean; error?: string }>(
			"/api/dream/trigger-now",
			{ method: "POST" },
		);
		return r ?? { ok: false, error: "coding-sidecar offline" };
	}

	async getDreamJournal(limit = 20): Promise<DreamJournalEntry[]> {
		const r = await this.jsonReq<{ entries?: DreamJournalEntry[] }>(
			`/api/dream/journal?limit=${limit}`,
		);
		return r?.entries ?? [];
	}

	async sendDreamContext(
		context: Record<string, unknown>,
		userActive = false,
	): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>("/api/dream/context", {
			method: "POST",
			body: JSON.stringify({ context, userActive }),
		});
		return Boolean(r?.ok);
	}

	async reportUserActivity(): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>("/api/dream/user-activity", {
			method: "POST",
			body: JSON.stringify({ userActive: true }),
		});
		return Boolean(r?.ok);
	}

	async getDreamRoadmap(): Promise<Array<Record<string, unknown>>> {
		const r = await this.jsonReq<{ items?: Array<Record<string, unknown>> }>(
			"/api/dream/roadmap",
		);
		return r?.items ?? [];
	}

	async saveDreamRoadmap(
		items: Array<Record<string, unknown>>,
	): Promise<boolean> {
		const r = await this.jsonReq<{ ok: boolean }>("/api/dream/roadmap", {
			method: "POST",
			body: JSON.stringify({ items }),
		});
		return Boolean(r?.ok);
	}

	dispose(): void {
		this.disposed = true;
		if (this.es) {
			this.es.close();
			this.es = null;
		}
		this.connected = false;
	}
}
