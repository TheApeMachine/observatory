import {
	type AgentChatMessage,
	type CognitiveLens,
	type CuriosityThread,
	type EpistemicClaim,
	type ForecastHypothesis,
	type GraphEdge,
	type GraphNode,
	type HolodeckSimulation,
	type HolographicPlate,
	type HttpSinkDeliveryRecord,
	type IdeaShard,
	isPipelinePrimitiveKind,
	type OsIncident,
	type OsMemoryEntry,
	type OsTask,
	type PilotErgonomicsProfile,
	SPECIAL_NODES,
	type TimeMachineCheckpoint,
	type VoiceSettings,
	type WorldIntelItem,
} from "./graph-ir";
import { resolveComponentId } from "./mockup-catalog";

const STORAGE_KEY = "observatory:spatial-os:v2";

export interface PersistedOsWorkspace {
	version: 2;
	savedAt: number;
	nodes: GraphNode[];
	edges: GraphEdge[];
	memories: OsMemoryEntry[];
	intel: WorldIntelItem[];
	tasks?: OsTask[];
	chatByNode?: Record<string, AgentChatMessage[]>;
	selectedId?: string | null;
	incidents?: OsIncident[];
	storeBuffers?: Record<string, WorldIntelItem[]>;
	cronLastRuns?: Record<string, number>;
	sinkDeliveries?: Record<string, HttpSinkDeliveryRecord[]>;
	voiceSettings?: VoiceSettings;
	voiceReplyEnabled?: boolean;
	conversationMode?: boolean;
	micSource?: "device" | "glasses";
	sfxEnabled?: boolean;
	cinemaCam?: boolean;
	idleEnabled?: boolean;
	autoHealEnabled?: boolean;
	idleIntervalSec?: number;
	announceIdle?: boolean;
	runtimeRunning?: boolean;
	governanceMode?: "autonomous" | "approval";
	allowDemoFallback?: boolean;
	timeMachineCheckpoints?: TimeMachineCheckpoint[];
	ideaShards?: IdeaShard[];
	threads?: CuriosityThread[];
	plates?: HolographicPlate[];
	activePlateId?: string;
	epistemicClaims?: EpistemicClaim[];
	forecasts?: ForecastHypothesis[];
	holodeck?: HolodeckSimulation | null;
	cognitiveLens?: CognitiveLens;
	ergonomics?: PilotErgonomicsProfile;
	roomBridgeUrl?: string;
}

function sanitizePersistedNode(n: GraphNode): GraphNode {
	const rawSpecial = n.specialKind;
	const validSpecial =
		rawSpecial && rawSpecial in SPECIAL_NODES ? rawSpecial : undefined;
	const fallbackId = validSpecial
		? SPECIAL_NODES[validSpecial].fallbackComponentId
		: undefined;
	const gx = Number.isFinite(n.grid?.[0]) ? Math.round(n.grid[0]) : 0;
	const gz = Number.isFinite(n.grid?.[1]) ? Math.round(n.grid[1]) : 0;
	return {
		...n,
		specialKind: validSpecial,
		componentId: resolveComponentId(
			n.componentId && n.componentId !== "event-bus"
				? n.componentId
				: (fallbackId ?? n.componentId),
		),
		grid: [gx, gz],
		turn: Number.isFinite(n.turn) ? ((Math.round(n.turn) % 4) + 4) % 4 : 0,
		isGhost: false,
		config: n.config && typeof n.config === "object" ? n.config : {},
		runtimeState: {
			metrics: n.runtimeState?.metrics ?? {},
			lastEvent: n.runtimeState?.lastEvent,
			error: n.runtimeState?.error,
			lastUpdatedAt: n.runtimeState?.lastUpdatedAt,
			status:
				validSpecial === "adsb-aviation-stream" ||
				validSpecial === "ais-marine-stream" ||
				(isPipelinePrimitiveKind(validSpecial) && Boolean(n.config?.url))
					? "streaming"
					: "idle",
		},
	};
}

