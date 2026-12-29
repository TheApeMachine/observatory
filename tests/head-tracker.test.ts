import assert from "node:assert/strict";
import test from "node:test";
import {
	computeOffAxisFrustum,
	extractEyeSampleFromLandmarks,
	OneEuroFilter,
} from "../src/lib/head-tracker";

const approx = (a: number, b: number, eps = 1e-6) => {
	assert.ok(Math.abs(a - b) <= eps, `Expected ${a} ≈ ${b} (eps=${eps})`);
};

test("head-tracker: computeOffAxisFrustum is symmetric at neutral pose (0, 0, 1)", () => {
	const f = computeOffAxisFrustum({
		targetDist: 20,
		fovDeg: 38,
		aspect: 16 / 9,
		near: 0.2,
		far: 220,
		pose: { nx: 0, ny: 0, nz: 1.0 },
		strength: 1.0,
		glassPlaneRatio: 0.82,
	});
	approx(f.ex, 0);
	approx(f.ey, 0);
	approx(f.ez, f.glassDist);
	approx(f.left, -f.right);
	approx(f.bottom, -f.top);
	assert.ok(f.top > 0);
	assert.ok(f.right > f.top);
});

test("head-tracker: computeOffAxisFrustum shears frustum opposite eye offset to lock virtual glass to bezels", () => {
	const f = computeOffAxisFrustum({
		targetDist: 20,
		fovDeg: 38,
		aspect: 16 / 9,
		near: 0.2,
		far: 220,
		pose: { nx: 0.25, ny: 0.15, nz: 0.8 },
		strength: 1.0,
		glassPlaneRatio: 0.82,
	});
	assert.ok(f.ex > 0);
	assert.ok(f.ey > 0);
	assert.ok(f.ez < f.glassDist);

	const k = 0.2 / f.ez;
	approx(f.right - f.left, 2 * f.halfW * k);
	approx(f.top - f.bottom, 2 * f.halfH * k);
	approx((f.left + f.right) * 0.5, -f.ex * k);
	approx((f.top + f.bottom) * 0.5, -f.ey * k);
});

test("head-tracker: OneEuroFilter dampens rest jitter while tracking fast head movement", () => {
	const filter = new OneEuroFilter(1.2, 0.42, 1.0);
	let maxRestOut = 0;
	for (let i = 0; i < 60; i++) {
		const jitter = i % 2 === 0 ? 0.01 : -0.01;
		const out = filter.filter(jitter, i / 60);
		if (i > 10) maxRestOut = Math.max(maxRestOut, Math.abs(out));
	}
	assert.ok(maxRestOut < 0.005, `Rest jitter too high: ${maxRestOut}`);

	let last = 0;
	for (let i = 60; i < 75; i++) {
		last = filter.filter(0.4, i / 60);
	}
	assert.ok(last > 0.32, `Step response too sluggish: ${last}`);
});

test("head-tracker: extractEyeSampleFromLandmarks prefers iris landmarks and falls back to eye corners", () => {
	const withIris = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
	withIris[468] = { x: 0.42, y: 0.48 };
	withIris[473] = { x: 0.58, y: 0.48 };
	const s1 = extractEyeSampleFromLandmarks(withIris);
	assert.ok(s1 !== null);
	approx(s1.cx, 0.5);
	approx(s1.cy, 0.48);
	approx(s1.ipd, 0.16);

	const cornersOnly = Array.from({ length: 400 }, () => ({ x: 0.5, y: 0.5 }));
	cornersOnly[33] = { x: 0.38, y: 0.5 };
	cornersOnly[133] = { x: 0.46, y: 0.5 };
	cornersOnly[362] = { x: 0.54, y: 0.5 };
	cornersOnly[263] = { x: 0.62, y: 0.5 };
	const s2 = extractEyeSampleFromLandmarks(cornersOnly);
	assert.ok(s2 !== null);
	approx(s2.cx, 0.5);
	approx(s2.ipd, 0.16);
});
