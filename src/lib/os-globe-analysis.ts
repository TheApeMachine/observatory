/**
 * Tactical LLM analysis when the operator clicks an entity on the expanded
 * MapLibre GL 3D Globe. Extracted from src/routes/index.tsx.
 */
import type {
	GeoAlert,
	GeoEntity,
	GraphEdge,
	GraphNode,
	RuntimeStatus,
} from "./graph-ir";
import {
	resolveConnectedMcpNodes,
	resolveConnectedProvider,
} from "./os-runtime";
import { runLlmAgentTurn } from "../server/runtime-bridge";

export interface GlobeAnalysisState {
	loading: boolean;
	agentLabel: string;
	providerUsed?: string;
	text?: string;
}

export async function runGlobeEntityAnalysis(
	entity: GeoEntity | null,
	deps: {
		setSelectedGeoEntity: (e: GeoEntity | null) => void;
		setGlobeAnalysis: (a: GlobeAnalysisState | null) => void;
		getExpandedGlobeId: () => string | null;
		getNodes: () => GraphNode[];
		getEdges: () => GraphEdge[];
		pulseEdge: (edgeId: string) => void;
		setNodeStatus: (
			nodeId: string,
			status: RuntimeStatus,
			lastEvent?: string,
		) => void;
		getAllowDemoFallback: () => boolean;
		getGeoEntitiesByGlobe: () => Record<string, GeoEntity[]>;
		getCombinedAlertsByGlobe: () => Record<string, GeoAlert[]>;
		appendAgentAlerts: (alerts: GeoAlert[]) => void;
		setLiveModelOnline: (v: boolean) => void;
		logWhisper: (text: string) => void;
	},
): Promise<void> {
	deps.setSelectedGeoEntity(entity);
	if (!entity) {
		deps.setGlobeAnalysis(null);
		return;
	}
	const globeId = deps.getExpandedGlobeId();
	if (!globeId) return;

	const curNodes = deps.getNodes();
	const curEdges = deps.getEdges();

	const outEdge = curEdges.find(
		(e) => e.fromNode === globeId && e.fromPort === 0,
	);
	if (outEdge) deps.pulseEdge(outEdge.id);

	const targetAgent = outEdge
		? curNodes.find((n) => n.id === outEdge.toNode)
		: curNodes.find((n) => n.agentPresetId);

	if (!targetAgent) {
		deps.setGlobeAnalysis({
			loading: false,
			agentLabel: "Unwired Globe",
			text: "Wire Globe OUT:SelectedEntity to a Recon Scout agent to get automatic local LLM intelligence on clicked entities.",
		});
		return;
	}

	deps.setGlobeAnalysis({ loading: true, agentLabel: targetAgent.label });
	deps.setNodeStatus(
		targetAgent.id,
		"thinking",
		`Analyzing ${entity.label ?? entity.id}…`,
	);

	const { providerNode, providerEdge } = resolveConnectedProvider(
		targetAgent.id,
		curNodes,
		curEdges,
	);
	if (providerEdge) deps.pulseEdge(providerEdge.id);
	const connectedMcp = resolveConnectedMcpNodes(
		targetAgent.id,
		curNodes,
		curEdges,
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
				allowDemoFallback: deps.getAllowDemoFallback(),
				connectedMcpServers: connectedMcp,
				liveTelemetry: {
					entities: deps.getGeoEntitiesByGlobe()[globeId] ?? [],
					alerts: deps.getCombinedAlertsByGlobe()[globeId] ?? [],
				},
				graphSnapshot: { nodes: [], edges: [] },
			},
		});
		if (res.emittedAlerts.length > 0) {
			deps.appendAgentAlerts(res.emittedAlerts);
		}
		if (res.liveModel) deps.setLiveModelOnline(true);
		deps.setNodeStatus(
			targetAgent.id,
			res.wireProtocol === "error" ? "error" : "idle",
			`Analyzed ${entity.label}`,
		);
		deps.setGlobeAnalysis({
			loading: false,
			agentLabel: targetAgent.label,
			providerUsed: `${res.liveModel ? "LIVE · " : ""}${res.providerUsed} (${res.wireProtocol})`,
			text: res.reply,
		});
		deps.logWhisper(`[${targetAgent.label}] Analyzed ${entity.label}`);
	} catch {
		deps.setNodeStatus(targetAgent.id, "error", "Analysis failed");
		deps.setGlobeAnalysis({
			loading: false,
			agentLabel: targetAgent.label,
			text: "Could not complete entity analysis.",
		});
	}
}
