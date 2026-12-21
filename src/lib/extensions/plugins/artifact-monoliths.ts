import type { ObservatoryPlugin } from "../types";

/**
 * Physical "Holo-Monolith" Artifact Showcase Plugin (Forge Tier 1).
 *
 * Completed Tier 1 artifacts materialize as sleek glowing miniature glass
 * monoliths hovering beside Forge's workstation bearing their title.
 */
interface ArtifactMeta {
	id: string;
	title: string;
}

const plugin: ObservatoryPlugin = {
	id: "artifact-monoliths",
	name: "Forge Tier 1 Holo-Monoliths",
	sceneLayer: {
		id: "artifact-monoliths",
		name: "Miniature Artifact Monoliths",
		mount(ctx) {
			const { THREE, world } = ctx;
			const group = new THREE.Group();
			group.name = "ext-artifact-monoliths";
			world.add(group);

			const monoGeo = new THREE.BoxGeometry(0.42, 0.82, 0.1);
			const edgeGeo = new THREE.EdgesGeometry(monoGeo);
			let lastSig = "";
			const disposables: Array<{ dispose: () => void }> = [];
			const items: Array<{ mesh: InstanceType<typeof THREE.Mesh>; idx: number }> = [];

			const clear = () => {
				while (group.children.length > 0) group.remove(group.children[0]);
				for (const d of disposables) d.dispose();
				disposables.length = 0;
				items.length = 0;
			};

			return {
				tick(t, _dt, state) {
					const list = (state?.artifacts as ArtifactMeta[] | undefined) ?? [];
					const forgePos = state?.forgeWorldPos as
						| { x: number; y: number; z: number }
						| undefined;
					if (!forgePos || list.length === 0) {
						group.visible = false;
						return;
					}
					group.visible = true;
					const sig = list.map((a) => `${a.id}:${a.title}`).join("|");
					if (sig !== lastSig) {
						lastSig = sig;
						clear();
						list.slice(0, 6).forEach((art, idx) => {
							const c = document.createElement("canvas");
							c.width = 192;
							c.height = 360;
							const g = c.getContext("2d");
							if (g) {
								g.fillStyle = "rgba(15, 23, 42, 0.82)";
								g.fillRect(0, 0, 192, 360);
								g.strokeStyle = "rgba(56, 189, 248, 0.8)";
								g.lineWidth = 6;
								g.strokeRect(6, 6, 180, 348);
								g.fillStyle = "#34D399";
								g.font = "700 20px ui-monospace, monospace";
								g.fillText("ARTIFACT", 22, 46);
								g.fillStyle = "#F8FAFC";
								g.font = "600 22px ui-sans-serif, sans-serif";
								g.fillText(art.title.slice(0, 12), 22, 92);
							}
							const tex = new THREE.CanvasTexture(c);
							tex.colorSpace = THREE.SRGBColorSpace;
							const mat = new THREE.MeshBasicMaterial({
								map: tex,
								transparent: true,
								opacity: 0.9,
							});
							const edgeMat = new THREE.LineBasicMaterial({
								color: 0x38bdf8,
								transparent: true,
								opacity: 0.72,
							});
							const mesh = new THREE.Mesh(monoGeo, mat);
							mesh.userData.artifactId = art.id;
							mesh.userData.artifactTitle = art.title;
							mesh.add(new THREE.LineSegments(edgeGeo, edgeMat));
							group.add(mesh);
							disposables.push(tex, mat, edgeMat);
							items.push({ mesh, idx });
						});
					}

					for (const it of items) {
						const ang = -0.8 + it.idx * 0.42 + Math.sin(t * 0.4) * 0.06;
						const rad = 2.05;
						it.mesh.position.set(
							forgePos.x + Math.cos(ang) * rad,
							1.05 + Math.sin(t * 1.5 + it.idx) * 0.08,
							forgePos.z + Math.sin(ang) * rad,
						);
						it.mesh.rotation.y = -ang + Math.PI / 2;
					}
				},
				dispose() {
					clear();
					monoGeo.dispose();
					edgeGeo.dispose();
					world.remove(group);
				},
			};
		},
	},
};

export default plugin;
