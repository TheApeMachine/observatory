import { gsap } from "gsap";
import {
	createEffect,
	createSignal,
	Index,
	onCleanup,
	onMount,
	Show,
} from "solid-js";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { type AgentMotionMood, buildAgentModel } from "../../lib/agent-builder";
import type { LipSyncMetrics } from "../../lib/audio-mixer";
import { buildFilletedCurvePath, ChannelRouter } from "../../lib/edge-router";
import { createExtensionRuntime } from "../../lib/extensions/registry";
import { buildGlobeNodeModel } from "../../lib/globe-node-builder";
import {
	type AgentSpeechBubble,
	type ConstructionBeamEvent,
	type DelegationBeamEvent,
	type DirectorBeat,
	type GeoAlert,
	type GeoEntity,
	type GhostProposal,
	type GraphEdge,
	type GraphNode,
	RUNTIME_STATUS_LABELS,
	type RuntimeStatus,
	runtimeStatusToLevel,
	SPECIAL_NODES,
	type SpecialNodeKind,
	type UplinkBeamEvent,
	type WorldIntelItem,
} from "../../lib/graph-ir";
import {
	createNodeHoloScreen,
	type NodeHoloScreenHandle,
} from "../../lib/holo-screen-builder";
import {
	applyState,
	type BuiltPort,
	buildModel,
	config,
	disposeModel,
	getComponent,
	highlightPort,
	paletteOf,
	protocols,
	runEffect,
	sendPacket,
	setRenderHook,
	sharedProtocols,
	swapIn,
} from "../../lib/mockup-catalog";
import {
	createMasterOsHead,
	type DelegationTarget,
	type OsHeadMood,
} from "../../lib/os-head-builder";
import { computeBoardHalf, getNodePorts } from "../../lib/os-runtime";
import { computeNodePatina } from "../../lib/patina";
import {
	buildReaderNodeModel,
	type SpatialNodeBuiltModel,
} from "../../lib/reader-node-builder";
import { Control } from "./control";
import { Status, type StatusLevel } from "./status";
import { useTheme } from "./theme";
import { Typography } from "./typography";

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

interface IsometricGridProps {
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
	timeMachineNodes?: Array<{ id: string; grid: [number, number] }> | null;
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
		tags?: string[];
		links?: string[];
		embedding?: number[];
	}>;
	artifacts?: Array<{ id: string; title: string }>;
	onSpeakingNodePan?: (pan: number) => void;
	visualDensity?: "minimal" | "balanced" | "cinema";
	skyViewActive?: boolean;
	onToggleSkyView?: () => void;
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
	// Pillars 1-9 lean plugin state & interaction hooks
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

interface ProjectedMemoryTag {
	id: string;
	key: string;
	category: string;
	x: number;
	y: number;
	visible: boolean;
}

