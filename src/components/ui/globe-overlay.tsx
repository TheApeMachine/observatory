import "mapbox-gl/dist/mapbox-gl.css";
import "maplibre-gl/dist/maplibre-gl.css";
import type { StyleSpecification } from "maplibre-gl";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	onMount,
	Show,
} from "solid-js";
import {
	type GeoAlert,
	type GeoEntity,
	type GraphNode,
	REGION_PRESETS,
} from "../../lib/graph-ir";
import { Control } from "./control";
import { Status } from "./status";
import { useTheme } from "./theme";
import { Typography } from "./typography";

const TOKEN_STORAGE_KEY = "obs-mapbox-token";

type GlobeBasemap = "tactical" | "satellite";

interface GlobeOverlayProps {
	globeNode: GraphNode;
	entities: GeoEntity[];
	alerts: GeoAlert[];
	selectedEntity: GeoEntity | null;
	agentAnalysis: {
		loading: boolean;
		agentLabel?: string;
		providerUsed?: string;
		text?: string;
	} | null;
	onSelectEntity: (entity: GeoEntity | null) => void;
	onFocusRegion: (
		preset: "tokyo" | "europe" | "us-west" | "singapore" | "global",
	) => void;
	onClose: () => void;
}

/**
 * Minimal shared interface satisfied by both MapLibre GL v6 and Mapbox GL v3 Map instances.
 */
interface UnifiedGlobeMap {
	resize: () => void;
	remove: () => void;
	getSource: (id: string) => { setData?: (data: unknown) => void } | undefined;
	flyTo: (opts: {
		center: [number, number];
		zoom: number;
		pitch?: number;
		bearing?: number;
		duration?: number;
	}) => void;
}

function buildMapLibreGlobeStyle(
	basemap: GlobeBasemap,
	themeMode: "light" | "dim" | "dark",
): StyleSpecification {
	const isLight = themeMode === "light" && basemap === "tactical";

	if (basemap === "satellite") {
		return {
			version: 8,
			glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
			projection: { type: "globe" },
			sky: {
				"sky-color": "#060c1a",
				"horizon-color": "#2b73b5",
				"sky-horizon-blend": 0.42,
				"atmosphere-blend": [
					"interpolate",
					["linear"],
					["zoom"],
					0,
					1,
					5,
					0.9,
					7,
					0,
				],
			},
			sources: {
				"esri-satellite": {
					type: "raster",
					tiles: [
						"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
					],
					tileSize: 256,
					maxzoom: 17,
					attribution: "Imagery © Esri",
				},
				"carto-labels": {
					type: "raster",
					tiles: [
						"https://a.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png",
						"https://b.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png",
						"https://c.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png",
					],
					tileSize: 256,
					maxzoom: 18,
					attribution: "© CARTO · © OpenStreetMap contributors",
				},
			},
			layers: [
				{
					id: "satellite-base",
					type: "raster",
					source: "esri-satellite",
					paint: {
						"raster-saturation": -0.05,
						"raster-contrast": 0.08,
					},
				},
				{
					id: "satellite-labels",
					type: "raster",
					source: "carto-labels",
					paint: {
						"raster-opacity": 0.88,
					},
				},
			],
		};
	}

	const variant = isLight ? "light_all" : "dark_all";
	return {
		version: 8,
		glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
		projection: { type: "globe" },
		sky: {
			"sky-color": isLight ? "#b8d8f8" : "#070d1b",
			"horizon-color": isLight ? "#e6f2ff" : "#225b88",
			"sky-horizon-blend": 0.45,
			"atmosphere-blend": [
				"interpolate",
				["linear"],
				["zoom"],
				0,
				1,
				5,
				0.92,
				7,
				0,
			],
		},
		sources: {
			"carto-base": {
				type: "raster",
				tiles: [
					`https://a.basemaps.cartocdn.com/${variant}/{z}/{x}/{y}@2x.png`,
					`https://b.basemaps.cartocdn.com/${variant}/{z}/{x}/{y}@2x.png`,
					`https://c.basemaps.cartocdn.com/${variant}/{z}/{x}/{y}@2x.png`,
					`https://d.basemaps.cartocdn.com/${variant}/{z}/{x}/{y}@2x.png`,
				],
				tileSize: 256,
				maxzoom: 18,
				attribution: "© CARTO · © OpenStreetMap contributors",
			},
		},
		layers: [
			{
				id: "tactical-base",
				type: "raster",
				source: "carto-base",
				paint: {
					"raster-brightness-min": isLight ? 0 : 0.06,
					"raster-contrast": isLight ? 0.04 : 0.12,
				},
			},
		],
	};
}

