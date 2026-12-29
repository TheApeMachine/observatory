/**
 * Shared types, constants, and pure Three.js curve/projection helpers for
 * `IsometricGrid`, extracted to keep `src/components/ui/isometric-grid.tsx` modular.
 */

import * as THREE from "three";
import type { StatusLevel } from "../components/ui/status";
import type { LipSyncMetrics } from "./audio-mixer";
import { buildFilletedCurvePath } from "./edge-router";
import type { HeadPose } from "./head-tracker";
import type {
	AgentSpeechBubble,
	ConstructionBeamEvent,
	DelegationBeamEvent,
	DirectorBeat,
	GeoAlert,
	GeoEntity,
	GhostProposal,
	GraphEdge,
	GraphNode,
	RuntimeStatus,
	SpecialNodeKind,
	UplinkBeamEvent,
	WorldIntelItem,
} from "./graph-ir";
import { config } from "./mockup-catalog";

export interface PortRef {
	nodeId: string;
	dir: "in" | "out";
	index: number;
}

export interface PlacementBlueprint {
	kind: "component" | "agent" | "special";
	componentId: string;
	specialKind?: SpecialNodeKind;
	agentPresetId?: string;
	label: string;
}

export interface EffectCommand {
	seq: number;
	nodeId: string;
	fx: string;
}

export interface PacketCommand {
	seq: number;
	port: PortRef;
}

export interface EdgePulseCommand {
	seq: number;
	edgeId: string;
}

