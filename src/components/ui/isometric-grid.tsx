import { gsap } from "gsap";
import {
	createEffect,
	createSignal,
	onCleanup,
	onMount,
	Show,
} from "solid-js";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
	type ActiveBeam,
	buildRoutedConduitRigs,
	type ConduitRig,
	createShockwaveRing,
	portInWorldGroup,
	spawnConstructionBeamEffects,
	spawnDelegationBeamEffects,
	spawnUplinkEffects,
} from "../../lib/scene/beam-effects";
import { createPostProcessing } from "../../lib/scene/post-processing";
import { createStageEnvironment } from "../../lib/scene/stage-environment";
import { type AgentMotionMood, buildAgentModel } from "../../lib/agent-builder";
import type { LipSyncMetrics } from "../../lib/audio-mixer";
import { ChannelRouter } from "../../lib/edge-router";
import { createExtensionRuntime } from "../../lib/extensions/registry";
import { buildGlobeNodeModel } from "../../lib/globe-node-builder";
import { computeOffAxisFrustum } from "../../lib/head-tracker";
import {
	type ConstructionBeamEvent,
	type DelegationBeamEvent,
	type DirectorBeat,
	type GraphNode,
	RUNTIME_STATUS_LABELS,
	type RuntimeStatus,
	runtimeStatusToLevel,
	SPECIAL_NODES,
	type SpecialNodeKind,
	type UplinkBeamEvent,
} from "../../lib/graph-ir";
import {
	createNodeHoloScreen,
	type NodeHoloScreenHandle,
} from "../../lib/holo-screen-builder";
import {
	applyState,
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
import { IsometricHudOverlay } from "./isometric-hud-overlay";
import { useTheme } from "./theme";
import { Typography } from "./typography";

import {
	buildFreeDragCurve,
	cellKey,
	DIEGETIC_HALO_COLORS,
	type DragWireHud,
	type EdgePulseCommand,
	type EffectCommand,
	GRID_HALF,
	GRID_STEP,
	type IsometricGridProps,
	PLINTH_HALF,
	PORT_Y,
	type PacketCommand,
	type PlacementBlueprint,
	type PortRef,
	portKey,
	type ProjectedConduitMid,
	type ProjectedLabel,
	safePointAt,
	safeTangentAt,
} from "../../lib/isometric-scene-utils";

export {
	GRID_HALF,
	type EdgePulseCommand,
	type EffectCommand,
	type PacketCommand,
	type PlacementBlueprint,
	type PortRef,
};

export const IsometricGrid = (props: IsometricGridProps) => {
	const { mode, contrast } = useTheme();
	const [cameraMode, setCameraMode] = createSignal<
		"overview" | "focus" | "top" | "low" | "sky"
	>("overview");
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

		// Architectural 3D stage environment (skydome, brushed slate deck, reflector,
		// AO, pedestal, perimeter trough, ruler ticks, emitter well, blueprint grid,
		// corner brackets, radar rings, motes, slot grid, ghost reticle, hover outline)
		const stage = createStageEnvironment(scene, world);
		const {
			skyMat,
			baseHorizonColor,
			targetHorizonColor,
			floorMat,
			tableReflector,
			contactAoGeo,
			contactAoMat,
			troughMat,
			emitterWellOuter,
			emitterWellInner,
			blueprintScanGrid,
			bpGridMat,
			cornerBracketMat,
			radarRingA,
			radarRingB,
			motesPoints,
			ghostGroup,
			ghostPlinthMat,
			ghostWireMat,
			hoverCellMesh,
		} = stage;
		let currentGridHalf = stage.getGridHalf();
		let PLATE_SPAN = stage.getPlateSpan();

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
		const post = createPostProcessing(renderer, scene, camera);
		const { composer, bloomPass, cinemaPass } = post;
		let ewmaFrameMs = 16.6;
		let perfDegraded = false;
		let chromaPulse = 0;
		let focusRackPulse = 0;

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

		interface BurstPacket {
			mesh: THREE.Mesh;
			mat: THREE.MeshStandardMaterial;
			conduit: ConduitRig;
			t: number;
			delay: number;
		}

		let channelRouter = new ChannelRouter(currentGridHalf, GRID_STEP);

		const applyControlPlaneSize = (nextHalf: number, animate: boolean) => {
			const res = stage.resizeControlPlane(nextHalf, animate, reducedMotion);
			if (!res) return;
			currentGridHalf = nextHalf;
			PLATE_SPAN = res.plateSpan;
			channelRouter = new ChannelRouter(currentGridHalf, GRID_STEP);
			controls.maxDistance = Math.max(48, PLATE_SPAN * 2.8);
			if (animate && !reducedMotion) {
				gsap.to(masterHead.root.position, {
					y: res.headTargetY,
					z: res.headTargetZ,
					duration: 0.75,
					ease: "power2.out",
				});
			} else {
				masterHead.root.position.set(0, res.headTargetY, res.headTargetZ);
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
		const selectRingGeo = new THREE.RingGeometry(
			PLINTH_HALF * 1.44,
			PLINTH_HALF * 1.54,
			4,
		);
		const troughScratchColor = new THREE.Color();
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
						const ring = new THREE.Mesh(selectRingGeo, ringMat);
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
							let laserCleaned = false;
							const cleanupLaser = () => {
								if (laserCleaned) return;
								laserCleaned = true;
								for (const m of mats) m.clippingPlanes = null;
								holder.remove(laserMesh);
								laserGeo.dispose();
								laserMat.dispose();
							};
							model.ctx.add(() => {
								gsap.to(scanState, {
									y: topY,
									duration: 0.68,
									ease: "power2.out",
									onUpdate: () => {
										clipPlane.constant = scanState.y;
										laserMesh.position.y = scanState.y;
									},
									onComplete: cleanupLaser,
								});
								return cleanupLaser;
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
			activeShockwaves.push(createShockwaveRing(gx, gz, color, beamsGroup));
		};

		const spawnUplinks = (uplinks: UplinkBeamEvent[]) => {
			spawnUplinkEffects(uplinks, seenUplinkIds, rigs, beamsGroup, activeUplinks);
		};

		const spawnBeams = (beams: ConstructionBeamEvent[]) => {
			spawnConstructionBeamEffects(
				beams,
				seenBeamIds,
				rigs,
				beamsGroup,
				activeBeams,
				{
					spawnShockwaveAt,
					spawnMatCageAt,
					aimRobotToward,
				},
			);
		};

		const spawnDelegations = (beams: DelegationBeamEvent[]) => {
			spawnDelegationBeamEffects(
				beams,
				seenDelegationIds,
				rigs,
				beamsGroup,
				activeDelegations,
				{
					spawnShockwaveAt,
					aimRobotToward,
				},
			);
		};

		const clearConduits = () => {
			for (const p of burstPackets) {
				p.mat.dispose();
			}
			burstPackets.length = 0;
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
			conduitRigs = buildRoutedConduitRigs({
				edges: allRenderEdges(),
				rigs,
				channelRouter,
				conduitsGroup,
				packetGeo,
				animateTrace: hasInitialSynced && !reducedMotion,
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
			stage.applyThemePalette(
				mode(),
				contrast() === "high",
				hemi,
				sun,
				[...rigs.values()].map((r) => ({
					isGhost: r.isGhost,
					color: r.model.mats.plinth.color,
				})),
			);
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

		let pendingHoverX = 0;
		let pendingHoverY = 0;
		let pointerHoverDirty = false;

		const runCanvasPointerHover = (clientX: number, clientY: number) => {
			if (canvasEl) {
				const rect = canvasEl.getBoundingClientRect();
				pointer.set(
					((clientX - rect.left) / rect.width) * 2 - 1,
					-((clientY - rect.top) / rect.height) * 2 + 1,
				);
				raycaster.setFromCamera(pointer, camera);
				if (raycaster.ray.intersectPlane(cursorPlane, cursorWorld)) {
					cursorWorldValid = true;
					lastCursorMoveAt = performance.now();
				}
			}
			if (activeDrag) return;
			const cell = cellFromClient(clientX, clientY);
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
				const hitPort = pickPortAt(clientX, clientY);
				const prevPort = props.hoveredPort;
				const portChanged =
					hitPort?.nodeId !== prevPort?.nodeId ||
					hitPort?.dir !== prevPort?.dir ||
					hitPort?.index !== prevPort?.index;
				if (portChanged) props.onHoverPort?.(hitPort);

				const hitReader = hitPort
					? null
					: pickReaderActionAt(clientX, clientY);

				let hitMemScreen = false;
				let hitMemStarId: string | null = null;
				if (!hitPort && !hitReader && canvasEl) {
					const rect = canvasEl.getBoundingClientRect();
					pointer.set(
						((clientX - rect.left) / rect.width) * 2 - 1,
						-((clientY - rect.top) / rect.height) * 2 + 1,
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
						: pickConduitAt(clientX, clientY);
				if (cid !== hoveredConduitId) {
					hoveredConduitId = cid;
					syncHighlights();
				}
			} else {
				hoveredConduitId = null;
			}
		};

		const onCanvasPointerMove = (e: PointerEvent) => {
			pendingHoverX = e.clientX;
			pendingHoverY = e.clientY;
			pointerHoverDirty = true;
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

		// Scratch vectors for non-destructive Head-Coupled Off-Axis Perspective (Fish-Tank VR)
		const offAxisBasePos = new THREE.Vector3();
		const offAxisBaseQuat = new THREE.Quaternion();
		const offAxisRight = new THREE.Vector3();
		const offAxisUp = new THREE.Vector3();
		const offAxisBack = new THREE.Vector3();

		const tick = (now: number) => {
			rafId = requestAnimationFrame(tick);
			const dt = Math.min((now - lastTime) / 1000, 0.05);
			lastTime = now;
			const t = now * 0.001;

			if (!activeDrag && !controls.enabled) {
				controls.enabled = true;
			}
			controls.update();

			// Apply non-destructive Off-Axis Head-Coupled Perspective before raycast & render
			let offAxisApplied = false;
			if (props.headTrackEnabled && props.getHeadPose) {
				const headPose = props.getHeadPose();
				if (headPose?.tracking) {
					offAxisBasePos.copy(camera.position);
					offAxisBaseQuat.copy(camera.quaternion);
					const frustum = computeOffAxisFrustum({
						targetDist: offAxisBasePos.distanceTo(controls.target),
						fovDeg: camera.fov,
						aspect: camera.aspect,
						near: camera.near,
						far: camera.far,
						pose: headPose,
						strength: props.headTrackStrength ?? 1.0,
						glassPlaneRatio: 0.82,
					});
					offAxisRight.set(1, 0, 0).applyQuaternion(offAxisBaseQuat);
					offAxisUp.set(0, 1, 0).applyQuaternion(offAxisBaseQuat);
					offAxisBack.set(0, 0, 1).applyQuaternion(offAxisBaseQuat);
					camera.position
						.copy(offAxisBasePos)
						.addScaledVector(offAxisRight, frustum.ex)
						.addScaledVector(offAxisUp, frustum.ey)
						.addScaledVector(offAxisBack, frustum.ez - frustum.glassDist);
					camera.projectionMatrix.makePerspective(
						frustum.left,
						frustum.right,
						frustum.top,
						frustum.bottom,
						camera.near,
						camera.far,
					);
					camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
					camera.updateMatrixWorld(true);
					offAxisApplied = true;
				}
			}

			if (pointerHoverDirty) {
				pointerHoverDirty = false;
				runCanvasPointerHover(pendingHoverX, pendingHoverY);
			}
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
				troughMat.color.lerp(troughScratchColor.setHex(troughTargetCol), 0.08);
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
					forecasts: props.forecasts ?? [],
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
			} finally {
				if (offAxisApplied) {
					camera.position.copy(offAxisBasePos);
					camera.quaternion.copy(offAxisBaseQuat);
					camera.updateProjectionMatrix();
				}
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
			stage.dispose();
			masterHead.dispose();
			extensionRuntime.disposeAll();
			post.dispose();
			matCageGeo.dispose();
			arrivalSparkGeo.dispose();
			haloGeo.dispose();
			selectRingGeo.dispose();
			dragWireMat.dispose();
			packetGeo.dispose();
			envTex.dispose();
			pmrem.dispose();
			renderer.dispose();
		});
	});

	const selectedLabel = () =>
		labels().find(
			(l) => l.id === props.selectedId && l.visible && !l.isGhost,
		) ?? null;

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

			<IsometricHudOverlay
				gridProps={props}
				labels={labels}
				selectedLabel={selectedLabel}
				hoveredConduit={hoveredConduit}
				dragWireHud={dragWireHud}
				masterHud={masterHud}
				cameraMode={cameraMode}
				goToPreset={goToPreset}
				onDiveIntoGlobe={(id) => diveIntoGlobeFn?.(id)}
				onClearSelectedConduit={() => setSelectedConduitId(null)}
			/>
		</div>
	);
};
