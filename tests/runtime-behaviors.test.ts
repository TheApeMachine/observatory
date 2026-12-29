import assert from "node:assert/strict";
import test from "node:test";
import { computeTidyBoardLayout } from "../src/lib/auto-layout";
import type { GraphEdge, GraphNode, OsMemoryEntry } from "../src/lib/graph-ir";
import {
	buildMemoryConstellationEdges,
	inferMemoryTags,
	retrieveHybridMemories,
} from "../src/lib/memory-graph";
import {
	checkpointToGhostProposal,
	computeTimeMachineDiff,
	createCheckpoint,
} from "../src/lib/time-machine";
import { pickAgentForTask } from "../src/lib/task-scheduler";
import {
	deleteVaultSecret,
	listVaultSecretNames,
	resolveVaultRefs,
	setVaultSecret,
} from "../src/server/secrets-vault";
import {
	checkOutboundUrlPolicy,
	checkOutboundUrlPolicyWithDns,
	checkTokenBudgetPolicy,
	DEFAULT_WARDEN_POLICY,
	getSessionTokenUsage,
	isPrivateOrMetadataHost,
	recordTokenUsage,
	resetSessionTokenUsage,
	saveWardenPolicy,
} from "../src/server/warden-policy";
import { GraphPipelineEngine } from "../src/lib/pipeline-engine";
import { extractWorkflowBlueprint } from "../src/lib/workflow-blueprint";
import {
	computeNodePatina,
	findArchiveEligibleNodes,
} from "../src/lib/patina";
import {
	collapseNodesToModule,
	unpackModuleNodesAndEdges,
} from "../src/lib/module-graph";

test("warden-policy: blocks metadata, RFC1918, loopback & enforces allow/deny + token budget", () => {
	assert.equal(isPrivateOrMetadataHost("169.254.169.254"), true);
	assert.equal(isPrivateOrMetadataHost("10.0.0.5"), true);
	assert.equal(isPrivateOrMetadataHost("192.168.1.10"), true);
	assert.equal(isPrivateOrMetadataHost("fd12:3456:789a::1"), true);
	assert.equal(isPrivateOrMetadataHost("fc00::1"), true);
	assert.equal(isPrivateOrMetadataHost("fda.gov"), false);
	assert.equal(isPrivateOrMetadataHost("fdic.gov"), false);
	assert.equal(isPrivateOrMetadataHost("example.com"), false);

	const meta = checkOutboundUrlPolicy("http://169.254.169.254/latest/meta-data/", {
		kind: "fetch",
		policy: {
			allowPrivateIps: true,
			allowedPrivateHosts: [],
			allowedDomains: [],
			blockedDomains: [],
			sessionTokenBudget: 1000,
			requireWebhookApproval: false,
			updatedAt: Date.now(),
		},
	});
	assert.equal(meta.ok, false, "cloud metadata must always be blocked");

	const priv = checkOutboundUrlPolicy("http://10.2.3.4/internal", {
		kind: "fetch",
		policy: {
			allowPrivateIps: false,
			allowedPrivateHosts: [],
			allowedDomains: [],
			blockedDomains: [],
			sessionTokenBudget: 1000,
			requireWebhookApproval: false,
			updatedAt: Date.now(),
		},
	});
	assert.equal(priv.ok, false, "RFC1918 blocked when allowPrivateIps=false");

	const pub = checkOutboundUrlPolicy("https://api.github.com/repos", {
		kind: "fetch",
		policy: {
			allowPrivateIps: false,
			allowedPrivateHosts: [],
			allowedDomains: ["github.com"],
			blockedDomains: [],
			sessionTokenBudget: 1000,
			requireWebhookApproval: false,
			updatedAt: Date.now(),
		},
	});
	assert.equal(pub.ok, true, "allowlisted subdomain allowed");

	const wh = checkOutboundUrlPolicy("https://hooks.slack.com/x", {
		kind: "webhook",
		policy: {
			allowPrivateIps: false,
			allowedPrivateHosts: [],
			allowedDomains: [],
			blockedDomains: [],
			sessionTokenBudget: 1000,
			requireWebhookApproval: true,
			updatedAt: Date.now(),
		},
	});
	assert.equal(wh.ok, false, "webhook blocked when requireWebhookApproval=true");

	resetSessionTokenUsage();
	const prev = saveWardenPolicy({ sessionTokenBudget: 500 });
	assert.equal(checkTokenBudgetPolicy(prev).ok, true);
	recordTokenUsage(600);
	assert.equal(checkTokenBudgetPolicy(prev).ok, false, "budget exceeded caught");
	assert.ok(getSessionTokenUsage().used >= 600);
	saveWardenPolicy({ sessionTokenBudget: 250_000 });
	resetSessionTokenUsage();
});