export interface IsometricGridProps {
	nodes: GraphNode[];
	connections: GraphEdge[];
	edgeCountsById?: Record<string, number>;
	ghostProposal?: GhostProposal | null;
	onApproveGhost?: () => void;
	onRejectGhost?: () => void;
	geoEntitiesByGlobe?: Record<string, GeoEntity[]>;
	geoAlertsByGlobe?: Record<string, GeoAlert[]>;
	intelByReader?: Record<string, WorldIntelItem[]>;
	onStepReader?: (nodeId: string, delta: number) => void;
	onReadReaderStory?: (nodeId: string) => void;
	onFocusReaderGlobe?: (nodeId: string) => void;
	constructionBeams?: ConstructionBeamEvent[];
	uplinkBeams?: UplinkBeamEvent[];
	delegationBeams?: DelegationBeamEvent[];
	speechBubble?: AgentSpeechBubble | null;
	onDismissSpeech?: () => void;
	onInspectSpeech?: (nodeId: string, anchor: { x: number; y: number }) => void;
	speakingNodeId?: string | null;
	voiceListening?: boolean;
	voiceSpeaking?: boolean;
	autoOsActive?: boolean;
	getLipSyncMetrics?: () => LipSyncMetrics;
	onSpeakToggle?: (text: string) => void;
	celebratingNodeId?: string | null;
	directorBeat?: DirectorBeat | null;
	cinemaCam?: boolean;
	onToggleCinemaCam?: () => void;
	selectedId: string | null;
	onSelect: (id: string | null) => void;
	onOpenPopover?: (
		nodeId: string,
		mode: "config" | "prompt",
		anchor: { x: number; y: number },
	) => void;
	onExpandGlobe?: (nodeId: string) => void;
	returnFromGlobeSeq?: number;
	hoveredPort?: PortRef | null;
	onHoverPort?: (port: PortRef | null) => void;
	wiringFrom?: PortRef | null;
	onWiringChange?: (port: PortRef | null) => void;
	onConnectPorts?: (from: PortRef, to: PortRef) => void;
	onDisconnect?: (connectionId: string) => void;
	onPortPulse?: (port: PortRef) => void;
	placement?: PlacementBlueprint | null;
	placementTurn?: number;
	onRotatePlacement?: () => void;
	onPlaceAtCell?: (cell: [number, number]) => void;
	onCancelPlacement?: () => void;
	movingNodeId?: string | null;
	onStartMove?: (nodeId: string | null) => void;
	onMoveNodeToCell?: (nodeId: string, cell: [number, number]) => void;
	onRotateNode?: (nodeId: string) => void;
	onDeleteNode?: (nodeId: string) => void;
	onEmptyCellPick?: (cell: [number, number]) => void;
	effectCommand?: EffectCommand | null;
	packetCommand?: PacketCommand | null;
	edgePulseCommand?: EdgePulseCommand | null;
	dreamActive?: boolean;
	forgeMission?: { phase?: string; stages?: Record<string, string> } | null;
	rewindSeq?: number;
	xrayActive?: boolean;
	galleryTriggerSeq?: number;
	filmStock?: "observatory" | "andor" | "oblivion";
	reelSnapshotUrl?: string | null;
	reelNodeId?: string | null;
	g2Active?: boolean;
	eclipse?: { startedAt: number; durationMs: number } | null;
	pinArcSeq?: number;
	pinArcFromId?: string | null;
	tourFlowSeq?: number;
	letterboxActive?: boolean;
	orbitalStandby?: boolean;
	memories?: Array<{
		id: string;
		category: string;
		key: string;
		value?: string;
		sourceAgent?: string;
		hitCount?: number;
		tags?: string[];
		links?: string[];
		embedding?: number[];
	}>;
	artifacts?: Array<{ id: string; title: string }>;
	onSpeakingNodePan?: (pan: number) => void;
	visualDensity?: "minimal" | "balanced" | "cinema";
	skyViewActive?: boolean;
	onToggleSkyView?: () => void;
	headTrackEnabled?: boolean;
	headTrackStrength?: number;
	getHeadPose?: () => HeadPose | null;
	memoryRecall?: { seq: number; memoryId?: string; key?: string } | null;
	eurekaCueSeq?: number;
	errorAlertActive?: boolean;
	dawnActive?: boolean;
	camCommand?: {
		seq: number;
		slot: 1 | 2 | 3 | 4;
		hardCut: boolean;
		save?: boolean;
	} | null;
	onCamSlate?: (label: string, hardCut: boolean) => void;
	onMacroFoley?: (
		active: boolean,
		kind: string | null,
		proximity: number,
	) => void;
	onInspectWire?: (edgeId: string) => void;
	onSelectMemoryStar?: (memoryId: string) => void;
	selectedMemoryId?: string | null;
	onMemoryScreenAction?: (
		action: "send" | "next" | "delete" | "close",
		memoryId: string,
	) => void;
	onOpenAppPortal?: (nodeId: string) => void;
	onOpenModule?: (nodeId: string) => void;
	onDropPayload?: (payload: {
		kind: "url" | "file";
		url?: string;
		file?: File;
		cell: [number, number];
	}) => void;
	timeMachineDiff?: {
		changed: Array<{ id: string; grid: [number, number]; label: string }>;
		removed: Array<{ id: string; grid: [number, number]; label: string }>;
		added: Array<{ id: string; grid: [number, number]; label: string }>;
	} | null;
	approvalGates?: Array<{ id: string; pendingCount: number }>;
	councilState?: {
		active: boolean;
		speakerNodeId?: string;
		participantIds?: string[];
	} | null;
	highlightedNodeId?: string | null;
	selectedIds?: string[];
	onToggleMultiSelect?: (nodeId: string) => void;
	onPromoteArtifact?: (artifactId: string, title: string) => void;
	ideaShards?: Array<{
		id: string;
		title: string;
		stage: "vapor" | "liquid" | "solid";
		confidence?: number;
	}>;
	threads?: Array<{
		id: string;
		title: string;
		lifecycle: "spark" | "exploring" | "active" | "waiting_on_you" | "dormant";
		memoryIds?: string[];
	}>;
	holodeck?: {
		active: boolean;
		timelines: Array<{
			id: string;
			name: string;
			kind: "baseline" | "optimistic" | "adversarial";
			stressScore: number;
			nodes: Array<{ label: string; status: "ok" | "warn" | "crit" }>;
		}>;
	} | null;
	epistemicClaims?: Array<{
		id: string;
		statement: string;
		status: "verified" | "contested" | "unknown";
		contradictsIds?: string[];
		hypothesisId?: string;
	}>;
	forecasts?: Array<{
		id: string;
		question: string;
		horizon?: "24-72h" | "1-2w" | "30d";
		status: "active" | "resolved" | "voided";
		probability: number;
		baseRate: number;
		resolvesAt?: number;
		independentSourceCount?: number;
		marketBenchmarks?: Array<{ p: number }>;
		evidence?: Array<{ sourceNodeId?: string; direction?: string }>;
		linkedForecasts?: Array<{
			targetId: string;
			direction: "amplifies" | "inhibits";
			strength?: number;
		}>;
	}>;
	onSpatialAttention?: (attention: {
		hoveredNodeId: string | null;
		hoveredNodeLabel: string | null;
		cameraCenterNodes: Array<{
			id: string;
			label: string;
			status: string;
			kind: string;
		}>;
	}) => void;
}

