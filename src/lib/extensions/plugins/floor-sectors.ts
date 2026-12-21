import type { ObservatoryPlugin } from "../types";

/**
 * Architectural Floor Sectors ("Aircraft Carrier Deck" Spatial Memory).
 *
 * Groups connected pipeline subgraphs into whisper-thin recessed zone outlines
 * etched flush onto the dark slate deck around their bounding cells, subtly
 * tinted in each sector's signature hue.
 */
interface SectorInfo {
	id: string;
	minX: number;
	maxX: number;
	minZ: number;
	maxZ: number;
	color: string;
}

const plugin: ObservatoryPlugin = {
	id: "floor-sectors",
	name: "Architectural Floor Sectors",
	sceneLayer: {
		id: "floor-sectors",
		name: "Etched Deck Zone Outlines",
		mount(ctx) {
			const { THREE, world, gridStep } = ctx;
			const group = new THREE.Group();
			group.name = "ext-floor-sectors";
			world.add(group);

			let lastSig = "";
			const activeObjs: Array<{ dispose: () => void }> = [];

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const o of activeObjs) o.dispose();
				activeObjs.length = 0;
			};

			return {
				tick(_t, _dt, state) {
					const sectors = (state?.sectors as SectorInfo[] | undefined) ?? [];
					const sig = sectors
						.map((s) => `${s.id}:${s.minX},${s.maxX},${s.minZ},${s.maxZ},${s.color}`)
						.join("|");
					if (sig === lastSig) return;
					lastSig = sig;
					clear();

					const pad = gridStep * 0.56;
					for (const s of sectors) {
						const w = (s.maxX - s.minX) * gridStep + pad * 2;
						const d = (s.maxZ - s.minZ) * gridStep + pad * 2;
						const cx = ((s.minX + s.maxX) / 2) * gridStep;
						const cz = ((s.minZ + s.maxZ) / 2) * gridStep;

						const planeGeo = new THREE.PlaneGeometry(w, d);
						const edgeGeo = new THREE.EdgesGeometry(planeGeo);
						const col = new THREE.Color(s.color || "#38BDF8");
						const lineMat = new THREE.LineBasicMaterial({
							color: col,
							transparent: true,
							opacity: 0.28,
							depthWrite: false,
						});
						const fillMat = new THREE.MeshBasicMaterial({
							color: col,
							transparent: true,
							opacity: 0.032,
							depthWrite: false,
						});
						const outline = new THREE.LineSegments(edgeGeo, lineMat);
						outline.rotation.x = -Math.PI / 2;
						outline.position.set(cx, 0.008, cz);
						const fill = new THREE.Mesh(planeGeo, fillMat);
						fill.rotation.x = -Math.PI / 2;
						fill.position.set(cx, 0.006, cz);
						group.add(fill, outline);

						activeObjs.push({
							dispose: () => {
								planeGeo.dispose();
								edgeGeo.dispose();
								lineMat.dispose();
								fillMat.dispose();
							},
						});
					}
				},
				dispose() {
					clear();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
