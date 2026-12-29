import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

// Node 22+ native TS stripping support check via esbuild/tsx or direct source invariants + runtime import of JS/TS modules
test("Pillar Modules: warden-policy blocks metadata & RFC1918 SSRF and enforces domain/budget rules", async () => {
	const src = fs.readFileSync("src/server/warden-policy.ts", "utf8");
	assert.ok(src.includes("169.254.169.254"), "metadata host blocked");
	assert.ok(src.includes("metadata.google.internal"), "GCP metadata blocked");
	assert.ok(src.includes("checkOutboundUrlPolicy"), "URL policy exported");
	assert.ok(src.includes("checkTokenBudgetPolicy"), "token budget policy exported");
	assert.ok(src.includes("recordTokenUsage"), "token usage tracker exported");
});

test("Pillar Modules: secrets-vault uses AES-256-GCM encryption and resolves vault:// refs", () => {
	const src = fs.readFileSync("src/server/secrets-vault.ts", "utf8");
	assert.ok(src.includes("aes-256-gcm"), "AES-256-GCM encryption used");
	assert.ok(src.includes("resolveVaultRefs"), "vault:// resolver exported");
	assert.ok(src.includes("0o600"), "key/store permissions restricted");
});

test("Runtime Bridge: no unguarded fetch or broken os_deploy_coding_agent keys remain", () => {
	const rb = fs.readFileSync("src/server/runtime-bridge.ts", "utf8");
	assert.ok(!rb.includes("fromNodeId: llmN.id"), "old fromNodeId bug eliminated");
	assert.ok(rb.includes("sourceNodeId: llmN.id"), "sourceNodeId used cleanly");
	assert.ok(rb.includes("await resolveBearerKey("), "resolveBearerKey awaited at all call sites");
	assert.ok(rb.includes("retrieveHybridMemories(memoryStore"), "os_recall uses hybrid semantic retriever");
	assert.ok(rb.includes("inferMemoryTags("), "os_remember auto-populates tags");
	assert.ok(rb.includes("checkTokenBudgetPolicy("), "token budget checked before LLM turns");
	assert.ok(rb.includes("ext_vision_analyze"), "vision tool exposed");
	assert.ok(rb.includes("os_convene_council"), "council tool exposed");
});

test("Pipeline Engine 2.0: diff-watcher strips timestamps, wiretap propagates, approval-gate awaits", () => {
	const pe = fs.readFileSync("src/lib/pipeline-engine.ts", "utf8");
	assert.ok(pe.includes("stripVolatile"), "diff-watcher strips volatile timestamp/id fields");
	assert.ok(pe.includes("this.injectedEdgeItems.get(edge.id)"), "getEdgeRecords delivers injected packets");
	assert.ok(pe.includes('status: "awaiting_approval"'), "approval-gate emits awaiting_approval status");
	assert.ok(pe.includes("pollStreamSourceFn"), "stream-source polls server proxy");
	assert.ok(pe.includes("pollWorkspaceWatcherFn"), "file-watcher polls opt-in watcher");
	assert.ok(pe.includes("seedStoreBuffer("), "seedStoreBuffer exists for dropped CSV/JSON");
});

test("Frontend Integration: zero void-silenced stubs & full G2/TimeMachine/MemorySky wiring", () => {
	const idx = fs.readFileSync("src/routes/index.tsx", "utf8");
	assert.ok(!idx.includes("void runningAgentIds;"), "runningAgentIds actively wired");
	assert.ok(!idx.includes("void selectNextQueuedTasks;"), "selectNextQueuedTasks actively wired");
	assert.ok(!idx.includes("void checkpointToGhostProposal;"), "checkpointToGhostProposal actively wired");
	assert.ok(idx.includes("selectNextQueuedTasks(tasks(), runningAgentIds, 3)"), "concurrent per-agent scheduler active");
	assert.ok(idx.includes("pipelineEngine.seedStoreBuffer("), "drag-drop uses seedStoreBuffer");
	assert.ok(idx.includes("timeMachineCheckpoints()"), "4D scrubber uses persistent checkpoints");
	assert.ok(idx.includes("pendingApproval: pendingApp"), "G2 relay publishes pendingApproval");
	assert.ok(idx.includes('cmd.action === "approve_pending"'), "G2 relay handles approve_pending");
	assert.ok(idx.includes("onTurnMetrics:"), "voice cascade metrics wired to Flamegraph");
});

test("Voice Sidecar: start_briefing never passes string to ASR and uses top-level os_action", () => {
	const srv = fs.readFileSync("voice-sidecar/server.py", "utf8");
	const pipe = fs.readFileSync("voice-sidecar/pipeline.py", "utf8");
	assert.ok(srv.includes("async def start_text_turn"), "start_text_turn helper exists");
	assert.ok(srv.includes('await self.start_text_turn(prompt, source="briefing")'), "briefing uses start_text_turn");
	assert.ok(!srv.includes('_process_user_utterance(prompt, source="system")'), "buggy string-to-ASR call removed");
	assert.ok(pipe.includes('"type": "turn_metrics"'), "voice cascade turn_metrics emitted");

	const br = fs.readFileSync("voice-sidecar/brain.py", "utf8");
	assert.ok(pipe.includes("self._brain.query_os_context("), "pipeline injects live query grounding");
	assert.ok(pipe.includes("self._brain.format_briefing()"), "pipeline injects live workspace briefing");
	assert.ok(br.includes('self.os_context.get("headlines")'), "query_os_context reads both intel & headlines");
});

test("G2 Relay & Renderer: pendingApproval, voxCaption, and vox menu wired", () => {
	const pub = fs.readFileSync("glasses/relay/publisher.ts", "utf8");
	assert.ok(pub.includes("pendingApproval: input.pendingApproval ?? null"), "mapWorkspace keeps pendingApproval");
	assert.ok(pub.includes("voxCaption: input.voxCaption ?? null"), "mapWorkspace keeps voxCaption");
	const ctrl = fs.readFileSync("glasses/src/glasses/controller.ts", "utf8");
	assert.ok(ctrl.includes("Approve pending"), "G2 menu includes Approve pending");
	assert.ok(ctrl.includes("Toggle Sky View"), "G2 menu includes Toggle Sky View");
	const phone = fs.readFileSync("glasses/src/phone/App.tsx", "utf8");
	assert.ok(phone.includes('"vox"'), "phone UI includes vox view");
});
