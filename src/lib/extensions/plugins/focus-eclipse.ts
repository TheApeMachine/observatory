import type { ObservatoryPlugin } from "../types";

/**
 * "Deep-Work Eclipse" Flow-State Timer Plugin.
 *
 * When `state.eclipse` is active (`{ startedAt, durationMs }`), projects a
 * calm orbital eclipse progress arc directly along the distant compass horizon
 * ring — giving peripheral awareness of remaining focus time with zero digital
 * countdown anxiety.
 */
const plugin: ObservatoryPlugin = {
	id: "focus-eclipse",
	name: "Deep-Work Eclipse Horizon Arc",
	sceneLayer: {
		id: "focus-eclipse",
		name: "Peripheral Focus Eclipse Arc",
		mount(ctx) {
			const { THREE, world } = ctx;
			const radius = 27.6;
			const segments = 96;
			const positions = new Float32Array((segments + 1) * 3);
			const geo = new THREE.BufferGeometry();
			geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

			const mat = new THREE.LineBasicMaterial({
				color: 0xfbbf24,
				transparent: true,
				opacity: 0.72,
				depthWrite: false,
			});
			const arc = new THREE.Line(geo, mat);
			arc.visible = false;
			arc.name = "ext-focus-eclipse-arc";
			world.add(arc);

			let lastProgress = -1;

			return {
				tick(t, _dt, state) {
					const ec = state?.eclipse as
						| { startedAt: number; durationMs: number }
						| undefined;
					if (!ec || !ec.durationMs) {
						arc.visible = false;
						lastProgress = -1;
						return;
					}
					arc.visible = true;
					const progress = Math.max(
						0,
						Math.min(1, (Date.now() - ec.startedAt) / ec.durationMs),
					);
					const remaining = 1 - progress;
					if (Math.abs(progress - lastProgress) > 0.002) {
						lastProgress = progress;
						const count = Math.max(2, Math.round(remaining * segments));
						const attr = geo.getAttribute("position") as InstanceType<typeof THREE.BufferAttribute>;
						for (let i = 0; i <= count; i++) {
							const a = (i / segments) * Math.PI * 2 - Math.PI / 2;
							attr.setXYZ(i, Math.cos(a) * radius, 0.05, Math.sin(a) * radius);
						}
						attr.needsUpdate = true;
						geo.setDrawRange(0, count + 1);
					}
					mat.opacity = 0.58 + 0.16 * Math.sin(t * 0.9);
					mat.color.setHex(remaining < 0.12 ? 0xf59e0b : 0x38bdf8);
				},
				dispose() {
					world.remove(arc);
					geo.dispose();
					mat.dispose();
				},
			};
		},
	},
};

export default plugin;