test("secrets-vault: round-trips encrypted secrets and resolves vault:// references", () => {
	const name = `TEST_SECRET_${Date.now()}`;
	setVaultSecret(name, "super-secret-value-42");
	const names = listVaultSecretNames().map((x) => x.name);
	assert.ok(names.includes(name), "secret name listed");
	assert.equal(
		resolveVaultRefs(`Bearer vault://${name}`),
		"Bearer super-secret-value-42",
	);
	assert.equal(deleteVaultSecret(name), true);
	assert.equal(
		resolveVaultRefs(`Bearer vault://${name}`),
		`Bearer vault://${name}`,
		"deleted ref remains unresolved",
	);
});

test("memory-graph: hybrid retrieval, semantic constellation links & tag inference", () => {
	const mems: OsMemoryEntry[] = [
		{ id: "m1", key: "tokyo_seismic_watch", value: "Monitor M5+ earthquakes near Tokyo Japan", category: "watch", updatedAt: 1 },
		{ id: "m2", key: "japan_aviation", value: "Track flights and earthquakes around Tokyo bay", category: "watch", updatedAt: 2 },
		{ id: "m3", key: "theme_pref", value: "User prefers dark cinema lighting stock", category: "preference", updatedAt: 3 },
	];
	const hits = retrieveHybridMemories(mems, "Tokyo earthquake watch", { limit: 2 });
	assert.ok(hits.length >= 1);
	assert.equal(hits[0].entry.id, "m1");
	const edges = buildMemoryConstellationEdges(mems, 0.22);
	assert.ok(edges.some((e) => (e.fromId === "m1" && e.toId === "m2") || (e.fromId === "m2" && e.toId === "m1")));
	const tags = inferMemoryTags(mems[0]);
	assert.ok(tags.includes("watch"));
});

test("time-machine: computes moved/changed/removed/added diffs & GhostProposal fork", () => {
	const mkNode = (id: string, x: number, z: number, label = id): GraphNode => ({
		id,
		componentId: "api-gateway",
		label,
		category: "Test",
		grid: [x, z] as [number, number],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Local", lng: 0, lat: 0 },
		config: {},
		runtimeState: { status: "idle", metrics: {} },
	});
	const cp = createCheckpoint({
		nodes: [mkNode("a", 0, 0), mkNode("b", 1, 0), mkNode("gone", 2, 0)],
		edges: [],
		memoriesCount: 3,
		activeIncidentCount: 0,
		label: "Test CP",
		cause: "test",
	});
	const cur = [mkNode("a", 0, 0), mkNode("b", 5, 0), mkNode("fresh", -1, 0)];
	const diff = computeTimeMachineDiff(cp, cur);
	assert.deepEqual(diff.changed.map((x) => x.id), ["b"]);
	assert.deepEqual(diff.removed.map((x) => x.id), ["gone"]);
	assert.deepEqual(diff.added.map((x) => x.id), ["fresh"]);

	const ghost = checkpointToGhostProposal(cp, cur);
	assert.equal(ghost.nodes.length, 1);
	assert.equal(ghost.nodes[0].isGhost, true);
	assert.equal(ghost.proposerNodeId, "time-machine");
});