export const GlobeOverlay = (props: GlobeOverlayProps) => {
	const { mode } = useTheme();
	const [showAircraft, setShowAircraft] = createSignal(true);
	const [showVessels, setShowVessels] = createSignal(true);
	const [showEvents, setShowEvents] = createSignal(true);
	const [showTrails, setShowTrails] = createSignal(true);
	const [showAlerts, setShowAlerts] = createSignal(true);
	const [basemap, setBasemap] = createSignal<GlobeBasemap>("tactical");
	const [showTokenBar, setShowTokenBar] = createSignal(false);
	const [tokenInput, setTokenInput] = createSignal("");
	const [activeToken, setActiveToken] = createSignal<string>(
		import.meta.env.VITE_MAPBOX_ACCESS_TOKEN ?? "",
	);
	const [engineKind, setEngineKind] = createSignal<
		"loading" | "mapbox" | "maplibre" | "canvas"
	>("loading");
	const [mapReady, setMapReady] = createSignal(false);
	const [mapboxFailed, setMapboxFailed] = createSignal(false);
	const [webglFailed, setWebglFailed] = createSignal(false);
	const [mapError, setMapError] = createSignal<string | null>(null);

	// Reactive element refs so createEffect always reacts once mounted!
	const [mapHostEl, setMapHostEl] = createSignal<HTMLElement | null>(null);
	const [canvasEl, setCanvasEl] = createSignal<HTMLCanvasElement | null>(null);

	let activeMap: UnifiedGlobeMap | null = null;
	let didInitialFly = false;

	const visibleEntities = createMemo(() =>
		props.entities.filter((e) => {
			if (e.category === "aircraft") return showAircraft();
			if (e.category === "vessel") return showVessels();
			return showEvents();
		}),
	);

	const lightPresetForMode = () => {
		const m = mode();
		if (m === "light") return "day";
		if (m === "dim") return "dusk";
		return "night";
	};

	const initialCamera = () => {
		const presetKey = props.globeNode.config.regionPreset ?? "tokyo";
		const reg = REGION_PRESETS[presetKey] ?? REGION_PRESETS.tokyo;
		const lng = props.globeNode.config.focusLng ?? reg.lng;
		const lat = props.globeNode.config.focusLat ?? reg.lat;
		// Frame orbital curvature cleanly on open so the 3D globe immediately reads as Earth in space
		const zoom = presetKey === "global" ? 1.85 : Math.min(reg.zoom, 4.4);
		return { lng, lat, zoom };
	};

	const saveToken = () => {
		const clean = tokenInput().trim();
		try {
			if (clean) localStorage.setItem(TOKEN_STORAGE_KEY, clean);
			else localStorage.removeItem(TOKEN_STORAGE_KEY);
		} catch {
			// Ignore storage errors
		}
		setMapboxFailed(false);
		setMapError(null);
		setActiveToken(clean);
		setShowTokenBar(false);
	};

	onMount(() => {
		if (!activeToken()) {
			try {
				const stored = localStorage.getItem(TOKEN_STORAGE_KEY);
				if (stored) {
					setActiveToken(stored);
					setTokenInput(stored);
				}
			} catch {
				// Ignore storage errors
			}
		}

		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.preventDefault();
				props.onClose();
			}
		};
		window.addEventListener("keydown", onKey, true);
		onCleanup(() => window.removeEventListener("keydown", onKey, true));
	});

	// Build GeoJSON payloads for Mapbox GL / MapLibre GL sources
	const buildEntityGeoJson = () => ({
		type: "FeatureCollection" as const,
		features: visibleEntities().map((e) => ({
			type: "Feature" as const,
			id: e.id,
			geometry: {
				type: "Point" as const,
				coordinates: [e.lng, e.lat],
			},
			properties: {
				id: e.id,
				label: e.label ?? e.id,
				category: e.category,
				heading: e.heading ?? 0,
				speed: e.speed ?? 0,
				altitude: e.altitude ?? 0,
				selected: props.selectedEntity?.id === e.id ? 1 : 0,
			},
		})),
	});

	const buildTrailsGeoJson = () => ({
		type: "FeatureCollection" as const,
		features: showTrails()
			? visibleEntities()
					.filter((e) => (e.trail?.length ?? 0) >= 2)
					.map((e) => ({
						type: "Feature" as const,
						geometry: {
							type: "LineString" as const,
							coordinates: e.trail ?? [],
						},
						properties: {
							category: e.category,
						},
					}))
			: [],
	});

	const buildAlertsGeoJson = () => ({
		type: "FeatureCollection" as const,
		features: showAlerts()
			? props.alerts.map((a) => ({
					type: "Feature" as const,
					geometry: {
						type: "Point" as const,
						coordinates: [a.lng, a.lat],
					},
					properties: {
						id: a.id,
						entityId: a.entityId ?? "",
						title: a.title,
						detail: a.detail,
						severity: a.severity,
					},
				}))
			: [],
	});

	// Shared telemetry overlay layer installer for both MapLibre GL and Mapbox GL
	const attachTelemetryLayers = (
		// biome-ignore lint/suspicious/noExplicitAny: shared Mapbox/MapLibre runtime map API
		map: any,
		useNotoFont: boolean,
	) => {
		if (!map.getSource("obs-trails")) {
			map.addSource("obs-trails", {
				type: "geojson",
				data: buildTrailsGeoJson(),
			});
			map.addLayer({
				id: "obs-trails-line",
				type: "line",
				source: "obs-trails",
				paint: {
					"line-color": [
						"match",
						["get", "category"],
						"aircraft",
						"#38BDF8",
						"vessel",
						"#2DD4BF",
						"#FF7A45",
					],
					"line-width": 2,
					"line-opacity": 0.6,
				},
			});
		}

		if (!map.getSource("obs-alerts")) {
			map.addSource("obs-alerts", {
				type: "geojson",
				data: buildAlertsGeoJson(),
			});
			map.addLayer({
				id: "obs-alerts-ring",
				type: "circle",
				source: "obs-alerts",
				paint: {
					"circle-radius": 16,
					"circle-color": "rgba(255, 74, 92, 0.22)",
					"circle-stroke-width": 2.2,
					"circle-stroke-color": "#FF4A5C",
				},
			});
			map.addLayer({
				id: "obs-alerts-core",
				type: "circle",
				source: "obs-alerts",
				paint: {
					"circle-radius": 4.5,
					"circle-color": "#FF4A5C",
					"circle-stroke-width": 1.5,
					"circle-stroke-color": "#FFFFFF",
				},
			});
		}

		if (!map.getSource("obs-entities")) {
			map.addSource("obs-entities", {
				type: "geojson",
				data: buildEntityGeoJson(),
			});
			map.addLayer({
				id: "obs-entities-dots",
				type: "circle",
				source: "obs-entities",
				paint: {
					"circle-radius": ["case", ["==", ["get", "selected"], 1], 10, 6.5],
					"circle-color": [
						"match",
						["get", "category"],
						"aircraft",
						"#38BDF8",
						"vessel",
						"#2DD4BF",
						"#FF7A45",
					],
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			});
			map.addLayer({
				id: "obs-entities-labels",
				type: "symbol",
				source: "obs-entities",
				layout: {
					"text-field": ["get", "label"],
					...(useNotoFont ? { "text-font": ["Noto Sans Regular"] } : {}),
					"text-size": 11,
					"text-offset": [0, 1.35],
					"text-anchor": "top",
					"text-optional": true,
				},
				paint: {
					"text-color": "#eef4ff",
					"text-halo-color": "#090c14",
					"text-halo-width": 1.5,
				},
			});
		}

		const selectByEntityId = (id: string | undefined) => {
			if (!id) return;
			const ent = props.entities.find((x) => x.id === id) ?? null;
			if (ent) props.onSelectEntity(ent);
		};

		map.on(
			"click",
			"obs-entities-dots",
			(e: { features?: Array<{ properties?: Record<string, unknown> }> }) => {
				const id = e.features?.[0]?.properties?.id as string | undefined;
				selectByEntityId(id);
			},
		);

		map.on(
			"click",
			"obs-alerts-ring",
			(e: { features?: Array<{ properties?: Record<string, unknown> }> }) => {
				const p = e.features?.[0]?.properties;
				if (!p) return;
				const entId = String(p.entityId ?? "");
				const existing = entId
					? props.entities.find((x) => x.id === entId)
					: undefined;
				if (existing) {
					props.onSelectEntity(existing);
					return;
				}
				const alertObj = props.alerts.find((a) => a.id === String(p.id ?? ""));
				if (alertObj) {
					props.onSelectEntity({
						id: alertObj.id,
						sourceNodeId: alertObj.sourceNodeId,
						lat: alertObj.lat,
						lng: alertObj.lng,
						category: "event",
						label: alertObj.title,
						timestamp: alertObj.timestamp,
						metadata: { detail: alertObj.detail, severity: alertObj.severity },
					});
				}
			},
		);

		for (const layerId of ["obs-entities-dots", "obs-alerts-ring"]) {
			map.on("mouseenter", layerId, () => {
				map.getCanvas().style.cursor = "pointer";
			});
			map.on("mouseleave", layerId, () => {
				map.getCanvas().style.cursor = "";
			});
		}
	};

	// Initialize full-viewport 3D WebGL Globe:
	// - Mapbox GL v3 Standard 3D when a Mapbox token is configured
	// - MapLibre GL v6 Native 3D Globe (CartoDB Dark Tactical / Esri Satellite) out-of-the-box with ZERO API key!
	createEffect(() => {
		const host = mapHostEl();
		if (!host || webglFailed()) return;

		const token = activeToken().trim();
		const useMapbox = Boolean(token) && !mapboxFailed();
		const currentBasemap = basemap();
		const currentMode = mode();

		let cancelled = false;
		let localMap: UnifiedGlobeMap | null = null;
		let ro: ResizeObserver | null = null;
		setMapReady(false);
		setEngineKind("loading");

		const cam = initialCamera();

		const setupResize = (map: UnifiedGlobeMap) => {
			ro = new ResizeObserver(() => {
				try {
					map.resize();
				} catch {
					// Ignore resize errors during teardown
				}
			});
			ro.observe(host);
			requestAnimationFrame(() => {
				if (!cancelled) {
					try {
						map.resize();
					} catch {
						// Ignore
					}
				}
			});
		};

		if (useMapbox) {
			import("mapbox-gl")
				.then(({ default: mapboxgl }) => {
					if (cancelled) return;
					mapboxgl.accessToken = token;

					const map = new mapboxgl.Map({
						container: host,
						style: "mapbox://styles/mapbox/standard",
						projection: "globe",
						center: [cam.lng, cam.lat],
						zoom: cam.zoom,
						pitch: 34,
						bearing: -12,
						config: {
							basemap: {
								lightPreset: lightPresetForMode(),
								showPointOfInterestLabels: false,
							},
						},
					});

					map.addControl(
						new mapboxgl.NavigationControl({ visualizePitch: true }),
						"bottom-right",
					);

					map.on("load", () => {
						if (cancelled) return;
						try {
							map.setFog({
								color: "rgb(14, 18, 28)",
								"high-color": "rgb(24, 38, 68)",
								"horizon-blend": 0.08,
								"space-color": "rgb(6, 9, 16)",
								"star-intensity": 0.55,
							});
						} catch {
							// Fog optional
						}
						attachTelemetryLayers(map, false);
						map.resize();
						setEngineKind("mapbox");
						setMapReady(true);
					});

					map.on("error", (ev) => {
						if (cancelled) return;
						const msg =
							(ev as { error?: { message?: string } })?.error?.message ?? "";
						if (
							msg.includes("401") ||
							msg.includes("Unauthorized") ||
							msg.includes("access token") ||
							!mapReady()
						) {
							setMapError(
								"Mapbox token rejected or unreachable — switched automatically to open 3D Earth Globe.",
							);
							setMapboxFailed(true);
						}
					});

					localMap = map as unknown as UnifiedGlobeMap;
					activeMap = localMap;
					setupResize(localMap);
				})
				.catch(() => {
					if (!cancelled) {
						setMapError(
							"Mapbox GL unavailable — switched automatically to open 3D Earth Globe.",
						);
						setMapboxFailed(true);
					}
				});
		} else {
			import("maplibre-gl")
				.then((maplibregl) => {
					if (cancelled) return;
					const style = buildMapLibreGlobeStyle(currentBasemap, currentMode);

					const map = new maplibregl.Map({
						container: host,
						style,
						center: [cam.lng, cam.lat],
						zoom: cam.zoom,
						pitch: 32,
						bearing: -10,
						maxPitch: 75,
						attributionControl: false,
					});

					map.addControl(
						new maplibregl.NavigationControl({ visualizePitch: true }),
						"bottom-right",
					);
					map.addControl(
						new maplibregl.AttributionControl({ compact: true }),
						"bottom-right",
					);

					map.on("style.load", () => {
						if (cancelled) return;
						try {
							map.setProjection({ type: "globe" });
						} catch {
							// Style already specifies globe projection
						}
					});

					map.on("load", () => {
						if (cancelled) return;
						try {
							map.setProjection({ type: "globe" });
						} catch {
							// Already globe
						}
						attachTelemetryLayers(map, true);
						map.resize();
						setEngineKind("maplibre");
						setMapReady(true);
					});

					map.on("error", (ev: unknown) => {
						const errObj = (ev as { error?: { message?: string } })?.error;
						const msg = errObj?.message ?? "";
						if (msg.toLowerCase().includes("webgl")) {
							setWebglFailed(true);
							setEngineKind("canvas");
						}
					});

					localMap = map as unknown as UnifiedGlobeMap;
					activeMap = localMap;
					setupResize(localMap);
				})
				.catch(() => {
					if (!cancelled) {
						setWebglFailed(true);
						setEngineKind("canvas");
					}
				});
		}

		onCleanup(() => {
			cancelled = true;
			ro?.disconnect();
			if (localMap) {
				try {
					localMap.remove();
				} catch {
					// Ignore teardown errors
				}
				if (activeMap === localMap) activeMap = null;
				setMapReady(false);
			}
		});
	});

	// Batched GeoJSON updates on live stream / pipeline ticks
	createEffect(() => {
		void visibleEntities();
		void props.alerts;
		void props.selectedEntity;
		void showTrails();
		void showAlerts();
		if (!activeMap || !mapReady()) return;

		requestAnimationFrame(() => {
			if (!activeMap) return;
			activeMap.getSource("obs-entities")?.setData?.(buildEntityGeoJson());
			activeMap.getSource("obs-trails")?.setData?.(buildTrailsGeoJson());
			activeMap.getSource("obs-alerts")?.setData?.(buildAlertsGeoJson());
		});
	});

	// Fly 3D Globe camera whenever region preset OR pinned story coordinates change
	createEffect(() => {
		const presetKey = props.globeNode.config.regionPreset ?? "tokyo";
		const reg = REGION_PRESETS[presetKey] ?? REGION_PRESETS.tokyo;
		const focusLng = props.globeNode.config.focusLng ?? reg.lng;
		const focusLat = props.globeNode.config.focusLat ?? reg.lat;

		if (!activeMap || !mapReady()) return;
		if (!didInitialFly) {
			didInitialFly = true;
			return;
		}
		const targetZoom = presetKey === "global" ? 1.85 : Math.min(reg.zoom, 5.4);
		activeMap.flyTo({
			center: [focusLng, focusLat],
			zoom: targetZoom,
			pitch: presetKey === "global" ? 18 : 38,
			duration: 1100,
		});
	});

	// Resilient Canvas 2D orbital fallback ONLY when WebGL is unavailable
	createEffect(() => {
		if (!webglFailed()) return;
		const canvas = canvasEl();
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const presetKey = props.globeNode.config.regionPreset ?? "tokyo";
		const initReg = REGION_PRESETS[presetKey] ?? REGION_PRESETS.tokyo;
		let viewLng = props.globeNode.config.focusLng ?? initReg.lng;
		let viewLat = props.globeNode.config.focusLat ?? initReg.lat;
		let zoom = 1.0;
		let dragging = false;
		let downX = 0;
		let downY = 0;
		let lastX = 0;
		let lastY = 0;
		let screenHits: Array<{ ent: GeoEntity; x: number; y: number }> = [];

		const onDown = (e: PointerEvent) => {
			if (e.button !== 0) return;
			dragging = true;
			downX = e.clientX;
			downY = e.clientY;
			lastX = e.clientX;
			lastY = e.clientY;
		};
		const onMove = (e: PointerEvent) => {
			if (!dragging) return;
			const dx = e.clientX - lastX;
			const dy = e.clientY - lastY;
			lastX = e.clientX;
			lastY = e.clientY;
			viewLng -= dx * (0.28 / zoom);
			viewLat = Math.max(-75, Math.min(75, viewLat + dy * (0.24 / zoom)));
		};
		const onUp = (e: PointerEvent) => {
			if (!dragging) return;
			dragging = false;
			if (Math.hypot(e.clientX - downX, e.clientY - downY) < 6) {
				const rect = canvas.getBoundingClientRect();
				const lx = e.clientX - rect.left;
				const ly = e.clientY - rect.top;
				let best: { ent: GeoEntity; d: number } | null = null;
				for (const h of screenHits) {
					const d = Math.hypot(h.x - lx, h.y - ly);
					if (d < 22 && (!best || d < best.d)) best = { ent: h.ent, d };
				}
				props.onSelectEntity(best ? best.ent : null);
			}
		};
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			zoom = Math.max(0.85, Math.min(8, zoom * (e.deltaY > 0 ? 0.9 : 1.12)));
		};

		canvas.addEventListener("pointerdown", onDown);
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		canvas.addEventListener("wheel", onWheel, { passive: false });

		let raf = 0;
		const draw = (now: number) => {
			raf = requestAnimationFrame(draw);
			const rect = canvas.getBoundingClientRect();
			if (!rect.width || !rect.height) return;
			const dpr = Math.min(window.devicePixelRatio, 2);
			if (
				canvas.width !== Math.round(rect.width * dpr) ||
				canvas.height !== Math.round(rect.height * dpr)
			) {
				canvas.width = Math.round(rect.width * dpr);
				canvas.height = Math.round(rect.height * dpr);
			}

			ctx.save();
			ctx.scale(dpr, dpr);
			const w = rect.width;
			const h = rect.height;
			ctx.fillStyle = "#060911";
			ctx.fillRect(0, 0, w, h);

			const cx = w / 2;
			const cy = h / 2;
			const R = Math.min(w, h) * 0.42 * zoom;

			const project = (lngDeg: number, latDeg: number) => {
				const lon = ((lngDeg - viewLng) * Math.PI) / 180;
				const lat = (latDeg * Math.PI) / 180;
				const lat0 = (viewLat * Math.PI) / 180;
				const cosLat = Math.cos(lat);
				const x0 = cosLat * Math.sin(lon);
				const y0 =
					Math.cos(lat0) * Math.sin(lat) -
					Math.sin(lat0) * cosLat * Math.cos(lon);
				const z0 =
					Math.sin(lat0) * Math.sin(lat) +
					Math.cos(lat0) * cosLat * Math.cos(lon);
				return { x: cx + x0 * R, y: cy - y0 * R, z: z0 };
			};

			const atmo = ctx.createRadialGradient(cx, cy, R * 0.86, cx, cy, R * 1.15);
			atmo.addColorStop(0, "rgba(22, 68, 108, 0.92)");
			atmo.addColorStop(0.65, "rgba(31, 200, 184, 0.22)");
			atmo.addColorStop(1, "rgba(6, 9, 17, 0)");
			ctx.beginPath();
			ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
			ctx.fillStyle = atmo;
			ctx.fill();

			ctx.beginPath();
			ctx.arc(cx, cy, R, 0, Math.PI * 2);
			ctx.fillStyle = "#0b1a2e";
			ctx.fill();
			ctx.strokeStyle = "rgba(82, 242, 226, 0.55)";
			ctx.lineWidth = 1.6;
			ctx.stroke();

			ctx.strokeStyle = "rgba(125, 211, 252, 0.24)";
			ctx.lineWidth = 1;
			for (let lon = -180; lon <= 180; lon += 15) {
				ctx.beginPath();
				let started = false;
				for (let lat = -80; lat <= 80; lat += 5) {
					const p = project(lon, lat);
					if (p.z > 0) {
						if (!started) {
							ctx.moveTo(p.x, p.y);
							started = true;
						} else ctx.lineTo(p.x, p.y);
					} else started = false;
				}
				ctx.stroke();
			}
			for (let lat = -75; lat <= 75; lat += 15) {
				ctx.beginPath();
				let started = false;
				for (let lon = -180; lon <= 180; lon += 5) {
					const p = project(lon, lat);
					if (p.z > 0) {
						if (!started) {
							ctx.moveTo(p.x, p.y);
							started = true;
						} else ctx.lineTo(p.x, p.y);
					} else started = false;
				}
				ctx.stroke();
			}

			if (showAlerts()) {
				const pulseR = 10 + ((now * 0.02) % 16);
				for (const al of props.alerts) {
					const p = project(al.lng, al.lat);
					if (p.z <= 0) continue;
					ctx.beginPath();
					ctx.arc(p.x, p.y, pulseR, 0, Math.PI * 2);
					ctx.strokeStyle = `rgba(255, 74, 92, ${Math.max(0.2, 1 - pulseR / 26)})`;
					ctx.lineWidth = 2;
					ctx.stroke();
				}
			}

			screenHits = [];
			for (const ent of visibleEntities()) {
				const p = project(ent.lng, ent.lat);
				if (p.z <= 0) continue;
				screenHits.push({ ent, x: p.x, y: p.y });
				const isSel = props.selectedEntity?.id === ent.id;
				ctx.beginPath();
				ctx.arc(p.x, p.y, isSel ? 7 : 5, 0, Math.PI * 2);
				ctx.fillStyle =
					ent.category === "aircraft"
						? "#38BDF8"
						: ent.category === "vessel"
							? "#2DD4BF"
							: "#FF7A45";
				ctx.fill();
				ctx.strokeStyle = "#ffffff";
				ctx.lineWidth = 1.5;
				ctx.stroke();
				ctx.font = '600 11px "JetBrains Mono", monospace';
				ctx.fillStyle = isSel ? "#FFC845" : "#DCE8FF";
				ctx.fillText(ent.label ?? ent.id, p.x + 10, p.y + 4);
			}

			ctx.restore();
		};

		raf = requestAnimationFrame(draw);
		onCleanup(() => {
			cancelAnimationFrame(raf);
			canvas.removeEventListener("pointerdown", onDown);
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			canvas.removeEventListener("wheel", onWheel);
		});
	});

	const engineBadgeLabel = () => {
		const k = engineKind();
		if (k === "mapbox") return "Mapbox GL 3D";
		if (k === "maplibre") {
			return basemap() === "satellite"
				? "3D Earth · Satellite"
				: "3D Earth · Tactical";
		}
		if (k === "canvas") return "Orbital Canvas 2D";
		return "Initializing 3D Earth…";
	};

	return (
		<div
			class="globe-overlay"
			role="dialog"
			aria-modal="true"
			aria-label="Expanded 3D World Globe"
		>
			{/* Live WebGL 3D Earth Globe (MapLibre 3D out-of-the-box, or Mapbox GL v3 with token) */}
			<Show
				when={!webglFailed()}
				fallback={
					<canvas
						ref={setCanvasEl}
						class="globe-overlay__canvas"
						aria-label="Interactive 3D orbital globe fallback"
					/>
				}
			>
				<section
					ref={setMapHostEl}
					class="globe-overlay__canvas"
					aria-label="Interactive 3D World Globe. Drag to orbit Earth, right-drag to tilt, scroll to zoom, click any track or event pin to inspect."
				/>
			</Show>

			{/* Minimal Floating Top HUD */}
			<div class="globe-overlay__top">
				<div class="os-header-group">
					<Control.Button variant="primary" onClick={() => props.onClose()}>
						← Return to 3D Board (Esc)
					</Control.Button>
					<div class="iso-floating-card globe-overlay__stat">
						<Typography.Eyebrow>{props.globeNode.label}</Typography.Eyebrow>
						<Typography.Mono>
							{props.globeNode.config.focusLabel ?? "Tokyo Bay · JP"} ·{" "}
							{visibleEntities().length} Live Tracks · {props.alerts.length}{" "}
							Alerts
						</Typography.Mono>
					</div>
				</div>

				<div class="os-header-group">
					<Status.Badge level={mapReady() ? "ok" : "busy"}>
						{engineBadgeLabel()}
					</Status.Badge>
					<Show when={engineKind() !== "mapbox"}>
						<Control.Button
							pressed={basemap() === "tactical"}
							onClick={() => setBasemap("tactical")}
							title="Dark Tactical vector/raster Earth basemap"
						>
							Tactical
						</Control.Button>
						<Control.Button
							pressed={basemap() === "satellite"}
							onClick={() => setBasemap("satellite")}
							title="Photorealistic Esri World Imagery Satellite Earth"
						>
							🛰 Satellite
						</Control.Button>
					</Show>
					<Control.Button
						pressed={showAircraft()}
						onClick={() => setShowAircraft((v) => !v)}
					>
						✈ Aircraft
					</Control.Button>
					<Control.Button
						pressed={showVessels()}
						onClick={() => setShowVessels((v) => !v)}
					>
						⛴ Marine
					</Control.Button>
					<Control.Button
						pressed={showEvents()}
						onClick={() => setShowEvents((v) => !v)}
					>
						◉ Events
					</Control.Button>
					<Control.Button
						pressed={showTrails()}
						onClick={() => setShowTrails((v) => !v)}
					>
						Trails
					</Control.Button>
					<Control.Button
						pressed={showAlerts()}
						onClick={() => setShowAlerts((v) => !v)}
					>
						Alerts
					</Control.Button>
					<Control.Button
						variant="ghost"
						onClick={() => setShowTokenBar((v) => !v)}
					>
						Mapbox Token
					</Control.Button>
				</div>
			</div>

			{/* Region Quick-Jump Chips */}
			<div class="globe-overlay__regions">
				<For
					each={
						[
							["tokyo", "Tokyo Bay"],
							["europe", "North Sea"],
							["us-west", "San Francisco"],
							["singapore", "Singapore"],
							["global", "Global"],
						] as const
					}
				>
					{([key, label]) => (
						<Control.Button
							pressed={props.globeNode.config.regionPreset === key}
							onClick={() => props.onFocusRegion(key)}
						>
							{label}
						</Control.Button>
					)}
				</For>
			</div>

			{/* Optional Mapbox Standard 3D Token Bar */}
			<Show when={showTokenBar() || mapError()}>
				<div class="globe-overlay__token-bar">
					<Show when={mapError()}>
						<Typography.Mono>{mapError()}</Typography.Mono>
					</Show>
					<Control.Input
						type="password"
						value={tokenInput()}
						onInput={setTokenInput}
						placeholder="Optional: paste Mapbox public token (pk.eyJ1...) for Mapbox Standard 3D"
						aria-label="Mapbox access token"
					/>
					<div class="os-header-group">
						<Control.Button variant="primary" onClick={saveToken}>
							{tokenInput().trim() ? "Enable Mapbox 3D" : "Use Open 3D Earth"}
						</Control.Button>
						<Control.Button
							variant="ghost"
							onClick={() => {
								setShowTokenBar(false);
								setMapError(null);
							}}
						>
							Dismiss
						</Control.Button>
					</div>
				</div>
			</Show>

			{/* Selected Entity Spatial Popup + Live Connected Agent Analysis */}
			<Show when={props.selectedEntity}>
				{(ent) => (
					<div class="globe-entity-card">
						<div class="globe-entity-card__head">
							<div>
								<Typography.Eyebrow>
									{ent().category.toUpperCase()} · LIVE TELEMETRY
								</Typography.Eyebrow>
								<Typography.Heading>
									{ent().label ?? ent().id}
								</Typography.Heading>
							</div>
							<Control.Button
								variant="ghost"
								onClick={() => props.onSelectEntity(null)}
								aria-label="Close entity card"
							>
								✕
							</Control.Button>
						</div>

						<dl class="spec-grid">
							<dt>Position</dt>
							<dd>
								{ent().lat.toFixed(3)}°N, {ent().lng.toFixed(3)}°E
							</dd>
							<Show when={ent().heading !== undefined}>
								<dt>Heading</dt>
								<dd>{ent().heading ?? 0}°</dd>
							</Show>
							<Show when={ent().speed !== undefined}>
								<dt>Speed</dt>
								<dd>
									{ent().speed ?? 0}{" "}
									{ent().category === "aircraft" ? "kt" : "kn"}
								</dd>
							</Show>
							<Show when={ent().altitude !== undefined}>
								<dt>Altitude</dt>
								<dd>{Math.round(ent().altitude ?? 0)} m</dd>
							</Show>
							<Show when={ent().metadata?.source}>
								<dt>Source</dt>
								<dd>{String(ent().metadata?.source)}</dd>
							</Show>
							<Show when={ent().metadata?.summary || ent().metadata?.detail}>
								<dt>Detail</dt>
								<dd>
									{String(
										ent().metadata?.summary ?? ent().metadata?.detail ?? "",
									)}
								</dd>
							</Show>
						</dl>

						<Show when={props.agentAnalysis}>
							{(analysis) => (
								<div class="globe-entity-card__ai">
									<div class="globe-entity-card__ai-head">
										<Status.Badge level={analysis().loading ? "busy" : "ok"}>
											{analysis().loading
												? "Agent Analyzing…"
												: (analysis().agentLabel ?? "Connected Agent")}
										</Status.Badge>
										<Show when={analysis().providerUsed}>
											<Typography.Mono>
												{analysis().providerUsed}
											</Typography.Mono>
										</Show>
									</div>
									<Typography.Paragraph>
										{analysis().loading
											? "Emitted OUT:SelectedEntity to connected AI agent via local LLM…"
											: analysis().text}
									</Typography.Paragraph>
								</div>
							)}
						</Show>
					</div>
				)}
			</Show>
		</div>
	);
};
