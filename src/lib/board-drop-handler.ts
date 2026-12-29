/**
 * Drag-and-drop board ingestion handler (URLs, images via VLM, JSON, CSV).
 * Extracted from src/routes/index.tsx.
 */
import {
	type GraphEdge,
	type GraphNode,
	type NodeConfig,
	SPECIAL_NODES,
	type WorldIntelItem,
} from "./graph-ir";
import { analyzeVisionImageFn } from "../server/runtime-bridge";

export interface DropPayload {
	kind: "url" | "file";
	url?: string;
	file?: File;
	cell: [number, number];
}

export interface BoardDropDeps {
	recordCheckpoint: (label: string, source: string) => void;
	getNodes: () => GraphNode[];
	getPrimaryLlmNode: () => GraphNode | null | undefined;
	commitMutation: (
		addNodes: GraphNode[],
		addEdges: GraphEdge[],
		configUpdates: Array<{ nodeId: string; patch: Partial<NodeConfig> }>,
		removeNodeIds: string[],
		removeEdgeIds: string[],
		source: string,
	) => void;
	seedStoreBuffer: (nodeId: string, items: WorldIntelItem[]) => void;
	prependManualIntel: (items: WorldIntelItem[], maxLen?: number) => void;
	runPipelinePass: () => Promise<unknown>;
	logWhisper: (text: string) => void;
}

