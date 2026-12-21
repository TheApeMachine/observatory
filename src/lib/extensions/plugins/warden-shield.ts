import type { ObservatoryPlugin } from "../types";

/**
 * Warden's Physical Amber Hex-Shield (Approval Mode Containment Wall).
 *
 * When a Ghost Blueprint proposal is awaiting approval (`state.hasGhostProposal`),
 * raises a shimmering amber hexagonal barrier separating the proposed ghost nodes
 * from the live board. Drops smoothly into the deck on approval/rejection.
 */
const plugin: ObservatoryPlugin = {
	id: "warden-shield",
	name: "Warden Amber Hex-Shield",
	sceneLayer: {
		id: "warden-shield",
		name: "Blueprint Containment Barrier",
		mount(ctx) {
			const { THREE, world } = ctx;

			const shieldGeo = new THREE.PlaneGeometry(5.6, 2.8, 12, 6);
			const shieldMat = new THREE.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				side: THREE.DoubleSide,
				blending: THREE.AdditiveBlending,
				uniforms: {
					uTime: { value: 0 },
					uOpacity: { value: 0 },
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
					uniform float uOpacity;
					varying vec2 vUv;
					void main() {
						float gx = abs(fract(vUv.x * 11.0 - 0.5) - 0.5);
						float gy = abs(fract(vUv.y * 5.5 - 0.5) - 0.5);
						float grid = smoothstep(0.42, 0.49, max(gx, gy));
						float scan = 0.55 + 0.45 * sin(vUv.y * 18.0 - uTime * 3.8);
						float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x)
						           * smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
						vec3 col = mix(vec3(0.96, 0.62, 0.04), vec3(1.0, 0.88, 0.45), grid * scan);
						float alpha = (0.12 + grid * 0.55 * scan) * edge * uOpacity;
						gl_FragColor = vec4(col, alpha);
					}
				`,
			});

			const wall = new THREE.Mesh(shieldGeo, shieldMat);
			wall.position.set(0, -1.6, 0);
			wall.visible = false;
			wall.name = "ext-warden-hex-shield";
			world.add(wall);

			let currentOpacity = 0;

			return {
				tick(t, _dt, state) {
					const hasGhost = Boolean(state?.hasGhostProposal);
					const gPos = state?.ghostWorldPos as
						| { x: number; y: number; z: number }
						| undefined;
					const targetOp = hasGhost && gPos ? 1.0 : 0.0;
					currentOpacity += (targetOp - currentOpacity) * 0.1;

					if (currentOpacity < 0.01) {
						wall.visible = false;
						return;
					}
					wall.visible = true;
					shieldMat.uniforms.uTime.value = t;
					shieldMat.uniforms.uOpacity.value = currentOpacity;
					if (gPos) {
						wall.position.set(gPos.x, -1.4 + currentOpacity * 2.8, gPos.z + 1.85);
					}
				},
				dispose() {
					world.remove(wall);
					shieldGeo.dispose();
					shieldMat.dispose();
				},
			};
		},
	},
};

export default plugin;