interface ProjectedLabel {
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

interface ProjectedConduitMid {
	id: string;
	label: string;
	x: number;
	y: number;
	visible: boolean;
}

interface DragWireHud {
	x: number;
	y: number;
	label: string;
	matched: boolean;
	snapped: boolean;
}

export const GRID_HALF = 2; // 5x5 interactive grid
const GRID_STEP = 4.65;
const PLINTH_HALF = config.plinth.size / 2;
const PORT_Y = config.plinth.height * 0.5;

const DIEGETIC_HALO_COLORS: Record<RuntimeStatus, number | null> = {
	idle: null,
	thinking: 0x38bdf8,
	retrieving: 0x22d3ee,
	streaming: 0x2fd38a,
	tool_calling: 0xffb21f,
	mutating_graph: 0xff7a45,
	awaiting_approval: 0xf59e0b,
	error: 0xff4a5c,
};

function portKey(p: PortRef): string {
	return `${p.nodeId}:${p.dir}:${p.index}`;
}

function cellKey(gx: number, gz: number): string {
	return `${gx},${gz}`;
}

function safePointAt(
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

function safeTangentAt(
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

function buildFreeDragCurve(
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

export const IsometricGrid = (props: IsometricGridProps) => {
	const { mode, contrast } = useTheme();
	const [cameraMode, setCameraMode] = createSignal<
		"overview" | "focus" | "top" | "low" | "sky"
	>("overview");
	const [memoryTags, setMemoryTags] = createSignal<ProjectedMemoryTag[]>([]);
	const [hoveredMemoryStarId, setHoveredMemoryStarId] = createSignal<
		string | null
	>(null);
	const [labels, setLabels] = createSignal<ProjectedLabel[]>([]);
	const [hoveredConduit, setHoveredConduit] =
		createSignal<ProjectedConduitMid | null>(null);
	const [selectedConduitId, setSelectedConduitId] = createSignal<string | null>(
		null,
	);
	const [dragWireHud, setDragWireHud] = createSignal<DragWireHud | null>(null);
	const [hoveredCell, setHoveredCell] = createSignal<[number, number] | null>(
		null,
	);
	const [webglFailed, setWebglFailed] = createSignal(false);
	const [masterHud, setMasterHud] = createSignal<{
		x: number;
		y: number;
		state: string;
		mood: OsHeadMood;
		visible: boolean;
	} | null>(null);

	let viewportEl: HTMLDivElement | undefined;
	let canvasEl: HTMLCanvasElement | undefined;

	// Imperative hooks into the mounted Three.js scene
	let syncNodesFn: (() => void) | undefined;
	let syncConnectionsFn: (() => void) | undefined;
	let syncPaletteFn: (() => void) | undefined;
	let syncGlobeFeedsFn: (() => void) | undefined;
	let syncReaderFeedsFn: (() => void) | undefined;
	let spawnBeamsFn: ((beams: ConstructionBeamEvent[]) => void) | undefined;
	let spawnUplinksFn: ((uplinks: UplinkBeamEvent[]) => void) | undefined;
	let spawnDelegationsFn: ((beams: DelegationBeamEvent[]) => void) | undefined;
	let directorFrameFn: ((beat: DirectorBeat) => void) | undefined;
	let runEffectFn: ((cmd: EffectCommand) => void) | undefined;
	let firePacketFn: ((cmd: PacketCommand) => void) | undefined;
	let pulseEdgeFn: ((edgeId: string) => void) | undefined;
	let triggerRewindFn: (() => void) | undefined;
	let triggerGalleryFn: (() => void) | undefined;
	let triggerPinArcFn: (() => void) | undefined;
	let triggerTourFlowFn: (() => void) | undefined;
	let triggerEurekaFn: (() => void) | undefined;
	let handleCamCommandFn:
		| ((cmd: { slot: 1 | 2 | 3 | 4; hardCut: boolean; save?: boolean }) => void)
		| undefined;
	let pinArcSeqLocal = 0;
	let lastPinArcEvent: {
		seq: number;
		from: { x: number; y: number; z: number };
		to: { x: number; y: number; z: number };
	} | null = null;
	let batonSeq = 0;
	let lastBatonEvent: {
		seq: number;
		from: { x: number; y: number; z: number };
		to: { x: number; y: number; z: number };
		color: string;
	} | null = null;
	let syncHighlightsFn: (() => void) | undefined;
	let startPortDragFn:
		| ((port: PortRef, clientX: number, clientY: number) => void)
		| undefined;
	let flyPresetFn:
		| ((
				preset: "overview" | "focus" | "top" | "low" | "sky",
				nodeId?: string,
		  ) => void)
		| undefined;
	let diveIntoGlobeFn: ((nodeId: string) => void) | undefined;

	const goToPreset = (
		preset: "overview" | "focus" | "top" | "low" | "sky",
		nodeId?: string,
	) => {
		setCameraMode(preset);
		if (preset === "sky") {
			if (!props.skyViewActive) props.onToggleSkyView?.();
		} else if (props.skyViewActive) {
			props.onToggleSkyView?.();
		}
		flyPresetFn?.(preset, nodeId);
	};

	const allRenderNodes = () => [
		...props.nodes,
		...(props.ghostProposal?.nodes ?? []),
	];

	const allRenderEdges = () => [
		...props.connections,
		...(props.ghostProposal?.edges ?? []),
	];

	const occupiedCells = () => {
		const set = new Set<string>();
		for (const n of allRenderNodes()) {
			if (n.id === props.movingNodeId) continue;
			set.add(cellKey(n.grid[0], n.grid[1]));
		}
		return set;
	};

	// Reactive bridges into Three.js
	let lastConduitTopoSig = "";
	const computeConduitTopoSig = () => {
		const nodeSig = allRenderNodes()
			.map(
				(n) =>
					`${n.id}:${n.grid[0]},${n.grid[1]}:${n.turn}:${n.typeIndex}:${n.specialKind ?? ""}:${n.agentPresetId ?? ""}:${n.isGhost ? 1 : 0}`,
			)
			.join("|");
		const edgeSig = allRenderEdges()
			.map(
				(e) =>
					`${e.id}:${e.fromNode}:${e.fromPort}->${e.toNode}:${e.toPort}:${e.contract}:${e.isGhost ? 1 : 0}`,
			)
			.join("|");
		return `${nodeSig}#${edgeSig}`;
	};

	createEffect(() => {
		for (const n of allRenderNodes()) {
			void n.typeIndex;
			void n.stateIndex;
			void n.turn;
			void n.grid[0];
			void n.grid[1];
			void n.agentPresetId;
			void n.specialKind;
			void n.isGhost;
			void n.runtimeState.status;
			void n.config.focusLng;
			void n.config.readerStoryIndex;
		}
		try {
			syncNodesFn?.();
			const topoSig = computeConduitTopoSig();
			if (topoSig !== lastConduitTopoSig) {
				lastConduitTopoSig = topoSig;
				syncConnectionsFn?.();
			}
		} catch (err) {
			console.error("[IsometricGrid] syncNodes effect error:", err);
		}
	});

	createEffect(() => {
		for (const c of allRenderEdges()) {
			void c.id;
			void c.isGhost;
		}
		try {
			const topoSig = computeConduitTopoSig();
			if (topoSig !== lastConduitTopoSig) {
				lastConduitTopoSig = topoSig;
				syncConnectionsFn?.();
			}
		} catch (err) {
			console.error("[IsometricGrid] syncConnections effect error:", err);
		}
	});

	createEffect(() => {
		void props.geoEntitiesByGlobe;
		void props.geoAlertsByGlobe;
		syncGlobeFeedsFn?.();
	});

	createEffect(() => {
		void props.intelByReader;
		syncReaderFeedsFn?.();
	});

	createEffect(() => {
		const beams = props.constructionBeams;
		if (beams && beams.length > 0) spawnBeamsFn?.(beams);
	});

	createEffect(() => {
		const uplinks = props.uplinkBeams;
		if (uplinks && uplinks.length > 0) spawnUplinksFn?.(uplinks);
	});

	createEffect(() => {
		const delegations = props.delegationBeams;
		if (delegations && delegations.length > 0) {
			spawnDelegationsFn?.(delegations);
		}
	});

	createEffect(() => {
		const beat = props.directorBeat;
		if (beat && props.cinemaCam !== false) directorFrameFn?.(beat);
	});

	createEffect(() => {
		void props.hoveredPort;
		void props.wiringFrom;
		void props.edgeCountsById;
		void selectedConduitId();
		syncHighlightsFn?.();
	});

	createEffect(() => {
		const cmd = props.effectCommand;
		if (cmd && cmd.seq > 0) runEffectFn?.(cmd);
	});

	createEffect(() => {
		const cmd = props.packetCommand;
		if (cmd && cmd.seq > 0) firePacketFn?.(cmd);
	});

	createEffect(() => {
		const cmd = props.edgePulseCommand;
		if (cmd && cmd.seq > 0) pulseEdgeFn?.(cmd.edgeId);
	});

	createEffect(() => {
		const seq = props.returnFromGlobeSeq;
		if (seq && seq > 0) goToPreset("overview");
	});

	createEffect(() => {
		const seq = props.rewindSeq;
		if (seq && seq > 0) triggerRewindFn?.();
	});

	createEffect(() => {
		const seq = props.galleryTriggerSeq;
		if (seq && seq > 0) triggerGalleryFn?.();
	});

	createEffect(() => {
		const seq = props.pinArcSeq;
		if (seq && seq > 0) triggerPinArcFn?.();
	});

	createEffect(() => {
		const seq = props.tourFlowSeq;
		if (seq && seq > 0) triggerTourFlowFn?.();
	});

	createEffect(() => {
		const seq = props.eurekaCueSeq;
		if (seq && seq > 0) triggerEurekaFn?.();
	});

	createEffect(() => {
		const sky = Boolean(props.skyViewActive);
		if (sky) {
			setCameraMode("sky");
			flyPresetFn?.("sky");
		} else if (cameraMode() === "sky") {
			setCameraMode("overview");
			flyPresetFn?.("overview");
		}
	});

	createEffect(() => {
		const cmd = props.camCommand;
		if (cmd && cmd.seq > 0) {
			handleCamCommandFn?.({
				slot: cmd.slot,
				hardCut: cmd.hardCut,
				save: cmd.save,
			});
		}
	});

	createEffect(() => {
		mode();
		contrast();
		syncPaletteFn?.();
	});

	onMount(() => {
		if (!viewportEl || !canvasEl) return;

		let renderer: THREE.WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({
				canvas: canvasEl,
				antialias: true,
				alpha: true,
			});
		} catch {
			setWebglFailed(true);
			return;
		}

		renderer.setClearColor(0x000000, 0);
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFShadowMap;
		renderer.toneMapping = THREE.AgXToneMapping;
		renderer.localClippingEnabled = true;
		renderer.toneMappingExposure = 1.08;

		const scene = new THREE.Scene();
		const world = new THREE.Group();
		scene.add(world);

		const pmrem = new THREE.PMREMGenerator(renderer);
		const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
		scene.environment = envTex;
		scene.environmentIntensity = 0.68;

		const camera = new THREE.PerspectiveCamera(36, 1, 0.2, 220);
		camera.position.set(16.5, 15.2, 19.2);

		const controls = new OrbitControls(camera, canvasEl);
		controls.target.set(0, 0.6, 0);
		controls.enableDamping = true;
		controls.dampingFactor = 0.065;
		controls.rotateSpeed = 0.72;
		controls.zoomSpeed = 0.92;
		controls.panSpeed = 0.8;
		controls.screenSpacePanning = false;
		controls.minDistance = 4.2;
		controls.maxDistance = 48;
		controls.minPolarAngle = 0.14;
		controls.maxPolarAngle = Math.PI / 2 - 0.06;
		controls.update();

		const hemi = new THREE.HemisphereLight(
			config.lights.hemi.sky,
			config.lights.hemi.ground,
			1.18,
		);
		const sun = new THREE.DirectionalLight("#FFF8F0", 2.08);
		sun.position.set(12, 24, 16);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		sun.shadow.camera.left = -22;
		sun.shadow.camera.right = 22;
		sun.shadow.camera.top = 22;
		sun.shadow.camera.bottom = -22;
		sun.shadow.camera.near = 0.5;
		sun.shadow.camera.far = 65;
		sun.shadow.bias = -0.0005;
		sun.shadow.normalBias = 0.02;

		const rim = new THREE.DirectionalLight("#9DB8FF", 0.72);
		rim.position.set(-16, 10, -14);

		// Dynamic Mood Spotlight — glides over active acting robots & shifts hue with OS cognitive state
		const moodLight = new THREE.PointLight("#818CF8", 1.2, 22, 1.6);
		moodLight.position.set(0, 5.2, 0);
		const moodTargetPos = new THREE.Vector3(0, 5.2, 0);
		const moodTargetColor = new THREE.Color("#818CF8");
		let moodTargetIntensity = 0.85;
		// Voice-coupled downward spotlight beneath Master Core (ripples cyan/amber light onto table as OS speaks)
		const voiceSpot = new THREE.SpotLight(
			0x38bdf8,
			0.9,
			18,
			Math.PI * 0.36,
			0.85,
			1.4,
		);
		voiceSpot.position.set(0, 4.9, -3.5);
		voiceSpot.target.position.set(0, 0, -2.5);
		scene.add(voiceSpot, voiceSpot.target);
		scene.add(hemi, sun, rim, moodLight);

		// Emissive Spill Pools: 3 tiny shadowless tabletop bounce PointLights tracking hottest live nodes
		const bounceLights = [0, 1, 2].map(() => {
			const pl = new THREE.PointLight(0x38bdf8, 0, 5.5, 2.0);
			pl.position.set(0, 0.85, 0);
			world.add(pl);
			return pl;
		});
		const bounceTargetCol = new THREE.Color();
		const bounceTargetPos = new THREE.Vector3();
		const rimBaseColor = new THREE.Color(0x9db8ff);
		const rimGoldColor = new THREE.Color(0xffd07b);
		const cornerBaseColor = new THREE.Color(0x38bdf8);
		const cornerCrimson = new THREE.Color(0xef4444);
		const cornerAmber = new THREE.Color(0xf59e0b);
		let eurekaAge = 99;
		const EUREKA_DURATION = 1.8;
		const baseFloorOpacity = 0.78;
		const cursorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.5);
		const cursorWorld = new THREE.Vector3();
		let cursorWorldValid = false;
		let lastSpatialEmitAt = 0;
		let lastSpatialSig = "";
		let lastCursorMoveAt = 0;
		let latestMemoryStars: Array<{
			id: string;
			key: string;
			category: string;
			x: number;
			y: number;
			z: number;
		}> = [];
		let lastMemoryTagsSig = "";

		// Exponential depth fog + rich nocturnal obsidian-indigo skydome for strong figure-ground contrast
		scene.fog = new THREE.FogExp2(0x040812, 0.0085);
		const skyGeo = new THREE.SphereGeometry(95, 32, 20);
		const skyMat = new THREE.ShaderMaterial({
			side: THREE.BackSide,
			depthWrite: false,
			uniforms: {
				uHorizonColor: { value: new THREE.Color(0x0c1c33) },
				uZenithColor: { value: new THREE.Color(0x04070f) },
			},
			vertexShader: `
				varying vec3 vWorldPos;
				void main() {
					vec4 wp = modelMatrix * vec4(position, 1.0);
					vWorldPos = wp.xyz;
					gl_Position = projectionMatrix * viewMatrix * wp;
				}
			`,
			fragmentShader: `
				uniform vec3 uHorizonColor;
				uniform vec3 uZenithColor;
				varying vec3 vWorldPos;
				void main() {
					float h = clamp(normalize(vWorldPos).y * 1.4 + 0.15, 0.0, 1.0);
					vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.72));
					gl_FragColor = vec4(col, 0.92);
				}
			`,
		});
		const skyMesh = new THREE.Mesh(skyGeo, skyMat);
		scene.add(skyMesh);
		const baseHorizonColor = new THREE.Color(0x0b1220);
		const targetHorizonColor = new THREE.Color(0x0b1220);

		// Procedural PBR micro-anodized dark slate tabletop texture + roughness map
		const buildDeckTextures = () => {
			const sz = 512;
			const colCanvas = document.createElement("canvas");
			colCanvas.width = sz;
			colCanvas.height = sz;
			const cctx = colCanvas.getContext("2d");
			const rghCanvas = document.createElement("canvas");
			rghCanvas.width = sz;
			rghCanvas.height = sz;
			const rctx = rghCanvas.getContext("2d");
			if (cctx && rctx) {
				cctx.fillStyle = "#141a26";
				cctx.fillRect(0, 0, sz, sz);
				rctx.fillStyle = "#b8b8b8";
				rctx.fillRect(0, 0, sz, sz);
				// Subtle brushed slate grain
				for (let i = 0; i < 4200; i++) {
					const x = Math.random() * sz;
					const y = Math.random() * sz;
					const a = Math.random() * 0.04;
					cctx.fillStyle =
						Math.random() > 0.5
							? `rgba(180,210,255,${a})`
							: `rgba(0,0,0,${a * 1.4})`;
					cctx.fillRect(x, y, 2 + Math.random() * 6, 1);
					const rv = 155 + Math.floor(Math.random() * 55);
					rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
					rctx.fillRect(x, y, 3, 2);
				}
				// Etched coordinate hairline grid + crosshair ticks
				cctx.strokeStyle = "rgba(120, 165, 225, 0.08)";
				cctx.lineWidth = 1;
				for (let p = 0; p <= sz; p += 64) {
					cctx.beginPath();
					cctx.moveTo(p, 0);
					cctx.lineTo(p, sz);
					cctx.moveTo(0, p);
					cctx.lineTo(sz, p);
					cctx.stroke();
				}
				rctx.strokeStyle = "#707070";
				rctx.lineWidth = 2;
				for (let p = 0; p <= sz; p += 128) {
					rctx.strokeRect(p - 6, p - 6, 12, 12);
				}
			}
			const map = new THREE.CanvasTexture(colCanvas);
			map.wrapS = map.wrapT = THREE.RepeatWrapping;
			map.repeat.set(3, 3);
			map.colorSpace = THREE.SRGBColorSpace;
			const roughnessMap = new THREE.CanvasTexture(rghCanvas);
			roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
			roughnessMap.repeat.set(3, 3);
			return { map, roughnessMap };
		};
		const deckTex = buildDeckTextures();

		// Dynamically Expanding Architectural Control Plane + Sculpted Tabletop Pedestal
		let currentGridHalf = GRID_HALF;
		const computePlateSpan = (half: number) => (half * 2 + 1) * GRID_STEP + 1.4;
		let PLATE_SPAN = computePlateSpan(currentGridHalf);
		let floorGeo = new THREE.BoxGeometry(PLATE_SPAN, 0.28, PLATE_SPAN);
		const floorMat = new THREE.MeshStandardMaterial({
			color: 0xffffff,
			map: deckTex.map,
			roughnessMap: deckTex.roughnessMap,
			roughness: 0.62,
			metalness: 0.34,
			transparent: true,
			opacity: 0.78,
			depthWrite: false,
		});
		const floorMesh = new THREE.Mesh(floorGeo, floorMat);
		// Top face sits at y = -0.005 (above tableReflector at y = -0.014) for satin anodized-slate reflection!
		floorMesh.position.y = -0.145;
		floorMesh.renderOrder = -1;
		floorMesh.receiveShadow = true;
		world.add(floorMesh);

		// 4D Time Machine translucent amber ghost silhouette group
		const tmGroup = new THREE.Group();
		tmGroup.name = "time-machine-ghosts";
		world.add(tmGroup);
		const tmGeo = new THREE.BoxGeometry(
			config.plinth.size * 0.88,
			0.9,
			config.plinth.size * 0.88,
		);
		const tmMat = new THREE.MeshBasicMaterial({
			color: 0xf59e0b,
			transparent: true,
			opacity: 0.16,
			depthWrite: false,
		});
		const tmEdgeGeo = new THREE.EdgesGeometry(tmGeo);
		const tmEdgeMat = new THREE.LineBasicMaterial({
			color: 0xfbbf24,
			transparent: true,
			opacity: 0.58,
		});
		let lastTmSig = "";

		// Subtle low-res planar reflection gleaming softly through the brushed dark slate tabletop
		let reflectorGeo = new THREE.PlaneGeometry(
			PLATE_SPAN - 0.16,
			PLATE_SPAN - 0.16,
		);
		const tableReflector = new Reflector(reflectorGeo, {
			clipBias: 0.004,
			textureWidth: 512,
			textureHeight: 512,
			color: 0x222d42,
		});
		tableReflector.rotation.x = -Math.PI / 2;
		tableReflector.position.y = -0.014;
		tableReflector.renderOrder = -2;
		world.add(tableReflector);

		// Reusable radial contact-AO shadow texture grounding plinths firmly onto the slate deck
		const buildAoTexture = () => {
			const c = document.createElement("canvas");
			c.width = 128;
			c.height = 128;
			const g = c.getContext("2d");
			if (g) {
				const grad = g.createRadialGradient(64, 64, 18, 64, 64, 62);
				grad.addColorStop(0, "rgba(0,0,0,0.62)");
				grad.addColorStop(0.65, "rgba(0,0,0,0.28)");
				grad.addColorStop(1, "rgba(0,0,0,0)");
				g.fillStyle = grad;
				g.fillRect(0, 0, 128, 128);
			}
			return new THREE.CanvasTexture(c);
		};
		const contactAoTex = buildAoTexture();
		const contactAoGeo = new THREE.PlaneGeometry(
			config.plinth.size * 1.48,
			config.plinth.size * 1.48,
		);
		const contactAoMat = new THREE.MeshBasicMaterial({
			map: contactAoTex,
			transparent: true,
			depthWrite: false,
		});

		let pedestalGeo = new THREE.BoxGeometry(
			PLATE_SPAN + 1.5,
			0.44,
			PLATE_SPAN + 1.5,
		);
		const pedestalMat = new THREE.MeshStandardMaterial({
			color: 0x0c1018,
			roughness: 0.72,
			metalness: 0.28,
		});
		const pedestalMesh = new THREE.Mesh(pedestalGeo, pedestalMat);
		pedestalMesh.position.y = -0.52;
		pedestalMesh.receiveShadow = true;
		world.add(pedestalMesh);

		// Multi-tiered machined aerospace chamfer skirt + recessed OS-health perimeter light trough
		const troughGeo = new THREE.EdgesGeometry(
			new THREE.BoxGeometry(PLATE_SPAN + 0.34, 0.04, PLATE_SPAN + 0.34),
		);
		const troughMat = new THREE.LineBasicMaterial({
			color: 0x38bdf8,
			transparent: true,
			opacity: 0.52,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		const perimeterTroughLine = new THREE.LineSegments(troughGeo, troughMat);
		perimeterTroughLine.position.y = -0.26;
		world.add(perimeterTroughLine);

		// Precision etched coordinate ruler ticks (-2..+2) glowing faintly along the rim
		const rulerPts: number[] = [];
		const rEdge = PLATE_SPAN * 0.5 + 0.08;
		for (let i = -GRID_HALF; i <= GRID_HALF; i++) {
			const pos = i * GRID_STEP;
			const tickLen = i === 0 ? 0.42 : 0.24;
			// North & South rim ticks
			rulerPts.push(pos, 0.012, -rEdge, pos, 0.012, -rEdge - tickLen);
			rulerPts.push(pos, 0.012, rEdge, pos, 0.012, rEdge + tickLen);
			// East & West rim ticks
			rulerPts.push(-rEdge, 0.012, pos, -rEdge - tickLen, 0.012, pos);
			rulerPts.push(rEdge, 0.012, pos, rEdge + tickLen, 0.012, pos);
		}
		const rulerGeo = new THREE.BufferGeometry();
		rulerGeo.setAttribute(
			"position",
			new THREE.Float32BufferAttribute(rulerPts, 3),
		);
		const rulerMat = new THREE.LineBasicMaterial({
			color: 0x7dd3fc,
			transparent: true,
			opacity: 0.34,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		const rulerTicks = new THREE.LineSegments(rulerGeo, rulerMat);
		world.add(rulerTicks);

		// Recessed circular Master Core Emitter Well embedded in slate beneath Master Core (0, 0.018, -3.5)
		const emitterWellGroup = new THREE.Group();
		emitterWellGroup.position.set(0, 0.018, -3.5);
		const wellHousingGeo = new THREE.RingGeometry(0.92, 1.38, 64);
		const wellHousingMat = new THREE.MeshStandardMaterial({
			color: 0x0b111c,
			roughness: 0.32,
			metalness: 0.85,
			side: THREE.DoubleSide,
		});
		const wellHousing = new THREE.Mesh(wellHousingGeo, wellHousingMat);
		wellHousing.rotation.x = -Math.PI / 2;
		emitterWellGroup.add(wellHousing);

		const irisOuterGeo = new THREE.RingGeometry(
			1.18,
			1.24,
			48,
			1,
			0,
			Math.PI * 1.65,
		);
		const irisOuterMat = new THREE.MeshBasicMaterial({
			color: 0x38bdf8,
			transparent: true,
			opacity: 0.65,
			blending: THREE.AdditiveBlending,
			side: THREE.DoubleSide,
			depthWrite: false,
		});
		const emitterWellOuter = new THREE.Mesh(irisOuterGeo, irisOuterMat);
		emitterWellOuter.rotation.x = -Math.PI / 2;
		emitterWellOuter.position.y = 0.006;
		emitterWellGroup.add(emitterWellOuter);

		const irisInnerGeo = new THREE.RingGeometry(
			0.76,
			0.82,
			36,
			1,
			0,
			Math.PI * 1.4,
		);
		const irisInnerMat = new THREE.MeshBasicMaterial({
			color: 0xa78bfa,
			transparent: true,
			opacity: 0.58,
			blending: THREE.AdditiveBlending,
			side: THREE.DoubleSide,
			depthWrite: false,
		});
		const emitterWellInner = new THREE.Mesh(irisInnerGeo, irisInnerMat);
		emitterWellInner.rotation.x = -Math.PI / 2;
		emitterWellInner.position.y = 0.008;
		emitterWellGroup.add(emitterWellInner);
		world.add(emitterWellGroup);

		// Blueprint / Holodeck Laser Scan-Grid Overlay (activates during Ghost / TimeMachine / Holodeck)
		const bpGridPts: number[] = [];
		const bpHalf = PLATE_SPAN * 0.5;
		const bpStep = PLATE_SPAN / 16;
		for (let i = 0; i <= 16; i++) {
			const c = -bpHalf + i * bpStep;
			bpGridPts.push(c, 0.024, -bpHalf, c, 0.024, bpHalf);
			bpGridPts.push(-bpHalf, 0.024, c, bpHalf, 0.024, c);
		}
		const bpGridGeo = new THREE.BufferGeometry();
		bpGridGeo.setAttribute(
			"position",
			new THREE.Float32BufferAttribute(bpGridPts, 3),
		);
		const bpGridMat = new THREE.LineBasicMaterial({
			color: 0x38bdf8,
			transparent: true,
			opacity: 0,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		const blueprintScanGrid = new THREE.LineSegments(bpGridGeo, bpGridMat);
		blueprintScanGrid.visible = false;
		world.add(blueprintScanGrid);

		let rimGeo = new THREE.EdgesGeometry(
			new THREE.BoxGeometry(PLATE_SPAN + 0.06, 0.29, PLATE_SPAN + 0.06),
		);
		const rimMat = new THREE.LineBasicMaterial({
			color: 0x5c72a8,
			transparent: true,
			opacity: 0.42,
		});
		const rimLine = new THREE.LineSegments(rimGeo, rimMat);
		rimLine.position.y = -0.145;
		world.add(rimLine);

		// Four crisp illuminated corner telemetry markers on the platform corners
		const cornerBracketGeo = new THREE.BoxGeometry(0.95, 0.04, 0.09);
		const cornerBracketMat = new THREE.MeshBasicMaterial({
			color: 0x6384ff,
			transparent: true,
			opacity: 0.62,
		});
		const cornerSigns: Array<[number, number]> = [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		];
		const cornerBars: Array<{
			sx: number;
			sz: number;
			barX: THREE.Mesh;
			barZ: THREE.Mesh;
		}> = [];
		const positionCornerBrackets = (span: number) => {
			const cHalf = span * 0.5 - 0.18;
			for (const b of cornerBars) {
				b.barX.position.set(b.sx * (cHalf - 0.42), 0.015, b.sz * cHalf);
				b.barZ.position.set(b.sx * cHalf, 0.015, b.sz * (cHalf - 0.42));
			}
		};
		for (const [sx, sz] of cornerSigns) {
			const barX = new THREE.Mesh(cornerBracketGeo, cornerBracketMat);
			const barZ = new THREE.Mesh(cornerBracketGeo, cornerBracketMat);
			barZ.rotation.y = Math.PI / 2;
			world.add(barX, barZ);
			cornerBars.push({ sx, sz, barX, barZ });
		}
		positionCornerBrackets(PLATE_SPAN);

		// Wide concentric orbital radar rings framing the floating diorama in spatial void
		let radarRingAGeo = new THREE.RingGeometry(
			PLATE_SPAN * 0.75,
			PLATE_SPAN * 0.754,
			96,
		);
		const radarRingAMat = new THREE.MeshBasicMaterial({
			color: 0x5b76b8,
			transparent: true,
			opacity: 0.18,
			side: THREE.DoubleSide,
		});
		const radarRingA = new THREE.Mesh(radarRingAGeo, radarRingAMat);
		radarRingA.rotation.x = -Math.PI / 2;
		radarRingA.position.y = -0.45;
		world.add(radarRingA);

		let radarRingBGeo = new THREE.RingGeometry(
			PLATE_SPAN * 0.92,
			PLATE_SPAN * 0.923,
			128,
		);
		const radarRingBMat = new THREE.MeshBasicMaterial({
			color: 0x38bdf8,
			transparent: true,
			opacity: 0.12,
			side: THREE.DoubleSide,
		});
		const radarRingB = new THREE.Mesh(radarRingBGeo, radarRingBMat);
		radarRingB.rotation.x = -Math.PI / 2;
		radarRingB.position.y = -0.7;
		world.add(radarRingB);

		// Drifting atmospheric orbital motes for cinema depth & parallax
		const MOTE_COUNT = 160;
		const motePositions = new Float32Array(MOTE_COUNT * 3);
		for (let i = 0; i < MOTE_COUNT; i++) {
			const angle = (i / MOTE_COUNT) * Math.PI * 2 + ((i * 1.618033) % 1);
			const radius = 10.5 + ((i * 7.31) % 21);
			const y = -1.2 + ((i * 3.17) % 15.5);
			motePositions[i * 3] = Math.cos(angle) * radius;
			motePositions[i * 3 + 1] = y;
			motePositions[i * 3 + 2] = Math.sin(angle) * radius;
		}
		const motesGeo = new THREE.BufferGeometry();
		motesGeo.setAttribute(
			"position",
			new THREE.BufferAttribute(motePositions, 3),
		);
		const motesMat = new THREE.PointsMaterial({
			color: 0x7dd3fc,
			size: 0.16,
			transparent: true,
			opacity: 0.42,
			sizeAttenuation: true,
			depthWrite: false,
		});
		const motesPoints = new THREE.Points(motesGeo, motesMat);
		world.add(motesPoints);

		// Floating Point-Cloud Master OS Head (ARKit-rigged facecap.glb, commanding scale,
		// inner depth occlusion, volumetric projection cone & 3D Neural Thought Tree)
		const masterHead = createMasterOsHead(renderer);
		masterHead.root.position.set(0, 5.1, -3.5);
		world.add(masterHead.root);

		// Crash-isolated modular sceneLayer extensions (src/lib/extensions/plugins/*.ts)
		const extensionRuntime = createExtensionRuntime();
		extensionRuntime.mountAll({
			THREE,
			world,
			scene,
			camera,
			gridStep: GRID_STEP,
			gridHalf: GRID_HALF,
		});
		const headLookTarget = new THREE.Vector3();
		const headHudAnchor = new THREE.Vector3();
		let lastMasterHudSig = "";
		const defaultLips: LipSyncMetrics = {
			rms: 0,
			low: 0,
			mid: 0,
			high: 0,
			speaking: false,
			alertSpeaking: false,
			micLevel: 0,
		};

		// Post-processing: Hardware MSAA (samples: 4) + AgX-tuned UnrealBloomPass + Cinema Finish ShaderPass
		const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
			type: THREE.HalfFloatType,
			samples: 4,
		});
		const composer = new EffectComposer(renderer, composerTarget);
		const renderPass = new RenderPass(scene, camera);
		renderPass.clearAlpha = 0;
		const bloomPass = new UnrealBloomPass(
			new THREE.Vector2(1, 1),
			0.3, // surgical selective strength
			0.42, // tighter radius so beveled edges stay crisp
			0.58, // higher threshold so only HDR strips, cores, and stars bloom
		);
		const cinemaPass = new ShaderPass({
			uniforms: {
				tDiffuse: { value: null },
				uTime: { value: 0 },
				uGrain: { value: 0.014 },
				uVignette: { value: 0.28 },
				uChroma: { value: 0.0 },
				uLetterbox: { value: 0.0 },
				uFocusRack: { value: 0.0 },
				uDofAmount: { value: 0.0 },
				uShadowTint: { value: new THREE.Color(0x060d1c) },
				uHighlightTint: { value: new THREE.Color(0xffffff) },
				uGradeMix: { value: 0.16 },
			},
			vertexShader: `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: `
				uniform sampler2D tDiffuse;
				uniform float uTime;
				uniform float uGrain;
				uniform float uVignette;
				uniform float uChroma;
				uniform float uLetterbox;
				uniform float uFocusRack;
				uniform float uDofAmount;
				uniform vec3 uShadowTint;
				uniform vec3 uHighlightTint;
				uniform float uGradeMix;
				varying vec2 vUv;
				float rand(vec2 co) {
					return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
				}
				void main() {
					if (vUv.y < uLetterbox || vUv.y > (1.0 - uLetterbox)) {
						gl_FragColor = vec4(0.01, 0.015, 0.025, 1.0);
						return;
					}
					vec2 centered = vUv - 0.5;
					float dist = length(centered);
					vec2 ca = centered * (uChroma + uFocusRack * 0.0025) * dist * 2.0;
					float r = texture2D(tDiffuse, vUv + ca).r;
					vec4 base = texture2D(tDiffuse, vUv);
					float b = texture2D(tDiffuse, vUv - ca).b;
					vec3 col = vec3(r, base.g, b);

					// Subtle macro optical bokeh around outer frame during close-up hero shots
					float bokehMask = smoothstep(0.24, 0.68, dist) * uDofAmount;
					if (bokehMask > 0.005) {
						float rad = bokehMask * 0.0055;
						vec3 acc = col;
						acc += texture2D(tDiffuse, vUv + vec2(rad, 0.0)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(-rad, 0.0)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(0.0, rad)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(0.0, -rad)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(rad * 0.707, rad * 0.707)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(-rad * 0.707, rad * 0.707)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(rad * 0.707, -rad * 0.707)).rgb;
						acc += texture2D(tDiffuse, vUv + vec2(-rad * 0.707, -rad * 0.707)).rgb;
						col = mix(col, acc / 9.0, clamp(bokehMask, 0.0, 0.75));
					}

					float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
					vec3 graded = mix(col + uShadowTint * (1.0 - luma) * 0.24, col * uHighlightTint, smoothstep(0.35, 1.0, luma));
					col = mix(col, graded, uGradeMix);
					float vig = 1.0 - smoothstep(0.42, 0.96, dist) * (uVignette + uFocusRack * 0.28);
					col *= vig;
					float grain = (rand(vUv * 400.0 + fract(uTime)) - 0.5) * uGrain;
					col += grain;
					gl_FragColor = vec4(col, base.a);
				}
			`,
		});
		let ewmaFrameMs = 16.6;
		let perfDegraded = false;
		let chromaPulse = 0;
		let focusRackPulse = 0;
		const outputPass = new OutputPass();
		composer.addPass(renderPass);
		composer.addPass(bloomPass);
		composer.addPass(cinemaPass);
		composer.addPass(outputPass);

		const slotBorderMat = new THREE.LineBasicMaterial({
			color: 0x4b5770,
			transparent: true,
			opacity: 0.32,
		});
		const slotGeo = new THREE.EdgesGeometry(
			new THREE.BoxGeometry(
				config.plinth.size + 0.16,
				0.01,
				config.plinth.size + 0.16,
			),
		);
		const slotsGroup = new THREE.Group();
		world.add(slotsGroup);
		const rebuildSlotGrid = (half: number) => {
			while (slotsGroup.children.length > 0) {
				slotsGroup.remove(slotsGroup.children[0]);
			}
			for (let gx = -half; gx <= half; gx++) {
				for (let gz = -half; gz <= half; gz++) {
					const slotLine = new THREE.LineSegments(slotGeo, slotBorderMat);
					slotLine.position.set(gx * GRID_STEP, 0.006, gz * GRID_STEP);
					slotsGroup.add(slotLine);
				}
			}
		};
		rebuildSlotGrid(currentGridHalf);

		// Live 3D Placement / Move Ghost Reticle
		const ghostGroup = new THREE.Group();
		ghostGroup.visible = false;
		const ghostPlinthMat = new THREE.MeshStandardMaterial({
			color: 0x2fd38a,
			emissive: 0x2fd38a,
			emissiveIntensity: 0.45,
			transparent: true,
			opacity: 0.3,
			roughness: 0.3,
		});
		const ghostPlinth = new THREE.Mesh(
			new THREE.BoxGeometry(
				config.plinth.size,
				config.plinth.height,
				config.plinth.size,
			),
			ghostPlinthMat,
		);
		ghostPlinth.position.y = config.plinth.height / 2;
		ghostGroup.add(ghostPlinth);

		const ghostWireMat = new THREE.LineBasicMaterial({ color: 0x2fd38a });
		const ghostWire = new THREE.LineSegments(
			new THREE.EdgesGeometry(
				new THREE.BoxGeometry(
					config.plinth.size + 0.08,
					1.5,
					config.plinth.size + 0.08,
				),
			),
			ghostWireMat,
		);
		ghostWire.position.y = 0.76;
		ghostGroup.add(ghostWire);

		const inArrow = new THREE.Mesh(
			new THREE.ConeGeometry(0.18, 0.36, 4),
			new THREE.MeshBasicMaterial({ color: 0xfbfaf7 }),
		);
		inArrow.position.set(0, PORT_Y, PLINTH_HALF + 0.34);
		inArrow.rotation.x = -Math.PI / 2;
		ghostGroup.add(inArrow);

		const outArrow = new THREE.Mesh(
			new THREE.ConeGeometry(0.18, 0.36, 4),
			new THREE.MeshBasicMaterial({ color: 0xffb547 }),
		);
		outArrow.position.set(PLINTH_HALF + 0.34, PORT_Y, 0);
		outArrow.rotation.z = -Math.PI / 2;
		ghostGroup.add(outArrow);
		world.add(ghostGroup);

		const hoverCellMat = new THREE.LineBasicMaterial({
			color: 0x7aa2ff,
			transparent: true,
			opacity: 0.75,
		});
		const hoverCellMesh = new THREE.LineSegments(slotGeo, hoverCellMat);
		hoverCellMesh.visible = false;
		hoverCellMesh.position.y = 0.014;
		world.add(hoverCellMesh);

		// Live Drag-to-Connect Preview Wire
		const dragWireMat = new THREE.MeshStandardMaterial({
			color: 0x43b8ff,
			emissive: 0x43b8ff,
			emissiveIntensity: 1.15,
			roughness: 0.25,
			transparent: true,
			opacity: 0.92,
		});
		let dragWireMesh: THREE.Mesh | null = null;

		const reducedMotion = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;

		interface NodeRig {
			node: GraphNode;
			holder: THREE.Group;
			model: SpatialNodeBuiltModel;
			ringMat: THREE.MeshBasicMaterial;
			haloMesh: THREE.Mesh;
			haloMat: THREE.MeshBasicMaterial;
			holoScreen?: NodeHoloScreenHandle;
			typeIndex: number;
			turn: number;
			agentPresetId?: string;
			specialKind?: SpecialNodeKind;
			isGhost: boolean;
			lastStatus: RuntimeStatus;
			desiredFacingOffset: number;
			currentFacingOffset: number;
			facingHoldUntil: number;
			liftY: number;
			liftVelY: number;
			tiltX: number;
			tiltZ: number;
			visOffsetX: number;
			visOffsetZ: number;
			wasMoving: boolean;
		}

		const rigs = new Map<string, NodeRig>();
		const conduitsGroup = new THREE.Group();
		const beamsGroup = new THREE.Group();
		world.add(conduitsGroup, beamsGroup);

		interface ConduitRig {
			conn: GraphEdge;
			curve: THREE.CurvePath<THREE.Vector3>;
			tube: THREE.Mesh;
			tubeMat: THREE.ShaderMaterial;
			emissiveColor: THREE.Color;
			ambientPacket: THREE.Mesh;
			ambientT: number;
			speed: number;
			outPort: BuiltPort;
			inPort: BuiltPort;
		}

		interface BurstPacket {
			mesh: THREE.Mesh;
			mat: THREE.MeshStandardMaterial;
			conduit: ConduitRig;
			t: number;
			delay: number;
		}

		interface ActiveBeam {
			id: string;
			tube: THREE.Mesh;
			orb: THREE.Mesh;
			curve: THREE.QuadraticBezierCurve3;
			mat: THREE.MeshBasicMaterial;
			orbMat: THREE.MeshBasicMaterial;
			age: number;
			duration: number;
		}

		let channelRouter = new ChannelRouter(currentGridHalf, GRID_STEP);

		const applyControlPlaneSize = (nextHalf: number, animate: boolean) => {
			if (nextHalf === currentGridHalf) return;
			const prevSpan = PLATE_SPAN;
			currentGridHalf = nextHalf;
			PLATE_SPAN = computePlateSpan(currentGridHalf);
			channelRouter = new ChannelRouter(currentGridHalf, GRID_STEP);

			const oldFloor = floorGeo;
			floorGeo = new THREE.BoxGeometry(PLATE_SPAN, 0.28, PLATE_SPAN);
			floorMesh.geometry = floorGeo;
			oldFloor.dispose();

			const oldReflector = reflectorGeo;
			reflectorGeo = new THREE.PlaneGeometry(
				PLATE_SPAN - 0.16,
				PLATE_SPAN - 0.16,
			);
			tableReflector.geometry = reflectorGeo;
			oldReflector.dispose();

			const oldPedestal = pedestalGeo;
			pedestalGeo = new THREE.BoxGeometry(
				PLATE_SPAN + 1.5,
				0.44,
				PLATE_SPAN + 1.5,
			);
			pedestalMesh.geometry = pedestalGeo;
			oldPedestal.dispose();

			const oldRim = rimGeo;
			const tmpRimBox = new THREE.BoxGeometry(
				PLATE_SPAN + 0.06,
				0.29,
				PLATE_SPAN + 0.06,
			);
			rimGeo = new THREE.EdgesGeometry(tmpRimBox);
			tmpRimBox.dispose();
			rimLine.geometry = rimGeo;
			oldRim.dispose();

			positionCornerBrackets(PLATE_SPAN);
			rebuildSlotGrid(currentGridHalf);

			const oldRingA = radarRingAGeo;
			radarRingAGeo = new THREE.RingGeometry(
				PLATE_SPAN * 0.75,
				PLATE_SPAN * 0.754,
				96,
			);
			radarRingA.geometry = radarRingAGeo;
			oldRingA.dispose();

			const oldRingB = radarRingBGeo;
			radarRingBGeo = new THREE.RingGeometry(
				PLATE_SPAN * 0.92,
				PLATE_SPAN * 0.923,
				128,
			);
			radarRingB.geometry = radarRingBGeo;
			oldRingB.dispose();

			controls.maxDistance = Math.max(48, PLATE_SPAN * 2.8);

			const headTargetZ = -(currentGridHalf * GRID_STEP - 0.5);
			const headTargetY = 5.1 + Math.max(0, currentGridHalf - 2) * 0.45;
			if (animate && !reducedMotion) {
				const startScale = prevSpan / PLATE_SPAN;
				gsap.fromTo(
					[floorMesh.scale, pedestalMesh.scale, rimLine.scale],
					{ x: startScale, z: startScale },
					{ x: 1, z: 1, duration: 0.65, ease: "power3.out" },
				);
				gsap.fromTo(
					rimMat,
					{ opacity: 0.95 },
					{ opacity: 0.42, duration: 0.9, ease: "power2.out" },
				);
				gsap.to(masterHead.root.position, {
					y: headTargetY,
					z: headTargetZ,
					duration: 0.75,
					ease: "power2.out",
				});
			} else {
				masterHead.root.position.set(0, headTargetY, headTargetZ);
			}
		};
		let conduitRigs: ConduitRig[] = [];
		const burstPackets: BurstPacket[] = [];
		const activeBeams: ActiveBeam[] = [];
		const seenBeamIds = new Set<string>();
		const seenDelegationIds = new Set<string>();
		const activeDelegations: Array<{
			tube: THREE.Mesh;
			orbA: THREE.Mesh;
			orbB: THREE.Mesh;
			curve: THREE.QuadraticBezierCurve3;
			mat: THREE.MeshBasicMaterial;
			orbMat: THREE.MeshBasicMaterial;
			age: number;
			duration: number;
		}> = [];
		const activeMatCages: Array<{
			mesh: THREE.LineSegments;
			mat: THREE.LineBasicMaterial;
			age: number;
			duration: number;
		}> = [];
		let hasInitialSynced = false;
		// Elongated optical light-comet packets instead of plain cubes
		const packetGeo = new THREE.CapsuleGeometry(0.056, 0.28, 6, 10);
		packetGeo.rotateX(Math.PI / 2);
		const haloGeo = new THREE.TorusGeometry(1.18, 0.032, 8, 48);
		const matCageGeo = new THREE.EdgesGeometry(
			new THREE.BoxGeometry(
				config.plinth.size + 0.28,
				2.35,
				config.plinth.size + 0.28,
			),
		);
		const arrivalSparkGeo = new THREE.SphereGeometry(0.16, 8, 8);
		let lastSpotlightSig = "";
		let cachedSpotlightSet = new Set<string>();
		let lastXrayApplied: boolean | null = null;

		const spawnMatCageAt = (gx: number, gz: number, color: string) => {
			if (reducedMotion) return;
			const mat = new THREE.LineBasicMaterial({
				color,
				transparent: true,
				opacity: 0.92,
			});
			const mesh = new THREE.LineSegments(matCageGeo, mat);
			mesh.position.set(gx * GRID_STEP, 1.2, gz * GRID_STEP);
			beamsGroup.add(mesh);
			activeMatCages.push({ mesh, mat, age: 0, duration: 0.92 });
		};

		const aimRobotToward = (
			rig: NodeRig | undefined,
			targetX: number,
			targetZ: number,
			holdMs = 3400,
		) => {
			if (!rig || !rig.node.agentPresetId) return;
			const dx = targetX - rig.holder.position.x;
			const dz = targetZ - rig.holder.position.z;
			if (Math.hypot(dx, dz) < 0.2) return;
			const worldAngle = Math.atan2(dx, dz);
			const baseAngle = rig.turn * (Math.PI / 2);
			const rel =
				((((worldAngle - baseAngle) % (Math.PI * 2)) + Math.PI * 3) %
					(Math.PI * 2)) -
				Math.PI;
			rig.desiredFacingOffset = rel;
			rig.facingHoldUntil = performance.now() + holdMs;
		};

		const tagNodeId = (obj: THREE.Object3D, nodeId: string) => {
			obj.traverse((child) => {
				child.userData.nodeId = nodeId;
			});
		};

		const applyGhostMaterial = (root: THREE.Object3D) => {
			const ghostMat = new THREE.MeshStandardMaterial({
				color: 0x38bdf8,
				emissive: 0x38bdf8,
				emissiveIntensity: 0.55,
				transparent: true,
				opacity: 0.36,
				wireframe: false,
				roughness: 0.25,
				depthWrite: false,
			});
			root.traverse((o) => {
				if ((o as THREE.Mesh).isMesh) {
					const m = o as THREE.Mesh;
					m.material = ghostMat;
					m.castShadow = false;
				}
			});
		};

		const mountModelIntoHolder = (
			node: GraphNode,
			holder: THREE.Group,
			animateSwap: boolean,
		): SpatialNodeBuiltModel => {
			const comp = getComponent(node.componentId);
			const pal = node.specialKind
				? {
						body: SPECIAL_NODES[node.specialKind].swatch,
						deep: paletteOf(comp.cat).deep,
						accent: SPECIAL_NODES[node.specialKind].accent,
					}
				: paletteOf(comp.cat);

			let model: SpatialNodeBuiltModel;
			if (node.specialKind === "world-globe") {
				model = buildGlobeNodeModel();
			} else if (node.specialKind === "intel-reader-display") {
				model = buildReaderNodeModel();
			} else if (node.agentPresetId) {
				const portSpecs = getNodePorts(node);
				model = buildAgentModel(
					node.agentPresetId,
					pal,
					portSpecs.inputs,
					portSpecs.outputs,
				);
			} else if (node.specialKind) {
				// Build original 3D component chassis with specialized typed ports
				const spec = SPECIAL_NODES[node.specialKind];
				const patchedComp = {
					...comp,
					inputs: spec.inputs.map((p) => ({
						name: p.name,
						note: p.note,
						via: p.via,
					})),
					outputs: spec.outputs.map((p) => ({
						name: p.name,
						note: p.note,
						via: p.via,
					})),
				};
				model = buildModel(patchedComp, node.typeIndex, pal);
			} else {
				model = buildModel(comp, node.typeIndex, pal);
			}

			model.root.rotation.y = node.turn * (Math.PI / 2);
			if (node.isGhost) {
				applyGhostMaterial(model.root);
			}
			tagNodeId(model.root, node.id);
			holder.add(model.root);
			applyState(
				model,
				runtimeStatusToLevel(node.runtimeState.status),
				reducedMotion,
			);
			if (animateSwap) swapIn(model, reducedMotion);
			return model;
		};

		const syncNodes = () => {
			const list = allRenderNodes();
			const requiredHalf = computeBoardHalf(list);
			const sizeChanged = requiredHalf !== currentGridHalf;
			if (sizeChanged) {
				applyControlPlaneSize(requiredHalf, hasInitialSynced);
			}
			const liveIds = new Set(list.map((n) => n.id));
			for (const [id, rig] of rigs.entries()) {
				if (!liveIds.has(id)) {
					disposeModel(rig.model);
					rig.holoScreen?.dispose();
					rig.haloMat.dispose();
					rig.ringMat.dispose();
					world.remove(rig.holder);
					rigs.delete(id);
				}
			}

			for (const node of list) {
				const existing = rigs.get(node.id);
				const gx = Number.isFinite(node.grid[0]) ? node.grid[0] : 0;
				const gz = Number.isFinite(node.grid[1]) ? node.grid[1] : 0;
				const wx = gx * GRID_STEP;
				const wz = gz * GRID_STEP;

				try {
					if (!existing) {
						const holder = new THREE.Group();
						holder.position.set(wx, 0, wz);

						const comp = getComponent(node.componentId);
						const accentColor =
							node.specialKind && node.specialKind in SPECIAL_NODES
								? SPECIAL_NODES[node.specialKind].accent
								: paletteOf(comp.cat).accent;

						const ringMat = new THREE.MeshBasicMaterial({
							color: new THREE.Color(node.isGhost ? "#38BDF8" : accentColor),
							transparent: true,
							opacity: node.isGhost ? 0.65 : 0,
						});
						const ring = new THREE.Mesh(
							new THREE.RingGeometry(PLINTH_HALF * 1.44, PLINTH_HALF * 1.54, 4),
							ringMat,
						);
						ring.rotation.x = -Math.PI / 2;
						ring.rotation.z = Math.PI / 4;
						ring.position.y = 0.018;
						holder.add(ring);

						const aoDecal = new THREE.Mesh(contactAoGeo, contactAoMat);
						aoDecal.rotation.x = -Math.PI / 2;
						aoDecal.position.y = 0.004;
						holder.add(aoDecal);

						// Diegetic orbital activity halo (visible whenever status !== idle)
						const haloMat = new THREE.MeshBasicMaterial({
							color: 0x38bdf8,
							transparent: true,
							opacity: 0,
						});
						const haloMesh = new THREE.Mesh(haloGeo, haloMat);
						haloMesh.rotation.x = Math.PI / 2;
						haloMesh.position.y = 1.1;
						holder.add(haloMesh);

						const model = mountModelIntoHolder(node, holder, true);
						if (hasInitialSynced && !reducedMotion) {
							spawnMatCageAt(gx, gz, node.isGhost ? "#38BDF8" : accentColor);
							// Vertical clipping-plane scanline materialization (prints node upward!)
							const topY = Math.max(1.8, (model.extent.y1 ?? 1.8) + 0.35);
							const clipPlane = new THREE.Plane(
								new THREE.Vector3(0, -1, 0),
								0.05,
							);
							const mats: THREE.Material[] = [];
							model.root.traverse((obj) => {
								if (obj instanceof THREE.Mesh) {
									const arr = Array.isArray(obj.material)
										? obj.material
										: [obj.material];
									for (const m of arr) {
										if (!mats.includes(m)) {
											m.clippingPlanes = [clipPlane];
											mats.push(m);
										}
									}
								}
							});
							const laserGeo = new THREE.PlaneGeometry(
								PLINTH_HALF * 2.15,
								PLINTH_HALF * 2.15,
							);
							const laserMat = new THREE.MeshBasicMaterial({
								color: new THREE.Color(node.isGhost ? "#38BDF8" : accentColor),
								transparent: true,
								opacity: 0.42,
								side: THREE.DoubleSide,
								blending: THREE.AdditiveBlending,
								depthWrite: false,
							});
							const laserMesh = new THREE.Mesh(laserGeo, laserMat);
							laserMesh.rotation.x = -Math.PI / 2;
							laserMesh.position.y = 0.05;
							holder.add(laserMesh);
							const scanState = { y: 0.05 };
							gsap.to(scanState, {
								y: topY,
								duration: 0.68,
								ease: "power2.out",
								onUpdate: () => {
									clipPlane.constant = scanState.y;
									laserMesh.position.y = scanState.y;
								},
								onComplete: () => {
									for (const m of mats) m.clippingPlanes = null;
									holder.remove(laserMesh);
									laserGeo.dispose();
									laserMat.dispose();
								},
							});
							gsap.fromTo(
								model.root.scale,
								{ x: 0.92, y: 0.92, z: 0.92 },
								{ x: 1, y: 1, z: 1, duration: 0.62, ease: "power2.out" },
							);
						}
						const holoScreen =
							!node.isGhost && node.specialKind !== "intel-reader-display"
								? createNodeHoloScreen(PLINTH_HALF)
								: undefined;
						if (holoScreen) holder.add(holoScreen.group);

						world.add(holder);
						rigs.set(node.id, {
							node,
							holder,
							model,
							ringMat,
							haloMesh,
							haloMat,
							holoScreen,
							typeIndex: node.typeIndex,
							turn: node.turn,
							agentPresetId: node.agentPresetId,
							specialKind: node.specialKind,
							isGhost: Boolean(node.isGhost),
							lastStatus: node.runtimeState.status,
							desiredFacingOffset: 0,
							currentFacingOffset: 0,
							facingHoldUntil: 0,
							liftY: 0,
							liftVelY: 0,
							tiltX: 0,
							tiltZ: 0,
							visOffsetX: 0,
							visOffsetZ: 0,
							wasMoving: false,
						});
					} else {
						existing.node = node;
						existing.holder.position.set(wx, existing.holder.position.y, wz);

						const needsRebuild =
							existing.typeIndex !== node.typeIndex ||
							existing.agentPresetId !== node.agentPresetId ||
							existing.specialKind !== node.specialKind ||
							existing.isGhost !== Boolean(node.isGhost);

						if (needsRebuild) {
							disposeModel(existing.model);
							existing.model = mountModelIntoHolder(
								node,
								existing.holder,
								true,
							);
							existing.typeIndex = node.typeIndex;
							existing.turn = node.turn;
							existing.agentPresetId = node.agentPresetId;
							existing.specialKind = node.specialKind;
							existing.isGhost = Boolean(node.isGhost);
							existing.lastStatus = node.runtimeState.status;
						} else {
							if (existing.lastStatus !== node.runtimeState.status) {
								applyState(
									existing.model,
									runtimeStatusToLevel(node.runtimeState.status),
									reducedMotion,
								);
								existing.lastStatus = node.runtimeState.status;
							}
							if (existing.turn !== node.turn) {
								existing.model.root.rotation.y = node.turn * (Math.PI / 2);
								existing.turn = node.turn;
							}
						}
					}
				} catch (err) {
					console.error(
						`[IsometricGrid] Failed syncing 3D node "${node.id}" (${node.componentId}):`,
						err,
					);
				}
			}

			syncPalette();
			syncGlobeFeeds();
			syncReaderFeeds();
			hasInitialSynced = true;
		};

		const syncReaderFeeds = () => {
			const map = props.intelByReader ?? {};
			for (const rig of rigs.values()) {
				if (
					rig.node.specialKind === "intel-reader-display" &&
					rig.model.updateReaderData
				) {
					rig.model.updateReaderData(
						map[rig.node.id] ?? [],
						rig.node.config.readerStoryIndex ?? 0,
					);
				}
			}
		};

		const syncGlobeFeeds = () => {
			const entMap = props.geoEntitiesByGlobe ?? {};
			const alertMap = props.geoAlertsByGlobe ?? {};
			for (const rig of rigs.values()) {
				if (
					rig.node.specialKind === "world-globe" &&
					rig.model.updateGlobeData
				) {
					rig.model.updateGlobeData(
						entMap[rig.node.id] ?? [],
						alertMap[rig.node.id] ?? [],
						rig.node.config.focusLng,
					);
				}
			}
		};

		const seenUplinkIds = new Set<string>();
		const activeShockwaves: Array<{
			ring: THREE.Mesh;
			mat: THREE.MeshBasicMaterial;
			age: number;
			duration: number;
		}> = [];
		const activeUplinks: Array<{
			group: THREE.Group;
			spireMat: THREE.MeshBasicMaterial;
			rings: Array<{
				mesh: THREE.Mesh;
				mat: THREE.MeshBasicMaterial;
				offset: number;
			}>;
			age: number;
			duration: number;
		}> = [];

		// Live AI Inference Tether (shimmers between wired AI Model plinth and thinking robot)
		let tetherMesh: THREE.Mesh | null = null;
		let tetherMat: THREE.MeshBasicMaterial | null = null;
		let tetherKey = "";
		const clearTether = () => {
			if (tetherMesh) {
				beamsGroup.remove(tetherMesh);
				tetherMesh.geometry.dispose();
				tetherMat?.dispose();
				tetherMesh = null;
				tetherMat = null;
				tetherKey = "";
			}
		};

		const spawnShockwaveAt = (gx: number, gz: number, color: string) => {
			const mat = new THREE.MeshBasicMaterial({
				color,
				transparent: true,
				opacity: 0.9,
				side: THREE.DoubleSide,
			});
			const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 36), mat);
			ring.rotation.x = -Math.PI / 2;
			ring.position.set(gx * GRID_STEP, 0.06, gz * GRID_STEP);
			beamsGroup.add(ring);
			activeShockwaves.push({ ring, mat, age: 0, duration: 1.1 });
		};

		const spawnUplinks = (uplinks: UplinkBeamEvent[]) => {
			for (const u of uplinks) {
				if (seenUplinkIds.has(u.id)) continue;
				seenUplinkIds.add(u.id);
				const rig = rigs.get(u.nodeId);
				const origin = rig
					? new THREE.Vector3(
							rig.holder.position.x,
							rig.model.extent.y1 + 0.15,
							rig.holder.position.z,
						)
					: new THREE.Vector3(0, 2.2, 0);

				const group = new THREE.Group();
				group.position.copy(origin);
				const spireMat = new THREE.MeshBasicMaterial({
					color: u.color,
					transparent: true,
					opacity: 0.72,
				});
				const spire = new THREE.Mesh(
					new THREE.CylinderGeometry(0.03, 0.14, 8.5, 14, 1, true),
					spireMat,
				);
				spire.position.y = 4.25;
				group.add(spire);

				const rings: Array<{
					mesh: THREE.Mesh;
					mat: THREE.MeshBasicMaterial;
					offset: number;
				}> = [];
				for (let r = 0; r < 3; r++) {
					const rMat = new THREE.MeshBasicMaterial({
						color: u.color,
						transparent: true,
						opacity: 0.85,
					});
					const rMesh = new THREE.Mesh(
						new THREE.TorusGeometry(0.45, 0.032, 10, 32),
						rMat,
					);
					rMesh.rotation.x = Math.PI / 2;
					group.add(rMesh);
					rings.push({ mesh: rMesh, mat: rMat, offset: r * 0.28 });
				}

				beamsGroup.add(group);
				activeUplinks.push({
					group,
					spireMat,
					rings,
					age: 0,
					duration: 2.3,
				});
			}
		};

		const spawnBeams = (beams: ConstructionBeamEvent[]) => {
			for (const b of beams) {
				if (seenBeamIds.has(b.id)) continue;
				seenBeamIds.add(b.id);
				spawnShockwaveAt(b.targetGrid[0], b.targetGrid[1], b.color);
				spawnMatCageAt(b.targetGrid[0], b.targetGrid[1], b.color);
				const fromRig = rigs.get(b.fromNodeId);
				aimRobotToward(
					fromRig,
					b.targetGrid[0] * GRID_STEP,
					b.targetGrid[1] * GRID_STEP,
					3200,
				);
				const start = fromRig
					? new THREE.Vector3(
							fromRig.holder.position.x,
							fromRig.model.extent.y1 + 0.3,
							fromRig.holder.position.z,
						)
					: new THREE.Vector3(0, 2.2, 0);
				const end = new THREE.Vector3(
					b.targetGrid[0] * GRID_STEP,
					0.4,
					b.targetGrid[1] * GRID_STEP,
				);
				const mid = start
					.clone()
					.lerp(end, 0.5)
					.add(new THREE.Vector3(0, 3.8, 0));
				const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
				const mat = new THREE.MeshBasicMaterial({
					color: b.color,
					transparent: true,
					opacity: 0.9,
				});
				const tube = new THREE.Mesh(
					new THREE.TubeGeometry(curve, 28, 0.055, 8, false),
					mat,
				);
				const orbMat = new THREE.MeshBasicMaterial({
					color: "#FFFFFF",
					transparent: true,
					opacity: 1,
				});
				const orb = new THREE.Mesh(
					new THREE.SphereGeometry(0.18, 12, 10),
					orbMat,
				);
				orb.position.copy(start);
				beamsGroup.add(tube, orb);
				activeBeams.push({
					id: b.id,
					tube,
					orb,
					curve,
					mat,
					orbMat,
					age: 0,
					duration: 1.15,
				});
			}
		};

		const spawnDelegations = (beams: DelegationBeamEvent[]) => {
			for (const d of beams) {
				if (seenDelegationIds.has(d.id)) continue;
				seenDelegationIds.add(d.id);
				const fromRig = rigs.get(d.fromNodeId);
				const toRig = rigs.get(d.toNodeId);
				if (!fromRig || !toRig) continue;

				aimRobotToward(
					fromRig,
					toRig.holder.position.x,
					toRig.holder.position.z,
					3600,
				);
				aimRobotToward(
					toRig,
					fromRig.holder.position.x,
					fromRig.holder.position.z,
					3600,
				);
				spawnShockwaveAt(toRig.node.grid[0], toRig.node.grid[1], "#FBBF24");

				const start = new THREE.Vector3(
					fromRig.holder.position.x,
					fromRig.model.extent.y1 + 0.32,
					fromRig.holder.position.z,
				);
				const end = new THREE.Vector3(
					toRig.holder.position.x,
					toRig.model.extent.y1 + 0.32,
					toRig.holder.position.z,
				);
				const mid = start
					.clone()
					.lerp(end, 0.5)
					.add(new THREE.Vector3(0, 4.4, 0));
				const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
				const mat = new THREE.MeshBasicMaterial({
					color: "#FBBF24",
					transparent: true,
					opacity: 0.92,
				});
				const tube = new THREE.Mesh(
					new THREE.TubeGeometry(curve, 32, 0.06, 8, false),
					mat,
				);
				const orbMat = new THREE.MeshBasicMaterial({
					color: "#FEF3C7",
					transparent: true,
					opacity: 1,
				});
				const orbA = new THREE.Mesh(
					new THREE.SphereGeometry(0.2, 12, 10),
					orbMat,
				);
				const orbB = new THREE.Mesh(
					new THREE.SphereGeometry(0.12, 10, 8),
					orbMat,
				);
				orbA.position.copy(start);
				orbB.position.copy(start);
				beamsGroup.add(tube, orbA, orbB);
				activeDelegations.push({
					tube,
					orbA,
					orbB,
					curve,
					mat,
					orbMat,
					age: 0,
					duration: 1.65,
				});
			}
		};

		const portInWorldGroup = (rig: NodeRig, port: BuiltPort) => {
			const rotY = rig.model.root.rotation.y;
			const quat = new THREE.Quaternion().setFromAxisAngle(
				new THREE.Vector3(0, 1, 0),
				rotY,
			);
			const pos = port.pos
				.clone()
				.applyQuaternion(quat)
				.add(
					new THREE.Vector3(rig.holder.position.x, 0, rig.holder.position.z),
				);
			const normal = port.normal.clone().applyQuaternion(quat).normalize();
			return { pos, normal };
		};

		const clearConduits = () => {
			for (const c of conduitRigs) {
				c.tube.geometry.dispose();
				c.tubeMat.dispose();
				(c.ambientPacket.material as THREE.Material).dispose();
			}
			conduitRigs = [];
			while (conduitsGroup.children.length > 0) {
				conduitsGroup.remove(conduitsGroup.children[0]);
			}
		};

		const syncConnections = () => {
			clearConduits();
			channelRouter.resetLanes();

			allRenderEdges().forEach((conn, idx) => {
				try {
					const fromRig = rigs.get(conn.fromNode);
					const toRig = rigs.get(conn.toNode);
					if (!fromRig || !toRig) return;

					const outPort =
						fromRig.model.ports.find(
							(p) => p.dir === "out" && p.index === conn.fromPort,
						) ?? fromRig.model.ports.find((p) => p.dir === "out");
					const inPort =
						toRig.model.ports.find(
							(p) => p.dir === "in" && p.index === conn.toPort,
						) ?? toRig.model.ports.find((p) => p.dir === "in");
					if (!outPort || !inPort) return;

					const start = portInWorldGroup(fromRig, outPort);
					const end = portInWorldGroup(toRig, inPort);
					const routed = channelRouter.route(
						{
							gx: fromRig.node.grid[0],
							gz: fromRig.node.grid[1],
							pos: start.pos,
							normal: start.normal,
						},
						{
							gx: toRig.node.grid[0],
							gz: toRig.node.grid[1],
							pos: end.pos,
							normal: end.normal,
						},
					);

					const segs = Math.max(
						32,
						Math.min(180, Math.round(routed.length * 10)),
					);
					const tubeGeo = new THREE.TubeGeometry(
						routed.curve,
						segs,
						conn.isGhost ? 0.052 : 0.064,
						8,
						false,
					);

					// Cable visual color reflects contract / live data type
					const isGeo = conn.contract === "geo_stream";
					const isControl = conn.contract === "os_graph_control";
					const baseColor = conn.isGhost
						? "#38BDF8"
						: isGeo
							? "#2DD4BF"
							: isControl
								? "#FF7A45"
								: fromRig.model.palette.body;
					const emissiveColor = conn.isGhost
						? "#38BDF8"
						: isGeo
							? "#52F2E2"
							: isControl
								? "#FFC845"
								: fromRig.model.palette.accent;

					// Distinct optical pulse personality per port contract
					const isLlm = conn.contract === "llm_provider";
					const isMcp = conn.contract === "tool_mcp";
					const opticalSpeed = isControl
						? 1.9
						: isLlm
							? 1.65
							: isGeo
								? 1.4
								: isMcp
									? 1.15
									: 0.85;
					// Smoked-glass optical fiber ShaderMaterial with traveling light pulses
					const emCol = new THREE.Color(emissiveColor);
					const bCol = new THREE.Color(baseColor).multiplyScalar(0.32);
					const tubeMat = new THREE.ShaderMaterial({
						transparent: true,
						depthWrite: !conn.isGhost,
						uniforms: {
							uTime: { value: 0 },
							uSpeed: { value: opticalSpeed },
							uPulseIntensity: {
								value: conn.isGhost ? 0.85 : isGeo || isLlm ? 0.78 : 0.52,
							},
							uColor: { value: emCol },
							uBaseColor: { value: bCol },
							uAlpha: { value: conn.isGhost ? 0.58 : 0.95 },
						},
						vertexShader: `
							varying vec2 vUv;
							void main() {
								vUv = uv;
								gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
							}
						`,
						fragmentShader: `
							uniform float uTime;
							uniform float uSpeed;
							uniform float uPulseIntensity;
							uniform vec3 uColor;
							uniform vec3 uBaseColor;
							uniform float uAlpha;
							varying vec2 vUv;
							void main() {
								float waveA = pow(0.5 + 0.5 * sin((vUv.x * 16.0 - uTime * uSpeed * 4.5)), 5.0);
								float waveB = pow(0.5 + 0.5 * sin((vUv.x * 6.0 - uTime * uSpeed * 2.2) + 1.4), 3.0);
								float rim = smoothstep(0.0, 0.25, sin(vUv.y * 3.14159));
								vec3 col = uBaseColor + uColor * (0.28 * rim + (waveA * 0.95 + waveB * 0.45) * uPulseIntensity);
								gl_FragColor = vec4(col, uAlpha);
							}
						`,
					});
					const tube = new THREE.Mesh(tubeGeo, tubeMat);
					tube.castShadow = !conn.isGhost;
					tube.receiveShadow = !conn.isGhost;
					tube.userData.connectionId = conn.id;
					conduitsGroup.add(tube);

					// Progressive setDrawRange cable self-tracing on newly wired conduits
					if (hasInitialSynced && !reducedMotion && tubeGeo.index) {
						const totalIdx = tubeGeo.index.count;
						const trace = { p: 0 };
						tubeGeo.setDrawRange(0, 0);
						gsap.to(trace, {
							p: 1,
							duration: 0.48,
							ease: "power2.out",
							onUpdate: () => {
								const count = Math.floor((totalIdx * trace.p) / 3) * 3;
								tubeGeo.setDrawRange(0, count);
							},
							onComplete: () => {
								tubeGeo.setDrawRange(0, totalIdx);
							},
						});
					}

					const ambientMat = new THREE.MeshStandardMaterial({
						color: emissiveColor,
						emissive: emissiveColor,
						emissiveIntensity: 1.5,
						roughness: 0.2,
					});
					const ambientPacket = new THREE.Mesh(packetGeo, ambientMat);
					if (conn.isGhost) ambientPacket.visible = false;
					conduitsGroup.add(ambientPacket);

					const baseSpeed = isGeo ? 3.5 : 2.3;
					const speed = baseSpeed / Math.max(routed.length, 2);

					conduitRigs.push({
						conn,
						curve: routed.curve,
						tube,
						tubeMat,
						emissiveColor: emCol,
						ambientPacket,
						ambientT: (idx * 0.29) % 1,
						speed,
						outPort,
						inPort,
					});
				} catch (err) {
					console.error(
						`[IsometricGrid] Failed routing conduit "${conn.id}":`,
						err,
					);
				}
			});

			syncHighlights();
		};

		// Active 3D drag-to-connect state
		interface ActiveWireDrag {
			origin: PortRef;
			startClientX: number;
			startClientY: number;
			isDragging: boolean;
			snappedTarget: PortRef | null;
			cursorWorld: THREE.Vector3;
		}
		let activeDrag: ActiveWireDrag | null = null;
		let hoveredConduitId: string | null = null;

		const clearDragWireMesh = () => {
			if (dragWireMesh) {
				world.remove(dragWireMesh);
				dragWireMesh.geometry.dispose();
				dragWireMesh = null;
			}
		};

		const syncHighlights = () => {
			const hovered = props.hoveredPort;
			const wiring = props.wiringFrom ?? activeDrag?.origin ?? null;
			const snapped = activeDrag?.snappedTarget ?? null;
			const activeConduit = hoveredConduitId ?? selectedConduitId();

			for (const rig of rigs.values()) {
				for (const p of rig.model.ports) {
					highlightPort(p, false);
				}
			}

			const activeKeys = new Set<string>();
			if (hovered) activeKeys.add(portKey(hovered));
			if (wiring) activeKeys.add(portKey(wiring));
			if (snapped) activeKeys.add(portKey(snapped));

			for (const c of conduitRigs) {
				const fromK = `${c.conn.fromNode}:out:${c.conn.fromPort}`;
				const toK = `${c.conn.toNode}:in:${c.conn.toPort}`;
				const linked =
					activeKeys.has(fromK) ||
					activeKeys.has(toK) ||
					activeConduit === c.conn.id;
				if (!c.conn.isGhost) {
					const flowCount = props.edgeCountsById?.[c.conn.id] ?? 0;
					const flowGlow =
						flowCount > 0 ? Math.min(1.45, 0.65 + flowCount / 32) : 0;
					c.tubeMat.uniforms.uPulseIntensity.value = linked
						? 1.65
						: Math.max(
								flowGlow,
								c.conn.contract === "geo_stream" ? 0.78 : 0.52,
							);
					c.tubeMat.uniforms.uSpeed.value =
						flowCount > 0
							? Math.min(3.0, 1.0 + flowCount / 25)
							: c.conn.contract === "geo_stream"
								? 1.4
								: 0.85;
				}
				if (linked) {
					highlightPort(c.outPort, true);
					highlightPort(c.inPort, true);
				}
			}

			for (const ref of [hovered, wiring, snapped]) {
				if (!ref) continue;
				const rig = rigs.get(ref.nodeId);
				const port = rig?.model.ports.find(
					(p) => p.dir === ref.dir && p.index === ref.index,
				);
				if (port) highlightPort(port, true);
			}
		};

		const syncPalette = () => {
			const m = mode();
			const hc = contrast() === "high";
			if (m === "light") {
				floorMat.color.setHex(hc ? 0xe5e8ee : 0xd8dce5);
				pedestalMat.color.setHex(hc ? 0xcbd2e0 : 0xbfc7d6);
				rimMat.color.setHex(hc ? 0x2a3954 : 0x6c7c9c);
				rimMat.opacity = hc ? 0.65 : 0.44;
				cornerBracketMat.color.setHex(0x4f46e5);
				cornerBracketMat.opacity = 0.58;
				radarRingAMat.color.setHex(0x64748b);
				radarRingAMat.opacity = 0.16;
				radarRingBMat.color.setHex(0x0ea5e9);
				radarRingBMat.opacity = 0.12;
				motesMat.color.setHex(0x475569);
				motesMat.opacity = 0.28;
				slotBorderMat.color.setHex(hc ? 0x242b38 : 0x7b8496);
				slotBorderMat.opacity = hc ? 0.55 : 0.35;
				hemi.intensity = 1.45;
				sun.intensity = 2.05;
				for (const r of rigs.values()) {
					if (!r.isGhost) {
						r.model.mats.plinth.color.set(
							hc ? "#FFFFFF" : config.palette.plinth,
						);
					}
				}
			} else if (m === "dim") {
				floorMat.color.setHex(hc ? 0x202736 : 0x222938);
				pedestalMat.color.setHex(hc ? 0x151b26 : 0x171d29);
				rimMat.color.setHex(hc ? 0x8ea0c4 : 0x6277a3);
				rimMat.opacity = hc ? 0.62 : 0.44;
				cornerBracketMat.color.setHex(0x60a5fa);
				cornerBracketMat.opacity = 0.62;
				radarRingAMat.color.setHex(0x6379a8);
				radarRingAMat.opacity = 0.18;
				radarRingBMat.color.setHex(0x38bdf8);
				radarRingBMat.opacity = 0.12;
				motesMat.color.setHex(0x93c5fd);
				motesMat.opacity = 0.38;
				slotBorderMat.color.setHex(hc ? 0x8ea0c4 : 0x5c6a85);
				slotBorderMat.opacity = hc ? 0.52 : 0.32;
				hemi.intensity = 1.25;
				sun.intensity = 1.95;
				for (const r of rigs.values()) {
					if (!r.isGhost) {
						r.model.mats.plinth.color.set(hc ? "#384359" : "#2D3546");
					}
				}
			} else {
				floorMat.color.setHex(hc ? 0x0d1017 : 0x131720);
				pedestalMat.color.setHex(hc ? 0x07090e : 0x0b0f17);
				rimMat.color.setHex(hc ? 0x8aa2d6 : 0x4f6491);
				rimMat.opacity = hc ? 0.64 : 0.42;
				cornerBracketMat.color.setHex(0x38bdf8);
				cornerBracketMat.opacity = 0.65;
				radarRingAMat.color.setHex(0x526b9e);
				radarRingAMat.opacity = 0.2;
				radarRingBMat.color.setHex(0x38bdf8);
				radarRingBMat.opacity = 0.13;
				motesMat.color.setHex(0x7dd3fc);
				motesMat.opacity = 0.45;
				slotBorderMat.color.setHex(hc ? 0x8a99b8 : 0x455069);
				slotBorderMat.opacity = hc ? 0.55 : 0.34;
				hemi.intensity = 1.15;
				sun.intensity = 1.95;
				for (const r of rigs.values()) {
					if (!r.isGhost) {
						r.model.mats.plinth.color.set(hc ? "#242C3D" : "#1E2431");
					}
				}
			}
		};

		runEffectFn = (cmd) => {
			const rig = rigs.get(cmd.nodeId);
			if (!rig || rig.isGhost) return;
			runEffect(rig.model, cmd.fx, reducedMotion);
		};

		const spawnBurstOnConduit = (conduit: ConduitRig) => {
			const count = reducedMotion ? 1 : 3;
			for (let i = 0; i < count; i++) {
				const mat = new THREE.MeshStandardMaterial({
					color: "#FFFFFF",
					emissive: conduit.emissiveColor,
					emissiveIntensity: 2.0,
					roughness: 0.15,
				});
				const mesh = new THREE.Mesh(packetGeo, mat);
				mesh.scale.setScalar(1.35);
				mesh.visible = false;
				conduitsGroup.add(mesh);
				burstPackets.push({
					mesh,
					mat,
					conduit,
					t: 0,
					delay: i * 0.14,
				});
			}
		};

		pulseEdgeFn = (edgeId) => {
			const c = conduitRigs.find((x) => x.conn.id === edgeId);
			if (c) spawnBurstOnConduit(c);
		};

		firePacketFn = (cmd) => {
			const { nodeId, dir, index } = cmd.port;
			const matching = conduitRigs.filter(
				(c) =>
					!c.conn.isGhost &&
					((dir === "out" &&
						c.conn.fromNode === nodeId &&
						c.conn.fromPort === index) ||
						(dir === "in" &&
							c.conn.toNode === nodeId &&
							c.conn.toPort === index)),
			);

			if (matching.length > 0) {
				for (const conduit of matching) {
					spawnBurstOnConduit(conduit);
				}
			} else {
				const rig = rigs.get(nodeId);
				const port = rig?.model.ports.find(
					(p) => p.dir === dir && p.index === index,
				);
				if (rig && port) sendPacket(rig.model, port, reducedMotion);
			}
		};

		syncNodesFn = syncNodes;
		syncConnectionsFn = syncConnections;
		syncPaletteFn = syncPalette;

		// 1.8s "Cold Open" establishing crane-down shot through the Observatory Dome
		if (!reducedMotion) {
			camera.position.set(25, 25, 28);
			camera.fov = 44;
			camera.updateProjectionMatrix();
			window.setTimeout(() => {
				if (!camTween) {
					flyTo(
						new THREE.Vector3(16.5, 15.2, 19.2),
						new THREE.Vector3(0, 0.6, 0),
						1.8,
						undefined,
						38,
					);
				}
			}, 40);
		}
		syncGlobeFeedsFn = syncGlobeFeeds;
		syncReaderFeedsFn = syncReaderFeeds;
		spawnBeamsFn = spawnBeams;
		spawnUplinksFn = spawnUplinks;
		spawnDelegationsFn = spawnDelegations;
		syncHighlightsFn = syncHighlights;

		setRenderHook(() => {});
		syncNodes();
		lastConduitTopoSig = computeConduitTopoSig();
		syncConnections();

		// Smooth camera flight + instant user camera authority (Cinema Cam yields whenever user navigates)
		let camTween: gsap.core.Timeline | null = null;
		let userCameraOverrideUntil = 0;
		const cancelFlight = () => {
			camTween?.kill();
			camTween = null;
		};
		const yieldCameraToUser = () => {
			cancelFlight();
			userCameraOverrideUntil = performance.now() + 12_000;
		};
		controls.addEventListener("start", yieldCameraToUser);

		const flyTo = (
			pos: THREE.Vector3,
			target: THREE.Vector3,
			duration = 0.85,
			onComplete?: () => void,
			targetFov?: number,
		) => {
			cancelFlight();
			focusRackPulse = Math.max(focusRackPulse, 0.75);
			if (reducedMotion) {
				camera.position.copy(pos);
				controls.target.copy(target);
				if (targetFov) {
					camera.fov = targetFov;
					camera.updateProjectionMatrix();
				}
				controls.update();
				onComplete?.();
				return;
			}
			// Spherical orbital arc interpolation around target (motion-control crane feel)
			const startOff = camera.position.clone().sub(target);
			const endOff = pos.clone().sub(target);
			const startSph = new THREE.Spherical().setFromVector3(startOff);
			const endSph = new THREE.Spherical().setFromVector3(endOff);
			let dTheta = endSph.theta - startSph.theta;
			while (dTheta > Math.PI) dTheta -= Math.PI * 2;
			while (dTheta < -Math.PI) dTheta += Math.PI * 2;
			const state = { t: 0, fov: camera.fov };
			const startTarget = controls.target.clone();
			const destFov = targetFov ?? camera.fov;
			const curOff = new THREE.Vector3();

			camTween = gsap.timeline({
				defaults: { duration, ease: "power3.inOut" },
				onComplete,
			});
			camTween.to(
				state,
				{
					t: 1,
					fov: destFov,
					onUpdate: () => {
						const k = state.t;
						const r = startSph.radius + (endSph.radius - startSph.radius) * k;
						const phi = startSph.phi + (endSph.phi - startSph.phi) * k;
						const theta = startSph.theta + dTheta * k;
						curOff.setFromSphericalCoords(r, phi, theta);
						controls.target.lerpVectors(startTarget, target, k);
						camera.position.copy(controls.target).add(curOff);
						if (Math.abs(camera.fov - state.fov) > 0.01) {
							camera.fov = state.fov;
							camera.updateProjectionMatrix();
						}
					},
				},
				0,
			);
		};

		diveIntoGlobeFn = (nodeId) => {
			userCameraOverrideUntil = 0;
			const rig = rigs.get(nodeId);
			if (!rig) {
				props.onExpandGlobe?.(nodeId);
				return;
			}
			const center = new THREE.Vector3(
				rig.holder.position.x,
				1.56,
				rig.holder.position.z,
			);
			const dir = camera.position.clone().sub(center).normalize();
			const divePos = center.clone().addScaledVector(dir, 2.0);
			chromaPulse = 0.0024;
			flyTo(
				divePos,
				center,
				0.65,
				() => {
					camera.fov = 36;
					camera.updateProjectionMatrix();
					props.onExpandGlobe?.(nodeId);
				},
				18,
			);
		};

		directorFrameFn = (beat) => {
			if (
				reducedMotion ||
				props.cinemaCam === false ||
				performance.now() < userCameraOverrideUntil
			) {
				return;
			}
			const agentRig = rigs.get(beat.agentId);
			if (!agentRig) return;

			if (beat.kind === "thinking") {
				const provRig = beat.providerId ? rigs.get(beat.providerId) : undefined;
				const center = provRig
					? agentRig.holder.position.clone().lerp(provRig.holder.position, 0.35)
					: agentRig.holder.position.clone();
				center.y = 1.25;
				flyTo(
					center.clone().add(new THREE.Vector3(7.4, 6.0, 8.6)),
					center,
					1.1,
					undefined,
					30,
				);
			} else if (beat.kind === "external_uplink") {
				const center = new THREE.Vector3(
					agentRig.holder.position.x,
					2.2,
					agentRig.holder.position.z,
				);
				flyTo(
					center.clone().add(new THREE.Vector3(8.5, 5.4, 10.2)),
					center,
					0.95,
					undefined,
					32,
				);
			} else if (beat.kind === "building" && beat.targetGrid) {
				const targetWorld = new THREE.Vector3(
					beat.targetGrid[0] * GRID_STEP,
					0.9,
					beat.targetGrid[1] * GRID_STEP,
				);
				const center = agentRig.holder.position.clone().lerp(targetWorld, 0.5);
				center.y = 1.0;
				flyTo(
					center.clone().add(new THREE.Vector3(11.4, 9.8, 13.0)),
					center,
					1.05,
					undefined,
					38,
				);
			} else if (beat.kind === "complete") {
				flyTo(
					new THREE.Vector3(14.8, 13.4, 17.2),
					new THREE.Vector3(0, 0.85, 0),
					1.25,
					undefined,
					38,
				);
			}
		};

		const CAM_STORAGE_KEY = "observatory.camRigs.v1";
		const CAM_LABELS: Record<1 | 2 | 3 | 4, string> = {
			1: "COMMAND",
			2: "FORGE",
			3: "INTEL WALL",
			4: "ORBITAL",
		};
		interface SavedCamRig {
			pos: [number, number, number];
			target: [number, number, number];
			fov: number;
		}
		const loadSavedCams = (): Partial<Record<1 | 2 | 3 | 4, SavedCamRig>> => {
			try {
				const raw = window.localStorage.getItem(CAM_STORAGE_KEY);
				if (!raw) return {};
				return JSON.parse(raw) as Partial<Record<1 | 2 | 3 | 4, SavedCamRig>>;
			} catch {
				return {};
			}
		};
		const getDefaultCamRig = (slot: 1 | 2 | 3 | 4): SavedCamRig => {
			if (slot === 2) {
				const forge = [...rigs.values()].find(
					(r) => !r.isGhost && r.specialKind === "coding-agent",
				);
				if (forge) {
					return {
						pos: [
							forge.holder.position.x + 5.8,
							4.4,
							forge.holder.position.z + 6.4,
						],
						target: [forge.holder.position.x, 1.35, forge.holder.position.z],
						fov: 30,
					};
				}
				return { pos: [19.5, 5.8, 17.5], target: [0, 1.3, 0], fov: 32 };
			}
			if (slot === 3) {
				const reader = [...rigs.values()].find(
					(r) => !r.isGhost && r.specialKind === "intel-reader-display",
				);
				if (reader) {
					const fwd = new THREE.Vector3(0, 0, 1).applyAxisAngle(
						new THREE.Vector3(0, 1, 0),
						reader.holder.rotation.y,
					);
					return {
						pos: [
							reader.holder.position.x + fwd.x * 5.2,
							2.0,
							reader.holder.position.z + fwd.z * 5.2,
						],
						target: [reader.holder.position.x, 1.7, reader.holder.position.z],
						fov: 32,
					};
				}
				return { pos: [0.01, 24, 9.5], target: [0, 0.6, 0], fov: 38 };
			}
			if (slot === 4) {
				return { pos: [0.01, 30, 5.2], target: [0, 0.3, 0], fov: 40 };
			}
			return { pos: [16.5, 15.2, 19.2], target: [0, 0.6, 0], fov: 38 };
		};

		const applyCamInstant = (
			pos: THREE.Vector3,
			target: THREE.Vector3,
			fov: number,
		) => {
			cancelFlight();
			focusRackPulse = 0;
			camera.position.copy(pos);
			controls.target.copy(target);
			camera.fov = fov;
			camera.updateProjectionMatrix();
			controls.update();
		};

		handleCamCommandFn = ({ slot, hardCut, save }) => {
			userCameraOverrideUntil = performance.now() + 14_000;
			if (save) {
				const all = loadSavedCams();
				all[slot] = {
					pos: [camera.position.x, camera.position.y, camera.position.z],
					target: [controls.target.x, controls.target.y, controls.target.z],
					fov: camera.fov,
				};
				try {
					window.localStorage.setItem(CAM_STORAGE_KEY, JSON.stringify(all));
				} catch {
					// ignore storage quota errors
				}
				props.onCamSlate?.(
					`SAVED CAM 0${slot} · ${CAM_LABELS[slot]} · ${Math.round(camera.fov)}MM`,
					false,
				);
				return;
			}
			controls.maxPolarAngle = Math.PI / 2 - 0.06;
			if (props.skyViewActive) props.onToggleSkyView?.();
			const rig = loadSavedCams()[slot] ?? getDefaultCamRig(slot);
			const pos = new THREE.Vector3(...rig.pos);
			const target = new THREE.Vector3(...rig.target);
			const mode = hardCut ? "HARD CUT" : "CRANE GLIDE";
			props.onCamSlate?.(
				`CAM 0${slot} · ${CAM_LABELS[slot]} · ${mode} · 24FPS`,
				hardCut,
			);
			if (hardCut) {
				applyCamInstant(pos, target, rig.fov);
			} else {
				flyTo(pos, target, 0.9, undefined, rig.fov);
			}
		};

		triggerEurekaFn = () => {
			eurekaAge = 0;
		};

		flyPresetFn = (preset, nodeId) => {
			userCameraOverrideUntil = 0;
			if (preset === "sky") {
				controls.maxPolarAngle = Math.PI * 0.78;
				userCameraOverrideUntil = performance.now() + 60_000;
				props.onCamSlate?.("CAM SKY · DOME PLANETARIUM · +24° · 24FPS", false);
				flyTo(
					new THREE.Vector3(0, 2.2, 13.5),
					new THREE.Vector3(0, 12.6, -7.5),
					1.25,
					undefined,
					52,
				);
				return;
			}
			controls.maxPolarAngle = Math.PI / 2 - 0.06;
			if (preset === "overview") {
				flyTo(
					new THREE.Vector3(16.5, 15.2, 19.2),
					new THREE.Vector3(0, 0.6, 0),
					0.9,
					undefined,
					38,
				);
				return;
			}
			if (preset === "top") {
				flyTo(
					new THREE.Vector3(0.01, 30, 5.2),
					new THREE.Vector3(0, 0.3, 0),
					0.9,
					undefined,
					40,
				);
				return;
			}
			if (preset === "low") {
				flyTo(
					new THREE.Vector3(19.5, 5.8, 17.5),
					new THREE.Vector3(0, 1.3, 0),
					0.9,
					undefined,
					32,
				);
				return;
			}
			const targetId = nodeId ?? props.selectedId;
			const rig = targetId ? rigs.get(targetId) : undefined;
			if (!rig) return;
			const center = new THREE.Vector3(
				rig.holder.position.x,
				rig.model.extent.y1 * 0.55,
				rig.holder.position.z,
			);
			flyTo(
				center.clone().add(new THREE.Vector3(5.6, 4.5, 6.6)),
				center,
				0.85,
				undefined,
				29,
			);
		};

		triggerRewindFn = () => {
			chromaPulse = 0.0058;
		};

		triggerGalleryFn = () => {
			const readerRig = [...rigs.values()].find(
				(r) => !r.isGhost && r.specialKind === "intel-reader-display",
			);
			if (!readerRig) return;
			userCameraOverrideUntil = performance.now() + 10_000;
			const center = new THREE.Vector3(
				readerRig.holder.position.x,
				1.75,
				readerRig.holder.position.z,
			);
			const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(
				new THREE.Vector3(0, 1, 0),
				readerRig.holder.rotation.y,
			);
			const shotPos = center.clone().addScaledVector(forward, 5.1);
			shotPos.y = 1.9;
			flyTo(shotPos, center, 0.95, undefined, 32);
		};

		triggerPinArcFn = () => {
			const globeRig = [...rigs.values()].find(
				(r) => !r.isGhost && r.specialKind === "world-globe",
			);
			const fromRig =
				(props.pinArcFromId ? rigs.get(props.pinArcFromId) : undefined) ??
				[...rigs.values()].find(
					(r) => !r.isGhost && r.specialKind === "intel-reader-display",
				);
			if (!globeRig || !fromRig) return;
			pinArcSeqLocal++;
			lastPinArcEvent = {
				seq: pinArcSeqLocal,
				from: {
					x: fromRig.holder.position.x,
					y: fromRig.holder.position.y,
					z: fromRig.holder.position.z,
				},
				to: {
					x: globeRig.holder.position.x,
					y: globeRig.holder.position.y,
					z: globeRig.holder.position.z,
				},
			};
		};

		// True "Ride the Conduit" camera dolly along live 3D routed cable curves
		triggerTourFlowFn = () => {
			if (reducedMotion || conduitRigs.length === 0) return;
			const liveConduits = conduitRigs.filter((c) => !c.conn.isGhost);
			if (liveConduits.length === 0) return;
			const c = liveConduits[0];
			userCameraOverrideUntil = performance.now() + 9000;
			const ride = { u: 0 };
			const p = new THREE.Vector3();
			const ahead = new THREE.Vector3();
			cancelFlight();
			focusRackPulse = Math.max(focusRackPulse, 0.75);
			camTween = gsap.timeline({
				onComplete: () => {
					flyTo(
						new THREE.Vector3(16.5, 15.2, 19.2),
						new THREE.Vector3(0, 0.6, 0),
						1.2,
						undefined,
						38,
					);
				},
			});
			camTween.to(ride, {
				u: 1,
				duration: 4.5,
				ease: "power1.inOut",
				onUpdate: () => {
					const pt = safePointAt(c.curve, ride.u);
					const nextPt = safePointAt(c.curve, Math.min(1, ride.u + 0.08));
					if (pt && nextPt) {
						p.copy(pt).add(new THREE.Vector3(0, 1.55, 1.8));
						ahead.copy(nextPt).add(new THREE.Vector3(0, 0.6, 0));
						camera.position.lerp(p, 0.2);
						controls.target.lerp(ahead, 0.24);
						camera.fov = 33;
						camera.updateProjectionMatrix();
					}
				},
			});
		};

		let width = 1;
		let height = 1;
		const resize = () => {
			if (!viewportEl) return;
			const rect = viewportEl.getBoundingClientRect();
			if (!rect.width || !rect.height) return;
			width = rect.width;
			height = rect.height;
			camera.aspect = width / Math.max(height, 1);
			camera.updateProjectionMatrix();
			const pr = Math.min(
				window.devicePixelRatio,
				config.renderer.maxPixelRatio,
			);
			renderer.setPixelRatio(pr);
			renderer.setSize(width, height, false);
			composer.setPixelRatio(pr);
			composer.setSize(width, height);
			bloomPass.resolution.set(width, height);
		};

		const ro = new ResizeObserver(resize);
		ro.observe(viewportEl);
		resize();

		const raycaster = new THREE.Raycaster();
		const pointer = new THREE.Vector2();
		const portPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PORT_Y);
		const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
		const hitPt = new THREE.Vector3();

		const setRayFromClient = (clientX: number, clientY: number) => {
			if (!canvasEl) return false;
			const rect = canvasEl.getBoundingClientRect();
			if (!rect.width || !rect.height) return false;
			pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
			pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
			raycaster.setFromCamera(pointer, camera);
			return true;
		};

		const cellFromClient = (
			clientX: number,
			clientY: number,
		): [number, number] | null => {
			if (!setRayFromClient(clientX, clientY)) return null;
			if (!raycaster.ray.intersectPlane(floorPlane, hitPt)) return null;
			const gx = Math.round(hitPt.x / GRID_STEP);
			const gz = Math.round(hitPt.z / GRID_STEP);
			if (Math.abs(gx) > currentGridHalf || Math.abs(gz) > currentGridHalf)
				return null;
			return [gx, gz];
		};

		const pickNodeAt = (clientX: number, clientY: number): string | null => {
			if (!setRayFromClient(clientX, clientY)) return null;
			const targets = [...rigs.values()]
				.filter((r) => !r.isGhost)
				.map((r) => r.model.root);
			const hits = raycaster.intersectObjects(targets, true);
			for (const hit of hits) {
				const nid = hit.object.userData.nodeId as string | undefined;
				if (nid) return nid;
			}
			return null;
		};

		const pickConduitAt = (clientX: number, clientY: number): string | null => {
			if (!setRayFromClient(clientX, clientY)) return null;
			const tubes = conduitRigs
				.filter((c) => !c.conn.isGhost)
				.map((c) => c.tube);
			const hits = raycaster.intersectObjects(tubes, false);
			return (
				(hits[0]?.object.userData.connectionId as string | undefined) ?? null
			);
		};

		const findMagneticSnap = (
			origin: PortRef,
			worldPoint: THREE.Vector3,
			clientX: number,
			clientY: number,
		) => {
			if (!viewportEl) return null;
			const rect = viewportEl.getBoundingClientRect();
			const localX = clientX - rect.left;
			const localY = clientY - rect.top;

			const originRig = rigs.get(origin.nodeId);
			if (!originRig) return null;
			const originPorts = getNodePorts(originRig.node);
			const originPortDef =
				origin.dir === "out"
					? originPorts.outputs[origin.index]
					: originPorts.inputs[origin.index];

			let best: {
				dist: number;
				ref: PortRef;
				pos: THREE.Vector3;
				normal: THREE.Vector3;
				matched: boolean;
				protoLabel: string;
			} | null = null;

			const wantDir = origin.dir === "out" ? "in" : "out";
			const pScreen = new THREE.Vector3();

			for (const rig of rigs.values()) {
				if (rig.node.id === origin.nodeId || rig.isGhost) continue;
				const targetPorts = getNodePorts(rig.node);
				for (const port of rig.model.ports) {
					if (port.dir !== wantDir) continue;
					const wp = portInWorldGroup(rig, port);
					pScreen.copy(wp.pos).project(camera);
					const sx = ((pScreen.x + 1) / 2) * width;
					const sy = ((1 - pScreen.y) / 2) * height;
					const pxDist = Math.hypot(sx - localX, sy - localY);
					const worldDist = wp.pos.distanceTo(worldPoint);

					if (pxDist < 36 || worldDist < 1.15) {
						const targetDef =
							port.dir === "in"
								? targetPorts.inputs[port.index]
								: targetPorts.outputs[port.index];
						const shared =
							originPortDef && targetDef
								? sharedProtocols(
										origin.dir === "out" ? originPortDef : targetDef,
										origin.dir === "out" ? targetDef : originPortDef,
									)
								: [];
						const contractMatch =
							originPortDef &&
							targetDef &&
							originPortDef.contract === targetDef.contract;
						const protoId = shared[0] ?? originPortDef?.via[0] ?? "https";
						const protoLabel = protocols[protoId]?.name ?? protoId;

						if (!best || pxDist < best.dist) {
							best = {
								dist: pxDist,
								ref: { nodeId: rig.node.id, dir: port.dir, index: port.index },
								pos: wp.pos,
								normal: wp.normal,
								matched: Boolean(shared.length > 0 || contractMatch),
								protoLabel,
							};
						}
					}
				}
			}

			return best;
		};

		const updateDragWireVisual = (clientX: number, clientY: number) => {
			if (!activeDrag || !viewportEl) return;
			if (!setRayFromClient(clientX, clientY)) return;
			if (!raycaster.ray.intersectPlane(portPlane, activeDrag.cursorWorld)) {
				return;
			}

			const originRig = rigs.get(activeDrag.origin.nodeId);
			const originPort = originRig?.model.ports.find(
				(p) =>
					p.dir === activeDrag?.origin.dir &&
					p.index === activeDrag?.origin.index,
			);
			if (!originRig || !originPort) return;

			const start = portInWorldGroup(originRig, originPort);
			const snap = findMagneticSnap(
				activeDrag.origin,
				activeDrag.cursorWorld,
				clientX,
				clientY,
			);
			activeDrag.snappedTarget = snap ? snap.ref : null;

			let previewCurve: THREE.CurvePath<THREE.Vector3>;
			if (snap) {
				const targetRig = rigs.get(snap.ref.nodeId);
				if (targetRig) {
					const previewRouter = new ChannelRouter(currentGridHalf, GRID_STEP);
					previewCurve = previewRouter.route(
						{
							gx: originRig.node.grid[0],
							gz: originRig.node.grid[1],
							pos: start.pos,
							normal: start.normal,
						},
						{
							gx: targetRig.node.grid[0],
							gz: targetRig.node.grid[1],
							pos: snap.pos,
							normal: snap.normal,
						},
					).curve;
				} else {
					previewCurve = buildFreeDragCurve(start.pos, start.normal, snap.pos);
				}
			} else {
				previewCurve = buildFreeDragCurve(
					start.pos,
					start.normal,
					activeDrag.cursorWorld,
				);
			}

			clearDragWireMesh();
			const segs = Math.max(28, Math.round(previewCurve.getLength() * 10));
			const geo = new THREE.TubeGeometry(previewCurve, segs, 0.075, 8, false);
			dragWireMat.color.setHex(
				snap ? (snap.matched ? 0x2fd38a : 0xffb21f) : 0x43b8ff,
			);
			dragWireMat.emissive.setHex(
				snap ? (snap.matched ? 0x2fd38a : 0xffb21f) : 0x43b8ff,
			);
			dragWireMesh = new THREE.Mesh(geo, dragWireMat);
			world.add(dragWireMesh);

			const rect = viewportEl.getBoundingClientRect();
			const targetRig = snap ? rigs.get(snap.ref.nodeId) : null;
			const targetPort = targetRig?.model.ports.find(
				(p) => p.dir === snap?.ref.dir && p.index === snap?.ref.index,
			);

			setDragWireHud({
				x: clientX - rect.left,
				y: clientY - rect.top,
				label: snap
					? `${originPort.name} → ${targetRig?.node.label ?? ""} · ${targetPort?.name ?? ""} (${snap.protoLabel}${snap.matched ? " ✓" : " bridge"})`
					: `Drag to any ${activeDrag.origin.dir === "out" ? "IN" : "OUT"} port…`,
				matched: Boolean(snap?.matched),
				snapped: Boolean(snap),
			});
			syncHighlights();
		};

		const finishPortDrag = (cancel: boolean) => {
			if (!activeDrag) return;
			const drag = activeDrag;
			activeDrag = null;
			controls.enabled = true;
			clearDragWireMesh();
			setDragWireHud(null);

			if (!cancel) {
				if (!drag.isDragging) {
					const existingWire = props.wiringFrom;
					if (existingWire) {
						if (
							existingWire.nodeId !== drag.origin.nodeId &&
							existingWire.dir !== drag.origin.dir
						) {
							const outRef =
								existingWire.dir === "out" ? existingWire : drag.origin;
							const inRef =
								existingWire.dir === "in" ? existingWire : drag.origin;
							props.onConnectPorts?.(outRef, inRef);
							props.onWiringChange?.(null);
						} else {
							props.onWiringChange?.(null);
						}
					} else {
						props.onPortPulse?.(drag.origin);
					}
				} else if (drag.snappedTarget) {
					const outRef =
						drag.origin.dir === "out" ? drag.origin : drag.snappedTarget;
					const inRef =
						drag.origin.dir === "in" ? drag.origin : drag.snappedTarget;
					props.onConnectPorts?.(outRef, inRef);
				}
			}

			syncHighlights();
		};

		startPortDragFn = (port, clientX, clientY) => {
			controls.enabled = false;
			activeDrag = {
				origin: port,
				startClientX: clientX,
				startClientY: clientY,
				isDragging: false,
				snappedTarget: null,
				cursorWorld: new THREE.Vector3(),
			};
			syncHighlights();
		};

		const onDocumentPointerMove = (e: PointerEvent) => {
			if (!activeDrag) return;
			if (
				!activeDrag.isDragging &&
				Math.hypot(
					e.clientX - activeDrag.startClientX,
					e.clientY - activeDrag.startClientY,
				) > 5
			) {
				activeDrag.isDragging = true;
			}
			if (activeDrag.isDragging) {
				cursorWorld.copy(activeDrag.cursorWorld);
				cursorWorldValid = true;
				lastCursorMoveAt = performance.now();
				updateDragWireVisual(e.clientX, e.clientY);
			}
		};

		const onDocumentPointerUp = () => {
			if (activeDrag) finishPortDrag(false);
		};

		const onDocumentPointerCancel = () => {
			if (activeDrag) finishPortDrag(true);
		};

		let downX = 0;
		let downY = 0;

		// Raycast directly onto physical 3D port collars (no ugly 2D circle overlays!)
		const pickPortAt = (clientX: number, clientY: number): PortRef | null => {
			if (!canvasEl) return null;
			const rect = canvasEl.getBoundingClientRect();
			pointer.set(
				((clientX - rect.left) / rect.width) * 2 - 1,
				-((clientY - rect.top) / rect.height) * 2 + 1,
			);
			raycaster.setFromCamera(pointer, camera);
			const portMeshes: THREE.Object3D[] = [];
			const portLookup = new Map<THREE.Object3D, PortRef>();
			for (const rig of rigs.values()) {
				if (rig.isGhost) continue;
				for (const port of rig.model.ports) {
					const ref: PortRef = {
						nodeId: rig.node.id,
						dir: port.dir,
						index: port.index,
					};
					port.collar.traverse((child) => {
						if ((child as THREE.Mesh).isMesh) {
							portMeshes.push(child);
							portLookup.set(child, ref);
						}
					});
				}
			}
			if (portMeshes.length === 0) return null;
			const hits = raycaster.intersectObjects(portMeshes, false);
			if (hits.length === 0) return null;
			return portLookup.get(hits[0].object) ?? null;
		};

		// Raycast directly onto interactive 3D Holo Reader Screen buttons (PREV / NEXT / SAY / PIN)
		const pickReaderActionAt = (
			clientX: number,
			clientY: number,
		): {
			nodeId: string;
			action: "prev" | "next" | "read" | "globe";
		} | null => {
			if (!canvasEl) return null;
			const rect = canvasEl.getBoundingClientRect();
			pointer.set(
				((clientX - rect.left) / rect.width) * 2 - 1,
				-((clientY - rect.top) / rect.height) * 2 + 1,
			);
			raycaster.setFromCamera(pointer, camera);
			const faces: THREE.Object3D[] = [];
			for (const rig of rigs.values()) {
				if (rig.isGhost || rig.node.specialKind !== "intel-reader-display")
					continue;
				rig.model.root.traverse((obj) => {
					if ((obj as THREE.Mesh).isMesh && obj.userData.holoScreenNode) {
						faces.push(obj);
					}
				});
			}
			if (faces.length === 0) return null;
			const hits = raycaster.intersectObjects(faces, false);
			if (hits.length === 0 || !hits[0].uv) return null;
			const hit = hits[0];
			const nid = hit.object.userData.nodeId as string | undefined;
			if (!nid) return null;
			const uv = hit.uv;
			if (!uv) return null;
			const { x: u, y: v } = uv;
			// Bottom control bar region (v in [0, 0.17])
			if (v > 0.17) return null;
			if (u <= 0.17) return { nodeId: nid, action: "prev" };
			if (u <= 0.73) return { nodeId: nid, action: "next" };
			if (u <= 0.86) return { nodeId: nid, action: "read" };
			return { nodeId: nid, action: "globe" };
		};

		const onCanvasPointerMove = (e: PointerEvent) => {
			if (canvasEl) {
				const rect = canvasEl.getBoundingClientRect();
				pointer.set(
					((e.clientX - rect.left) / rect.width) * 2 - 1,
					-((e.clientY - rect.top) / rect.height) * 2 + 1,
				);
				raycaster.setFromCamera(pointer, camera);
				if (raycaster.ray.intersectPlane(cursorPlane, cursorWorld)) {
					cursorWorldValid = true;
					lastCursorMoveAt = performance.now();
				}
			}
			if (activeDrag) return;
			const cell = cellFromClient(e.clientX, e.clientY);
			const prevCell = hoveredCell();
			if (
				(cell === null) !== (prevCell === null) ||
				(cell &&
					prevCell &&
					(cell[0] !== prevCell[0] || cell[1] !== prevCell[1]))
			) {
				setHoveredCell(cell);
			}

			if (!props.placement && !props.movingNodeId) {
				const hitPort = pickPortAt(e.clientX, e.clientY);
				const prevPort = props.hoveredPort;
				const portChanged =
					hitPort?.nodeId !== prevPort?.nodeId ||
					hitPort?.dir !== prevPort?.dir ||
					hitPort?.index !== prevPort?.index;
				if (portChanged) props.onHoverPort?.(hitPort);

				const hitReader = hitPort
					? null
					: pickReaderActionAt(e.clientX, e.clientY);

				let hitMemScreen = false;
				let hitMemStarId: string | null = null;
				if (!hitPort && !hitReader && canvasEl) {
					const rect = canvasEl.getBoundingClientRect();
					pointer.set(
						((e.clientX - rect.left) / rect.width) * 2 - 1,
						-((e.clientY - rect.top) / rect.height) * 2 + 1,
					);
					raycaster.setFromCamera(pointer, camera);

					const scrGroup = world.getObjectByName("ext-memory-sky-screen");
					if (scrGroup?.visible) {
						const scrHits = raycaster.intersectObjects(scrGroup.children, true);
						const sh = scrHits.find((h) =>
							Boolean(h.object.userData?.isMemoryScreen),
						);
						if (sh) hitMemScreen = true;
					}

					if (!hitMemScreen) {
						const skyGroup = world.getObjectByName("ext-memory-sky");
						if (skyGroup?.visible) {
							const sHits = raycaster.intersectObjects(skyGroup.children, true);
							const sHit = sHits.find((h) =>
								Boolean(h.object.userData?.memoryStarId),
							);
							if (sHit) {
								hitMemStarId = String(sHit.object.userData.memoryStarId);
							}
						}
					}
				}
				setHoveredMemoryStarId(hitMemStarId);

				if (canvasEl) {
					canvasEl.style.cursor =
						hitPort || hitReader || hitMemScreen || hitMemStarId
							? "pointer"
							: "";
				}

				const cid =
					hitPort || hitReader || hitMemScreen || hitMemStarId
						? null
						: pickConduitAt(e.clientX, e.clientY);
				if (cid !== hoveredConduitId) {
					hoveredConduitId = cid;
					syncHighlights();
				}
			} else {
				hoveredConduitId = null;
			}
		};

		const onCanvasPointerDown = (e: PointerEvent) => {
			yieldCameraToUser();
			if (e.button !== 0) return;
			downX = e.clientX;
			downY = e.clientY;
			if (!props.placement && !props.movingNodeId) {
				const hitPort = pickPortAt(e.clientX, e.clientY);
				if (hitPort) {
					e.stopPropagation();
					startPortDragFn?.(hitPort, e.clientX, e.clientY);
				}
			}
		};

		const onCanvasPointerUp = (e: PointerEvent) => {
			if (e.button !== 0 || activeDrag) return;
			if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;

			if (props.placement) {
				const cell = cellFromClient(e.clientX, e.clientY);
				if (cell && !occupiedCells().has(cellKey(cell[0], cell[1]))) {
					props.onPlaceAtCell?.(cell);
				}
				return;
			}

			if (props.movingNodeId) {
				const cell = cellFromClient(e.clientX, e.clientY);
				if (cell && !occupiedCells().has(cellKey(cell[0], cell[1]))) {
					props.onMoveNodeToCell?.(props.movingNodeId, cell);
				}
				return;
			}

			// Direct click on 3D Holo Reader Screen buttons (PREV / NEXT / SAY / PIN)
			const readerHit = pickReaderActionAt(e.clientX, e.clientY);
			if (readerHit) {
				props.onSelect(readerHit.nodeId);
				if (readerHit.action === "prev") {
					props.onStepReader?.(readerHit.nodeId, -1);
				} else if (readerHit.action === "next") {
					props.onStepReader?.(readerHit.nodeId, 1);
				} else if (readerHit.action === "read") {
					props.onReadReaderStory?.(readerHit.nodeId);
				} else if (readerHit.action === "globe") {
					props.onFocusReaderGlobe?.(readerHit.nodeId);
				}
				return;
			}

			// Direct click on hovering Forge Tier-1 Artifact Monoliths -> promote to live App Portal
			if (props.onPromoteArtifact && canvasEl) {
				const rect = canvasEl.getBoundingClientRect();
				pointer.set(
					((e.clientX - rect.left) / rect.width) * 2 - 1,
					-((e.clientY - rect.top) / rect.height) * 2 + 1,
				);
				raycaster.setFromCamera(pointer, camera);
				const monoGroup = world.getObjectByName("ext-artifact-monoliths");
				if (monoGroup?.visible) {
					const mHits = raycaster.intersectObjects(monoGroup.children, true);
					const artHit = mHits.find((h) =>
						Boolean(h.object.userData?.artifactId),
					);
					if (artHit) {
						props.onPromoteArtifact(
							String(artHit.object.userData.artifactId),
							String(artHit.object.userData.artifactTitle ?? "Forge Artifact"),
						);
						return;
					}
				}
			}

			// Direct click on 3D Diegetic Holographic Memory Screen buttons
			if (props.onMemoryScreenAction && canvasEl) {
				const scrGroup = world.getObjectByName("ext-memory-sky-screen");
				if (scrGroup?.visible) {
					const rect = canvasEl.getBoundingClientRect();
					pointer.set(
						((e.clientX - rect.left) / rect.width) * 2 - 1,
						-((e.clientY - rect.top) / rect.height) * 2 + 1,
					);
					raycaster.setFromCamera(pointer, camera);
					const scrHits = raycaster.intersectObjects(scrGroup.children, true);
					const sh = scrHits.find((h) =>
						Boolean(h.object.userData?.isMemoryScreen),
					);
					if (sh?.uv) {
						const mid = String(sh.object.userData.memoryScreenId ?? "");
						const u = sh.uv.x;
						const v = sh.uv.y;
						if (v >= 0.86 && u >= 0.89) {
							props.onMemoryScreenAction("close", mid);
						} else if (v <= 0.18) {
							if (u >= 0.04 && u <= 0.38) {
								props.onMemoryScreenAction("send", mid);
							} else if (u >= 0.4 && u <= 0.66) {
								props.onMemoryScreenAction("next", mid);
							} else if (u >= 0.68 && u <= 0.84) {
								props.onMemoryScreenAction("delete", mid);
							} else if (u >= 0.86) {
								props.onMemoryScreenAction("close", mid);
							}
						}
						return;
					}
				}
			}

			// Direct click on Memory Sky constellation stars -> inspect & fire starlight recall beam
			if (props.onSelectMemoryStar && canvasEl) {
				const skyGroup = world.getObjectByName("ext-memory-sky");
				if (skyGroup?.visible) {
					const rect = canvasEl.getBoundingClientRect();
					pointer.set(
						((e.clientX - rect.left) / rect.width) * 2 - 1,
						-((e.clientY - rect.top) / rect.height) * 2 + 1,
					);
					raycaster.setFromCamera(pointer, camera);
					const sHits = raycaster.intersectObjects(skyGroup.children, true);
					const sHit = sHits.find((h) =>
						Boolean(h.object.userData?.memoryStarId),
					);
					if (sHit) {
						props.onSelectMemoryStar(String(sHit.object.userData.memoryStarId));
						return;
					}
				}
			}

			const nid = pickNodeAt(e.clientX, e.clientY);
			if (nid) {
				setSelectedConduitId(null);
				if (e.shiftKey && props.onToggleMultiSelect) {
					props.onToggleMultiSelect(nid);
				} else {
					props.onSelect(nid);
				}
				return;
			}

			const cid = pickConduitAt(e.clientX, e.clientY);
			if (cid) {
				setSelectedConduitId((prev) => (prev === cid ? null : cid));
				const rig = conduitRigs.find((c) => c.conn.id === cid);
				if (rig) {
					props.onPortPulse?.({
						nodeId: rig.conn.fromNode,
						dir: "out",
						index: rig.conn.fromPort,
					});
				}
				return;
			}

			setSelectedConduitId(null);
			props.onSelect(null);
			const cell = cellFromClient(e.clientX, e.clientY);
			if (cell && !occupiedCells().has(cellKey(cell[0], cell[1]))) {
				props.onEmptyCellPick?.(cell);
			}
		};

		const onCanvasDblClick = (e: MouseEvent) => {
			if (props.placement || props.movingNodeId) return;
			const nid = pickNodeAt(e.clientX, e.clientY);
			if (!nid) return;
			props.onSelect(nid);
			const rig = rigs.get(nid);
			if (rig?.node.specialKind === "world-globe") {
				diveIntoGlobeFn?.(nid);
			} else if (rig?.node.specialKind === "app-portal") {
				props.onOpenAppPortal?.(nid);
			} else if (rig?.node.specialKind === "module-group") {
				props.onOpenModule?.(nid);
			} else if (rig?.node.specialKind === "intel-reader-display") {
				const center = new THREE.Vector3(
					rig.holder.position.x,
					1.55,
					rig.holder.position.z,
				);
				const angle = rig.turn * (Math.PI / 2);
				const frontOffset = new THREE.Vector3(
					Math.sin(angle) * 4.2,
					0.55,
					Math.cos(angle) * 4.2,
				);
				flyTo(center.clone().add(frontOffset), center, 0.72);
			} else {
				goToPreset("focus", nid);
			}
		};

		const onKeyDown = (e: KeyboardEvent) => {
			if (
				e.defaultPrevented ||
				e.target instanceof HTMLInputElement ||
				e.target instanceof HTMLTextAreaElement ||
				e.target instanceof HTMLSelectElement
			) {
				return;
			}
			if (e.key === "Escape") {
				if (activeDrag) finishPortDrag(true);
				props.onCancelPlacement?.();
				props.onStartMove?.(null);
				props.onWiringChange?.(null);
				setSelectedConduitId(null);
				return;
			}
			if (e.key === "r" || e.key === "R") {
				if (props.placement) {
					props.onRotatePlacement?.();
				} else if (props.selectedId) {
					props.onRotateNode?.(props.selectedId);
				}
				return;
			}
			if (e.key === "m" || e.key === "M") {
				if (props.selectedId) {
					props.onStartMove?.(
						props.movingNodeId === props.selectedId ? null : props.selectedId,
					);
				}
				return;
			}
			if ((e.key === "Backspace" || e.key === "Delete") && !props.placement) {
				const cid = selectedConduitId();
				if (cid) {
					props.onDisconnect?.(cid);
					setSelectedConduitId(null);
				} else if (props.selectedId) {
					props.onDeleteNode?.(props.selectedId);
				}
				return;
			}
			if (e.key === "0") goToPreset("overview");
			if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
				const slot = Number(e.key) as 1 | 2 | 3 | 4;
				if (e.altKey && e.shiftKey) {
					handleCamCommandFn?.({ slot, hardCut: false, save: true });
				} else {
					handleCamCommandFn?.({ slot, hardCut: e.shiftKey });
				}
			}
			if (e.key === "f" || e.key === "F") goToPreset("focus");
		};

		const onWindowBlur = () => {
			if (activeDrag) finishPortDrag(true);
			controls.enabled = true;
		};

		const onCanvasWheel = () => {
			yieldCameraToUser();
		};

		canvasEl.addEventListener("pointermove", onCanvasPointerMove);
		canvasEl.addEventListener("pointerdown", onCanvasPointerDown);
		canvasEl.addEventListener("pointerup", onCanvasPointerUp);
		canvasEl.addEventListener("dblclick", onCanvasDblClick);
		canvasEl.addEventListener("wheel", onCanvasWheel, { passive: true });
		document.addEventListener("pointermove", onDocumentPointerMove);
		document.addEventListener("pointerup", onDocumentPointerUp);
		document.addEventListener("pointercancel", onDocumentPointerCancel);
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("blur", onWindowBlur);

		// Main 60fps render loop (with change-gated DOM projection & crash isolation)
		let rafId = 0;
		let lastTime = performance.now();
		let lastLabelsSig = "";
		let lastConduitSig = "";
		const proj = new THREE.Vector3();
		const toCamera = new THREE.Vector3();
		const tangentTarget = new THREE.Vector3();
		let lastSectorsSig = "";
		let cachedSectors: Array<{
			id: string;
			minX: number;
			maxX: number;
			minZ: number;
			maxZ: number;
			color: string;
			count: number;
		}> = [];

		const tick = (now: number) => {
			rafId = requestAnimationFrame(tick);
			const dt = Math.min((now - lastTime) / 1000, 0.05);
			lastTime = now;
			const t = now * 0.001;

			if (!activeDrag && !controls.enabled) {
				controls.enabled = true;
			}
			controls.update();
			try {
				world.updateMatrixWorld(true);
				camera.getWorldDirection(toCamera).negate();

				const hCell = hoveredCell();
				const isPlacingOrMoving = Boolean(
					props.placement || props.movingNodeId,
				);
				if (isPlacingOrMoving && hCell) {
					const isFree = !occupiedCells().has(cellKey(hCell[0], hCell[1]));
					const col = isFree ? 0x2fd38a : 0xff4a5c;
					ghostPlinthMat.color.setHex(col);
					ghostPlinthMat.emissive.setHex(col);
					ghostWireMat.color.setHex(col);
					ghostGroup.position.set(
						hCell[0] * GRID_STEP,
						0,
						hCell[1] * GRID_STEP,
					);
					const turn = props.placement
						? (props.placementTurn ?? 0)
						: (rigs.get(props.movingNodeId ?? "")?.turn ?? 0);
					ghostGroup.rotation.y = turn * (Math.PI / 2);
					ghostGroup.visible = true;
					hoverCellMesh.visible = false;
				} else {
					ghostGroup.visible = false;
					if (hCell && !occupiedCells().has(cellKey(hCell[0], hCell[1]))) {
						hoverCellMesh.position.set(
							hCell[0] * GRID_STEP,
							0.014,
							hCell[1] * GRID_STEP,
						);
						hoverCellMesh.visible = true;
					} else {
						hoverCellMesh.visible = false;
					}
				}

				const selId = props.selectedId;
				const nextLabels: ProjectedLabel[] = [];

				for (const rig of rigs.values()) {
					const isSelected =
						rig.node.id === selId ||
						rig.node.id === props.highlightedNodeId ||
						Boolean(props.selectedIds?.includes(rig.node.id));
					const isMovingThis = rig.node.id === props.movingNodeId;
					const targetRingOp = rig.isGhost
						? 0.55 + Math.sin(t * 4) * 0.25
						: isSelected || isMovingThis
							? 0.92
							: 0;
					rig.ringMat.opacity += (targetRingOp - rig.ringMat.opacity) * 0.18;

					// Diegetic 3D activity halo on live nodes
					const haloHex = DIEGETIC_HALO_COLORS[rig.node.runtimeState.status];
					if (haloHex !== null && !rig.isGhost) {
						rig.haloMat.color.setHex(haloHex);
						rig.haloMat.opacity = 0.52 + Math.sin(t * 5.5) * 0.28;
						rig.haloMesh.rotation.z = t * 1.4;
						rig.haloMesh.position.y = 0.85 + Math.sin(t * 2.8) * 0.14;
						const sc = 0.96 + Math.sin(t * 4.2) * 0.08;
						rig.haloMesh.scale.setScalar(sc);
					} else {
						rig.haloMat.opacity += (0 - rig.haloMat.opacity) * 0.16;
					}

					// Drone-like spring levitation & banking on Move (M), with micro-bounce & shockwave on drop
					if (rig.isGhost && !reducedMotion) {
						rig.holder.position.y = 0.14 + Math.sin(t * 3.2) * 0.06;
						rig.model.root.rotation.x = 0;
						rig.model.root.rotation.z = 0;
					} else if (!rig.isGhost) {
						const targetLift = isMovingThis
							? 0.85 + Math.sin(t * 3.6) * 0.04
							: 0;
						if (rig.wasMoving && !isMovingThis) {
							// Dropped onto target cell: micro-bounce impulse + floor shockwave
							rig.liftVelY = -1.8;
							spawnShockwaveAt(rig.node.grid[0], rig.node.grid[1], "#38BDF8");
						}
						rig.wasMoving = isMovingThis;
						const stiff = isMovingThis ? 42 : 76;
						const damp = isMovingThis ? 9 : 11;
						const accY = (targetLift - rig.liftY) * stiff - rig.liftVelY * damp;
						rig.liftVelY += accY * Math.min(0.04, dt);
						rig.liftY = Math.max(
							0,
							rig.liftY + rig.liftVelY * Math.min(0.04, dt),
						);
						rig.holder.position.y = rig.liftY;

						// Horizontally glide toward hovered slot while moving, banking softly into turns
						const wantOffX =
							isMovingThis && hCell
								? hCell[0] * GRID_STEP - rig.node.grid[0] * GRID_STEP
								: 0;
						const wantOffZ =
							isMovingThis && hCell
								? hCell[1] * GRID_STEP - rig.node.grid[1] * GRID_STEP
								: 0;
						const prevOX = rig.visOffsetX;
						const prevOZ = rig.visOffsetZ;
						const lerpK = Math.min(1, dt * (isMovingThis ? 11 : 14));
						rig.visOffsetX += (wantOffX - rig.visOffsetX) * lerpK;
						rig.visOffsetZ += (wantOffZ - rig.visOffsetZ) * lerpK;
						rig.holder.position.x =
							rig.node.grid[0] * GRID_STEP + rig.visOffsetX;
						rig.holder.position.z =
							rig.node.grid[1] * GRID_STEP + rig.visOffsetZ;

						const vx = (rig.visOffsetX - prevOX) / Math.max(0.008, dt);
						const vz = (rig.visOffsetZ - prevOZ) / Math.max(0.008, dt);
						const wantTiltZ = isMovingThis
							? Math.max(-0.22, Math.min(0.22, -vx * 0.025))
							: 0;
						const wantTiltX = isMovingThis
							? Math.max(-0.22, Math.min(0.22, vz * 0.025))
							: 0;
						rig.tiltX += (wantTiltX - rig.tiltX) * Math.min(1, dt * 10);
						rig.tiltZ += (wantTiltZ - rig.tiltZ) * Math.min(1, dt * 10);
						rig.model.root.rotation.x = rig.tiltX;
						rig.model.root.rotation.z = rig.tiltZ;
					}

					if (!reducedMotion && rig.model.tickAgent && !rig.isGhost) {
						const rt = rig.node.runtimeState.status;
						const isSpeaking = props.speakingNodeId === rig.node.id;
						const isCelebrating = props.celebratingNodeId === rig.node.id;
						const mood: AgentMotionMood = isSpeaking
							? "speaking"
							: isCelebrating
								? "celebrating"
								: rt === "thinking"
									? "thinking"
									: rt === "tool_calling" || rt === "retrieving"
										? "tool_calling"
										: rt === "mutating_graph"
											? "mutating_graph"
											: rt === "error"
												? "error"
												: "idle";
						const ageSec = isCelebrating
							? (Date.now() -
									(rig.node.runtimeState.lastUpdatedAt ?? Date.now())) /
								1000
							: 0;
						const wantOffset =
							now < rig.facingHoldUntil ? rig.desiredFacingOffset : 0;
						rig.currentFacingOffset +=
							(wantOffset - rig.currentFacingOffset) * Math.min(1, dt * 6.5);
						const speakingRmsNow = isSpeaking
							? (props.getLipSyncMetrics?.().rms ?? 0)
							: 0;
						rig.model.tickAgent(
							t,
							dt,
							mood,
							Math.max(0, ageSec),
							rig.currentFacingOffset,
							speakingRmsNow,
						);
					}

					if (!reducedMotion && rig.model.tickReader && !rig.isGhost) {
						rig.model.tickReader(t, dt);
					}

					const rtStatus = rig.node.runtimeState.status;
					const isReader = rig.node.specialKind === "intel-reader-display";
					const readerStories = isReader
						? (props.intelByReader?.[rig.node.id] ?? [])
						: [];
					const activeReaderIdx =
						readerStories.length > 0
							? (((rig.node.config.readerStoryIndex ?? 0) %
									readerStories.length) +
									readerStories.length) %
								readerStories.length
							: 0;
					const activeReaderStory = readerStories[activeReaderIdx];
					const subBadge = rig.isGhost
						? "GHOST BLUEPRINT"
						: rig.node.specialKind === "world-globe" &&
								(rig.node.runtimeState.metrics.entityCount ?? 0) > 0
							? `${rig.node.runtimeState.metrics.entityCount} LIVE TRACKS`
							: isReader
								? readerStories.length > 0
									? `${activeReaderIdx + 1}/${readerStories.length} LIVE STORIES`
									: "WIRE A FEED"
								: rtStatus !== "idle"
									? RUNTIME_STATUS_LABELS[rtStatus]
									: undefined;

					// Update transparent 3D holographic glass screen directly in 3D space
					if (rig.holoScreen) {
						const sb = props.speechBubble;
						const sbLine =
							sb && sb.nodeId === rig.node.id ? sb.headline : undefined;
						rig.holoScreen.update(
							{
								title: rig.node.label,
								status: rtStatus,
								subBadge: sbLine ?? subBadge,
								errorText:
									rtStatus === "error"
										? rig.node.runtimeState.lastEvent
										: undefined,
								selected: isSelected,
							},
							camera.position,
							rig.holder.position,
						);
					}

					proj.set(0, rig.model.extent.y1 + 0.5, 0);
					rig.model.root.localToWorld(proj).project(camera);
					nextLabels.push({
						id: rig.node.id,
						name: rig.node.label,
						status: runtimeStatusToLevel(rtStatus),
						runtimeStatus: rtStatus,
						subBadge,
						isGlobe: rig.node.specialKind === "world-globe",
						isReader,
						readerHasGeo: Boolean(
							activeReaderStory?.lat !== undefined &&
								activeReaderStory?.lng !== undefined,
						),
						readerCount: readerStories.length,
						isGhost: rig.isGhost,
						x: ((proj.x + 1) / 2) * width,
						y: ((1 - proj.y) / 2) * height,
						visible: proj.z > -1 && proj.z < 1,
					});
				}

				// Project hovered/selected 3D conduit midpoint badge
				const focusConduitId = selectedConduitId() ?? hoveredConduitId;
				let nextConduit: ProjectedConduitMid | null = null;
				if (focusConduitId) {
					const cRig = conduitRigs.find((c) => c.conn.id === focusConduitId);
					if (cRig) {
						const mid = safePointAt(cRig.curve, 0.5);
						if (mid) {
							proj
								.copy(mid)
								.add(new THREE.Vector3(0, 0.35, 0))
								.project(camera);
							const protoName =
								protocols[cRig.conn.protocol]?.name ?? cRig.conn.protocol;
							nextConduit = {
								id: cRig.conn.id,
								label: `${cRig.outPort.name} → ${cRig.inPort.name} · ${protoName}`,
								x: Math.round(((proj.x + 1) / 2) * width),
								y: Math.round(((1 - proj.y) / 2) * height),
								visible: proj.z > -1 && proj.z < 1,
							};
						}
					}
				}
				const conduitSig = nextConduit
					? `${nextConduit.id}:${nextConduit.x},${nextConduit.y}:${nextConduit.visible ? 1 : 0}`
					: "";
				if (conduitSig !== lastConduitSig) {
					lastConduitSig = conduitSig;
					setHoveredConduit(nextConduit);
				}

				// Advance ambient tangent-aligned optical light comets
				if (!reducedMotion) {
					for (const c of conduitRigs) {
						if (c.conn.isGhost) continue;
						c.ambientT = (c.ambientT + dt * c.speed) % 1;
						const pt = safePointAt(c.curve, c.ambientT);
						if (pt) {
							c.ambientPacket.position.copy(pt);
							const tan = safeTangentAt(c.curve, c.ambientT);
							if (tan) {
								tangentTarget.copy(pt).add(tan);
								c.ambientPacket.lookAt(tangentTarget);
							}
						}
					}
				}

				// Advance burst tangent-aligned optical comets + arrival sparks
				for (let i = burstPackets.length - 1; i >= 0; i--) {
					const bp = burstPackets[i];
					if (bp.delay > 0) {
						bp.delay -= dt;
						continue;
					}
					bp.mesh.visible = true;
					bp.t += dt * 1.25;
					if (bp.t >= 1) {
						// Crisp brief optical spark flash on destination collar
						const endPt = safePointAt(bp.conduit.curve, 1);
						if (endPt) {
							const spMat = new THREE.MeshBasicMaterial({
								color: bp.conduit.emissiveColor,
								transparent: true,
								opacity: 0.9,
								blending: THREE.AdditiveBlending,
								depthWrite: false,
							});
							const sp = new THREE.Mesh(arrivalSparkGeo, spMat);
							sp.position.copy(endPt);
							conduitsGroup.add(sp);
							gsap.to(sp.scale, { x: 2.2, y: 2.2, z: 2.2, duration: 0.22 });
							gsap.to(spMat, {
								opacity: 0,
								duration: 0.22,
								onComplete: () => {
									conduitsGroup.remove(sp);
									spMat.dispose();
								},
							});
						}
						highlightPort(bp.conduit.inPort, false);
						conduitsGroup.remove(bp.mesh);
						bp.mat.dispose();
						burstPackets.splice(i, 1);
					} else {
						const pt = safePointAt(bp.conduit.curve, bp.t);
						if (pt) {
							bp.mesh.position.copy(pt);
							const tan = safeTangentAt(bp.conduit.curve, bp.t);
							if (tan) {
								tangentTarget.copy(pt).add(tan);
								bp.mesh.lookAt(tangentTarget);
							}
						}
						if (bp.t < 0.15) highlightPort(bp.conduit.outPort, true);
						if (bp.t > 0.85) highlightPort(bp.conduit.inPort, true);
					}
				}

				// Advance 3D Architect construction energy beams
				for (let i = activeBeams.length - 1; i >= 0; i--) {
					const b = activeBeams[i];
					b.age += dt;
					const k = b.age / b.duration;
					if (k >= 1) {
						beamsGroup.remove(b.tube, b.orb);
						b.tube.geometry.dispose();
						b.orb.geometry.dispose();
						b.mat.dispose();
						b.orbMat.dispose();
						activeBeams.splice(i, 1);
					} else {
						const pt = safePointAt(b.curve, Math.min(1, k * 1.35));
						if (pt) b.orb.position.copy(pt);
						b.mat.opacity = Math.max(0, 1 - k);
						b.orbMat.opacity = Math.max(0, 1 - k);
					}
				}

				// Live AI Inference Energy Tether between wired AI Model plinth & thinking robot
				let thinkingPair: { from: NodeRig; to: NodeRig } | null = null;
				for (const rig of rigs.values()) {
					if (rig.isGhost) continue;
					if (rig.node.runtimeState.status === "thinking") {
						const provEdge = props.connections.find(
							(e) =>
								e.toNode === rig.node.id &&
								(e.contract === "llm_provider" || e.protocol === "openai"),
						);
						const provRig = provEdge ? rigs.get(provEdge.fromNode) : undefined;
						if (provRig) {
							thinkingPair = { from: provRig, to: rig };
							break;
						}
					}
				}
				if (thinkingPair) {
					const key = `${thinkingPair.from.node.id}->${thinkingPair.to.node.id}`;
					if (tetherKey !== key || !tetherMesh) {
						clearTether();
						const pA = new THREE.Vector3(
							thinkingPair.from.holder.position.x,
							thinkingPair.from.model.extent.y1 + 0.25,
							thinkingPair.from.holder.position.z,
						);
						const pB = new THREE.Vector3(
							thinkingPair.to.holder.position.x,
							thinkingPair.to.model.extent.y1 + 0.15,
							thinkingPair.to.holder.position.z,
						);
						const mid = pA
							.clone()
							.lerp(pB, 0.5)
							.add(new THREE.Vector3(0, 1.9, 0));
						const tetherCurve = new THREE.QuadraticBezierCurve3(pA, mid, pB);
						tetherMat = new THREE.MeshBasicMaterial({
							color: "#A78BFA",
							transparent: true,
							opacity: 0.72,
						});
						tetherMesh = new THREE.Mesh(
							new THREE.TubeGeometry(tetherCurve, 24, 0.036, 8, false),
							tetherMat,
						);
						beamsGroup.add(tetherMesh);
						tetherKey = key;
					}
					if (tetherMat) {
						tetherMat.opacity = 0.42 + Math.sin(t * 7.5) * 0.32;
					}
				} else if (tetherMesh) {
					clearTether();
				}

				// Advance floor materialization shockwaves
				for (let i = activeShockwaves.length - 1; i >= 0; i--) {
					const sw = activeShockwaves[i];
					sw.age += dt;
					const k = sw.age / sw.duration;
					if (k >= 1) {
						beamsGroup.remove(sw.ring);
						sw.ring.geometry.dispose();
						sw.mat.dispose();
						activeShockwaves.splice(i, 1);
					} else {
						const ease = 1 - (1 - k) ** 3;
						sw.ring.scale.setScalar(0.5 + ease * 3.8);
						sw.mat.opacity = (1 - k) * 0.85;
					}
				}

				// Advance skyward external uplink spires + rising radar rings
				for (let i = activeUplinks.length - 1; i >= 0; i--) {
					const up = activeUplinks[i];
					up.age += dt;
					const k = up.age / up.duration;
					if (k >= 1) {
						beamsGroup.remove(up.group);
						up.spireMat.dispose();
						for (const r of up.rings) {
							r.mesh.geometry.dispose();
							r.mat.dispose();
						}
						activeUplinks.splice(i, 1);
					} else {
						up.spireMat.opacity = Math.sin(Math.min(1, k) * Math.PI) * 0.65;
						for (const r of up.rings) {
							const rk = (k * 1.4 - r.offset + 1) % 1;
							r.mesh.position.y = rk * 7.2;
							r.mesh.scale.setScalar(0.6 + rk * 2.8);
							r.mat.opacity = (1 - rk) * (1 - k) * 0.9;
						}
					}
				}

				// Advance peer-to-peer golden delegation arcs
				for (let i = activeDelegations.length - 1; i >= 0; i--) {
					const d = activeDelegations[i];
					d.age += dt;
					const k = d.age / d.duration;
					if (k >= 1) {
						beamsGroup.remove(d.tube, d.orbA, d.orbB);
						d.tube.geometry.dispose();
						d.orbA.geometry.dispose();
						d.orbB.geometry.dispose();
						d.mat.dispose();
						d.orbMat.dispose();
						activeDelegations.splice(i, 1);
					} else {
						const tA = Math.min(1, k * 1.28);
						const tB = Math.max(0, Math.min(1, k * 1.28 - 0.14));
						const ptA = safePointAt(d.curve, tA);
						const ptB = safePointAt(d.curve, tB);
						if (ptA) d.orbA.position.copy(ptA);
						if (ptB) d.orbB.position.copy(ptB);
						const fade = k < 0.72 ? 1 : (1 - k) / 0.28;
						d.mat.opacity = Math.max(0, fade * 0.88);
						d.orbMat.opacity = Math.max(0, fade);
					}
				}

				// Advance holographic wireframe materialization cages
				for (let i = activeMatCages.length - 1; i >= 0; i--) {
					const c = activeMatCages[i];
					c.age += dt;
					const k = c.age / c.duration;
					if (k >= 1) {
						beamsGroup.remove(c.mesh);
						c.mat.dispose();
						activeMatCages.splice(i, 1);
					} else {
						const ease = 1 - (1 - k) ** 3;
						c.mesh.scale.set(
							1.28 - ease * 0.34,
							1.15 - ease * 0.35,
							1.28 - ease * 0.34,
						);
						c.mesh.position.y = 1.65 - ease * 0.72;
						c.mesh.rotation.y = ease * (Math.PI * 0.5);
						c.mat.opacity = Math.max(0, (1 - k) * 0.92);
					}
				}

				// Ambient orbital rings, atmospheric motes & dynamic mood spotlight
				if (!reducedMotion) {
					radarRingA.rotation.z = t * 0.035;
					radarRingB.rotation.z = -t * 0.022;
					motesPoints.rotation.y = t * 0.025;
					motesPoints.position.y = Math.sin(t * 0.35) * 0.28;
				}

				let activeMoodRig: NodeRig | null = null;
				for (const rig of rigs.values()) {
					if (rig.isGhost) continue;
					const st = rig.node.runtimeState.status;
					if (
						st === "mutating_graph" ||
						st === "tool_calling" ||
						st === "thinking" ||
						st === "retrieving" ||
						st === "error"
					) {
						activeMoodRig = rig;
						break;
					}
				}
				if (!activeMoodRig && props.selectedId) {
					activeMoodRig = rigs.get(props.selectedId) ?? null;
				}
				if (activeMoodRig) {
					const st = activeMoodRig.node.runtimeState.status;
					moodTargetPos.set(
						activeMoodRig.holder.position.x,
						4.8,
						activeMoodRig.holder.position.z,
					);
					if (st === "thinking") {
						moodTargetColor.set("#A78BFA");
						moodTargetIntensity = 3.2;
					} else if (st === "tool_calling" || st === "retrieving") {
						moodTargetColor.set("#38BDF8");
						moodTargetIntensity = 3.4;
					} else if (st === "mutating_graph") {
						moodTargetColor.set("#FF7A45");
						moodTargetIntensity = 3.8;
					} else if (st === "error") {
						moodTargetColor.set("#EF4444");
						moodTargetIntensity = 3.5;
					} else if (activeDelegations.length > 0) {
						moodTargetColor.set("#FBBF24");
						moodTargetIntensity = 3.4;
					} else {
						moodTargetColor.set("#6366F1");
						moodTargetIntensity = 1.65;
					}
				} else {
					moodTargetPos.set(0, 6.2, 0);
					moodTargetColor.set("#6366F1");
					moodTargetIntensity = 0.85;
				}
				moodLight.position.lerp(moodTargetPos, Math.min(1, dt * 3.8));
				moodLight.color.lerp(moodTargetColor, Math.min(1, dt * 4.5));
				moodLight.intensity +=
					(moodTargetIntensity - moodLight.intensity) * Math.min(1, dt * 4.5);

				// Animate Floating Point-Cloud Master OS Head, 3D Thought Tree & Delegation Arcs
				const lips = props.getLipSyncMetrics?.() ?? defaultLips;
				const headListening = Boolean(props.voiceListening);
				const headSpeaking = Boolean(props.voiceSpeaking) || lips.speaking;
				const delegationTargets: DelegationTarget[] = [];
				let headMood: OsHeadMood = "idle";
				if (activeMoodRig) {
					const ast = activeMoodRig.node.runtimeState.status;
					if (ast === "error") headMood = "error";
					else if (activeDelegations.length > 0 || ast === "mutating_graph")
						headMood = "delegating";
					else if (
						ast === "thinking" ||
						ast === "tool_calling" ||
						ast === "retrieving"
					)
						headMood = "thinking";
				}
				if (headMood === "idle") {
					if (headSpeaking) headMood = "speaking";
					else if (headListening) headMood = "listening";
					else if (props.autoOsActive) headMood = "auto_os";
				}

				const pickArcColor = (rig: NodeRig): string => {
					const lid = rig.node.id.toLowerCase();
					if (lid.includes("warden")) return "#FBBF24"; // gold for Warden policy
					if (lid.includes("architect") || rig.node.agentPresetId === "biscuit")
						return "#34D399"; // emerald for Biscuit Graph Builder
					if (rig.node.runtimeState.status === "error") return "#EF4444";
					return "#22D3EE"; // cyan default
				};

				for (const rig of rigs.values()) {
					if (rig.isGhost) continue;
					const st = rig.node.runtimeState.status;
					const isCelebrating = props.celebratingNodeId === rig.node.id;
					if (
						rig.node.agentPresetId &&
						(st === "thinking" ||
							st === "tool_calling" ||
							st === "retrieving" ||
							st === "mutating_graph" ||
							st === "error" ||
							isCelebrating)
					) {
						delegationTargets.push({
							id: rig.node.id,
							worldPos: rig.holder.position
								.clone()
								.add(new THREE.Vector3(0, 1.55, 0)),
							color: pickArcColor(rig),
							direction: isCelebrating ? "up" : "down",
						});
					}
				}
				if (activeMoodRig && activeMoodRig.node.id !== "architect") {
					const pos = activeMoodRig.holder.position;
					headLookTarget.set(pos.x, pos.y + 1.2, pos.z);
				} else if (delegationTargets.length > 0) {
					headLookTarget.copy(delegationTargets[0].worldPos);
				} else {
					headLookTarget.copy(camera.position);
				}
				masterHead.update({
					time: t,
					dt,
					mood: headMood,
					lips,
					listening: headListening,
					lookTargetWorld: headLookTarget,
					delegationTargets,
					pixelRatio: renderer.getPixelRatio(),
				});
				const forgeRig = [...rigs.values()].find(
					(r) => !r.isGhost && r.specialKind === "coding-agent",
				);
				const ghostRig = [...rigs.values()].find((r) => r.isGhost);
				// True Pixar Micro-Life: 1-2 closest idle robots turn to watch your cursor during placement/moving/wire-drag
				const watchingInteraction = Boolean(
					props.placement || props.movingNodeId || activeDrag,
				);
				if (
					watchingInteraction &&
					cursorWorldValid &&
					now - lastCursorMoveAt < 2000
				) {
					const idleRobots = [...rigs.values()]
						.filter(
							(r) =>
								!r.isGhost &&
								Boolean(r.model.tickAgent) &&
								r.node.id !== props.movingNodeId &&
								r.node.runtimeState.status === "idle",
						)
						.map((r) => ({
							rig: r,
							dist: Math.hypot(
								cursorWorld.x - r.holder.position.x,
								cursorWorld.z - r.holder.position.z,
							),
						}))
						.sort((a, b) => a.dist - b.dist)
						.slice(0, 2);
					for (const { rig } of idleRobots) {
						aimRobotToward(rig, cursorWorld.x, cursorWorld.z, 2000);
						rig.desiredFacingOffset = Math.max(
							-0.95,
							Math.min(0.95, rig.desiredFacingOffset),
						);
					}
				}

				const stock = props.filmStock ?? "observatory";
				const density = props.visualDensity ?? "balanced";
				const skyView = Boolean(props.skyViewActive);
				const errorAlert =
					Boolean(props.errorAlertActive) || headMood === "error";
				const dreamDim = props.dreamActive && !props.dawnActive ? 0.34 : 1.0;
				const alertDim = errorAlert ? 0.65 : 1.0;
				const skyDim = skyView ? 0.42 : 1.0;

				// 3 Film-Stock Director Lighting Profiles + Dream / Incident Alert / Sky View dimming
				const targetSunInt =
					(stock === "oblivion" ? 2.55 : stock === "andor" ? 1.65 : 2.08) *
					dreamDim *
					alertDim *
					skyDim;
				const targetHemiInt =
					(stock === "oblivion" ? 1.45 : stock === "andor" ? 0.72 : 0.96) *
					dreamDim *
					alertDim *
					skyDim;
				sun.intensity += (targetSunInt - sun.intensity) * 0.06;
				hemi.intensity += (targetHemiInt - hemi.intensity) * 0.06;
				floorMat.opacity +=
					((skyView ? 0.28 : baseFloorOpacity) - floorMat.opacity) * 0.06;
				const baseBloom =
					density === "minimal" ? 0.14 : density === "cinema" ? 0.42 : 0.3;
				bloomPass.strength += (baseBloom - bloomPass.strength) * 0.08;
				cinemaPass.uniforms.uGrain.value =
					density === "minimal" ? 0.004 : density === "cinema" ? 0.02 : 0.012;

				// DMX Cue A: 1.8s warm golden rim swell + conduit sweep on Discovery / Eureka beat
				if (eurekaAge < EUREKA_DURATION) {
					eurekaAge += dt;
					const ek = Math.sin(
						Math.min(1, eurekaAge / EUREKA_DURATION) * Math.PI,
					);
					rim.color.lerpColors(rimBaseColor, rimGoldColor, ek);
					rim.intensity = 0.72 + ek * 1.65;
					masterHead.root.rotation.x =
						Math.sin(Math.min(1, eurekaAge / 1.1) * Math.PI) * 0.14;
					for (const c of conduitRigs) {
						if (c.conn.isGhost) continue;
						c.tubeMat.uniforms.uColor.value.lerpColors(
							c.emissiveColor,
							rimGoldColor,
							ek * 0.85,
						);
						c.tubeMat.uniforms.uPulseIntensity.value = 0.65 + ek * 0.9;
					}
				} else {
					masterHead.root.rotation.x *= 0.9;
					for (const c of conduitRigs) {
						if (c.conn.isGhost) continue;
						c.tubeMat.uniforms.uColor.value.lerp(c.emissiveColor, 0.08);
						c.tubeMat.uniforms.uPulseIntensity.value +=
							(0.58 - c.tubeMat.uniforms.uPulseIntensity.value) * 0.06;
					}
					if (stock === "andor") {
						rim.color.setHex(0xf59e0b);
					} else if (stock === "oblivion") {
						rim.color.setHex(0x93c5fd);
					} else {
						rim.color.setHex(0x9db8ff);
					}
					rim.intensity += (0.72 - rim.intensity) * 0.08;
				}

				// DMX Cue B: Incident Red Alert corner brackets breathe crimson-amber
				if (errorAlert) {
					const pulse = 0.5 + 0.5 * Math.sin(t * 3.8);
					cornerBracketMat.color.lerpColors(cornerCrimson, cornerAmber, pulse);
					cornerBracketMat.opacity = 0.52 + pulse * 0.42;
				} else {
					cornerBracketMat.color.lerp(cornerBaseColor, 0.05);
					cornerBracketMat.opacity += (0.62 - cornerBracketMat.opacity) * 0.05;
				}

				if (stock === "andor") {
					sun.color.setHex(0xffc98b);
					bloomPass.threshold = 0.42;
					cinemaPass.uniforms.uShadowTint.value.setHex(0x162126);
					cinemaPass.uniforms.uHighlightTint.value.setHex(0xffd7a8);
					cinemaPass.uniforms.uGradeMix.value = 0.28;
				} else if (stock === "oblivion") {
					sun.color.setHex(0xffffff);
					bloomPass.threshold = 0.58;
					cinemaPass.uniforms.uShadowTint.value.setHex(0x1e3a5f);
					cinemaPass.uniforms.uHighlightTint.value.setHex(0xf8fcff);
					cinemaPass.uniforms.uGradeMix.value = 0.22;
				} else {
					sun.color.setHex(0xfff8f0);
					bloomPass.threshold = 0.46;
					cinemaPass.uniforms.uShadowTint.value.setHex(0x0b1628);
					cinemaPass.uniforms.uHighlightTint.value.setHex(0xf0f9ff);
					cinemaPass.uniforms.uGradeMix.value = 0.14;
				}

				// Dynamic Emissive Spill Pools (3 low-range tabletop bounce PointLights on hottest active nodes)
				if (density === "minimal" || skyView) {
					for (const bl of bounceLights) bl.intensity *= 0.85;
				} else {
					const hot = [...rigs.values()]
						.filter((r) => !r.isGhost)
						.map((r) => {
							const st = r.node.runtimeState.status;
							let score = 0;
							let hex = 0x38bdf8;
							if (st === "error") {
								score = 100;
								hex = 0xff4a5c;
							} else if (st === "streaming") {
								score = 85;
								hex = 0x2fd38a;
							} else if (
								r.specialKind === "local-llm-provider" &&
								st !== "idle"
							) {
								score = 82;
								hex = 0xa78bfa;
							} else if (
								r.specialKind === "coding-agent" &&
								(st !== "idle" || props.dreamActive)
							) {
								score = 78;
								hex = 0xffb454;
							} else if (st === "tool_calling" || st === "retrieving") {
								score = 72;
								hex = 0x22d3ee;
							} else if (st === "thinking") {
								score = 65;
								hex = 0x38bdf8;
							} else if (r.specialKind === "intel-reader-display") {
								score = 35;
								hex = 0x34d399;
							} else if (r.specialKind === "world-globe") {
								score = 30;
								hex = 0x38bdf8;
							} else if (r.specialKind === "local-llm-provider") {
								score = 26;
								hex = 0xa78bfa;
							}
							return { rig: r, score, hex };
						})
						.filter((h) => h.score > 0)
						.sort((a, b) => b.score - a.score)
						.slice(0, 3);
					for (let bi = 0; bi < bounceLights.length; bi++) {
						const bl = bounceLights[bi];
						const pick = hot[bi];
						if (!pick) {
							bl.intensity *= 0.88;
							continue;
						}
						bounceTargetPos.set(
							pick.rig.holder.position.x,
							0.85,
							pick.rig.holder.position.z,
						);
						bounceTargetCol.setHex(pick.hex);
						bl.position.lerp(bounceTargetPos, 0.08);
						bl.color.lerp(bounceTargetCol, 0.1);
						const targetInt = pick.score >= 65 ? 2.4 : 1.1;
						bl.intensity += (targetInt - bl.intensity) * 0.08;
					}
				}

				// Update 4D Time Machine amber ghost silhouettes when scrubbing history
				const tmList = props.timeMachineNodes ?? null;
				const tmSig = tmList
					? tmList.map((n) => `${n.id}@${n.grid[0]},${n.grid[1]}`).join("|")
					: "";
				if (tmSig !== lastTmSig) {
					lastTmSig = tmSig;
					while (tmGroup.children.length > 0)
						tmGroup.remove(tmGroup.children[0]);
					if (tmList) {
						for (const tn of tmList) {
							const gMesh = new THREE.Mesh(tmGeo, tmMat);
							const gEdge = new THREE.LineSegments(tmEdgeGeo, tmEdgeMat);
							gMesh.add(gEdge);
							gMesh.position.set(
								tn.grid[0] * GRID_STEP,
								0.55,
								tn.grid[1] * GRID_STEP,
							);
							tmGroup.add(gMesh);
						}
					}
				}

				// Pure zero-sum oscillating camera breath (zero cumulative drift!)
				if (!reducedMotion && !camTween && now > userCameraOverrideUntil) {
					const prevT = t - dt;
					const driftX = (Math.sin(t * 0.31) - Math.sin(prevT * 0.31)) * 0.22;
					const driftZ = (Math.cos(t * 0.23) - Math.cos(prevT * 0.23)) * 0.18;
					camera.position.x += driftX;
					camera.position.z += driftZ;
				}

				// Track latest delegation target for spinning polyhedral Data Baton handoff
				if (delegationTargets.length > 0) {
					const dt0 = delegationTargets[0];
					const curSeq = Math.floor(t * 0.5);
					if (
						!lastBatonEvent ||
						Math.hypot(
							lastBatonEvent.to.x - dt0.worldPos.x,
							lastBatonEvent.to.z - dt0.worldPos.z,
						) > 0.2
					) {
						batonSeq++;
						lastBatonEvent = {
							seq: batonSeq,
							from: {
								x: masterHead.root.position.x,
								y: masterHead.root.position.y - 0.6,
								z: masterHead.root.position.z,
							},
							to: { x: dt0.worldPos.x, y: dt0.worldPos.y, z: dt0.worldPos.z },
							color: dt0.color,
						};
					} else if (curSeq === -1) {
						batonSeq++;
					}
				}

				const reelRig = props.reelNodeId
					? rigs.get(props.reelNodeId)
					: undefined;
				const selRig = props.selectedId
					? rigs.get(props.selectedId)
					: undefined;

				// Compute architectural floor sectors only when node/edge topology changes
				let sectorsSig = "";
				for (const r of rigs.values()) {
					if (!r.isGhost) {
						sectorsSig += `${r.node.id}@${r.node.grid[0]},${r.node.grid[1]}|`;
					}
				}
				sectorsSig += "#";
				for (const e of props.connections) {
					if (!e.isGhost) sectorsSig += `${e.fromNode}>${e.toNode}|`;
				}
				if (sectorsSig !== lastSectorsSig) {
					lastSectorsSig = sectorsSig;
					const visitedSec = new Set<string>();
					const nextSectors: typeof cachedSectors = [];
					for (const r of rigs.values()) {
						if (r.isGhost || visitedSec.has(r.node.id)) continue;
						const comp: NodeRig[] = [];
						const q = [r.node.id];
						visitedSec.add(r.node.id);
						while (q.length > 0) {
							const cur = q.shift() as string;
							const cr = rigs.get(cur);
							if (cr) comp.push(cr);
							for (const e of props.connections) {
								if (
									e.fromNode === cur &&
									!visitedSec.has(e.toNode) &&
									rigs.has(e.toNode)
								) {
									visitedSec.add(e.toNode);
									q.push(e.toNode);
								}
								if (
									e.toNode === cur &&
									!visitedSec.has(e.fromNode) &&
									rigs.has(e.fromNode)
								) {
									visitedSec.add(e.fromNode);
									q.push(e.fromNode);
								}
							}
						}
						if (comp.length >= 2) {
							let minX = Infinity,
								maxX = -Infinity,
								minZ = Infinity,
								maxZ = -Infinity;
							for (const cr of comp) {
								minX = Math.min(minX, cr.node.grid[0]);
								maxX = Math.max(maxX, cr.node.grid[0]);
								minZ = Math.min(minZ, cr.node.grid[1]);
								maxZ = Math.max(maxZ, cr.node.grid[1]);
							}
							nextSectors.push({
								id: comp[0].node.id,
								minX,
								maxX,
								minZ,
								maxZ,
								color: nextSectors.length % 2 === 0 ? "#38BDF8" : "#A78BFA",
								count: comp.length,
							});
						}
					}
					cachedSectors = nextSectors;
				}
				const sectors = cachedSectors;
				const heroNodes = [...rigs.values()]
					.filter(
						(r) =>
							!r.isGhost &&
							(r.specialKind === "world-globe" ||
								r.specialKind === "data-store" ||
								r.specialKind === "local-llm-provider" ||
								r.specialKind === "http-source" ||
								r.specialKind === "data-transform"),
					)
					.map((r) => ({
						id: r.node.id,
						specialKind: r.specialKind,
						x: r.holder.position.x,
						y: r.holder.position.y,
						z: r.holder.position.z,
						entityCount: r.node.runtimeState.metrics?.entityCount ?? 0,
						status: r.node.runtimeState.status,
						active:
							r.node.runtimeState.status === "streaming" ||
							r.node.runtimeState.status === "thinking" ||
							r.node.runtimeState.status === "tool_calling",
					}));

				// Adaptive 60fps watchdog + macro DOF bokeh + aerospace pedestal emitter well & blueprint scan
				const frameMs = Math.min(80, Math.max(4, dt * 1000));
				ewmaFrameMs = ewmaFrameMs * 0.95 + frameMs * 0.05;
				if (ewmaFrameMs > 22.5) perfDegraded = true;
				else if (ewmaFrameMs < 17.5) perfDegraded = false;
				tableReflector.visible =
					!perfDegraded && (props.visualDensity ?? "balanced") !== "minimal";

				const camToTarget = camera.position.distanceTo(controls.target);
				const wantDof =
					(props.visualDensity ?? "balanced") !== "minimal" &&
					!perfDegraded &&
					camToTarget < 14.0
						? Math.min(0.65, (14.0 - camToTarget) / 9.5)
						: 0;
				cinemaPass.uniforms.uDofAmount.value +=
					(wantDof - cinemaPass.uniforms.uDofAmount.value) * 0.08;

				// Recessed Master Core Emitter Well counter-rotating iris rings
				emitterWellOuter.rotation.z = t * 0.35;
				emitterWellInner.rotation.z = -t * 0.58;

				// Perimeter light trough hue reflects overall OS health (cyan -> amber gate -> crimson alert)
				const hasPendingGate = (props.approvalGates?.length ?? 0) > 0;
				const troughTargetCol = props.errorAlertActive
					? 0xef4444
					: hasPendingGate
						? 0xf59e0b
						: 0x38bdf8;
				troughMat.color.lerp(new THREE.Color(troughTargetCol), 0.08);
				troughMat.opacity = 0.44 + Math.sin(t * 2.2) * 0.1;

				// Laser-grid Blueprint / Holodeck lighting shift
				const simActive =
					Boolean(props.ghostProposal) ||
					Boolean(props.timeMachineDiff) ||
					Boolean(props.holodeck?.active);
				blueprintScanGrid.visible = simActive;
				if (simActive) {
					bpGridMat.opacity = 0.24 + Math.sin(t * 3.0) * 0.06;
					bpGridMat.color.setHex(props.holodeck?.active ? 0xa78bfa : 0x38bdf8);
				}

				// Live camera-projected stereo panning for speaking Kokoro sub-agent voices
				if (props.speakingNodeId && props.onSpeakingNodePan) {
					const sRig = rigs.get(props.speakingNodeId);
					if (sRig) {
						const proj = sRig.holder.position.clone().project(camera);
						props.onSpeakingNodePan(Math.max(-1, Math.min(1, proj.x)));
					}
				}

				// Smooth in-shader CinemaScope 2.39:1 letterbox + optical focus-rack breath
				const wantLb =
					props.letterboxActive || props.orbitalStandby ? 0.088 : 0.0;
				cinemaPass.uniforms.uLetterbox.value +=
					(wantLb - cinemaPass.uniforms.uLetterbox.value) * 0.08;
				cinemaPass.uniforms.uFocusRack.value = focusRackPulse;
				focusRackPulse = Math.max(0, focusRackPulse * 0.91 - 0.002);

				// Orbital Standby: hypnotic 60s slow orbit beneath the Glass Cathedral Dome
				if (props.orbitalStandby && !reducedMotion && !camTween) {
					const r = 24;
					const ang = t * 0.1;
					camera.position.set(
						Math.cos(ang) * r,
						12.8 + Math.sin(t * 0.18) * 1.4,
						Math.sin(ang) * r,
					);
					controls.target.set(0, 1.1, 0);
					camera.lookAt(0, 1.1, 0);
				}

				// Ghost Rehearsal links behind Warden's Hex-Shield
				const ghostLinks: Array<{
					from: { x: number; y: number; z: number };
					to: { x: number; y: number; z: number };
				}> = [];
				for (const e of allRenderEdges()) {
					if (!e.isGhost) continue;
					const fr = rigs.get(e.fromNode);
					const tr = rigs.get(e.toNode);
					if (fr && tr) {
						ghostLinks.push({
							from: {
								x: fr.holder.position.x,
								y: fr.holder.position.y,
								z: fr.holder.position.z,
							},
							to: {
								x: tr.holder.position.x,
								y: tr.holder.position.y,
								z: tr.holder.position.z,
							},
						});
					}
				}

				if (props.onSpatialAttention && now - lastSpatialEmitAt >= 500) {
					lastSpatialEmitAt = now;
					let hoveredNodeId: string | null = null;
					let hoveredNodeLabel: string | null = null;
					let bestHoverDist = 2.1;
					const centerCandidates: Array<{
						dist: number;
						id: string;
						label: string;
						status: string;
						kind: string;
					}> = [];
					for (const r of rigs.values()) {
						if (r.isGhost) continue;
						if (cursorWorldValid && now - lastCursorMoveAt < 4000) {
							const hd = Math.hypot(
								cursorWorld.x - r.holder.position.x,
								cursorWorld.z - r.holder.position.z,
							);
							if (hd < bestHoverDist) {
								bestHoverDist = hd;
								hoveredNodeId = r.node.id;
								hoveredNodeLabel = r.node.label;
							}
						}
						const cd = Math.hypot(
							controls.target.x - r.holder.position.x,
							controls.target.z - r.holder.position.z,
						);
						centerCandidates.push({
							dist: cd,
							id: r.node.id,
							label: r.node.label,
							status: r.node.runtimeState.status,
							kind: r.node.specialKind ?? r.node.componentId,
						});
					}
					centerCandidates.sort((a, b) => a.dist - b.dist);
					const cameraCenterNodes = centerCandidates
						.slice(0, 3)
						.map(({ id, label, status, kind }) => ({
							id,
							label,
							status,
							kind,
						}));
					const sig = `${hoveredNodeId ?? ""}|${cameraCenterNodes.map((c) => `${c.id}:${c.status}`).join(",")}`;
					if (sig !== lastSpatialSig) {
						lastSpatialSig = sig;
						props.onSpatialAttention({
							hoveredNodeId,
							hoveredNodeLabel,
							cameraCenterNodes,
						});
					}
				}

				extensionRuntime.tickAll(t, dt, {
					mood: headMood,
					filmStock: stock,
					visualDensity: density,
					dreamActive: Boolean(props.dreamActive),
					dawnActive: Boolean(props.dawnActive),
					skyViewActive: skyView,
					timeMachineDiff: props.timeMachineDiff ?? undefined,
					approvalGates: (props.approvalGates ?? [])
						.map((g) => {
							const gr = rigs.get(g.id);
							return gr
								? {
										id: g.id,
										x: gr.holder.position.x,
										y: gr.holder.position.y,
										z: gr.holder.position.z,
										pendingCount: g.pendingCount,
									}
								: null;
						})
						.filter(Boolean),
					collapsedModules: [...rigs.values()]
						.filter((r) => !r.isGhost && r.specialKind === "module-group")
						.map((r) => ({
							id: r.node.id,
							x: r.holder.position.x,
							y: r.holder.position.y,
							z: r.holder.position.z,
							memberCount: r.node.config.moduleMemberIds?.length ?? 2,
						})),
					councilState: props.councilState?.active
						? {
								active: true,
								speakerPos: (() => {
									const sr = props.councilState?.speakerNodeId
										? rigs.get(props.councilState.speakerNodeId)
										: undefined;
									return sr
										? {
												x: sr.holder.position.x,
												y: sr.holder.position.y,
												z: sr.holder.position.z,
											}
										: undefined;
								})(),
								participants: [],
							}
						: undefined,
					lipsRms: lips.rms,
					micLevel: lips.micLevel,
					voiceListening: headListening,
					eclipse: props.eclipse ?? undefined,
					sectors,
					heroNodes,
					pinArcEvent: lastPinArcEvent ?? undefined,
					memories: props.memories ?? [],
					memoryRecall: props.memoryRecall ?? undefined,
					hoveredMemoryStarId: hoveredMemoryStarId(),
					selectedMemoryId: props.selectedMemoryId ?? null,
					ideaShards: props.ideaShards ?? [],
					threads: props.threads ?? [],
					holodeck: props.holodeck ?? undefined,
					epistemicClaims: props.epistemicClaims ?? [],
					patinaNodes: [...rigs.values()]
						.filter((r) => !r.isGhost)
						.map((r) => ({
							id: r.node.id,
							x: r.holder.position.x,
							y: r.holder.position.y,
							z: r.holder.position.z,
							patina: computeNodePatina(r.node, now),
						})),
					onMemoryStars: (stars: typeof latestMemoryStars) => {
						latestMemoryStars = stars;
					},
					artifacts: props.artifacts ?? [],
					ghostLinks,
					masterWorldPos: {
						x: masterHead.root.position.x,
						y: masterHead.root.position.y,
						z: masterHead.root.position.z,
					},
					forgeWorldPos: forgeRig
						? {
								x: forgeRig.holder.position.x,
								y: forgeRig.holder.position.y,
								z: forgeRig.holder.position.z,
							}
						: undefined,
					forgeMission: props.forgeMission ?? undefined,
					hasGhostProposal: Boolean(ghostRig),
					ghostWorldPos: ghostRig
						? {
								x: ghostRig.holder.position.x,
								y: ghostRig.holder.position.y,
								z: ghostRig.holder.position.z,
							}
						: undefined,
					batonEvent: lastBatonEvent ?? undefined,
					reelSnapshotUrl: props.reelSnapshotUrl ?? undefined,
					reelWorldPos: reelRig
						? {
								x: reelRig.holder.position.x,
								y: reelRig.holder.position.y,
								z: reelRig.holder.position.z,
							}
						: undefined,
					g2Active: Boolean(props.g2Active),
					g2FocusWorldPos: selRig
						? {
								x: selRig.holder.position.x,
								y: selRig.holder.position.y,
								z: selRig.holder.position.z,
							}
						: undefined,
				});

				// Visual Density Director's Dial (Minimal · Balanced · Cinema)
				const showMinimalHide = density !== "minimal";
				motesPoints.visible = showMinimalHide;
				radarRingA.visible = showMinimalHide;
				radarRingB.visible = density === "cinema";
				for (const obj of world.children) {
					if (!obj.name.startsWith("ext-")) continue;
					if (obj.name === "ext-observatory-dome") {
						obj.visible = showMinimalHide || Boolean(props.dawnActive);
					} else if (
						obj.name === "ext-memory-sky" ||
						obj.name === "ext-memory-sky-beam"
					) {
						obj.visible = showMinimalHide || skyView;
					} else if (obj.name === "ext-floor-sectors") {
						obj.visible = showMinimalHide;
					} else if (obj.name === "ext-hero-microworlds") {
						obj.visible = showMinimalHide;
					} else if (obj.name === "ext-artifact-monoliths") {
						obj.visible = density === "cinema";
					}
				}

				// Distance-gated close-up Macro Hardware Foley (audible only when camDist < 7.5)
				if (props.onMacroFoley) {
					let closestDist = Infinity;
					let closestKind: string | null = null;
					for (const r of rigs.values()) {
						if (r.isGhost) continue;
						const d = Math.hypot(
							camera.position.x - r.holder.position.x,
							camera.position.y - (r.holder.position.y + 1.1),
							camera.position.z - r.holder.position.z,
						);
						if (d < closestDist) {
							closestDist = d;
							closestKind = r.specialKind ?? r.node.componentId;
						}
					}
					if (closestDist < 7.5 && closestKind && !skyView) {
						const proximity = Math.max(
							0,
							Math.min(1, (7.5 - closestDist) / 3.8),
						);
						props.onMacroFoley(true, closestKind, proximity);
					} else {
						props.onMacroFoley(false, null, 0);
					}
				}

				// Project floating monospace tags beside Memory Sky constellations during Sky View
				if (skyView && latestMemoryStars.length > 0) {
					const mTags: ProjectedMemoryTag[] = latestMemoryStars.map((st) => {
						proj.set(st.x, st.y, st.z).project(camera);
						return {
							id: st.id,
							key: st.key,
							category: st.category,
							x: Math.round(((proj.x + 1) / 2) * width),
							y: Math.round(((1 - proj.y) / 2) * height),
							visible: proj.z > -1 && proj.z < 1,
						};
					});
					const mSig = mTags
						.map((m) => `${m.id}:${m.x},${m.y},${m.visible ? 1 : 0}`)
						.join("|");
					if (mSig !== lastMemoryTagsSig) {
						lastMemoryTagsSig = mSig;
						setMemoryTags(mTags);
					}
				} else if (lastMemoryTagsSig !== "") {
					lastMemoryTagsSig = "";
					setMemoryTags([]);
				}

				// Hold-Alt Ash Thorp Smoked-Glass X-Ray + Chiaroscuro Subgraph Spotlight (dirty-checked!)
				const xray = Boolean(props.xrayActive);
				let spotlightSig = `${props.selectedId ?? ""}|${xray ? 1 : 0}|${rigs.size}|${conduitRigs.length}#`;
				for (const e of props.connections) {
					if (!e.isGhost) spotlightSig += `${e.fromNode}>${e.toNode}|`;
				}
				if (spotlightSig !== lastSpotlightSig) {
					lastSpotlightSig = spotlightSig;
					cachedSpotlightSet = new Set<string>();
					if (props.selectedId) {
						const q = [props.selectedId];
						cachedSpotlightSet.add(props.selectedId);
						while (q.length > 0) {
							const cur = q.shift() as string;
							for (const e of props.connections) {
								if (e.fromNode === cur && !cachedSpotlightSet.has(e.toNode)) {
									cachedSpotlightSet.add(e.toNode);
									q.push(e.toNode);
								}
								if (e.toNode === cur && !cachedSpotlightSet.has(e.fromNode)) {
									cachedSpotlightSet.add(e.fromNode);
									q.push(e.fromNode);
								}
							}
						}
					}
					const hasSpotlight = cachedSpotlightSet.size > 0 && !xray;
					// True chiaroscuro on conduits: dim unrelated cables to uAlpha = 0.22
					for (const c of conduitRigs) {
						if (c.conn.isGhost) continue;
						const cableLit =
							!hasSpotlight ||
							(cachedSpotlightSet.has(c.conn.fromNode) &&
								cachedSpotlightSet.has(c.conn.toNode));
						c.tubeMat.uniforms.uAlpha.value = cableLit ? 0.95 : 0.22;
					}
					for (const rig of rigs.values()) {
						if (rig.isGhost) continue;
						const inFocus =
							!hasSpotlight || cachedSpotlightSet.has(rig.node.id);
						if (rig.holoScreen) {
							rig.holoScreen.group.traverse((o) => {
								if (
									o instanceof THREE.Mesh &&
									o.material instanceof THREE.MeshBasicMaterial
								) {
									o.material.opacity = inFocus ? 0.94 : 0.36;
								}
							});
						}
					}
				}

				// Dirty-check xrayActive material overrides (only traverse when xray changes or new rig mounts)
				const xrayChanged = xray !== lastXrayApplied;
				lastXrayApplied = xray;
				for (const rig of rigs.values()) {
					if (rig.isGhost) continue;
					if (!xrayChanged && rig.model.root.userData._xrayApplied === xray) {
						continue;
					}
					rig.model.root.userData._xrayApplied = xray;
					rig.model.root.traverse((obj) => {
						if (
							obj instanceof THREE.Mesh &&
							obj.material instanceof THREE.MeshStandardMaterial
						) {
							obj.material.wireframe = false;
							if (xray) {
								if (obj.material.userData._origOpacity === undefined) {
									obj.material.userData._origOpacity = obj.material.opacity;
									obj.material.userData._origTransparent =
										obj.material.transparent;
								}
								obj.material.transparent = true;
								obj.material.opacity = 0.24;
							} else if (obj.material.userData._origOpacity !== undefined) {
								obj.material.opacity = obj.material.userData._origOpacity;
								obj.material.transparent =
									obj.material.userData._origTransparent;
								delete obj.material.userData._origOpacity;
								delete obj.material.userData._origTransparent;
							}
						}
					});
				}

				// Voice-coupled downward spotlight + atmospheric horizon breathing
				voiceSpot.intensity =
					0.65 + lips.rms * 2.8 + (headListening ? 0.55 : 0);
				voiceSpot.position.x = masterHead.root.position.x;
				voiceSpot.position.z = masterHead.root.position.z;
				voiceSpot.target.position.set(
					masterHead.root.position.x,
					0,
					masterHead.root.position.z + 1.2,
				);
				voiceSpot.color.setHex(
					headMood === "error"
						? 0xf43f5e
						: headMood === "thinking"
							? 0xa78bfa
							: headListening
								? 0xfbbf24
								: headMood === "delegating"
									? 0x34d399
									: 0x38bdf8,
				);
				targetHorizonColor.copy(baseHorizonColor).lerp(voiceSpot.color, 0.14);
				skyMat.uniforms.uHorizonColor.value.lerp(targetHorizonColor, 0.03);
				if (headMood === "error" && chromaPulse < 0.0018) {
					chromaPulse = 0.0018;
				}
				cinemaPass.uniforms.uTime.value = t;
				cinemaPass.uniforms.uChroma.value = chromaPulse;
				chromaPulse = Math.max(0, chromaPulse * 0.9 - 0.00004);
				for (const c of conduitRigs) {
					c.tubeMat.uniforms.uTime.value = t;
				}

				// Project floating holographic Master OS HUD tag above the head
				masterHead.getHudAnchorWorld(headHudAnchor).project(camera);
				const hudLabelMap: Record<OsHeadMood, string> = {
					idle: "IDLE",
					auto_os: "AUTO-OS",
					listening: "LISTENING",
					speaking: "SPEAKING",
					thinking: "REASONING",
					delegating: "DELEGATING",
					error: "ALERT",
				};
				const nextHud = {
					x: Math.round(((headHudAnchor.x + 1) / 2) * width),
					y: Math.round(((1 - headHudAnchor.y) / 2) * height),
					state: hudLabelMap[headMood],
					mood: headMood,
					visible: headHudAnchor.z > -1 && headHudAnchor.z < 1,
				};
				const hudSig = `${nextHud.x},${nextHud.y},${nextHud.state},${nextHud.visible ? 1 : 0}`;
				if (hudSig !== lastMasterHudSig) {
					lastMasterHudSig = hudSig;
					setMasterHud(nextHud);
				}

				composer.render();

				// Only trigger SolidJS DOM updates when projected pixels or badge metadata actually changed
				const labelsSig = nextLabels
					.map(
						(l) =>
							`${l.id}|${l.name}|${l.status}|${l.subBadge ?? ""}|${l.readerCount}|${l.readerHasGeo ? 1 : 0}|${l.isGhost ? 1 : 0}|${l.visible ? 1 : 0}|${Math.round(l.x)},${Math.round(l.y)}`,
					)
					.join(";");
				if (labelsSig !== lastLabelsSig) {
					lastLabelsSig = labelsSig;
					setLabels(nextLabels);
				}
			} catch (err) {
				console.error("[IsometricGrid] tick frame error:", err);
				renderer.render(scene, camera);
			}
		};

		rafId = requestAnimationFrame(tick);

		onCleanup(() => {
			cancelFlight();
			cancelAnimationFrame(rafId);
			ro.disconnect();
			controls.removeEventListener("start", yieldCameraToUser);
			controls.dispose();
			canvasEl?.removeEventListener("pointermove", onCanvasPointerMove);
			canvasEl?.removeEventListener("pointerdown", onCanvasPointerDown);
			canvasEl?.removeEventListener("pointerup", onCanvasPointerUp);
			canvasEl?.removeEventListener("dblclick", onCanvasDblClick);
			canvasEl?.removeEventListener("wheel", onCanvasWheel);
			document.removeEventListener("pointermove", onDocumentPointerMove);
			document.removeEventListener("pointerup", onDocumentPointerUp);
			document.removeEventListener("pointercancel", onDocumentPointerCancel);
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("blur", onWindowBlur);
			for (const bl of bounceLights) world.remove(bl);
			props.onMacroFoley?.(false, null, 0);
			clearDragWireMesh();
			clearConduits();
			clearTether();
			for (const b of activeBeams) {
				b.tube.geometry.dispose();
				b.orb.geometry.dispose();
				b.mat.dispose();
				b.orbMat.dispose();
			}
			for (const d of activeDelegations) {
				d.tube.geometry.dispose();
				d.orbA.geometry.dispose();
				d.orbB.geometry.dispose();
				d.mat.dispose();
				d.orbMat.dispose();
			}
			for (const c of activeMatCages) {
				c.mat.dispose();
			}
			for (const sw of activeShockwaves) {
				sw.ring.geometry.dispose();
				sw.mat.dispose();
			}
			for (const up of activeUplinks) {
				up.spireMat.dispose();
				for (const r of up.rings) {
					r.mesh.geometry.dispose();
					r.mat.dispose();
				}
			}
			for (const r of rigs.values()) {
				disposeModel(r.model);
				r.holoScreen?.dispose();
				r.haloMat.dispose();
				r.ringMat.dispose();
			}
			floorGeo.dispose();
			floorMat.dispose();
			pedestalGeo.dispose();
			pedestalMat.dispose();
			rimGeo.dispose();
			rimMat.dispose();
			cornerBracketGeo.dispose();
			cornerBracketMat.dispose();
			radarRingAGeo.dispose();
			radarRingAMat.dispose();
			radarRingBGeo.dispose();
			radarRingBMat.dispose();
			motesGeo.dispose();
			motesMat.dispose();
			masterHead.dispose();
			extensionRuntime.disposeAll();
			skyGeo.dispose();
			skyMat.dispose();
			deckTex.map.dispose();
			deckTex.roughnessMap.dispose();
			contactAoTex.dispose();
			contactAoGeo.dispose();
			contactAoMat.dispose();
			reflectorGeo.dispose();
			tableReflector.dispose();
			tmGeo.dispose();
			tmMat.dispose();
			tmEdgeGeo.dispose();
			tmEdgeMat.dispose();
			composer.dispose();
			composerTarget.dispose();
			matCageGeo.dispose();
			arrivalSparkGeo.dispose();
			haloGeo.dispose();
			packetGeo.dispose();
			slotGeo.dispose();
			envTex.dispose();
			pmrem.dispose();
			renderer.dispose();
		});
	});

	const selectedLabel = () =>
		labels().find(
			(l) => l.id === props.selectedId && l.visible && !l.isGhost,
		) ?? null;

	const activeNodeDock = () =>
		!props.placement && !dragWireHud() ? selectedLabel() : null;

	return (
		<div
			class="iso-stage"
			role="application"
			aria-label="Observatory 3D spatial workspace"
			ref={viewportEl}
			data-placing={Boolean(props.placement || props.movingNodeId)}
			onDragOver={(e) => {
				if (props.onDropPayload) {
					e.preventDefault();
				}
			}}
			onDrop={(e) => {
				if (!props.onDropPayload) return;
				e.preventDefault();
				const cell: [number, number] = hoveredCell() ?? [0, 0];
				const files = e.dataTransfer?.files;
				if (files && files.length > 0) {
					props.onDropPayload({ kind: "file", file: files[0], cell });
					return;
				}
				const url =
					e.dataTransfer?.getData("text/uri-list") ||
					e.dataTransfer?.getData("text/plain") ||
					"";
				if (/^https?:\/\//i.test(url.trim())) {
					props.onDropPayload({ kind: "url", url: url.trim(), cell });
				}
			}}
		>
			<Show
				when={!webglFailed()}
				fallback={
					<div class="iso-floating-card" style={{ margin: "24px" }}>
						<Typography.Paragraph>
							WebGL is unavailable in this browser.
						</Typography.Paragraph>
					</div>
				}
			>
				<canvas
					ref={canvasEl}
					class="iso-stage__canvas"
					aria-label="Observatory 3D spatial Agentic OS canvas"
				/>
			</Show>

			{/* Diegetic 3D Projected Overlays */}
			<div class="iso-node-labels">
				{/* Floating 2D node pills hidden for real nodes (replaced by transparent 3D holo screens!).
				    Shown only for ghost blueprint previews. */}
				<Index each={labels()}>
					{(lbl) => (
						<Show when={lbl().visible && lbl().isGhost}>
							<button
								type="button"
								class="iso-node-pill"
								data-selected={props.selectedId === lbl().id}
								data-ghost={lbl().isGhost}
								style={{
									transform: `translate(${Math.round(lbl().x)}px, ${Math.round(lbl().y)}px) translate(-50%, -100%)`,
								}}
								onClick={() => {
									if (!lbl().isGhost) props.onSelect(lbl().id);
								}}
							>
								<Status.Dot level={lbl().status} />
								<span>{lbl().name}</span>
								<Show when={lbl().subBadge}>
									<span class="iso-node-pill__sub">{lbl().subBadge}</span>
								</Show>
							</button>
						</Show>
					)}
				</Index>

				{/* Floating Holographic HUD Tag for Master OS Core */}
				<Show when={masterHud()?.visible}>
					{(() => {
						const h = () => masterHud();
						return (
							<div
								class="master-os-hud"
								data-mood={h()?.mood}
								style={{
									transform: `translate(${h()?.x ?? 0}px, ${h()?.y ?? 0}px) translate(-50%, -100%)`,
								}}
							>
								<span class="master-os-hud__dot" aria-hidden="true" />
								<span class="master-os-hud__name">
									OBSERVATORY OS · MASTER CORE
								</span>
								<span class="master-os-hud__state">{h()?.state}</span>
							</div>
						);
					})()}
				</Show>

				{/* Speech bubble overlay removed — live step/thought text now renders directly inside
				    the acting node's translucent 3D holographic glass screen! */}

				{/* Contextual Selected Node Action Dock (anchored bottom-center so it never floats over the 3D head) */}
				<Show when={activeNodeDock()}>
					{(lbl) => (
						<div
							class="iso-node-dock"
							role="toolbar"
							aria-label="Selected 3D node controls"
						>
							<Show when={lbl().isGlobe}>
								<Control.Button
									variant="primary"
									onClick={() => diveIntoGlobeFn?.(lbl().id)}
									title="Dive seamlessly into full-screen Mapbox GL 3D Globe"
								>
									🌍 Expand
								</Control.Button>
							</Show>
							<Show
								when={
									props.nodes.find((n) => n.id === lbl().id)?.specialKind ===
									"app-portal"
								}
							>
								<Control.Button
									variant="primary"
									onClick={() => props.onOpenAppPortal?.(lbl().id)}
									title="Open interactive sandboxed App Portal"
								>
									⤢ Open Portal
								</Control.Button>
							</Show>
							<Show
								when={
									props.nodes.find((n) => n.id === lbl().id)?.specialKind ===
									"module-group"
								}
							>
								<Control.Button
									variant="primary"
									onClick={() => props.onOpenModule?.(lbl().id)}
									title="Dive into collapsed 3D module sub-graph"
								>
									⊞ Dive In
								</Control.Button>
							</Show>
							<Show when={lbl().isReader && lbl().readerCount > 0}>
								<Control.Button
									variant="ghost"
									onClick={() => props.onStepReader?.(lbl().id, -1)}
									title="Previous story on 3D Holo Reader"
									aria-label="Previous story"
								>
									◀
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => props.onStepReader?.(lbl().id, 1)}
									title="Next story on 3D Holo Reader"
									aria-label="Next story"
								>
									▶
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => props.onReadReaderStory?.(lbl().id)}
									title="Read current 3D Holo Reader story aloud"
								>
									🔊 Read
								</Control.Button>
								<Show when={lbl().readerHasGeo}>
									<Control.Button
										variant="primary"
										onClick={() => props.onFocusReaderGlobe?.(lbl().id)}
										title="Jump to this world event on the 3D World Globe"
									>
										🌍 Pin
									</Control.Button>
								</Show>
							</Show>
							<Control.Button
								variant="ghost"
								onClick={() =>
									props.onOpenPopover?.(lbl().id, "prompt", {
										x: lbl().x,
										y: lbl().y,
									})
								}
								title="Prompt / Interact with this node"
							>
								💬 Prompt
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() =>
									props.onOpenPopover?.(lbl().id, "config", {
										x: lbl().x,
										y: lbl().y,
									})
								}
								title="Configure node, model, ports, or chassis"
							>
								⚙ Config
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => props.onRotateNode?.(lbl().id)}
								title="Rotate plinth 90° (R)"
								aria-label="Rotate node"
							>
								↻
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={props.movingNodeId === lbl().id}
								onClick={() =>
									props.onStartMove?.(
										props.movingNodeId === lbl().id ? null : lbl().id,
									)
								}
								title="Move node to another slot (M)"
								aria-label="Move node"
							>
								✥
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => goToPreset("focus", lbl().id)}
								title="Focus camera (F)"
								aria-label="Focus camera"
							>
								◎
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => props.onDeleteNode?.(lbl().id)}
								title="Remove node (Delete)"
								aria-label="Remove node"
							>
								✕
							</Control.Button>
						</div>
					)}
				</Show>

				{/* 2D port circle overlays removed — physical 3D port collars are raycast directly! */}

				{/* Hovered / Selected 3D Conduit Pill */}
				<Show when={hoveredConduit()}>
					{(c) => (
						<Show when={c().visible}>
							<div
								class="iso-conduit-pill"
								style={{
									transform: `translate(${Math.round(c().x)}px, ${Math.round(c().y)}px) translate(-50%, -100%)`,
								}}
							>
								<Typography.Mono>
									{c().label}
									{(props.edgeCountsById?.[c().id] ?? 0) > 0
										? ` · ${props.edgeCountsById?.[c().id]} recs`
										: ""}
								</Typography.Mono>
								<Show when={props.onInspectWire}>
									<button
										type="button"
										class="iso-conduit-pill__cut"
										title="Inspect live cable wiretap"
										aria-label="Inspect Wire"
										onClick={() => props.onInspectWire?.(c().id)}
									>
										◎
									</button>
								</Show>
								<button
									type="button"
									class="iso-conduit-pill__cut"
									title="Disconnect conduit"
									aria-label="Disconnect conduit"
									onClick={() => {
										props.onDisconnect?.(c().id);
										setSelectedConduitId(null);
									}}
								>
									✕
								</button>
							</div>
						</Show>
					)}
				</Show>

				{/* Floating Interactive Monospace Tags beside Memory Sky Constellations in Sky View */}
				<Show when={props.skyViewActive && memoryTags().length > 0}>
					<Index each={memoryTags()}>
						{(tag) => (
							<Show when={tag().visible}>
								<button
									type="button"
									onClick={() => props.onSelectMemoryStar?.(tag().id)}
									style={{
										position: "absolute",
										left: "0",
										top: "0",
										transform: `translate(${tag().x + 12}px, ${tag().y - 10}px)`,
										"pointer-events": "auto",
										cursor: "pointer",
										"font-family":
											"ui-monospace, SFMono-Regular, Menlo, monospace",
										"font-size": "10px",
										"letter-spacing": "0.1em",
										"text-transform": "uppercase",
										padding: "3px 7px",
										"border-radius": "5px",
										background: "rgba(6, 12, 24, 0.82)",
										border: `1px solid ${
											tag().category === "preference"
												? "rgba(251,191,36,0.55)"
												: tag().category === "watch"
													? "rgba(34,211,238,0.55)"
													: tag().category === "finding"
														? "rgba(52,211,153,0.55)"
														: "rgba(167,139,250,0.55)"
										}`,
										color: "rgba(226, 232, 240, 0.96)",
										"white-space": "nowrap",
									}}
								>
									✦ {tag().category.slice(0, 4)} · {tag().key}
								</button>
							</Show>
						)}
					</Index>
				</Show>

				{/* Live Cursor Badge While Dragging a 3D Wire */}
				<Show when={dragWireHud()}>
					{(hud) => (
						<div
							class="iso-drag-badge"
							data-snapped={hud().snapped}
							data-matched={hud().matched}
							style={{
								transform: `translate(${Math.round(hud().x + 14)}px, ${Math.round(hud().y - 14)}px)`,
							}}
						>
							<Typography.Mono>{hud().label}</Typography.Mono>
						</div>
					)}
				</Show>
			</div>

			{/* Warden Ghost Blueprint In-World Approval Bar */}
			<Show when={props.ghostProposal}>
				{(proposal) => (
					<div class="iso-ghost-approval">
						<div class="iso-ghost-approval__info">
							<Status.Badge level="warn">
								Warden Ghost Blueprint · {proposal().nodes.length} Nodes ·{" "}
								{proposal().edges.length} Links
							</Status.Badge>
							<Typography.Paragraph>{proposal().summary}</Typography.Paragraph>
						</div>
						<div class="os-header-group">
							<Control.Button
								variant="primary"
								onClick={() => props.onApproveGhost?.()}
							>
								✓ Approve & Materialize
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => props.onRejectGhost?.()}
							>
								✕ Reject
							</Control.Button>
						</div>
					</div>
				)}
			</Show>

