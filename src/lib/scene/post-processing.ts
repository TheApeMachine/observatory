/**
 * Post-processing stack for Observatory's 3D IsometricGrid:
 * Hardware 4x MSAA HalfFloat render target + AgX-tuned UnrealBloomPass
 * + Cinema Finish ShaderPass (chromatic pulse, macro bokeh, color grade,
 * film grain, vignette, anamorphic letterbox) + OutputPass.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export interface PostProcessingHandle {
	composer: EffectComposer;
	composerTarget: THREE.WebGLRenderTarget;
	bloomPass: UnrealBloomPass;
	cinemaPass: ShaderPass;
	dispose: () => void;
}

export function createPostProcessing(
	renderer: THREE.WebGLRenderer,
	scene: THREE.Scene,
	camera: THREE.PerspectiveCamera,
): PostProcessingHandle {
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
	const outputPass = new OutputPass();
	composer.addPass(renderPass);
	composer.addPass(bloomPass);
	composer.addPass(cinemaPass);
	composer.addPass(outputPass);

	return {
		composer,
		composerTarget,
		bloomPass,
		cinemaPass,
		dispose: () => {
			composer.dispose();
			composerTarget.dispose();
		},
	};
}