test("auto-layout: produces collision-free integer grid coordinates for DAG lanes", () => {
	const mk = (id: string): GraphNode => ({
		id,
		componentId: "api-gateway",
		label: id,
		category: "Test",
		grid: [0, 0] as [number, number],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Local", lng: 0, lat: 0 },
		config: {},
		runtimeState: { status: "idle", metrics: {} },
	});
	const nodes: GraphNode[] = [mk("src"), mk("tr"), mk("disp"), mk("store"), mk("solo")];
	const edges: GraphEdge[] = [
		{ id: "e1", fromNode: "src", fromPort: 0, toNode: "tr", toPort: 0, protocol: "https", contract: "data_stream" },
		{ id: "e2", fromNode: "tr", fromPort: 0, toNode: "disp", toPort: 0, protocol: "sse", contract: "data_stream" },
		{ id: "e3", fromNode: "tr", fromPort: 0, toNode: "store", toPort: 0, protocol: "sse", contract: "data_stream" },
	];
	const layout = computeTidyBoardLayout(nodes, edges);
	assert.equal(layout.size, 5);
	const cells = new Set([...layout.values()].map(([x, z]) => `${x},${z}`));
	assert.equal(cells.size, 5, "zero grid collisions");
});

test("warden-policy: blocks DNS-rebinding domains and local Vite/MCP ports (3000, 3200-3299)", async () => {
	// 1. Port 3000 and 3200-3299 blocked even when allowPrivateIps is true
	const port3000 = checkOutboundUrlPolicy("http://127.0.0.1:3000/api", {
		kind: "fetch",
		policy: { ...DEFAULT_WARDEN_POLICY, allowPrivateIps: true, allowedPrivateHosts: [] },
	});
	assert.equal(port3000.ok, false);
	assert.match(port3000.reason ?? "", /port 3000/i);

	const port3205 = checkOutboundUrlPolicy("http://localhost:3205/mcp", {
		kind: "fetch",
		policy: { ...DEFAULT_WARDEN_POLICY, allowPrivateIps: true, allowedPrivateHosts: [] },
	});
	assert.equal(port3205.ok, false);
	assert.match(port3205.reason ?? "", /port 3205/i);

	// 2. DNS-rebinding domain resolving to 127.0.0.1 or 169.254.169.254 is blocked
	const rebindLoopback = await checkOutboundUrlPolicyWithDns(
		"https://rebind.attacker.example/data",
		{
			kind: "fetch",
			policy: { ...DEFAULT_WARDEN_POLICY, allowPrivateIps: false, allowedPrivateHosts: [] },
			lookupFn: async () => [{ address: "127.0.0.1", family: 4 }],
		},
	);
	assert.equal(rebindLoopback.ok, false);
	assert.match(rebindLoopback.reason ?? "", /DNS-rebinding SSRF guard/i);

	const nipIo = await checkOutboundUrlPolicyWithDns(
		"http://127.0.0.1.nip.io:8080/secret",
		{
			kind: "fetch",
			policy: { ...DEFAULT_WARDEN_POLICY, allowPrivateIps: false, allowedPrivateHosts: [] },
		},
	);
	assert.equal(nipIo.ok, false);
	assert.match(nipIo.reason ?? "", /DNS-rebinding/i);
});

