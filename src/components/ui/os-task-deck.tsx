import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { POCKET_VOICES } from "../../lib/audio-mixer";
import type {
	CodingMissionSummary,
	GitRollbackPoint,
	ManagedMcpToolInfo,
	OsIncident,
	OsMemoryEntry,
	OsTask,
	VoiceSettings,
	WorldIntelItem,
} from "../../lib/graph-ir";
import type {
	DreamConfig,
	DreamJournalEntry,
	DreamStatus,
} from "../../services/codingBridge";
import { GENERIC_BLUEPRINTS } from "../../lib/workflow-blueprint";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

interface OsTaskDeckProps {
	tasks: OsTask[];
	intel: WorldIntelItem[];
	incidents: OsIncident[];
	autoHealEnabled: boolean;
	initialTab?: "tasks" | "intel" | "health" | "os";
	memories: OsMemoryEntry[];
	voiceSettings: VoiceSettings;
	sfxEnabled: boolean;
	lastSavedAt: number | null;
	idleEnabled: boolean;
	idleIntervalSec: number;
	idleCountdownSec: number;
	announceIdle: boolean;
	busy: boolean;
	onToggleIdle: () => void;
	onToggleAutoHeal: () => void;
	onRepairIncident: (incident: OsIncident) => void;
	onDismissIncident: (fingerprint: string) => void;
	onFocusNode: (nodeId: string) => void;
	onChangeIdleInterval: (sec: number) => void;
	onToggleAnnounceIdle: () => void;
	onRunIdleNow: () => void;
	onAddGoal: (goal: string, recurring: boolean) => void;
	onRemoveTask: (taskId: string) => void;
	onReplaySpeech: (text: string) => void;
	onFocusIntel: (item: WorldIntelItem) => void;
	onInvestigateIntel: (item: WorldIntelItem) => void;
	onClearCompleted: () => void;
	onReplayMission?: (task: OsTask) => void;
	onAddMemory: (
		key: string,
		value: string,
		category: OsMemoryEntry["category"],
	) => void;
	onDeleteMemory: (id: string) => void;
	onUpdateVoiceSettings: (patch: Partial<VoiceSettings>) => void;
	onPreviewVoice?: (voice: string) => void;
	onToggleSfx: () => void;
	onExportWorkspace: () => void;
	onImportWorkspace: (rawJson: string) => void;
	onExportBlueprint: () => void;
	onImportBlueprint: (rawJson: string) => void;
	onApplyBlueprintPattern: (patternId: string) => void;
	codingMissions?: CodingMissionSummary[];
	managedTools?: ManagedMcpToolInfo[];
	rollbackPoints?: GitRollbackPoint[];
	onDeployForgeFix?: (inc: OsIncident) => void;
	onCancelCodingMission?: (id: string) => void;
	onRestartMcpTool?: (id: string) => void;
	onStopMcpTool?: (id: string) => void;
	onRollbackGit?: (ref?: string) => void;
	dreamStatus?: DreamStatus | null;
	dreamJournal?: DreamJournalEntry[];
	dreamSnapshotUrl?: (file: string) => string;
	onUpdateDreamConfig?: (patch: Partial<DreamConfig>) => void;
	onTriggerDreamNow?: () => void;
	onPlayMorningReel?: () => void;
	onClose: () => void;
}

function formatCategoryBadge(cat: string): string {
	return (cat || "DATA").trim().toUpperCase().slice(0, 12);
}

function relativeAge(ts: number): string {
	const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
	if (sec < 60) return `${sec}s ago`;
	const min = Math.round(sec / 60);
	if (min < 60) return `${min}m ago`;
	return `${Math.round(min / 60)}h ago`;
}

/**
 * On-demand floating Spatial Task Scheduler & Live World Intel Deck.
 * Opens only when clicked (or hotkey T), never blocks or blurs the 3D board.
 */
