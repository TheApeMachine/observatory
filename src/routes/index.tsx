import { createFileRoute } from "@tanstack/solid-router";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	onMount,
	Show,
} from "solid-js";
import {
	type PublisherHudStatus,
	startGlassesPublisher,
} from "../../glasses/relay/publisher";
import {
	CommandBar,
	Control,
	type EdgePulseCommand,
	type EffectCommand,
	GlobeOverlay,
	IsometricGrid,
	NodeRing3D,
	OsTaskDeck,
	type PacketCommand,
	Page,
	type PlacementBlueprint,
	type PortRef,
	SpatialPopover,
	Status,
	Theme,
	Typography,
} from "../components/ui";
import { AppPortalModal } from "../components/ui/app-portal-modal";
import { FlamegraphDrawer } from "../components/ui/flamegraph-drawer";
import { GlyphEye, GlyphHand, GlyphScreen } from "../components/ui/fui-glyphs";
import { WiretapDrawer } from "../components/ui/wiretap-drawer";
import { ObservatoryAudioMixer } from "../lib/audio-mixer";
import { computeTidyBoardLayout } from "../lib/auto-layout";
import {
	adaptCadenceFromSignal,
	defaultPilotErgonomics,
	formatErgonomicsForBrain,
	recordPilotFriction,
} from "../lib/ergonomics";
import {
	armGlassesVoice,
	cancelGlassesVoice,
	glassesRelayUrl,
	pushGlassesHudStatus,
	waitForGlassesTranscript,
} from "../lib/glasses-voice";
import type {
	CodingMissionSummary,
	GitRollbackPoint,
	ManagedMcpToolInfo,
	McpToolDescriptor,
} from "../lib/graph-ir";
import {
	buildForecastHolodeck,
	clampProbability,
	computeCalibrationStats,
	deriveForecastEpistemicClaims,
	detectSignificantShift,
	evaluateForecastTripwiresAndOracles,
	findDueForecasts,
	formatG2ForecastGlint,
	renderForecastLedgerHtml,
} from "../lib/forecast-engine";
import {
	type AgentChatMessage,
	type AgentSpeechBubble,
	type CognitiveLens,
	type ConstructionBeamEvent,
	type CuriosityThread,
	type DelegationBeamEvent,
	type DirectorBeat,
	type EpistemicClaim,
	type ExecutionLatencySpan,
	type ForecastHypothesis,
	type GeoAlert,
	type GeoEntity,
	type GhostProposal,
	type GraphEdge,
	type GraphNode,
	type HolodeckSimulation,
	type HolographicPlate,
	type HttpSinkDeliveryRecord,
	type IdeaShard,
	isPipelinePrimitiveKind,
	type NodeConfig,
	type NodeOutputSnapshot,
	type OsIncident,
	type OsMemoryEntry,
	type OsRuntimeErrorRecord,
	type OsTask,
	type PendingApprovalItem,
	type PilotErgonomicsProfile,
	REGION_PRESETS,
	type RuntimeStatus,
	SPECIAL_NODES,
	type SpatialAttentionContext,
	shortModelName,
	type TimeMachineCheckpoint,
	type UplinkBeamEvent,
	type VoiceSettings,
	type WorldIntelItem,
} from "../lib/graph-ir";
import { TabletopGestureController } from "../lib/hand-gestures";
import { classifyUtteranceIntent } from "../lib/intent-classifier";
import {
	createCuriosityThread,
	inferMemoryTags,
	matchCuriosityThreads,
	pickPriorityThreadForIdle,
	retrieveHybridMemories,
} from "../lib/memory-graph";
import { protocols, sharedProtocols } from "../lib/mockup-catalog";
import {
	collapseNodesToModule,
	unpackModuleNodesAndEdges,
} from "../lib/module-graph";
import {
	pickNextAutoHealIncident,
	reconcileOsDiagnostics,
} from "../lib/os-diagnostics";
import {
	type AgentDirectiveResult,
	createStarterEdges,
	createStarterNodes,
	deriveAlertsFromEntities,
	executeAgentDirective,
	findSmartGridCell,
	getNodePorts,
	LiveGeoStreamManager,
	resolveConnectedMcpNodes,
	resolveConnectedProvider,
} from "../lib/os-runtime";
import {
	clearPersistedWorkspace,
	exportWorkspaceJson,
	loadPersistedWorkspace,
	type PersistedOsWorkspace,
	parseImportedWorkspace,
	sanitizePersistedWorkspace,
	savePersistedWorkspace,
} from "../lib/os-storage";
import {
	computeNodePatina,
	findArchiveEligibleNodes,
	nodeToArchiveMemory,
} from "../lib/patina";
import { GraphPipelineEngine } from "../lib/pipeline-engine";
import { runAudioOutputSinks, runHttpOutputSinks } from "../lib/pipeline-sinks";
import {
	createInitialSalience,
	formatSalienceForBrain,
	noteTransitionMoment,
	shouldNudgeForForecastShift,
	shouldTakeInitiative,
	stepSalience,
} from "../lib/salience-engine";
import { ObservatorySoundEngine } from "../lib/sound-engine";
import {
	createIdleArchitectDirective,
	createOsTask,
	createSelfHealDirective,
	createTaskFromSpec,
	deriveTaskTitle,
	hasOpenUserGoals,
	pickAgentForTask,
	selectNextQueuedTask,
	selectNextQueuedTasks,
} from "../lib/task-scheduler";
import {
	appendCheckpoint,
	checkpointToGhostProposal,
	computeTimeMachineDiff,
	createCheckpoint,
} from "../lib/time-machine";
import {
	captureScreenGlance,
	captureWebcamFrame,
	type RoomLightingScene,
	triggerRoomLightingBridge,
} from "../lib/vision-glance";
import {
	isVoiceInputSupported,
	ObservatoryVoiceEngine,
} from "../lib/voice-engine";
import {
	buildBlueprintFromPattern,
	extractWorkflowBlueprint,
	instantiateBlueprint,
	instantiateBlueprintSmart,
	parseWorkflowBlueprint,
} from "../lib/workflow-blueprint";
import {
	mountMarkdownVaultFn,
	scanLocalGitReposFn,
} from "../server/gravity-bridge";
import {
	analyzeVisionImageFn,
	computeEmbeddingFn,
	type DiscoveredProvider,
	discoverLocalProviders,
	executeHttpSinkNode,
	executeHttpSourceNode,
	executeLlmTransformNode,
	loadOsState,
	runLlmAgentTurn,
	saveOsState,
	synthesizeOpenAiSpeech,
} from "../server/runtime-bridge";
import {
	CodingBridge,
	type DreamJournalEntry,
	type DreamStatus,
} from "../services/codingBridge";
import { type SidecarMode, VoiceBridge } from "../services/voiceBridge";

export const Route = createFileRoute("/")({ component: ObservatoryHome });

/** localStorage read that survives SSR (Node exposes a throwing getter). */
function readStoredMicSource(): "device" | "glasses" {
	try {
		if (
			typeof window !== "undefined" &&
			typeof window.localStorage !== "undefined"
		) {
			const v = window.localStorage.getItem("ovg-mic-source");
			if (v === "device" || v === "glasses") return v;
		}
	} catch {
		// SSR / private mode — default applies
	}
	return "device";
}

