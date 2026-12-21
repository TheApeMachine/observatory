import { gsap } from "gsap";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	onMount,
	Show,
} from "solid-js";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
	type AgentBuiltModel,
	buildAgentModel,
	FEATURED_AGENT_PRESETS,
} from "../../lib/agent-builder";
import { buildGlobeNodeModel } from "../../lib/globe-node-builder";
import { SPECIAL_NODES, type SpecialNodeKind } from "../../lib/graph-ir";
import {
	applyState,
	buildModel,
	categories,
	components,
	disposeModel,
	getComponent,
	paletteOf,
	protocols,
} from "../../lib/mockup-catalog";
import { buildReaderNodeModel } from "../../lib/reader-node-builder";
import { Control } from "./control";
import type { PlacementBlueprint } from "./isometric-grid";
import { Status } from "./status";
import { useTheme } from "./theme";
import { Typography } from "./typography";

const AGENT_DEFAULT_COMP: Record<
	string,
	{ componentId: string; role: string }
> = {
	biscuit: { componentId: "agent-orchestrator", role: "Ops Agent" },
	warden: { componentId: "guardrails", role: "Policy Guard" },
	vesper: { componentId: "agent-orchestrator", role: "Recon Scout" },
	sparky: { componentId: "tool-server", role: "Tool Runner" },
	pathfinder: { componentId: "retriever", role: "Research Scout" },
	zeta: { componentId: "llm-inference-server", role: "Reasoning Core" },
	kestrel: { componentId: "model-monitor", role: "Telemetry Drone" },
	paladin: { componentId: "waf", role: "Defense Agent" },
	bulwark: { componentId: "rate-limiter", role: "Shield Agent" },
	skitter: { componentId: "iot-device", role: "Edge Crawler" },
	kettle: { componentId: "semantic-cache", role: "Cache Keeper" },
	pearl: { componentId: "ai-gateway", role: "Router Agent" },
};

interface RingNodeOption {
	key: string;
	blueprint: PlacementBlueprint;
	name: string;
	subtitle: string;
	summary: string;
	catId: string;
	componentId: string;
	specialKind?: SpecialNodeKind;
	agentPresetId?: string;
	inCount: number;
	outCount: number;
	protocolNames: string[];
}

interface RingCategoryTier {
	id: string;
	name: string;
	swatch: string;
	items: RingNodeOption[];
}

function makeSpecialOption(kind: SpecialNodeKind): RingNodeOption {
	const spec = SPECIAL_NODES[kind];
	const protoSet = new Set([
		...spec.inputs.flatMap((p) => p.via),
		...spec.outputs.flatMap((p) => p.via),
	]);
	return {
		key: `special:${kind}`,
		blueprint: {
			kind: "special",
			specialKind: kind,
			componentId: spec.fallbackComponentId,
			agentPresetId:
				kind === "os-architect"
					? "biscuit"
					: kind === "coding-agent"
						? "sparky"
						: undefined,
			label: spec.name,
		},
		name: spec.name,
		subtitle: spec.category,
		summary: spec.summary,
		catId: "ai",
		componentId: spec.fallbackComponentId,
		specialKind: kind,
		agentPresetId:
			kind === "os-architect"
				? "biscuit"
				: kind === "coding-agent"
					? "sparky"
					: undefined,
		inCount: spec.inputs.length,
		outCount: spec.outputs.length,
		protocolNames: [...protoSet]
			.slice(0, 4)
			.map((id) => protocols[id]?.name ?? id),
	};
}

