import { createEffect, createSignal, For, Show } from "solid-js";
import { Control } from "./control";
import { Status } from "./status";

const CINEMA_SCENARIOS = [
	{
		chip: "✦ Discover & Build News Pipeline",
		prompt:
			"Use ext_web_search on DuckDuckGo and ext_browse_page to find a live public world/tech RSS or JSON feed, probe it with ext_http_fetch to inspect its schema, then build a generic 3D pipeline (http-source -> data-transform -> intel-reader-display) and wire it up so headlines stream live in 3D space.",
	},
	{
		chip: "✦ Track Robotics & AI Companies",
		prompt:
			"I want to collect live information about robotics and AI companies. Use ext_web_search and ext_http_fetch to discover a real free public API (such as Hacker News Algolia, Wikipedia API, GitHub API, or RSS feeds), then construct an http-source -> data-transform -> data-store -> intel-reader-display pipeline on the 3D board.",
	},
	{
		chip: "✦ Global Quakes → 3D Globe",
		prompt:
			"Probe the live USGS GeoJSON earthquake feed via ext_http_fetch to verify its schema, then spawn an http-source -> data-transform (extractPath='features', mapping title, summary, lat, lng) -> intel-reader-display AND wire data-transform output 1 (Geo Points) to the 3D World Globe.",
	},
	{
		chip: "✦ Open-Source LLM Releases",
		prompt:
			"Find a live public JSON or Atom feed for trending local LLM / AI GitHub repositories using ext_web_search + ext_http_fetch, then build an http-source -> data-transform -> intel-reader-display pipeline on the 3D board to track releases continuously.",
	},
];

interface CommandBarProps {
	focusSeq: number;
	governanceMode: "autonomous" | "approval";
	allowDemoFallback: boolean;
	liveModelOnline: boolean;
	activeModelShort: string;
	activeModelFull: string;
	// Voice & conversation controls
	voiceSupported: boolean;
	/** "device" = Mac AudioWorklet / Web Speech mic, "glasses" = Even G2 mic. */
	micSource: "device" | "glasses";
	sidecarMode?: "disconnected" | "loading" | "duplex_cascade" | "standby" | "error";
	listening: boolean;
	speaking: boolean;
	voiceReplyEnabled: boolean;
	conversationMode: boolean;
	micLevel: number;
	interimTranscript: string;
	// OS Task Scheduler & Idle status
	busy: boolean;
	activeTaskTitle?: string;
	queuedCount: number;
	intelCount: number;
	idleEnabled: boolean;
	idleCountdownSec: number;
	onToggleMic: () => void;
	onToggleMicSource: () => void;
	onToggleVoiceReply: () => void;
	onToggleConversation: () => void;
	onStopSpeaking: () => void;
	onOpenTaskDeck: () => void;
	onConveneCouncil?: () => void;
	onTidyBoard?: () => void;
	onToggleGovernance: () => void;
	onToggleDemoFallback: () => void;
	onConfigureModel: () => void;
	onSubmitGoal: (prompt: string, fromVoice?: boolean) => void;
}

/**
 * Always-ready, non-blocking Bottom Cinematic Voice & Text Comms Dock.
 * Keeps 100% of the 3D world open and unobstructed—supports direct typing,
 * tap-to-speak, hands-free back-and-forth conversation, and live OS task status.
 */