			{/* Top Center Mode Banner */}
			<Show
				when={
					!props.ghostProposal &&
					(props.placement || props.movingNodeId || props.wiringFrom)
				}
			>
				<div class="iso-mode-banner">
					<Show when={props.placement}>
						{(bp) => (
							<>
								<Status.Badge level="ok">Placing: {bp().label}</Status.Badge>
								<Typography.Mono>
									Click an empty 3D slot · R to rotate (
									{(props.placementTurn ?? 0) * 90}°) · Esc to finish
								</Typography.Mono>
								<Control.Button
									variant="ghost"
									onClick={() => props.onRotatePlacement?.()}
								>
									↻ Rotate
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => props.onCancelPlacement?.()}
								>
									Done
								</Control.Button>
							</>
						)}
					</Show>
					<Show when={!props.placement && props.movingNodeId}>
						<Status.Badge level="busy">Moving Node</Status.Badge>
						<Typography.Mono>
							Click any empty 3D grid slot · Esc to cancel
						</Typography.Mono>
						<Control.Button
							variant="ghost"
							onClick={() => props.onStartMove?.(null)}
						>
							Cancel
						</Control.Button>
					</Show>
					<Show
						when={!props.placement && !props.movingNodeId && props.wiringFrom}
					>
						<Status.Badge level="warn">Click-to-Wire Active</Status.Badge>
						<Typography.Mono>
							Click a target port · Esc to cancel
						</Typography.Mono>
						<Control.Button
							variant="ghost"
							onClick={() => props.onWiringChange?.(null)}
						>
							Cancel
						</Control.Button>
					</Show>
				</div>
			</Show>

			{/* Minimal Bottom-Right Camera Controls */}
			<div class="iso-hud-bottom">
				<fieldset class="ui-segmented" aria-label="3D camera views">
					<Show when={props.onToggleCinemaCam}>
						<Control.Button
							variant="ghost"
							pressed={props.cinemaCam !== false}
							onClick={() => props.onToggleCinemaCam?.()}
							title="Auto-frame acting robots and newly constructed 3D nodes cinematically"
						>
							🎬 Cinema
						</Control.Button>
					</Show>
					<Control.Button
						variant="ghost"
						pressed={cameraMode() === "overview"}
						onClick={() => goToPreset("overview")}
					>
						Overview
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={cameraMode() === "focus"}
						onClick={() => goToPreset("focus")}
					>
						Focus
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={cameraMode() === "top"}
						onClick={() => goToPreset("top")}
					>
						Top
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={cameraMode() === "low"}
						onClick={() => goToPreset("low")}
					>
						Low
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={Boolean(props.skyViewActive) || cameraMode() === "sky"}
						onClick={() => goToPreset(props.skyViewActive ? "overview" : "sky")}
						title="Tilt upward +24° into the Glass Cathedral Dome to browse Memory Constellations"
					>
						✦ Sky View
					</Control.Button>
				</fieldset>
			</div>
		</div>
	);
};