export interface ProjectedLabel {
	id: string;
	name: string;
	status: StatusLevel;
	runtimeStatus: RuntimeStatus;
	subBadge?: string;
	isGlobe: boolean;
	isReader: boolean;
	readerHasGeo: boolean;
	readerCount: number;
	isGhost: boolean;
	x: number;
	y: number;
	visible: boolean;
}

export interface ProjectedConduitMid {
	id: string;
	label: string;
	x: number;
	y: number;
	visible: boolean;
}

export interface DragWireHud {
	x: number;
	y: number;
	label: string;
	matched: boolean;
	snapped: boolean;
}

export const GRID_HALF = 2; // 5x5 interactive grid
export const GRID_STEP = 4.65;
export const PLINTH_HALF = config.plinth.size / 2;
export const PORT_Y = config.plinth.height * 0.5;

export const DIEGETIC_HALO_COLORS: Record<RuntimeStatus, number | null> = {
	idle: null,
	thinking: 0x38bdf8,
	retrieving: 0x22d3ee,
	streaming: 0x2fd38a,
	tool_calling: 0xffb21f,
	mutating_graph: 0xff7a45,
	awaiting_approval: 0xf59e0b,
	error: 0xff4a5c,
};

export function portKey(p: PortRef): string {
	return `${p.nodeId}:${p.dir}:${p.index}`;
}

export function cellKey(gx: number, gz: number): string {
	return `${gx},${gz}`;
}

export function safePointAt(
	curve: THREE.Curve<THREE.Vector3>,
	u: number,
): THREE.Vector3 | null {
	if (!Number.isFinite(u)) return null;
	if (curve instanceof THREE.CurvePath && curve.curves.length === 0) {
		return null;
	}
	const clamped = Math.max(0, Math.min(1, u));
	try {
		return curve.getPointAt(clamped) ?? curve.getPoint(clamped) ?? null;
	} catch {
		return null;
	}
}

export function safeTangentAt(
	curve: THREE.Curve<THREE.Vector3>,
	u: number,
): THREE.Vector3 | null {
	if (!Number.isFinite(u)) return null;
	if (curve instanceof THREE.CurvePath && curve.curves.length === 0) {
		return null;
	}
	const clamped = Math.max(0, Math.min(1, u));
	const eps = 1e-3;
	const p1 = safePointAt(curve, Math.max(0, clamped - eps));
	const p2 = safePointAt(curve, Math.min(1, clamped + eps));
	if (!p1 || !p2) return null;
	const tan = p2.clone().sub(p1);
	if (tan.lengthSq() <= 1e-8) return null;
	return tan.normalize();
}

export function buildFreeDragCurve(
	startPos: THREE.Vector3,
	startDir: THREE.Vector3,
	endPos: THREE.Vector3,
): THREE.CurvePath<THREE.Vector3> {
	const stub = startPos.clone().addScaledVector(startDir, 0.6);
	const y = startPos.y;
	const target = new THREE.Vector3(endPos.x, y, endPos.z);
	const mid =
		Math.abs(startDir.x) > 0.5
			? new THREE.Vector3(target.x, y, stub.z)
			: new THREE.Vector3(stub.x, y, target.z);
	const pts = [startPos.clone(), stub];
	if (mid.distanceTo(stub) > 0.1 && mid.distanceTo(target) > 0.1) {
		pts.push(mid);
	}
	pts.push(target);
	return buildFilletedCurvePath(pts, 0.34);
}