function buildCatalogTiers(): RingCategoryTier[] {
	const liveFeedsTier: RingCategoryTier = {
		id: "composable-pipelines",
		name: "Composable Pipelines",
		swatch: "#38BDF8",
		items: [
			makeSpecialOption("http-source"),
			makeSpecialOption("stream-source"),
			makeSpecialOption("data-transform"),
			makeSpecialOption("diff-watcher"),
			makeSpecialOption("merge-join"),
			makeSpecialOption("approval-gate"),
			makeSpecialOption("file-watcher"),
			makeSpecialOption("data-store"),
			makeSpecialOption("app-portal"),
			makeSpecialOption("module-group"),
			makeSpecialOption("intel-reader-display"),
		],
	};

	const geoTier: RingCategoryTier = {
		id: "geospatial",
		name: "World Globe & Streams",
		swatch: "#1FC8B8",
		items: [
			makeSpecialOption("world-globe"),
			makeSpecialOption("adsb-aviation-stream"),
			makeSpecialOption("ais-marine-stream"),
		],
	};

	const localAiTier: RingCategoryTier = {
		id: "local-ai",
		name: "Local AI & OS Control",
		swatch: "#8B5CF6",
		items: [
			makeSpecialOption("local-llm-provider"),
			makeSpecialOption("local-agent-bridge"),
			makeSpecialOption("os-architect"),
			makeSpecialOption("coding-agent"),
		],
	};

	const agentItems: RingNodeOption[] = FEATURED_AGENT_PRESETS.map((preset) => {
		const info = AGENT_DEFAULT_COMP[preset.id] ?? {
			componentId: "agent-orchestrator",
			role: "Autonomous Agent",
		};
		const comp = getComponent(info.componentId);
		const protoSet = new Set([
			...comp.inputs.flatMap((p) => p.via),
			...comp.outputs.flatMap((p) => p.via),
		]);
		return {
			key: `agent:${preset.id}`,
			blueprint: {
				kind: "agent",
				componentId: info.componentId,
				agentPresetId: preset.id,
				label: `${preset.name} · ${info.role}`,
			},
			name: preset.name,
			subtitle: `${info.role} · 3D Robot`,
			summary: preset.note ?? comp.summary,
			catId: comp.cat,
			componentId: info.componentId,
			agentPresetId: preset.id,
			inCount: comp.inputs.length,
			outCount: comp.outputs.length,
			protocolNames: [...protoSet]
				.slice(0, 4)
				.map((id) => protocols[id]?.name ?? id),
		};
	});

	const tiers: RingCategoryTier[] = [
		liveFeedsTier,
		geoTier,
		localAiTier,
		{
			id: "agents",
			name: "3D Robot Agents",
			swatch: "#FF7A45",
			items: agentItems,
		},
	];

	for (const cat of categories) {
		const list = components.filter((c) => c.cat === cat.id);
		if (list.length === 0) continue;
		const pal = paletteOf(cat.id);
		tiers.push({
			id: cat.id,
			name: cat.name,
			swatch: pal.body,
			items: list.map((c) => {
				const protoSet = new Set([
					...c.inputs.flatMap((p) => p.via),
					...c.outputs.flatMap((p) => p.via),
				]);
				return {
					key: `comp:${c.id}`,
					blueprint: {
						kind: "component",
						componentId: c.id,
						label: c.name,
					},
					name: c.name,
					subtitle: `${cat.name} · ${c.model.kind}`,
					summary: c.summary,
					catId: c.cat,
					componentId: c.id,
					inCount: c.inputs.length,
					outCount: c.outputs.length,
					protocolNames: [...protoSet]
						.slice(0, 4)
						.map((id) => protocols[id]?.name ?? id),
				};
			}),
		});
	}

	return tiers;
}

const CATALOG_TIERS = buildCatalogTiers();

interface NodeRing3DProps {
	targetCell: [number, number] | null;
	onSelectPlace: (blueprint: PlacementBlueprint) => void;
	onQuickDrop: (blueprint: PlacementBlueprint) => void;
	onClose: () => void;
	onTickSound?: () => void;
}

