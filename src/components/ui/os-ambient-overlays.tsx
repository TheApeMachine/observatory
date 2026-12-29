/**
 * Ambient floating overlays for Observatory OS:
 * - Globe Warp atmospheric limb flash
 * - Morning Reel tracked film-credit lower-third
 * - Top-left Ambient Live Intel Broadcast Pill
 * - Multi-select Collapse-to-Module floating bar
 * - Active 3D Module Breadcrumb Dive Banner
 */
import { type Accessor, Show } from "solid-js";
import type { GraphNode, WorldIntelItem } from "../../lib/graph-ir";
import { Control } from "./control";
import { Typography } from "./typography";

export interface OsAmbientOverlaysProps {
	globeWarpFlash: Accessor<boolean>;
	morningReelActive: Accessor<boolean>;
	reelCaption: Accessor<string>;
	showAmbientIntel: Accessor<boolean>;
	activeAmbientIntel: Accessor<WorldIntelItem | null>;
	onOpenTaskDeck: () => void;
	onJumpIntelToGlobe: (item: WorldIntelItem) => void;
	onReadIntelAloud: (item: WorldIntelItem) => void;
	onDismissAmbientIntel: () => void;
	selectedIdsCount: Accessor<number>;
	activeModuleId: Accessor<string | null>;
	activeModuleNode: Accessor<GraphNode | undefined>;
	onCollapseToModule: () => void;
	onClearSelection: () => void;
	onUnpackModule: (modId: string) => void;
	onExitModule: () => void;
}

export const OsAmbientOverlays = (p: OsAmbientOverlaysProps) => (
	<>
		{/* Atmospheric Limb Flash cross-dissolve during Board <-> MapLibre Globe warp */}
		<Show when={p.globeWarpFlash()}>
			<div
				aria-hidden="true"
				style={{
					position: "fixed",
					inset: "0",
					"z-index": "95",
					"pointer-events": "none",
					background:
						"radial-gradient(circle at center, rgba(56,189,248,0.45) 0%, rgba(14,116,144,0.22) 45%, rgba(2,6,23,0.65) 100%)",
					transition: "opacity 0.28s ease",
				}}
			/>
		</Show>

		{/* Floating Tracked Film-Credit Lower-Third (sits cleanly inside shader uLetterbox matte) */}
		<Show when={p.morningReelActive()}>
			<div
				aria-hidden="true"
				style={{
					position: "fixed",
					bottom: "0",
					left: "0",
					right: "0",
					height: "min(8.8vh, 64px)",
					background: "transparent",
					"z-index": "90",
					"pointer-events": "none",
					display: "flex",
					"align-items": "center",
					"justify-content": "center",
					color: "rgba(186, 230, 253, 0.88)",
					"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
					"font-size": "11px",
					"letter-spacing": "0.18em",
					"text-transform": "uppercase",
					"text-shadow": "0 1px 12px rgba(2, 6, 23, 0.9)",
				}}
			>
				{p.reelCaption() || "OVERNIGHT DREAM REEL"}
			</div>
		</Show>

		{/* Ambient Live Intel Broadcast Pill (Top-Left Non-Intrusive Cinema Ribbon) */}
		<Show when={p.showAmbientIntel() && p.activeAmbientIntel()}>
			{(item) => (
				<aside
					class="ambient-intel-pill"
					aria-label="Live world intel broadcast"
				>
					<span class={`os-intel-cat os-intel-cat--${item().category}`}>
						{item().category.toUpperCase()}
					</span>
					<button
						type="button"
						class="ambient-intel-pill__headline"
						title={`${item().source}: ${item().title}`}
						onClick={p.onOpenTaskDeck}
					>
						{item().source} · {item().title}
					</button>
					<div class="ambient-intel-pill__actions">
						<Show when={item().lat !== undefined && item().lng !== undefined}>
							<button
								type="button"
								class="iso-speech-bubble__btn"
								title="Jump to 3D World Globe location"
								onClick={() => p.onJumpIntelToGlobe(item())}
							>
								🌍
							</button>
						</Show>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							title="Read intel briefing aloud"
							onClick={() => p.onReadIntelAloud(item())}
						>
							🔊
						</button>
						<button
							type="button"
							class="iso-speech-bubble__btn"
							aria-label="Dismiss ambient intel banner"
							onClick={p.onDismissAmbientIntel}
						>
							✕
						</button>
					</div>
				</aside>
			)}
		</Show>

		{/* Multi-Select Collapse-to-Module Floating Bar (Shift+Click 2+ nodes) */}
		<Show when={p.selectedIdsCount() >= 2 && !p.activeModuleId()}>
			<div
				class="os-deck-card"
				style={{
					position: "fixed",
					bottom: "82px",
					left: "50%",
					transform: "translateX(-50%)",
					"z-index": "86",
					display: "flex",
					"align-items": "center",
					gap: "10px",
					padding: "6px 14px",
					"border-radius": "999px",
				}}
			>
				<Typography.Mono>
					{p.selectedIdsCount()} nodes selected
				</Typography.Mono>
				<Control.Button variant="primary" onClick={p.onCollapseToModule}>
					⊞ Collapse to Module
				</Control.Button>
				<Control.Button variant="ghost" onClick={p.onClearSelection}>
					Clear
				</Control.Button>
			</div>
		</Show>

		{/* Collapsible 3D Module Breadcrumb Dive Banner (Pillar 7) */}
		<Show when={p.activeModuleId()}>
			{(modId) => (
				<div
					class="os-deck-card"
					style={{
						position: "fixed",
						top: "68px",
						left: "50%",
						transform: "translateX(-50%)",
						"z-index": "85",
						display: "flex",
						"align-items": "center",
						gap: "10px",
						padding: "6px 14px",
						"border-radius": "999px",
					}}
				>
					<Typography.Mono>
						Board / {p.activeModuleNode()?.label ?? modId()} (
						{p.activeModuleNode()?.config.moduleMemberIds?.length ?? 0} inner
						nodes)
					</Typography.Mono>
					<Control.Button
						variant="ghost"
						onClick={() => p.onUnpackModule(modId())}
					>
						⊟ Unpack Module
					</Control.Button>
					<Control.Button variant="ghost" onClick={p.onExitModule}>
						← Back to Board
					</Control.Button>
				</div>
			)}
		</Show>
	</>
);