test("pipeline-engine: diff-watcher preserves emitted deltas across unrelated pipeline ticks", async () => {
	const engine = new GraphPipelineEngine();
	const mkNode = (
		id: string,
		specialKind: GraphNode["specialKind"],
		config: GraphNode["config"] = {},
	): GraphNode => ({
		id,
		componentId: "api-gateway",
		specialKind,
		label: id,
		category: "Composable Pipelines",
		grid: [0, 0],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Local", lng: 0, lat: 0 },
		config,
		runtimeState: { status: "idle", metrics: {} },
	});

	const nodes: GraphNode[] = [
		mkNode("stream-a", "stream-source"),
		mkNode("diff-1", "diff-watcher", { diffKeyField: "title" }),
		mkNode("disp-1", "intel-reader-display"),
		mkNode("stream-unrelated", "stream-source"),
	];
	const edges: GraphEdge[] = [
		{
			id: "e1",
			fromNode: "stream-a",
			fromPort: 0,
			toNode: "diff-1",
			toPort: 0,
			protocol: "sse",
			contract: "data_stream",
		},
		{
			id: "e2",
			fromNode: "diff-1",
			fromPort: 0,
			toNode: "disp-1",
			toPort: 0,
			protocol: "sse",
			contract: "data_stream",
		},
	];

	engine.ingestExternalRecords("stream-a", [
		{
			id: "item-1",
			title: "Alpha Signal",
			summary: "v1",
			source: "test",
			category: "intel",
			timestamp: 1000,
		},
	]);

	const res1 = await engine.stepGraph(nodes, edges);
	assert.equal(res1.recordsByNode["diff-1"]?.length, 1);
	assert.match(res1.recordsByNode["diff-1"][0].summary, /\[ADDED\]/);
	assert.equal(res1.recordsByNode["disp-1"]?.length, 1);

	// Unrelated node updates; stream-a input to diff-1 has NOT changed
	engine.ingestExternalRecords("stream-unrelated", [
		{
			id: "other-1",
			title: "Unrelated",
			summary: "ping",
			source: "other",
			category: "intel",
			timestamp: 2000,
		},
	]);
	const res2 = await engine.stepGraph(nodes, edges);
	assert.equal(
		res2.recordsByNode["diff-1"]?.length,
		1,
		"diff-watcher should preserve cached deltas when its own upstream input has not changed",
	);
	assert.equal(res2.recordsByNode["disp-1"]?.length, 1);
});

test("workflow-blueprint & module-graph: preserves Pipelines 2.0 node kinds and reconciles collapsed module edges on unpack", () => {
	const mk = (
		id: string,
		specialKind: GraphNode["specialKind"],
		gx = 0,
	): GraphNode => ({
		id,
		componentId: "api-gateway",
		specialKind,
		label: id,
		category: "Composable Pipelines",
		grid: [gx, 0],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Local", lng: 0, lat: 0 },
		config: {},
		runtimeState: { status: "idle", metrics: {} },
	});

	const nodes: GraphNode[] = [
		mk("src", "stream-source", -2),
		mk("diff", "diff-watcher", -1),
		mk("join", "merge-join", 0),
		mk("gate", "approval-gate", 1),
		mk("disp", "intel-reader-display", 2),
		mk("extra-sink", "http-sink", 3),
	];
	const edges: GraphEdge[] = [
		{ id: "e-in", fromNode: "src", fromPort: 0, toNode: "diff", toPort: 0, protocol: "sse", contract: "data_stream" },
		{ id: "e-mid", fromNode: "diff", fromPort: 0, toNode: "join", toPort: 0, protocol: "sse", contract: "data_stream" },
		{ id: "e-mid2", fromNode: "join", fromPort: 0, toNode: "gate", toPort: 0, protocol: "sse", contract: "data_stream" },
		{ id: "e-out", fromNode: "gate", fromPort: 0, toNode: "disp", toPort: 0, protocol: "sse", contract: "data_stream" },
	];

	// 1. Verify extractWorkflowBlueprint keeps diff-watcher, merge-join, approval-gate, stream-source
	const bp = extractWorkflowBlueprint(nodes, edges, "Pipelines 2.0");
	const exportedKinds = new Set(bp.nodes.map((n) => n.specialKind));
	assert.ok(exportedKinds.has("stream-source"));
	assert.ok(exportedKinds.has("diff-watcher"));
	assert.ok(exportedKinds.has("merge-join"));
	assert.ok(exportedKinds.has("approval-gate"));

	// 2. Collapse ["diff", "join", "gate"] into a module
	const collapsed = collapseNodesToModule(
		nodes,
		edges,
		["diff", "join", "gate"],
		"mod-test",
	);
	assert.ok(collapsed);

	// While collapsed: delete the outgoing edge to "disp" and wire a NEW outgoing edge from "mod-test" to "extra-sink"
	const newEdge: GraphEdge = {
		id: "e-new-out",
		fromNode: "mod-test",
		fromPort: 0,
		toNode: "extra-sink",
		toPort: 0,
		protocol: "https",
		contract: "data_stream",
	};
	const editedEdges = collapsed.nextEdges
		.filter((e) => !(e.fromNode === "mod-test" && e.toNode === "disp"))
		.concat(newEdge);

	const unpacked = unpackModuleNodesAndEdges(
		collapsed.nextNodes,
		editedEdges,
		"mod-test",
	);
	assert.ok(unpacked);
	// Deleted edge to "disp" must NOT be resurrected
	assert.equal(
		unpacked.restoredEdges.some((e) => e.toNode === "disp"),
		false,
		"Deleted boundary edge should not be resurrected on unpack",
	);
	// Newly wired edge to "extra-sink" must be re-attached to the module's exit internal node ("gate")
	const reattached = unpacked.restoredEdges.find(
		(e) => e.toNode === "extra-sink",
	);
	assert.ok(reattached, "Newly wired edge on collapsed module should be preserved");
	assert.equal(reattached.fromNode, "gate");
});

