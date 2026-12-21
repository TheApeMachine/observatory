/**
 * Immutable Survival Spine Invariant Suite.
 *
 * Automatically executed during Stage 2 of every Tier 3 Forge self-evolution
 * promotion so overnight runs can never lobotomize Observatory's rollback
 * watchdog, canary heartbeat, extension isolation, or core wiring.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Survival Spine: coding-sidecar guard & rollback modules intact", () => {
	for (const rel of [
		"coding-sidecar/server.mjs",
		"coding-sidecar/guard.mjs",
		"coding-sidecar/verifier.mjs",
		"coding-sidecar/coder.mjs",
	]) {
		assert.ok(existsSync(path.join(ROOT, rel)), `Missing critical file: ${rel}`);
	}
	const guard = readFileSync(path.join(ROOT, "coding-sidecar/guard.mjs"), "utf8");
	assert.match(guard, /IMMUTABLE_PATTERNS/);
	assert.match(guard, /coding-sidecar/);
	assert.match(guard, /codingBridge/);
	assert.match(guard, /survival-invariants/);
});

test("Survival Spine: index.tsx retains canary heartbeat & voiceBridge wiring", () => {
	const idx = readFileSync(path.join(ROOT, "src/routes/index.tsx"), "utf8");
	assert.match(idx, /getPendingCanary/);
	assert.match(idx, /sendCanaryHeartbeat/);
	assert.match(idx, /codingBridge\.connect\(\)/);
	assert.match(idx, /voiceBridge\.connect\(\)/);
});

test("Survival Spine: extension registry isolates throwing plugins cleanly", async () => {
	const src = readFileSync(path.join(ROOT, "src/lib/extensions/registry.ts"), "utf8");
	assert.match(src, /try\s*\{[\s\S]*mount\(/);
	assert.match(src, /try\s*\{[\s\S]*tick\(/);
	assert.match(src, /disabledIds\.add/);

	// Dynamic behavioral isolation check using Node's native TS stripping
	const reg = await import(path.join(ROOT, "src/lib/extensions/registry.ts"));
	const errors = [];
	const rt = reg.createExtensionRuntime(
		[
			{
				id: "bad-mount",
				name: "Bad Mount",
				sceneLayer: {
					id: "bad-mount",
					name: "Bad Mount",
					mount() {
						throw new Error("boom mount");
					},
				},
			},
			{
				id: "bad-tick",
				name: "Bad Tick",
				sceneLayer: {
					id: "bad-tick",
					name: "Bad Tick",
					mount() {
						return {
							tick() {
								throw new Error("boom tick");
							},
							dispose() {},
						};
					},
				},
			},
			{
				id: "good-plugin",
				name: "Good",
				sceneLayer: {
					id: "good-plugin",
					name: "Good",
					mount() {
						return {
							tick(_t, _dt, st) {
								st.ticked = true;
							},
							dispose() {},
						};
					},
				},
			},
		],
		{ onError: (id, phase) => errors.push(`${id}:${phase}`) },
	);
	const mounted = rt.mountAll({});
	assert.equal(mounted, 2);
	const st = { ticked: false };
	rt.tickAll(1, 0.016, st);
	assert.equal(st.ticked, true, "Healthy plugin must still tick when sibling throws");
	assert.ok(errors.includes("bad-mount:mount"));
	assert.ok(errors.includes("bad-tick:tick"));
	assert.ok(rt.disabled.includes("bad-mount"));
	assert.ok(rt.disabled.includes("bad-tick"));
	rt.disposeAll();
});

test("Survival Spine: starter nodes & DAG pipeline contracts exist", () => {
	const osRuntime = readFileSync(path.join(ROOT, "src/lib/os-runtime.ts"), "utf8");
	assert.match(osRuntime, /export function createStarterNodes/);
	assert.match(osRuntime, /export function createStarterEdges/);
	const pipe = readFileSync(path.join(ROOT, "src/lib/pipeline-engine.ts"), "utf8");
	assert.match(pipe, /class GraphPipelineEngine/);
	assert.match(pipe, /condition-router/);
	assert.match(pipe, /data-transform/);
});
