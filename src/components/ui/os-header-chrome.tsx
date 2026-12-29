/**
 * Minimal Cinema Corner Pills header chrome for Observatory OS:
 * top-left brand + OS Control Pill dropdown (runtime, governance, dream, model,
 * audio, 4D timeline, flamegraph, tidy board, theme, visual density, director
 * cameras, film stock, eclipse, tour flow, reel capture, board reset) and
 * top-right contextual badges (faults, tasks, gallery, node ring).
 */
import { type Accessor, Show } from "solid-js";
import { Control } from "./control";
import { Page } from "./page";
import { Status } from "./status";
import { Theme } from "./theme";
import { Typography } from "./typography";

export type VisualDensityMode = "minimal" | "balanced" | "cinema";
export type FilmStockMode = "observatory" | "andor" | "oblivion";

export interface OsHeaderChromeProps {
	cinemaQuiet: Accessor<boolean>;
	headerMenuOpen: Accessor<boolean>;
	setHeaderMenuOpen: (v: boolean | ((prev: boolean) => boolean)) => void;
	popoverOpen: Accessor<boolean>;
	taskDeckOpen: Accessor<boolean>;
	taskDeckTab: Accessor<string>;
	ringOpen: Accessor<boolean>;
	runtimeRunning: Accessor<boolean>;
	onToggleRuntime: () => void;
	liveModelOnline: Accessor<boolean>;
	modelShortName: Accessor<string>;
	modelButtonName: Accessor<string>;
	governanceMode: Accessor<"autonomous" | "approval">;
	onToggleGovernance: () => void;
	dreamEnabled: Accessor<boolean>;
	onOpenDreamPanel: () => void;
	onConfigureModel: () => void;
	sfxEnabled: Accessor<boolean>;
	onToggleSfx: () => void;
	ambientBedEnabled: Accessor<boolean>;
	onToggleAmbientBed: () => void;
	timeMachineOpen: Accessor<boolean>;
	onToggleTimeMachine: () => void;
	flamegraphOpen: Accessor<boolean>;
	onToggleFlamegraph: () => void;
	onTidyBoard: () => void;
	visualDensity: Accessor<VisualDensityMode>;
	onSelectVisualDensity: (d: VisualDensityMode) => void;
	onTriggerCamSlot: (slot: 1 | 2 | 3 | 4, hardCut: boolean, save: boolean) => void;
	filmStock: Accessor<FilmStockMode>;
	onSelectFilmStock: (stock: FilmStockMode) => void;
	eclipseActive: Accessor<boolean>;
	onToggleEclipse: () => void;
	onTourFlow: () => void;
	capturingReel: Accessor<boolean>;
	onCaptureReel: () => void;
	onResetBoard: () => void;
	openErrorCount: Accessor<number>;
	healingActive: Accessor<boolean>;
	onOpenHealthDeck: () => void;
	schedulerBusy: Accessor<boolean>;
	idleEnabled: Accessor<boolean>;
	idleCountdown: Accessor<number>;
	onToggleTaskDeck: () => void;
	hasIntelReader: Accessor<boolean>;
	onTriggerGallery: () => void;
	onOpenNodeRing: () => void;
}