function sanitizeCronLastRuns(
	raw: unknown,
	validNodeIds: Set<string>,
): Record<string, number> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const out: Record<string, number> = {};
	for (const [id, ts] of Object.entries(raw as Record<string, unknown>)) {
		if (!validNodeIds.has(id)) continue;
		if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) out[id] = ts;
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeSinkDeliveries(
	raw: unknown,
	validNodeIds: Set<string>,
): Record<string, HttpSinkDeliveryRecord[]> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const out: Record<string, HttpSinkDeliveryRecord[]> = {};
	for (const [id, list] of Object.entries(raw as Record<string, unknown>)) {
		if (!validNodeIds.has(id) || !Array.isArray(list) || list.length === 0) {
			continue;
		}
		out[id] = (list as HttpSinkDeliveryRecord[]).slice(0, 10);
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeStoreBuffers(
	raw: unknown,
	validNodeIds: Set<string>,
): Record<string, WorldIntelItem[]> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const out: Record<string, WorldIntelItem[]> = {};
	for (const [id, list] of Object.entries(raw as Record<string, unknown>)) {
		if (!validNodeIds.has(id) || !Array.isArray(list) || list.length === 0) {
			continue;
		}
		out[id] = (list as WorldIntelItem[]).slice(0, 80);
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeChatByNode(
	raw: unknown,
	validNodeIds: Set<string>,
): Record<string, AgentChatMessage[]> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const out: Record<string, AgentChatMessage[]> = {};
	for (const [id, list] of Object.entries(raw as Record<string, unknown>)) {
		if (!validNodeIds.has(id) || !Array.isArray(list) || list.length === 0) {
			continue;
		}
		out[id] = (list as AgentChatMessage[]).slice(-40);
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeTasks(raw: unknown): OsTask[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	return (raw as OsTask[]).slice(-40).map((t) =>
		// Tasks that were mid-flight during a reload/restart return cleanly to queued
		t.status === "running" ? { ...t, status: "queued" as const } : t,
	);
}

/**
 * Single sanitizer shared across localStorage, disk `.observatory/state.json`,
 * and manual JSON import. Preserves unbounded dynamic control-plane coords.
 */
export function sanitizePersistedWorkspace(
	raw: unknown,
): PersistedOsWorkspace | null {
	if (!raw || typeof raw !== "object") return null;
	const parsed = raw as Partial<PersistedOsWorkspace>;
	if (
		!Array.isArray(parsed.nodes) ||
		parsed.nodes.length === 0 ||
		!Array.isArray(parsed.edges)
	) {
		return null;
	}
	const cleanNodes: GraphNode[] = parsed.nodes
		.filter((n) => n && !n.isGhost)
		.map(sanitizePersistedNode);
	if (cleanNodes.length === 0) return null;
	const nodeIds = new Set(cleanNodes.map((n) => n.id));
	const cleanEdges: GraphEdge[] = parsed.edges
		.filter(
			(e) =>
				e && !e.isGhost && nodeIds.has(e.fromNode) && nodeIds.has(e.toNode),
		)
		.map((e) => ({ ...e, isGhost: false }));
	const selectedId =
		typeof parsed.selectedId === "string" && nodeIds.has(parsed.selectedId)
			? parsed.selectedId
			: null;

	return {
		version: 2,
		savedAt:
			typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt)
				? parsed.savedAt
				: Date.now(),
		nodes: cleanNodes,
		edges: cleanEdges,
		memories: Array.isArray(parsed.memories) ? parsed.memories : [],
		intel: Array.isArray(parsed.intel) ? parsed.intel.slice(0, 60) : [],
		tasks: sanitizeTasks(parsed.tasks),
		chatByNode: sanitizeChatByNode(parsed.chatByNode, nodeIds),
		selectedId,
		incidents: Array.isArray(parsed.incidents)
			? parsed.incidents.slice(-30)
			: undefined,
		storeBuffers: sanitizeStoreBuffers(parsed.storeBuffers, nodeIds),
		cronLastRuns: sanitizeCronLastRuns(parsed.cronLastRuns, nodeIds),
		sinkDeliveries: sanitizeSinkDeliveries(parsed.sinkDeliveries, nodeIds),
		voiceSettings: parsed.voiceSettings,
		voiceReplyEnabled: parsed.voiceReplyEnabled,
		conversationMode: parsed.conversationMode,
		micSource:
			parsed.micSource === "glasses" || parsed.micSource === "device"
				? parsed.micSource
				: undefined,
		sfxEnabled: parsed.sfxEnabled,
		cinemaCam: parsed.cinemaCam,
		idleEnabled: parsed.idleEnabled,
		autoHealEnabled: parsed.autoHealEnabled,
		idleIntervalSec: parsed.idleIntervalSec,
		announceIdle: parsed.announceIdle,
		runtimeRunning: parsed.runtimeRunning,
		governanceMode: parsed.governanceMode,
		allowDemoFallback: parsed.allowDemoFallback,
		timeMachineCheckpoints: Array.isArray(parsed.timeMachineCheckpoints)
			? (parsed.timeMachineCheckpoints as TimeMachineCheckpoint[]).slice(-40)
			: undefined,
		ideaShards: Array.isArray(parsed.ideaShards)
			? (parsed.ideaShards as IdeaShard[]).slice(-24)
			: undefined,
		threads: Array.isArray(parsed.threads)
			? (parsed.threads as CuriosityThread[]).slice(-32)
			: undefined,
		plates: Array.isArray(parsed.plates)
			? (parsed.plates as HolographicPlate[]).slice(0, 12)
			: undefined,
		activePlateId:
			typeof parsed.activePlateId === "string" ? parsed.activePlateId : undefined,
		epistemicClaims: Array.isArray(parsed.epistemicClaims)
			? (parsed.epistemicClaims as EpistemicClaim[]).slice(-40)
			: undefined,
		forecasts: Array.isArray(parsed.forecasts)
			? (parsed.forecasts as ForecastHypothesis[]).slice(-60)
			: undefined,
		holodeck: parsed.holodeck ?? undefined,
		cognitiveLens: parsed.cognitiveLens,
		ergonomics: parsed.ergonomics,
		roomBridgeUrl:
			typeof parsed.roomBridgeUrl === "string" ? parsed.roomBridgeUrl : undefined,
	};
}

export function loadPersistedWorkspace(): PersistedOsWorkspace | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<PersistedOsWorkspace>;
		if (parsed.version !== 2) return null;
		return sanitizePersistedWorkspace(parsed);
	} catch {
		return null;
	}
}

export function savePersistedWorkspace(ws: PersistedOsWorkspace): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ws));
	} catch {
		// Retry with lighter payload if localStorage quota is tight
		try {
			window.localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({
					...ws,
					intel: ws.intel.slice(0, 20),
					storeBuffers: undefined,
					chatByNode: undefined,
				}),
			);
		} catch {
			// Disk state (.observatory/state.json) remains the primary authoritative store
		}
	}
}

export function clearPersistedWorkspace(): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.removeItem(STORAGE_KEY);
	} catch {
		// Ignore
	}
}

export function exportWorkspaceJson(ws: PersistedOsWorkspace): string {
	return JSON.stringify(ws, null, 2);
}

export function parseImportedWorkspace(
	rawJson: string,
): PersistedOsWorkspace | null {
	try {
		const parsed = JSON.parse(rawJson);
		const cleaned = sanitizePersistedWorkspace(parsed);
		return cleaned ? { ...cleaned, savedAt: Date.now() } : null;
	} catch {
		return null;
	}
}