export const NodeRing3D = (props: NodeRing3DProps) => {
	const { mode } = useTheme();
	const [tierIndex, setTierIndex] = createSignal(0);
	const [itemIndex, setItemIndex] = createSignal(0);
	const [tierDirection, setTierDirection] = createSignal<1 | -1>(1);

	let hostEl: HTMLDivElement | undefined;
	let canvasEl: HTMLCanvasElement | undefined;

	const activeTier = createMemo(
		() => CATALOG_TIERS[tierIndex()] ?? CATALOG_TIERS[0],
	);
	const activeItem = createMemo(() => {
		const items = activeTier().items;
		const idx = ((itemIndex() % items.length) + items.length) % items.length;
		return items[idx] ?? items[0];
	});

	let rebuildRingFn: ((dir: 1 | -1) => void) | undefined;
	let spinToIndexFn: ((idx: number) => void) | undefined;
	let nudgeAngleFn: ((deltaRad: number) => void) | undefined;

	const switchTier = (delta: number) => {
		const len = CATALOG_TIERS.length;
		const next = (tierIndex() + delta + len) % len;
		setTierDirection(delta >= 0 ? 1 : -1);
		setTierIndex(next);
		setItemIndex(0);
		props.onTickSound?.();
	};

	const jumpToTier = (idx: number) => {
		if (idx === tierIndex()) return;
		setTierDirection(idx > tierIndex() ? 1 : -1);
		setTierIndex(idx);
		setItemIndex(0);
		props.onTickSound?.();
	};

	const stepItem = (delta: number) => {
		const len = activeTier().items.length;
		const next = (itemIndex() + delta + len) % len;
		setItemIndex(next);
		spinToIndexFn?.(next);
		props.onTickSound?.();
	};

	createEffect(() => {
		void tierIndex();
		rebuildRingFn?.(tierDirection());
	});

	onMount(() => {
		if (!hostEl || !canvasEl) return;

		let renderer: THREE.WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({
				canvas: canvasEl,
				antialias: true,
				alpha: true,
			});
		} catch {
			return;
		}

		renderer.setClearColor(0x000000, 0);
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFShadowMap;
		renderer.toneMapping = THREE.AgXToneMapping;
		renderer.toneMappingExposure = 1.02;

		const scene = new THREE.Scene();
		const pmrem = new THREE.PMREMGenerator(renderer);
		const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
		scene.environment = envTex;
		scene.environmentIntensity = 0.72;

		const camera = new THREE.PerspectiveCamera(34, 1, 0.2, 160);

		const hemi = new THREE.HemisphereLight("#FFFFFF", "#8B93A8", 1.35);
		const key = new THREE.DirectionalLight("#FFF8F0", 2.1);
		key.position.set(6, 14, 12);
		key.castShadow = true;
		const rim = new THREE.DirectionalLight("#7FA8FF", 0.9);
		rim.position.set(-10, 8, -8);
		scene.add(hemi, key, rim);

		const ringStage = new THREE.Group();
		scene.add(ringStage);

		const spotDiscMat = new THREE.MeshBasicMaterial({
			color: 0x5a6cf2,
			transparent: true,
			opacity: 0.26,
			side: THREE.DoubleSide,
		});
		const spotDisc = new THREE.Mesh(
			new THREE.RingGeometry(1.45, 1.85, 48),
			spotDiscMat,
		);
		spotDisc.rotation.x = -Math.PI / 2;
		spotDisc.position.y = -0.06;
		scene.add(spotDisc);

		const trackGroup = new THREE.Group();
		ringStage.add(trackGroup);

		const itemsGroup = new THREE.Group();
		ringStage.add(itemsGroup);

		interface RingSlot {
			idx: number;
			option: RingNodeOption;
			slotAngle: number;
			holder: THREE.Group;
			model: AgentBuiltModel;
		}

		let slots: RingSlot[] = [];
		let ringRadius = 6.2;
		let targetAngle = 0;
		let currentAngle = 0;
		let snapTimer = 0;
		const reducedMotion = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;

		const clearSlots = () => {
			for (const s of slots) {
				disposeModel(s.model);
			}
			slots = [];
			while (itemsGroup.children.length > 0) {
				itemsGroup.remove(itemsGroup.children[0]);
			}
			while (trackGroup.children.length > 0) {
				const child = trackGroup.children[0];
				if ((child as THREE.Mesh).isMesh) {
					const m = child as THREE.Mesh;
					m.geometry.dispose();
					if (Array.isArray(m.material)) {
						for (const mat of m.material) mat.dispose();
					} else {
						m.material.dispose();
					}
				}
				trackGroup.remove(child);
			}
		};

		const rebuildRing = (dir: 1 | -1) => {
			clearSlots();
			const tier = activeTier();
			const count = tier.items.length;
			ringRadius = Math.max(4.2, Math.min(9.2, (count * 2.75) / (Math.PI * 2)));

			camera.position.set(0, 4.7, ringRadius + 7.6);
			camera.lookAt(0, 0.95, ringRadius * 0.32);
			spotDisc.position.set(0, -0.08, ringRadius);
			spotDiscMat.color.set(tier.swatch);

			const railMesh = new THREE.Mesh(
				new THREE.TorusGeometry(ringRadius, 0.055, 12, 96),
				new THREE.MeshStandardMaterial({
					color: tier.swatch,
					emissive: tier.swatch,
					emissiveIntensity: 0.55,
					roughness: 0.3,
					metalness: 0.4,
				}),
			);
			railMesh.rotation.x = Math.PI / 2;
			railMesh.position.y = -0.06;
			trackGroup.add(railMesh);

			const innerRail = new THREE.Mesh(
				new THREE.TorusGeometry(ringRadius - 0.85, 0.02, 8, 72),
				new THREE.MeshBasicMaterial({
					color: tier.swatch,
					transparent: true,
					opacity: 0.22,
				}),
			);
			innerRail.rotation.x = Math.PI / 2;
			innerRail.position.y = -0.08;
			trackGroup.add(innerRail);

			const step = (Math.PI * 2) / Math.max(count, 1);

			tier.items.forEach((opt, idx) => {
				const slotAngle = idx * step;
				const holder = new THREE.Group();
				holder.position.set(
					Math.sin(slotAngle) * ringRadius,
					0,
					Math.cos(slotAngle) * ringRadius,
				);

				const comp = getComponent(opt.componentId);
				const pal = opt.specialKind
					? {
							body: SPECIAL_NODES[opt.specialKind].swatch,
							deep: paletteOf(comp.cat).deep,
							accent: SPECIAL_NODES[opt.specialKind].accent,
						}
					: paletteOf(comp.cat);

				let model: AgentBuiltModel;
				if (opt.specialKind === "world-globe") {
					model = buildGlobeNodeModel();
				} else if (opt.specialKind === "intel-reader-display") {
					model = buildReaderNodeModel();
				} else if (opt.agentPresetId) {
					model = buildAgentModel(
						opt.agentPresetId,
						pal,
						comp.inputs,
						comp.outputs,
					);
				} else {
					model = buildModel(comp, 0, pal);
				}

				if (mode() !== "light") {
					model.mats.plinth.color.set("#262D3D");
				}
				applyState(model, comp.states[0]?.level ?? "ok", reducedMotion);

				model.root.scale.setScalar(0.72);
				model.root.traverse((o) => {
					o.userData.ringIndex = idx;
				});
				holder.add(model.root);
				itemsGroup.add(holder);

				slots.push({ idx, option: opt, slotAngle, holder, model });
			});

			currentAngle = 0;
			targetAngle = 0;
			ringStage.rotation.y = 0;

			if (!reducedMotion) {
				gsap.killTweensOf(ringStage.position);
				gsap.fromTo(
					ringStage.position,
					{ y: dir * -2.6 },
					{ y: 0, duration: 0.42, ease: "power3.out" },
				);
			}
		};

		const shortestAngleTo = (fromAngle: number, targetSlotIdx: number) => {
			const count = Math.max(slots.length, 1);
			const step = (Math.PI * 2) / count;
			const desired = -targetSlotIdx * step;
			const diff =
				((((desired - fromAngle) % (Math.PI * 2)) + Math.PI * 3) %
					(Math.PI * 2)) -
				Math.PI;
			return fromAngle + diff;
		};

		const syncIndexFromAngle = (angle: number) => {
			const count = Math.max(slots.length, 1);
			const step = (Math.PI * 2) / count;
			const raw = Math.round(-angle / step);
			const normalized = ((raw % count) + count) % count;
			if (normalized !== itemIndex()) {
				setItemIndex(normalized);
				props.onTickSound?.();
			}
			return normalized;
		};

		spinToIndexFn = (idx) => {
			targetAngle = shortestAngleTo(targetAngle, idx);
		};

		nudgeAngleFn = (deltaRad) => {
			targetAngle += deltaRad;
			const nearest = syncIndexFromAngle(targetAngle);
			window.clearTimeout(snapTimer);
			snapTimer = window.setTimeout(() => {
				targetAngle = shortestAngleTo(targetAngle, nearest);
			}, 110);
		};

		rebuildRingFn = rebuildRing;
		rebuildRing(1);

		const resize = () => {
			if (!hostEl) return;
			const rect = hostEl.getBoundingClientRect();
			if (!rect.width || !rect.height) return;
			camera.aspect = rect.width / Math.max(rect.height, 1);
			camera.updateProjectionMatrix();
			renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
			renderer.setSize(rect.width, rect.height, false);
		};
		const ro = new ResizeObserver(resize);
		ro.observe(hostEl);
		resize();

		let verticalAccum = 0;
		let verticalCooldownUntil = 0;

		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			e.stopPropagation();

			const now = performance.now();
			const absX = Math.abs(e.deltaX);
			const absY = Math.abs(e.deltaY);

			if (e.shiftKey || absX > absY * 0.85) {
				const delta = e.shiftKey && absY > absX ? e.deltaY : e.deltaX;
				nudgeAngleFn?.(-delta * 0.0042);
				return;
			}

			if (now < verticalCooldownUntil) return;
			verticalAccum += e.deltaY;
			if (Math.abs(verticalAccum) >= 48) {
				switchTier(verticalAccum > 0 ? 1 : -1);
				verticalAccum = 0;
				verticalCooldownUntil = now + 220;
			}
		};

		const raycaster = new THREE.Raycaster();
		const pointer = new THREE.Vector2();
		let dragDown = false;
		let dragStartX = 0;
		let lastDragX = 0;
		let didDrag = false;

		const onPointerDown = (e: PointerEvent) => {
			if (e.button !== 0) return;
			dragDown = true;
			dragStartX = e.clientX;
			lastDragX = e.clientX;
			didDrag = false;
		};

		const onPointerMove = (e: PointerEvent) => {
			if (!dragDown) return;
			const dx = e.clientX - lastDragX;
			lastDragX = e.clientX;
			if (Math.abs(e.clientX - dragStartX) > 6) didDrag = true;
			if (didDrag) {
				nudgeAngleFn?.(dx * 0.0085);
			}
		};

		const onPointerUp = (e: PointerEvent) => {
			if (!dragDown) return;
			dragDown = false;
			if (didDrag || !canvasEl) return;

			const rect = canvasEl.getBoundingClientRect();
			pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
			pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
			raycaster.setFromCamera(pointer, camera);
			const targets = slots.map((s) => s.model.root);
			const hits = raycaster.intersectObjects(targets, true);
			const hitIdx = hits[0]?.object.userData.ringIndex as number | undefined;

			if (hitIdx !== undefined) {
				if (hitIdx === itemIndex()) {
					props.onSelectPlace(activeItem().blueprint);
				} else {
					setItemIndex(hitIdx);
					spinToIndexFn?.(hitIdx);
				}
			}
		};

		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.preventDefault();
				props.onClose();
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				switchTier(-1);
			} else if (e.key === "ArrowDown") {
				e.preventDefault();
				switchTier(1);
			} else if (e.key === "ArrowLeft") {
				e.preventDefault();
				stepItem(-1);
			} else if (e.key === "ArrowRight") {
				e.preventDefault();
				stepItem(1);
			} else if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				props.onSelectPlace(activeItem().blueprint);
			}
		};

		canvasEl.addEventListener("wheel", onWheel, { passive: false });
		canvasEl.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("pointermove", onPointerMove);
		window.addEventListener("pointerup", onPointerUp);
		window.addEventListener("keydown", onKeyDown, true);

		let rafId = 0;
		let lastTime = performance.now();

		const tick = (now: number) => {
			rafId = requestAnimationFrame(tick);
			const dt = Math.min((now - lastTime) / 1000, 0.05);
			lastTime = now;
			const t = now * 0.001;

			currentAngle += (targetAngle - currentAngle) * (reducedMotion ? 1 : 0.14);
			ringStage.rotation.y = currentAngle;

			const focused = itemIndex();
			for (const s of slots) {
				const isFront = s.idx === focused;
				const wantScale = isFront ? 0.92 : 0.64;
				const curScale = s.model.root.scale.x;
				s.model.root.scale.setScalar(
					curScale + (wantScale - curScale) * (reducedMotion ? 1 : 0.14),
				);

				const wantY = isFront ? 0.28 : 0;
				s.holder.position.y +=
					(wantY - s.holder.position.y) * (reducedMotion ? 1 : 0.14);

				if (!reducedMotion) {
					if (isFront) {
						s.model.root.rotation.y += dt * 0.55;
					} else {
						s.model.root.rotation.y +=
							(s.slotAngle - s.model.root.rotation.y) * 0.08;
					}
					if (s.model.tickAgent) {
						s.model.tickAgent(t, dt);
					}
				}
			}

			renderer.render(scene, camera);
		};

		rafId = requestAnimationFrame(tick);

		onCleanup(() => {
			window.clearTimeout(snapTimer);
			cancelAnimationFrame(rafId);
			ro.disconnect();
			canvasEl?.removeEventListener("wheel", onWheel);
			canvasEl?.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("pointermove", onPointerMove);
			window.removeEventListener("pointerup", onPointerUp);
			window.removeEventListener("keydown", onKeyDown, true);
			clearSlots();
			spotDisc.geometry.dispose();
			spotDiscMat.dispose();
			envTex.dispose();
			pmrem.dispose();
			renderer.dispose();
		});
	});

	return (
		<div
			class="ring3d-overlay"
			role="dialog"
			aria-modal="true"
			aria-label="3D Circular Node Selector"
		>
			<div class="ring3d-stage" ref={hostEl}>
				<canvas
					ref={canvasEl}
					class="ring3d-canvas"
					aria-label="3D circular node ring. Scroll up or down to change node type, scroll left or right to rotate ring."
				/>
			</div>

			<div class="ring3d-top">
				<div class="iso-floating-card ring3d-top__title">
					<Typography.Eyebrow>
						3D Node Ring · {activeTier().name}
					</Typography.Eyebrow>
					<Show when={props.targetCell}>
						{(cell) => (
							<Status.Badge level="ok">
								Target Slot [{cell()[0]}, {cell()[1]}]
							</Status.Badge>
						)}
					</Show>
				</div>
				<Control.Button onClick={() => props.onClose()}>
					Close (Esc)
				</Control.Button>
			</div>

			<nav
				class="ring3d-tiers"
				aria-label="Node categories (scroll up or down)"
			>
				<span class="ring3d-tiers__hint">↕ TYPE</span>
				<div class="ring3d-tiers__list">
					<For each={CATALOG_TIERS}>
						{(tier, idx) => (
							<button
								type="button"
								class="ring3d-tier-btn"
								aria-current={tierIndex() === idx() ? "true" : undefined}
								onClick={() => jumpToTier(idx())}
							>
								<span
									class="ring3d-tier-btn__dot"
									style={{ background: tier.swatch }}
									aria-hidden="true"
								/>
								<span class="ring3d-tier-btn__name">{tier.name}</span>
								<span class="ring3d-tier-btn__count">{tier.items.length}</span>
							</button>
						)}
					</For>
				</div>
			</nav>

			<div class="ring3d-bottom">
				<div class="ring3d-focal-card">
					<div class="ring3d-focal-card__nav">
						<Control.Button
							variant="ghost"
							onClick={() => stepItem(-1)}
							aria-label="Previous node on ring"
						>
							←
						</Control.Button>
						<div class="ring3d-focal-card__info">
							<div class="ring3d-focal-card__head">
								<Typography.Heading>{activeItem().name}</Typography.Heading>
								<Status.Badge>
									{activeItem().inCount} IN · {activeItem().outCount} OUT
								</Status.Badge>
								<Typography.Mono class="ring3d-focal-card__counter">
									{itemIndex() + 1} / {activeTier().items.length}
								</Typography.Mono>
							</div>
							<Typography.Paragraph>
								{activeItem().summary}
							</Typography.Paragraph>
							<div class="ring3d-focal-card__protos">
								<For each={activeItem().protocolNames}>
									{(p) => <span class="ring3d-proto-tag">{p}</span>}
								</For>
							</div>
						</div>
						<Control.Button
							variant="ghost"
							onClick={() => stepItem(1)}
							aria-label="Next node on ring"
						>
							→
						</Control.Button>
					</div>

					<div class="ring3d-focal-card__actions">
						<Control.Button
							variant="primary"
							onClick={() => props.onSelectPlace(activeItem().blueprint)}
						>
							{props.targetCell
								? `Place in [${props.targetCell[0]}, ${props.targetCell[1]}] (Enter)`
								: "Place on 3D Grid (Enter)"}
						</Control.Button>
						<Control.Button
							onClick={() => props.onQuickDrop(activeItem().blueprint)}
						>
							+ Quick Drop
						</Control.Button>
					</div>
				</div>

				<div class="iso-floating-card ring3d-hint-bar">
					<Typography.Mono>
						↕ Scroll up/down: Switch Node Type · ↔ Scroll left/right or Drag:
						Rotate Ring · Click front model / Enter: Place
					</Typography.Mono>
				</div>
			</div>
		</div>
	);
};