export const OsHeaderChrome = (p: OsHeaderChromeProps) => (
	<Page.Header>
		<div
			style={{
				display: "flex",
				width: "100%",
				"align-items": "center",
				"justify-content": "space-between",
				opacity:
					p.cinemaQuiet() &&
					!p.headerMenuOpen() &&
					!p.popoverOpen() &&
					!p.taskDeckOpen() &&
					!p.ringOpen()
						? "0.32"
						: "1",
				transition: p.cinemaQuiet()
					? "opacity 0.6s ease"
					: "opacity 0.15s ease",
			}}
		>
			<div class="os-brand" style={{ position: "relative" }}>
				<span class="os-brand__mark" aria-hidden="true">
					OB
				</span>
				<Typography.Title>Observatory</Typography.Title>
				<Control.Button
					pressed={p.headerMenuOpen()}
					onClick={() => p.setHeaderMenuOpen((v) => !v)}
					title="Open OS Control Pill (Theme, Model, Dream, Governance, Audio, Reset)"
				>
					<Status.Dot
						level={
							!p.runtimeRunning() ? "off" : p.liveModelOnline() ? "ok" : "warn"
						}
					/>
					<span>
						{p.runtimeRunning() ? "LIVE" : "PAUSED"} ·{" "}
						{p.liveModelOnline() ? p.modelShortName() : "Model"} ·{" "}
						{p.governanceMode() === "approval" ? "Warden" : "Auto"}
						{p.dreamEnabled() ? " · ☾" : ""}
					</span>
				</Control.Button>

				<Show when={p.headerMenuOpen()}>
					<div
						class="os-deck-card"
						style={{
							position: "absolute",
							top: "calc(100% + 8px)",
							left: "0",
							"z-index": "60",
							"min-width": "290px",
							padding: "12px",
							display: "flex",
							"flex-direction": "column",
							gap: "8px",
							"backdrop-filter": "blur(18px)",
						}}
					>
						<div class="choice-row">
							<Control.Button
								pressed={p.runtimeRunning()}
								onClick={p.onToggleRuntime}
							>
								<Status.Dot level={p.runtimeRunning() ? "ok" : "off"} />
								<span>{p.runtimeRunning() ? "LIVE" : "PAUSED"}</span>
							</Control.Button>
							<Control.Button
								pressed={p.governanceMode() === "approval"}
								onClick={p.onToggleGovernance}
							>
								{p.governanceMode() === "approval"
									? "Warden: Approval"
									: "Auto OS"}
							</Control.Button>
							<Control.Button
								pressed={p.dreamEnabled()}
								onClick={() => {
									p.setHeaderMenuOpen(false);
									p.onOpenDreamPanel();
								}}
							>
								{p.dreamEnabled() ? "☾ Dream ON" : "☾ Dream"}
							</Control.Button>
						</div>
						<div class="choice-row">
							<Control.Button
								onClick={() => {
									p.setHeaderMenuOpen(false);
									p.onConfigureModel();
								}}
							>
								⚙{" "}
								{p.liveModelOnline()
									? p.modelButtonName()
									: "Connect AI Model"}
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={p.sfxEnabled()}
								onClick={p.onToggleSfx}
							>
								{p.sfxEnabled() ? "♪ SFX" : "🔇 SFX"}
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={p.ambientBedEnabled()}
								onClick={p.onToggleAmbientBed}
							>
								{p.ambientBedEnabled() ? "◉ Room Tone" : "○ Room Tone"}
							</Control.Button>
						</div>
						<Control.Button
							variant="ghost"
							pressed={p.timeMachineOpen()}
							onClick={() => {
								p.setHeaderMenuOpen(false);
								p.onToggleTimeMachine();
							}}
						>
							◷ 4D Timeline
						</Control.Button>
						<Control.Button
							variant="ghost"
							pressed={p.flamegraphOpen()}
							onClick={() => {
								p.setHeaderMenuOpen(false);
								p.onToggleFlamegraph();
							}}
						>
							▤ Flamegraph & Latency
						</Control.Button>
						<Control.Button
							variant="ghost"
							onClick={() => {
								p.setHeaderMenuOpen(false);
								p.onTidyBoard();
							}}
						>
							⊞ Tidy Board
						</Control.Button>
						<Theme.Switcher />
						<div
							class="choice-row"
							role="toolbar"
							aria-label="Visual Density Director Dial"
						>
							{(["minimal", "balanced", "cinema"] as const).map((d) => (
								<Control.Button
									variant="ghost"
									pressed={p.visualDensity() === d}
									onClick={() => p.onSelectVisualDensity(d)}
									title={
										d === "minimal"
											? "Pure satin slate, crisp cables, zero dome/motes/ripples"
											: d === "cinema"
												? "All 15 plugins, god-rays, ripples, hero microworlds, full bloom"
												: "Dome horizon, floor sectors, Memory Sky, voice ribbon, drydock"
									}
								>
									{d === "minimal"
										? "Minimal"
										: d === "balanced"
											? "Balanced"
											: "Cinema"}
								</Control.Button>
							))}
						</div>
						<div
							class="choice-row"
							role="toolbar"
							aria-label="Director Camera Switcher CAM 01-04"
						>
							{([1, 2, 3, 4] as const).map((slot) => (
								<Control.Button
									variant="ghost"
									onClick={(ev) => {
										p.setHeaderMenuOpen(false);
										p.onTriggerCamSlot(
											slot,
											ev.shiftKey,
											ev.altKey && ev.shiftKey,
										);
									}}
									title={`CAM 0${slot} (${
										slot === 1
											? "COMMAND"
											: slot === 2
												? "FORGE"
												: slot === 3
													? "INTEL WALL"
													: "ORBITAL"
									}) — Click: Crane Glide · Shift+Click: Hard Cut · Alt+Shift+Click: Save`}
								>
									C0{slot}
								</Control.Button>
							))}
						</div>
						<div
							class="choice-row"
							role="toolbar"
							aria-label="Film stock lighting profile"
						>
							{(["observatory", "andor", "oblivion"] as const).map((st) => (
								<Control.Button
									variant="ghost"
									pressed={p.filmStock() === st}
									onClick={() => p.onSelectFilmStock(st)}
								>
									{st === "observatory"
										? "Obs"
										: st === "andor"
											? "Foundry"
											: "Daylight"}
								</Control.Button>
							))}
						</div>
						<div class="choice-row">
							<Control.Button
								variant="ghost"
								pressed={p.eclipseActive()}
								onClick={() => {
									p.setHeaderMenuOpen(false);
									p.onToggleEclipse();
								}}
							>
								{p.eclipseActive() ? "◐ End Eclipse" : "◐ 25m Eclipse"}
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => {
									p.setHeaderMenuOpen(false);
									p.onTourFlow();
								}}
							>
								▶ Tour Flow
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={p.capturingReel()}
								onClick={() => {
									p.setHeaderMenuOpen(false);
									p.onCaptureReel();
								}}
							>
								{p.capturingReel() ? "● Recording…" : "● Capture Reel"}
							</Control.Button>
						</div>
						<Control.Button
							variant="ghost"
							onClick={() => {
								p.setHeaderMenuOpen(false);
								p.onResetBoard();
							}}
							title="Reset to starter OS kernel"
						>
							↺ Reset Board
						</Control.Button>
					</div>
				</Show>
			</div>

			{/* Top-Right Contextual Badges Only */}
			<div class="os-brand">
				<Show when={p.openErrorCount() > 0 || p.healingActive()}>
					<Control.Button
						pressed={p.taskDeckOpen() && p.taskDeckTab() === "health"}
						onClick={p.onOpenHealthDeck}
						title="Open OS Kernel Diagnostics & Autonomous Self-Healing"
					>
						<Status.Dot level={p.healingActive() ? "busy" : "crit"} />
						<span>
							{p.healingActive()
								? "Healing Fault…"
								: `${p.openErrorCount()} Fault${p.openErrorCount() === 1 ? "" : "s"}`}
						</span>
					</Control.Button>
				</Show>
				<Control.Button
					pressed={p.taskDeckOpen()}
					onClick={p.onToggleTaskDeck}
					title="Open OS Task Scheduler, Diagnostics, Forge & Dream Mode (hotkey: T)"
				>
					<Status.Dot
						level={p.schedulerBusy() ? "busy" : p.idleEnabled() ? "ok" : "off"}
					/>
					<span>
						{p.schedulerBusy()
							? "OS Working"
							: p.idleEnabled()
								? `Tasks · ${p.idleCountdown()}s`
								: "Tasks"}
					</span>
				</Control.Button>
				<Show when={p.hasIntelReader()}>
					<Control.Button
						variant="ghost"
						onClick={p.onTriggerGallery}
						title="Eye-level Briefing Wall shot facing the 3D Holo Display"
					>
						▦ Gallery
					</Control.Button>
				</Show>
				<Control.Button
					variant="primary"
					onClick={p.onOpenNodeRing}
					title="Open 3D Circular Node Ring (Space)"
				>
					◎ Ring
				</Control.Button>
			</div>
		</div>
	</Page.Header>
);
