import type { ObservatoryPlugin } from "../types";

/**
 * Living 3D Voice Waveform Ribbon Plugin.
 *
 * While listening (`voiceListening`) or Master Core is speaking (`lipsRms`),
 * suspends a delicate luminous waveform filament arching cleanly in front of
 * Master Core's projection cone:
 *   - Warm amber reactive to user mic level when listening
 *   - Electric cyan/violet reactive to speech FFT RMS when Master Core replies
 */
const POINTS = 48;

const plugin: ObservatoryPlugin = {
	id: "voice-waveform-ribbon",
	name: "Living 3D Voice Waveform Ribbon",
	sceneLayer: {
		id: "voice-waveform-ribbon",
		name: "Audio-Reactive Voice Filament",
		mount(ctx) {
			const { THREE, world } = ctx;
			const positions = new Float32Array(POINTS * 3);
			const geo = new THREE.BufferGeometry();
			geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
			const mat = new THREE.LineBasicMaterial({
				color: 0x38bdf8,
				transparent: true,
				opacity: 0,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			});
			const line = new THREE.Line(geo, mat);
			line.name = "ext-voice-ribbon";
			world.add(line);

			const amberCol = new THREE.Color(0xfbbf24);
			const cyanCol = new THREE.Color(0x22d3ee);
			let smoothOp = 0;

			return {
				tick(t, _dt, state) {
					const listening = Boolean(state?.voiceListening);
					const lipsRms = Number(state?.lipsRms ?? 0);
					const micLvl = Number(state?.micLevel ?? 0);
					const mPos = state?.masterWorldPos as { x: number; z: number } | undefined;

					const active = listening || lipsRms > 0.04;
					smoothOp += ((active ? 0.85 : 0) - smoothOp) * 0.14;
					if (smoothOp < 0.02 || !mPos) {
						line.visible = false;
						return;
					}
					line.visible = true;
					mat.opacity = smoothOp;
					mat.color.lerp(listening && lipsRms < 0.08 ? amberCol : cyanCol, 0.15);

					const amp = listening && lipsRms < 0.08
						? 0.08 + micLvl * 0.65
						: 0.06 + lipsRms * 0.72;
					const attr = geo.getAttribute("position") as InstanceType<typeof THREE.BufferAttribute>;
					for (let i = 0; i < POINTS; i++) {
						const u = i / (POINTS - 1);
						const x = mPos.x + (u - 0.5) * 4.4;
						const env = Math.sin(u * Math.PI);
						const wave =
							Math.sin(u * 14.0 - t * 9.0) * 0.65 +
							Math.sin(u * 27.0 + t * 13.0) * 0.35;
						const y = 1.65 + wave * amp * env;
						const z = mPos.z + 2.15 + env * 0.35;
						attr.setXYZ(i, x, y, z);
					}
					attr.needsUpdate = true;
				},
				dispose() {
					world.remove(line);
					geo.dispose();
					mat.dispose();
				},
			};
		},
	},
};

export default plugin;
