/**
 * Projected 2D HUD overlays for IsometricGrid (ghost pills, selected node
 * quick-actions, conduit wiretap pill, drag-wire badge, Warden Ghost bar,
 * placement mode banner, and bottom-right camera preset switcher).
 */
import { type Accessor, Index, Show } from "solid-js";
import type {
	DragWireHud,
	IsometricGridProps,
	ProjectedConduitMid,
	ProjectedLabel,
} from "../../lib/isometric-scene-utils";
import type { OsHeadMood } from "../../lib/os-head-builder";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

export interface IsometricHudOverlayProps {
	gridProps: IsometricGridProps;
	labels: Accessor<ProjectedLabel[]>;
	selectedLabel: Accessor<ProjectedLabel | null>;
	hoveredConduit: Accessor<ProjectedConduitMid | null>;
	dragWireHud: Accessor<DragWireHud | null>;
	masterHud: Accessor<{
		x: number;
		y: number;
		state: string;
		mood: OsHeadMood;
		visible: boolean;
	} | null>;
	cameraMode: Accessor<"overview" | "focus" | "top" | "low" | "sky">;
	goToPreset: (
		preset: "overview" | "focus" | "top" | "low" | "sky",
		focusNodeId?: string,
	) => void;
	onDiveIntoGlobe: (nodeId: string) => void;
	onClearSelectedConduit: () => void;
}