export const CommandBar = (props: CommandBarProps) => {
	const [input, setInput] = createSignal("");
	const [drawerOpen, setDrawerOpen] = createSignal(false);
	let inputEl: HTMLInputElement | undefined;

	createEffect(() => {
		if (props.focusSeq > 0) {
			inputEl?.focus();
			inputEl?.select();
		}
	});

	const dispatch = (text: string) => {
		const clean = text.trim();
		if (!clean) return;
		setInput("");
		setDrawerOpen(false);
		inputEl?.blur();
		props.onSubmitGoal(clean, false);
	};

	return (
		<section
			class="comms-dock"
			aria-label="Observatory Voice and Text Comms Dock"
		>
			{/* Expandable Quick Scenarios & Model Controls Tray (only when user clicks ✦) */}
			<Show when={drawerOpen()}>
				<div class="comms-dock__tray">
					<div class="comms-dock__tray-head">
						<button
							type="button"
							class="cinema-model-pill"
							title={`${props.activeModelFull} — click to configure model`}
							onClick={() => {
								setDrawerOpen(false);
								props.onConfigureModel();
							}}
						>
							<Status.Dot level={props.liveModelOnline ? "ok" : "warn"} />
							<span class="cinema-model-pill__name">
								{props.liveModelOnline ? "LIVE" : "OFFLINE"} ·{" "}
								{props.activeModelShort}
							</span>
							<span class="cinema-model-pill__gear" aria-hidden="true">
								⚙
							</span>
						</button>
						<div class="cinema-console__toggles">
							<Control.Button
								variant="ghost"
								pressed={props.conversationMode}
								onClick={() => props.onToggleConversation()}
								title="Hands-free continuous voice conversation with Observatory OS · Master Core"
							>
								{props.conversationMode ? "🗣 Hands-Free: ON" : "🗣 Hands-Free"}
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={props.allowDemoFallback}
								onClick={() => props.onToggleDemoFallback()}
							>
								{props.allowDemoFallback ? "Demo: ON" : "Strict Live"}
							</Control.Button>
							<Control.Button
								variant="ghost"
								pressed={props.governanceMode === "approval"}
								onClick={() => props.onToggleGovernance()}
							>
								{props.governanceMode === "approval" ? "Blueprint" : "Auto"}
							</Control.Button>
						</div>
					</div>
					<div class="cinema-console__chips">
						<For each={CINEMA_SCENARIOS}>
							{(s) => (
								<button
									type="button"
									class="cinema-chip"
									onClick={() => dispatch(s.prompt)}
									title={s.prompt}
								>
									{s.chip}
								</button>
							)}
						</For>
					</div>
				</div>
			</Show>

			{/* Compact 1-Row Cinematic Comms Bar */}
			<div class="comms-dock__bar" data-listening={props.listening}>
				{/* Mic Source: device Web Speech vs Even G2 glasses mic (relay STT) */}
				<button
					type="button"
					class="comms-icon-btn"
					data-active={props.micSource === "glasses"}
					onClick={() => props.onToggleMicSource()}
					title={
						props.micSource === "glasses"
							? "Voice input: GLASSES MIC — Even G2 mic streamed to the relay and transcribed there. Click to switch to the device mic"
							: "Voice input: DEVICE MIC — Web Speech API on this machine. Click to switch to the Even G2 glasses mic"
					}
					aria-label="Toggle voice input source between device mic and glasses mic"
				>
					{props.micSource === "glasses" ? "🕶" : "🎙"}
				</button>

				{/* Microphone / Voice Trigger */}
				<button
					type="button"
					class="comms-mic-btn"
					data-active={props.listening}
					data-conv={props.conversationMode}
					disabled={
						props.micSource === "device" &&
						!props.voiceSupported &&
						props.sidecarMode !== "duplex_cascade" &&
						props.sidecarMode !== "standby" &&
						props.sidecarMode !== "loading"
					}
					style={{
						"--mic-level": String(props.micLevel),
					}}
					onClick={() => props.onToggleMic()}
					title={
						props.micSource === "glasses"
							? props.listening
								? "Glasses mic streaming → Observatory Voice Engine… click to stop (hotkey: V)"
								: "Stream Even G2 glasses mic → local collaborative voice (hotkey: V)"
							: props.sidecarMode === "duplex_cascade"
								? props.listening
									? "Pipecat full-duplex voice (faster-whisper + Pocket TTS + tools) active — click to stop (hotkey: V)"
									: "Start Pipecat full-duplex voice conversation with native tool calling (hotkey: V)"
								: props.voiceSupported
									? props.listening
										? "Listening… click to stop (hotkey: V)"
										: "Speak a goal or talk to the Master OS (hotkey: V)"
									: "Speech recognition unavailable in this browser"
					}
					aria-label={
						props.listening ? "Stop voice listening" : "Start voice input"
					}
				>
					<span class="comms-mic-btn__ring" aria-hidden="true" />
					<span>{props.listening ? "●" : props.micSource === "glasses" ? "🕶" : "🎙"}</span>
				</button>

				{/* Live Interim Voice Transcript OR Text Input */}
				<form
					class="comms-dock__form"
					onSubmit={(e) => {
						e.preventDefault();
						dispatch(input());
					}}
				>
					<input
						ref={inputEl}
						type="text"
						class="comms-dock__input"
						value={props.listening ? props.interimTranscript : input()}
						onInput={(e) => {
							if (!props.listening) setInput(e.currentTarget.value);
						}}
						placeholder={
							props.listening
								? "Listening… speak naturally to the OS"
								: props.busy && props.activeTaskTitle
									? `Working: ${props.activeTaskTitle} — type or press V to queue goal…`
									: "Speak (V) or type a goal (⌘K) for the OS…"
						}
						aria-label="Direct Observatory OS by text or voice"
					/>
					<Show when={input().trim().length > 0}>
						<Control.Button variant="primary" onClick={() => dispatch(input())}>
							↵
						</Control.Button>
					</Show>
				</form>

				{/* Voice Reply / Barge-in Stop */}
				<Show
					when={props.speaking}
					fallback={
						<button
							type="button"
							class="comms-icon-btn"
							data-active={props.voiceReplyEnabled}
							onClick={() => props.onToggleVoiceReply()}
							title={
								props.voiceReplyEnabled
									? "Voice Reply ON — Master OS & Pocket TTS sub-agents speak aloud"
									: "Voice Reply Muted — click to enable spoken responses"
							}
							aria-label="Toggle spoken voice replies"
						>
							{props.voiceReplyEnabled ? "🔊" : "🔇"}
						</button>
					}
				>
					<button
						type="button"
						class="comms-icon-btn comms-icon-btn--speaking"
						onClick={() => props.onStopSpeaking()}
						title="Interrupt active speech"
						aria-label="Stop speaking"
					>
						⏹
					</button>
				</Show>

				<Show when={props.onConveneCouncil}>
					<button
						type="button"
						class="comms-icon-btn"
						onClick={() => props.onConveneCouncil?.()}
						title="Convene Spatial Council (Biscuit · Warden · Pathfinder)"
						aria-label="Convene Spatial Council"
					>
						⚖
					</button>
				</Show>

				<Show when={props.onTidyBoard}>
					<button
						type="button"
						class="comms-icon-btn"
						onClick={() => props.onTidyBoard?.()}
						title="Auto-Layout / Tidy Board"
						aria-label="Tidy Board"
					>
						⊞
					</button>
				</Show>

				{/* Quick Scenarios / Conversation Mode Toggle */}
				<button
					type="button"
					class="comms-icon-btn"
					data-active={drawerOpen()}
					onClick={() => setDrawerOpen((v) => !v)}
					title="Quick scenarios, hands-free conversation & model settings"
					aria-label="Toggle quick scenarios tray"
				>
					✦
				</button>

				{/* Live OS Task Queue / Idle Mind Pill */}
				<button
					type="button"
					class="comms-status-pill"
					data-busy={props.busy}
					onClick={() => props.onOpenTaskDeck()}
					title="Open OS Task Scheduler & Live World Intel (hotkey: T)"
				>
					<Status.Dot
						level={props.busy ? "busy" : props.idleEnabled ? "ok" : "off"}
					/>
					<span>
						{props.busy
							? props.queuedCount > 0
								? `Running · +${props.queuedCount}`
								: "Running"
							: props.idleEnabled
								? `Idle ${props.idleCountdownSec}s`
								: "Idle Off"}
					</span>
					<Show when={props.intelCount > 0}>
						<span class="comms-status-pill__intel">
							· {props.intelCount} intel
						</span>
					</Show>
				</button>
			</div>
		</section>
	);
};