test("secrets-vault: blocks arbitrary host env var exfiltration via vault:// refs", () => {
	const prevOpenAi = process.env.OPENAI_API_KEY;
	const prevObsSecret = process.env.OBSERVATORY_SECRET_UNIT_ALLOW;
	process.env.OPENAI_API_KEY = "sk-host-secret-do-not-leak";
	process.env.OBSERVATORY_SECRET_UNIT_ALLOW = "allowed-scoped-secret";
	try {
		// Bare host env var must NOT be resolved
		assert.equal(
			resolveVaultRefs("Bearer vault://OPENAI_API_KEY"),
			"Bearer vault://OPENAI_API_KEY",
		);
		// Explicitly scoped OBSERVATORY_SECRET_* MUST still resolve
		assert.equal(
			resolveVaultRefs("Bearer vault://UNIT_ALLOW"),
			"Bearer allowed-scoped-secret",
		);
	} finally {
		if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
		else process.env.OPENAI_API_KEY = prevOpenAi;
		if (prevObsSecret === undefined) delete process.env.OBSERVATORY_SECRET_UNIT_ALLOW;
		else process.env.OBSERVATORY_SECRET_UNIT_ALLOW = prevObsSecret;
	}
});

test("patina: never ages or archives Warden even when specialKind is undefined", () => {
	const now = Date.now();
	const thirtyDaysAgo = now - 30 * 24 * 3_600_000;
	const wardenNode: GraphNode = {
		id: "warden-guard",
		componentId: "agent-warden",
		agentPresetId: "warden",
		label: "Warden",
		category: "agent",
		grid: [1, 1],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "Observatory", lng: 0, lat: 0 },
		config: {},
		runtimeState: { status: "idle", metrics: {}, lastUpdatedAt: thirtyDaysAgo },
	};
	assert.equal(computeNodePatina(wardenNode, now), 0);
	assert.deepEqual(findArchiveEligibleNodes([wardenNode], 168, now), []);
});

test("task-scheduler: pickAgentForTask selects Biscuit over Warden even when os-architect was replaced", () => {
	const wardenNode: GraphNode = {
		id: "warden-guard",
		componentId: "guardrails",
		agentPresetId: "warden",
		label: "Warden · Policy Guard",
		category: "3D Robot Agents",
		grid: [0, -1],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "EU", lng: 0, lat: 0 },
		config: {},
		runtimeState: { status: "idle", metrics: {} },
	};
	const biscuitMk2: GraphNode = {
		id: "node-30",
		componentId: "agent-orchestrator",
		agentPresetId: "biscuit",
		label: "Biscuit Mk II · Ops Agent",
		category: "3D Robot Agents",
		grid: [0, 1],
		turn: 0,
		typeIndex: 0,
		stateIndex: 0,
		region: { label: "EU", lng: 0, lat: 0 },
		config: {},
		runtimeState: { status: "idle", metrics: {} },
	};
	const picked = pickAgentForTask(
		[wardenNode, biscuitMk2],
		undefined,
		"user_goal",
		true,
		"architect",
	);
	assert.equal(picked?.id, "node-30");
	const defaultPicked = pickAgentForTask(
		[wardenNode, biscuitMk2],
		undefined,
		"user_goal",
	);
	assert.equal(defaultPicked?.id, "node-30");
});