export async function runBoardDropPayload(
	payload: DropPayload,
	deps: BoardDropDeps,
): Promise<void> {
	deps.recordCheckpoint("Before Drag-Drop Ingest", "ingest");
	if (payload.kind === "url" && payload.url) {
		const idBase = `drop-${Date.now().toString(36)}`;
		const [gx, gz] = payload.cell;
		const srcNode: GraphNode = {
			id: `${idBase}-src`,
			componentId: SPECIAL_NODES["http-source"].fallbackComponentId,
			specialKind: "http-source",
			label: `Feed · ${new URL(payload.url).hostname}`,
			category: "Composable Pipelines",
			grid: [gx, gz],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Global", lng: 0, lat: 0 },
			config: { url: payload.url, parseAs: "auto", pollIntervalMs: 45000 },
			runtimeState: { status: "streaming", metrics: {} },
		};
		const trNode: GraphNode = {
			id: `${idBase}-wrangle`,
			componentId: SPECIAL_NODES["data-transform"].fallbackComponentId,
			specialKind: "data-transform",
			label: "Data Wrangler",
			category: "Composable Pipelines",
			grid: [gx + 1, gz],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Global", lng: 0, lat: 0 },
			config: {},
			runtimeState: { status: "idle", metrics: {} },
		};
		const dispNode: GraphNode = {
			id: `${idBase}-disp`,
			componentId: SPECIAL_NODES["intel-reader-display"].fallbackComponentId,
			specialKind: "intel-reader-display",
			label: "Holo Display",
			category: "Composable Pipelines",
			grid: [gx + 2, gz],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Global", lng: 0, lat: 0 },
			config: {},
			runtimeState: { status: "idle", metrics: {} },
		};
		deps.commitMutation(
			[srcNode, trNode, dispNode],
			[
				{
					id: `${idBase}-e1`,
					fromNode: srcNode.id,
					fromPort: 0,
					toNode: trNode.id,
					toPort: 0,
					protocol: "https",
					contract: "data_stream",
				},
				{
					id: `${idBase}-e2`,
					fromNode: trNode.id,
					fromPort: 0,
					toNode: dispNode.id,
					toPort: 0,
					protocol: "sse",
					contract: "data_stream",
				},
			],
			[],
			[],
			[],
			"drag-drop",
		);
		deps.logWhisper(`Ingested URL → spawned 3-node pipeline for ${payload.url}`);
		return;
	}
	if (payload.kind === "file" && payload.file) {
		const f = payload.file;
		if (f.type.startsWith("image/")) {
			const reader = new FileReader();
			reader.onload = async () => {
				const dataUrl = String(reader.result ?? "");
				const llm = deps.getPrimaryLlmNode();
				deps.logWhisper(`Analyzing dropped image "${f.name}" via local VLM…`);
				const res = await analyzeVisionImageFn({
					data: {
						imageDataUrl: dataUrl,
						baseUrl: llm?.config.baseUrl,
						model: llm?.config.model,
						apiKey: llm?.config.apiKey,
					},
				});
				const text = res.ok
					? res.analysis
					: `Dropped image: ${f.name} (${res.error ?? "no VLM online"})`;
				deps.prependManualIntel([
					{
						id: `img-${Date.now()}`,
						title: `Vision · ${f.name}`,
						summary: text.slice(0, 260),
						source: "Local VLM",
						category: "vision",
						timestamp: Date.now(),
					},
				]);
				deps.logWhisper(
					res.ok
						? `Vision analyzed "${f.name}".`
						: `Vision fallback: ${res.error}`,
				);
			};
			reader.readAsDataURL(f);
			return;
		}
		const rawText = await f.text();
		let items: WorldIntelItem[] = [];
		try {
			if (f.name.toLowerCase().endsWith(".json")) {
				const parsed = JSON.parse(rawText);
				const arr = Array.isArray(parsed) ? parsed : [parsed];
				items = arr
					.slice(0, 60)
					.map((row: Record<string, unknown>, idx: number) => ({
						id: `file-${Date.now()}-${idx}`,
						title: String(row.title ?? row.name ?? `${f.name} #${idx + 1}`),
						summary: String(
							row.summary ??
								row.description ??
								JSON.stringify(row).slice(0, 140),
						),
						source: f.name,
						category: String(row.category ?? "dataset"),
						lat: Number.isFinite(Number(row.lat)) ? Number(row.lat) : undefined,
						lng: Number.isFinite(Number(row.lng ?? row.lon))
							? Number(row.lng ?? row.lon)
							: undefined,
						timestamp: Date.now(),
					}));
			} else if (f.name.toLowerCase().endsWith(".csv")) {
				const lines = rawText.split(/\r?\n/).filter((l) => l.trim());
				const hdrs = (lines[0] ?? "")
					.split(",")
					.map((h) => h.trim().toLowerCase());
				items = lines.slice(1, 61).map((ln, idx) => {
					const vals = ln.split(",").map((v) => v.trim());
					const row: Record<string, string> = {};
					hdrs.forEach((h, i) => {
						row[h] = vals[i] ?? "";
					});
					return {
						id: `csv-${Date.now()}-${idx}`,
						title: row.title || row.name || `${f.name} row ${idx + 1}`,
						summary:
							row.summary || row.description || vals.slice(0, 3).join(" · "),
						source: f.name,
						category: row.category || "csv",
						lat: row.lat ? Number(row.lat) : undefined,
						lng: row.lng || row.lon ? Number(row.lng || row.lon) : undefined,
						timestamp: Date.now(),
					};
				});
			}
		} catch {
			deps.logWhisper(`Could not parse dropped file "${f.name}".`);
			return;
		}
		const idBase = `ds-${Date.now().toString(36)}`;
		const storeNode: GraphNode = {
			id: idBase,
			componentId: SPECIAL_NODES["data-store"].fallbackComponentId,
			specialKind: "data-store",
			label: f.name.slice(0, 28),
			category: "Composable Pipelines",
			grid: payload.cell,
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Local", lng: 0, lat: 0 },
			config: {},
			runtimeState: {
				status: "streaming",
				metrics: { entityCount: items.length },
			},
		};
		const dispNode: GraphNode = {
			id: `${idBase}-disp`,
			componentId: SPECIAL_NODES["intel-reader-display"].fallbackComponentId,
			specialKind: "intel-reader-display",
			label: `${f.name.slice(0, 18)} Display`,
			category: "Composable Pipelines",
			grid: [payload.cell[0] + 1, payload.cell[1]],
			turn: 0,
			typeIndex: 0,
			stateIndex: 0,
			region: { label: "Local", lng: 0, lat: 0 },
			config: {},
			runtimeState: { status: "idle", metrics: {} },
		};
		const newNodes: GraphNode[] = [storeNode, dispNode];
		const newEdges: GraphEdge[] = [
			{
				id: `${idBase}-to-disp`,
				fromNode: storeNode.id,
				fromPort: 0,
				toNode: dispNode.id,
				toPort: 0,
				protocol: "sse",
				contract: "data_stream",
			},
		];
		const existingGlobe = deps
			.getNodes()
			.find((n) => !n.isGhost && n.specialKind === "world-globe");
		if (
			existingGlobe &&
			items.some((it) => it.lat !== undefined && it.lng !== undefined)
		) {
			newEdges.push({
				id: `${idBase}-to-globe`,
				fromNode: storeNode.id,
				fromPort: 0,
				toNode: existingGlobe.id,
				toPort: 0,
				protocol: "websocket",
				contract: "geo_stream",
			});
		}
		deps.seedStoreBuffer(idBase, items);
		deps.commitMutation(newNodes, newEdges, [], [], [], "drag-drop");
		deps.prependManualIntel(items.slice(0, 12), 48);
		void deps.runPipelinePass();
		deps.logWhisper(
			`Ingested ${items.length} records from "${f.name}" → Dataset Store + Holo Display.`,
		);
	}
}