export const IsometricHudOverlay = (p: IsometricHudOverlayProps) => {
	const activeNodeDock = () =>
		!p.gridProps.placement && !p.dragWireHud() ? p.selectedLabel() : null;

	return (
		<>
			{/* Diegetic 3D Projected Overlays */}
			<div class="iso-node-labels">
				{/* Floating 2D node pills hidden for real nodes (replaced by transparent 3D holo screens!).
				    Shown only for ghost blueprint previews. */}
				<Index each={p.labels()}>
					{(lbl) => (
						<Show when={lbl().visible && lbl().isGhost}>
							<button
								type="button"
								class="iso-node-pill"
								data-selected={p.gridProps.selectedId === lbl().id}
								data-ghost={lbl().isGhost}
								style={{
									transform: `translate(${Math.round(lbl().x)}px, ${Math.round(lbl().y)}px) translate(-50%, -100%)`,
								}}
								onClick={() => {
									if (!lbl().isGhost) p.gridProps.onSelect(lbl().id);
								}}
							>
								<Status.Dot level={lbl().status} />
								<span>{lbl().name}</span>
								<Show when={lbl().subBadge}>
									<span class="iso-node-pill__sub">{lbl().subBadge}</span>
								</Show>
							</button>
						</Show>
					)}
				</Index>

				{/* Floating Holographic HUD Tag for Master OS Core */}
				<Show when={p.masterHud()?.visible}>
					{(() => {
						const h = () => p.masterHud();
						return (
							<div
								class="master-os-hud"
								data-mood={h()?.mood}
								style={{
									transform: `translate(${h()?.x ?? 0}px, ${h()?.y ?? 0}px) translate(-50%, -100%)`,
								}}
							>
								<span class="master-os-hud__dot" aria-hidden="true" />
								<span class="master-os-hud__name">
									OBSERVATORY OS · MASTER CORE
								</span>
								<span class="master-os-hud__state">{h()?.state}</span>
							</div>
						);
					})()}
				</Show>

				{/* Speech bubble overlay removed — live step/thought text now renders directly inside
				    the acting node's translucent 3D holographic glass screen! */}

				{/* Contextual Selected Node Action Dock (anchored bottom-center so it never floats over the 3D head) */}
				<Show when={activeNodeDock()}>
					{(lbl) => (
						<div
							class="iso-node-dock"
							role="toolbar"
							aria-label="Selected 3D node controls"
						>
							<Show when={lbl().isGlobe}>
								<Control.Button
									variant="primary"
									onClick={() => p.onDiveIntoGlobe(lbl().id)}
									title="Dive seamlessly into full-screen Mapbox GL 3D Globe"
								>
									🌍 Expand
								</Control.Button>
							</Show>
							<Show
								when={
									p.gridProps.nodes.find((n) => n.id === lbl().id)?.specialKind ===
									"app-portal"
								}
							>
								<Control.Button
									variant="primary"
									onClick={() => p.gridProps.onOpenAppPortal?.(lbl().id)}
									title="Open interactive sandboxed App Portal"
								>
									⤢ Open Portal
								</Control.Button>
							</Show>
							<Show
								when={
									p.gridProps.nodes.find((n) => n.id === lbl().id)?.specialKind ===
									"module-group"
								}
							>
								<Control.Button
									variant="primary"
									onClick={() => p.gridProps.onOpenModule?.(lbl().id)}
									title="Dive into collapsed 3D module sub-graph"
								>
									⊞ Dive In
								</Control.Button>
							</Show>
							<Show when={lbl().isReader && lbl().readerCount > 0}>
								<Control.Button
									variant="ghost"
									onClick={() => p.gridProps.onStepReader?.(lbl().id, -1)}
									title="Previous story on 3D Holo Reader"
									aria-label="Previous story"
								>
									◀
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => p.gridProps.onStepReader?.(lbl().id, 1)}
									title="Next story on 3D Holo Reader"
									aria-label="Next story"
								>
									▶
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => p.gridProps.onReadReaderStory?.(lbl().id)}
									title="Read current 3D Holo Reader story aloud"
								>
									🔊 Read
								</Control.Button>
								<Show when={lbl().readerHasGeo}>
									<Control.Button
										variant="primary"
										onClick={() => p.gridProps.onFocusReaderGlobe?.(lbl().id)}
										title="Jump to this world event on the 3D World Globe"
									>
										🌍 Pin
									</Control.Button>
								</Show>
							</Show>
							<Control.Button
								variant="ghost"
								onClick={() =>
									p.gridProps.onOpenPopover?.(lbl().id, "prompt", {
										x: lbl().x,
										y: lbl().y,
									})
								}
								title="Prompt / Interact with this node"
							>
								💬 Prompt
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() =>
									p.gridProps.onOpenPopover?.(lbl().id, "config", {
										x: lbl().x,
										y: lbl().y,
									})
								}
								title="Configure node, model, ports, or chassis"
							>
								⚙ Config
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => p.gridProps.onRotateNode?.(lbl().id)}
								title="Rotate plinth 90° (R)"
								aria-label="Rotate node"
							>
								↻
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={p.gridProps.movingNodeId === lbl().id}
								onClick={() =>
									p.gridProps.onStartMove?.(
										p.gridProps.movingNodeId === lbl().id ? null : lbl().id,
									)
								}
								title="Move node to another slot (M)"
								aria-label="Move node"
							>
								✥
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => p.goToPreset("focus", lbl().id)}
								title="Focus camera (F)"
								aria-label="Focus camera"
							>
								◎
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => p.gridProps.onDeleteNode?.(lbl().id)}
								title="Remove node (Delete)"
								aria-label="Remove node"
							>
								✕
							</Control.Button>
						</div>
					)}
				</Show>

				{/* 2D port circle overlays removed — physical 3D port collars are raycast directly! */}

				{/* Hovered / Selected 3D Conduit Pill */}
				<Show when={p.hoveredConduit()}>
					{(c) => (
						<Show when={c().visible}>
							<div
								class="iso-conduit-pill"
								style={{
									transform: `translate(${Math.round(c().x)}px, ${Math.round(c().y)}px) translate(-50%, -100%)`,
								}}
							>
								<Typography.Mono>
									{c().label}
									{(p.gridProps.edgeCountsById?.[c().id] ?? 0) > 0
										? ` · ${p.gridProps.edgeCountsById?.[c().id]} recs`
										: ""}
								</Typography.Mono>
								<Show when={p.gridProps.onInspectWire}>
									<button
										type="button"
										class="iso-conduit-pill__cut"
										title="Inspect live cable wiretap"
										aria-label="Inspect Wire"
										onClick={() => p.gridProps.onInspectWire?.(c().id)}
									>
										◎
									</button>
								</Show>
								<button
									type="button"
									class="iso-conduit-pill__cut"
									title="Disconnect conduit"
									aria-label="Disconnect conduit"
									onClick={() => {
										p.gridProps.onDisconnect?.(c().id);
										p.onClearSelectedConduit();
									}}
								>
									✕
								</button>
							</div>
						</Show>
					)}
				</Show>

				{/* Live Cursor Badge While Dragging a 3D Wire */}
				<Show when={p.dragWireHud()}>
					{(hud) => (
						<div
							class="iso-drag-badge"
							data-snapped={hud().snapped}
							data-matched={hud().matched}
							style={{
								transform: `translate(${Math.round(hud().x + 14)}px, ${Math.round(hud().y - 14)}px)`,
							}}
						>
							<Typography.Mono>{hud().label}</Typography.Mono>
						</div>
					)}
				</Show>
			</div>

			{/* Warden Ghost Blueprint In-World Approval Bar */}
			<Show when={p.gridProps.ghostProposal}>
				{(proposal) => (
					<div class="iso-ghost-approval">
						<div class="iso-ghost-approval__info">
							<Status.Badge level="warn">
								Warden Ghost Blueprint · {proposal().nodes.length} Nodes ·{" "}
								{proposal().edges.length} Links
							</Status.Badge>
							<Typography.Paragraph>{proposal().summary}</Typography.Paragraph>
						</div>
						<div class="os-header-group">
							<Control.Button
								variant="primary"
								onClick={() => p.gridProps.onApproveGhost?.()}
							>
								✓ Approve & Materialize
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => p.gridProps.onRejectGhost?.()}
							>
								✕ Reject
							</Control.Button>
						</div>
					</div>
				)}
			</Show>

			{/* Top Center Mode Banner */}
			<Show
				when={
					!p.gridProps.ghostProposal &&
					(p.gridProps.placement || p.gridProps.movingNodeId || p.gridProps.wiringFrom)
				}
			>
				<div class="iso-mode-banner">
					<Show when={p.gridProps.placement}>
						{(bp) => (
							<>
								<Status.Badge level="ok">Placing: {bp().label}</Status.Badge>
								<Typography.Mono>
									Click an empty 3D slot · R to rotate (
									{(p.gridProps.placementTurn ?? 0) * 90}°) · Esc to finish
								</Typography.Mono>
								<Control.Button
									variant="ghost"
									onClick={() => p.gridProps.onRotatePlacement?.()}
								>
									↻ Rotate
								</Control.Button>
								<Control.Button
									variant="ghost"
									onClick={() => p.gridProps.onCancelPlacement?.()}
								>
									Done
								</Control.Button>
							</>
						)}
					</Show>
					<Show when={!p.gridProps.placement && p.gridProps.movingNodeId}>
						<Status.Badge level="busy">Moving Node</Status.Badge>
						<Typography.Mono>
							Click any empty 3D grid slot · Esc to cancel
						</Typography.Mono>
						<Control.Button
							variant="ghost"
							onClick={() => p.gridProps.onStartMove?.(null)}
						>
							Cancel
						</Control.Button>
					</Show>
					<Show
						when={!p.gridProps.placement && !p.gridProps.movingNodeId && p.gridProps.wiringFrom}
					>
						<Status.Badge level="warn">Click-to-Wire Active</Status.Badge>
						<Typography.Mono>
							Click a target port · Esc to cancel
						</Typography.Mono>
						<Control.Button
							variant="ghost"
							onClick={() => p.gridProps.onWiringChange?.(null)}
						>
							Cancel
						</Control.Button>
					</Show>
				</div>
			</Show>

			{/* Minimal Bottom-Right Camera Controls */}
			<div class="iso-hud-bottom">
				<fieldset class="ui-segmented" aria-label="3D camera views">
					<Show when={p.gridProps.onToggleCinemaCam}>
						<Control.Button
							variant="ghost"
							pressed={p.gridProps.cinemaCam !== false}
							onClick={() => p.gridProps.onToggleCinemaCam?.()}
							title="Auto-frame acting robots and newly constructed 3D nodes cinematically"
						>
							🎬 Cinema
						</Control.Button>
					</Show>
					<Control.Button
						variant="ghost"
						pressed={p.cameraMode() === "overview"}
						onClick={() => p.goToPreset("overview")}
					>
						Overview
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={p.cameraMode() === "focus"}
						onClick={() => p.goToPreset("focus")}
					>
						Focus
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={p.cameraMode() === "top"}
						onClick={() => p.goToPreset("top")}
					>
						Top
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={p.cameraMode() === "low"}
						onClick={() => p.goToPreset("low")}
					>
						Low
					</Control.Button>
					<Control.Button
						variant="ghost"
						pressed={Boolean(p.gridProps.skyViewActive) || p.cameraMode() === "sky"}
						onClick={() => p.goToPreset(p.gridProps.skyViewActive ? "overview" : "sky")}
						title="Tilt upward +24° into the Glass Cathedral Dome to browse Memory Constellations"
					>
						✦ Sky View
					</Control.Button>
				</fieldset>
			</div>
		</>
	);
};
