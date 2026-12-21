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
import {
	deleteVaultSecret,
	listVaultSecretNames,
	resolveVaultRefs,
	setVaultSecret,
} from "../src/server/secrets-vault";
import {
	checkOutboundUrlPolicy,
	checkTokenBudgetPolicy,
	getSessionTokenUsage,
	isPrivateOrMetadataHost,
	recordTokenUsage,
	resetSessionTokenUsage,
	saveWardenPolicy,
} from "../src/server/warden-policy";

test("warden-policy: blocks metadata, RFC1918, loopback & enforces allow/deny + token budget", () => {
	assert.equal(isPrivateOrMetadataHost("169.254.169.254"), true);
	assert.equal(isPrivateOrMetadataHost("10.0.0.5"), true);
	assert.equal(isPrivateOrMetadataHost("192.168.1.10"), true);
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