function ObservatoryHome() {
	// Unified live Graph IR state
	const [nodes, setNodes] = createSignal<GraphNode[]>(createStarterNodes());
	const [edges, setEdges] = createSignal<GraphEdge[]>(createStarterEdges());
	const [ghostProposal, setGhostProposal] = createSignal<GhostProposal | null>(
		null,
	);
	const [runtimeRunning, setRuntimeRunning] = createSignal(true);
	const [governanceMode, setGovernanceMode] = createSignal<
		"autonomous" | "approval"
	>("autonomous");
	const [allowDemoFallback, setAllowDemoFallback] = createSignal(true);
	const [discoveredProviders, setDiscoveredProviders] = createSignal<
		DiscoveredProvider[]
	>([]);
	const [liveModelOnline, setLiveModelOnline] = createSignal(false);

	// Persistent multi-turn agent conversation + Responses API tool execution traces
	const [chatByNode, setChatByNode] = createSignal<
		Record<string, AgentChatMessage[]>
	>({});

	// Live geospatial stream stores
	const [entitiesBySource, setEntitiesBySource] = createSignal<
		Record<string, GeoEntity[]>
	>({});
	const [alertsByGlobe, setAlertsByGlobe] = createSignal<
		Record<string, GeoAlert[]>
	>({});
	const [agentAlerts, setAgentAlerts] = createSignal<GeoAlert[]>([]);

	// Spatial UI overlays (zero persistent 2D sidebars!)
	const [selectedId, setSelectedId] = createSignal<string | null>("architect");
	const [ringOpen, setRingOpen] = createSignal(false);
	const [commsFocusSeq, setCommsFocusSeq] = createSignal(0);
	const [taskDeckOpen, setTaskDeckOpen] = createSignal(false);
	const [taskDeckTab, setTaskDeckTab] = createSignal<
		"tasks" | "intel" | "health" | "os"
	>("tasks");
	const [expandedGlobeId, setExpandedGlobeId] = createSignal<string | null>(
		null,
	);

	// OS Priority Task Scheduler, Autonomous Idle Mind, Kernel Diagnostics & Persistent Memory
	const [tasks, setTasks] = createSignal<OsTask[]>([]);
	const [incidents, setIncidents] = createSignal<OsIncident[]>([]);
	// Glasses integration: push workspace snapshots to the G2 relay so the
	// Even G2 plugin / dashboard widget can show live state. Silent no-op
	// when the relay (glasses/relay/server.mjs) isn't running.
	onMount(() => {
		const stopPub = startGlassesPublisher(() => {
			const nodeItemCounts: Record<string, number> = {};
			for (const snap of pipelineSnapshots()) {
				nodeItemCounts[snap.nodeId] = snap.itemCount;
			}
			const gp = ghostProposal();
			const firstGate = pendingApprovals()[0];
			const pendingApp = gp
				? {
						id: `ghost::${gp.id}`,
						sourceKind: "ghost-proposal" as const,
						title: gp.summary.slice(0, 64),
						summary: `${gp.nodes.length} nodes · ${gp.edges.length} links`,
						nodeLabel: gp.proposerLabel,
					}
				: firstGate
					? {
							id: firstGate.id,
							sourceKind: "approval-gate" as const,
							title: firstGate.title,
							summary: firstGate.summary,
							nodeLabel: firstGate.nodeLabel,
						}
					: null;
			return {
				nodes: nodes(),
				edges: edges(),
				tasks: tasks(),
				incidents: incidents(),
				intel: intelFeed().slice(0, 8),
				edgeCounts: pipelineEdgeCounts(),
				nodeItemCounts,
				governance: governanceMode(),
				hudStatus: g2HudStatus(),
				pendingApproval: pendingApp,
				voxCaption: {
					user: interimTranscript() || speechBubble()?.headline || "",
					reply: speechBubble()?.body || "",
					level: listening() ? 0.65 : anyVoiceSpeaking() ? 0.85 : 0.14,
				},
				forecastGlint: formatG2ForecastGlint(forecasts()),
			};
		});
		// Poll one-shot commands sent from the Even G2 glasses or companion UI.
		const cmdTimer = window.setInterval(async () => {
			try {
				const res = await fetch(`${glassesRelayUrl()}/api/glasses/command`, {
					headers: { accept: "application/json" },
				});
				if (!res.ok) return;
				const body = (await res.json()) as {
					command?: {
						action?: string;
						text?: string;
						nodeId?: string;
						id?: string;
						slot?: number;
					} | null;
				};
				const cmd = body.command;
				if (!cmd?.action) return;
				if (cmd.action === "approve_pending") {
					if (cmd.id?.startsWith("ghost::") || ghostProposal()) {
						approveGhost();
						logWhisper("Glasses approved Warden Ghost Blueprint.");
					} else if (cmd.id?.includes("::")) {
						const [gateId, itemId] = cmd.id.split("::");
						pipelineEngine.approveGate(gateId, itemId);
						void runPipelinePass();
						logWhisper("Glasses approved pending Approval Gate packet.");
					}
				} else if (cmd.action === "reject_pending") {
					if (cmd.id?.startsWith("ghost::") || ghostProposal()) {
						setGhostProposal(null);
						logWhisper("Glasses rejected Warden Ghost Blueprint.");
					} else if (cmd.id?.includes("::")) {
						const [gateId, itemId] = cmd.id.split("::");
						pipelineEngine.rejectGate(gateId, itemId);
						void runPipelinePass();
						logWhisper("Glasses rejected pending Approval Gate packet.");
					}
				} else if (cmd.action === "cam_slot" && cmd.slot) {
					const s = Math.max(1, Math.min(4, Number(cmd.slot))) as 1 | 2 | 3 | 4;
					triggerCamSlot(s, false);
					logWhisper(`Glasses switched to CAM 0${s}.`);
				} else if (cmd.action === "toggle_sky_view") {
					setSkyViewActive((v) => !v);
					logWhisper("Glasses toggled Memory Sky View.");
				} else if (cmd.action === "run_directive" && cmd.text?.trim()) {
					enqueueUserGoal(cmd.text.trim(), { fromVoice: false });
				} else if (cmd.action === "poll_all") {
					const httpIds = nodes()
						.filter((n) => !n.isGhost && n.specialKind === "http-source")
						.map((n) => n.id);
					void runPipelinePass(httpIds);
					logWhisper("Glasses requested immediate poll of all HTTP pipelines.");
				} else if (cmd.action === "focus_node" && cmd.nodeId) {
					const target = nodes().find((n) => n.id === cmd.nodeId);
					if (target) {
						setSelectedId(target.id);
						setPopover({
							nodeId: target.id,
							mode: "config",
							anchor: { x: 260, y: 150 },
						});
						logWhisper(`Glasses focused node: ${target.label}`);
					}
				} else if (cmd.action === "fire_node" && cmd.nodeId) {
					const target = nodes().find((n) => !n.isGhost && n.id === cmd.nodeId);
					if (target) {
						if (target.specialKind === "audio-output") {
							processAudioOutputSinks(
								nodes(),
								pipelineRecordsByAudioOutput(),
								target.id,
							);
						} else if (target.specialKind === "http-sink") {
							void processHttpSinks(
								nodes(),
								pipelineRecordsByHttpSink(),
								target.id,
							);
						} else {
							void runPipelinePass(target.id);
						}
						logWhisper(`Glasses triggered node: ${target.label}`);
					}
				}
			} catch {
				// Relay offline — silent no-op.
			}
		}, 2000);
		onCleanup(() => {
			stopPub();
			window.clearInterval(cmdTimer);
		});
	});
	const [runtimeErrors, setRuntimeErrors] = createSignal<
		OsRuntimeErrorRecord[]
	>([]);
	const [autoHealEnabled, setAutoHealEnabled] = createSignal(true);
	const [pipelineRecordsByNode, setPipelineRecordsByNode] = createSignal<
		Record<string, WorldIntelItem[]>
	>({});
	const [pipelineRecordsByReader, setPipelineRecordsByReader] = createSignal<
		Record<string, WorldIntelItem[]>
	>({});
	const [pipelineRecordsByAudioOutput, setPipelineRecordsByAudioOutput] =
		createSignal<Record<string, WorldIntelItem[]>>({});
	const [pipelineRecordsByHttpSink, setPipelineRecordsByHttpSink] =
		createSignal<Record<string, WorldIntelItem[]>>({});
	const [pipelineEdgeCounts, setPipelineEdgeCounts] = createSignal<
		Record<string, number>
	>({});
	const [sinkDeliveriesByNode, setSinkDeliveriesByNode] = createSignal<
		Record<string, HttpSinkDeliveryRecord[]>
	>({});
	const announcedAudioKeys = new Map<string, Set<string>>();
	const lastAudioSpeakAt = new Map<string, number>();
	// Proactive Master OS voice narrator (graph changes, new live intel, heals/alerts)
	const narratedIntelKeys = new Set<string>();
	let narratorSeeded = false;
	let lastOsNarrationAt = 0;
	let lastIntelNarrationAt = 0;
	const dispatchedSinkKeys = new Map<string, Set<string>>();
	const lastSinkDispatchAt = new Map<string, number>();
	const sinkFailureStreaks = new Map<string, number>();
	const [pipelineGeoEntitiesByGlobe, setPipelineGeoEntitiesByGlobe] =
		createSignal<Record<string, GeoEntity[]>>({});
	const [pipelineGeoAlertsByGlobe, setPipelineGeoAlertsByGlobe] = createSignal<
		Record<string, GeoAlert[]>
	>({});
	const [pipelineSnapshots, setPipelineSnapshots] = createSignal<
		NodeOutputSnapshot[]
	>([]);
	const [manualIntel, setManualIntel] = createSignal<WorldIntelItem[]>([]);
	const [memories, setMemories] = createSignal<OsMemoryEntry[]>([]);
	const [schedulerBusy, setSchedulerBusy] = createSignal(false);
	const [idleEnabled, setIdleEnabled] = createSignal(true);
	const [idleIntervalSec, setIdleIntervalSec] = createSignal(45);
	const [idleCountdown, setIdleCountdown] = createSignal(22);
	const [announceIdle, setAnnounceIdle] = createSignal(false);
	const [ambientIntelDismissed, setAmbientIntelDismissed] = createSignal(false);
	const [ambientIntelIdx, setAmbientIntelIdx] = createSignal(0);

	// Bidirectional Voice, Spatial Soundscape & Persistence State
	const [voiceSupported, setVoiceSupported] = createSignal(false);
	const [listening, setListening] = createSignal(false);
	const [micLevel, setMicLevel] = createSignal(0);
	const [interimTranscript, setInterimTranscript] = createSignal("");
	const [voiceReplyEnabled, setVoiceReplyEnabled] = createSignal(true);
	const [conversationMode, setConversationMode] = createSignal(false);
	// Voice input source: "device" = Web Speech API on this machine's mic,
	// "glasses" = Even G2 mic streamed to the relay (glasses/relay/server.mjs)
	// and transcribed there (whisper.cpp / OpenAI-compatible STT).
	const [micSource, setMicSource] = createSignal<"device" | "glasses">(
		readStoredMicSource(),
	);
	createEffect(() => {
		try {
			if (
				typeof window !== "undefined" &&
				typeof window.localStorage !== "undefined"
			)
				window.localStorage.setItem("ovg-mic-source", micSource());
		} catch {
			// SSR / private mode — persistence is best-effort
		}
	});
	const [speakingNodeId, setSpeakingNodeId] = createSignal<string | null>(null);
	const [duplexSpeaking, setDuplexSpeaking] = createSignal(false);
	const [codingMissions, setCodingMissions] = createSignal<
		CodingMissionSummary[]
	>([]);
	const [managedMcpTools, setManagedMcpTools] = createSignal<
		ManagedMcpToolInfo[]
	>([]);
	const [rollbackPoints, setRollbackPoints] = createSignal<GitRollbackPoint[]>(
		[],
	);
	const [dreamStatus, setDreamStatus] = createSignal<DreamStatus | null>(null);
	const [dreamJournal, setDreamJournal] = createSignal<DreamJournalEntry[]>([]);
	const [headerMenuOpen, setHeaderMenuOpen] = createSignal(false);
	const [ambientBedEnabled, setAmbientBedEnabled] = createSignal(false);
	const [cinemaQuiet, setCinemaQuiet] = createSignal(false);
	const [xrayActive, setXrayActive] = createSignal(false);
	const [morningReelActive, setMorningReelActive] = createSignal(false);
	const [rewindSeq, setRewindSeq] = createSignal(0);
	const [galleryTriggerSeq, setGalleryTriggerSeq] = createSignal(0);
	const [filmStock, setFilmStock] = createSignal<
		"observatory" | "andor" | "oblivion"
	>("observatory");
	const [reelCaption, setReelCaption] = createSignal("");
	const [reelSnapshotUrl, setReelSnapshotUrl] = createSignal<string | null>(
		null,
	);
	const [reelNodeId, setReelNodeId] = createSignal<string | null>(null);
	const [globeWarpFlash, setGlobeWarpFlash] = createSignal(false);
	const [timeMachineOpen, setTimeMachineOpen] = createSignal(false);
	const [timeMachineIdx, setTimeMachineIdx] = createSignal(-1);
	const [eclipseSession, setEclipseSession] = createSignal<{
		startedAt: number;
		durationMs: number;
	} | null>(null);
	let eclipseTimer: number | undefined;
	const [pinArcSeq, setPinArcSeq] = createSignal(0);
	const [pinArcFromId, setPinArcFromId] = createSignal<string | null>(null);
	const [tourFlowSeq, setTourFlowSeq] = createSignal(0);
	const [capturingReel, setCapturingReel] = createSignal(false);
	const [orbitalStandby, setOrbitalStandby] = createSignal(false);
	const [visualDensity, setVisualDensityState] = createSignal<
		"minimal" | "balanced" | "cinema"
	>("balanced");
	const setVisualDensity = (d: "minimal" | "balanced" | "cinema") => {
		setVisualDensityState(d);
		try {
			window.localStorage.setItem("observatory.visualDensity.v1", d);
		} catch {
			// ignore storage errors
		}
	};
	const [skyViewActive, setSkyViewActive] = createSignal(false);
	const [memoryRecall, setMemoryRecall] = createSignal<{
		seq: number;
		memoryId?: string;
		key?: string;
	} | null>(null);
	let memoryRecallSeq = 0;
	const triggerMemoryRecall = (memoryId?: string, key?: string) => {
		memoryRecallSeq++;
		setMemoryRecall({ seq: memoryRecallSeq, memoryId, key });
	};
	const [eurekaCueSeq, setEurekaCueSeq] = createSignal(0);
	const triggerEurekaCue = () => setEurekaCueSeq((n) => n + 1);
	const [dawnActive, setDawnActive] = createSignal(false);
	const [dawnReelOffer, setDawnReelOffer] = createSignal(false);
	let dreamRanThisSession = false;
	let dawnTimer: number | undefined;
	const [camCommand, setCamCommand] = createSignal<{
		seq: number;
		slot: 1 | 2 | 3 | 4;
		hardCut: boolean;
		save?: boolean;
	} | null>(null);
	let camCmdSeq = 0;
	const triggerCamSlot = (
		slot: 1 | 2 | 3 | 4,
		hardCut = false,
		save = false,
	) => {
		camCmdSeq++;
		setCamCommand({ seq: camCmdSeq, slot, hardCut, save });
	};
	const [camSlateText, setCamSlateText] = createSignal("");
	const [camSlateFlash, setCamSlateFlash] = createSignal(false);
	let slateTimer: number | undefined;
	const flashCamSlate = (label: string, hardCut = false) => {
		setCamSlateText(label);
		if (hardCut) {
			soundEngine.playShutter();
			setCamSlateFlash(true);
			window.setTimeout(() => setCamSlateFlash(false), 120);
		}
		if (slateTimer) window.clearTimeout(slateTimer);
		slateTimer = window.setTimeout(() => setCamSlateText(""), 1450);
	};
	const openErrorIncidents = createMemo(() =>
		incidents().filter(
			(i) =>
				i.status !== "resolved" &&
				i.status !== "suppressed" &&
				i.severity === "error",
		),
	);
	const errorAlertActive = createMemo(
		() =>
			openErrorIncidents().length > 0 ||
			nodes().some((n) => !n.isGhost && n.runtimeState.status === "error"),
	);
	let prevErrorAlertState = false;
	createEffect(() => {
		const active = errorAlertActive();
		if (active && !prevErrorAlertState) {
			soundEngine.playSonarAlert();
		} else if (!active && prevErrorAlertState) {
			soundEngine.playResolveChord();
		}
		prevErrorAlertState = active;
	});
	// Pillars 1-9 new interactive state
	const [wiretapEdgeId, setWiretapEdgeId] = createSignal<string | null>(null);
	const [openPortalNodeId, setOpenPortalNodeId] = createSignal<string | null>(
		null,
	);
	const [sculptingPortal, setSculptingPortal] = createSignal(false);
	const [ideaShards, setIdeaShards] = createSignal<IdeaShard[]>([]);
	const [threads, setThreads] = createSignal<CuriosityThread[]>([]);
	const [plates, setPlates] = createSignal<HolographicPlate[]>([]);
	const [activePlateId, setActivePlateId] =
		createSignal<string>("plate-command");
	const [spatialAttention, setSpatialAttention] = createSignal<{
		hoveredNodeId: string | null;
		hoveredNodeLabel: string | null;
		cameraCenterNodes: Array<{
			id: string;
			label: string;
			status: string;
			kind: string;
		}>;
	}>({ hoveredNodeId: null, hoveredNodeLabel: null, cameraCenterNodes: [] });
	const [recentlyTouchedIds, setRecentlyTouchedIds] = createSignal<string[]>(
		[],
	);
	const [deskRevealItems, setDeskRevealItems] = createSignal<
		Array<{ id: string; kind: string; title: string; at: number }>
	>([]);
	const [holodeck, setHolodeck] = createSignal<HolodeckSimulation | null>(null);
	const [epistemicClaims, setEpistemicClaims] = createSignal<EpistemicClaim[]>(
		[],
	);
	const [forecasts, setForecasts] = createSignal<ForecastHypothesis[]>([]);
	const [cognitiveLens, setCognitiveLens] =
		createSignal<CognitiveLens>("default");
	const [ergonomics, setErgonomics] = createSignal<PilotErgonomicsProfile>(
		defaultPilotErgonomics(),
	);
	const [roomBridgeUrl, setRoomBridgeUrl] = createSignal<string>("");
	const [handGesturesActive, setHandGesturesActive] = createSignal(false);
	const [zeroChromeMode, setZeroChromeMode] = createSignal(false);
	const [salience, setSalience] = createSignal(createInitialSalience());
	const [portalRecordsById, setPortalRecordsById] = createSignal<
		Record<string, WorldIntelItem[]>
	>({});
	const [selectedMemoryId, setSelectedMemoryId] = createSignal<string | null>(
		null,
	);
	const [flamegraphOpen, setFlamegraphOpen] = createSignal(false);
	const [highlightedNodeId, setHighlightedNodeId] = createSignal<string | null>(
		null,
	);
	const [voiceCascadeSpans, setVoiceCascadeSpans] = createSignal<
		ExecutionLatencySpan[]
	>([]);
	const [activeModuleId, setActiveModuleId] = createSignal<string | null>(null);
	const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
	const toggleMultiSelect = (nid: string) => {
		setSelectedIds((prev) =>
			prev.includes(nid) ? prev.filter((x) => x !== nid) : [...prev, nid],
		);
	};
	const visibleBoardNodes = createMemo<GraphNode[]>(() => {
		const modId = activeModuleId();
		if (!modId) return nodes();
		const mod = nodes().find((n) => n.id === modId);
		return mod?.config.moduleInternalNodes ?? [];
	});
	const visibleBoardEdges = createMemo<GraphEdge[]>(() => {
		const modId = activeModuleId();
		if (!modId) return edges();
		const mod = nodes().find((n) => n.id === modId);
		return mod?.config.moduleInternalEdges ?? [];
	});
	const handleCollapseToModule = (memberIdsArg?: string[]) => {
		const ids = memberIdsArg ?? selectedIds();
		const collapsed = collapseNodesToModule(nodes(), edges(), ids);
		if (!collapsed) {
			logWhisper("Shift+Click 2 or more nodes to collapse into a 3D Module.");
			return;
		}
		recordCheckpoint(
			`Before Collapse Module (${collapsed.innerCount}N)`,
			"module",
		);
		setNodes(collapsed.nextNodes);
		setEdges(collapsed.nextEdges);
		setSelectedIds([]);
		setSelectedId(collapsed.modNode.id);
		logWhisper(
			`⊞ Collapsed ${collapsed.innerCount} nodes into composite 3D Module.`,
		);
	};
	const handleUnpackModule = (modId: string) => {
		const unpacked = unpackModuleNodesAndEdges(nodes(), edges(), modId);
		if (!unpacked) return;
		recordCheckpoint(`Before Unpack ${unpacked.modNode.label}`, "module");
		setNodes(unpacked.restoredNodes);
		setEdges(unpacked.restoredEdges);
		setActiveModuleId(null);
		setPopover(null);
		logWhisper(
			`⊟ Unpacked ${unpacked.modNode.label} (${unpacked.innerCount} nodes restored).`,
		);
	};
	const handlePromoteArtifact = (artifactId: string, title: string) => {
		const existing = nodes().find(
			(n) =>
				!n.isGhost &&
				n.specialKind === "app-portal" &&
				n.config.portalArtifactId === artifactId,
		);
		if (existing) {
			setOpenPortalNodeId(existing.id);
			return;
		}
		const portalId = `portal-${artifactId.slice(0, 12)}`;
		const portalNode: GraphNode = {
			id: portalId,
			componentId: SPECIAL_NODES["app-portal"].fallbackComponentId,
			specialKind: "app-portal",
			label: title.slice(0, 26),
			category: "Composable Pipelines",
			grid: findSmartGridCell(nodes()),
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Forge", lng: 0, lat: 0 },
			config: {
				portalArtifactId: artifactId,
				portalTitle: title,
				portalMode: "dashboard",
			},
			runtimeState: { status: "idle", metrics: {} },
		};
		commitMutation([portalNode], [], [], [], [], "forge-artifact");
		setOpenPortalNodeId(portalId);
		logWhisper(`⤢ Promoted Forge artifact "${title}" to live App Portal.`);
	};
	const handleReplayMission = (task: OsTask) => {
		const evs = task.replayEvents ?? [];
		if (evs.length === 0) return;
		logWhisper(
			`▶ Replaying "${task.title}" (${evs.length} events @ 2× speed)…`,
		);
		const baseAt = evs[0].at;
		for (const ev of evs) {
			const delay = Math.max(
				0,
				Math.min(6000, Math.round((ev.at - baseAt) / 2)),
			);
			window.setTimeout(() => {
				if (ev.kind === "pulse" && ev.edgeId) {
					pulseEdge(ev.edgeId);
				} else if (ev.kind === "beam" && ev.fromId) {
					const fromId = ev.fromId;
					setConstructionBeams((prev) => [
						...prev.slice(-10),
						{
							id: `rpl-b-${Date.now()}-${Math.random()}`,
							fromNodeId: fromId,
							targetGrid: [0, 0],
							color: ev.color ?? "#38BDF8",
							createdAt: Date.now(),
						},
					]);
				} else if (ev.kind === "delegate" && ev.fromId && ev.toId) {
					const fromId = ev.fromId;
					const toId = ev.toId;
					setDelegationBeams((prev) => [
						...prev.slice(-10),
						{
							id: `rpl-d-${Date.now()}-${Math.random()}`,
							fromNodeId: fromId,
							toNodeId: toId,
							label: ev.label ?? "Replay",
							createdAt: Date.now(),
						},
					]);
				}
			}, delay);
		}
	};
	const [timeMachineCheckpoints, setTimeMachineCheckpoints] = createSignal<
		TimeMachineCheckpoint[]
	>([]);
	const [pendingApprovals, setPendingApprovals] = createSignal<
		PendingApprovalItem[]
	>([]);
	const [councilState, setCouncilState] = createSignal<{
		active: boolean;
		speakerNodeId?: string;
		participantIds?: string[];
		topic?: string;
	} | null>(null);
	const runningAgentIds = new Set<string>();
	let mutationChain: Promise<void> = Promise.resolve();
	const runSerializedMutation = (fn: () => void) => {
		mutationChain = mutationChain
			.then(() => {
				fn();
			})
			.catch(() => {});
		return mutationChain;
	};
	const recordCheckpoint = (label: string, cause: string) => {
		const cp = createCheckpoint({
			nodes: nodes(),
			edges: edges(),
			memoriesCount: memories().length,
			activeIncidentCount: openErrorIncidents().length,
			label,
			cause,
		});
		setTimeMachineCheckpoints((prev) => appendCheckpoint(prev, cp));
	};
	const handleTidyBoard = () => {
		recordCheckpoint("Before Tidy Board", "manual");
		const layout = computeTidyBoardLayout(nodes(), edges());
		if (layout.size === 0) return;
		setNodes((prev) =>
			prev.map((n) => {
				const pos = layout.get(n.id);
				return pos ? { ...n, grid: pos } : n;
			}),
		);
		flashCamSlate("AUTO-LAYOUT · SUGIYAMA PIPELINE LANES");
		logWhisper(`⊞ Tidied ${layout.size} nodes into clean topological lanes.`);
	};
	const handleConveneCouncil = (topicArg?: string, rolesArg?: string[]) => {
		const topic =
			topicArg?.trim() ||
			window
				.prompt(
					"Topic for the Spatial Council?",
					"Should we add a live diff watcher and alert gate?",
				)
				?.trim();
		if (!topic) return;
		const robots = nodes()
			.filter((n) => !n.isGhost && Boolean(n.agentPresetId))
			.slice(0, 3);
		if (robots.length === 0) {
			logWhisper("No robot agents on the board to convene a council.");
			return;
		}
		const roles = rolesArg?.length
			? rolesArg
			: ["Architect", "Risk Critic", "Researcher"];
		setCouncilState({
			active: true,
			participantIds: robots.map((r) => r.id),
			topic,
		});
		logWhisper(
			`⚖ Convening Spatial Council (${robots.map((r) => r.label).join(", ")}) on "${topic}"`,
		);

		void (async () => {
			const blackboard: string[] = [];
			for (let idx = 0; idx < robots.length; idx++) {
				const robot = robots[idx];
				const role = roles[idx] ?? "Advisor";
				setCouncilState({
					active: true,
					speakerNodeId: robot.id,
					participantIds: robots.map((r) => r.id),
					topic,
				});
				const prompt = [
					`SPATIAL COUNCIL TURN (${role}): Topic: "${topic}".`,
					blackboard.length > 0
						? `Prior council takes:\n${blackboard.join("\n")}`
						: "You speak first.",
					"Give a crisp, opinionated 1-2 sentence take from your role. Do NOT mutate the graph yet.",
				].join("\n\n");
				const res = await runArchitectOrAgent(robot.id, prompt, {
					isIdle: true,
				});
				const take = res.reply?.trim() || `Standing by as ${role} on ${topic}.`;
				blackboard.push(`${robot.label} (${role}): ${take}`);
				setSpeechBubble({
					nodeId: robot.id,
					agentLabel: `${robot.label} · ${role}`,
					headline: `Council · ${role}`,
					body: take,
					kind: "speech",
					updatedAt: Date.now(),
				});
				if (voiceReplyEnabled()) speakAsNode(robot.id, take, false);
			}
			setCouncilState(null);
			triggerEurekaCue();
			logWhisper(`⚖ Spatial Council concluded consensus on "${topic}".`);
		})();
	};
	const handleDropPayload = async (payload: {
		kind: "url" | "file";
		url?: string;
		file?: File;
		cell: [number, number];
	}) => {
		recordCheckpoint("Before Drag-Drop Ingest", "ingest");
		if (payload.kind === "url" && payload.url) {
			const idBase = `drop-${Date.now().toString(36)}`;
			const [gx, gz] = payload.cell;
			const srcNode: GraphNode = {
				id: `${idBase}-src`,
				componentId: SPECIAL_NODES["http-source"].fallbackComponentId,
				specialKind: "http-source",
				label: `Feed · ${new URL(payload.url).hostname}`,
				category: "Composable Pipelines",
				grid: [gx, gz],
				turn: 0,
				typeIndex: 0,
				stateIndex: 0,
				region: { label: "Global", lng: 0, lat: 0 },
				config: { url: payload.url, parseAs: "auto", pollIntervalMs: 45000 },
				runtimeState: { status: "streaming", metrics: {} },
			};
			const trNode: GraphNode = {
				id: `${idBase}-wrangle`,
				componentId: SPECIAL_NODES["data-transform"].fallbackComponentId,
				specialKind: "data-transform",
				label: "Data Wrangler",
				category: "Composable Pipelines",
				grid: [gx + 1, gz],
				turn: 0,
				typeIndex: 0,
				stateIndex: 0,
				region: { label: "Global", lng: 0, lat: 0 },
				config: {},
				runtimeState: { status: "idle", metrics: {} },
			};
			const dispNode: GraphNode = {
				id: `${idBase}-disp`,
				componentId: SPECIAL_NODES["intel-reader-display"].fallbackComponentId,
				specialKind: "intel-reader-display",
				label: "Holo Display",
				category: "Composable Pipelines",
				grid: [gx + 2, gz],
				turn: 0,
				typeIndex: 0,
				stateIndex: 0,
				region: { label: "Global", lng: 0, lat: 0 },
				config: {},
				runtimeState: { status: "idle", metrics: {} },
			};
			commitMutation(
				[srcNode, trNode, dispNode],
				[
					{
						id: `${idBase}-e1`,
						fromNode: srcNode.id,
						fromPort: 0,
						toNode: trNode.id,
						toPort: 0,
						protocol: "https",
						contract: "data_stream",
					},
					{
						id: `${idBase}-e2`,
						fromNode: trNode.id,
						fromPort: 0,
						toNode: dispNode.id,
						toPort: 0,
						protocol: "sse",
						contract: "data_stream",
					},
				],
				[],
				[],
				[],
				"drag-drop",
			);
			logWhisper(`Ingested URL → spawned 3-node pipeline for ${payload.url}`);
			return;
		}
		if (payload.kind === "file" && payload.file) {
			const f = payload.file;
			if (f.type.startsWith("image/")) {
				const reader = new FileReader();
				reader.onload = async () => {
					const dataUrl = String(reader.result ?? "");
					const llm = primaryLlmNode();
					logWhisper(`Analyzing dropped image "${f.name}" via local VLM…`);
					const res = await analyzeVisionImageFn({
						data: {
							imageDataUrl: dataUrl,
							baseUrl: llm?.config.baseUrl,
							model: llm?.config.model,
							apiKey: llm?.config.apiKey,
						},
					});
					const text = res.ok
						? res.analysis
						: `Dropped image: ${f.name} (${res.error ?? "no VLM online"})`;
					setManualIntel((prev) => [
						{
							id: `img-${Date.now()}`,
							title: `Vision · ${f.name}`,
							summary: text.slice(0, 260),
							source: "Local VLM",
							category: "vision",
							timestamp: Date.now(),
						},
						...prev,
					]);
					logWhisper(
						res.ok
							? `Vision analyzed "${f.name}".`
							: `Vision fallback: ${res.error}`,
					);
				};
				reader.readAsDataURL(f);
				return;
			}
			const rawText = await f.text();
			let items: WorldIntelItem[] = [];
			try {
				if (f.name.toLowerCase().endsWith(".json")) {
					const parsed = JSON.parse(rawText);
					const arr = Array.isArray(parsed) ? parsed : [parsed];
					items = arr
						.slice(0, 60)
						.map((row: Record<string, unknown>, idx: number) => ({
							id: `file-${Date.now()}-${idx}`,
							title: String(row.title ?? row.name ?? `${f.name} #${idx + 1}`),
							summary: String(
								row.summary ??
									row.description ??
									JSON.stringify(row).slice(0, 140),
							),
							source: f.name,
							category: String(row.category ?? "dataset"),
							lat: Number.isFinite(Number(row.lat))
								? Number(row.lat)
								: undefined,
							lng: Number.isFinite(Number(row.lng ?? row.lon))
								? Number(row.lng ?? row.lon)
								: undefined,
							timestamp: Date.now(),
						}));
				} else if (f.name.toLowerCase().endsWith(".csv")) {
					const lines = rawText.split(/\r?\n/).filter((l) => l.trim());
					const hdrs = (lines[0] ?? "")
						.split(",")
						.map((h) => h.trim().toLowerCase());
					items = lines.slice(1, 61).map((ln, idx) => {
						const vals = ln.split(",").map((v) => v.trim());
						const row: Record<string, string> = {};
						hdrs.forEach((h, i) => {
							row[h] = vals[i] ?? "";
						});
						return {
							id: `csv-${Date.now()}-${idx}`,
							title: row.title || row.name || `${f.name} row ${idx + 1}`,
							summary:
								row.summary || row.description || vals.slice(0, 3).join(" · "),
							source: f.name,
							category: row.category || "csv",
							lat: row.lat ? Number(row.lat) : undefined,
							lng: row.lng || row.lon ? Number(row.lng || row.lon) : undefined,
							timestamp: Date.now(),
						};
					});
				}
			} catch {
				logWhisper(`Could not parse dropped file "${f.name}".`);
				return;
			}
			const idBase = `ds-${Date.now().toString(36)}`;
			const storeNode: GraphNode = {
				id: idBase,
				componentId: SPECIAL_NODES["data-store"].fallbackComponentId,
				specialKind: "data-store",
				label: f.name.slice(0, 28),
				category: "Composable Pipelines",
				grid: payload.cell,
				turn: 0,
				typeIndex: 0,
				stateIndex: 0,
				region: { label: "Local", lng: 0, lat: 0 },
				config: {},
				runtimeState: {
					status: "streaming",
					metrics: { entityCount: items.length },
				},
			};
			const dispNode: GraphNode = {
				id: `${idBase}-disp`,
				componentId: SPECIAL_NODES["intel-reader-display"].fallbackComponentId,
				specialKind: "intel-reader-display",
				label: `${f.name.slice(0, 18)} Display`,
				category: "Composable Pipelines",
				grid: [payload.cell[0] + 1, payload.cell[1]],
				turn: 0,
				typeIndex: 0,
				stateIndex: 0,
				region: { label: "Local", lng: 0, lat: 0 },
				config: {},
				runtimeState: { status: "idle", metrics: {} },
			};
			const newNodes: GraphNode[] = [storeNode, dispNode];
			const newEdges: GraphEdge[] = [
				{
					id: `${idBase}-to-disp`,
					fromNode: storeNode.id,
					fromPort: 0,
					toNode: dispNode.id,
					toPort: 0,
					protocol: "sse",
					contract: "data_stream",
				},
			];
			const existingGlobe = nodes().find(
				(n) => !n.isGhost && n.specialKind === "world-globe",
			);
			if (
				existingGlobe &&
				items.some((it) => it.lat !== undefined && it.lng !== undefined)
			) {
				newEdges.push({
					id: `${idBase}-to-globe`,
					fromNode: storeNode.id,
					fromPort: 0,
					toNode: existingGlobe.id,
					toPort: 0,
					protocol: "websocket",
					contract: "geo_stream",
				});
			}
			pipelineEngine.seedStoreBuffer(idBase, items);
			commitMutation(newNodes, newEdges, [], [], [], "drag-drop");
			setManualIntel((prev) => [...items.slice(0, 12), ...prev].slice(0, 48));
			void runPipelinePass();
			logWhisper(
				`Ingested ${items.length} records from "${f.name}" → Dataset Store + Holo Display.`,
			);
		}
	};
	const timeMachineDiff = createMemo(() => {
		if (!timeMachineOpen()) return null;
		const cps = timeMachineCheckpoints();
		const idx = timeMachineIdx();
		if (idx < 0 || idx >= cps.length) return null;
		return computeTimeMachineDiff(cps[idx], nodes());
	});
	const passedForgeStages = new Set<string>();
	let canaryBootErrors = 0;
	const [voiceSidecarMode, setVoiceSidecarMode] =
		createSignal<SidecarMode>("disconnected");
	const [g2HudStatus, setG2HudStatus] = createSignal<PublisherHudStatus | null>(
		null,
	);
	const [voiceSettings, setVoiceSettings] = createSignal<VoiceSettings>({
		rate: 1.04,
	});
	const [sfxEnabled, setSfxEnabled] = createSignal(true);
	const [lastSavedAt, setLastSavedAt] = createSignal<number | null>(null);
	const [returnFromGlobeSeq, setReturnFromGlobeSeq] = createSignal(0);
	const [selectedGeoEntity, setSelectedGeoEntity] =
		createSignal<GeoEntity | null>(null);
	const [globeAnalysis, setGlobeAnalysis] = createSignal<{
		loading: boolean;
		agentLabel?: string;
		providerUsed?: string;
		text?: string;
	} | null>(null);

	const [popover, setPopover] = createSignal<{
		nodeId: string;
		mode: "config" | "prompt";
		anchor: { x: number; y: number };
	} | null>(null);

	// Direct 3D manipulation state
	const [placement, setPlacement] = createSignal<PlacementBlueprint | null>(
		null,
	);
	const [placementTurn, setPlacementTurn] = createSignal(0);
	const [targetCell, setTargetCell] = createSignal<[number, number] | null>(
		null,
	);
	const [movingNodeId, setMovingNodeId] = createSignal<string | null>(null);
	const [hoveredPort, setHoveredPort] = createSignal<PortRef | null>(null);
	const [wiringFrom, setWiringFrom] = createSignal<PortRef | null>(null);
	const [effectCmd, setEffectCmd] = createSignal<EffectCommand | null>(null);
	const [packetCmd, setPacketCmd] = createSignal<PacketCommand | null>(null);
	const [edgePulseCmd, setEdgePulseCmd] = createSignal<EdgePulseCommand | null>(
		null,
	);
	const [constructionBeams, setConstructionBeams] = createSignal<
		ConstructionBeamEvent[]
	>([]);
	const [uplinkBeams, setUplinkBeams] = createSignal<UplinkBeamEvent[]>([]);
	const [delegationBeams, setDelegationBeams] = createSignal<
		DelegationBeamEvent[]
	>([]);
	const [speechBubble, setSpeechBubble] =
		createSignal<AgentSpeechBubble | null>(null);
	const [celebratingNodeId, setCelebratingNodeId] = createSignal<string | null>(
		null,
	);
	const [directorBeat, setDirectorBeat] = createSignal<DirectorBeat | null>(
		null,
	);
	const [cinemaCam, setCinemaCam] = createSignal(true);
	const [whisper, setWhisper] = createSignal(
		"Press Cmd+K or V to talk to Observatory OS · Master Core · Space for 3D Ring",
	);

	let seq = 0;
	let nodeCounter = 20;
	let idleMissionIdx = 0;
	let streamPulseTick = 0;
	const [workspaceHydrated, setWorkspaceHydrated] = createSignal(false);
	let persistTimer: number | undefined;
	let diskPersistTimer: number | undefined;
	const manualReaderTouchAt = new Map<string, number>();
	const geoManager = new LiveGeoStreamManager();
	const pipelineEngine = new GraphPipelineEngine();
	const voiceEngine = new ObservatoryVoiceEngine();
	const audioMixer = new ObservatoryAudioMixer();
	const voiceBridge = new VoiceBridge(audioMixer);
	const codingBridge = new CodingBridge();
	const soundEngine = new ObservatorySoundEngine();
	const gestureController = new TabletopGestureController((ev) => {
		soundEngine.playDirectionalFoley("gesture_snap", ev.pan);
		if (ev.gesture === "palm_freeze") {
			stopVoiceSpeaking();
			setCinemaCam(false);
			logWhisper("✋ Hand Gesture: Palm Freeze — room & voice paused.");
			reflectG2Hud("VOX", "PALM FREEZE", 3000);
		} else if (ev.gesture === "pinch_commit") {
			const candidate = ideaShards()
				.filter((s) => s.stage !== "solid")
				.at(-1);
			if (candidate) {
				soundEngine.playDirectionalFoley("shard_chime", ev.pan);
				logWhisper(
					`🤏 Hand Gesture: ${commitShardToSolid(candidate, "portal")}`,
				);
			} else {
				logWhisper(
					"🤏 Hand Gesture: Pinch detected (no floating Idea Shard to commit).",
				);
			}
		} else if (ev.gesture === "flick_dismiss") {
			if (ghostProposal()) {
				setGhostProposal(null);
				logWhisper("👋 Hand Gesture: Flicked Ghost Proposal into the void.");
			} else {
				const last = ideaShards()
					.filter((s) => s.stage !== "solid")
					.at(-1);
				if (last) {
					setIdeaShards((prev) => prev.filter((x) => x.id !== last.id));
					logWhisper(`👋 Hand Gesture: Flicked shard "${last.title}" away.`);
				}
			}
		} else if (ev.gesture === "two_hand_spread") {
			const portal = nodes().find(
				(n) => !n.isGhost && n.specialKind === "app-portal",
			);
			const globe = nodes().find(
				(n) => !n.isGhost && n.specialKind === "world-globe",
			);
			if (portal) {
				setOpenPortalNodeId(portal.id);
				soundEngine.playDirectionalFoley("artifact_click", 0);
				logWhisper(`👐 Hand Gesture: Opened App Portal "${portal.label}".`);
			} else if (globe) {
				setExpandedGlobeId(globe.id);
				soundEngine.playDirectionalFoley("artifact_click", 0);
				logWhisper("👐 Hand Gesture: Expanded World Globe.");
			}
		}
	});

	const toggleHandGestures = async (enable?: boolean): Promise<string> => {
		const target = enable !== undefined ? enable : !handGesturesActive();
		if (!target) {
			gestureController.stop();
			setHandGesturesActive(false);
			return "Tabletop hand gestures disabled.";
		}
		const res = await gestureController.start();
		if (res.ok) {
			setHandGesturesActive(true);
			soundEngine.playDirectionalFoley("gesture_snap", 0);
			logWhisper(
				"✋ Minority Report tabletop gestures live (palm freeze · pinch commit · flick dismiss · spread open).",
			);
			return "Tabletop webcam hand gestures are now active.";
		}
		setHandGesturesActive(false);
		return res.error ?? "Could not enable hand gestures.";
	};

	const runVisionGlance = async (
		source: "camera" | "screen",
		question = "Extract key structure, concepts, or diagrams.",
		action: "inspect" | "shard" | "pipeline" = "shard",
	): Promise<string> => {
		logWhisper(`👁 Taking single-frame ${source} glance…`);
		const shot =
			source === "screen"
				? await captureScreenGlance()
				: await captureWebcamFrame();
		if (!shot.ok || !shot.imageDataUrl) {
			return shot.error ?? `Could not capture ${source} frame.`;
		}
		const llm = primaryLlmNode();
		const res = await analyzeVisionImageFn({
			data: {
				imageDataUrl: shot.imageDataUrl,
				prompt: question,
				baseUrl: llm?.config.baseUrl,
				model: llm?.config.model,
				apiKey: llm?.config.apiKey,
			},
		});
		const summary =
			(res.ok && res.analysis ? res.analysis.trim() : "") ||
			`Captured ${source} frame (${shot.width}x${shot.height}); vision model unavailable for deep parsing.`;
		soundEngine.playDirectionalFoley("shard_chime", -0.45);
		if (action === "pipeline") {
			enqueueUserGoal(
				`Turn this ${source} sketch/screen capture into a live 3D pipeline on the board: ${summary}`,
				{ fromVoice: true, speakReply: false, keepDuplexAlive: true },
			);
			return `Captured ${source} glance and handed it to Biscuit to build a 3D pipeline: ${summary.slice(0, 180)}`;
		}
		if (action === "shard") {
			precipitateIdeaShards([
				{
					id: `shard-vis-${Date.now()}`,
					title: `${source === "screen" ? "Screen" : "Sketch"} Glance`,
					summary: summary.slice(0, 220),
					stage: "vapor",
					confidence: 0.92,
					goal: question,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
			]);
		}
		return summary.slice(0, 420);
	};

	const runHolodeckSimulation = async (
		action: "start" | "poke_variable" | "status" | "clear",
		question?: string,
		variable?: string,
		value?: string,
	): Promise<string> => {
		if (action === "clear") {
			setHolodeck(null);
			return "Cleared the Holodeck parallel timelines.";
		}
		if (action === "status") {
			const cur = holodeck();
			if (!cur || !cur.active)
				return "No Holodeck simulation is currently active.";
			return cur.timelines
				.map(
					(t) =>
						`${t.name} (stress ${Math.round(t.stressScore * 100)}%): ${t.summary}`,
				)
				.join("\n");
		}
		const cur = holodeck();
		const q = (question || cur?.question || "Strategic decision").trim();
		const vars: Record<string, string> = { ...(cur?.variables ?? {}) };
		if (variable && value) vars[variable] = value;

		const stressed = Object.keys(vars).length > 0;
		let sim: HolodeckSimulation = {
			id: cur?.id ?? `hd-${Date.now()}`,
			question: q,
			active: true,
			variables: vars,
			updatedAt: Date.now(),
			timelines: [
				{
					id: "tl-base",
					name: "Baseline",
					kind: "baseline",
					summary: `Steady execution on "${q}"${
						stressed
							? ` under ${Object.entries(vars)
									.map(([k, v]) => `${k}=${v}`)
									.join(", ")}`
							: ""
					}.`,
					stressScore: stressed ? 0.45 : 0.22,
					nodes: [
						{ label: "Core Delivery", status: "ok", note: "On schedule" },
						{
							label: "Resource Burn",
							status: stressed ? "warn" : "ok",
							note: stressed ? "Tightening" : "Nominal",
						},
						{ label: "Risk Surface", status: "ok", note: "Contained" },
					],
				},
				{
					id: "tl-opt",
					name: "Optimistic",
					kind: "optimistic",
					summary: `Accelerated upside for "${q}" with strong compounding momentum.`,
					stressScore: stressed ? 0.25 : 0.12,
					nodes: [
						{ label: "Adoption", status: "ok", note: "Ahead of plan" },
						{ label: "Runway", status: "ok", note: "Expanding" },
						{
							label: "Scale Load",
							status: "warn",
							note: "Needs capacity watch",
						},
					],
				},
				{
					id: "tl-adv",
					name: "Warden Stress Test",
					kind: "adversarial",
					summary: `Adversarial breakdown of "${q}" targeting weakest assumptions first.`,
					stressScore: stressed ? 0.88 : 0.68,
					nodes: [
						{
							label: "Single Point of Failure",
							status: "crit",
							note: "Exposed under shock",
						},
						{
							label: "Dependency Bottleneck",
							status: stressed ? "crit" : "warn",
							note: "High sensitivity",
						},
						{
							label: "Fallback Plan",
							status: "warn",
							note: "Needs pre-commitment",
						},
					],
				},
			],
		};

		const llm = primaryLlmNode();
		if (llm?.config.baseUrl && llm.config.model) {
			try {
				const res = await executeLlmTransformNode({
					data: {
						providerKind: llm.config.providerKind,
						apiSchema: llm.config.apiSchema,
						baseUrl: llm.config.baseUrl,
						model: llm.config.model,
						apiKey: llm.config.apiKey,
						apiKeyEnvVar: llm.config.apiKeyEnvVar,
						promptTemplate: `Simulate 3 counterfactual futures (baseline, optimistic, adversarial) for: "${q}". Perturbed variables: ${JSON.stringify(vars)}. Return a JSON array of 3 objects: [{"name":"...","kind":"baseline|optimistic|adversarial","summary":"1 sentence","stressScore":0.5,"nodes":[{"label":"...","status":"ok|warn|crit","note":"..."}]}].`,
						itemsJson: JSON.stringify([{ question: q, variables: vars }]),
					},
				});
				if (res.ok && res.recordsJson) {
					const parsed = JSON.parse(res.recordsJson) as Array<
						Partial<HolodeckSimulation["timelines"][number]>
					>;
					if (
						Array.isArray(parsed) &&
						parsed.length >= 3 &&
						parsed[0]?.summary
					) {
						sim = {
							...sim,
							timelines: parsed.slice(0, 3).map((tl, idx) => ({
								id: `tl-${idx}`,
								name: String(tl.name ?? sim.timelines[idx].name),
								kind:
									tl.kind === "baseline" ||
									tl.kind === "optimistic" ||
									tl.kind === "adversarial"
										? tl.kind
										: sim.timelines[idx].kind,
								summary: String(tl.summary ?? sim.timelines[idx].summary),
								stressScore: Math.max(
									0,
									Math.min(
										1,
										Number(tl.stressScore ?? sim.timelines[idx].stressScore),
									),
								),
								nodes:
									Array.isArray(tl.nodes) && tl.nodes.length > 0
										? tl.nodes.slice(0, 4).map((n) => ({
												label: String(n.label ?? "Factor"),
												status:
													n.status === "crit" || n.status === "warn"
														? n.status
														: "ok",
												note: String(n.note ?? ""),
											}))
										: sim.timelines[idx].nodes,
							})),
						};
					}
				}
			} catch {
				// Keep instant deterministic simulation
			}
		}

		setHolodeck(sim);
		soundEngine.playDirectionalFoley("artifact_click", 0.5);
		flashCamSlate("HOLODECK · 3 PARALLEL TIMELINES");
		return sim.timelines
			.map(
				(t) =>
					`${t.name} (${Math.round(t.stressScore * 100)}% stress): ${t.summary}`,
			)
			.join(" ");
	};

	const applyCognitiveLens = (
		mode: "rubber_duck" | "lens" | "steelman" | "reset",
		lens?: CognitiveLens,
		assumption?: string,
	): string => {
		if (mode === "reset") {
			setCognitiveLens("default");
			setVisualDensity("balanced");
			return "Reset Cognitive Mirror back to default collaborative mode.";
		}
		if (mode === "rubber_duck") {
			setCognitiveLens("socratic_rubber_duck");
			setVisualDensity("minimal");
			flashCamSlate("SOCRATIC RUBBER-DUCK · THINKING MIRROR");
			return "Entered Socratic Rubber-Duck mode. Workers are paused; I'll ask one sharp question at a time and map your reasoning into floating shards.";
		}
		if (mode === "steelman") {
			const target = assumption?.trim() || "the current workspace architecture";
			soundEngine.playDirectionalFoley("gate_pulse", -0.4);
			return `Warden is stepping forward to steelman the strongest counter-argument against: ${target}.`;
		}
		const chosen: CognitiveLens = lens ?? "security_auditor";
		setCognitiveLens(chosen);
		if (chosen === "dieter_rams") setVisualDensity("minimal");
		flashCamSlate(
			`COGNITIVE LENS · ${chosen.replace(/_/g, " ").toUpperCase()}`,
		);
		soundEngine.playDirectionalFoley("shard_chime", 0.35);
		return `Switched Cognitive Lens to ${chosen.replace(/_/g, " ")}. All critiques and annotations will now evaluate the board through that lens.`;
	};

	const synthesizeMicroTool = async (
		topic: string,
		patternSlug?: string,
	): Promise<string> => {
		const msg = await sculptAppPortal(
			`Build a sleek, focused interactive micro-tool for: ${topic}. Include instant interactive controls, clear KPIs, and clean dark Observatory styling.`,
			`Micro-Tool: ${topic.slice(0, 26)}`,
		);
		if (patternSlug) {
			setErgonomics((prev) => ({
				...prev,
				frictionPatterns: prev.frictionPatterns.map((p) =>
					p.slug === patternSlug
						? { ...p, synthesizedPortalId: openPortalNodeId() ?? "synthesized" }
						: p,
				),
			}));
		}
		soundEngine.playDirectionalFoley("artifact_click", 0.7);
		return msg;
	};

	const reflectG2Hud = (tag: "VOX" | "ARCH", text: string, ttlMs = 6000) => {
		const clean = text
			.replace(/[^\x20-\x7E]/g, " ")
			.trim()
			.slice(0, 48);
		const now = Date.now();
		setG2HudStatus(
			clean ? { tag, text: clean, at: now, expiresAt: now + ttlMs } : null,
		);
		void pushGlassesHudStatus(tag, clean, ttlMs);
	};

	createEffect(() => {
		const src = micSource() === "glasses" ? "glasses" : "mac";
		void voiceBridge.setInputSource(src);
		// Pillar 4: Desk Arrival Reveal when returning from G2 Walking Mode to desktop
		if (src === "mac" && deskRevealItems().length > 0) {
			const items = deskRevealItems();
			const summary = items
				.slice(-4)
				.map((it) => `${it.kind}: ${it.title}`)
				.join(" · ");
			logWhisper(
				`✦ Desk Reveal (${items.length} materialized while walking): ${summary}`,
			);
			setSalience((p) => noteTransitionMoment(p, "desk_return"));
			voiceBridge.sendOsEvent({
				kind: "desk_reveal",
				summary: `Materialized on the 3D desk while walking: ${summary}`,
			});
			setDeskRevealItems([]);
		}
	});

	const recordDeskRevealIfAway = (kind: string, title: string) => {
		if (
			micSource() === "glasses" ||
			(typeof document !== "undefined" && document.hidden)
		) {
			setDeskRevealItems((prev) => [
				...prev.slice(-11),
				{
					id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
					kind,
					title,
					at: Date.now(),
				},
			]);
			reflectG2Hud(
				"ARCH",
				`${kind.toUpperCase()}: ${title.slice(0, 22)}`,
				5500,
			);
		}
	};

	const touchNodeAttention = (nodeId: string | null) => {
		if (!nodeId) return;
		setRecentlyTouchedIds((prev) =>
			[nodeId, ...prev.filter((x) => x !== nodeId)].slice(0, 8),
		);
	};

	// Pillar 1: Silent speculative Pathfinder recon (Vapor -> Liquid) with zero interruption
	const enrichShardToLiquid = async (shard: IdeaShard): Promise<IdeaShard> => {
		const query = (shard.goal || shard.title || shard.summary).trim();
		const evidence: string[] = [];
		// 1. Check live workspace intel first (zero latency)
		const qLow = query.toLowerCase();
		for (const item of intelFeed().slice(0, 20)) {
			if (
				item.title.toLowerCase().includes(qLow.split(" ")[0] ?? "") ||
				(item.summary ?? "").toLowerCase().includes(qLow.split(" ")[0] ?? "")
			) {
				evidence.push(`${item.title} (${item.source ?? "live feed"})`);
				if (evidence.length >= 2) break;
			}
		}
		// 2. Silent DuckDuckGo instant recon
		try {
			const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
			const res = await executeHttpSourceNode({ data: { url, method: "GET" } });
			if (res.ok && res.payloadJson) {
				const body = JSON.parse(res.payloadJson) as Record<string, unknown>;
				if (typeof body.AbstractText === "string" && body.AbstractText.trim()) {
					evidence.push(body.AbstractText.trim().slice(0, 220));
				}
				if (Array.isArray(body.RelatedTopics)) {
					for (const rt of (
						body.RelatedTopics as Array<{ Text?: string }>
					).slice(0, 2)) {
						if (typeof rt?.Text === "string" && rt.Text.trim()) {
							evidence.push(rt.Text.trim().slice(0, 180));
						}
					}
				}
			}
		} catch {
			// Silent recon never surfaces disruptive errors
		}

		const updated: IdeaShard = {
			...shard,
			stage: "liquid",
			evidence:
				evidence.length > 0
					? evidence
					: [`Monitored quietly: ${shard.summary}`],
			updatedAt: Date.now(),
		};
		setIdeaShards((prev) => prev.map((s) => (s.id === shard.id ? updated : s)));
		voiceBridge.sendOsEvent({
			kind: "shard_liquid",
			summary: `Pathfinder quietly enriched Idea Shard "${updated.title}" with ${updated.evidence?.length ?? 1} finding(s).`,
		});
		recordDeskRevealIfAway("SHARD", updated.title);
		return updated;
	};

	const precipitateIdeaShards = (incoming: IdeaShard[]) => {
		if (incoming.length === 0) return;
		const added: IdeaShard[] = [];
		setIdeaShards((prev) => {
			const existingTitles = new Set(prev.map((s) => s.title.toLowerCase()));
			const fresh = incoming.filter(
				(s) => s.title && !existingTitles.has(s.title.toLowerCase()),
			);
			added.push(...fresh);
			return [...prev, ...fresh].slice(-18);
		});
		for (const sh of added.slice(0, 2)) {
			soundEngine.playDirectionalFoley("shard_chime", -0.55);
			reflectG2Hud("ARCH", `SHARD: ${sh.title.slice(0, 24)}`, 4000);
			// Kick off silent Pathfinder recon into Liquid stage after a calm beat
			window.setTimeout(() => {
				void enrichShardToLiquid(sh);
			}, 1200);
		}
	};

	const findOpenGridCell = (
		existing: GraphNode[],
		prefer: [number, number] = [2, 2],
	): [number, number] => {
		const used = new Set(existing.map((n) => `${n.grid[0]},${n.grid[1]}`));
		for (let r = 0; r <= 6; r++) {
			for (let dx = -r; dx <= r; dx++) {
				for (let dz = -r; dz <= r; dz++) {
					const gx = prefer[0] + dx;
					const gz = prefer[1] + dz;
					if (!used.has(`${gx},${gz}`)) return [gx, gz];
				}
			}
		}
		return [prefer[0] + 3, prefer[1] + 3];
	};

	const commitShardToSolid = (
		shard: IdeaShard,
		commitAs: "pipeline" | "portal" = "pipeline",
	): string => {
		setIdeaShards((prev) =>
			prev.map((s) =>
				s.id === shard.id ? { ...s, stage: "solid", updatedAt: Date.now() } : s,
			),
		);
		recordDeskRevealIfAway(
			commitAs === "portal" ? "PORTAL" : "PIPELINE",
			shard.title,
		);
		if (commitAs === "portal") {
			const safeTitle = shard.title.replace(/</g, "&lt;");
			const evHtml = (shard.evidence ?? [shard.summary])
				.map(
					(e) => `<div class="row"><div>${e.replace(/</g, "&lt;")}</div></div>`,
				)
				.join("");
			const html = `<!doctype html><html><head><meta charset="utf-8"/><style>body{margin:0;padding:18px;background:#070d18;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}.card{background:rgba(15,23,42,.88);border:1px solid rgba(56,189,248,.3);border-radius:10px;padding:14px;margin-bottom:12px}.row{padding:10px;border-bottom:1px solid rgba(148,163,184,.16);line-height:1.45}.muted{color:#94a3b8;font-size:12px}</style></head><body><div class="card"><div class="muted">CRYSTALLIZED ARTIFACT · READY FOR LIVE SCULPTING</div><h2>${safeTitle}</h2><p>${shard.summary.replace(/</g, "&lt;")}</p></div><div class="card"><div class="muted">PATHFINDER EVIDENCE</div>${evHtml}</div></body></html>`;
			const cell = findOpenGridCell(nodes(), [2, 2]);
			const portalId = `app-portal-${Date.now()}`;
			const portalNode: GraphNode = {
				id: portalId,
				componentId: SPECIAL_NODES["app-portal"].fallbackComponentId,
				specialKind: "app-portal",
				category: "display",
				stateIndex: 0,
				region: { label: "Observatory", lng: 0, lat: 0 },
				label: shard.title.slice(0, 28),
				grid: cell,
				turn: 0,
				typeIndex: 0,
				config: { portalTitle: shard.title, portalHtml: html },
				runtimeState: {
					status: "idle",
					metrics: {},
					lastEvent: "Crystallized from Idea Shard",
				},
			};
			commitMutation([portalNode], [], [], [], [], "shard-commit");
			setOpenPortalNodeId(portalId);
			return `Crystallized "${shard.title}" into an interactive App Portal and opened it for live sculpting.`;
		}
		const goal =
			shard.goal ||
			`Build a live 3D tracking pipeline for: ${shard.title} — ${shard.summary}`;
		enqueueUserGoal(goal, {
			fromVoice: true,
			speakReply: false,
			keepDuplexAlive: true,
		});
		return `Crystallized "${shard.title}" into a committed 3D pipeline mission for Biscuit.`;
	};

	// Pillar 3: Living Curiosity Thread Graph upsert + Memory Sky starlight reconnection
	const upsertCuriosityThreads = (
		incoming: Array<{
			title: string;
			summary: string;
			lifecycle: CuriosityThread["lifecycle"];
			nextQuestion?: string;
		}>,
	) => {
		if (incoming.length === 0) return;
		const now = Date.now();
		setThreads((prev) => {
			const next = [...prev];
			for (const inc of incoming) {
				const matches = matchCuriosityThreads(
					next,
					`${inc.title} ${inc.summary}`,
					1,
				);
				if (matches[0] && matches[0].score >= 0.38) {
					const idx = next.findIndex((t) => t.id === matches[0].thread.id);
					if (idx >= 0) {
						next[idx] = {
							...next[idx],
							summary: inc.summary || next[idx].summary,
							lifecycle: inc.lifecycle || next[idx].lifecycle,
							nextQuestion: inc.nextQuestion ?? next[idx].nextQuestion,
							lastTouchedAt: now,
						};
						triggerMemoryRecall(next[idx].id, next[idx].title);
						continue;
					}
				}
				const relMems = retrieveHybridMemories(
					memories(),
					`${inc.title} ${inc.summary}`,
					{
						limit: 3,
						minScore: 0.2,
					},
				).map((m) => m.entry.id);
				const created = createCuriosityThread({
					title: inc.title,
					summary: inc.summary,
					lifecycle: inc.lifecycle,
					memoryIds: relMems,
					nextQuestion: inc.nextQuestion,
				});
				next.push(created);
				triggerMemoryRecall(created.id, created.title);
				recordDeskRevealIfAway("THREAD", created.title);
			}
			return next.slice(-28);
		});
	};

	// Pillar 5.1: Live Verbal Artifact Sculpting of Forge AppPortals
	const sculptAppPortal = async (
		instruction: string,
		portalTitle?: string,
	): Promise<string> => {
		let targetId = openPortalNodeId();
		if (!targetId) {
			const portals = nodes().filter(
				(n) => !n.isGhost && n.specialKind === "app-portal",
			);
			if (portalTitle) {
				const hit = portals.find((p) =>
					(p.config.portalTitle || p.label)
						.toLowerCase()
						.includes(portalTitle.toLowerCase()),
				);
				targetId = hit?.id ?? null;
			} else {
				targetId = portals[portals.length - 1]?.id ?? null;
			}
		}
		if (!targetId) {
			const cell = findOpenGridCell(nodes(), [2, 2]);
			targetId = `app-portal-${Date.now()}`;
			const title = portalTitle || "Live Sculpted Portal";
			const portalNode: GraphNode = {
				id: targetId,
				componentId: SPECIAL_NODES["app-portal"].fallbackComponentId,
				specialKind: "app-portal",
				category: "display",
				stateIndex: 0,
				region: { label: "Observatory", lng: 0, lat: 0 },
				label: title.slice(0, 28),
				grid: cell,
				turn: 0,
				typeIndex: 0,
				config: { portalTitle: title, portalHtml: "" },
				runtimeState: { status: "idle", metrics: {}, lastEvent: "Sculpting…" },
			};
			commitMutation([portalNode], [], [], [], [], "portal-sculpt");
			setOpenPortalNodeId(targetId);
		} else {
			setOpenPortalNodeId(targetId);
		}

		const targetNode = nodes().find((n) => n.id === targetId);
		const llm = primaryLlmNode();
		if (!llm?.config.baseUrl || !llm.config.model) {
			return "Connect a local LLM node first to live-sculpt the App Portal.";
		}
		setSculptingPortal(true);
		reflectG2Hud("ARCH", "FORGE: SCULPTING", 6000);
		try {
			const currentHtml =
				targetNode?.config.portalHtml?.trim() || "(empty starter dashboard)";
			const prompt = [
				"You are sculpting a live single-file HTML/CSS/JS interactive mini-app inside Observatory's sandboxed AppPortal iframe.",
				'Return a JSON array with one object: [{"title":"portal","summary":"updated","html":"<!doctype html>...</html>"}].',
				"Dark sci-fi slate aesthetic (#070d18 background, #e2e8f0 text, #38bdf8 accents). Preserve `window.addEventListener('message', ev => { if (ev.data?.type === 'observatory:records') ... })` so live board records keep streaming in.",
				`OPERATOR SCULPT INSTRUCTION: ${instruction}`,
			].join("\n");
			const res = await executeLlmTransformNode({
				data: {
					providerKind: llm.config.providerKind,
					apiSchema: llm.config.apiSchema,
					baseUrl: llm.config.baseUrl,
					model: llm.config.model,
					apiKey: llm.config.apiKey,
					apiKeyEnvVar: llm.config.apiKeyEnvVar,
					promptTemplate: prompt,
					itemsJson: JSON.stringify([
						{ currentHtml: currentHtml.slice(0, 12_000) },
					]),
				},
			});
			let raw = (res.recordsJson ?? "").trim();
			try {
				const parsed = JSON.parse(raw) as Array<{
					html?: string;
					summary?: string;
				}>;
				if (Array.isArray(parsed) && typeof parsed[0]?.html === "string") {
					raw = parsed[0].html;
				}
			} catch {
				// Fallback to raw HTML extraction
			}
			const htmlMatch = raw.match(
				/<!doctype html[\s\S]*<\/html>|<html[\s\S]*<\/html>/i,
			);
			const nextHtml = htmlMatch ? htmlMatch[0] : raw;
			if (!res.ok || !nextHtml.includes("<")) {
				return `Could not sculpt portal: ${res.error ?? "model returned non-HTML output"}`;
			}
			updateNodeConfig(targetId, { portalHtml: nextHtml });
			setNodeStatus(targetId, "idle", `Sculpted: ${instruction.slice(0, 42)}`);
			logWhisper(
				`✦ Live-sculpted App Portal "${targetNode?.config.portalTitle || targetNode?.label}"`,
			);
			recordDeskRevealIfAway(
				"PORTAL",
				targetNode?.config.portalTitle || "Sculpted Portal",
			);
			return `Updated and hot-reloaded the App Portal with: ${instruction}`;
		} catch (err) {
			return `Portal sculpting failed: ${err instanceof Error ? err.message : "unknown error"}`;
		} finally {
			setSculptingPortal(false);
		}
	};

	// Pillar 5.3: Multi-Table Workspaces ("Holographic Plates")
	const activePlateName = createMemo(() => {
		const cur = plates().find((p) => p.id === activePlateId());
		return cur?.name ?? "Command Table";
	});

	const saveCurrentIntoPlates = (
		list: HolographicPlate[],
	): HolographicPlate[] => {
		const curId = activePlateId();
		const curNodes = nodes().filter((n) => !n.isGhost);
		const curEdges = edges().filter((e) => !e.isGhost);
		const curShards = ideaShards();
		const idx = list.findIndex((p) => p.id === curId);
		const snap: HolographicPlate = {
			id: curId,
			name: idx >= 0 ? list[idx].name : "Command Table",
			description:
				idx >= 0 ? list[idx].description : "Primary Observatory workspace",
			nodes: curNodes,
			edges: curEdges,
			ideaShards: curShards,
			savedAt: Date.now(),
		};
		if (idx >= 0) {
			const next = [...list];
			next[idx] = snap;
			return next;
		}
		return [snap, ...list];
	};

	const switchHolographicPlate = (
		action: "list" | "switch" | "create" | "delete",
		name?: string,
		description?: string,
	): string => {
		const saved = saveCurrentIntoPlates(plates());
		setPlates(saved);

		if (action === "list") {
			return `Holographic Plates (${saved.length}): ${saved.map((p) => `${p.name}${p.id === activePlateId() ? " [active]" : ""} (${p.nodes.length} nodes)`).join(", ")}`;
		}
		const cleanName = (name ?? "").trim();
		if (!cleanName) return "Please specify a Holographic Plate name.";

		if (action === "create") {
			const existing = saved.find(
				(p) => p.name.toLowerCase() === cleanName.toLowerCase(),
			);
			if (existing) {
				return switchHolographicPlate("switch", existing.name);
			}
			const newId = `plate-${Date.now()}`;
			const starterNodes = createStarterNodes();
			const starterEdges = createStarterEdges();
			const newPlate: HolographicPlate = {
				id: newId,
				name: cleanName.slice(0, 40),
				description: description?.trim(),
				nodes: starterNodes,
				edges: starterEdges,
				ideaShards: [],
				savedAt: Date.now(),
			};
			setPlates([...saved, newPlate]);
			setActivePlateId(newId);
			setNodes(starterNodes);
			setEdges(starterEdges);
			setIdeaShards([]);
			setSelectedId(null);
			setOpenPortalNodeId(null);
			flashCamSlate(`HOLOGRAPHIC PLATE · ${cleanName.toUpperCase()}`);
			logWhisper(`✦ Created & raised Holographic Plate "${cleanName}"`);
			return `Created and switched to the "${cleanName}" Holographic Plate.`;
		}

		const target = saved.find((p) =>
			p.name.toLowerCase().includes(cleanName.toLowerCase()),
		);
		if (!target) {
			return `No Holographic Plate named "${cleanName}". Available plates: ${saved.map((p) => p.name).join(", ")}.`;
		}

		if (action === "delete") {
			if (saved.length <= 1)
				return "Cannot delete the last remaining Holographic Plate.";
			const remaining = saved.filter((p) => p.id !== target.id);
			setPlates(remaining);
			if (target.id === activePlateId()) {
				const fallback = remaining[0];
				setActivePlateId(fallback.id);
				setNodes(fallback.nodes);
				setEdges(fallback.edges);
				setIdeaShards(fallback.ideaShards ?? []);
			}
			return `Deleted Holographic Plate "${target.name}".`;
		}

		// switch
		setActivePlateId(target.id);
		setNodes(target.nodes);
		setEdges(target.edges);
		setIdeaShards(target.ideaShards ?? []);
		setSelectedId(null);
		setOpenPortalNodeId(null);
		flashCamSlate(`HOLOGRAPHIC PLATE · ${target.name.toUpperCase()}`);
		logWhisper(
			`✦ Raised Holographic Plate "${target.name}" (${target.nodes.length} nodes)`,
		);
		return `Switched to the "${target.name}" Holographic Plate (${target.nodes.length} nodes).`;
	};

	createEffect(() => {
		const vs = voiceSettings();
		voiceBridge.setVoice(vs.voiceName);
		voiceBridge.setToolsEnabled(vs.voiceToolsEnabled !== false);
		voiceBridge.setThinking(
			vs.voiceThinking === true,
			vs.thinkingBudget ?? 512,
		);
	});

	createEffect(() => {
		soundEngine.setEnabled(sfxEnabled());
	});

	const logWhisper = (text: string) => setWhisper(text);

	const openOrUpdateForecastLedgerPortal = (
		list = forecasts(),
		openModal = true,
	): string => {
		const html = renderForecastLedgerHtml(list);
		const existing = nodes().find(
			(n) =>
				!n.isGhost &&
				n.specialKind === "app-portal" &&
				(n.config.portalTitle === "Forecast Ledger" ||
					n.label === "Forecast Ledger"),
		);
		if (existing) {
			updateNodeConfig(existing.id, {
				portalTitle: "Forecast Ledger",
				portalHtml: html,
				portalMode: "dashboard",
			});
			if (openModal) setOpenPortalNodeId(existing.id);
			return existing.id;
		}
		if (!openModal) return "";
		const cell = findSmartGridCell(nodes(), [2, 2]);
		const portalId = `app-portal-forecast-${Date.now()}`;
		const portalNode: GraphNode = {
			id: portalId,
			componentId: SPECIAL_NODES["app-portal"].fallbackComponentId,
			specialKind: "app-portal",
			category: "display",
			stateIndex: 0,
			region: { label: "Observatory", lng: 0, lat: 0 },
			label: "Forecast Ledger",
			grid: cell,
			turn: 0,
			typeIndex: 0,
			config: {
				portalTitle: "Forecast Ledger",
				portalHtml: html,
				portalMode: "dashboard",
			},
			runtimeState: {
				status: "idle",
				metrics: { entityCount: list.filter((f) => f.status === "active").length },
				lastEvent: "Live Forecast Ledger",
			},
		};
		commitMutation([portalNode], [], [], [], [], "forecast-ledger");
		setOpenPortalNodeId(portalId);
		return portalId;
	};

	const lastForecastNudgedP = new Map<string, number>();
	const premortemAskedIds = new Set<string>();

	const upsertForecasts = (incoming: ForecastHypothesis[]) => {
		if (incoming.length === 0) return;
		const prevById = new Map<string, ForecastHypothesis>();
		for (const f of forecasts()) prevById.set(f.id, f);

		let nextList: ForecastHypothesis[] = [];
		setForecasts((prev) => {
			const map = new Map<string, ForecastHypothesis>();
			for (const f of prev) map.set(f.id, f);
			for (const f of incoming) map.set(f.id, f);
			nextList = [...map.values()]
				.sort((a, b) => b.updatedAt - a.updatedAt)
				.slice(0, 60);
			return nextList;
		});

		// Sync derived epistemic claims (hollow unknown pedestals + amber friction arcs)
		// while preserving any manually added non-forecast epistemic claims.
		const derived = deriveForecastEpistemicClaims(nextList);
		setEpistemicClaims((prev) => [
			...prev.filter((c) => !c.hypothesisId).slice(-20),
			...derived.slice(0, 28),
		]);

		// Keep Forecast Ledger App Portal live if already present on the board
		openOrUpdateForecastLedgerPortal(nextList, false);

		// Quiet-by-default I&W Salience + G2 HUD ARCH glint: only nudge when either a
		// single step OR cumulative 24h shift since the last nudge reaches |Δp| >= 0.15
		// backed by >= 2 independent domains!
		const cutoff24h = Date.now() - 86_400_000;
		for (const f of incoming) {
			if (f.status !== "active") continue;
			const prior = prevById.get(f.id);
			const priorP = prior ? prior.probability : f.baseRate;
			const hist24h = f.probabilityHistory.find((pt) => pt.at >= cutoff24h);
			const p24hAgo = hist24h ? hist24h.p - hist24h.delta : f.baseRate;
			const anchorP = lastForecastNudgedP.has(f.id)
				? (lastForecastNudgedP.get(f.id) as number)
				: Math.abs(f.probability - p24hAgo) >= Math.abs(f.probability - priorP)
					? p24hAgo
					: priorP;
			const shift = detectSignificantShift(
				anchorP,
				f.probability,
				f.independentDomains,
			);
			if (shift.triggered) {
				const gate = shouldNudgeForForecastShift(salience(), shift);
				if (gate.allowed) {
					lastForecastNudgedP.set(f.id, f.probability);
					const sign = shift.delta >= 0 ? "+" : "";
					const pctDelta = Math.round(shift.delta * 100);
					reflectG2Hud(
						"ARCH",
						`I&W ${sign}${pctDelta}pp · ${f.question.slice(0, 24)}`,
						9000,
					);
					soundEngine.playDirectionalFoley("gate_pulse", 0.35);
					logWhisper(
						`High-salience forecast shift (${sign}${pctDelta}pp across ${shift.domainsCount} domains): ${f.question}`,
					);
					voiceBridge.sendOsEvent({
						kind: "forecast_shift",
						summary: `Forecast "${f.question}" shifted ${sign}${pctDelta}pp to ${Math.round(f.probability * 100)}% (${shift.domainsCount} independent domains).`,
					});
				}
			}
			// Quiet 20-second voice pre-mortem trigger when an active forecast crosses >= 65%
			if (
				f.probability >= 0.65 &&
				!premortemAskedIds.has(f.id) &&
				shouldTakeInitiative(salience()).allowed
			) {
				premortemAskedIds.add(f.id);
				voiceBridge.sendOsEvent({
					kind: "forecast_premortem",
					summary: `Quick pre-mortem candidate: we're at ${Math.round(f.probability * 100)}% on "${f.question}". At the next natural breath, ask the pilot: imagine it passed the deadline and we were dead wrong — what's the most likely reason?`,
				});
			}
		}
	};

	const upsertMemories = (incoming: OsMemoryEntry[]) => {
		if (incoming.length === 0) return;
		const enriched = incoming.map((entry) => ({
			...entry,
			tags: entry.tags?.length ? entry.tags : inferMemoryTags(entry),
		}));
		setMemories((prev) => {
			const map = new Map<string, OsMemoryEntry>();
			for (const entry of prev) {
				map.set(entry.key.trim().toLowerCase(), entry);
			}
			for (const entry of enriched) {
				map.set(entry.key.trim().toLowerCase(), entry);
			}
			return [...map.values()]
				.sort((a, b) => b.updatedAt - a.updatedAt)
				.slice(0, 60);
		});
		// Best-effort async embedding enrichment via connected provider
		const llm = primaryLlmNode();
		if (llm?.config.baseUrl) {
			for (const entry of enriched.slice(0, 3)) {
				if (entry.embedding?.length) continue;
				void computeEmbeddingFn({
					data: {
						text: `${entry.key}: ${entry.value}`,
						baseUrl: llm.config.baseUrl,
						apiKey: llm.config.apiKey,
					},
				})
					.then((res) => {
						if (res.ok && res.embedding) {
							const vec = res.embedding;
							setMemories((prev) =>
								prev.map((m) =>
									m.id === entry.id ? { ...m, embedding: vec } : m,
								),
							);
						}
					})
					.catch(() => {});
			}
		}
	};

	const handleAddMemory = (
		key: string,
		value: string,
		category: OsMemoryEntry["category"],
	) => {
		upsertMemories([
			{
				id: `mem-user-${Date.now()}`,
				key,
				value,
				category,
				sourceAgent: "Operator",
				updatedAt: Date.now(),
			},
		]);
		logWhisper(`Saved OS memory: ${key}`);
	};

	const handleDeleteMemory = (id: string) => {
		setMemories((prev) => prev.filter((m) => m.id !== id));
	};

	const recordRuntimeError = (err: OsRuntimeErrorRecord) => {
		setRuntimeErrors((prev) => [...prev.slice(-11), err]);
	};

	const syncDiagnosticsNow = (
		overrideSnapshots?: NodeOutputSnapshot[],
	): OsIncident[] => {
		const res = reconcileOsDiagnostics({
			nodes: nodes(),
			edges: edges(),
			snapshots: overrideSnapshots ?? pipelineSnapshots(),
			previousIncidents: incidents(),
			runtimeErrors: runtimeErrors(),
		});
		setIncidents(res.incidents);

		for (const healed of res.newlyResolved) {
			if (healed.healAttempts > 0) {
				logWhisper(`✓ OS Self-Healed: ${healed.title}`);
				soundEngine.playComplete();
				voiceBridge.sendOsEvent({
					kind: "self_heal",
					summary: `Self-healed ${healed.title}`,
					nodeId: healed.nodeId,
				});
				narrateAsMasterOs(
					`System self-healed: ${healed.title}.`,
					"alert",
					4000,
				);
				upsertMemories([
					{
						id: `mem-heal-${Date.now()}-${healed.id}`,
						key: `healed_${(healed.nodeId ?? "system").slice(0, 28)}`,
						value: `Auto-repaired '${healed.title}' after ${healed.healAttempts} attempt(s).`,
						category: "finding",
						sourceAgent: "OS Kernel",
						updatedAt: Date.now(),
					},
				]);
			}
		}
		return res.incidents;
	};

	const healingIncident = createMemo(
		() => incidents().find((i) => i.status === "healing") ?? null,
	);

	// Live records routed strictly over wired 3D cables into each 3D Holo Display node
	const intelByReader = () => pipelineRecordsByReader();

	// Unified live feed = all records flowing through active generic pipeline nodes + explicit os_publish_intel cards
	const intelFeed = createMemo<WorldIntelItem[]>(() => {
		const combined: WorldIntelItem[] = [];
		const seen = new Set<string>();
		// Prefer downstream display/store/transform records before raw http-source records
		for (const list of Object.values(pipelineRecordsByReader())) {
			for (const item of list) {
				if (seen.has(item.title)) continue;
				seen.add(item.title);
				combined.push(item);
			}
		}
		for (const list of Object.values(pipelineRecordsByNode())) {
			for (const item of list) {
				if (seen.has(item.title)) continue;
				seen.add(item.title);
				combined.push(item);
			}
		}
		for (const item of manualIntel()) {
			if (seen.has(item.title)) continue;
			seen.add(item.title);
			combined.push(item);
		}
		return combined.sort((a, b) => b.timestamp - a.timestamp).slice(0, 48);
	});

	const buildWorkspaceSnapshot = (): PersistedOsWorkspace => {
		const realNodes = nodes().filter((n) => !n.isGhost);
		const realIds = new Set(realNodes.map((n) => n.id));
		return {
			version: 2,
			savedAt: Date.now(),
			nodes: realNodes,
			edges: edges().filter((e) => !e.isGhost),
			memories: memories(),
			intel: intelFeed().slice(0, 60),
			tasks: tasks().slice(-40),
			chatByNode: chatByNode(),
			selectedId: selectedId(),
			incidents: incidents().slice(-30),
			storeBuffers: pipelineEngine.exportStoreBuffers(realIds, 80),
			cronLastRuns: pipelineEngine.exportCronTimestamps(realIds),
			sinkDeliveries: sinkDeliveriesByNode(),
			voiceSettings: voiceSettings(),
			voiceReplyEnabled: voiceReplyEnabled(),
			conversationMode: conversationMode(),
			micSource: micSource(),
			sfxEnabled: sfxEnabled(),
			cinemaCam: cinemaCam(),
			idleEnabled: idleEnabled(),
			autoHealEnabled: autoHealEnabled(),
			idleIntervalSec: idleIntervalSec(),
			announceIdle: announceIdle(),
			runtimeRunning: runtimeRunning(),
			governanceMode: governanceMode(),
			allowDemoFallback: allowDemoFallback(),
			timeMachineCheckpoints: timeMachineCheckpoints(),
			ideaShards: ideaShards(),
			threads: threads(),
			plates: saveCurrentIntoPlates(plates()),
			activePlateId: activePlateId(),
			epistemicClaims: epistemicClaims(),
			forecasts: forecasts(),
			holodeck: holodeck(),
			cognitiveLens: cognitiveLens(),
			ergonomics: ergonomics(),
			roomBridgeUrl: roomBridgeUrl() || undefined,
		};
	};

	const applyPersistedWorkspace = (
		ws: PersistedOsWorkspace,
		resetPipeline: boolean,
	) => {
		if (resetPipeline) {
			pipelineEngine.reset();
			announcedAudioKeys.clear();
			dispatchedSinkKeys.clear();
			narratedIntelKeys.clear();
			narratorSeeded = false;
		}
		setNodes(ws.nodes);
		setEdges(ws.edges);
		setMemories(ws.memories);
		setManualIntel(ws.intel);
		if (ws.tasks) setTasks(ws.tasks);
		if (ws.chatByNode) setChatByNode(ws.chatByNode);
		if (ws.selectedId !== undefined) setSelectedId(ws.selectedId);
		if (ws.incidents) setIncidents(ws.incidents);
		if (ws.storeBuffers) pipelineEngine.hydrateStoreBuffers(ws.storeBuffers);
		if (ws.cronLastRuns) pipelineEngine.hydrateCronTimestamps(ws.cronLastRuns);
		if (ws.sinkDeliveries !== undefined) {
			setSinkDeliveriesByNode(ws.sinkDeliveries ?? {});
		}
		if (ws.voiceSettings) setVoiceSettings(ws.voiceSettings);
		if (ws.voiceReplyEnabled !== undefined) {
			setVoiceReplyEnabled(ws.voiceReplyEnabled);
		}
		if (ws.conversationMode !== undefined) {
			setConversationMode(ws.conversationMode);
		}
		if (ws.micSource) setMicSource(ws.micSource);
		if (ws.sfxEnabled !== undefined) setSfxEnabled(ws.sfxEnabled);
		if (ws.cinemaCam !== undefined) setCinemaCam(ws.cinemaCam);
		if (ws.idleEnabled !== undefined) setIdleEnabled(ws.idleEnabled);
		if (ws.autoHealEnabled !== undefined) {
			setAutoHealEnabled(ws.autoHealEnabled);
		}
		if (ws.idleIntervalSec !== undefined) {
			setIdleIntervalSec(ws.idleIntervalSec);
			setIdleCountdown(ws.idleIntervalSec);
		}
		if (ws.announceIdle !== undefined) setAnnounceIdle(ws.announceIdle);
		if (ws.runtimeRunning !== undefined) setRuntimeRunning(ws.runtimeRunning);
		if (ws.governanceMode) setGovernanceMode(ws.governanceMode);
		if (ws.allowDemoFallback !== undefined) {
			setAllowDemoFallback(ws.allowDemoFallback);
		}
		if (ws.timeMachineCheckpoints && ws.timeMachineCheckpoints.length > 0) {
			setTimeMachineCheckpoints(ws.timeMachineCheckpoints);
		} else {
			recordCheckpoint("Initial Workspace", "hydrate");
		}
		if (ws.ideaShards) setIdeaShards(ws.ideaShards);
		if (ws.threads) setThreads(ws.threads);
		if (ws.plates && ws.plates.length > 0) setPlates(ws.plates);
		if (ws.activePlateId) setActivePlateId(ws.activePlateId);
		if (ws.epistemicClaims) setEpistemicClaims(ws.epistemicClaims);
		if (ws.forecasts) setForecasts(ws.forecasts);
		if (ws.holodeck !== undefined) setHolodeck(ws.holodeck ?? null);
		if (ws.cognitiveLens) setCognitiveLens(ws.cognitiveLens);
		if (ws.ergonomics) setErgonomics(ws.ergonomics);
		if (ws.roomBridgeUrl) setRoomBridgeUrl(ws.roomBridgeUrl);
		setLastSavedAt(ws.savedAt);
		nodeCounter = Math.max(nodeCounter, ws.nodes.length + 25);
	};

	const handleExportWorkspace = () => {
		const json = exportWorkspaceJson(buildWorkspaceSnapshot());
		const blob = new Blob([json], { type: "application/json" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `observatory-os-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		URL.revokeObjectURL(url);
		logWhisper("Exported Observatory Spatial OS workspace snapshot (.json).");
	};

	const handleExportBlueprint = () => {
		const selected = selectedId();
		const bp = extractWorkflowBlueprint(
			nodes(),
			edges(),
			`Observatory Pipeline ${new Date().toISOString().slice(0, 10)}`,
			selected ? [selected] : undefined,
		);
		if (bp.nodes.length === 0) {
			logWhisper("No pipeline nodes available to export as a blueprint.");
			return;
		}
		const blob = new Blob([JSON.stringify(bp, null, 2)], {
			type: "application/json",
		});
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `observatory-pipeline-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		URL.revokeObjectURL(url);
		logWhisper(
			`Exported reusable blueprint "${bp.name}" (${bp.nodes.length} nodes, ${bp.edges.length} links).`,
		);
	};

	const handleImportBlueprint = (rawJson: string) => {
		const bp = parseWorkflowBlueprint(rawJson);
		if (!bp) {
			logWhisper("Invalid pipeline blueprint JSON.");
			return;
		}
		const placed = instantiateBlueprint(bp, nodes(), edges());
		if (placed.nodes.length === 0) {
			logWhisper("Could not merge blueprint — no nodes present in blueprint.");
			return;
		}
		setNodes((prev) => [...prev, ...placed.nodes]);
		setEdges((prev) => [...prev, ...placed.edges]);
		soundEngine.playSpawn();
		logWhisper(
			`Merged blueprint "${bp.name}" (+${placed.nodes.length} nodes, +${placed.edges.length} links).`,
		);
	};

	const handleApplyBlueprintPattern = (patternId: string) => {
		const bp = buildBlueprintFromPattern({
			patternId,
			prefix: `${patternId.split("-")[0]}-${String(Date.now()).slice(-3)}`,
			labelPrefix: "Flow",
		});
		if (!bp) return;
		const placed = instantiateBlueprintSmart(bp, nodes(), edges(), {
			reuseExistingDisplay: true,
			connectToGlobe: true,
		});
		if (placed.nodes.length === 0) {
			logWhisper("Could not stamp blueprint — pattern produced no nodes.");
			return;
		}
		setNodes((prev) => [...prev, ...placed.nodes]);
		setEdges((prev) => [...prev, ...placed.edges]);
		soundEngine.playSpawn();
		logWhisper(
			`Stamped blueprint "${bp.name}" (+${placed.nodes.length} nodes, +${placed.edges.length} links).`,
		);
	};

	const handleImportWorkspace = (rawJson: string) => {
		const parsed = parseImportedWorkspace(rawJson);
		if (!parsed) {
			logWhisper("Could not import snapshot — invalid Observatory JSON file.");
			return;
		}
		applyPersistedWorkspace(parsed, true);
		setAmbientIntelDismissed(false);
		setAmbientIntelIdx(0);
		savePersistedWorkspace(parsed);
		void saveOsState({ data: { stateJson: JSON.stringify(parsed) } });
		soundEngine.playComplete();
		logWhisper(
			`Restored snapshot: ${parsed.nodes.length} nodes, ${parsed.edges.length} links, ${parsed.memories.length} memories.`,
		);
	};

	const activeRunningTask = createMemo(
		() => tasks().find((t) => t.status === "running") ?? null,
	);
	const queuedTaskCount = createMemo(
		() => tasks().filter((t) => t.status === "queued").length,
	);
	const activeAmbientIntel = createMemo(() => {
		const list = intelFeed();
		if (list.length === 0) return null;
		return list[ambientIntelIdx() % list.length] ?? list[0];
	});
	const anyVoiceSpeaking = createMemo(
		() => Boolean(speakingNodeId()) || duplexSpeaking(),
	);
	const autoOsActive = createMemo(
		() => idleEnabled() && !schedulerBusy() && !listening(),
	);

	const resolveVoiceRole = (nodeId: string): string => {
		if (nodeId === "master-os" || nodeId === "os") return "os";
		const node = nodes().find((n) => n.id === nodeId);
		if (!node) return nodeId;
		if (node.specialKind === "audio-output") return "alert";
		if (node.agentPresetId) return node.agentPresetId;
		if (
			node.id === "warden-guard" ||
			node.label.toLowerCase().includes("warden")
		)
			return "warden";
		if (node.id === "architect" || node.label.toLowerCase().includes("biscuit"))
			return "biscuit";
		return "subagent";
	};

	/**
	 * Proactive Master OS voice narrator: speaks concise updates about graph
	 * mutations, incoming intel from any live source, and OS health events
	 * through Kokoro-82M (`alertGain`, driving lip-sync and ducking Moshi).
	 */
	const narrateAsMasterOs = (
		text: string,
		role: "os" | "alert" = "os",
		cooldownMs = 7000,
	) => {
		const clean = text.trim();
		if (!clean) return;
		// J.A.R.V.I.S. Social Timing Rule: Peripheral First, Interrupt Rarely.
		// When a live voice session is active, never interrupt mid-thought —
		// feed the update quietly into Master Core's working memory + G2 glint.
		if (
			voiceBridge.isActive ||
			listening() ||
			duplexSpeaking() ||
			audioMixer.isDuplexSpeaking
		) {
			voiceBridge.sendOsEvent({ kind: role, summary: clean });
			reflectG2Hud("ARCH", clean.slice(0, 36), 4500);
			return;
		}
		if (
			!voiceReplyEnabled() ||
			audioMixer.isAlertSpeaking ||
			dreamStatus()?.quietVoiceActive
		) {
			return;
		}
		const now = Date.now();
		if (now - lastOsNarrationAt < cooldownMs) return;
		lastOsNarrationAt = now;
		void audioMixer.playAlertAudio({
			text: clean,
			role,
			rate: voiceSettings().rate ?? 1.04,
			onStart: () => {
				setSpeakingNodeId("master-os");
				reflectG2Hud("VOX", clean.slice(0, 42), 5000);
			},
			onEnd: () => {
				setSpeakingNodeId((cur) => (cur === "master-os" ? null : cur));
			},
		});
	};

	// Watch live incoming intel from ANY pipeline source and have Master OS
	// announce interesting fresh discoveries with calm rate-limiting.
	createEffect(() => {
		const feed = intelFeed();
		if (feed.length === 0) return;
		if (!narratorSeeded) {
			for (const it of feed) {
				narratedIntelKeys.add(`${it.title}|${it.source}`.toLowerCase());
			}
			narratorSeeded = true;
			return;
		}
		const now = Date.now();
		const fresh = feed.filter(
			(it) => !narratedIntelKeys.has(`${it.title}|${it.source}`.toLowerCase()),
		);
		if (fresh.length === 0) return;
		for (const it of fresh) {
			narratedIntelKeys.add(`${it.title}|${it.source}`.toLowerCase());
		}
		if (narratedIntelKeys.size > 240) {
			const tail = [...narratedIntelKeys].slice(-120);
			narratedIntelKeys.clear();
			for (const k of tail) narratedIntelKeys.add(k);
		}
		if (now - lastIntelNarrationAt < 22_000) return;
		// Skip if an autonomous audio-output node is actively wired on the board —
		// those dedicated announcer nodes already handle live intel voiceouts.
		const hasAudioSink = nodes().some(
			(n) => !n.isGhost && n.specialKind === "audio-output",
		);
		if (hasAudioSink) return;
		const top = fresh[0];
		if (!top) return;
		lastIntelNarrationAt = now;
		const source = top.source ? `${top.source}` : "a live feed";
		narrateAsMasterOs(`New update from ${source}: ${top.title}.`, "os", 6000);
	});

	const speakAsNode = (nodeId: string, text: string, resumeConv = false) => {
		lastOsNarrationAt = Date.now();
		const vs = voiceSettings();
		const role = resolveVoiceRole(nodeId);
		const playDuckedAlert = (neuralAudioDataUrl?: string) => {
			setSpeakingNodeId(nodeId);
			void audioMixer
				.playAlertAudio({
					text,
					neuralAudioDataUrl,
					role,
					voice: vs.voiceName || undefined,
					rate: vs.rate ?? 1.04,
					onStart: () => {
						setSpeakingNodeId(nodeId);
						reflectG2Hud("VOX", `Alert: ${text.slice(0, 34)}`, 5000);
					},
					onEnd: () => {
						setSpeakingNodeId((cur) => (cur === nodeId ? null : cur));
						if (resumeConv && conversationMode() && !listening()) {
							window.setTimeout(() => {
								if (conversationMode() && !voiceBridge.isActive) {
									startVoiceListening();
								}
							}, 380);
						}
					},
				})
				.then((ok) => {
					if (!ok) setSpeakingNodeId(null);
				});
		};

		if (vs.ttsEndpoint?.trim()) {
			void synthesizeOpenAiSpeech({
				data: {
					endpoint: vs.ttsEndpoint.trim(),
					model: vs.ttsModel,
					voice: vs.ttsVoice,
					apiKey: vs.ttsApiKey,
					text,
				},
			})
				.then((res) => {
					playDuckedAlert(res.ok ? res.audioDataUrl : undefined);
				})
				.catch(() => {
					playDuckedAlert(undefined);
				});
			return;
		}
		// Default: routes directly to local Kokoro-82M (mlx-audio) POST /tts
		playDuckedAlert(undefined);
	};

	const stopVoiceSpeaking = () => {
		voiceBridge.bargeIn();
		audioMixer.stopAlerts();
		voiceEngine.stopSpeaking();
		setDuplexSpeaking(false);
		setSpeakingNodeId(null);
	};

	// ----- Glasses-mic voice input (Even G2 → relay → STT → here) -----
	let glassesVoiceCancel = false;

	const startGlassesVoiceListening = async () => {
		glassesVoiceCancel = false;
		setListening(true);
		setMicLevel(0);
		soundEngine.playMicStart();
		logWhisper(
			`🎙 Glasses mic armed via ${glassesRelayUrl()} — speak; the session ends on silence.`,
		);
		const arm = await armGlassesVoice();
		if (!arm.ok) {
			setListening(false);
			logWhisper(arm.error ?? "Could not arm the glasses mic.");
			return;
		}
		const since = Date.now() - 2000;
		const res = await waitForGlassesTranscript({
			since,
			timeoutMs: 45_000,
			onTick: (st) => {
				setMicLevel(st.active ? Math.max(0.1, Math.min(1, st.level)) : 0);
				if (st.finalizing) setInterimTranscript("Transcribing on relay…");
			},
		});
		setListening(false);
		setInterimTranscript("");
		setMicLevel(0);
		if (glassesVoiceCancel) {
			logWhisper("Glasses voice input cancelled.");
			return;
		}
		if (res.ok && res.text) {
			logWhisper(`🎙 Glasses heard: "${res.text}"`);
			enqueueUserGoal(res.text, {
				fromVoice: true,
				speakReply: true,
			});
		} else {
			logWhisper(res.error ?? "Glasses voice input failed.");
		}
	};

	const startVoiceListening = () => {
		setInterimTranscript("");
		const sidecarActive =
			voiceBridge.isConnected &&
			(voiceBridge.sidecarMode === "duplex_cascade" ||
				voiceBridge.sidecarMode === "standby" ||
				voiceBridge.sidecarMode === "loading");
		if (sidecarActive) {
			const targetSrc = micSource() === "glasses" ? "glasses" : "mac";
			const launch = async () => {
				if (voiceBridge.currentSource !== targetSrc) {
					await voiceBridge.setInputSource(targetSrc);
				}
				const res = await voiceBridge.startInput();
				if (res.ok) {
					setListening(true);
					soundEngine.playMicStart();
					const label =
						targetSrc === "glasses"
							? "G2 glasses mic → collaborative voice live"
							: "Mac AudioWorklet → collaborative voice live";
					logWhisper(`🎙 ${label}`);
					reflectG2Hud(
						"VOX",
						targetSrc === "glasses" ? "G2 MIC LIVE" : "MAC MIC LIVE",
						6000,
					);
				} else {
					logWhisper(res.error ?? "Could not start full-duplex voice stream.");
				}
			};
			void launch();
			return;
		}
		if (micSource() === "glasses") {
			void startGlassesVoiceListening();
			return;
		}
		voiceEngine.startListening({
			onStart: () => {
				setListening(true);
				soundEngine.playMicStart();
				logWhisper("🎙 Listening… speak a goal or talk to Observatory OS.");
				reflectG2Hud("VOX", "LISTENING", 6000);
			},
			onInterim: (txt) => {
				setInterimTranscript(txt);
				audioMixer.setMicLevel(Math.max(0.2, micLevel()));
			},
			onLevel: (lvl) => {
				setMicLevel(lvl);
				audioMixer.setMicLevel(lvl);
			},
			onFinal: (spokenText) => {
				setListening(false);
				setInterimTranscript("");
				setMicLevel(0);
				audioMixer.setMicLevel(0);
				enqueueUserGoal(spokenText, {
					fromVoice: true,
					speakReply: true,
				});
			},
			onError: (msg) => {
				setListening(false);
				setInterimTranscript("");
				setMicLevel(0);
				audioMixer.setMicLevel(0);
				logWhisper(msg);
			},
			onEnd: () => {
				setListening(false);
				setMicLevel(0);
				audioMixer.setMicLevel(0);
			},
		});
	};

	const toggleMic = () => {
		if (listening()) {
			if (voiceBridge.isActive) {
				void voiceBridge.stopInput();
			}
			if (micSource() === "glasses") {
				glassesVoiceCancel = true;
				void cancelGlassesVoice();
			}
			voiceEngine.stopListening();
			soundEngine.playMicStop();
			setListening(false);
			setInterimTranscript("");
			setMicLevel(0);
			audioMixer.setMicLevel(0);
			reflectG2Hud("VOX", "IDLE", 2500);
			return;
		}
		startVoiceListening();
	};

	const pulseEdge = (edgeId: string) => {
		seq += 1;
		setEdgePulseCmd({ seq, edgeId });
	};

	const firePortPacket = (port: PortRef) => {
		seq += 1;
		setPacketCmd({ seq, port });
	};

	const setNodeStatus = (
		nodeId: string,
		status: RuntimeStatus,
		lastEvent?: string,
	) => {
		setNodes((prev) =>
			prev.map((n) =>
				n.id === nodeId
					? {
							...n,
							runtimeState: {
								...n.runtimeState,
								status,
								lastEvent: lastEvent ?? n.runtimeState.lastEvent,
								lastUpdatedAt: Date.now(),
							},
						}
					: n,
			),
		);
	};

	const updateNode = (id: string, patch: Partial<GraphNode>) => {
		const modId = activeModuleId();
		if (modId && id !== modId) {
			setNodes((prev) =>
				prev.map((m) => {
					if (m.id !== modId) return m;
					const inner = m.config.moduleInternalNodes ?? [];
					if (!inner.some((n) => n.id === id)) return m;
					return {
						...m,
						config: {
							...m.config,
							moduleInternalNodes: inner.map((n) =>
								n.id === id ? { ...n, ...patch } : n,
							),
						},
					};
				}),
			);
			return;
		}
		setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
	};

	const updateNodeConfig = (id: string, patch: Partial<NodeConfig>) => {
		const applyPatch = (n: GraphNode): GraphNode => ({
			...n,
			config: { ...n.config, ...patch },
			region:
				patch.focusLat !== undefined &&
				patch.focusLng !== undefined &&
				patch.focusLabel
					? {
							label: patch.focusLabel,
							lat: patch.focusLat,
							lng: patch.focusLng,
						}
					: n.region,
		});
		const modId = activeModuleId();
		if (modId && id !== modId) {
			setNodes((prev) =>
				prev.map((m) => {
					if (m.id !== modId) return m;
					const inner = m.config.moduleInternalNodes ?? [];
					if (!inner.some((n) => n.id === id)) return m;
					return {
						...m,
						config: {
							...m.config,
							moduleInternalNodes: inner.map((n) =>
								n.id === id ? applyPatch(n) : n,
							),
						},
					};
				}),
			);
			return;
		}
		setNodes((prev) => prev.map((n) => (n.id === id ? applyPatch(n) : n)));
	};

	const handleStepReader = (nodeId: string, delta: number) => {
		const list = intelByReader()[nodeId] ?? [];
		if (list.length === 0) return;
		const node = nodes().find((n) => n.id === nodeId);
		if (!node) return;
		const cur = node.config.readerStoryIndex ?? 0;
		const next = (((cur + delta) % list.length) + list.length) % list.length;
		manualReaderTouchAt.set(nodeId, Date.now());
		updateNodeConfig(nodeId, { readerStoryIndex: next });
		soundEngine.playRingTick();
	};

	const handleReadReaderStory = (nodeId: string) => {
		const list = intelByReader()[nodeId] ?? [];
		if (list.length === 0) return;
		const node = nodes().find((n) => n.id === nodeId);
		const idx =
			(((node?.config.readerStoryIndex ?? 0) % list.length) + list.length) %
			list.length;
		const story = list[idx];
		if (!story) return;
		const speaker = pickAgentForTask(nodes());
		speakAsNode(
			speaker?.id ?? nodeId,
			`${story.source}: ${story.title}. ${story.summary}`,
			false,
		);
	};

	const handleFocusReaderGlobe = (nodeId: string) => {
		const list = intelByReader()[nodeId] ?? [];
		if (list.length === 0) return;
		const node = nodes().find((n) => n.id === nodeId);
		const idx =
			(((node?.config.readerStoryIndex ?? 0) % list.length) + list.length) %
			list.length;
		const story = list[idx];
		const globe = nodes().find((n) => n.specialKind === "world-globe");
		if (
			!story ||
			!globe ||
			story.lat === undefined ||
			story.lng === undefined
		) {
			return;
		}
		updateNodeConfig(globe.id, {
			focusLat: story.lat,
			focusLng: story.lng,
			focusLabel: story.regionLabel ?? story.title.slice(0, 28),
		});
		setExpandedGlobeId(globe.id);
	};

	// Derive live GeoEntity[] flowing into each 3D World Globe node via connected edges
	// (includes ADS-B aircraft, AIS vessels, AND any geolocated records routed from generic HTTP/Wrangler/Store nodes!)
	const geoEntitiesByGlobe = createMemo<Record<string, GeoEntity[]>>(() => {
		const bySrc = entitiesBySource();
		const pipeGeo = pipelineGeoEntitiesByGlobe();
		const result: Record<string, GeoEntity[]> = {};
		const curEdges = edges();

		for (const node of nodes()) {
			if (node.specialKind !== "world-globe") continue;
			const incomingSources = curEdges
				.filter((e) => e.toNode === node.id && e.toPort === 0)
				.map((e) => e.fromNode);
			const combined: GeoEntity[] = [];
			for (const srcId of incomingSources) {
				const list = bySrc[srcId];
				if (list) combined.push(...list);
			}
			for (const item of pipeGeo[node.id] ?? []) {
				combined.push(item);
			}
			result[node.id] = combined;
		}
		return result;
	});

	// Combined alerts per globe (Recon Scout stream alerts + wired generic pipeline geo pins + explicit LLM os_emit_alert alerts)
	const combinedAlertsByGlobe = createMemo<Record<string, GeoAlert[]>>(() => {
		const streamAlerts = alertsByGlobe();
		const pipeAlerts = pipelineGeoAlertsByGlobe();
		const manual = agentAlerts();
		const out: Record<string, GeoAlert[]> = {};
		for (const n of nodes()) {
			if (n.specialKind !== "world-globe") continue;
			out[n.id] = [
				...(streamAlerts[n.id] ?? []),
				...(pipeAlerts[n.id] ?? []),
				...manual,
			];
		}
		return out;
	});

	const processAudioOutputSinks = (
		curNodes: GraphNode[],
		audioMap: Record<string, WorldIntelItem[]>,
		forceSpeakNodeId?: string,
	) => {
		runAudioOutputSinks(
			curNodes,
			audioMap,
			{
				announcedAudioKeys,
				lastAudioSpeakAt,
				isListening: listening,
				isVoiceReplyEnabled: voiceReplyEnabled,
				setNodeStatus,
				playAlertChime: () => soundEngine.playAlert(),
				speakAsNode,
				logWhisper,
			},
			forceSpeakNodeId,
		);
	};

	const processHttpSinks = async (
		curNodes: GraphNode[],
		sinkMap: Record<string, WorldIntelItem[]>,
		forceNodeId?: string,
	) => {
		await runHttpOutputSinks(
			curNodes,
			sinkMap,
			{
				dispatchedSinkKeys,
				lastSinkDispatchAt,
				sinkFailureStreaks,
				setNodeStatus,
				executeHttpSink: (data) => executeHttpSinkNode({ data }),
				appendSinkDelivery: (nodeId, entry) => {
					setSinkDeliveriesByNode((prev) => ({
						...prev,
						[nodeId]: [entry, ...(prev[nodeId] ?? [])].slice(0, 5),
					}));
				},
				updateNodes: setNodes,
				getEdges: edges,
				pulseEdge,
			},
			forceNodeId,
		);
	};

	const runPipelinePass = async (
		forceNodeTarget?: string | string[],
	): Promise<NodeOutputSnapshot[]> => {
		const curNodes = nodes();
		const curEdges = edges();
		const validNodeIds = new Set<string>();
		const collectIds = (list: GraphNode[]) => {
			for (const n of list) {
				validNodeIds.add(n.id);
				if (n.config.moduleInternalNodes?.length) {
					collectIds(n.config.moduleInternalNodes);
				}
			}
		};
		collectIds(curNodes);
		pipelineEngine.pruneStoreBuffers(validNodeIds);
		for (const map of [
			announcedAudioKeys,
			lastAudioSpeakAt,
			dispatchedSinkKeys,
			lastSinkDispatchAt,
			sinkFailureStreaks,
		]) {
			for (const id of [...map.keys()]) {
				if (!validNodeIds.has(id)) map.delete(id);
			}
		}
		const hasPipelineNodes = curNodes.some(
			(n) =>
				!n.isGhost &&
				(isPipelinePrimitiveKind(n.specialKind) ||
					n.specialKind === "intel-reader-display" ||
					n.specialKind === "audio-output" ||
					n.specialKind === "http-sink" ||
					n.specialKind === "cron-trigger" ||
					n.specialKind === "condition-router" ||
					n.specialKind === "llm-transform"),
		);
		if (!hasPipelineNodes) {
			syncDiagnosticsNow([]);
			return [];
		}

		const forceNodeIds = Array.isArray(forceNodeTarget)
			? forceNodeTarget
			: forceNodeTarget
				? [forceNodeTarget]
				: undefined;

		const llmNode = primaryLlmNode();
		const llmProvider = llmNode
			? {
					providerKind: llmNode.config.providerKind,
					apiSchema: llmNode.config.apiSchema,
					baseUrl: llmNode.config.baseUrl,
					model: llmNode.config.model,
					apiKey: llmNode.config.apiKey,
					apiKeyEnvVar: llmNode.config.apiKeyEnvVar,
				}
			: undefined;

		const res = await pipelineEngine.stepGraph(curNodes, curEdges, {
			forceNodeIds,
			llmProvider,
		});
		if (!res.unchanged) {
			setPipelineRecordsByNode(res.recordsByNode);
			setPipelineRecordsByReader(res.recordsByReader);
			setPipelineRecordsByAudioOutput(res.recordsByAudioOutput);
			setPipelineRecordsByHttpSink(res.recordsByHttpSink);
			setPortalRecordsById(res.recordsByPortal);
			setPendingApprovals(res.pendingApprovals);
			setPipelineGeoEntitiesByGlobe(res.geoEntitiesByGlobe);
			setPipelineGeoAlertsByGlobe(res.geoAlertsByGlobe);
			setPipelineEdgeCounts(res.edgeCountsById);
			setPipelineSnapshots(res.nodeSnapshots);

			// Pillar 1: Deterministic Zero-LLM Evaluation of Pre-Registered Sensor Tripwires & Auto-Resolution Oracles
			const activeFcs = forecasts();
			if (activeFcs.some((f) => f.status === "active")) {
				const det = evaluateForecastTripwiresAndOracles(
					activeFcs,
					res.recordsByNode,
				);
				if (det.updatedForecasts.length > 0) {
					upsertForecasts(det.updatedForecasts);
					for (const tw of det.firedTripwires) {
						const sign = tw.delta >= 0 ? "+" : "";
						logWhisper(
							`⚡ Tripwire [${tw.label}] shifted "${tw.question.slice(0, 42)}" ${sign}${Math.round(tw.delta * 100)}pp -> ${Math.round(tw.nextP * 100)}%`,
						);
						reflectG2Hud(
							"ARCH",
							`TW ${sign}${Math.round(tw.delta * 100)}PP · ${tw.question.slice(0, 20)}`,
							8000,
						);
					}
					for (const ar of det.autoResolved) {
						const qualityTag =
							ar.timeWeightedBrier < 0.15
								? "calibration-emerald"
								: ar.timeWeightedBrier >= 0.25
									? "calibration-amber"
									: "calibration-neutral";
						upsertMemories([
							{
								id: `mem-cal-${ar.forecastId}`,
								key: `Calibration · ${ar.question.slice(0, 40)}`,
								value: `Auto-resolved Outcome=${ar.outcome}, TW-Brier=${ar.timeWeightedBrier.toFixed(3)} (end ${ar.brierScore.toFixed(3)}).`,
								category: "finding",
								sourceAgent: "Oracle Auto-Resolver",
								updatedAt: Date.now(),
								tags: ["calibration", qualityTag],
								importance: 0.88,
							},
						]);
						logWhisper(
							`✦ Oracle auto-resolved "${ar.question.slice(0, 42)}" = ${ar.outcome} (TW-Brier ${ar.timeWeightedBrier.toFixed(3)})`,
						);
					}
					if (det.cascadeTargetIds.length > 0) {
						voiceBridge.sendOsEvent({
							kind: "forecast_cascade",
							summary: `Causal web pulse triggered reassessment on ${det.cascadeTargetIds.length} downstream hypothesis(es).`,
						});
					}
				}
			}
		}

		if (res.statusUpdates.length > 0) {
			const updateById = new Map(
				res.statusUpdates.map((st) => [st.nodeId, st]),
			);
			setNodes((prev) => {
				let changed = false;
				const next = prev.map((n) => {
					const st = updateById.get(n.id);
					if (!st) return n;
					const prevMetrics = n.runtimeState.metrics ?? {};
					const nextMetrics = st.metrics
						? { ...prevMetrics, ...st.metrics }
						: prevMetrics;
					const metricsChanged = Boolean(
						st.metrics &&
							((st.metrics.latencyMs !== undefined &&
								prevMetrics.latencyMs !== st.metrics.latencyMs) ||
								(st.metrics.throughput !== undefined &&
									prevMetrics.throughput !== st.metrics.throughput) ||
								(st.metrics.entityCount !== undefined &&
									prevMetrics.entityCount !== st.metrics.entityCount) ||
								(st.metrics.tokensPerSec !== undefined &&
									prevMetrics.tokensPerSec !== st.metrics.tokensPerSec)),
					);
					if (
						n.runtimeState.status === st.status &&
						n.runtimeState.lastEvent === st.lastEvent &&
						n.runtimeState.error === st.error &&
						!metricsChanged
					) {
						return n;
					}
					changed = true;
					return {
						...n,
						runtimeState: {
							...n.runtimeState,
							status: st.status,
							lastEvent: st.lastEvent,
							error: st.error,
							metrics: nextMetrics,
							lastUpdatedAt: Date.now(),
						},
					};
				});
				return changed ? next : prev;
			});
		}
		if (res.refreshedAny) {
			setAmbientIntelDismissed(false);
			setAmbientIntelIdx(0);
			soundEngine.playUplink();
		}
		for (const eid of res.pulsedEdgeIds) {
			pulseEdge(eid);
		}
		if (res.triggeredAgentGoals.length > 0) {
			for (const trg of res.triggeredAgentGoals) {
				const agent = curNodes.find((n) => n.id === trg.targetAgentId);
				if (!agent) continue;
				const task = createOsTask({
					title: trg.title,
					goal: trg.goal,
					kind: "idle_daemon",
					priority: "normal",
					agent,
					speakReply: false,
				});
				setTasks((prev) => [...prev.slice(-29), task]);
				logWhisper(`⏱ Schedule trigger queued "${trg.title}" → ${agent.label}`);
			}
			void pumpTaskQueue();
		}
		if (!res.unchanged || (forceNodeIds && forceNodeIds.length > 0)) {
			processAudioOutputSinks(curNodes, res.recordsByAudioOutput);
			void processHttpSinks(curNodes, res.recordsByHttpSink);
			syncDiagnosticsNow(res.nodeSnapshots);
		}
		return res.nodeSnapshots;
	};

	// Primary AI Model provider node on the board (for top-bar live connection indicator)
	const primaryLlmNode = createMemo(
		() =>
			nodes().find((n) => n.specialKind === "local-llm-provider") ??
			nodes().find((n) => n.componentId === "llm-inference-server") ??
			null,
	);

	// Automatic Room-Tone sidechain ducking (-18 dB when listening or speaking)
	createEffect(() => {
		const speakingNow =
			listening() || anyVoiceSpeaking() || audioMixer.isAlertSpeaking;
		soundEngine.duckAmbient(speakingNow);
	});

	// Keep the local voice sidecar synced with the board's primary LLM (e.g. MTPLX Qwen 4 35B-A3B)
	createEffect(() => {
		const llm = primaryLlmNode();
		if (!llm) return;
		const baseUrl = llm.config.baseUrl?.trim();
		const model = llm.config.model?.trim();
		if (!baseUrl || !model) return;
		voiceBridge.sendLlmConfig({
			baseUrl,
			model,
			apiKey: llm.config.apiKey,
			providerKind: llm.config.providerKind,
			apiSchema: llm.config.apiSchema,
		});
		void codingBridge.syncLlmConfig({
			baseUrl,
			model,
			apiKey: llm.config.apiKey,
			providerKind: llm.config.providerKind,
			apiSchema: llm.config.apiSchema,
		});
	});

	// Debounced (~800ms) sanitized workspace context push to Master Core voice brain (never secrets)
	createEffect(() => {
		const curNodes = nodes();
		const curEdges = edges();
		const curTasks = tasks();
		const curIncidents = incidents();
		const curIntel = intelFeed();
		const curMem = memories();
		const curShards = ideaShards();
		const curThreads = threads();
		const curPlates = plates();
		const curAttention = spatialAttention();
		const curRecent = recentlyTouchedIds();
		const curPortalId = openPortalNodeId();
		const curPlateName = activePlateName();
		const sel = selectedId();
		const gov = governanceMode();
		const selNodeObj = sel ? curNodes.find((n) => n.id === sel) : undefined;
		const portalNodeObj = curPortalId
			? curNodes.find((n) => n.id === curPortalId)
			: undefined;
		const fullAttention: SpatialAttentionContext = {
			hoveredNodeId: curAttention.hoveredNodeId,
			hoveredNodeLabel: curAttention.hoveredNodeLabel,
			selectedNodeId: sel,
			selectedNodeLabel: selNodeObj?.label ?? null,
			cameraCenterNodes: curAttention.cameraCenterNodes,
			recentlyTouchedIds: curRecent,
			activePortalId: curPortalId,
			activePortalTitle:
				portalNodeObj?.config.portalTitle || portalNodeObj?.label || null,
			g2SelectedNode:
				micSource() === "glasses" ? (selNodeObj?.label ?? null) : null,
			activePlateName: curPlateName,
		};
		const timer = window.setTimeout(() => {
			voiceBridge.sendOsContext({
				nodes: curNodes.slice(0, 24).map((n) => ({
					id: n.id,
					label: n.label,
					kind: n.specialKind ?? n.componentId,
					status: n.runtimeState.status,
				})),
				edges: curEdges.slice(0, 32).map((e) => ({
					from: e.fromNode,
					to: e.toNode,
				})),
				tasks: curTasks.slice(-8).map((t) => ({
					id: t.id,
					title: t.title,
					status: t.status,
				})),
				incidents: curIncidents
					.filter((i) => i.status !== "resolved" && i.status !== "suppressed")
					.slice(0, 8)
					.map((i) => ({
						id: i.id,
						title: i.title,
						message: i.message,
						severity: i.severity,
						nodeId: i.nodeId,
						nodeLabel: i.nodeLabel,
					})),
				headlines: curIntel.slice(0, 8).map((h) => ({
					title: h.title,
					source: h.source,
					summary: h.summary,
					category: h.category,
				})),
				intel: curIntel.slice(0, 12).map((h) => ({
					title: h.title,
					source: h.source,
					summary: h.summary,
					category: h.category,
				})),
				memories: curMem.slice(-12).map((m) => ({
					key: m.key,
					value: m.value,
					category: m.category,
				})),
				forgeMissions: codingMissions()
					.slice(0, 4)
					.map((m) => ({
						id: m.id,
						tier: m.tier,
						title: m.title,
						phase: m.phase,
					})),
				managedTools: managedMcpTools().map((t) => ({
					slug: t.slug,
					mcpUrl: t.mcpUrl,
					status: t.status,
				})),
				lastRollbackPoint: rollbackPoints()[0]?.ref ?? null,
				dreamStatus: (() => {
					const ds = dreamStatus();
					return ds
						? {
								enabled: ds.config.enabled,
								phase: ds.phase,
								quietVoiceActive: ds.quietVoiceActive,
								promoted: ds.stats.promoted,
							}
						: undefined;
				})(),
				dreamJournal: dreamJournal()
					.slice(-8)
					.map((j) => ({
						title: j.title,
						cycleType: j.cycleType,
						status: j.status,
						visualScore: j.visualScore,
					})),
				selectedNode: sel,
				governanceMode: gov,
				spatialAttention: fullAttention,
				ideaShards: curShards.slice(-8).map((s) => ({
					id: s.id,
					title: s.title,
					summary: s.summary,
					stage: s.stage,
					evidenceCount: s.evidence?.length ?? 0,
				})),
				threads: curThreads.slice(-8).map((th) => ({
					id: th.id,
					title: th.title,
					summary: th.summary,
					lifecycle: th.lifecycle,
					nextQuestion: th.nextQuestion,
				})),
				plates: curPlates.map((p) => ({ id: p.id, name: p.name })),
				activePlateName: curPlateName,
				cognitiveLens: cognitiveLens(),
				holodeck: holodeck(),
				epistemicClaims: epistemicClaims()
					.slice(-12)
					.map((c) => ({
						id: c.id,
						statement: c.statement,
						source: c.source,
						status: c.status,
						contradictsIds: c.contradictsIds,
					})),
				forecasts: forecasts()
					.slice(0, 14)
					.map((f) => ({
						id: f.id,
						question: f.question,
						horizon: f.horizon,
						status: f.status,
						baseRate: f.baseRate,
						probability: f.probability,
						delta:
							f.probabilityHistory[f.probabilityHistory.length - 1]?.delta ??
							Number((f.probability - f.baseRate).toFixed(4)),
						independentSourceCount: f.independentSourceCount,
						independentDomains: f.independentDomains,
						missingSignals: f.missingSignals,
						wardenCounterCase: f.wardenCounterCase,
						resolvesAt: f.resolvesAt,
						outcome: f.outcome,
						brierScore: f.brierScore,
					})),
				forecastStats: computeCalibrationStats(forecasts()),
				pilotCadence: formatErgonomicsForBrain(ergonomics()),
				salience: formatSalienceForBrain(salience()),
			});
			void codingBridge.sendDreamContext({
				nodeCount: curNodes.length,
				nodes: curNodes.slice(0, 14).map((n) => ({
					label: n.label,
					kind: n.specialKind ?? n.componentId,
				})),
				incidents: curIncidents
					.filter((i) => i.status !== "resolved")
					.slice(0, 6)
					.map((i) => i.title),
				memories: curMem.slice(-8).map((m) => `${m.key}=${m.value}`),
				managedTools: managedMcpTools().map((t) => t.slug),
			});
		}, 800);
		onCleanup(() => window.clearTimeout(timer));
	});

	// Auto-discover local Ollama / LM Studio / vLLM / llama.cpp & server OpenAI env on startup
	const scanProvidersOnStartup = async () => {
		try {
			const found = await discoverLocalProviders();
			setDiscoveredProviders(found);
			const online = found.find((p) => p.online && p.models.length > 0);
			const llm = primaryLlmNode();
			if (online && llm) {
				setLiveModelOnline(true);
				setAllowDemoFallback(false);
				const savedModel = llm.config.model?.trim();
				const chosenModel =
					savedModel && online.models.includes(savedModel)
						? savedModel
						: online.models[0];
				updateNodeConfig(llm.id, {
					providerKind: online.kind,
					apiSchema: online.apiSchema,
					baseUrl: online.baseUrl,
					model: chosenModel,
					apiKeyEnvVar: online.envKeyConfigured,
				});
				updateNode(llm.id, {
					label: `${online.label.split(" ")[0]} · ${shortModelName(chosenModel, 18)}`,
				});
				setNodeStatus(
					llm.id,
					"idle",
					`LIVE · ${online.baseUrl}/responses (${online.models.length} models)`,
				);
				logWhisper(
					`Connected live AI Model: ${online.label} (${chosenModel}) via OpenAI Responses API.`,
				);
			} else if (llm) {
				setLiveModelOnline(false);
				setNodeStatus(
					llm.id,
					"idle",
					"No local LLM detected · Click Config to connect Ollama / LM Studio / OpenAI",
				);
			}
		} catch {
			// Ignore startup scan error
		}
	};

	// Always-on dual-layer persistence: instant localStorage + atomic disk state
	// (`.observatory/state.json`), flushed immediately on unload/hide.
	let lastPersistedSig = "";
	const flushPersistNow = (syncDisk = true) => {
		if (!workspaceHydrated()) return;
		const snap = buildWorkspaceSnapshot();
		savePersistedWorkspace(snap);
		setLastSavedAt(snap.savedAt);
		if (syncDisk) {
			void saveOsState({ data: { stateJson: JSON.stringify(snap) } });
		}
	};

	let lastPersistedQuickSig = "";
	createEffect(() => {
		const hydrated = workspaceHydrated();
		// Compute a lightweight structural signature before scheduling a snapshot
		// so 1.3s stream status/lastOutput ticks don't trigger buildWorkspaceSnapshot + JSON.stringify GC churn.
		const curNodes = nodes();
		const curEdges = edges();
		const curMemories = memories();
		const curIntel = intelFeed();
		const curTasks = tasks();
		const curChats = chatByNode();
		const curSelected = selectedId();
		const curIncidents = incidents();
		const curSinks = sinkDeliveriesByNode();
		const curVoice = voiceSettings();
		const curVoiceReply = voiceReplyEnabled();
		const curConvMode = conversationMode();
		const curMic = micSource();
		const curSfx = sfxEnabled();
		const curCinema = cinemaCam();
		const curIdle = idleEnabled();
		const curAutoHeal = autoHealEnabled();
		const curIdleInt = idleIntervalSec();
		const curAnnounce = announceIdle();
		const curRuntime = runtimeRunning();
		const curGov = governanceMode();
		const curDemo = allowDemoFallback();
		const curCheckpoints = timeMachineCheckpoints();
		const curShards = ideaShards();
		const curThreads = threads();
		const curPlates = plates();
		const curActivePlate = activePlateId();
		const curClaims = epistemicClaims();
		const curForecasts = forecasts();
		const curHolodeck = holodeck();
		const curLens = cognitiveLens();
		const curErgo = ergonomics();
		const curRoomUrl = roomBridgeUrl();
		if (!hydrated) return;

		// Fast cheap fingerprint that ignores ephemeral node.status / node.lastOutput ticks
		let nodePart = "";
		for (let i = 0; i < curNodes.length; i++) {
			const n = curNodes[i];
			nodePart += `${n.id}:${n.grid[0]},${n.grid[1]},${n.turn},${n.label},${n.config.moduleInternalNodes?.length ?? 0},${n.config.moduleInternalEdges?.length ?? 0}|`;
		}
		const quickSig = `${nodePart}#e${curEdges.length}#m${curMemories.length}#i${curIntel.length}:${curIntel[0]?.id ?? ""}#t${curTasks.length}:${curTasks[curTasks.length - 1]?.status ?? ""}#c${Object.keys(curChats).length}#s${curSelected ?? ""}#inc${curIncidents.length}#sk${Object.keys(curSinks).length}#cp${curCheckpoints.length}#sh${curShards.length}#th${curThreads.length}#pl${curPlates.length}:${curActivePlate}#cl${curClaims.length}#fc${curForecasts.length}:${curForecasts[0]?.updatedAt ?? 0}#hd${curHolodeck ? curHolodeck.id : ""}#ln${curLens}#rb${curRoomUrl}#v${curVoiceReply ? 1 : 0}${curConvMode}${curMic}${curSfx ? 1 : 0}${curCinema ? 1 : 0}${curIdle ? 1 : 0}${curAutoHeal ? 1 : 0}${curIdleInt}${curAnnounce ? 1 : 0}${curRuntime ? 1 : 0}${curGov}${curDemo ? 1 : 0}`;
		if (quickSig === lastPersistedQuickSig && lastPersistedSig !== "") return;

		window.clearTimeout(persistTimer);
		persistTimer = window.setTimeout(() => {
			const snap = buildWorkspaceSnapshot();
			const structuralSig = JSON.stringify({
				nodes: snap.nodes.map((n) => ({
					id: n.id,
					componentId: n.componentId,
					specialKind: n.specialKind,
					agentPresetId: n.agentPresetId,
					label: n.label,
					grid: n.grid,
					turn: n.turn,
					typeIndex: n.typeIndex,
					config: n.config,
				})),
				edges: snap.edges,
				memories: snap.memories,
				intelCount: snap.intel.length,
				intelHead: snap.intel[0]?.id ?? "",
				tasksCount: snap.tasks?.length ?? 0,
				tasksHead:
					snap.tasks?.map((t) => `${t.id}:${t.status}`).join(",") ?? "",
				chatSig: Object.entries(snap.chatByNode ?? {})
					.map(([k, v]) => `${k}:${v.length}`)
					.join(","),
				selectedId: snap.selectedId,
				incidentsCount: snap.incidents?.length ?? 0,
				storeCounts: Object.entries(snap.storeBuffers ?? {})
					.map(([k, v]) => `${k}:${v.length}`)
					.join(","),
				cronRuns: Object.entries(snap.cronLastRuns ?? {})
					.map(([k, v]) => `${k}:${v}`)
					.join(","),
				sinkLogCounts: Object.entries(snap.sinkDeliveries ?? {})
					.map(([k, v]) => `${k}:${v.length}:${v[0]?.at ?? 0}`)
					.join(","),
				voiceSettings: curVoice,
				voiceReplyEnabled: snap.voiceReplyEnabled,
				conversationMode: snap.conversationMode,
				micSource: snap.micSource,
				sfxEnabled: snap.sfxEnabled,
				cinemaCam: snap.cinemaCam,
				idleEnabled: snap.idleEnabled,
				autoHealEnabled: snap.autoHealEnabled,
				idleIntervalSec: snap.idleIntervalSec,
				announceIdle: snap.announceIdle,
				runtimeRunning: snap.runtimeRunning,
				governanceMode: snap.governanceMode,
				allowDemoFallback: snap.allowDemoFallback,
				timeMachineCheckpoints: curCheckpoints.length,
				ideaShards: curShards.map((s) => `${s.id}:${s.stage}`),
				threads: curThreads.map((t) => `${t.id}:${t.lifecycle}`),
				plates: curPlates.map((p) => p.id),
				activePlateId: curActivePlate,
				epistemicClaims: curClaims.map((c) => `${c.id}:${c.status}`),
				forecasts: curForecasts.map(
					(f) => `${f.id}:${f.status}:${f.probability.toFixed(3)}:${f.updatedAt}`,
				),
				holodeckId: curHolodeck?.id ?? null,
				cognitiveLens: curLens,
				ergonomicsUpdatedAt: curErgo.updatedAt,
				roomBridgeUrl: curRoomUrl,
			});
			lastPersistedQuickSig = quickSig;
			if (structuralSig === lastPersistedSig) return;
			lastPersistedSig = structuralSig;

			savePersistedWorkspace(snap);
			setLastSavedAt(snap.savedAt);

			// Atomic disk write to `.observatory/state.json`
			window.clearTimeout(diskPersistTimer);
			diskPersistTimer = window.setTimeout(() => {
				void saveOsState({ data: { stateJson: JSON.stringify(snap) } });
			}, 450);
		}, 240);
	});

	// Live client runtime loop: steps ADS-B & AIS streams, pulses 3D cables, runs Scout anomaly watch
	onMount(() => {
		const localSaved = loadPersistedWorkspace();
		if (localSaved) {
			applyPersistedWorkspace(localSaved, false);
			logWhisper(
				`Restored Observatory OS (${localSaved.nodes.length} nodes · ${localSaved.memories.length} memories).`,
			);
		}
		setWorkspaceHydrated(true);

		// Reconcile with authoritative disk state (`.observatory/state.json`) so state
		// survives cleared browser storage, port switches, and server restarts.
		void loadOsState()
			.then((res) => {
				const diskSaved =
					res.ok && res.stateJson
						? sanitizePersistedWorkspace(JSON.parse(res.stateJson))
						: null;
				if (
					diskSaved &&
					(!localSaved || diskSaved.savedAt > localSaved.savedAt)
				) {
					applyPersistedWorkspace(diskSaved, true);
					savePersistedWorkspace(diskSaved);
					logWhisper(
						`Restored OS from disk (${diskSaved.nodes.length} nodes · ${diskSaved.memories.length} memories).`,
					);
				} else if (
					localSaved &&
					(!diskSaved || localSaved.savedAt > diskSaved.savedAt)
				) {
					void saveOsState({ data: { stateJson: JSON.stringify(localSaved) } });
				}
			})
			.catch(() => {
				// Disk state unreachable — localStorage remains active
			});

		const onBeforeUnload = () => flushPersistNow(true);
		const onVisChange = () => {
			if (document.visibilityState === "hidden") flushPersistNow(true);
		};
		window.addEventListener("beforeunload", onBeforeUnload);
		document.addEventListener("visibilitychange", onVisChange);
		onCleanup(() => {
			window.clearTimeout(diskPersistTimer);
			window.removeEventListener("beforeunload", onBeforeUnload);
			document.removeEventListener("visibilitychange", onVisChange);
		});

		void scanProvidersOnStartup();
		let tickStreamsInFlight = false;
		const tickStreams = async () => {
			if (!runtimeRunning() || tickStreamsInFlight) return;
			tickStreamsInFlight = true;
			try {
				streamPulseTick += 1;
				const curNodes = nodes();
				const curEdges = edges();
				const geoStreamNodes = curNodes.filter(
					(n) =>
						n.specialKind === "adsb-aviation-stream" ||
						n.specialKind === "ais-marine-stream",
				);

				// 1. Execute generic topological DAG pipelines (http-source -> data-transform -> data-store -> 3D Holo Display / World Globe)
				await runPipelinePass();
				if (streamPulseTick % 4 === 0) {
					// Gentle visual heartbeat packets along active pipeline edges
					const recs = pipelineRecordsByNode();
					for (const e of curEdges) {
						if ((recs[e.fromNode]?.length ?? 0) > 0) pulseEdge(e.id);
					}
				}

				// 2. Step live ADS-B & AIS geospatial stream nodes
				if (geoStreamNodes.length > 0) {
					const nextSourceMap: Record<string, GeoEntity[]> = {
						...entitiesBySource(),
					};

					for (const sn of geoStreamNodes) {
						const list = await geoManager.stepStreamNode(sn);
						nextSourceMap[sn.id] = list;
						setNodeStatus(
							sn.id,
							"streaming",
							`Streaming ${list.length} ${sn.specialKind === "adsb-aviation-stream" ? "aircraft" : "vessels"}`,
						);
						for (const e of curEdges) {
							if (e.fromNode === sn.id) pulseEdge(e.id);
						}
					}

					setEntitiesBySource(nextSourceMap);
				}

				// 3. Update connected 3D World Globes (aircraft + vessels + wired world news/seismic events!)
				const liveGlobeEntsMap = geoEntitiesByGlobe();
				const nextAlertsByGlobe: Record<string, GeoAlert[]> = {};
				for (const globe of curNodes) {
					if (globe.specialKind !== "world-globe") continue;
					const globeEnts = liveGlobeEntsMap[globe.id] ?? [];

					if (
						(globe.runtimeState.metrics.entityCount ?? 0) !==
							globeEnts.length ||
						(globeEnts.length > 0 && globe.runtimeState.status !== "streaming")
					) {
						setNodes((prev) =>
							prev.map((n) =>
								n.id === globe.id
									? {
											...n,
											runtimeState: {
												...n.runtimeState,
												status: globeEnts.length > 0 ? "streaming" : "idle",
												metrics: {
													...n.runtimeState.metrics,
													entityCount: globeEnts.length,
												},
												lastEvent:
													globeEnts.length > 0
														? `Tracking ${globeEnts.length} live entities & events`
														: n.runtimeState.lastEvent,
											},
										}
									: n,
							),
						);
					}

					// Check if a Scout Agent is wired to push alerts into this Globe (port 1)
					const alertEdge = curEdges.find(
						(e) => e.toNode === globe.id && e.toPort === 1,
					);
					if (alertEdge && globeEnts.length > 0) {
						const scout = curNodes.find((n) => n.id === alertEdge.fromNode);
						if (scout) {
							const alerts = deriveAlertsFromEntities(scout, globeEnts);
							nextAlertsByGlobe[globe.id] = alerts;
							if (alerts.length > 0) {
								pulseEdge(alertEdge.id);
								for (const ae of curEdges) {
									if (ae.fromNode === scout.id && ae.id !== alertEdge.id) {
										pulseEdge(ae.id);
									}
								}
							}
						}
					}
				}
				if (
					Object.keys(nextAlertsByGlobe).length > 0 ||
					Object.keys(alertsByGlobe()).length > 0
				) {
					setAlertsByGlobe(nextAlertsByGlobe);
				}

				// 4. Gently cycle active headline on wired 3D Holo Reader displays every ~10s
				if (streamPulseTick % 8 === 0) {
					const readerMap = intelByReader();
					const now = Date.now();
					for (const reader of curNodes) {
						if (reader.specialKind !== "intel-reader-display") continue;
						const stories = readerMap[reader.id] ?? [];
						if (stories.length <= 1) continue;
						const lastTouch = manualReaderTouchAt.get(reader.id) ?? 0;
						if (now - lastTouch < 18000) continue;
						const curIdx = reader.config.readerStoryIndex ?? 0;
						updateNodeConfig(reader.id, {
							readerStoryIndex: (curIdx + 1) % stories.length,
						});
					}
				}
			} catch (err) {
				console.error("[Observatory] tickStreams error:", err);
			} finally {
				tickStreamsInFlight = false;
			}
		};

		setVoiceSupported(isVoiceInputSupported());
		voiceBridge.setToolExecutor(async (name, args) => {
			if (name === "os_inspect_workspace") {
				const focus = String(args.focus ?? "all").toLowerCase();
				const parts: string[] = [];
				if (focus === "all" || focus === "nodes") {
					const list = nodes()
						.slice(0, 14)
						.map((n) => `${n.label} (${n.runtimeState.status})`);
					parts.push(`Nodes (${nodes().length}): ${list.join(", ") || "none"}`);
				}
				if (focus === "all" || focus === "incidents") {
					const open = incidents().filter(
						(i) => i.status !== "resolved" && i.status !== "suppressed",
					);
					parts.push(
						`Open incidents (${open.length}): ${
							open
								.slice(0, 5)
								.map((i) => `${i.title}: ${i.message}`)
								.join("; ") || "none"
						}`,
					);
				}
				if (focus === "all" || focus === "tasks") {
					const active = tasks().filter(
						(t) => t.status === "running" || t.status === "queued",
					);
					parts.push(
						`Active tasks (${active.length}): ${
							active
								.slice(0, 5)
								.map((t) => `${t.title} [${t.status}]`)
								.join("; ") || "none"
						}`,
					);
				}
				if (focus === "all" || focus === "intel") {
					parts.push(
						`Latest intel: ${
							intelFeed()
								.slice(0, 5)
								.map((h) => h.title)
								.join("; ") || "none"
						}`,
					);
				}
				if (focus === "all" || focus === "memories") {
					parts.push(
						`Memories (${memories().length}): ${
							memories()
								.slice(-6)
								.map((m) => `${m.key}=${m.value}`)
								.join("; ") || "none"
						}`,
					);
				}
				if (focus === "all" || focus === "dream") {
					const ds = dreamStatus();
					parts.push(
						ds
							? `Dream Mode: ${ds.config.enabled ? "ON" : "OFF"} (${ds.phase}, promoted=${ds.stats.promoted})`
							: "Dream Mode: offline",
					);
				}
				return parts.join("\n");
			}
			if (name === "os_delegate_goal") {
				const goal = String(args.goal ?? "").trim();
				const title = String(args.title ?? goal.slice(0, 40)).trim();
				if (!goal) return "No goal provided.";
				setIdleCountdown(idleIntervalSec());
				reflectG2Hud("ARCH", title.slice(0, 36), 8000);
				enqueueUserGoal(goal, {
					fromVoice: true,
					speakReply: false,
					keepDuplexAlive: true,
				});
				return `Delegated to Biscuit: "${title}". It is now queued/running on the 3D board.`;
			}
			if (name === "os_remember") {
				const key = String(args.key ?? "").trim();
				const value = String(args.value ?? "").trim();
				const rawCat = String(args.category ?? "fact").toLowerCase();
				const category = (
					rawCat === "preference" || rawCat === "watch" || rawCat === "finding"
						? rawCat
						: "fact"
				) as OsMemoryEntry["category"];
				if (!key || !value) return "Both key and value are required.";
				upsertMemories([
					{
						id: `mem-voice-${Date.now()}`,
						key,
						value,
						category,
						sourceAgent: "Observatory OS",
						updatedAt: Date.now(),
					},
				]);
				return `Saved memory "${key}" = "${value}" (${category}).`;
			}
			if (name === "os_recall") {
				const query = String(args.query ?? "").trim();
				const hits = retrieveHybridMemories(memories(), query, {
					limit: 5,
					minScore: 0.15,
				});
				if (hits.length === 0) return `No memories found matching "${query}".`;
				triggerMemoryRecall(hits[0].entry.id, hits[0].entry.key);
				return hits
					.map((h) => `${h.entry.key} (${h.entry.category}): ${h.entry.value}`)
					.join("\n");
			}
			if (name === "os_focus_camera") {
				if (
					typeof args.density === "string" &&
					(args.density === "minimal" ||
						args.density === "balanced" ||
						args.density === "cinema")
				) {
					setVisualDensity(args.density);
				}
				if (typeof args.skyView === "boolean") {
					setSkyViewActive(args.skyView);
				}
				if (typeof args.slot === "number" && args.slot >= 1 && args.slot <= 4) {
					triggerCamSlot(Math.round(args.slot) as 1 | 2 | 3 | 4, false);
				}
				if (typeof args.node === "string" && args.node.trim()) {
					const q = args.node.trim().toLowerCase();
					const hit = nodes().find(
						(n) =>
							n.id.toLowerCase() === q || n.label.toLowerCase().includes(q),
					);
					if (hit) {
						setSelectedId(hit.id);
						return `Focused camera on ${hit.label}.`;
					}
					return `Could not find node matching "${args.node}".`;
				}
				return "Updated camera and view settings.";
			}
			if (name === "os_convene_council") {
				const topic =
					String(args.topic ?? "").trim() || "Current workspace priorities";
				handleConveneCouncil(topic);
				return `Convened Spatial Council to discuss: ${topic}.`;
			}
			if (name === "os_tidy_board") {
				handleTidyBoard();
				return "Tidied and auto-laid out all nodes on the 3D board.";
			}
			if (name === "os_approve_pending") {
				const approved = Boolean(args.approved);
				const gp = ghostProposal();
				if (gp) {
					if (approved) approveGhost();
					else setGhostProposal(null);
					return approved
						? `Approved ghost blueprint: ${gp.summary}.`
						: "Rejected ghost blueprint.";
				}
				const gate = pendingApprovals()[0];
				if (gate?.id.includes("::")) {
					const [gateId, itemId] = gate.id.split("::");
					if (approved) pipelineEngine.approveGate(gateId, itemId);
					else pipelineEngine.rejectGate(gateId, itemId);
					void runPipelinePass();
					return approved
						? "Approved pending approval gate item."
						: "Rejected pending approval gate item.";
				}
				return "Nothing is currently waiting for approval.";
			}
			if (name === "os_web_search") {
				const query = String(args.query ?? "").trim();
				if (!query) return "Search query is empty.";
				try {
					const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
					const res = await executeHttpSourceNode({
						data: { url, method: "GET" },
					});
					const body =
						res.ok && res.payloadJson
							? (JSON.parse(res.payloadJson) as Record<string, unknown>)
							: undefined;
					const abstract =
						typeof body?.AbstractText === "string"
							? body.AbstractText.trim()
							: "";
					const topics = Array.isArray(body?.RelatedTopics)
						? (body.RelatedTopics as Array<{ Text?: string }>)
								.flatMap((t) =>
									typeof t?.Text === "string" && t.Text.trim()
										? [t.Text.trim()]
										: [],
								)
								.slice(0, 4)
						: [];
					if (abstract || topics.length > 0) {
						return [abstract, ...topics].filter(Boolean).join("\n");
					}
					return `No instant summary returned for "${query}". You can call os_delegate_goal to run a deeper search.`;
				} catch (err) {
					return `Search failed: ${err instanceof Error ? err.message : "unknown error"}`;
				}
			}
			if (name === "os_start_briefing") {
				const cue = String(args.cue ?? "start").toLowerCase() as
					| "start"
					| "next"
					| "skip"
					| "fix";
				voiceBridge.sendBriefingCommand(cue);
				return `Briefing action '${cue}' triggered.`;
			}
			if (name === "os_crystallize_shard") {
				const action = String(args.action ?? "list").toLowerCase();
				if (action === "list") {
					const list = ideaShards().filter((s) => s.stage !== "solid");
					if (list.length === 0) return "No floating Idea Shards right now.";
					return list
						.map(
							(s) =>
								`[${s.stage.toUpperCase()}] ${s.title}: ${s.summary}${s.evidence?.length ? ` (${s.evidence.length} findings)` : ""}`,
						)
						.join("\n");
				}
				if (action === "create_vapor") {
					const title = String(args.title ?? "New Idea").trim();
					const summary = String(args.summary ?? title).trim();
					const goal =
						typeof args.goal === "string" ? args.goal.trim() : undefined;
					const sh: IdeaShard = {
						id: `shard-${Date.now()}`,
						title,
						summary,
						stage: "vapor",
						confidence: 0.9,
						goal,
						createdAt: Date.now(),
						updatedAt: Date.now(),
					};
					precipitateIdeaShards([sh]);
					return `Precipitated Vapor Idea Shard "${title}". Pathfinder is quietly checking evidence in the background.`;
				}
				const q = String(args.shardIdOrTitle ?? args.title ?? "")
					.trim()
					.toLowerCase();
				const hit =
					ideaShards().find(
						(s) =>
							s.id.toLowerCase() === q || s.title.toLowerCase().includes(q),
					) ??
					ideaShards()
						.filter((s) => s.stage !== "solid")
						.at(-1);
				if (!hit) return "No matching Idea Shard found.";
				if (action === "dismiss") {
					setIdeaShards((prev) => prev.filter((s) => s.id !== hit.id));
					return `Dismissed Idea Shard "${hit.title}".`;
				}
				if (action === "enrich_liquid") {
					const updated = await enrichShardToLiquid(hit);
					return `Enriched "${updated.title}" to Liquid: ${(updated.evidence ?? []).join(" | ")}`;
				}
				if (action === "commit_solid") {
					const commitAs = args.commitAs === "portal" ? "portal" : "pipeline";
					return commitShardToSolid(hit, commitAs);
				}
				return `Unknown shard action: ${action}`;
			}
			if (name === "os_manage_thread") {
				const action = String(args.action ?? "list").toLowerCase();
				if (action === "list") {
					const list = threads();
					if (list.length === 0)
						return "No Curiosity Threads in Memory Sky yet.";
					return list
						.map(
							(th) =>
								`[${th.lifecycle}] ${th.title}: ${th.summary}${th.nextQuestion ? ` (Next: ${th.nextQuestion})` : ""}`,
						)
						.join("\n");
				}
				if (action === "match") {
					const q = String(args.title ?? args.summary ?? "").trim();
					const hits = matchCuriosityThreads(threads(), q, 4);
					if (hits.length === 0)
						return `No existing Curiosity Threads match "${q}".`;
					triggerMemoryRecall(hits[0].thread.id, hits[0].thread.title);
					return hits
						.map(
							(h) =>
								`[${h.thread.lifecycle}] ${h.thread.title}: ${h.thread.summary}`,
						)
						.join("\n");
				}
				const title = String(args.title ?? "Curiosity Thread").trim();
				const summary = String(args.summary ?? title).trim();
				const rawLc = String(
					args.lifecycle ?? (action === "advance" ? "active" : "spark"),
				).toLowerCase();
				const lifecycle = (
					[
						"spark",
						"exploring",
						"active",
						"waiting_on_you",
						"dormant",
					].includes(rawLc)
						? rawLc
						: "spark"
				) as CuriosityThread["lifecycle"];
				upsertCuriosityThreads([
					{
						title,
						summary,
						lifecycle,
						nextQuestion:
							typeof args.nextQuestion === "string"
								? args.nextQuestion
								: undefined,
					},
				]);
				return `Updated Curiosity Thread "${title}" (${lifecycle}) in Memory Sky.`;
			}
			if (name === "os_sculpt_portal") {
				const instruction = String(args.instruction ?? "").trim();
				if (!instruction)
					return "Please tell me how you want to sculpt the App Portal.";
				const portalTitle =
					typeof args.portalTitle === "string" ? args.portalTitle : undefined;
				return await sculptAppPortal(instruction, portalTitle);
			}
			if (name === "os_switch_plate") {
				const action = String(args.action ?? "list").toLowerCase() as
					| "list"
					| "switch"
					| "create"
					| "delete";
				return switchHolographicPlate(
					action,
					typeof args.name === "string" ? args.name : undefined,
					typeof args.description === "string" ? args.description : undefined,
				);
			}
			if (name === "os_forge_connector") {
				const connector = String(args.connector ?? "mcp-connector").trim();
				const spec = String(args.specification ?? "").trim();
				if (!spec)
					return "Please describe what the connector should read or draft.";
				void codingBridge.deployMission({
					tier: "mcp_tool",
					title: `MCP Connector: ${connector}`,
					specification: `${spec}\nWarden Containment Rule: Read/research/draft operations may run autonomously; any send/delete/write/spend action MUST require explicit Warden approval.`,
					userInitiated: true,
				});
				reflectG2Hud("ARCH", `FORGE MCP: ${connector.slice(0, 18)}`, 6000);
				recordDeskRevealIfAway("MCP", connector);
				return `Deployed Forge Tier 2 MCP connector mission for "${connector}" under Warden containment.`;
			}
			if (name === "os_vision_glance") {
				const source = args.source === "screen" ? "screen" : "camera";
				const question =
					typeof args.question === "string" ? args.question : undefined;
				const action =
					args.action === "pipeline" || args.action === "inspect"
						? args.action
						: "shard";
				return await runVisionGlance(source, question, action);
			}
			if (name === "os_room_lighting") {
				const scene = (
					[
						"eclipse",
						"warm_tungsten",
						"approval_pulse",
						"daylight",
						"midnight",
					].includes(String(args.scene))
						? String(args.scene)
						: "warm_tungsten"
				) as RoomLightingScene;
				const dur =
					typeof args.durationMin === "number" ? args.durationMin : undefined;
				if (scene === "eclipse") {
					setVisualDensity("minimal");
					setErgonomics((p) => adaptCadenceFromSignal(p, "eclipse"));
					flashCamSlate(`FOCUS ECLIPSE${dur ? ` · ${dur} MIN` : ""}`);
				} else if (scene === "approval_pulse") {
					soundEngine.playDirectionalFoley("gate_pulse", 0);
				}
				const res = await triggerRoomLightingBridge(roomBridgeUrl(), scene, {
					durationMin: dur,
				});
				return res.detail;
			}
			if (name === "os_holodeck_simulate") {
				const action = (
					["start", "poke_variable", "status", "clear"].includes(
						String(args.action),
					)
						? String(args.action)
						: "start"
				) as "start" | "poke_variable" | "status" | "clear";
				return await runHolodeckSimulation(
					action,
					typeof args.question === "string" ? args.question : undefined,
					typeof args.variable === "string" ? args.variable : undefined,
					typeof args.value === "string" ? args.value : undefined,
				);
			}
			if (name === "os_forecast_ledger") {
				const action = String(args.action ?? "list").toLowerCase();
				const list = forecasts();
				const active = list.filter((f) => f.status === "active");
				const stats = computeCalibrationStats(list);
				if (action === "open_portal") {
					openOrUpdateForecastLedgerPortal(list, true);
					return `Opened the Forecast Ledger App Portal (${active.length} active hypotheses, ${stats.resolvedCount} resolved${stats.brierSkillScore !== null ? `, Brier Skill Score ${(stats.brierSkillScore * 100).toFixed(1)}%` : ""}).`;
				}
				if (action === "holodeck") {
					const q = String(args.query ?? "").trim().toLowerCase();
					const target =
						active.find(
							(f) =>
								f.id.toLowerCase() === q ||
								(q && f.question.toLowerCase().includes(q)),
						) ??
						[...active].sort(
							(a, b) =>
								Math.abs(b.probability - b.baseRate) -
								Math.abs(a.probability - a.baseRate),
						)[0];
					if (!target) {
						return "No active forecast hypotheses yet to project into the Holodeck.";
					}
					const sim = buildForecastHolodeck(target);
					setHolodeck(sim);
					soundEngine.playDirectionalFoley("shard_chime", 0.45);
					return `Projected "${target.question}" (P=${Math.round(target.probability * 100)}%) into 3 Holodeck branches: Baseline, Escalation, and Warden Tail Risk.`;
				}
				if (action === "log_pilot_estimate") {
					const q = String(args.query ?? "").trim().toLowerCase();
					const target =
						active.find(
							(f) =>
								f.id.toLowerCase() === q ||
								(q && f.question.toLowerCase().includes(q)),
						) ?? active[0];
					if (!target) return "No active forecast hypothesis to log a pilot estimate on.";
					const rawP = Number(args.probability);
					if (!Number.isFinite(rawP)) return "Specify a probability between 1% and 99%.";
					const normP = clampProbability(rawP > 1 ? rawP / 100 : rawP);
					upsertForecasts([
						{
							...target,
							pilotEstimate: {
								p: normP,
								updatedAt: Date.now(),
								note:
									typeof args.premortem === "string"
										? args.premortem.trim()
										: undefined,
							},
							updatedAt: Date.now(),
						},
					]);
					return `Logged Pilot estimate ${Math.round(normP * 100)}% vs Observatory ${Math.round(target.probability * 100)}% on "${target.question}".`;
				}
				if (action === "log_premortem") {
					const q = String(args.query ?? "").trim().toLowerCase();
					const target =
						active.find(
							(f) =>
								f.id.toLowerCase() === q ||
								(q && f.question.toLowerCase().includes(q)),
						) ?? active[0];
					if (!target) return "No active forecast hypothesis to attach a pre-mortem to.";
					const pm = String(args.premortem ?? "").trim();
					if (!pm) return "Provide the pre-mortem reasoning.";
					const extraSig = String(args.missingSignal ?? "").trim();
					const nextMissing = extraSig
						? [...new Set([...(target.missingSignals ?? []), extraSig])].slice(0, 6)
						: target.missingSignals;
					upsertForecasts([
						{
							...target,
							wardenCounterCase: target.wardenCounterCase
								? `${target.wardenCounterCase} | Pilot Pre-Mortem: ${pm}`
								: `Pilot Pre-Mortem: ${pm}`,
							falsificationTrigger: target.falsificationTrigger || pm,
							missingSignals: nextMissing,
							updatedAt: Date.now(),
						},
					]);
					return `Recorded Pilot pre-mortem on "${target.question}"${extraSig ? ` and spawned hollow unknown pedestal for "${extraSig}"` : ""}.`;
				}
				if (action === "run_cycle") {
					void triggerIdleMissionNow(true);
					return "Triggered an immediate I&W Idle Intelligence Cycle.";
				}
				if (active.length === 0 && stats.resolvedCount === 0) {
					return "No active forecast hypotheses yet. Idle Mind will formulate falsifiable forecasts as multi-domain signals converge.";
				}
				const bss =
					stats.brierSkillScore !== null
						? `Rolling Brier Skill Score: ${(stats.brierSkillScore * 100).toFixed(1)}% across ${stats.resolvedCount} resolved.`
						: `${stats.resolvedCount} resolved forecasts so far.`;
				const top = active
					.slice(0, 5)
					.map(
						(f) =>
							`"${f.question}" P=${Math.round(f.probability * 100)}% (base ${Math.round(f.baseRate * 100)}%, ${f.independentSourceCount} indep. sources)`,
					)
					.join("; ");
				return `${active.length} active hypotheses. ${bss}${top ? ` Top: ${top}.` : ""}`;
			}
			if (name === "os_epistemic_map") {
				const action = String(args.action ?? "list").toLowerCase();
				if (action === "list" || action === "brief_changes") {
					const list = epistemicClaims();
					if (list.length === 0) return "No epistemic claims mapped yet.";
					const contested = list.filter((c) => c.status === "contested");
					const unknowns = list.filter((c) => c.status === "unknown");
					return `${list.length} claims total. ${contested.length} contested friction arc(s): ${
						contested
							.slice(0, 3)
							.map((c) => c.statement)
							.join("; ") || "none"
					}. ${unknowns.length} hollow unknown pedestal(s): ${
						unknowns
							.slice(0, 3)
							.map((c) => c.statement)
							.join("; ") || "none"
					}.`;
				}
				const statement = String(args.statement ?? "").trim();
				const source = String(args.source ?? "Conversation").trim();
				if (action === "fill_gap") {
					const gap =
						epistemicClaims().find(
							(c) =>
								c.status === "unknown" &&
								(!statement ||
									c.statement.toLowerCase().includes(statement.toLowerCase())),
						) ?? epistemicClaims().find((c) => c.status === "unknown");
					if (!gap) return "No hollow unknown pedestals to fill.";
					enqueueUserGoal(
						`Send Pathfinder to verify and fill this epistemic unknown gap: "${gap.statement}"`,
						{ fromVoice: true, speakReply: false, keepDuplexAlive: true },
					);
					return `Dispatched Pathfinder to verify unknown pedestal: "${gap.statement}".`;
				}
				if (!statement) return "Statement is required.";
				const now = Date.now();
				if (action === "add_unknown") {
					const unk: EpistemicClaim = {
						id: `claim-${now}`,
						statement,
						source,
						confidence: 0,
						status: "unknown",
						createdAt: now,
						updatedAt: now,
					};
					setEpistemicClaims((prev) => [...prev.slice(-39), unk]);
					soundEngine.playDirectionalFoley("shard_chime", 0.3);
					return `Placed hollow unknown pedestal: "${statement}".`;
				}
				if (action === "add_contradiction") {
					const q = String(args.contradictsStatement ?? "").toLowerCase();
					const target = epistemicClaims().find((c) =>
						q ? c.statement.toLowerCase().includes(q) : true,
					);
					const newId = `claim-${now}`;
					const contested: EpistemicClaim = {
						id: newId,
						statement,
						source,
						confidence: 0.7,
						status: "contested",
						contradictsIds: target ? [target.id] : [],
						createdAt: now,
						updatedAt: now,
					};
					setEpistemicClaims((prev) =>
						[
							...prev.map((c) =>
								target && c.id === target.id
									? {
											...c,
											status: "contested" as const,
											contradictsIds: [...(c.contradictsIds ?? []), newId],
											updatedAt: now,
										}
									: c,
							),
							contested,
						].slice(-40),
					);
					soundEngine.playDirectionalFoley("gate_pulse", 0.4);
					return `Wired glowing amber friction arc between "${statement}" (${source}) and "${target?.statement ?? "prior claim"}".`;
				}
				const claim: EpistemicClaim = {
					id: `claim-${now}`,
					statement,
					source,
					confidence: 0.85,
					status: "verified",
					createdAt: now,
					updatedAt: now,
				};
				setEpistemicClaims((prev) => [...prev.slice(-39), claim]);
				return `Added verified claim to Epistemic Observatory: "${statement}" (${source}).`;
			}
			if (name === "os_cognitive_mirror") {
				const mode = (
					["rubber_duck", "lens", "steelman", "reset"].includes(
						String(args.mode),
					)
						? String(args.mode)
						: "lens"
				) as "rubber_duck" | "lens" | "steelman" | "reset";
				return applyCognitiveLens(
					mode,
					typeof args.lens === "string"
						? (args.lens as CognitiveLens)
						: undefined,
					typeof args.assumption === "string" ? args.assumption : undefined,
				);
			}
			if (name === "os_hand_gestures") {
				return await toggleHandGestures(Boolean(args.enabled));
			}
			if (name === "os_pilot_ergonomics") {
				const action = String(args.action ?? "inspect").toLowerCase();
				if (action === "inspect") {
					return `Pilot Ergonomics: ${formatErgonomicsForBrain(ergonomics())}`;
				}
				if (action === "tune") {
					setErgonomics((prev) => ({
						...prev,
						preferredVerbosity:
							args.verbosity === "terse" ||
							args.verbosity === "balanced" ||
							args.verbosity === "expansive"
								? args.verbosity
								: prev.preferredVerbosity,
						humorLevel:
							typeof args.humor === "number"
								? Math.max(0, Math.min(1, args.humor))
								: prev.humorLevel,
						updatedAt: Date.now(),
					}));
					return `Tuned pilot cadence: ${formatErgonomicsForBrain(ergonomics())}`;
				}
				const topic =
					typeof args.topic === "string" && args.topic.trim()
						? args.topic.trim()
						: ergonomics().frictionPatterns[0]?.label ||
							"Daily Comparison Dashboard";
				return await synthesizeMicroTool(topic);
			}
			if (name === "os_cockpit_mode") {
				const on = Boolean(args.enabled);
				setZeroChromeMode(on);
				flashCamSlate(on ? "ZERO-CHROME COCKPIT · PURE 3D" : "HUD RESTORED");
				return on
					? "Entered Zero-Chrome Cockpit Mode. All floating HUD panels are hidden; press Z or ask me to bring the HUD back anytime."
					: "Restored the Observatory HUD.";
			}
			if (name === "os_gravity_mount") {
				const kind =
					args.kind === "markdown_vault" ? "markdown_vault" : "git_repos";
				const p = typeof args.path === "string" ? args.path : undefined;
				if (kind === "markdown_vault") {
					const res = await mountMarkdownVaultFn({ data: { vaultDir: p } });
					if (!res.ok) return res.error ?? "Failed mounting markdown vault.";
					upsertMemories(res.notes);
					triggerMemoryRecall(res.notes[0]?.id, res.notes[0]?.key);
					soundEngine.playDirectionalFoley("shard_chime", 0);
					return `Mounted ${res.notes.length} markdown notes from ${res.vaultDir} straight into Memory Sky.`;
				}
				const res = await scanLocalGitReposFn({ data: { rootDir: p } });
				if (!res.ok)
					return res.error ?? "Failed scanning local git repositories.";
				if (args.createPlates && res.repos.length > 0) {
					for (const repo of res.repos.slice(0, 4)) {
						const exists = plates().some(
							(pl) => pl.name.toLowerCase() === repo.name.toLowerCase(),
						);
						if (!exists) {
							setPlates((prev) => [
								...prev,
								{
									id: `plate-git-${repo.name}-${Date.now()}`,
									name: repo.name,
									description: `${repo.path} (${repo.branch})`,
									nodes: createStarterNodes(),
									edges: createStarterEdges(),
									ideaShards: [],
									savedAt: Date.now(),
								},
							]);
						}
					}
				}
				return `Found ${res.repos.length} git repos in ${res.rootDir}: ${
					res.repos
						.slice(0, 5)
						.map(
							(r) =>
								`${r.name} [${r.branch}${r.dirtyCount ? `, ${r.dirtyCount} dirty` : ""}]`,
						)
						.join("; ") || "none"
				}.`;
			}
			if (name === "os_archive_patina") {
				const action =
					args.action === "archive_stale" ? "archive_stale" : "inspect";
				const hours =
					typeof args.thresholdHours === "number" ? args.thresholdHours : 168;
				if (action === "inspect") {
					const aged = nodes()
						.map((n) => ({ label: n.label, patina: computeNodePatina(n) }))
						.filter((x) => x.patina >= 0.25)
						.sort((a, b) => b.patina - a.patina);
					if (aged.length === 0)
						return "Every node on the table is fresh; zero patina buildup.";
					return `Aging nodes: ${aged
						.slice(0, 6)
						.map((a) => `${a.label} (${Math.round(a.patina * 100)}% patina)`)
						.join(", ")}.`;
				}
				const stale = findArchiveEligibleNodes(nodes(), hours);
				if (stale.length === 0)
					return `No untouched nodes older than ${hours} hours to archive.`;
				const mems = stale.map(nodeToArchiveMemory);
				const staleIds = new Set(stale.map((n) => n.id));
				upsertMemories(mems);
				setNodes((prev) => prev.filter((n) => !staleIds.has(n.id)));
				setEdges((prev) =>
					prev.filter(
						(e) => !staleIds.has(e.fromNode) && !staleIds.has(e.toNode),
					),
				);
				soundEngine.playDirectionalFoley("shard_chime", 0);
				return `Drifted ${stale.length} untouched node(s) upward into the Memory Sky archive.`;
			}
			return `Unhandled tool: ${name}`;
		});
		voiceBridge.setCallbacks({
			onConnectionChange: (_connected, mode, detail) => {
				setVoiceSidecarMode(mode);
				if (mode === "duplex_cascade") {
					logWhisper(
						`🎙 Collaborative voice online: ${detail ?? "Pipecat + faster-whisper + Kyutai Pocket TTS"}`,
					);
				}
			},
			onLevel: (lvl) => {
				setMicLevel(lvl);
			},
			onSpeakingChange: (sp) => {
				setDuplexSpeaking(sp);
			},
			onSpeechStart: () => {
				// 40ms zero-latency conversational breath cue!
				setListening(true);
				soundEngine.playMicStart();
			},
			onBargeIn: () => {
				setInterimTranscript("");
				setErgonomics((p) => adaptCadenceFromSignal(p, "barge_in"));
				reflectG2Hud("VOX", "LISTENING", 4000);
			},
			onAssistantToken: (tok) => {
				setInterimTranscript((prev) => `${prev}${tok}`.slice(-140));
			},
			onAssistantDone: () => {
				// Clear live streaming caption gently if user isn't speaking
			},
			onUserTranscript: (ev) => {
				const tag = ev.source === "glasses" ? "G2" : "Mac";
				const lat = ev.latencyMs ? ` (${ev.latencyMs}ms)` : "";
				logWhisper(`🎙 ${tag} heard${lat}: "${ev.text}"`);
				setInterimTranscript(ev.text);
				reflectG2Hud("VOX", ev.text.slice(0, 42), 5000);

				// In duplex_cascade mode, Layer-1 MTPLX emits explicit `os_action`
				// and Layer-2 emits `os_implicit_action` — never double-trigger here!
				if (voiceSidecarMode() === "duplex_cascade") return;

				// Fallback classifier only when sidecar is in standby mode
				const llm = primaryLlmNode();
				void classifyUtteranceIntent(ev.text, {
					baseUrl: llm?.config.baseUrl,
					model: llm?.config.model,
					apiKey: llm?.config.apiKey,
				}).then((cls) => {
					if (cls.intent === "goal") {
						setIdleCountdown(idleIntervalSec());
						reflectG2Hud("ARCH", `Planning: ${ev.text.slice(0, 32)}`, 8000);
						enqueueUserGoal(ev.text, {
							fromVoice: true,
							speakReply: false,
							keepDuplexAlive: true,
						});
					}
				});
			},
			onOsAction: ({ title, goal }) => {
				setIdleCountdown(idleIntervalSec());
				reflectG2Hud("ARCH", title.slice(0, 36), 8000);
				enqueueUserGoal(goal, {
					fromVoice: true,
					speakReply: false,
					keepDuplexAlive: true,
				});
			},
			onImplicitAction: ({ mode, title, goal, rationale }) => {
				if (mode === "execute") {
					setIdleCountdown(idleIntervalSec());
					logWhisper(`✦ Team initiative → Biscuit: ${title}`);
					reflectG2Hud("ARCH", title.slice(0, 36), 7000);
					enqueueUserGoal(goal, {
						fromVoice: true,
						priority: "normal",
						speakReply: false,
						keepDuplexAlive: true,
					});
				} else {
					logWhisper(
						`✦ Suggestion: ${title}${rationale ? ` — ${rationale}` : ""}`,
					);
				}
			},
			onImplicitMemories: (entries) => {
				upsertMemories(entries);
			},
			onIdeaShards: (shards) => {
				precipitateIdeaShards(shards);
			},
			onThreadUpdates: (incomingThreads) => {
				upsertCuriosityThreads(incomingThreads);
			},
			onTurnMetrics: (m) => {
				const now = Date.now();
				setVoiceCascadeSpans([
					{
						id: `vm-asr-${now}`,
						label: "ASR (faster-whisper)",
						kind: "voice_asr",
						startedAt: now,
						durationMs: m.asrMs,
					},
					{
						id: `vm-llm-${now}`,
						label: "LLM TTFT",
						kind: "voice_llm",
						startedAt: now,
						durationMs: m.llmTtftMs,
					},
					{
						id: `vm-tts-${now}`,
						label: "TTS TTFA (Pocket)",
						kind: "voice_tts",
						startedAt: now,
						durationMs: m.ttsTtfaMs,
					},
				]);
			},
			onToolEvent: (ev) => {
				if (ev.type === "started") {
					logWhisper(`🛠 Voice tool → ${ev.name}`);
					reflectG2Hud("ARCH", `Tool: ${ev.name}`, 4000);
				} else if (ev.type === "finished" && ev.status === "failed") {
					logWhisper(`⚠ Voice tool ${ev.name} failed: ${ev.result ?? ""}`);
				}
			},
			onThought: (ev) => {
				if (ev.phase === "end" && ev.cut) {
					logWhisper(`💭 Voice thought stopped at budget (${ev.secs ?? 0}s)`);
				}
			},
			onVoiceAnswer: ({ id, answer }) => {
				if (id === "ghost-proposal") {
					if (answer === "yes") approveGhost();
					else rejectGhost();
					return;
				}
				const pending = pendingApprovals().find((p) => p.id === id);
				if (pending) {
					const [gateId, itemId] = pending.id.split("::");
					if (gateId && itemId) {
						if (answer === "yes") pipelineEngine.approveGate(gateId, itemId);
						else pipelineEngine.rejectGate(gateId, itemId);
						void runPipelinePass();
					}
					setPendingApprovals((prev) => prev.filter((p) => p.id !== id));
					logWhisper(
						answer === "yes"
							? `🎙 Voice approved: ${pending.title}`
							: `🎙 Voice rejected: ${pending.title}`,
					);
				}
			},
			onVoiceStop: () => {
				voiceBridge.bargeIn();
				stopVoiceSpeaking();
				logWhisper("🎙 Voice stop received.");
			},
			onBriefingItem: ({ index, total, item }) => {
				const title = String(item.title ?? "Briefing");
				logWhisper(`📋 Briefing ${index + 1}/${total}: ${title}`);
				reflectG2Hud("VOX", `${index + 1}/${total} ${title.slice(0, 28)}`, 6000);
			},
			onWarm: ({ ok, secs }) => {
				if (ok) {
					logWhisper(`⚡ Voice LLM prewarmed (${secs.toFixed(1)}s).`);
				}
			},
			onError: (msg) => {
				logWhisper(`Voice sidecar: ${msg}`);
			},
		});
		voiceBridge.connect();

		// Arm/disarm VoiceCommandGate whenever a Ghost Proposal or Approval Gate is open
		let armedQuestionId: string | null = null;
		createEffect(() => {
			const ghost = ghostProposal();
			const approvals = pendingApprovals();
			let nextId: string | null = null;
			let nextPrompt = "";
			if (ghost) {
				nextId = "ghost-proposal";
				nextPrompt = `Approve blueprint with ${ghost.nodes.length} nodes? Say yes or no.`;
			} else if (approvals.length > 0) {
				nextId = approvals[0].id;
				nextPrompt = `Approve ${approvals[0].title}? Say yes or no.`;
			}
			if (nextId === armedQuestionId) return;
			if (armedQuestionId) {
				voiceBridge.closeQuestionState(armedQuestionId);
			}
			armedQuestionId = nextId;
			if (nextId) {
				voiceBridge.sendQuestionState(nextId, nextPrompt, true);
			}
		});

		// Canary heartbeat check (runs on BOTH fresh page onMount AND SSE self_evolution_merged!)
		const runCanaryHeartbeatCheck = async (explicit?: {
			commitHash: string;
		}) => {
			const pending = explicit ?? (await codingBridge.getPendingCanary());
			if (!pending) return;
			const startErrs = canaryBootErrors;
			window.setTimeout(() => {
				const canvas = document.querySelector("canvas");
				const hasErr = canaryBootErrors > startErrs;
				const ok = Boolean(canvas) && !hasErr;
				const errMsg = !canvas
					? "WebGL canvas missing after reload"
					: hasErr
						? "Uncaught runtime error detected during canary window"
						: undefined;
				void codingBridge.sendCanaryHeartbeat(pending.commitHash, ok, errMsg);
			}, 2000);
		};

		const findOpenGrid = (): [number, number] => {
			const used = new Set(nodes().map((n) => `${n.grid[0]},${n.grid[1]}`));
			for (let r = 1; r <= 8; r++) {
				for (let x = -r; x <= r; x++) {
					for (let z = -r; z <= r; z++) {
						if (!used.has(`${x},${z}`)) return [x, z];
					}
				}
			}
			return [0, 3];
		};

		const refreshForgeState = async () => {
			const [ms, ts, rps, ds, dj] = await Promise.all([
				codingBridge.listMissions(),
				codingBridge.listManagedTools(),
				codingBridge.listRollbackPoints(),
				codingBridge.getDreamStatus(),
				codingBridge.getDreamJournal(20),
			]);
			if (ms.length > 0) setCodingMissions(ms);
			if (ts.length > 0) setManagedMcpTools(ts);
			if (rps.length > 0) setRollbackPoints(rps);
			if (ds) setDreamStatus(ds);
			if (dj.length > 0) setDreamJournal(dj);
		};

		codingBridge.setCallbacks({
			onConnectionChange: (connected) => {
				if (connected) {
					void refreshForgeState();
					void runCanaryHeartbeatCheck();
				}
			},
			onMissionUpdate: (m) => {
				setCodingMissions((prev) =>
					[m, ...prev.filter((x) => x.id !== m.id)].slice(0, 40),
				);
				// Play resonant mechanical lock clunk as each Forge Verification Iris locks emerald
				const stageOrder = ["static", "tests", "shadow", "canary"];
				stageOrder.forEach((st, idx) => {
					const k = `${m.id}:${st}`;
					if (m.stages?.[st] === "passed" && !passedForgeStages.has(k)) {
						passedForgeStages.add(k);
						soundEngine.playGateLock(idx);
					}
				});
				const forgeNode = nodes().find((n) => n.specialKind === "coding-agent");
				if (forgeNode) {
					const status =
						m.phase === "coding"
							? "thinking"
							: m.phase === "verifying" || m.phase === "awaiting_canary"
								? "tool_calling"
								: m.phase === "failed" || m.phase === "rolled_back"
									? "error"
									: "idle";
					const ds = m.diffStats
						? ` · +${m.diffStats.added} -${m.diffStats.removed}`
						: "";
					setNodeStatus(
						forgeNode.id,
						status,
						`${m.phase.replaceAll("_", " ").toUpperCase()}${ds} · ${m.title.slice(0, 26)}`,
					);
				}
			},
			onMissionLog: (missionId, line) => {
				setCodingMissions((prev) =>
					prev.map((m) =>
						m.id === missionId
							? { ...m, logs: [...m.logs.slice(-60), line] }
							: m,
					),
				);
			},
			onMcpToolReady: (ev) => {
				void refreshForgeState();
				const existing = nodes().find((n) => n.config.mcpUrl === ev.mcpUrl);
				if (!existing) {
					const nodeId = `mcp-${ev.slug}`;
					const grid = findOpenGrid();
					const schemas: McpToolDescriptor[] = (ev.tools ?? []).map((t) => ({
						name: t.name,
						description: t.description,
						inputSchemaJson: t.inputSchema
							? JSON.stringify(t.inputSchema)
							: undefined,
					}));
					const bridgeNode: GraphNode = {
						id: nodeId,
						componentId: "tool-server",
						specialKind: "local-agent-bridge",
						label: ev.label,
						category: "Local AI & OS Control",
						grid,
						turn: 0,
						typeIndex: 0,
						stateIndex: 0,
						region: { label: "Local", lng: 0, lat: 0 },
						config: {
							...SPECIAL_NODES["local-agent-bridge"].defaultConfig,
							mcpUrl: ev.mcpUrl,
							discoveredTools: schemas.map((s) => s.name),
							discoveredToolSchemas: schemas,
						},
						runtimeState: {
							status: "streaming",
							metrics: { entityCount: schemas.length },
							lastEvent: `${schemas.length} MCP tool(s) live`,
							lastUpdatedAt: Date.now(),
						},
					};
					setNodes((prev) => [...prev, bridgeNode]);
					const biscuit = nodes().find((n) => n.specialKind === "os-architect");
					const newEdges: GraphEdge[] = [];
					if (biscuit) {
						newEdges.push({
							id: `edge-${nodeId}-${biscuit.id}`,
							fromNode: nodeId,
							fromPort: 0,
							toNode: biscuit.id,
							toPort: 2,
							protocol: "mcp",
							contract: "tool_mcp",
						});
					}
					if (
						ev.autoConnectToNodeId &&
						ev.autoConnectToNodeId !== biscuit?.id
					) {
						newEdges.push({
							id: `edge-${nodeId}-${ev.autoConnectToNodeId}`,
							fromNode: nodeId,
							fromPort: 0,
							toNode: ev.autoConnectToNodeId,
							toPort: 0,
							protocol: "mcp",
							contract: "tool_mcp",
						});
					}
					if (newEdges.length > 0) {
						setEdges((prev) => [...prev, ...newEdges]);
					}
					soundEngine.playSpawn();
					soundEngine.playConnect();
					triggerEurekaCue();
					logWhisper(`⚒ Hot-mounted MCP tool "${ev.label}" (${ev.mcpUrl})`);
					upsertMemories([
						{
							id: `mem-mcp-${Date.now()}`,
							key: `mcp_tool_${ev.slug}`,
							value: `${ev.label} live at ${ev.mcpUrl} (${schemas.map((s) => s.name).join(", ")})`,
							category: "fact",
							sourceAgent: "Forge",
							updatedAt: Date.now(),
						},
					]);
					voiceBridge.sendOsEvent({
						kind: "task_complete",
						summary: `Forge mounted new MCP tool ${ev.label}`,
						nodeId,
					});
				}
			},
			onSelfEvolutionMerged: (ev) => {
				logWhisper(
					`🧬 Self-evolution merged (${ev.commitHash}): ${ev.title} — canary active`,
				);
				void runCanaryHeartbeatCheck({ commitHash: ev.commitHash });
			},
			onSelfEvolutionRolledBack: (ev) => {
				logWhisper(`↩ Auto-rolled back to ${ev.ref} (${ev.reason})`);
				soundEngine.playRewind();
				setRewindSeq((n) => n + 1);
				void refreshForgeState();
				voiceBridge.sendOsEvent({
					kind: "self_heal",
					summary: `Rolled back self-edit to ${ev.ref} because ${ev.reason}`,
				});
			},
			onAwaitingCleanTree: (ev) => {
				logWhisper(
					`⏸ Tier 3 paused on dirty tree — branch ${ev.branch} preserved`,
				);
			},
			onDreamStatus: (ds) => {
				setDreamStatus(ds);
				if (ds.config.enabled) dreamRanThisSession = true;
			},
			onDreamCycleComplete: (entry) => {
				dreamRanThisSession = true;
				setDreamJournal((prev) => [...prev.slice(-29), entry]);
				if (!dreamStatus()?.quietVoiceActive) {
					logWhisper(`☾ Dream cycle: ${entry.title} (${entry.status})`);
				}
			},
		});
		codingBridge.connect();
		void runCanaryHeartbeatCheck();
		const timer = window.setInterval(() => void tickStreams(), 1300);
		const ambientTicker = window.setInterval(() => {
			if (intelFeed().length > 1) {
				setAmbientIntelIdx((i) => i + 1);
			}
		}, 11000);

		// Capture uncaught browser runtime exceptions & rejected promises into OS Kernel Diagnostics
		const onWinError = (ev: ErrorEvent) => {
			if (!ev.message) return;
			canaryBootErrors++;
			recordRuntimeError({
				id: `rt-err-${Date.now()}`,
				source: "runtime",
				message: ev.message.slice(0, 180),
				detail: ev.filename
					? `${ev.filename.split("/").pop()}:${ev.lineno}`
					: undefined,
				timestamp: Date.now(),
			});
			syncDiagnosticsNow();
		};
		const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
			canaryBootErrors++;
			const msg =
				ev.reason instanceof Error
					? ev.reason.message
					: String(ev.reason ?? "Unhandled promise rejection");
			recordRuntimeError({
				id: `rt-rej-${Date.now()}`,
				source: "runtime",
				message: msg.slice(0, 180),
				timestamp: Date.now(),
			});
			syncDiagnosticsNow();
		};
		window.addEventListener("error", onWinError);
		window.addEventListener("unhandledrejection", onUnhandledRejection);

		// 1-second OS Kernel Heartbeat: pumps Priority Queue, drives Self-Healing Watchdog, and runs Idle Mind
		const osHeartbeat = window.setInterval(() => {
			if (!runtimeRunning()) return;
			// Pump any waiting queued task if scheduler is free
			if (!schedulerBusy() && selectNextQueuedTask(tasks())) {
				void pumpTaskQueue();
				return;
			}
			// Autonomous Self-Healing Watchdog: repair persistent faults automatically (with grace window + backoff!)
			if (
				autoHealEnabled() &&
				liveModelOnline() &&
				!schedulerBusy() &&
				!hasOpenUserGoals(tasks())
			) {
				const candidate = pickNextAutoHealIncident(incidents());
				if (candidate) {
					enqueueSelfHealIncident(candidate, false);
					return;
				}
			}
			// Idle Mind countdown ONLY when no open user goals exist and scheduler is idle
			if (!idleEnabled() || schedulerBusy() || hasOpenUserGoals(tasks())) {
				return;
			}
			setIdleCountdown((prev) => {
				if (prev <= 1) {
					void triggerIdleMissionNow();
					return idleIntervalSec();
				}
				return prev - 1;
			});
		}, 1000);

		const onGlobalKey = (e: KeyboardEvent) => {
			if (
				e.key.toLowerCase() === "z" &&
				!e.metaKey &&
				!e.ctrlKey &&
				!e.altKey &&
				!(
					e.target instanceof HTMLInputElement ||
					e.target instanceof HTMLTextAreaElement
				)
			) {
				e.preventDefault();
				setZeroChromeMode((v) => !v);
				return;
			}
			if (e.key === "Escape" && zeroChromeMode()) {
				setZeroChromeMode(false);
				return;
			}
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setRingOpen(false);
				setPopover(null);
				setCommsFocusSeq((s) => s + 1);
				return;
			}
			if (
				e.target instanceof HTMLInputElement ||
				e.target instanceof HTMLTextAreaElement ||
				e.target instanceof HTMLSelectElement
			) {
				return;
			}
			if (
				e.key.toLowerCase() === "v" &&
				!e.metaKey &&
				!e.ctrlKey &&
				!e.altKey
			) {
				e.preventDefault();
				toggleMic();
				return;
			}
			if (
				e.key.toLowerCase() === "t" &&
				!e.metaKey &&
				!e.ctrlKey &&
				!e.altKey
			) {
				e.preventDefault();
				setTaskDeckOpen((v) => !v);
				return;
			}
			if (
				e.code === "Space" &&
				!ringOpen() &&
				!taskDeckOpen() &&
				!expandedGlobeId()
			) {
				e.preventDefault();
				setTargetCell(null);
				setRingOpen(true);
			}
		};

		window.addEventListener("keydown", onGlobalKey);
		const onXrayDown = (e: KeyboardEvent) => {
			if (e.key === "Alt") setXrayActive(true);
		};
		const onXrayUp = (e: KeyboardEvent) => {
			if (e.key === "Alt") setXrayActive(false);
		};
		const onXrayBlur = () => setXrayActive(false);
		window.addEventListener("keydown", onXrayDown);
		window.addEventListener("keyup", onXrayUp);
		window.addEventListener("blur", onXrayBlur);
		// Restore saved Visual Density preference
		try {
			const savedDensity = window.localStorage.getItem(
				"observatory.visualDensity.v1",
			);
			if (
				savedDensity === "minimal" ||
				savedDensity === "balanced" ||
				savedDensity === "cinema"
			) {
				setVisualDensityState(savedDensity);
			}
		} catch {
			// ignore storage errors
		}
		// Cinema Auto-Quiet (6s) + Orbital Standby living art mode (3 min stillness)
		let quietTimer = window.setTimeout(() => setCinemaQuiet(true), 6000);
		let standbyTimer = window.setTimeout(
			() => setOrbitalStandby(true),
			180_000,
		);
		let lastDreamActivityPingAt = 0;
		const pingDreamUserActivity = () => {
			const now = Date.now();
			if (now - lastDreamActivityPingAt >= 60_000) {
				lastDreamActivityPingAt = now;
				void codingBridge.reportUserActivity();
			}
		};
		const wakeChrome = () => {
			pingDreamUserActivity();
			setCinemaQuiet(false);
			setOrbitalStandby(false);
			if (dreamRanThisSession && !dawnActive()) {
				dreamRanThisSession = false;
				setDawnActive(true);
				setDawnReelOffer(true);
				if (dawnTimer) window.clearTimeout(dawnTimer);
				dawnTimer = window.setTimeout(() => setDawnActive(false), 6500);
			}
			window.clearTimeout(quietTimer);
			window.clearTimeout(standbyTimer);
			quietTimer = window.setTimeout(() => setCinemaQuiet(true), 6000);
			standbyTimer = window.setTimeout(() => setOrbitalStandby(true), 180_000);
		};
		window.addEventListener("pointermove", wakeChrome, { passive: true });
		window.addEventListener("keydown", wakeChrome, { passive: true });
		onCleanup(() => {
			window.removeEventListener("keydown", onXrayDown);
			window.removeEventListener("keyup", onXrayUp);
			window.removeEventListener("blur", onXrayBlur);
			window.clearTimeout(quietTimer);
			window.clearTimeout(standbyTimer);
			if (dawnTimer) window.clearTimeout(dawnTimer);
			if (eclipseTimer !== undefined) {
				window.clearTimeout(eclipseTimer);
				eclipseTimer = undefined;
			}
			window.removeEventListener("pointermove", wakeChrome);
			window.removeEventListener("keydown", wakeChrome);
			window.clearTimeout(persistTimer);
			window.clearInterval(timer);
			window.clearInterval(ambientTicker);
			window.clearInterval(osHeartbeat);
			window.removeEventListener("keydown", onGlobalKey);
			window.removeEventListener("error", onWinError);
			window.removeEventListener("unhandledrejection", onUnhandledRejection);
			voiceBridge.dispose();
			codingBridge.dispose();
			gestureController.stop();
			audioMixer.dispose();
			voiceEngine.dispose();
			soundEngine.dispose();
		});
	});

	// Materialize mutations onto the live 3D board (with staggered animations!)
	const commitMutation = (
		newNodes: GraphNode[],
		newEdges: GraphEdge[],
		configUpdates: Array<{ nodeId: string; patch: Partial<NodeConfig> }>,
		removedNodeIds: string[],
		removedEdgeIds: string[],
		proposerNodeId: string,
	) => {
		void runSerializedMutation(() => {
			recordCheckpoint(
				newNodes.length > 0
					? `+${newNodes.length} node${newNodes.length === 1 ? "" : "s"} (${proposerNodeId})`
					: removedNodeIds.length > 0
						? `Removed ${removedNodeIds.length} node${removedNodeIds.length === 1 ? "" : "s"}`
						: "Graph update",
				proposerNodeId,
			);
		});
		for (const u of configUpdates) {
			updateNodeConfig(u.nodeId, u.patch);
		}
		if (removedEdgeIds.length > 0) {
			const delEdges = new Set(removedEdgeIds);
			setEdges((prev) => prev.filter((e) => !delEdges.has(e.id)));
		}
		if (removedNodeIds.length > 0) {
			const delSet = new Set(removedNodeIds);
			setNodes((prev) => prev.filter((n) => !delSet.has(n.id)));
			setEdges((prev) =>
				prev.filter((e) => !delSet.has(e.fromNode) && !delSet.has(e.toNode)),
			);
		}

		// Proactively narrate graph mutations through the Master OS voice
		if (
			newNodes.length > 0 ||
			newEdges.length > 0 ||
			removedNodeIds.length > 0
		) {
			const parts: string[] = [];
			if (newNodes.length === 1) {
				parts.push(`Added ${newNodes[0].label} to the graph`);
			} else if (newNodes.length > 1) {
				parts.push(
					`Added ${newNodes.length} new nodes including ${newNodes[0].label}`,
				);
			}
			if (newEdges.length > 0 && newNodes.length === 0) {
				parts.push(
					`Connected ${newEdges.length} new pipeline link${newEdges.length === 1 ? "" : "s"}`,
				);
			} else if (newEdges.length > 0) {
				parts.push(
					`wired ${newEdges.length} link${newEdges.length === 1 ? "" : "s"}`,
				);
			}
			if (removedNodeIds.length > 0) {
				parts.push(
					`removed ${removedNodeIds.length} node${removedNodeIds.length === 1 ? "" : "s"}`,
				);
			}
			if (parts.length > 0) {
				narrateAsMasterOs(`${parts.join(", and ")}.`, "os", 5000);
			}
		}

		// Stagger new nodes so users watch the 3D OS construct itself live
		newNodes.forEach((node, idx) => {
			window.setTimeout(() => {
				setNodes((prev) =>
					prev.some((x) => x.id === node.id)
						? prev
						: [...prev, { ...node, isGhost: false }],
				);
				soundEngine.playSpawn(node.grid[0] / 2.5);
				setConstructionBeams((prev) => [
					...prev.slice(-10),
					{
						id: `beam-${node.id}-${Date.now()}`,
						fromNodeId: proposerNodeId,
						targetGrid: node.grid,
						color: "#FF7A45",
						createdAt: Date.now(),
					},
				]);
			}, idx * 220);
		});

		window.setTimeout(
			() => {
				setEdges((prev) => {
					const seen = new Set(prev.map((e) => e.id));
					const additions = newEdges
						.filter((e) => !seen.has(e.id))
						.map((e) => ({ ...e, isGhost: false }));
					if (additions.length > 0) {
						soundEngine.playConnect();
						triggerEurekaCue();
					}
					return [...prev, ...additions];
				});
				for (const e of newEdges) {
					pulseEdge(e.id);
				}
				void runPipelinePass();
			},
			newNodes.length * 220 + 140,
		);
	};

	const runArchitectOrAgent = async (
		nodeId: string,
		prompt: string,
		opts?: { isIdle?: boolean; taskId?: string },
	): Promise<AgentDirectiveResult> => {
		const userMsg: AgentChatMessage = {
			id: `msg-u-${Date.now()}`,
			role: "user",
			text: prompt,
			timestamp: Date.now(),
		};
		const priorHistory = chatByNode()[nodeId] ?? [];
		if (!opts?.isIdle) {
			setChatByNode((prev) => ({
				...prev,
				[nodeId]: [...priorHistory, userMsg],
			}));
		}

		const recordedReplayEvents: NonNullable<OsTask["replayEvents"]> = [];
		const pushReplayEv = (
			ev: Omit<NonNullable<OsTask["replayEvents"]>[number], "at">,
		) => {
			if (recordedReplayEvents.length < 28) {
				recordedReplayEvents.push({ at: Date.now(), ...ev });
			}
		};
		const res = await executeAgentDirective(nodeId, prompt, {
			getNodes: nodes,
			getEdges: edges,
			getHistory: () => (opts?.isIdle ? [] : priorHistory),
			getMemories: memories,
			getForecasts: forecasts,
			getPipelineOutputs: pipelineSnapshots,
			getIncidents: incidents,
			getRuntimeErrors: runtimeErrors,
			onRecordRuntimeError: recordRuntimeError,
			onVerifyAfterMutation: async (mutatedNodeIds) => {
				const snapshots = await runPipelinePass(mutatedNodeIds);
				const freshIncidents = syncDiagnosticsNow(snapshots);
				return { snapshots, incidents: freshIncidents };
			},
			getLiveTelemetry: () => ({
				entities: Object.values(entitiesBySource()).flat(),
				alerts: [...Object.values(alertsByGlobe()).flat(), ...agentAlerts()],
			}),
			allowDemoFallback,
			governanceMode,
			shouldPreempt: () => Boolean(opts?.isIdle && hasOpenUserGoals(tasks())),
			isUserInitiated: () => !opts?.isIdle,
			setNodeStatus,
			onCommitMutation: commitMutation,
			onProposeGhost: setGhostProposal,
			onEmitAlerts: (newAlerts) => {
				setAgentAlerts((prev) => [...prev.slice(-24), ...newAlerts]);
				soundEngine.playAlert();
				logWhisper(
					`Agent projected ${newAlerts.length} live alert${newAlerts.length === 1 ? "" : "s"} onto the 3D World Globe.`,
				);
			},
			onPublishIntel: (items) => {
				const tagged = items.map((it) => ({ ...it, taskId: opts?.taskId }));
				setManualIntel((prev) => [...tagged, ...prev].slice(0, 36));
				setAmbientIntelDismissed(false);
				setAmbientIntelIdx(0);
				logWhisper(
					`Published ${items.length} Live Intel update${items.length === 1 ? "" : "s"}.`,
				);
			},
			onSaveMemories: (entries) => {
				upsertMemories(entries);
				if (entries[0]) triggerMemoryRecall(entries[0].id, entries[0].key);
				logWhisper(
					`Agent stored ${entries.length} persistent OS memor${entries.length === 1 ? "y" : "ies"}.`,
				);
			},
			onUpdateForecasts: (updated) => {
				upsertForecasts(updated);
				logWhisper(
					`Updated ${updated.length} falsifiable forecast hypothes${updated.length === 1 ? "is" : "es"}.`,
				);
			},
			onConveneCouncil: (topic, roles) => handleConveneCouncil(topic, roles),
			onDelegateTasks: (_fromId, delegations, beams) => {
				if (beams.length > 0) {
					setDelegationBeams((prev) => [...prev.slice(-10), ...beams]);
					soundEngine.playDelegate();
				}
				const created: OsTask[] = [];
				for (const d of delegations) {
					const target = nodes().find((n) => n.id === d.toNodeId);
					if (!target) continue;
					created.push(
						createOsTask({
							title: d.title,
							goal: d.goal,
							kind: "user_goal",
							priority: "normal",
							agent: target,
							speakReply: voiceReplyEnabled(),
						}),
					);
				}
				if (created.length > 0) {
					setTasks((prev) => [...prev, ...created]);
					logWhisper(
						`Delegated ${created.length} peer robot mission${created.length === 1 ? "" : "s"} across the 3D board!`,
					);
				}
			},
			onScheduleTasks: (specs) => {
				const created: OsTask[] = [];
				for (const s of specs) {
					const t = createTaskFromSpec(s, nodes());
					if (t) created.push(t);
				}
				if (created.length > 0) {
					setTasks((prev) => [...prev, ...created]);
					logWhisper(
						`Agent self-scheduled ${created.length} follow-up OS task${created.length === 1 ? "" : "s"}.`,
					);
				}
			},
			onPulseEdge: (eid) => {
				pushReplayEv({ kind: "pulse", edgeId: eid });
				pulseEdge(eid);
			},
			onBeam: (beam) => {
				pushReplayEv({
					kind: "beam",
					fromId: beam.fromNodeId,
					color: beam.color,
				});
				setConstructionBeams((prev) => [...prev.slice(-10), beam]);
			},
			onUplink: (uplink) => {
				pushReplayEv({
					kind: "uplink",
					fromId: uplink.nodeId,
					color: uplink.color,
				});
				soundEngine.playUplink();
				setUplinkBeams((prev) => [...prev.slice(-8), uplink]);
			},
			onSpeech: setSpeechBubble,
			onDirectorBeat: (beat) => {
				setDirectorBeat(beat);
				if (beat.kind === "thinking") soundEngine.playThinking();
				logWhisper(`[Turn ${beat.turn}] ${beat.agentLabel}: ${beat.headline}`);
			},
			onCelebrate: (id) => {
				soundEngine.playComplete();
				triggerEurekaCue();
				setCelebratingNodeId(id);
				window.setTimeout(() => {
					setCelebratingNodeId((cur) => (cur === id ? null : cur));
				}, 3200);
			},
			onLog: logWhisper,
		});

		if (opts?.taskId && recordedReplayEvents.length > 0) {
			updateTaskById(opts.taskId, { replayEvents: recordedReplayEvents });
		}
		if (res.liveModel) setLiveModelOnline(true);

		const assistantMsg: AgentChatMessage = {
			id: `msg-a-${Date.now()}`,
			role: "assistant",
			text: res.reply,
			timestamp: Date.now(),
			providerUsed: res.providerUsed,
			wireProtocol: res.wireProtocol,
			liveModel: res.liveModel,
			connectionError: res.connectionError,
			turns: res.turns,
			totalTokens: res.totalTokens,
			toolTrace: res.trace,
		};
		setChatByNode((prev) => ({
			...prev,
			[nodeId]: [...(prev[nodeId] ?? []), assistantMsg],
		}));

		logWhisper(
			`[${res.liveModel ? `LIVE · ${res.wireProtocol}` : res.wireProtocol} · ${shortModelName(res.providerUsed.split(":").pop(), 18)}] ${res.reply.slice(0, 110)}`,
		);
		return res;
	};

	const updateTaskById = (taskId: string, patch: Partial<OsTask>) => {
		setTasks((prev) =>
			prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
		);
	};

	const pumpTaskQueue = async () => {
		const picks = selectNextQueuedTasks(tasks(), runningAgentIds, 3);
		if (picks.length === 0) return;
		setSchedulerBusy(true);
		setIdleCountdown(idleIntervalSec());

		for (const next of picks) {
			runningAgentIds.add(next.assignedAgentId);
			void (async () => {
				const taskStartedAt = Date.now();
				updateTaskById(next.id, {
					status: "running",
					startedAt: taskStartedAt,
					cycleCount: next.cycleCount + 1,
				});
				try {
					if (next.kind === "idle_daemon" && !liveModelOnline()) {
						const summary =
							"Master OS Auto-OS standing by — connect a live local AI model (Ollama / LM Studio / vLLM / OpenAI) on the AI Model node.";
						setSpeechBubble({
							nodeId: next.assignedAgentId,
							agentLabel: next.assignedAgentLabel,
							headline: "Idle Architect · Connect Local AI Model",
							body: summary,
							kind: "speech",
							updatedAt: Date.now(),
						});
						updateTaskById(next.id, {
							status: "completed",
							completedAt: Date.now(),
							summary,
							liveModel: false,
						});
						setNodeStatus(
							next.assignedAgentId,
							"idle",
							"Awaiting live AI model",
						);
						logWhisper(summary);
					} else {
						const res = await runArchitectOrAgent(
							next.assignedAgentId,
							next.goal,
							{
								isIdle: next.kind === "idle_daemon",
								taskId: next.id,
							},
						);
						const failed = res.wireProtocol === "error";
						const finishedAt = Date.now();
						const durMs = Math.max(1, finishedAt - taskStartedAt);
						const tps =
							res.totalTokens > 0
								? Math.round((res.totalTokens / durMs) * 1000)
								: undefined;
						const spans: ExecutionLatencySpan[] = [
							{
								id: `sp-${next.id}-turn`,
								label: next.assignedAgentLabel,
								nodeId: next.assignedAgentId,
								kind: "agent_turn",
								startedAt: taskStartedAt,
								durationMs: durMs,
								tokensPerSec: tps,
								ok: !failed,
							},
							...res.trace.slice(0, 6).map((tr, i) => ({
								id: `sp-${next.id}-tool-${i}`,
								label: tr.name,
								nodeId: next.assignedAgentId,
								kind: "tool" as const,
								startedAt: taskStartedAt + i * 20,
								durationMs: tr.durationMs,
								ok: tr.ok,
							})),
						];
						updateTaskById(next.id, {
							status: failed ? "failed" : "completed",
							completedAt: finishedAt,
							summary: res.reply,
							providerUsed: res.providerUsed,
							liveModel: res.liveModel,
							toolCount: res.trace.length,
							mutationCount: res.mutationCount,
							latencySpans: spans,
						});
						if (!failed) {
							voiceBridge.sendOsEvent({
								kind: "task_complete",
								summary: `${next.assignedAgentLabel} finished "${next.title}"`,
								nodeId: next.assignedAgentId,
							});
							// Wired Agent-to-Agent Chaining (message_out -> prompt_in, capped at hopDepth < 4)
							if ((next.hopDepth ?? 0) < 4) {
								const outEdges = edges().filter(
									(e) => !e.isGhost && e.fromNode === next.assignedAgentId,
								);
								for (const oe of outEdges) {
									const targetAgent = nodes().find(
										(n) =>
											!n.isGhost &&
											n.id === oe.toNode &&
											Boolean(n.agentPresetId),
									);
									if (targetAgent && res.reply?.trim()) {
										setDelegationBeams((prev) => [
											...prev.slice(-8),
											{
												id: `chain-${Date.now()}-${targetAgent.id}`,
												fromNodeId: next.assignedAgentId,
												toNodeId: targetAgent.id,
												label: `Hop ${(next.hopDepth ?? 0) + 1}`,
												createdAt: Date.now(),
											},
										]);
										setTasks((prev) => [
											...prev.slice(-29),
											createOsTask({
												title: `Chain → ${targetAgent.label}`,
												goal: `Input from ${next.assignedAgentLabel}:\n${res.reply}`,
												kind: "user_goal",
												priority: "normal",
												agent: targetAgent,
												hopDepth: (next.hopDepth ?? 0) + 1,
												parentTaskId: next.id,
												speakReply: false,
											}),
										]);
									}
								}
							}
						}
						if (next.kind === "self_heal" && next.incidentFingerprint) {
							const fp = next.incidentFingerprint;
							setIncidents((prev) =>
								prev.map((inc) =>
									inc.fingerprint === fp
										? {
												...inc,
												status: failed ? "open" : "resolved",
												lastAttemptSummary: res.reply.slice(0, 140),
												resolvedAt: failed ? undefined : Date.now(),
											}
										: inc,
								),
							);
							await runPipelinePass(next.targetNodeId);
						}

						// Speak response aloud for user goals (or idle briefs if opted in)
						const shouldSpeak =
							!failed &&
							voiceReplyEnabled() &&
							(next.speakReply ||
								(next.kind === "idle_daemon" && announceIdle()));
						if (shouldSpeak) {
							speakAsNode(
								next.assignedAgentId,
								res.reply,
								next.kind === "user_goal" && conversationMode(),
							);
						}

						// Re-queue recurring user goals gently after idleIntervalSec
						if (next.recurring && !failed) {
							window.setTimeout(() => {
								const ag = pickAgentForTask(
									nodes(),
									next.assignedAgentId,
									"user_goal",
								);
								if (!ag) return;
								setTasks((prev) => [
									...prev,
									createOsTask({
										title: next.title,
										goal: next.goal,
										kind: "user_goal",
										priority: "normal",
										agent: ag,
										recurring: true,
										speakReply: false,
									}),
								]);
							}, idleIntervalSec() * 1000);
						}
					}
				} finally {
					runningAgentIds.delete(next.assignedAgentId);
					setSchedulerBusy(runningAgentIds.size > 0);
					if (selectNextQueuedTasks(tasks(), runningAgentIds, 3).length > 0) {
						void pumpTaskQueue();
					}
				}
			})();
		}
	};

	const enqueueUserGoal = (
		prompt: string,
		opts?: {
			fromVoice?: boolean;
			recurring?: boolean;
			priority?: "high" | "normal";
			speakReply?: boolean;
			keepDuplexAlive?: boolean;
		},
	) => {
		const clean = prompt.trim();
		if (!clean) return;
		// Leap 6: Learn recurring friction patterns for Invisible Micro-Tool Synthesis
		const { next: nextErg, readyForMicroTool } = recordPilotFriction(
			ergonomics(),
			clean,
		);
		setErgonomics(nextErg);
		if (readyForMicroTool) {
			voiceBridge.sendOsEvent({
				kind: "micro_tool_ready",
				summary: `Pilot repeated "${readyForMicroTool.label}" ${readyForMicroTool.count}x — synthesizing a bespoke micro-tool quietly.`,
			});
			void synthesizeMicroTool(readyForMicroTool.label, readyForMicroTool.slug);
		}
		const low = clean.toLowerCase();

		// Local Director voice/text shortcuts (zero-latency spatial camera & atmosphere control)
		if (/\b(minimal\s+mode|minimal\s+view|dieter\s+rams)\b/i.test(low)) {
			setVisualDensity("minimal");
			flashCamSlate("ATMOSPHERE · MINIMAL · DIETER RAMS FOCUS");
			logWhisper(
				"Director's Dial → Minimal (clean satin slate, zero dome/motes/ripples).",
			);
			return;
		}
		if (/\b(balanced\s+mode|balanced\s+view|normal\s+mode)\b/i.test(low)) {
			setVisualDensity("balanced");
			flashCamSlate("ATMOSPHERE · BALANCED · PRESTIGE CINEMA");
			logWhisper("Director's Dial → Balanced.");
			return;
		}
		if (/\b(full\s+cinema|cinema\s+mode|blade\s+runner)\b/i.test(low)) {
			setVisualDensity("cinema");
			flashCamSlate("ATMOSPHERE · CINEMA · ALL 15 PLUGINS");
			logWhisper(
				"Director's Dial → Cinema (all 15 plugins, full bloom & god-rays).",
			);
			return;
		}
		if (
			/\b(show\s+me\s+my\s+memories|sky\s+view|look\s+up\s+at\s+the\s+sky|memory\s+sky)\b/i.test(
				low,
			)
		) {
			setSkyViewActive(true);
			triggerMemoryRecall(memories().at(-1)?.id, memories().at(-1)?.key);
			logWhisper("Tilting +24° into the Glass Cathedral Dome — Memory Sky.");
			return;
		}
		const camMatch = low.match(
			/\b(cut\s+to|cam(?:era)?\s*0?)\s*(1|2|3|4|command|overview|forge|intel(?:\s+wall)?|orbital)\b/i,
		);
		if (camMatch) {
			const hard = /cut\s+to/i.test(camMatch[1]);
			const tok = camMatch[2].toLowerCase();
			const slot: 1 | 2 | 3 | 4 =
				tok === "2" || tok === "forge"
					? 2
					: tok === "3" || tok.startsWith("intel")
						? 3
						: tok === "4" || tok === "orbital"
							? 4
							: 1;
			triggerCamSlot(slot, hard);
			return;
		}

		if (/\b(tidy\s+(the\s+)?board|auto\s+layout)\b/i.test(low)) {
			handleTidyBoard();
			return;
		}
		if (/\b(convene\s+(a\s+)?council|spatial\s+council)\b/i.test(low)) {
			handleConveneCouncil(clean);
			return;
		}
		// Hybrid Semantic + Lexical Memory Sky starlight recall filament
		const hybridMatches = retrieveHybridMemories(memories(), clean, {
			limit: 1,
			minScore: 0.32,
		});
		const recalledMem = hybridMatches[0]?.entry;
		if (recalledMem) {
			triggerMemoryRecall(recalledMem.id, recalledMem.key);
			setMemories((prev) =>
				prev.map((m) =>
					m.id === recalledMem.id
						? { ...m, hitCount: (m.hitCount ?? 0) + 1 }
						: m,
				),
			);
		}

		if (!opts?.keepDuplexAlive) {
			stopVoiceSpeaking();
		}
		const agent = pickAgentForTask(nodes(), undefined, "user_goal");
		if (!agent) {
			logWhisper("No Agent on board. Spawn one from the 3D Ring.");
			return;
		}
		const task = createOsTask({
			title: deriveTaskTitle(clean),
			goal: clean,
			kind: "user_goal",
			priority: opts?.priority ?? "high",
			agent,
			recurring: opts?.recurring,
			speakReply: opts?.speakReply ?? voiceReplyEnabled(),
		});
		setIdleCountdown(idleIntervalSec());
		reflectG2Hud("ARCH", "Planning next move...", 7000);
		setTasks((prev) => [...prev.slice(-29), task]);
		logWhisper(
			`${opts?.fromVoice ? "🎙" : "⌘"} Master OS queued goal → delegating to ${agent.label}: "${task.title}"`,
		);
		void pumpTaskQueue();
	};

	const enqueueSelfHealIncident = (incident: OsIncident, manual = false) => {
		const alreadyActive = tasks().some(
			(t) =>
				t.kind === "self_heal" &&
				t.incidentFingerprint === incident.fingerprint &&
				(t.status === "queued" || t.status === "running"),
		);
		if (alreadyActive) return;

		const agent = pickAgentForTask(nodes(), undefined, "self_heal", true);
		if (!agent) return;

		const directive = createSelfHealDirective(incident, nodes(), edges());
		const now = Date.now();
		setIncidents((prev) =>
			prev.map((inc) =>
				inc.fingerprint === incident.fingerprint
					? {
							...inc,
							status: "healing",
							healAttempts: inc.healAttempts + 1,
							maxHealAttempts: manual
								? Math.max(inc.maxHealAttempts, inc.healAttempts + 2)
								: inc.maxHealAttempts,
							lastHealAt: now,
						}
					: inc,
			),
		);

		// Fire an amber diagnostic scan beam from Biscuit to the faulty 3D node
		const faultyNode = incident.nodeId
			? nodes().find((n) => n.id === incident.nodeId)
			: undefined;
		if (faultyNode) {
			setConstructionBeams((prev) => [
				...prev.slice(-10),
				{
					id: `beam-heal-${faultyNode.id}-${now}`,
					fromNodeId: agent.id,
					targetGrid: faultyNode.grid,
					color: "#F59E0B",
					createdAt: now,
				},
			]);
		}

		const task = createOsTask({
			title: directive.title,
			goal: directive.goal,
			kind: "self_heal",
			priority: "high",
			agent,
			incidentFingerprint: directive.incidentFingerprint,
			targetNodeId: directive.targetNodeId,
			speakReply: false,
		});
		setTasks((prev) => [...prev.slice(-29), task]);
		logWhisper(
			`🔧 ${manual ? "Manual" : "Auto-Heal"} dispatched ${agent.label} to repair: ${incident.title}`,
		);
		void pumpTaskQueue();
	};

	const dismissIncident = (fingerprint: string) => {
		setIncidents((prev) =>
			prev.map((inc) =>
				inc.fingerprint === fingerprint
					? { ...inc, status: "suppressed" }
					: inc,
			),
		);
	};

	const triggerIdleMissionNow = async (manual = false) => {
		if (schedulerBusy() || hasOpenUserGoals(tasks())) return;
		// Behavioral Soul: Salience & Energy gate ("The Quiet Workshop")
		const nextSal = stepSalience(salience(), {
			threads: threads(),
			claims: epistemicClaims(),
			forecasts: forecasts(),
			inEclipse:
				Boolean(eclipseSession()) ||
				(visualDensity() === "minimal" &&
					cognitiveLens() === "socratic_rubber_duck"),
		});
		setSalience(nextSal);
		if (!manual && !shouldTakeInitiative(nextSal).allowed) return;
		setSalience((p) => ({ ...p, lastInitiativeAt: Date.now() }));

		// Always prioritize broken pipeline self-healing & due forecast Brier grading
		// before interleaving open Curiosity Threads (every 3rd idle tick) so a
		// standing Curiosity Thread can never starve the 5-step I&W Intelligence Cycle.
		const hasBrokenPipeline = nodes().some(
			(n) =>
				!n.isGhost &&
				(n.specialKind === "http-source" ||
					n.specialKind === "stream-source" ||
					n.specialKind === "data-transform" ||
					n.specialKind === "diff-watcher" ||
					n.specialKind === "merge-join" ||
					n.specialKind === "llm-transform" ||
					n.specialKind === "condition-router" ||
					n.specialKind === "data-store" ||
					n.specialKind === "http-sink" ||
					n.specialKind === "cron-trigger") &&
				n.runtimeState.status === "error",
		);
		const hasDueForecast = findDueForecasts(forecasts()).length > 0;
		const openThread =
			!hasBrokenPipeline && !hasDueForecast && idleMissionIdx % 3 === 2
				? pickPriorityThreadForIdle(threads())
				: null;
		if (openThread) {
			idleMissionIdx += 1;
			const agent = pickAgentForTask(nodes(), undefined, "idle_daemon", false);
			if (agent) {
				setThreads((prev) =>
					prev.map((t) =>
						t.id === openThread.id
							? { ...t, lifecycle: "exploring", lastTouchedAt: Date.now() }
							: t,
					),
				);
				const task = createOsTask({
					title: `Thread: ${openThread.title.slice(0, 32)}`,
					goal: `Advance the user's living Curiosity Thread "${openThread.title}": ${openThread.summary}. ${openThread.nextQuestion ? `Investigate: ${openThread.nextQuestion}` : "Gather fresh real-world data or build a concise App Portal summary without interrupting the user."}`,
					kind: "idle_daemon",
					priority: "background",
					agent,
					speakReply: false, // J.A.R.V.I.S. Social Timing: peripheral first, never interrupt
				});
				setTasks((prev) => [...prev.slice(-29), task]);
				voiceBridge.sendOsEvent({
					kind: "thread_advance",
					summary: `Idle Mind quietly started advancing Curiosity Thread "${openThread.title}".`,
				});
				void pumpTaskQueue();
				return;
			}
		}
		const directive = createIdleArchitectDirective(
			nodes(),
			edges(),
			memories(),
			idleMissionIdx,
			forecasts(),
			epistemicClaims(),
		);
		idleMissionIdx += 1;
		const agent = pickAgentForTask(
			nodes(),
			undefined,
			"idle_daemon",
			directive.requiresArchitect,
			directive.preferredRole,
		);
		if (!agent) return;
		const task = createOsTask({
			title: directive.title,
			goal: directive.goal,
			kind: "idle_daemon",
			priority: "background",
			agent,
			speakReply: announceIdle(),
		});
		setTasks((prev) => [...prev.slice(-29), task]);
		void pumpTaskQueue();
	};

	const approveGhost = () => {
		const prop = ghostProposal();
		if (!prop) return;
		setGhostProposal(null);
		commitMutation(prop.nodes, prop.edges, [], [], [], prop.proposerNodeId);
		setNodeStatus(
			prop.proposerNodeId,
			"idle",
			`Materialized ${prop.nodes.length} nodes`,
		);
		logWhisper(
			`Approved & materialized ${prop.nodes.length} nodes and ${prop.edges.length} routed 3D cables.`,
		);
	};

	const rejectGhost = () => {
		const prop = ghostProposal();
		if (!prop) return;
		setGhostProposal(null);
		setNodeStatus(
			prop.proposerNodeId,
			"idle",
			"Blueprint rejected by operator",
		);
		logWhisper("Rejected Ghost Blueprint proposal.");
	};

	// When user clicks an aircraft or ship on the expanded Mapbox GL 3D Globe:
	// emit OUT:SelectedEntity to any connected downstream AI Agent!
	const handleGlobeEntityClick = async (entity: GeoEntity | null) => {
		setSelectedGeoEntity(entity);
		if (!entity) {
			setGlobeAnalysis(null);
			return;
		}
		const globeId = expandedGlobeId();
		if (!globeId) return;

		const outEdge = edges().find(
			(e) => e.fromNode === globeId && e.fromPort === 0,
		);
		if (outEdge) pulseEdge(outEdge.id);

		const targetAgent = outEdge
			? nodes().find((n) => n.id === outEdge.toNode)
			: nodes().find((n) => n.agentPresetId);

		if (!targetAgent) {
			setGlobeAnalysis({
				loading: false,
				agentLabel: "Unwired Globe",
				text: "Wire Globe OUT:SelectedEntity to a Recon Scout agent to get automatic local LLM intelligence on clicked entities.",
			});
			return;
		}

		setGlobeAnalysis({ loading: true, agentLabel: targetAgent.label });
		setNodeStatus(
			targetAgent.id,
			"thinking",
			`Analyzing ${entity.label ?? entity.id}…`,
		);

		const { providerNode, providerEdge } = resolveConnectedProvider(
			targetAgent.id,
			nodes(),
			edges(),
		);
		if (providerEdge) pulseEdge(providerEdge.id);
		const connectedMcp = resolveConnectedMcpNodes(
			targetAgent.id,
			nodes(),
			edges(),
		)
			.filter((m) => (m.node.config.discoveredToolSchemas?.length ?? 0) > 0)
			.map((m) => ({
				nodeId: m.node.id,
				label: m.node.label,
				url: m.node.config.mcpUrl ?? "",
				tools: m.node.config.discoveredToolSchemas ?? [],
			}));

		try {
			const res = await runLlmAgentTurn({
				data: {
					agentNodeId: targetAgent.id,
					agentLabel: targetAgent.label,
					prompt: `Analyze this live ${entity.category} entity selected on the 3D Globe: callsign=${entity.label}, lat=${entity.lat.toFixed(3)}, lng=${entity.lng.toFixed(3)}, heading=${entity.heading ?? 0}°, speed=${entity.speed ?? 0}, altitude=${entity.altitude ?? 0}m, metadata=${JSON.stringify(entity.metadata ?? {})}. Provide a concise 2-sentence tactical intelligence assessment. You may call os_emit_alert if you detect an anomaly.`,
					systemPrompt: targetAgent.config.systemPrompt,
					providerKind: providerNode?.config.providerKind ?? "ollama",
					apiSchema: providerNode?.config.apiSchema ?? "openai-responses",
					baseUrl: providerNode?.config.baseUrl ?? "http://localhost:11434/v1",
					model: providerNode?.config.model ?? "qwen2.5:7b",
					apiKey: providerNode?.config.apiKey,
					apiKeyEnvVar: providerNode?.config.apiKeyEnvVar,
					allowGraphTools: false,
					allowExternalTools: targetAgent.config.allowExternalTools !== false,
					allowLocalShell: false,
					allowDemoFallback: allowDemoFallback(),
					connectedMcpServers: connectedMcp,
					liveTelemetry: {
						entities: geoEntitiesByGlobe()[globeId] ?? [],
						alerts: combinedAlertsByGlobe()[globeId] ?? [],
					},
					graphSnapshot: { nodes: [], edges: [] },
				},
			});
			if (res.emittedAlerts.length > 0) {
				setAgentAlerts((prev) => [...prev.slice(-20), ...res.emittedAlerts]);
			}
			if (res.liveModel) setLiveModelOnline(true);
			setNodeStatus(
				targetAgent.id,
				res.wireProtocol === "error" ? "error" : "idle",
				`Analyzed ${entity.label}`,
			);
			setGlobeAnalysis({
				loading: false,
				agentLabel: targetAgent.label,
				providerUsed: `${res.liveModel ? "LIVE · " : ""}${res.providerUsed} (${res.wireProtocol})`,
				text: res.reply,
			});
			logWhisper(`[${targetAgent.label}] Analyzed ${entity.label}`);
		} catch {
			setNodeStatus(targetAgent.id, "error", "Analysis failed");
			setGlobeAnalysis({
				loading: false,
				agentLabel: targetAgent.label,
				text: "Could not complete entity analysis.",
			});
		}
	};

	// Node placement & direct board manipulation
	const spawnBlueprintAt = (
		bp: PlacementBlueprint,
		cell: [number, number],
		turn: number,
	) => {
		nodeCounter += 1;
		const id = `node-${nodeCounter}`;
		const spec = bp.specialKind ? SPECIAL_NODES[bp.specialKind] : undefined;
		const defaultReg = REGION_PRESETS.tokyo;

		const newNode: GraphNode = {
			id,
			componentId: bp.componentId,
			specialKind: bp.specialKind,
			agentPresetId: bp.agentPresetId,
			label: bp.label,
			category:
				spec?.category ?? (bp.kind === "agent" ? "3D Robot Agents" : "System"),
			grid: cell,
			turn,
			typeIndex: 0,
			stateIndex: 0,
			region: {
				label: defaultReg.label,
				lat: defaultReg.lat,
				lng: defaultReg.lng,
			},
			config: { ...(spec?.defaultConfig ?? {}) },
			runtimeState: {
				status:
					bp.specialKind === "adsb-aviation-stream" ||
					bp.specialKind === "ais-marine-stream"
						? "streaming"
						: "idle",
				metrics: {},
				lastEvent: "Placed on 3D build plate",
			},
		};
		setNodes((prev) => [...prev, newNode]);
		soundEngine.playSpawn(cell[0] / 2.5);
		setSelectedId(id);
		setTargetCell(null);
		logWhisper(`Placed ${bp.label} at [${cell[0]}, ${cell[1]}].`);
	};

	const handleConnectPorts = (outRef: PortRef, inRef: PortRef) => {
		if (outRef.nodeId === inRef.nodeId) return;
		const modId = activeModuleId();
		const boardNodes = visibleBoardNodes();
		const boardEdges = visibleBoardEdges();
		const fromNode = boardNodes.find((n) => n.id === outRef.nodeId);
		const toNode = boardNodes.find((n) => n.id === inRef.nodeId);
		if (!fromNode || !toNode) return;

		const outDef = getNodePorts(fromNode).outputs[outRef.index];
		const inDef = getNodePorts(toNode).inputs[inRef.index];
		if (!outDef || !inDef) return;

		const connId = `${outRef.nodeId}:${outRef.index}->${inRef.nodeId}:${inRef.index}`;
		if (boardEdges.some((c) => c.id === connId)) {
			firePortPacket(outRef);
			return;
		}

		const shared = sharedProtocols(outDef, inDef);
		const proto = shared[0] ?? outDef.via[0] ?? "https";
		const newEdge: GraphEdge = {
			id: connId,
			fromNode: outRef.nodeId,
			fromPort: outRef.index,
			toNode: inRef.nodeId,
			toPort: inRef.index,
			protocol: proto,
			contract: outDef.contract,
		};
		if (modId) {
			setNodes((prev) =>
				prev.map((m) =>
					m.id === modId
						? {
								...m,
								config: {
									...m.config,
									moduleInternalEdges: [
										...(m.config.moduleInternalEdges ?? []),
										newEdge,
									],
								},
							}
						: m,
				),
			);
		} else {
			setEdges((prev) => [...prev, newEdge]);
		}
		firePortPacket(outRef);
		soundEngine.playConnect();
		window.setTimeout(() => void runPipelinePass(), 120);
		logWhisper(
			`Wired ${fromNode.label} (${outDef.name}) → ${toNode.label} (${inDef.name}) via ${protocols[proto]?.name ?? proto}.`,
		);
	};

	const popoverDetail = createMemo(() => {
		const p = popover();
		if (!p) return null;
		const node =
			visibleBoardNodes().find((n) => n.id === p.nodeId) ??
			nodes().find((n) => n.id === p.nodeId);
		if (!node) return null;
		return { ...p, node };
	});

	const expandedGlobeNode = createMemo(() => {
		const gid = expandedGlobeId();
		if (!gid) return null;
		return nodes().find((n) => n.id === gid) ?? null;
	});

	return (
		<Page>
			<Show when={zeroChromeMode()}>
				<style>{`header, .comms-dock, .os-deck-card, .ambient-workshop-strip { opacity: 0 !important; pointer-events: none !important; transition: opacity 280ms ease; }`}</style>
				<button
					type="button"
					onClick={() => setZeroChromeMode(false)}
					title="Exit Zero-Chrome Cockpit Mode (hotkey: Z)"
					style={{
						position: "fixed",
						top: "12px",
						right: "12px",
						width: "14px",
						height: "14px",
						"border-radius": "999px",
						background: "rgba(56,189,248,0.45)",
						border: "1px solid rgba(224,242,254,0.65)",
						"z-index": "120",
						cursor: "pointer",
						padding: "0",
					}}
					aria-label="Exit Zero-Chrome Cockpit Mode"
				/>
			</Show>
			<div class="sr-only" aria-live="polite">
				{whisper()}
			</div>

			{/* Quiet Floating Dawn After Dream Mode Pill */}
			<Show when={dawnReelOffer() && !morningReelActive()}>
				<div
					style={{
						position: "fixed",
						top: "68px",
						left: "50%",
						transform: "translateX(-50%)",
						"z-index": "91",
						display: "flex",
						"align-items": "center",
						gap: "8px",
						padding: "6px 12px",
						"border-radius": "999px",
						background: "rgba(12, 18, 30, 0.82)",
						border: "1px solid rgba(255, 224, 163, 0.38)",
						"backdrop-filter": "blur(14px)",
					}}
				>
					<Control.Button
						variant="ghost"
						onClick={() => {
							setDawnReelOffer(false);
							setDawnActive(true);
							setTourFlowSeq((n) => n + 1);
							setMorningReelActive(true);
							setReelCaption(
								`OVERNIGHT DREAM REEL · ${dreamJournal().length} CYCLES`,
							);
							window.setTimeout(() => {
								setMorningReelActive(false);
								setDawnActive(false);
							}, 5800);
						}}
					>
						▶ Play Overnight Reel
					</Control.Button>
					<Control.Button
						variant="ghost"
						aria-label="Dismiss overnight reel pill"
						onClick={() => setDawnReelOffer(false)}
					>
						✕
					</Control.Button>
				</div>
			</Show>

			{/* Transient Monospaced Viewfinder Camera Slate (1.4s on shot/stock switches) */}
			<Show when={camSlateText()}>
				<div
					aria-hidden="true"
					style={{
						position: "fixed",
						bottom: "76px",
						left: "24px",
						"z-index": "92",
						"pointer-events": "none",
						"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
						"font-size": "11px",
						"letter-spacing": "0.16em",
						color: camSlateFlash()
							? "rgba(255, 255, 255, 0.98)"
							: "rgba(226, 232, 240, 0.88)",
						background: camSlateFlash()
							? "rgba(56, 189, 248, 0.28)"
							: "rgba(8, 12, 22, 0.72)",
						border: camSlateFlash()
							? "1px solid rgba(186, 230, 253, 0.92)"
							: "1px solid rgba(56, 189, 248, 0.35)",
						padding: "5px 10px",
						"border-radius": "6px",
						transition: "background 0.1s ease, border-color 0.1s ease",
					}}
				>
					{camSlateText()}
				</div>
			</Show>

			{/* Atmospheric Limb Flash cross-dissolve during Board <-> MapLibre Globe warp */}
			<Show when={globeWarpFlash()}>
				<div
					aria-hidden="true"
					style={{
						position: "fixed",
						inset: "0",
						"z-index": "95",
						"pointer-events": "none",
						background:
							"radial-gradient(circle at center, rgba(56,189,248,0.45) 0%, rgba(14,116,144,0.22) 45%, rgba(2,6,23,0.65) 100%)",
						transition: "opacity 0.28s ease",
					}}
				/>
			</Show>

			{/* Spatial 4D Time Machine Scrubber (persistent checkpoints + Restore + Fork as Ghost!) */}
			<Show when={timeMachineOpen() && timeMachineCheckpoints().length > 0}>
				<div
					class="os-deck-card"
					style={{
						position: "fixed",
						bottom: "74px",
						left: "50%",
						transform: "translateX(-50%)",
						"z-index": "65",
						"min-width": "520px",
						display: "flex",
						"align-items": "center",
						gap: "10px",
						padding: "8px 14px",
						"backdrop-filter": "blur(18px)",
					}}
				>
					<span
						style={{
							"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
							"font-size": "11px",
							color: "#FBBF24",
						}}
					>
						◷ 4D
					</span>
					<input
						type="range"
						min={0}
						max={Math.max(0, timeMachineCheckpoints().length - 1)}
						value={
							timeMachineIdx() < 0
								? timeMachineCheckpoints().length - 1
								: timeMachineIdx()
						}
						onInput={(e) => setTimeMachineIdx(Number(e.currentTarget.value))}
						style={{ flex: "1" }}
						aria-label="Scrub 4D graph history timeline"
					/>
					<span
						style={{
							"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
							"font-size": "11px",
							color: "rgba(255,255,255,0.85)",
							"white-space": "nowrap",
						}}
					>
						{(() => {
							const cps = timeMachineCheckpoints();
							const idx =
								timeMachineIdx() < 0 ? cps.length - 1 : timeMachineIdx();
							const d = timeMachineDiff();
							const diffTag = d
								? ` (+${d.added.length} ~${d.changed.length} -${d.removed.length})`
								: "";
							return `${cps[idx]?.label ?? "Checkpoint"}${diffTag}`;
						})()}
					</span>
					<Control.Button
						variant="ghost"
						onClick={() => {
							const cps = timeMachineCheckpoints();
							const idx =
								timeMachineIdx() < 0 ? cps.length - 1 : timeMachineIdx();
							const cp = cps[idx];
							if (!cp) return;
							recordCheckpoint("Pre-Restore Safety Snapshot", "safety");
							setNodes(cp.nodes);
							setEdges(cp.edges);
							setTimeMachineOpen(false);
							soundEngine.playRewind();
							logWhisper(`↺ Restored checkpoint "${cp.label}".`);
						}}
					>
						↺ Restore
					</Control.Button>
					<Control.Button
						variant="ghost"
						onClick={() => {
							const cps = timeMachineCheckpoints();
							const idx =
								timeMachineIdx() < 0 ? cps.length - 1 : timeMachineIdx();
							const cp = cps[idx];
							if (!cp) return;
							setGhostProposal(checkpointToGhostProposal(cp, nodes()));
							setTimeMachineOpen(false);
							logWhisper(`⑂ Forked "${cp.label}" into Warden Ghost Sandbox.`);
						}}
					>
						⑂ Fork Ghost
					</Control.Button>
					<Control.Button
						variant="ghost"
						onClick={() => {
							setTimeMachineOpen(false);
							setTimeMachineIdx(-1);
						}}
					>
						✕
					</Control.Button>
				</div>
			</Show>

			{/* Floating Tracked Film-Credit Lower-Third (sits cleanly inside shader uLetterbox matte) */}
			<Show when={morningReelActive()}>
				<div
					aria-hidden="true"
					style={{
						position: "fixed",
						bottom: "0",
						left: "0",
						right: "0",
						height: "min(8.8vh, 64px)",
						background: "transparent",
						"z-index": "90",
						"pointer-events": "none",
						display: "flex",
						"align-items": "center",
						"justify-content": "center",
						color: "rgba(186, 230, 253, 0.88)",
						"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
						"font-size": "11px",
						"letter-spacing": "0.18em",
						"text-transform": "uppercase",
						"text-shadow": "0 1px 12px rgba(2, 6, 23, 0.9)",
					}}
				>
					{reelCaption() || "OVERNIGHT DREAM REEL"}
				</div>
			</Show>

			{/* Minimal Cinema Corner Pills (Zero Clutter, Auto-Quiet after 6s stillness) */}
			<Page.Header>
				<div
					style={{
						display: "flex",
						width: "100%",
						"align-items": "center",
						"justify-content": "space-between",
						opacity:
							cinemaQuiet() &&
							!headerMenuOpen() &&
							!popover() &&
							!taskDeckOpen() &&
							!ringOpen()
								? "0.32"
								: "1",
						transition: cinemaQuiet()
							? "opacity 0.6s ease"
							: "opacity 0.15s ease",
					}}
				>
					<div class="os-brand" style={{ position: "relative" }}>
						<span class="os-brand__mark" aria-hidden="true">
							OB
						</span>
						<Typography.Title>Observatory</Typography.Title>
						<Control.Button
							pressed={headerMenuOpen()}
							onClick={() => setHeaderMenuOpen((v) => !v)}
							title="Open OS Control Pill (Theme, Model, Dream, Governance, Audio, Reset)"
						>
							<Status.Dot
								level={
									!runtimeRunning() ? "off" : liveModelOnline() ? "ok" : "warn"
								}
							/>
							<span>
								{runtimeRunning() ? "LIVE" : "PAUSED"} ·{" "}
								{liveModelOnline()
									? shortModelName(primaryLlmNode()?.config.model, 14)
									: "Model"}{" "}
								· {governanceMode() === "approval" ? "Warden" : "Auto"}
								{dreamStatus()?.config.enabled ? " · ☾" : ""}
							</span>
						</Control.Button>

						<Show when={headerMenuOpen()}>
							<div
								class="os-deck-card"
								style={{
									position: "absolute",
									top: "calc(100% + 8px)",
									left: "0",
									"z-index": "60",
									"min-width": "290px",
									padding: "12px",
									display: "flex",
									"flex-direction": "column",
									gap: "8px",
									"backdrop-filter": "blur(18px)",
								}}
							>
								<div class="choice-row">
									<Control.Button
										pressed={runtimeRunning()}
										onClick={() => setRuntimeRunning((v) => !v)}
									>
										<Status.Dot level={runtimeRunning() ? "ok" : "off"} />
										<span>{runtimeRunning() ? "LIVE" : "PAUSED"}</span>
									</Control.Button>
									<Control.Button
										pressed={governanceMode() === "approval"}
										onClick={() =>
											setGovernanceMode((m) =>
												m === "autonomous" ? "approval" : "autonomous",
											)
										}
									>
										{governanceMode() === "approval"
											? "Warden: Approval"
											: "Auto OS"}
									</Control.Button>
									<Control.Button
										pressed={Boolean(dreamStatus()?.config.enabled)}
										onClick={() => {
											setHeaderMenuOpen(false);
											setTaskDeckTab("health");
											setTaskDeckOpen(true);
										}}
									>
										{dreamStatus()?.config.enabled ? "☾ Dream ON" : "☾ Dream"}
									</Control.Button>
								</div>
								<div class="choice-row">
									<Control.Button
										onClick={() => {
											setHeaderMenuOpen(false);
											const llm = primaryLlmNode();
											if (llm) {
												setSelectedId(llm.id);
												setPopover({
													nodeId: llm.id,
													mode: "config",
													anchor: { x: 240, y: 120 },
												});
											}
										}}
									>
										⚙{" "}
										{liveModelOnline()
											? shortModelName(primaryLlmNode()?.config.model, 20)
											: "Connect AI Model"}
									</Control.Button>
									<Control.Button
										variant="ghost"
										pressed={sfxEnabled()}
										onClick={() => setSfxEnabled((v) => !v)}
									>
										{sfxEnabled() ? "♪ SFX" : "🔇 SFX"}
									</Control.Button>
									<Control.Button
										variant="ghost"
										pressed={ambientBedEnabled()}
										onClick={() => {
											const next = !ambientBedEnabled();
											setAmbientBedEnabled(next);
											soundEngine.setAmbientBed(
												next,
												dreamStatus()?.config.enabled
													? "dream"
													: schedulerBusy()
														? "busy"
														: "idle",
											);
										}}
									>
										{ambientBedEnabled() ? "◉ Room Tone" : "○ Room Tone"}
									</Control.Button>
								</div>
								<Control.Button
									variant="ghost"
									pressed={timeMachineOpen()}
									onClick={() => {
										setHeaderMenuOpen(false);
										setTimeMachineOpen((v) => !v);
										setTimeMachineIdx(
											Math.max(0, timeMachineCheckpoints().length - 1),
										);
									}}
								>
									◷ 4D Timeline
								</Control.Button>
								<Control.Button
									variant="ghost"
									pressed={flamegraphOpen()}
									onClick={() => {
										setHeaderMenuOpen(false);
										setFlamegraphOpen((v) => !v);
									}}
								>
									▤ Flamegraph & Latency
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => {
										setHeaderMenuOpen(false);
										handleTidyBoard();
									}}
								>
									⊞ Tidy Board
								</Control.Button>
								<Theme.Switcher />
								<div
									class="choice-row"
									role="toolbar"
									aria-label="Visual Density Director Dial"
								>
									{(["minimal", "balanced", "cinema"] as const).map((d) => (
										<Control.Button
											variant="ghost"
											pressed={visualDensity() === d}
											onClick={() => {
												setVisualDensity(d);
												flashCamSlate(
													d === "minimal"
														? "ATMOSPHERE · MINIMAL · DIETER RAMS FOCUS"
														: d === "cinema"
															? "ATMOSPHERE · CINEMA · ALL 15 PLUGINS"
															: "ATMOSPHERE · BALANCED · PRESTIGE CINEMA",
												);
											}}
											title={
												d === "minimal"
													? "Pure satin slate, crisp cables, zero dome/motes/ripples"
													: d === "cinema"
														? "All 15 plugins, god-rays, ripples, hero microworlds, full bloom"
														: "Dome horizon, floor sectors, Memory Sky, voice ribbon, drydock"
											}
										>
											{d === "minimal"
												? "Minimal"
												: d === "balanced"
													? "Balanced"
													: "Cinema"}
										</Control.Button>
									))}
								</div>
								<div
									class="choice-row"
									role="toolbar"
									aria-label="Director Camera Switcher CAM 01-04"
								>
									{([1, 2, 3, 4] as const).map((slot) => (
										<Control.Button
											variant="ghost"
											onClick={(ev) => {
												setHeaderMenuOpen(false);
												triggerCamSlot(
													slot,
													ev.shiftKey,
													ev.altKey && ev.shiftKey,
												);
											}}
											title={`CAM 0${slot} (${
												slot === 1
													? "COMMAND"
													: slot === 2
														? "FORGE"
														: slot === 3
															? "INTEL WALL"
															: "ORBITAL"
											}) — Click: Crane Glide · Shift+Click: Hard Cut · Alt+Shift+Click: Save`}
										>
											C0{slot}
										</Control.Button>
									))}
								</div>
								<div
									class="choice-row"
									role="toolbar"
									aria-label="Film stock lighting profile"
								>
									{(["observatory", "andor", "oblivion"] as const).map((st) => (
										<Control.Button
											variant="ghost"
											pressed={filmStock() === st}
											onClick={() => {
												setFilmStock(st);
												flashCamSlate(
													st === "observatory"
														? "CAM 01 · 38MM · OBSERVATORY · 24FPS"
														: st === "andor"
															? "CAM 02 · 28MM · FOUNDRY · 24FPS"
															: "CAM 03 · 35MM · DAYLIGHT · 24FPS",
												);
												if (ambientBedEnabled()) {
													soundEngine.setAmbientBed(
														true,
														dreamStatus()?.config.enabled ? "dream" : "idle",
														st,
													);
												}
											}}
										>
											{st === "observatory"
												? "Obs"
												: st === "andor"
													? "Foundry"
													: "Daylight"}
										</Control.Button>
									))}
								</div>
								<div class="choice-row">
									<Control.Button
										variant="ghost"
										pressed={Boolean(eclipseSession())}
										onClick={() => {
											setHeaderMenuOpen(false);
											if (eclipseTimer !== undefined) {
												window.clearTimeout(eclipseTimer);
												eclipseTimer = undefined;
											}
											if (eclipseSession()) {
												setEclipseSession(null);
												logWhisper("◐ Deep-Work Eclipse ended.");
											} else {
												const durationMs = 25 * 60 * 1000;
												const startedAt = Date.now();
												setEclipseSession({
													startedAt,
													durationMs,
												});
												logWhisper(
													"◐ Deep-Work Eclipse started (25m calm flow horizon arc).",
												);
												eclipseTimer = window.setTimeout(() => {
													eclipseTimer = undefined;
													if (eclipseSession()?.startedAt === startedAt) {
														setEclipseSession(null);
														soundEngine.playComplete();
														logWhisper("◐ Deep-Work Eclipse complete.");
													}
												}, durationMs);
											}
										}}
									>
										{eclipseSession() ? "◐ End Eclipse" : "◐ 25m Eclipse"}
									</Control.Button>
									<Control.Button
										variant="ghost"
										onClick={() => {
											setHeaderMenuOpen(false);
											setTourFlowSeq((n) => n + 1);
											setMorningReelActive(true);
											setReelCaption("RIDE THE CONDUIT · LIVE PIPELINE DOLLY");
											window.setTimeout(
												() => setMorningReelActive(false),
												5400,
											);
										}}
									>
										▶ Tour Flow
									</Control.Button>
									<Control.Button
										variant="ghost"
										pressed={capturingReel()}
										onClick={() => {
											setHeaderMenuOpen(false);
											if (capturingReel()) return;
											const canvas = document.querySelector(
												"canvas",
											) as HTMLCanvasElement | null;
											if (
												!canvas ||
												typeof canvas.captureStream !== "function" ||
												typeof MediaRecorder === "undefined"
											) {
												logWhisper(
													"Cinema Reel capture unavailable in this browser.",
												);
												return;
											}
											setCapturingReel(true);
											setMorningReelActive(true);
											setReelCaption(
												"OBSERVATORY OS · LIVE SPATIAL ARCHITECTURE",
											);
											setTourFlowSeq((n) => n + 1);
											try {
												const stream = canvas.captureStream(60);
												const rec = new MediaRecorder(stream, {
													mimeType: "video/webm",
												});
												const chunks: BlobPart[] = [];
												rec.ondataavailable = (ev) => {
													if (ev.data.size > 0) chunks.push(ev.data);
												};
												rec.onstop = () => {
													const blob = new Blob(chunks, { type: "video/webm" });
													const url = URL.createObjectURL(blob);
													const a = document.createElement("a");
													a.href = url;
													a.download = `observatory-reel-${Date.now()}.webm`;
													a.click();
													window.setTimeout(
														() => URL.revokeObjectURL(url),
														4000,
													);
													setCapturingReel(false);
													setMorningReelActive(false);
													logWhisper("● Saved 60fps Cinema Reel (.webm)");
												};
												rec.start();
												window.setTimeout(() => {
													if (rec.state === "recording") rec.stop();
												}, 8000);
											} catch (err) {
												setCapturingReel(false);
												setMorningReelActive(false);
												logWhisper(
													`Capture failed: ${err instanceof Error ? err.message : String(err)}`,
												);
											}
										}}
									>
										{capturingReel() ? "● Recording…" : "● Capture Reel"}
									</Control.Button>
								</div>
								<Control.Button
									variant="ghost"
									onClick={() => {
										setHeaderMenuOpen(false);
										stopVoiceSpeaking();
										voiceEngine.stopListening();
										clearPersistedWorkspace();
										setNodes(createStarterNodes());
										setEdges(createStarterEdges());
										setGhostProposal(null);
										setEntitiesBySource({});
										setPipelineRecordsByNode({});
										setPipelineRecordsByReader({});
										setPipelineRecordsByAudioOutput({});
										setPipelineRecordsByHttpSink({});
										setPipelineEdgeCounts({});
										setSinkDeliveriesByNode({});
										announcedAudioKeys.clear();
										lastAudioSpeakAt.clear();
										dispatchedSinkKeys.clear();
										lastSinkDispatchAt.clear();
										sinkFailureStreaks.clear();
										setPipelineGeoEntitiesByGlobe({});
										setPipelineGeoAlertsByGlobe({});
										setPipelineSnapshots([]);
										setManualIntel([]);
										pipelineEngine.reset();
										setAlertsByGlobe({});
										setAgentAlerts([]);
										setTasks([]);
										setIncidents([]);
										setRuntimeErrors([]);
										setMemories([]);
										setChatByNode({});
										setSpeechBubble(null);
										setDirectorBeat(null);
										setPopover(null);
										setLastSavedAt(null);
										setSelectedId("architect");
										void scanProvidersOnStartup();
										logWhisper(
											"Reset board & cleared saved Observatory workspace.",
										);
									}}
									title="Reset to starter OS kernel"
								>
									↺ Reset Board
								</Control.Button>
							</div>
						</Show>
					</div>

					{/* Top-Right Contextual Badges Only */}
					<div class="os-brand">
						<Show when={openErrorIncidents().length > 0 || healingIncident()}>
							<Control.Button
								pressed={taskDeckOpen() && taskDeckTab() === "health"}
								onClick={() => {
									setTaskDeckTab("health");
									setTaskDeckOpen(true);
								}}
								title="Open OS Kernel Diagnostics & Autonomous Self-Healing"
							>
								<Status.Dot level={healingIncident() ? "busy" : "crit"} />
								<span>
									{healingIncident()
										? "Healing Fault…"
										: `${openErrorIncidents().length} Fault${openErrorIncidents().length === 1 ? "" : "s"}`}
								</span>
							</Control.Button>
						</Show>
						<Control.Button
							pressed={taskDeckOpen()}
							onClick={() => {
								setTaskDeckTab("tasks");
								setTaskDeckOpen((v) => !v);
							}}
							title="Open OS Task Scheduler, Diagnostics, Forge & Dream Mode (hotkey: T)"
						>
							<Status.Dot
								level={schedulerBusy() ? "busy" : idleEnabled() ? "ok" : "off"}
							/>
							<span>
								{schedulerBusy()
									? "OS Working"
									: idleEnabled()
										? `Tasks · ${idleCountdown()}s`
										: "Tasks"}
							</span>
						</Control.Button>
						<Show
							when={nodes().some(
								(n) => !n.isGhost && n.specialKind === "intel-reader-display",
							)}
						>
							<Control.Button
								variant="ghost"
								onClick={() => setGalleryTriggerSeq((n) => n + 1)}
								title="Eye-level Briefing Wall shot facing the 3D Holo Display"
							>
								▦ Gallery
							</Control.Button>
						</Show>
						<Control.Button
							variant="primary"
							onClick={() => {
								setTargetCell(null);
								setRingOpen(true);
							}}
							title="Open 3D Circular Node Ring (Space)"
						>
							◎ Ring
						</Control.Button>
					</div>
				</div>
			</Page.Header>

			{/* 100% Full-Viewport Interactive 3D World */}
			<Page.Main aria-label="Observatory 3D spatial Agentic OS board">
				<IsometricGrid
					nodes={visibleBoardNodes()}
					connections={visibleBoardEdges()}
					selectedIds={selectedIds()}
					onToggleMultiSelect={toggleMultiSelect}
					onPromoteArtifact={handlePromoteArtifact}
					edgeCountsById={pipelineEdgeCounts()}
					ghostProposal={ghostProposal()}
					onApproveGhost={approveGhost}
					onRejectGhost={rejectGhost}
					geoEntitiesByGlobe={geoEntitiesByGlobe()}
					geoAlertsByGlobe={combinedAlertsByGlobe()}
					intelByReader={intelByReader()}
					onStepReader={handleStepReader}
					onReadReaderStory={handleReadReaderStory}
					onFocusReaderGlobe={(readerId) => {
						setPinArcFromId(readerId);
						setPinArcSeq((n) => n + 1);
						// Let the 550ms ballistic teal projectile visibly strike the tabletop globe first!
						window.setTimeout(() => handleFocusReaderGlobe(readerId), 620);
					}}
					constructionBeams={constructionBeams()}
					uplinkBeams={uplinkBeams()}
					delegationBeams={delegationBeams()}
					speechBubble={speechBubble()}
					onDismissSpeech={() => setSpeechBubble(null)}
					onInspectSpeech={(nodeId, anchor) => {
						setSelectedId(nodeId);
						setPopover({ nodeId, mode: "prompt", anchor });
					}}
					speakingNodeId={speakingNodeId()}
					voiceListening={listening()}
					voiceSpeaking={anyVoiceSpeaking()}
					autoOsActive={autoOsActive()}
					dreamActive={Boolean(dreamStatus()?.config.enabled)}
					forgeMission={codingMissions()[0] ?? null}
					rewindSeq={rewindSeq()}
					xrayActive={xrayActive()}
					galleryTriggerSeq={galleryTriggerSeq()}
					filmStock={filmStock()}
					reelSnapshotUrl={reelSnapshotUrl()}
					reelNodeId={reelNodeId()}
					g2Active={Boolean(g2HudStatus())}
					eclipse={eclipseSession()}
					pinArcSeq={pinArcSeq()}
					pinArcFromId={pinArcFromId()}
					tourFlowSeq={tourFlowSeq()}
					letterboxActive={morningReelActive()}
					orbitalStandby={orbitalStandby()}
					memories={memories()
						.slice(-24)
						.map((m) => ({
							id: m.id,
							category: m.category,
							key: m.key,
							value: m.value,
							sourceAgent: m.sourceAgent,
							hitCount: m.hitCount,
							tags: m.tags,
							links: m.links,
							embedding: m.embedding,
						}))}
					artifacts={codingMissions()
						.filter((m) => m.tier === "artifact" && m.phase === "completed")
						.map((m) => ({ id: m.id, title: m.title }))}
					visualDensity={visualDensity()}
					skyViewActive={skyViewActive()}
					onToggleSkyView={() => setSkyViewActive((v) => !v)}
					memoryRecall={memoryRecall()}
					eurekaCueSeq={eurekaCueSeq()}
					errorAlertActive={errorAlertActive()}
					dawnActive={dawnActive()}
					camCommand={camCommand()}
					onCamSlate={(label, hardCut) => flashCamSlate(label, hardCut)}
					onMacroFoley={(active, kind, proximity) =>
						soundEngine.updateMacroFoley(active, kind, proximity)
					}
					onInspectWire={(edgeId) => setWiretapEdgeId(edgeId)}
					selectedMemoryId={selectedMemoryId()}
					onSelectMemoryStar={(memId) => {
						setSelectedMemoryId((prev) => (prev === memId ? null : memId));
						triggerMemoryRecall(memId);
					}}
					onMemoryScreenAction={(action, memId) => {
						const list = memories();
						const entry = list.find((m) => m.id === memId);
						if (action === "close") {
							setSelectedMemoryId(null);
						} else if (action === "delete") {
							handleDeleteMemory(memId);
							setSelectedMemoryId(null);
						} else if (action === "next" && list.length > 0) {
							const idx = list.findIndex((m) => m.id === memId);
							const next = list[(idx + 1) % list.length];
							if (next) {
								setSelectedMemoryId(next.id);
								triggerMemoryRecall(next.id);
							}
						} else if (action === "send" && entry) {
							setSelectedMemoryId(null);
							setSkyViewActive(false);
							enqueueUserGoal(
								`Using OS memory "${entry.key}" (${entry.value}), act on it.`,
								{ fromVoice: false },
							);
						}
					}}
					onOpenAppPortal={(nid) => setOpenPortalNodeId(nid)}
					onOpenModule={(nid) => setActiveModuleId(nid)}
					onDropPayload={(payload) => void handleDropPayload(payload)}
					timeMachineDiff={timeMachineDiff()}
					approvalGates={pendingApprovals().flatMap((p) =>
						p.sourceKind === "approval-gate" && p.nodeId
							? [{ id: p.nodeId, pendingCount: 1 }]
							: [],
					)}
					councilState={councilState()}
					highlightedNodeId={highlightedNodeId()}
					ideaShards={ideaShards()}
					threads={threads()}
					holodeck={holodeck()}
					epistemicClaims={epistemicClaims()}
					forecasts={forecasts()}
					onSpatialAttention={setSpatialAttention}
					onSpeakingNodePan={(pan) => audioMixer.setAlertPan(pan)}
					getLipSyncMetrics={() => audioMixer.getLipSyncMetrics()}
					onSpeakToggle={(txt) => {
						const sb = speechBubble();
						if (!sb) return;
						if (speakingNodeId() === sb.nodeId) {
							stopVoiceSpeaking();
						} else {
							speakAsNode(sb.nodeId, txt, false);
						}
					}}
					celebratingNodeId={celebratingNodeId()}
					directorBeat={directorBeat()}
					cinemaCam={cinemaCam()}
					onToggleCinemaCam={() => setCinemaCam((v) => !v)}
					selectedId={selectedId()}
					onSelect={(id) => {
						setSelectedId(id);
						touchNodeAttention(id);
						if (!id) setPopover(null);
						else setTargetCell(null);
					}}
					onOpenPopover={(nodeId, mode, anchor) =>
						setPopover({ nodeId, mode, anchor })
					}
					onExpandGlobe={(nodeId) => {
						setPopover(null);
						setExpandedGlobeId(nodeId);
					}}
					returnFromGlobeSeq={returnFromGlobeSeq()}
					hoveredPort={hoveredPort()}
					onHoverPort={setHoveredPort}
					wiringFrom={wiringFrom()}
					onWiringChange={setWiringFrom}
					onConnectPorts={handleConnectPorts}
					onDisconnect={(edgeId) => {
						const modId = activeModuleId();
						if (modId) {
							setNodes((prev) =>
								prev.map((m) =>
									m.id === modId
										? {
												...m,
												config: {
													...m.config,
													moduleInternalEdges: (
														m.config.moduleInternalEdges ?? []
													).filter((e) => e.id !== edgeId),
												},
											}
										: m,
								),
							);
						} else {
							setEdges((prev) => prev.filter((e) => e.id !== edgeId));
						}
						syncDiagnosticsNow();
						logWhisper("Severed 3D cable.");
					}}
					onPortPulse={firePortPacket}
					placement={placement()}
					placementTurn={placementTurn()}
					onRotatePlacement={() => setPlacementTurn((t) => (t + 1) % 4)}
					onPlaceAtCell={(cell) => {
						const bp = placement();
						if (bp) spawnBlueprintAt(bp, cell, placementTurn());
					}}
					onCancelPlacement={() => {
						setPlacement(null);
						setTargetCell(null);
					}}
					movingNodeId={movingNodeId()}
					onStartMove={(id) => {
						setPlacement(null);
						setMovingNodeId(id);
					}}
					onMoveNodeToCell={(nodeId, cell) => {
						updateNode(nodeId, { grid: cell });
						setMovingNodeId(null);
						logWhisper(`Relocated node to [${cell[0]}, ${cell[1]}].`);
					}}
					onRotateNode={(nodeId) => {
						const cur = visibleBoardNodes().find((n) => n.id === nodeId);
						if (!cur) return;
						updateNode(nodeId, { turn: (cur.turn + 1) % 4 });
					}}
					onDeleteNode={(nodeId) => {
						const modId = activeModuleId();
						if (modId && nodeId !== modId) {
							setNodes((prev) =>
								prev.map((m) =>
									m.id === modId
										? {
												...m,
												config: {
													...m.config,
													moduleInternalNodes: (
														m.config.moduleInternalNodes ?? []
													).filter((n) => n.id !== nodeId),
													moduleInternalEdges: (
														m.config.moduleInternalEdges ?? []
													).filter(
														(e) =>
															e.fromNode !== nodeId && e.toNode !== nodeId,
													),
												},
											}
										: m,
								),
							);
						} else {
							setNodes((prev) => prev.filter((n) => n.id !== nodeId));
							setEdges((prev) =>
								prev.filter((e) => e.fromNode !== nodeId && e.toNode !== nodeId),
							);
						}
						if (selectedId() === nodeId) setSelectedId(null);
						if (popover()?.nodeId === nodeId) setPopover(null);
						syncDiagnosticsNow();
						logWhisper("Removed node from 3D board.");
					}}
					onEmptyCellPick={(cell) => {
						setPopover(null);
						setTargetCell(cell);
						setRingOpen(true);
					}}
					effectCommand={effectCmd()}
					packetCommand={packetCmd()}
					edgePulseCommand={edgePulseCmd()}
				/>

				{/* 3D Circular Ring Spawner Overlay */}
				<Show when={ringOpen()}>
					<NodeRing3D
						targetCell={targetCell()}
						onSelectPlace={(bp) => {
							setRingOpen(false);
							const target = targetCell();
							if (target) {
								spawnBlueprintAt(bp, target, placementTurn());
								return;
							}
							setMovingNodeId(null);
							setWiringFrom(null);
							setPlacement(bp);
							logWhisper(`Armed ${bp.label}. Click an empty 3D slot.`);
						}}
						onQuickDrop={(bp) => {
							setRingOpen(false);
							const cell = targetCell() ?? findSmartGridCell(nodes());
							if (cell) spawnBlueprintAt(bp, cell, placementTurn());
						}}
						onTickSound={() => soundEngine.playRingTick()}
						onClose={() => {
							setRingOpen(false);
							setTargetCell(null);
						}}
					/>
				</Show>

				{/* Contextual Anchored Spatial Popover (only when user clicks Config or Prompt on a 3D node) */}
				<Show when={popoverDetail()}>
					{(d) => (
						<SpatialPopover
							node={d().node}
							mode={d().mode}
							anchor={d().anchor}
							edges={visibleBoardEdges()}
							allNodes={visibleBoardNodes()}
							chatHistory={chatByNode()[d().node.id] ?? []}
							discoveredProviders={discoveredProviders()}
							allowDemoFallback={allowDemoFallback()}
							onToggleDemoFallback={() => setAllowDemoFallback((v) => !v)}
							onProvidersDiscovered={setDiscoveredProviders}
							onModelVerified={(ok) => {
								if (ok) {
									setLiveModelOnline(true);
									setAllowDemoFallback(false);
								}
							}}
							onClearChat={(nodeId) =>
								setChatByNode((prev) => ({ ...prev, [nodeId]: [] }))
							}
							liveEntities={
								d().node.specialKind === "world-globe"
									? (geoEntitiesByGlobe()[d().node.id] ?? [])
									: (entitiesBySource()[d().node.id] ?? [])
							}
							onModeChange={(m) =>
								setPopover((prev) => (prev ? { ...prev, mode: m } : null))
							}
							onUpdateConfig={updateNodeConfig}
							onUpdateNode={updateNode}
							onSendPrompt={runArchitectOrAgent}
							onTriggerAction={(nodeId, name, fx) => {
								seq += 1;
								setEffectCmd({ seq, nodeId, fx });
								logWhisper(`Triggered 3D action: ${name}`);
							}}
							onDisconnect={(edgeId) => {
								const modId = activeModuleId();
								if (modId) {
									setNodes((prev) =>
										prev.map((m) =>
											m.id === modId
												? {
														...m,
														config: {
															...m.config,
															moduleInternalEdges: (
																m.config.moduleInternalEdges ?? []
															).filter((e) => e.id !== edgeId),
														},
													}
												: m,
										),
									);
								} else {
									setEdges((prev) => prev.filter((e) => e.id !== edgeId));
								}
								logWhisper("Disconnected cable.");
							}}
							onExpandGlobe={(nodeId) => {
								setPopover(null);
								setGlobeWarpFlash(true);
								window.setTimeout(() => {
									setExpandedGlobeId(nodeId);
									window.setTimeout(() => setGlobeWarpFlash(false), 260);
								}, 120);
							}}
							onPollHttpNode={(nodeId) => void runPipelinePass(nodeId)}
							onTestAudioNode={(nodeId) =>
								processAudioOutputSinks(
									nodes(),
									pipelineRecordsByAudioOutput(),
									nodeId,
								)
							}
							onTestHttpSink={(nodeId) =>
								void processHttpSinks(
									nodes(),
									pipelineRecordsByHttpSink(),
									nodeId,
								)
							}
							onFireCronNode={(nodeId) => void runPipelinePass(nodeId)}
							sinkDeliveries={sinkDeliveriesByNode()[d().node.id] ?? []}
							edgeCountsById={pipelineEdgeCounts()}
							pipelineSnapshot={
								pipelineSnapshots().find((s) => s.nodeId === d().node.id) ??
								null
							}
							activeIncident={
								incidents().find(
									(inc) =>
										inc.nodeId === d().node.id &&
										inc.status !== "resolved" &&
										inc.status !== "suppressed",
								) ?? null
							}
							onRepairIncident={(inc) => {
								setPopover(null);
								enqueueSelfHealIncident(inc, true);
							}}
							codingMissions={codingMissions()}
							onCancelCodingMission={(id) =>
								void codingBridge.cancelMission(id)
							}
							pendingGateItems={pipelineEngine
								.getPendingGateItems(d().node.id)
								.map((g) => ({
									id: g.item.id,
									title: g.item.title,
									summary: g.item.summary,
								}))}
							onApproveGateItem={(gateNodeId, itemId) => {
								pipelineEngine.approveGate(gateNodeId, itemId);
								void runPipelinePass();
								logWhisper("✓ Approved Approval Gate packet.");
							}}
							onRejectGateItem={(gateNodeId, itemId) => {
								pipelineEngine.rejectGate(gateNodeId, itemId);
								void runPipelinePass();
								logWhisper("✕ Rejected Approval Gate packet.");
							}}
							onOpenAppPortal={(nid) => {
								setPopover(null);
								setOpenPortalNodeId(nid);
							}}
							onOpenModule={(nid) => {
								setPopover(null);
								setActiveModuleId(nid);
							}}
							onUnpackModule={(nid) => handleUnpackModule(nid)}
							onClose={() => setPopover(null)}
						/>
					)}
				</Show>

				{/* Always-Ready Non-Blocking Bottom Voice + Text Cinema Comms Dock */}
				<Show when={!expandedGlobeId() && !ringOpen()}>
					<CommandBar
						focusSeq={commsFocusSeq()}
						governanceMode={governanceMode()}
						allowDemoFallback={allowDemoFallback()}
						liveModelOnline={liveModelOnline()}
						activeModelShort={
							primaryLlmNode()
								? shortModelName(primaryLlmNode()?.config.model, 22)
								: "No AI Model"
						}
						activeModelFull={
							primaryLlmNode()
								? `${primaryLlmNode()?.config.providerKind ?? "ollama"} · ${primaryLlmNode()?.config.model ?? "model"} (${primaryLlmNode()?.config.baseUrl ?? ""})`
								: "No AI Model node on board"
						}
						voiceSupported={voiceSupported()}
						micSource={micSource()}
						sidecarMode={voiceSidecarMode()}
						listening={listening()}
						speaking={anyVoiceSpeaking()}
						voiceReplyEnabled={voiceReplyEnabled()}
						conversationMode={conversationMode()}
						micLevel={micLevel()}
						interimTranscript={interimTranscript()}
						busy={schedulerBusy()}
						activeTaskTitle={activeRunningTask()?.title}
						queuedCount={queuedTaskCount()}
						intelCount={intelFeed().length}
						idleEnabled={idleEnabled()}
						idleCountdownSec={idleCountdown()}
						onToggleMic={toggleMic}
						onToggleMicSource={() =>
							setMicSource((m) => (m === "device" ? "glasses" : "device"))
						}
						onToggleVoiceReply={() => {
							setVoiceReplyEnabled((v) => {
								if (v) stopVoiceSpeaking();
								return !v;
							});
						}}
						onToggleConversation={() => {
							setConversationMode((v) => {
								const next = !v;
								if (next) {
									setVoiceReplyEnabled(true);
									if (!listening() && !speakingNodeId()) startVoiceListening();
								} else {
									voiceEngine.stopListening();
									setListening(false);
								}
								return next;
							});
						}}
						onStopSpeaking={stopVoiceSpeaking}
						onOpenTaskDeck={() => setTaskDeckOpen((v) => !v)}
						onConveneCouncil={() => handleConveneCouncil()}
						onTidyBoard={handleTidyBoard}
						onToggleGovernance={() =>
							setGovernanceMode((m) =>
								m === "autonomous" ? "approval" : "autonomous",
							)
						}
						onToggleDemoFallback={() => setAllowDemoFallback((v) => !v)}
						onConfigureModel={() => {
							const llm = primaryLlmNode();
							if (llm) {
								setSelectedId(llm.id);
								setPopover({
									nodeId: llm.id,
									mode: "config",
									anchor: { x: 260, y: 120 },
								});
							}
						}}
						onSubmitGoal={(prompt, fromVoice) =>
							enqueueUserGoal(prompt, {
								fromVoice,
								speakReply: voiceReplyEnabled(),
							})
						}
					/>
				</Show>

				{/* Ambient Live Intel Broadcast Pill (Top-Left Non-Intrusive Cinema Ribbon) */}
				<Show
					when={
						!expandedGlobeId() &&
						!ringOpen() &&
						!ambientIntelDismissed() &&
						activeAmbientIntel()
					}
				>
					{(item) => (
						<aside
							class="ambient-intel-pill"
							aria-label="Live world intel broadcast"
						>
							<span class={`os-intel-cat os-intel-cat--${item().category}`}>
								{item().category.toUpperCase()}
							</span>
							<button
								type="button"
								class="ambient-intel-pill__headline"
								title={`${item().source}: ${item().title}`}
								onClick={() => setTaskDeckOpen(true)}
							>
								{item().source} · {item().title}
							</button>
							<div class="ambient-intel-pill__actions">
								<Show
									when={item().lat !== undefined && item().lng !== undefined}
								>
									<button
										type="button"
										class="iso-speech-bubble__btn"
										title="Jump to 3D World Globe location"
										onClick={() => {
											const globe = nodes().find(
												(n) => n.specialKind === "world-globe",
											);
											if (
												globe &&
												item().lat !== undefined &&
												item().lng !== undefined
											) {
												updateNodeConfig(globe.id, {
													focusLat: item().lat,
													focusLng: item().lng,
													focusLabel:
														item().regionLabel ?? item().title.slice(0, 28),
												});
												setExpandedGlobeId(globe.id);
											}
										}}
									>
										🌍
									</button>
								</Show>
								<button
									type="button"
									class="iso-speech-bubble__btn"
									title="Read intel briefing aloud"
									onClick={() => {
										const ag = pickAgentForTask(nodes());
										if (ag) {
											speakAsNode(
												ag.id,
												`${item().title}. ${item().summary}`,
												false,
											);
										}
									}}
								>
									🔊
								</button>
								<button
									type="button"
									class="iso-speech-bubble__btn"
									aria-label="Dismiss ambient intel banner"
									onClick={() => setAmbientIntelDismissed(true)}
								>
									✕
								</button>
							</div>
						</aside>
					)}
				</Show>

				{/* On-Demand Floating Spatial OS Task Scheduler, Diagnostics & Live World Intel Deck */}
				<Show when={taskDeckOpen()}>
					<OsTaskDeck
						tasks={tasks()}
						intel={intelFeed()}
						incidents={incidents()}
						autoHealEnabled={autoHealEnabled()}
						initialTab={taskDeckTab()}
						memories={memories()}
						voiceSettings={voiceSettings()}
						sfxEnabled={sfxEnabled()}
						lastSavedAt={lastSavedAt()}
						idleEnabled={idleEnabled()}
						idleIntervalSec={idleIntervalSec()}
						idleCountdownSec={idleCountdown()}
						announceIdle={announceIdle()}
						busy={schedulerBusy()}
						onToggleIdle={() => setIdleEnabled((v) => !v)}
						onToggleAutoHeal={() => setAutoHealEnabled((v) => !v)}
						onRepairIncident={(inc) => {
							setTaskDeckOpen(false);
							enqueueSelfHealIncident(inc, true);
						}}
						onDismissIncident={dismissIncident}
						onFocusNode={(nodeId) => {
							setSelectedId(nodeId);
							setTaskDeckOpen(false);
						}}
						onChangeIdleInterval={(sec) => {
							setIdleIntervalSec(sec);
							setIdleCountdown(sec);
						}}
						onToggleAnnounceIdle={() => setAnnounceIdle((v) => !v)}
						onRunIdleNow={() => void triggerIdleMissionNow(true)}
						onAddGoal={(goal, recurring) =>
							enqueueUserGoal(goal, { recurring })
						}
						onRemoveTask={(taskId) =>
							setTasks((prev) => prev.filter((t) => t.id !== taskId))
						}
						onReplaySpeech={(txt) => {
							const ag = pickAgentForTask(nodes());
							if (ag) speakAsNode(ag.id, txt, false);
						}}
						onFocusIntel={(item) => {
							const globe = nodes().find(
								(n) => n.specialKind === "world-globe",
							);
							if (globe && item.lat !== undefined && item.lng !== undefined) {
								updateNodeConfig(globe.id, {
									focusLat: item.lat,
									focusLng: item.lng,
									focusLabel: item.regionLabel ?? item.title.slice(0, 28),
								});
								setTaskDeckOpen(false);
								setExpandedGlobeId(globe.id);
							}
						}}
						onInvestigateIntel={(item) => {
							setTaskDeckOpen(false);
							enqueueUserGoal(
								`Investigate this live intel item in depth using external search/HTTP tools and update our 3D Observatory board if relevant: "${item.title}" (${item.source}) — ${item.summary}`,
								{ speakReply: voiceReplyEnabled() },
							);
						}}
						onReplayMission={handleReplayMission}
						onClearCompleted={() =>
							setTasks((prev) =>
								prev.filter(
									(t) => t.status === "running" || t.status === "queued",
								),
							)
						}
						onAddMemory={handleAddMemory}
						onDeleteMemory={handleDeleteMemory}
						onUpdateVoiceSettings={(patch) =>
							setVoiceSettings((prev) => ({ ...prev, ...patch }))
						}
						onPreviewVoice={(voice) => {
							void voiceBridge.sampleVoice(voice).then((ok) => {
								if (!ok) {
									logWhisper(
										"Voice preview unavailable — wait for Pocket TTS sidecar to finish loading.",
									);
								}
							});
						}}
						onToggleSfx={() => setSfxEnabled((v) => !v)}
						onExportWorkspace={handleExportWorkspace}
						onImportWorkspace={handleImportWorkspace}
						onExportBlueprint={handleExportBlueprint}
						onImportBlueprint={handleImportBlueprint}
						onApplyBlueprintPattern={handleApplyBlueprintPattern}
						codingMissions={codingMissions()}
						managedTools={managedMcpTools()}
						rollbackPoints={rollbackPoints()}
						onDeployForgeFix={(inc) => {
							void codingBridge.deployMission({
								tier: "self_evolution",
								title: `Fix ${inc.title}`,
								specification: `${inc.message}\nHint: ${inc.hint}`,
								userInitiated: true,
							});
							logWhisper(`⚒ Deployed Forge Tier 3 fix for "${inc.title}"`);
						}}
						onCancelCodingMission={(id) => void codingBridge.cancelMission(id)}
						onRestartMcpTool={(id) => void codingBridge.restartTool(id)}
						onStopMcpTool={(id) => void codingBridge.stopTool(id)}
						onRollbackGit={(ref) => {
							void codingBridge.rollback(ref).then((r) => {
								logWhisper(
									r.ok
										? `↩ Rolled back git to ${r.ref}`
										: `Rollback failed: ${r.error}`,
								);
							});
						}}
						dreamStatus={dreamStatus()}
						dreamJournal={dreamJournal()}
						dreamSnapshotUrl={(file) => codingBridge.snapshotUrl(file)}
						onUpdateDreamConfig={(patch) => {
							void codingBridge.updateDreamConfig(patch).then((ds) => {
								if (ds) setDreamStatus(ds);
							});
						}}
						onTriggerDreamNow={() => {
							void codingBridge.triggerDreamNow().then((r) => {
								logWhisper(
									r.ok
										? "☾ Triggered Dream cycle"
										: `Dream cycle blocked: ${r.error}`,
								);
							});
						}}
						onPlayMorningReel={() => {
							setTaskDeckOpen(false);
							setMorningReelActive(true);
							const promoted = dreamJournal().filter(
								(j) => j.status === "promoted",
							);
							setReelCaption(
								`OVERNIGHT DREAM REEL · ${String(promoted.length).padStart(2, "0")} PROMOTED`,
							);
							const summary =
								promoted.length > 0
									? `Morning briefing. Overnight I promoted ${promoted.length} evolution${promoted.length === 1 ? "" : "s"}, including ${promoted
											.slice(-2)
											.map((j) => j.title)
											.join(" and ")}.`
									: "Morning briefing. Overnight Dream Mode ran cleanly with no promoted changes yet.";
							logWhisper(`▶ ${summary}`);
							if (voiceReplyEnabled() && !audioMixer.isAlertSpeaking) {
								void audioMixer.playAlertAudio({
									text: summary,
									role: "os",
									rate: voiceSettings().rate ?? 1.04,
								});
							}
							// Orchestrated multi-stop cinematic fly-through using spherical orbital camera
							const tourIds = [
								nodes().find((n) => n.specialKind === "coding-agent")?.id,
								nodes().find((n) => n.specialKind === "os-architect")?.id,
								nodes().find((n) => n.specialKind === "world-globe")?.id,
							].filter((x): x is string => Boolean(x));
							tourIds.forEach((nid, idx) => {
								window.setTimeout(() => {
									const n = nodes().find((x) => x.id === nid);
									if (!n) return;
									setSelectedId(nid);
									setReelNodeId(nid);
									const latestSnap = [...dreamJournal()]
										.reverse()
										.find((j) => j.snapshotFile);
									setReelSnapshotUrl(
										latestSnap?.snapshotFile
											? codingBridge.snapshotUrl(latestSnap.snapshotFile)
											: null,
									);
									setReelCaption(
										`STOP ${idx + 1}/${tourIds.length} · ${n.label.toUpperCase()}`,
									);
									setDirectorBeat({
										kind: idx === 0 ? "external_uplink" : "thinking",
										agentId: nid,
										agentLabel: n.label,
										turn: idx + 1,
										headline: n.label,
									});
								}, idx * 2400);
							});
							window.setTimeout(
								() => {
									const arch = nodes().find(
										(n) => n.specialKind === "os-architect",
									);
									if (arch) {
										setDirectorBeat({
											kind: "complete",
											agentId: arch.id,
											agentLabel: arch.label,
											turn: tourIds.length + 1,
											headline: "Morning Reel Complete",
										});
									}
									setMorningReelActive(false);
									setReelSnapshotUrl(null);
									setReelNodeId(null);
								},
								tourIds.length * 2400 + 800,
							);
						}}
						onClose={() => setTaskDeckOpen(false)}
					/>
				</Show>

				{/* Full-Viewport Seamless Mapbox GL 3D Globe Expansion */}
				<Show when={expandedGlobeNode()}>
					{(globe) => (
						<GlobeOverlay
							globeNode={globe()}
							entities={geoEntitiesByGlobe()[globe().id] ?? []}
							alerts={combinedAlertsByGlobe()[globe().id] ?? []}
							selectedEntity={selectedGeoEntity()}
							agentAnalysis={globeAnalysis()}
							onSelectEntity={(ent) => void handleGlobeEntityClick(ent)}
							onFocusRegion={(rp) => {
								const reg = REGION_PRESETS[rp];
								updateNodeConfig(globe().id, {
									regionPreset: rp,
									focusLat: reg.lat,
									focusLng: reg.lng,
									focusLabel: reg.label,
								});
							}}
							onClose={() => {
								setExpandedGlobeId(null);
								setSelectedGeoEntity(null);
								setGlobeAnalysis(null);
								setReturnFromGlobeSeq((s) => s + 1);
							}}
						/>
					)}
				</Show>

				{/* Live 3D Cable Wiretap / Packet Oscilloscope (Pillar 1) */}
				<Show when={wiretapEdgeId()}>
					{(eid) => {
						const edgeObj = () => edges().find((e) => e.id === eid());
						const tap = () => pipelineEngine.getEdgeWiretap(eid());
						return (
							<Show when={edgeObj()}>
								{(edge) => (
									<WiretapDrawer
										edge={edge()}
										fromLabel={
											nodes().find((n) => n.id === edge().fromNode)?.label ??
											edge().fromNode
										}
										toLabel={
											nodes().find((n) => n.id === edge().toNode)?.label ??
											edge().toNode
										}
										packets={tap().packets}
										packetsPerSec={tap().packetsPerSec}
										onClose={() => setWiretapEdgeId(null)}
										onReplayPacket={(payload) => {
											pipelineEngine.injectEdgePacket(eid(), payload, "Replay");
											setEdgePulseCmd((p) => ({
												seq: (p?.seq ?? 0) + 1,
												edgeId: eid(),
											}));
											void runPipelinePass();
											logWhisper("↻ Replayed packet down routed 3D cable.");
										}}
										onInjectJson={(payload) => {
											pipelineEngine.injectEdgePacket(
												eid(),
												payload,
												"Wiretap Inject",
											);
											setEdgePulseCmd((p) => ({
												seq: (p?.seq ?? 0) + 1,
												edgeId: eid(),
											}));
											void runPipelinePass();
											logWhisper(
												"⚡ Injected custom JSON test comet down cable.",
											);
										}}
										onDisconnect={() => {
											setEdges((prev) => prev.filter((e) => e.id !== eid()));
											setWiretapEdgeId(null);
											syncDiagnosticsNow();
											logWhisper("Severed 3D cable.");
										}}
									/>
								)}
							</Show>
						);
					}}
				</Show>

				{/* Ambient Workshop Strip: Holographic Plates, Cognitive Lens, Holodeck, Epistemic Tension, Hand Gestures & Idea Shards */}
				<div
					class="ambient-workshop-strip"
					style={{
						position: "fixed",
						left: "18px",
						bottom: "86px",
						"z-index": "42",
						display: "flex",
						"flex-direction": "column",
						gap: "6px",
						"max-width": "340px",
						"pointer-events":
							selectedMemoryId() ||
							wiretapEdgeId() ||
							flamegraphOpen() ||
							openPortalNodeId()
								? "none"
								: "auto",
						opacity:
							selectedMemoryId() ||
							wiretapEdgeId() ||
							flamegraphOpen() ||
							openPortalNodeId()
								? "0.18"
								: "1",
						transition: "opacity 220ms ease",
					}}
				>
					<div
						style={{
							display: "flex",
							gap: "4px",
							"flex-wrap": "wrap",
							background: "rgba(6,11,20,0.82)",
							border: "1px solid rgba(56,189,248,0.22)",
							"border-radius": "10px",
							padding: "4px 6px",
							"backdrop-filter": "blur(14px)",
						}}
					>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							style={{
								display: "inline-flex",
								"align-items": "center",
								gap: "5px",
							}}
							onClick={() =>
								void runVisionGlance(
									"camera",
									"Extract structure or sketch from camera.",
									"shard",
								).then((r) => logWhisper(`Glance: ${r.slice(0, 120)}`))
							}
							title="Napkin-to-Hologram: grab a single webcam/Continuity Camera frame"
						>
							<GlyphEye size={13} /> Glance
						</button>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							style={{
								display: "inline-flex",
								"align-items": "center",
								gap: "5px",
							}}
							onClick={() =>
								void runVisionGlance(
									"screen",
									"Check what is on my monitor.",
									"shard",
								).then((r) => logWhisper(`Screen: ${r.slice(0, 120)}`))
							}
							title="Screen-as-Peripheral-Context: glance at another monitor"
						>
							<GlyphScreen size={13} /> Screen
						</button>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							style={{
								display: "inline-flex",
								"align-items": "center",
								gap: "5px",
								opacity: handGesturesActive() ? "1" : "0.72",
							}}
							onClick={() =>
								void toggleHandGestures().then((m) => logWhisper(m))
							}
							title="Toggle opt-in webcam Minority Report tabletop hand gestures"
						>
							<GlyphHand size={13} />{" "}
							{handGesturesActive() ? "Gestures: ON" : "Gestures"}
						</button>
						<Show when={cognitiveLens() !== "default"}>
							<button
								type="button"
								class="iso-speech-bubble__btn"
								onClick={() => logWhisper(applyCognitiveLens("reset"))}
								title="Click to reset Cognitive Mirror lens"
							>
								◈ {cognitiveLens().replace(/_/g, " ")} ✕
							</button>
						</Show>
						<Show when={holodeck()?.active}>
							<button
								type="button"
								class="iso-speech-bubble__btn"
								onClick={() =>
									void runHolodeckSimulation("clear").then((m) => logWhisper(m))
								}
								title="Clear active 3-timeline Holodeck simulation"
							>
								◰ Holodeck ✕
							</button>
						</Show>
						<Show when={epistemicClaims().length > 0}>
							<span
								style={{
									"font-size": "11px",
									color: "#fbbf24",
									padding: "2px 4px",
								}}
							>
								⚡{" "}
								{
									epistemicClaims().filter((c) => c.status === "contested")
										.length
								}{" "}
								tension ·{" "}
								{epistemicClaims().filter((c) => c.status === "unknown").length}{" "}
								gaps
							</span>
						</Show>
						<button
							type="button"
							onClick={() => openOrUpdateForecastLedgerPortal(forecasts(), true)}
							title="Open Forecast Ledger (I&W Superforecasting Calibration)"
							style={{
								background: "rgba(52,211,153,0.14)",
								color: "#6ee7b7",
								border: "1px solid rgba(52,211,153,0.35)",
								"border-radius": "6px",
								padding: "2px 8px",
								"font-size": "11px",
								cursor: "pointer",
							}}
						>
							◎ Forecasts (
							{forecasts().filter((f) => f.status === "active").length})
						</button>
					</div>
					<Show when={plates().length > 1}>
						<div
							style={{
								display: "flex",
								gap: "4px",
								"flex-wrap": "wrap",
								background: "rgba(7,13,24,0.78)",
								border: "1px solid rgba(56,189,248,0.22)",
								"border-radius": "10px",
								padding: "4px 6px",
								"backdrop-filter": "blur(12px)",
							}}
						>
							<For each={plates()}>
								{(pl) => (
									<button
										type="button"
										class="iso-speech-bubble__btn"
										style={{
											opacity: pl.id === activePlateId() ? "1" : "0.6",
											"font-weight": pl.id === activePlateId() ? "700" : "400",
										}}
										onClick={() => switchHolographicPlate("switch", pl.name)}
									>
										◫ {pl.name}
									</button>
								)}
							</For>
						</div>
					</Show>
					<For
						each={ideaShards()
							.filter((s) => s.stage !== "solid")
							.slice(-3)}
					>
						{(sh) => (
							<div
								style={{
									background: "rgba(10,16,30,0.82)",
									border:
										sh.stage === "liquid"
											? "1px solid rgba(34,211,238,0.42)"
											: "1px solid rgba(167,139,250,0.34)",
									"border-radius": "10px",
									padding: "7px 10px",
									"backdrop-filter": "blur(14px)",
									"font-size": "12px",
									color: "#e2e8f0",
								}}
							>
								<div
									style={{
										display: "flex",
										"justify-content": "space-between",
										gap: "8px",
										"align-items": "center",
									}}
								>
									<span style={{ "font-weight": "600" }}>
										{sh.stage === "liquid" ? "◈" : "◇"} {sh.title}
									</span>
									<span
										style={{
											"font-size": "10px",
											opacity: "0.7",
											"text-transform": "uppercase",
										}}
									>
										{sh.stage}
									</span>
								</div>
								<div
									style={{
										opacity: "0.78",
										"margin-top": "2px",
										"line-height": "1.3",
									}}
								>
									{sh.evidence?.[0] ?? sh.summary}
								</div>
								<div
									style={{ display: "flex", gap: "5px", "margin-top": "6px" }}
								>
									<button
										type="button"
										class="iso-speech-bubble__btn"
										onClick={() =>
											logWhisper(commitShardToSolid(sh, "pipeline"))
										}
									>
										⚡ Pipeline
									</button>
									<button
										type="button"
										class="iso-speech-bubble__btn"
										onClick={() => logWhisper(commitShardToSolid(sh, "portal"))}
									>
										▣ Portal
									</button>
									<button
										type="button"
										class="iso-speech-bubble__btn"
										onClick={() =>
											setIdeaShards((prev) =>
												prev.filter((x) => x.id !== sh.id),
											)
										}
									>
										✕
									</button>
								</div>
							</div>
						)}
					</For>
				</div>

				{/* Data-Wired Sandboxed App Portal Modal (Pillar 5) */}
				<Show when={openPortalNodeId()}>
					{(pid) => {
						const pNode = () => nodes().find((n) => n.id === pid());
						return (
							<Show when={pNode()}>
								{(node) => (
									<AppPortalModal
										node={node()}
										records={portalRecordsById()[pid()] ?? []}
										sculpting={sculptingPortal()}
										onSculpt={(instruction) => {
											void sculptAppPortal(instruction).then((msg) =>
												logWhisper(msg),
											);
										}}
										onClose={() => setOpenPortalNodeId(null)}
										onPortalEvent={(ev) => {
											if (
												ev.action === "project_holodeck" &&
												typeof ev.forecastId === "string"
											) {
												const target = forecasts().find(
													(f) => f.id === ev.forecastId,
												);
												if (target) {
													setHolodeck(buildForecastHolodeck(target));
													setOpenPortalNodeId(null);
													soundEngine.playDirectionalFoley("shard_chime", 0.45);
													logWhisper(
														`Projected "${target.question}" into 3D Holodeck timelines.`,
													);
													return;
												}
											}
											logWhisper(
												`Portal event: ${String(ev.title ?? ev.action ?? "interaction")}`,
											);
											if (ev.title) {
												enqueueUserGoal(
													`Inspect portal event: ${String(ev.title)}`,
													{
														fromVoice: false,
													},
												);
											}
										}}
									/>
								)}
							</Show>
						);
					}}
				</Show>

				{/* Memory inspection now renders as a 3D diegetic holographic screen inside memory-sky.ts */}

				{/* Execution Timeline & Latency Flamegraph Drawer (Pillar 9) */}
				<Show when={flamegraphOpen()}>
					<FlamegraphDrawer
						tasks={tasks()}
						voiceSpans={voiceCascadeSpans()}
						onHoverNode={(nid) => setHighlightedNodeId(nid)}
						onClose={() => {
							setHighlightedNodeId(null);
							setFlamegraphOpen(false);
						}}
					/>
				</Show>

				{/* Multi-Select Collapse-to-Module Floating Bar (Shift+Click 2+ nodes) */}
				<Show when={selectedIds().length >= 2 && !activeModuleId()}>
					<div
						class="os-deck-card"
						style={{
							position: "fixed",
							bottom: "82px",
							left: "50%",
							transform: "translateX(-50%)",
							"z-index": "86",
							display: "flex",
							"align-items": "center",
							gap: "10px",
							padding: "6px 14px",
							"border-radius": "999px",
						}}
					>
						<Typography.Mono>
							{selectedIds().length} nodes selected
						</Typography.Mono>
						<Control.Button
							variant="primary"
							onClick={() => handleCollapseToModule()}
						>
							⊞ Collapse to Module
						</Control.Button>
						<Control.Button variant="ghost" onClick={() => setSelectedIds([])}>
							Clear
						</Control.Button>
					</div>
				</Show>

				{/* Collapsible 3D Module Breadcrumb Dive Banner (Pillar 7) */}
				<Show when={activeModuleId()}>
					{(modId) => {
						const mod = () => nodes().find((n) => n.id === modId());
						return (
							<div
								class="os-deck-card"
								style={{
									position: "fixed",
									top: "68px",
									left: "50%",
									transform: "translateX(-50%)",
									"z-index": "85",
									display: "flex",
									"align-items": "center",
									gap: "10px",
									padding: "6px 14px",
									"border-radius": "999px",
								}}
							>
								<Typography.Mono>
									Board / {mod()?.label ?? modId()} (
									{mod()?.config.moduleMemberIds?.length ?? 0} inner nodes)
								</Typography.Mono>
								<Control.Button
									variant="ghost"
									onClick={() => handleUnpackModule(modId())}
								>
									⊟ Unpack Module
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => setActiveModuleId(null)}
								>
									← Back to Board
								</Control.Button>
							</div>
						);
					}}
				</Show>
			</Page.Main>

			{/* Minimal Floating Whisper Telemetry Pill */}
			<Page.Footer>
				<div class="os-whisper-ticker">
					<Status.Dot level={runtimeRunning() ? "ok" : "off"} />
					<span>{whisper()}</span>
				</div>
			</Page.Footer>
		</Page>
	);
}