export const OsTaskDeck = (props: OsTaskDeckProps) => {
	const [tab, setTab] = createSignal<"tasks" | "intel" | "health" | "os">(
		props.initialTab ?? "tasks",
	);
	const [draftGoal, setDraftGoal] = createSignal("");
	const [recurring, setRecurring] = createSignal(false);
	const [memKey, setMemKey] = createSignal("");
	const [memVal, setMemVal] = createSignal("");
	const [memCat, setMemCat] =
		createSignal<OsMemoryEntry["category"]>("preference");
	const pocketVoices = [...POCKET_VOICES];
	let fileInputEl: HTMLInputElement | undefined;
	let blueprintInputEl: HTMLInputElement | undefined;

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.preventDefault();
				props.onClose();
			}
		};
		window.addEventListener("keydown", onKey, true);
		onCleanup(() => {
			window.removeEventListener("keydown", onKey, true);
		});
	});

	const submitMemory = () => {
		const k = memKey().trim();
		const v = memVal().trim();
		if (!k || !v) return;
		props.onAddMemory(k, v, memCat());
		setMemKey("");
		setMemVal("");
	};

	const activeTasks = () =>
		props.tasks.filter((t) => t.status === "running" || t.status === "queued");
	const historyTasks = () =>
		props.tasks
			.filter((t) => t.status === "completed" || t.status === "failed")
			.slice(-10)
			.reverse();
	const activeIncidents = () =>
		props.incidents.filter(
			(i) => i.status !== "resolved" && i.status !== "suppressed",
		);
	const resolvedIncidents = () =>
		props.incidents.filter((i) => i.status === "resolved").slice(0, 8);
	const openErrorCount = () =>
		activeIncidents().filter((i) => i.severity === "error").length;

	const submitGoal = () => {
		const clean = draftGoal().trim();
		if (!clean) return;
		props.onAddGoal(clean, recurring());
		setDraftGoal("");
		setRecurring(false);
	};

	return (
		<div
			class="os-task-deck"
			role="dialog"
			aria-label="Observatory OS Task Scheduler and Live Intel"
		>
			<div class="os-task-deck__head">
				<div class="os-header-group">
					<Status.Badge
						level={props.busy ? "busy" : props.idleEnabled ? "ok" : "off"}
					>
						{props.busy
							? "OS WORKING"
							: props.idleEnabled
								? `IDLE MIND · ${props.idleCountdownSec}s`
								: "IDLE PAUSED"}
					</Status.Badge>
					<Control.Segmented
						aria-label="OS deck view"
						options={[
							{ value: "tasks", label: `Tasks (${activeTasks().length})` },
							{ value: "intel", label: `Intel (${props.intel.length})` },
							{
								value: "health",
								label:
									openErrorCount() > 0
										? `Health (!${openErrorCount()})`
										: `Health (${activeIncidents().length})`,
							},
							{ value: "os", label: `OS (${props.memories.length})` },
						]}
						value={tab()}
						onChange={setTab}
					/>
				</div>
				<Control.Button
					variant="ghost"
					onClick={() => props.onClose()}
					aria-label="Close OS task deck"
				>
					✕
				</Control.Button>
			</div>

			<div class="os-task-deck__body">
				<Show when={tab() === "health"}>
					<div class="os-deck-card">
						<div class="spatial-field__row">
							<Typography.Eyebrow>
								OS Kernel Self-Healing Watchdog
							</Typography.Eyebrow>
							<Control.Button
								pressed={props.autoHealEnabled}
								onClick={() => props.onToggleAutoHeal()}
							>
								<Status.Dot level={props.autoHealEnabled ? "ok" : "off"} />
								<span>
									{props.autoHealEnabled ? "Auto-Heal ON" : "Auto-Heal OFF"}
								</span>
							</Control.Button>
						</div>
						<Typography.Paragraph>
							Continuously audits HTTP pollers, Data Wrangler transforms, 3D
							cable wiring, Globe geo-mapping, and runtime faults. Active errors
							automatically dispatch closed-loop repair missions with dry-run
							transform testing and retry backoff.
						</Typography.Paragraph>
					</div>

					<div class="os-deck-section">
						<Typography.Eyebrow>
							Active Faults & Warnings ({activeIncidents().length})
						</Typography.Eyebrow>
						<Show
							when={activeIncidents().length > 0}
							fallback={
								<div class="os-deck-empty">
									<Status.Badge level="ok">All Systems Nominal</Status.Badge>
									<Typography.Paragraph>
										Zero active pipeline, topology, or runtime errors detected.
									</Typography.Paragraph>
								</div>
							}
						>
							<ul class="os-task-list">
								<For each={activeIncidents()}>
									{(inc) => (
										<li
											class="os-incident-row"
											data-severity={inc.severity}
											data-status={inc.status}
										>
											<div class="os-task-row__head">
												<Status.Dot
													level={
														inc.status === "healing"
															? "busy"
															: inc.severity === "error"
																? "crit"
																: "warn"
													}
												/>
												<span class="os-task-row__title">{inc.title}</span>
												<span class="os-task-row__tag">
													{inc.status === "healing"
														? "HEALING"
														: inc.severity.toUpperCase()}
												</span>
											</div>
											<p class="os-task-row__summary">{inc.message}</p>
											<p class="os-incident-row__hint">{inc.hint}</p>
											<div class="os-task-row__sub">
												<span>
													{inc.source.toUpperCase()}
													{inc.maxHealAttempts > 0
														? ` · Attempts ${inc.healAttempts}/${inc.maxHealAttempts}`
														: ""}
												</span>
												<span>{relativeAge(inc.firstSeenAt)}</span>
											</div>
											<div class="os-intel-card__actions">
												<Control.Button
													variant="primary"
													disabled={props.busy}
													onClick={() => props.onRepairIncident(inc)}
												>
													🔧 Diagnose & Fix
												</Control.Button>
												<Show
													when={
														inc.source === "runtime" && props.onDeployForgeFix
													}
												>
													<Control.Button
														onClick={() => props.onDeployForgeFix?.(inc)}
													>
														⚡ Forge Code Fix
													</Control.Button>
												</Show>
												<Show when={inc.nodeId}>
													{(nid) => (
														<Control.Button
															variant="ghost"
															onClick={() => props.onFocusNode(nid())}
														>
															◎ Focus Node
														</Control.Button>
													)}
												</Show>
												<Control.Button
													variant="ghost"
													onClick={() =>
														props.onDismissIncident(inc.fingerprint)
													}
												>
													Dismiss
												</Control.Button>
											</div>
										</li>
									)}
								</For>
							</ul>
						</Show>
					</div>

					<Show when={resolvedIncidents().length > 0}>
						<div class="os-deck-section">
							<Typography.Eyebrow>
								Recently Self-Healed ({resolvedIncidents().length})
							</Typography.Eyebrow>
							<ul class="os-task-list">
								<For each={resolvedIncidents()}>
									{(inc) => (
										<li class="os-task-row">
											<div class="os-task-row__head">
												<Status.Dot level="ok" />
												<span class="os-task-row__title">{inc.title}</span>
												<span class="os-task-row__tag">RESOLVED</span>
											</div>
											<div class="os-task-row__sub">
												<span>
													{inc.healAttempts > 0
														? `Healed in ${inc.healAttempts} attempt${inc.healAttempts === 1 ? "" : "s"}`
														: "Cleared"}
												</span>
												<span>
													{relativeAge(inc.resolvedAt ?? inc.lastSeenAt)}
												</span>
											</div>
										</li>
									)}
								</For>
							</ul>
						</div>
					</Show>

					{/* Forge Coding Missions, Hot-Mounted MCP Tools & Git Rollback Points */}
					<div class="os-deck-section">
						<Typography.Eyebrow>
							Forge Missions ({(props.codingMissions ?? []).length}) · Self-Built Tools ({(props.managedTools ?? []).length})
						</Typography.Eyebrow>
						<Show when={(props.codingMissions ?? []).length > 0}>
							<ul class="os-task-list">
								<For each={(props.codingMissions ?? []).slice(0, 6)}>
									{(m) => (
										<li class="os-task-row">
											<div class="os-task-row__head">
												<Status.Dot
													level={
														m.phase === "completed"
															? "ok"
															: m.phase === "failed" ||
																  m.phase === "rolled_back"
																? "crit"
																: "busy"
													}
												/>
												<span class="os-task-row__title">{m.title}</span>
												<span class="os-task-row__tag">
													{m.tier.toUpperCase()} · {m.phase.toUpperCase()}
												</span>
											</div>
											<Show when={m.summary || m.error}>
												<p class="os-task-row__summary">
													{m.error ?? m.summary}
												</p>
											</Show>
											<Show
												when={
													(m.phase === "coding" || m.phase === "verifying") &&
													props.onCancelCodingMission
												}
											>
												<div class="os-intel-card__actions">
													<Control.Button
														variant="ghost"
														onClick={() =>
															props.onCancelCodingMission?.(m.id)
														}
													>
														Cancel
													</Control.Button>
												</div>
											</Show>
										</li>
									)}
								</For>
							</ul>
						</Show>

						<Show when={(props.managedTools ?? []).length > 0}>
							<ul class="os-task-list">
								<For each={props.managedTools ?? []}>
									{(tool) => (
										<li class="os-task-row">
											<div class="os-task-row__head">
												<Status.Dot
													level={tool.status === "running" ? "ok" : "warn"}
												/>
												<span class="os-task-row__title">{tool.label}</span>
												<span class="os-task-row__tag">
													MCP :{tool.port}
												</span>
											</div>
											<div class="os-intel-card__actions">
												<Control.Button
													variant="ghost"
													onClick={() => props.onRestartMcpTool?.(tool.id)}
												>
													Restart
												</Control.Button>
												<Control.Button
													variant="ghost"
													onClick={() => props.onStopMcpTool?.(tool.id)}
												>
													Stop
												</Control.Button>
											</div>
										</li>
									)}
								</For>
							</ul>
						</Show>

						<Show when={(props.rollbackPoints ?? []).length > 0}>
							<ul class="os-task-list">
								<For each={(props.rollbackPoints ?? []).slice(0, 5)}>
									{(rp) => (
										<li class="os-task-row">
											<div class="os-task-row__head">
												<Status.Dot level="ok" />
												<span class="os-task-row__title">{rp.title}</span>
												<span class="os-task-row__tag">{rp.commitHash}</span>
											</div>
											<div class="os-intel-card__actions">
												<Control.Button
													variant="ghost"
													onClick={() => props.onRollbackGit?.(rp.ref)}
												>
													↩ Rollback
												</Control.Button>
											</div>
										</li>
									)}
								</For>
							</ul>
						</Show>
					</div>

					{/* Overnight Dream Mode & Visual Evolution Time-Lapse */}
					<div class="os-deck-card">
						<div class="spatial-field__row">
							<Typography.Eyebrow>
								☾ Overnight Dream Mode
							</Typography.Eyebrow>
							<Control.Button
								variant={props.dreamStatus?.config.enabled ? "primary" : "ghost"}
								onClick={() =>
									props.onUpdateDreamConfig?.({
										enabled: !props.dreamStatus?.config.enabled,
									})
								}
							>
								{props.dreamStatus?.config.enabled ? "☾ ON" : "☾ OFF"}
							</Control.Button>
						</div>
						<div class="choice-row">
							{[10, 18, 30].map((min) => (
								<Control.Button
									variant="ghost"
									pressed={props.dreamStatus?.config.intervalMinutes === min}
									onClick={() =>
										props.onUpdateDreamConfig?.({ intervalMinutes: min })
									}
								>
									{min}m
								</Control.Button>
							))}
							<Control.Button
								variant="ghost"
								pressed={Boolean(props.dreamStatus?.config.quietHoursVoice)}
								onClick={() =>
									props.onUpdateDreamConfig?.({
										quietHoursVoice: !props.dreamStatus?.config.quietHoursVoice,
									})
								}
							>
								{props.dreamStatus?.config.quietHoursVoice
									? "🔇 Quiet Sleep"
									: "🔊 Announce"}
							</Control.Button>
							<Control.Button onClick={() => props.onTriggerDreamNow?.()}>
								⚡ Dream Cycle Now
							</Control.Button>
							<Show when={(props.dreamJournal ?? []).length > 0 && props.onPlayMorningReel}>
								<Control.Button onClick={() => props.onPlayMorningReel?.()}>
									▶ Morning Reel
								</Control.Button>
							</Show>
						</div>
						<Show when={(props.dreamJournal ?? []).length > 0}>
							<ul class="os-task-list">
								<For each={(props.dreamJournal ?? []).slice().reverse().slice(0, 8)}>
									{(j) => (
										<li class="os-task-row">
											<div class="os-task-row__head">
												<Status.Dot
													level={
														j.status === "promoted"
															? "ok"
															: j.status === "rolled_back"
																? "crit"
																: "warn"
													}
												/>
												<span class="os-task-row__title">{j.title}</span>
												<span class="os-task-row__tag">
													{j.cycleType.toUpperCase()} · {j.status.toUpperCase()}
												</span>
											</div>
											<div class="os-task-row__sub">
												<span>
													{typeof j.visualScore === "number"
														? `👁 ${j.visualScore}/10`
														: "Vision N/A"}
												</span>
												<Show when={j.rollbackTag}>
													<button
														type="button"
														class="iso-speech-bubble__btn"
														onClick={() =>
															props.onRollbackGit?.(j.rollbackTag)
														}
													>
														↩ Rollback
													</button>
												</Show>
											</div>
											<Show when={j.snapshotFile && props.dreamSnapshotUrl}>
												<img
													src={props.dreamSnapshotUrl!(j.snapshotFile!)}
													alt={j.title}
													style={{
														width: "100%",
														"border-radius": "6px",
														"margin-top": "6px",
														border: "1px solid rgba(255,255,255,0.12)",
													}}
												/>
											</Show>
										</li>
									)}
								</For>
							</ul>
						</Show>
					</div>
				</Show>

				<Show when={tab() === "intel"}>
					<div class="os-deck-section">
						<div class="spatial-field__row">
							<Typography.Eyebrow>
								Live Information Stream ({props.intel.length})
							</Typography.Eyebrow>
							<Control.Button
								variant="ghost"
								onClick={() => props.onRunIdleNow()}
								disabled={props.busy}
							>
								⚡ Scan Now
							</Control.Button>
						</div>
						<Show
							when={props.intel.length > 0}
							fallback={
								<div class="os-deck-empty">
									<Typography.Paragraph>
										No intel briefings collected yet. Click{" "}
										<strong>⚡ Scan Now</strong> or leave Idle Mind enabled to
										let your local AI continuously source live world news,
										weather, markets, tech developments, and seismic updates.
									</Typography.Paragraph>
								</div>
							}
						>
							<div class="os-intel-list">
								<For each={props.intel}>
									{(item) => (
										<article class="os-intel-card">
											<div class="os-intel-card__meta">
												<span
													class={`os-intel-cat os-intel-cat--${item.category}`}
												>
													{formatCategoryBadge(item.category)}
												</span>
												<span class="os-intel-source">{item.source}</span>
												<span class="os-intel-age">
													{relativeAge(item.timestamp)}
												</span>
											</div>
											<h4 class="os-intel-card__title">{item.title}</h4>
											<Show when={item.summary}>
												<p class="os-intel-card__summary">{item.summary}</p>
											</Show>
											<div class="os-intel-card__actions">
												<Show
													when={
														item.lat !== undefined && item.lng !== undefined
													}
												>
													<Control.Button
														variant="ghost"
														onClick={() => props.onFocusIntel(item)}
													>
														🌍 Globe
													</Control.Button>
												</Show>
												<Control.Button
													variant="ghost"
													onClick={() =>
														props.onReplaySpeech(
															`${item.title}. ${item.summary}`,
														)
													}
												>
													🔊 Read
												</Control.Button>
												<Control.Button
													onClick={() => props.onInvestigateIntel(item)}
												>
													→ Assign Goal
												</Control.Button>
											</div>
										</article>
									)}
								</For>
							</div>
						</Show>
					</div>
				</Show>

				<Show when={tab() === "os"}>
					{/* Persistent Long-Term OS Memory Bank */}
					<div class="os-deck-card">
						<div class="spatial-field__row">
							<Typography.Eyebrow>
								OS Long-Term Memory ({props.memories.length})
							</Typography.Eyebrow>
							<Typography.Mono>Shared with all agents</Typography.Mono>
						</div>
						<Typography.Paragraph>
							Agents automatically remember operator preferences, active
							watches, and findings via <code>os_remember</code> /{" "}
							<code>os_recall</code> across sessions.
						</Typography.Paragraph>
						<form
							class="os-memory-form"
							onSubmit={(e) => {
								e.preventDefault();
								submitMemory();
							}}
						>
							<Control.Input
								value={memKey()}
								onInput={setMemKey}
								placeholder="Key (e.g. home_city)"
								aria-label="Memory key"
							/>
							<Control.Input
								value={memVal()}
								onInput={setMemVal}
								placeholder="Value (e.g. Tokyo, watch aviation)"
								aria-label="Memory value"
							/>
							<div class="os-deck-controls-row">
								<select
									class="spatial-select"
									value={memCat()}
									onChange={(e) =>
										setMemCat(
											e.currentTarget.value as OsMemoryEntry["category"],
										)
									}
									aria-label="Memory category"
								>
									<option value="preference">Preference</option>
									<option value="watch">Watch</option>
									<option value="fact">Fact</option>
									<option value="finding">Finding</option>
								</select>
								<Control.Button
									variant="primary"
									disabled={!memKey().trim() || !memVal().trim()}
									onClick={submitMemory}
								>
									+ Remember
								</Control.Button>
							</div>
						</form>
						<Show when={props.memories.length > 0}>
							<ul class="os-memory-list">
								<For each={props.memories}>
									{(m) => (
										<li class="os-memory-row">
											<div class="os-task-row__head">
												<span class="os-task-row__tag">
													{m.category.toUpperCase()}
												</span>
												<span class="os-task-row__title">{m.key}</span>
												<button
													type="button"
													class="iso-speech-bubble__btn"
													onClick={() => props.onDeleteMemory(m.id)}
													aria-label={`Forget ${m.key}`}
												>
													✕
												</button>
											</div>
											<p class="os-task-row__summary">{m.value}</p>
										</li>
									)}
								</For>
							</ul>
						</Show>
					</div>

					{/* Spatial Soundscape & Voice / Local Neural TTS */}
					<div class="os-deck-card">
						<div class="spatial-field__row">
							<Typography.Eyebrow>Audio, Voice & Neural TTS</Typography.Eyebrow>
							<Control.Button
								pressed={props.sfxEnabled}
								onClick={() => props.onToggleSfx()}
							>
								{props.sfxEnabled ? "♪ Spatial SFX: ON" : "♪ SFX: OFF"}
							</Control.Button>
						</div>

						<div class="os-voice-grid">
							<label class="spatial-field">
								<span>Kyutai Pocket TTS Voice (15 Local CPU Voices)</span>
								<div class="choice-row">
									<select
										class="spatial-select"
										value={props.voiceSettings.voiceName ?? ""}
										onChange={(e) =>
											props.onUpdateVoiceSettings({
												voiceName: e.currentTarget.value || undefined,
											})
										}
									>
										<option value="">Auto Per-Agent (Master: Alba)</option>
										<For each={pocketVoices}>
											{(v) => (
												<option value={v}>
													{v.charAt(0).toUpperCase() + v.slice(1)}
												</option>
											)}
										</For>
									</select>
									<Control.Button
										variant="ghost"
										onClick={() =>
											props.onPreviewVoice?.(
												props.voiceSettings.voiceName || "alba",
											)
										}
										title="Play a short voice preview from local Kyutai Pocket TTS"
									>
										🔊 Preview
									</Control.Button>
								</div>
							</label>

							<div class="spatial-field">
								<span>Pipecat Full-Duplex Controls</span>
								<div class="choice-row">
									<Control.Button
										variant="ghost"
										pressed={props.voiceSettings.voiceToolsEnabled !== false}
										onClick={() =>
											props.onUpdateVoiceSettings({
												voiceToolsEnabled:
													props.voiceSettings.voiceToolsEnabled === false,
											})
										}
										title="Allow native OpenAI tool calling during live voice sessions"
									>
										{props.voiceSettings.voiceToolsEnabled !== false
											? "🛠 Voice Tools: ON"
											: "🛠 Voice Tools: OFF"}
									</Control.Button>
									<Control.Button
										variant="ghost"
										pressed={props.voiceSettings.voiceThinking === true}
										onClick={() =>
											props.onUpdateVoiceSettings({
												voiceThinking: !props.voiceSettings.voiceThinking,
											})
										}
										title="Allow reasoning models to think silently before speaking"
									>
										{props.voiceSettings.voiceThinking
											? "💭 Thinking: ON"
											: "💭 Thinking: OFF"}
									</Control.Button>
								</div>
							</div>

							<div class="spatial-field">
								<span>Speech Rate</span>
								<div class="choice-row">
									{[0.92, 1.04, 1.18].map((r) => (
										<Control.Button
											variant="ghost"
											pressed={Math.abs(props.voiceSettings.rate - r) < 0.03}
											onClick={() => props.onUpdateVoiceSettings({ rate: r })}
										>
											{r}×
										</Control.Button>
									))}
									<Control.Button
										variant="ghost"
										onClick={() =>
											props.onReplaySpeech(
												"Observatory Spatial OS online. All local agent channels nominal.",
											)
										}
									>
										🔊 Test
									</Control.Button>
								</div>
							</div>

							<div class="spatial-field">
								<span>Optional Local Neural TTS (/v1/audio/speech)</span>
								<Control.Input
									value={props.voiceSettings.ttsEndpoint ?? ""}
									onInput={(v) =>
										props.onUpdateVoiceSettings({
											ttsEndpoint: v.trim() || undefined,
										})
									}
									placeholder="http://localhost:8880/v1 (Kokoro / Speaches / OpenAI)"
									aria-label="OpenAI-compatible TTS endpoint"
								/>
							</div>

							<Show when={props.voiceSettings.ttsEndpoint}>
								<div class="os-snapshot-row">
									<Control.Input
										value={props.voiceSettings.ttsModel ?? ""}
										onInput={(v) =>
											props.onUpdateVoiceSettings({
												ttsModel: v.trim() || undefined,
											})
										}
										placeholder="Model (kokoro)"
										aria-label="Neural TTS model"
									/>
									<Control.Input
										value={props.voiceSettings.ttsVoice ?? ""}
										onInput={(v) =>
											props.onUpdateVoiceSettings({
												ttsVoice: v.trim() || undefined,
											})
										}
										placeholder="Voice (af_heart)"
										aria-label="Neural TTS voice"
									/>
								</div>
							</Show>
						</div>
					</div>

					{/* Persistent Workspace Snapshots */}
					<div class="os-deck-card">
						<div class="spatial-field__row">
							<Typography.Eyebrow>Workspace Snapshots</Typography.Eyebrow>
							<Typography.Mono>
								{props.lastSavedAt
									? `Auto-saved ${relativeAge(props.lastSavedAt)}`
									: "Auto-save ready"}
							</Typography.Mono>
						</div>
						<Typography.Paragraph>
							Your 3D node topology, cables, memories, and intel auto-save to
							browser storage. Export or restore portable JSON snapshots
							anytime.
						</Typography.Paragraph>
						<div class="os-snapshot-row">
							<Control.Button onClick={() => props.onExportWorkspace()}>
								⬇ Export .json
							</Control.Button>
							<Control.Button onClick={() => fileInputEl?.click()}>
								⬆ Import .json
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => props.onExportBlueprint()}
							>
								⬇ Export Pipeline
							</Control.Button>
							<Control.Button
								variant="ghost"
								onClick={() => blueprintInputEl?.click()}
							>
								⬆ Merge Pipeline
							</Control.Button>
							<input
								ref={blueprintInputEl}
								type="file"
								accept="application/json,.json"
								style={{ display: "none" }}
								onChange={(e) => {
									const file = e.currentTarget.files?.[0];
									if (!file) return;
									void file.text().then((txt) => {
										props.onImportBlueprint(txt);
									});
									e.currentTarget.value = "";
								}}
							/>
							<input
								ref={fileInputEl}
								type="file"
								accept="application/json,.json"
								style={{ display: "none" }}
								onChange={(e) => {
									const file = e.currentTarget.files?.[0];
									if (!file) return;
									void file.text().then((txt) => {
										props.onImportWorkspace(txt);
									});
									e.currentTarget.value = "";
								}}
							/>
						</div>
						<Typography.Eyebrow>Quick Generic Blueprints</Typography.Eyebrow>
						<div class="os-snapshot-row">
							<For each={GENERIC_BLUEPRINTS}>
								{(bp) => (
									<Control.Button
										variant="ghost"
										title={bp.description}
										onClick={() => props.onApplyBlueprintPattern(bp.id)}
									>
										+ {bp.name}
									</Control.Button>
								)}
							</For>
						</div>
					</div>
				</Show>

				<Show when={tab() === "tasks"}>
					{/* Autonomous Idle Mind Controls */}
					<div class="os-deck-card">
						<div class="spatial-field__row">
							<Typography.Eyebrow>
								Autonomous Idle Mind (Local AI)
							</Typography.Eyebrow>
							<Control.Button
								pressed={props.idleEnabled}
								onClick={() => props.onToggleIdle()}
							>
								{props.idleEnabled ? "✦ Idle: ON" : "Idle: OFF"}
							</Control.Button>
						</div>
						<Typography.Paragraph>
							When no user goals are active, Observatory OS · Master Core
							autonomously explores the web via DuckDuckGo, probes real public
							APIs/feeds, and delegates 3D pipeline builds (HTTP Poller → Data
							Wrangler → Dataset Store → 3D Holo Display &amp; World Globe) to
							Biscuit · Graph Builder.
						</Typography.Paragraph>
						<div class="os-deck-controls-row">
							<div class="choice-row">
								{[25, 45, 90].map((sec) => (
									<Control.Button
										variant="ghost"
										pressed={props.idleIntervalSec === sec}
										onClick={() => props.onChangeIdleInterval(sec)}
									>
										{sec}s
									</Control.Button>
								))}
							</div>
							<Control.Button
								variant="ghost"
								pressed={props.announceIdle}
								onClick={() => props.onToggleAnnounceIdle()}
								title="Speak autonomous idle briefings aloud"
							>
								{props.announceIdle ? "🔊 Speak Idle" : "🔇 Quiet Idle"}
							</Control.Button>
							<Control.Button
								variant="primary"
								onClick={() => props.onRunIdleNow()}
								disabled={props.busy}
							>
								⚡ Run Idle Now
							</Control.Button>
						</div>
					</div>

					{/* Queue a New User Goal */}
					<form
						class="os-deck-goal-form"
						onSubmit={(e) => {
							e.preventDefault();
							submitGoal();
						}}
					>
						<Control.Input
							value={draftGoal()}
							onInput={setDraftGoal}
							placeholder="Queue a goal (preempts idle autonomy)…"
							aria-label="New OS goal"
						/>
						<Control.Button
							variant="ghost"
							pressed={recurring()}
							onClick={() => setRecurring((v) => !v)}
							title="Keep re-running this goal periodically as an ongoing watch"
						>
							↻
						</Control.Button>
						<Control.Button
							variant="primary"
							disabled={!draftGoal().trim()}
							onClick={submitGoal}
						>
							Queue
						</Control.Button>
					</form>

					{/* Active & Queued Priority Tasks */}
					<div class="os-deck-section">
						<Typography.Eyebrow>
							Active & Queued ({activeTasks().length})
						</Typography.Eyebrow>
						<Show
							when={activeTasks().length > 0}
							fallback={
								<Typography.Mono>
									No open user goals — OS is in Idle Mind standby.
								</Typography.Mono>
							}
						>
							<ul class="os-task-list">
								<For each={activeTasks()}>
									{(t) => (
										<li class="os-task-row" data-status={t.status}>
											<div class="os-task-row__head">
												<Status.Dot
													level={t.status === "running" ? "busy" : "warn"}
												/>
												<span class="os-task-row__title">{t.title}</span>
												<span class="os-task-row__tag">
													{t.kind === "user_goal" ? "GOAL" : "IDLE"}
													{t.recurring ? " ↻" : ""}
												</span>
												<Show when={t.status === "queued"}>
													<button
														type="button"
														class="iso-speech-bubble__btn"
														onClick={() => props.onRemoveTask(t.id)}
														aria-label="Remove queued task"
													>
														✕
													</button>
												</Show>
											</div>
											<div class="os-task-row__sub">
												<span>{t.assignedAgentLabel}</span>
												<span>{t.status.toUpperCase()}</span>
											</div>
										</li>
									)}
								</For>
							</ul>
						</Show>
					</div>

					{/* Completed OS Task Log */}
					<Show when={historyTasks().length > 0}>
						<div class="os-deck-section">
							<div class="spatial-field__row">
								<Typography.Eyebrow>
									Recent Activity ({historyTasks().length})
								</Typography.Eyebrow>
								<Control.Button
									variant="ghost"
									onClick={() => props.onClearCompleted()}
								>
									Clear
								</Control.Button>
							</div>
							<ul class="os-task-list">
								<For each={historyTasks()}>
									{(t) => (
										<li class="os-task-row" data-status={t.status}>
											<div class="os-task-row__head">
												<Status.Dot
													level={t.status === "failed" ? "crit" : "ok"}
												/>
												<span class="os-task-row__title">{t.title}</span>
												<Show when={(t.replayEvents?.length ?? 0) > 0 && props.onReplayMission}>
													<button
														type="button"
														class="iso-speech-bubble__btn"
														onClick={() => props.onReplayMission?.(t)}
														title="Replay mission beams & cable pulses at 2x speed"
													>
														▶ Replay
													</button>
												</Show>
												<Show when={t.summary}>
													<button
														type="button"
														class="iso-speech-bubble__btn"
														onClick={() =>
															props.onReplaySpeech(t.summary ?? "")
														}
														title="Speak briefing aloud"
													>
														🔊
													</button>
												</Show>
											</div>
											<Show when={t.summary}>
												<p class="os-task-row__summary">{t.summary}</p>
											</Show>
										</li>
									)}
								</For>
							</ul>
						</div>
					</Show>
				</Show>
			</div>
		</div>
	);
};
