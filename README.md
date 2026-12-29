<div align="center">

![Observatory logo](logo.jpeg)

# Observatory — 3D Spatial Agentic OS

**The 3D node graph *is* the operating system.**

*Talk to a living holographic AI core floating above an infinite, self-healing, self-evolving 3D tabletop of live data pipelines, falsifiable I&W forecasting orreries, glass displays, hot-pluggable MCP tools, autonomous robot agents, and wearable smart glasses — running 100% locally on Apple Silicon.*

`100% Local` · `Apple Silicon` · `SolidJS + Three.js` · `Pipecat CPU Voice` · `Even Realities G2` · `Self-Evolving`

[Quick Start](#quick-start) · [What's New](#whats-new) · [Feature Tour](#feature-showcase) · [Try Saying This](#try-saying-this) · [Docs](#documentation-index)

</div>

![Observatory 3D Spatial Agentic OS showing the floating Master Core point-cloud head above the isometric node graph with vLLM, Biscuit, Warden, and the 3D World Globe](docs/screenshots/Observatory-—-Agentic-OS-12-21-2026_08_08_AM.png)

---

## Why Observatory Feels Like Science Fiction You Can Actually Run

Flat chat boxes flatten complex work. **Observatory gives your AI a physical room.**

- **One living 3D world, zero persistent sidebars:** Models, live SSE streams, diff watchers, approval gates, glass displays, voice sinks, sandboxed app portals, MCP servers, and autonomous robots sit physically on an auto-expanding isometric deck wired by PCB-routed glowing conduits.
- **100% local, zero GPU contention:** Built around local OpenAI-compatible LLM servers (**MTPLX running Qwen 4 35B-A3B**, Ollama, LM Studio, or vLLM), a **CPU-only Python Pipecat voice engine** (`faster-whisper` INT8 + Silero VAD + Smart Turn v3.2 + 15-voice **Kyutai Pocket TTS** so the GPU stays 100% free for your LLM), and an external Node autonomous coding daemon.
- **Autonomous Indications & Warnings (I&W) / Superforecasting Engine:** Idle Mind runs a disciplined 5-step intelligence cycle anchored to **falsifiable, Time-Weighted Brier-scored hypotheses** — complete with deterministic zero-LLM sensor tripwires & auto-resolution oracles, regularized empirical domain shrinkage, blind Satopää council pooling, syndicated echo detection, a **3D Probability Orrery**, a **Pilot vs. Observatory vs. Market** duel, and closed-loop overnight MCP sensor forging.
- **Talk naturally — don't micromanage:** Speak via your **Mac mic** or **Even Realities G2 glasses** to **Master Core**, who chats naturally, runs native RTVI OS tools, asks 20-second spoken pre-mortems on surging forecasts, convenes **Spatial Councils**, delegates graph building to **Biscuit**, and dispatches coding missions to **Forge**.
- **Closed-loop autonomy & overnight self-evolution:** Pipelines heal themselves. **Forge** builds standalone apps, hot-mounts live MCP tools onto the board, and upgrades Observatory inside isolated `git worktree` sandboxes guarded by **macOS Seatbelt**, a **Pre-Stage + Staged Immutable Kernel Guard**, a **Qwen 4 Multimodal Vision Gate**, and a **15-second Canary Watchdog** with automatic rollback.

---

## What's New

| Area | Highlights |
| --- | --- |
| **Autonomous I&W / Superforecasting Engine** | Falsifiable `ForecastHypothesis` schema (`src/lib/forecast-engine.ts`) with **Time-Weighted (Integral) Brier Scoring**, **regularized 1D Brier-minimizing domain shrinkage**, conservative log-odds update caps, **syndicated echo & `sourceClusterId` deduplication**, **blind Spatial Council pooling** (Satopää extremization + per-agent Brier leaderboard), **Pilot vs. Observatory vs. Market** duel, **deterministic zero-LLM sensor tripwires & auto-resolution oracles**, cross-hypothesis causal web, interactive **Forecast Ledger App Portal**, and a 5-step Idle Intelligence Cycle (`self_heal` → `resolve_grade` → `hunt_blind_spots` → `warden_red_team` → `scan_anomalies`). |
| **22 Crash-Isolated 3D Plugins** | Auto-discovered scene layers inside `src/lib/extensions/plugins/`: **3D Probability Orrery (`epistemic-tension.ts`)** (horizon rings drifting inward as `resolvesAt` nears, `baseRate` wireframe shells + tethers, gold market ticks, tabletop-to-crystal evidence filaments, causal belief arcs, hollow unknown pedestals), **Holodeck Counterfactual Timelines**, **Memory Sky** (with emerald/amber **Calibration Stars**), **Idea Shards**, **Temporal Memory Patina**, **Glass Cathedral Dome**, **Circadian Lighting & 2 AM Dream Lamp**, **Hero Microworlds**, **Living Voice Ribbon**, **Warden Hex-Shield**, **Ghost Rehearsal**, **Approval Gate Beacons**, **Council Arcs**, **Forge Drydock Irises**, **Artifact Holo-Monoliths**, **Data Baton & Morning Reel**, **Ballistic Pin Arc**, **4D Time Machine Diff**, **Module Shells**, **Deep-Work Eclipse**, **Floor Sectors**, and **G2 Reticle**. |
| **CPU-Only Pipecat Voice Stack** | Rebuilt on **Pipecat `1.12.0`** over RTVI protobuf WebSockets with **CPU `faster-whisper base.en` INT8**, **Silero VAD + Smart Turn v3.2**, 15-voice **Kyutai Pocket TTS 24 kHz** (thread-serialized `_synth_lock`), KV-cache-preserving briefing injection (`pipeline.py`), 20 Hz AEC priming, `VoiceCommandGate` (`yes`/`no`/`stop` releasing `ApprovalGate` packets), and 25+ native OS tools including `os_forecast_ledger` (`log_pilot_estimate`, `log_premortem`, `holodeck`, `open_portal`). |
| **Pipeline Engine 2.0 & Worker Isolation** | Composable primitives (`http-source`, bounded `res.body.getReader()` `stream-source`, Web Worker-isolated `data-transform`, `diff-watcher`, `merge-join`, `condition-router`, `approval-gate`, `llm-transform`, `file-watcher`, `data-store`, `app-portal`, `module-group`, `intel-reader-display`, `audio-output`, `http-sink`, `world-globe`), **Wiretap Drawer**, **Drop-to-Spawn**, and **Tidy Board**. |
| **Hardened Security & Sandboxing** | **Warden Egress Firewall** (`src/server/warden-policy.ts`) with RFC1918/metadata/IPv6-ULA blocking (allowing `fda.gov`/`fdic.gov`), strict **AES-256-GCM Secrets Vault** (`vault://` never leaks arbitrary host env vars), **macOS Seatbelt** sandboxing in `coding-sidecar` (denying `.env*`, `.vault.key`, `~/.ssh`, `~/.aws`, `~/.kube`, `~/.gnupg`), `execFile("git", ...)` safe-ref rollbacks, single-use SSE ticket auth (`OBSERVATORY_SIDECAR_TOKEN`), `OBSERVATORY_GRAVITY_ROOTS` filesystem containment, and optional `OBSERVATORY_GLASSES_TOKEN` on the G2 relay. |
| **Even G2 Waveguide Forecast Glint** | 1-line monochrome **Forecast Glint** (`KP>=G3 45% +18PP · 2D`) on the G2 `VITALS` view, quiet-by-default `ARCH` shift glints on cumulative 24h `|Δp| ≥ 15pp` shifts across `≥ 2` independent domains, pending-gate approvals from glasses, and per-canvas scan-wipe state isolation. |

---

## Try Saying This

Press **`V`** (or **`⌘K`**) and drop any of these straight into Observatory:

- *"How are our active forecasts doing, and what's our rolling Brier Skill Score?"*
- *"Throw the top forecast into the Holodeck."*
- *"That feels high — put me at 25% on that Suez forecast."*
- *"Find a live public earthquake feed and build me a pipeline with a voice alert for major quakes and a pin to the globe."*
- *"Convene a council on whether we should add a diff watcher and an approval gate before outbound webhooks."*
- *"Start a 25-minute Deep-Work Eclipse."*
- *"Turn on Dream Mode for tonight and keep quiet hours on."*
- *"Good morning — what did you evolve last night?"*

---

## Feature Showcase

### Master Core, Neural Thought Tree & Spatial Council

The floating **Master Core** (`OBSERVATORY OS · MASTER CORE`) is a 26,000-particle holographic point-cloud built from ARKit-rigged `facecap.glb` with **all 52 facial blendshapes on the GPU**, depth-only inner occlusion, real-time FFT lip-sync, a **Living 3D Voice Waveform Ribbon**, and a **10-branch 3D Neural Thought Tree**.

| Reasoning State & Branching Thought Tree | Live Delegation Beam & Diegetic 3D Glass Tags |
| --- | --- |
| ![Master Core in violet REASONING state with multi-colored branching bezier thought filaments fanning upward from the head](docs/screenshots/Observatory-—-Agentic-OS-12-21-2026_08_09_AM.png) | ![Close-up of Master Core projecting a delegation beam onto Biscuit · Graph Builder beside vLLM and Warden · Policy Guard](docs/screenshots/Observatory-—-Agentic-OS2-12-21-2026_08_09_AM.png) |

When complex decisions or forecasts arise, convene a **Spatial Council** (or let Pathfinder and Warden submit independent blind estimates pooled via Satopää log-odds extremization): robot agents illuminate floor rings and deliberate with luminous speaker beams linking back to Master Core while **Data Batons** arc physically across the board.

→ Deep dive: **[docs/architecture.md](docs/architecture.md)**

---

### Autonomous I&W Superforecasting & 3D Probability Orrery

Instead of letting Idle Mind drift into unfalsifiable commentary, Observatory runs a disciplined **5-Step Situational Awareness & Hypothesis Cycle** (`src/lib/task-scheduler.ts` + `src/lib/forecast-engine.ts`):

1. **Self-Heal & Grade Due Forecasts (Calibration First):** Repairs broken pipeline nodes first, then objectively resolves any hypothesis past `resolvesAt` (or auto-resolves deterministically via `resolutionSpec` oracles), scoring **Time-Weighted Brier** and promoting emerald/amber **Calibration Stars** into **Memory Sky**.
2. **Hunt Missing / Disconfirming Signals (Blind-Spot Filling):** Hollow wireframe pedestals (`missingSignals`) motivate **Biscuit** to wire orthogonal live `http-source → data-transform → diff-watcher → data-store` pipelines — or queue a Tier 2 MCP sensor spec directly into `.observatory-evolution/roadmap.json` for **Overnight Dream Mode / Forge** if the data source needs custom parsing.
3. **Deterministic Zero-LLM Tripwires & Cross-Domain Convergence:** Pre-registered `indicators` (`{ sourceNodeId, matchExpr, logOddsShift }`) evaluate deterministically on every pipeline pass with zero LLM latency, while `diff-watcher` and `merge-join` surface multi-domain convergences.
4. **Warden Blind Red-Team & Anti-Apophenia Math:** Warden receives Observatory's own empirical domain bias history (`formatCalibrationBiasForWarden`), audits source-cluster & semantic echo independence (`detectEvidenceEcho`), enforces conservative log-odds caps, and anchors estimates to explicit base rates.
5. **3D Probability Orrery & Forecast Ledger:** Active hypotheses orbit overhead in `epistemic-tension.ts` (radial ring = horizon drifting inward as deadlines approach; altitude = probability tethered to a `baseRate` wireframe shell and gold market benchmark ring; physical filaments dropping to tabletop sensor plinths), with one-click **Project in Holodeck** inside the sandboxed **Forecast Ledger** portal.

---

### Pipeline Engine 2.0, Wiretap & Interactive 3D Holo Displays

Ask for any live domain — seismic activity, space weather, robotics news, GitHub releases, aviation, SEC filings — and **Biscuit** searches the web, probes live endpoints, spawns composable primitives (`http-source`, `stream-source`, `data-transform`, `diff-watcher`, `merge-join`, `condition-router`, `approval-gate`, `llm-transform`, `data-store`, `app-portal`, `module-group`, `intel-reader-display`, `audio-output`, `http-sink`, `world-globe`), wires them with collision-free A\* conduits, and verifies live data before concluding.

| Live Multi-Stage Seismic Pipeline on the 3D Board | Directly Interactive 3D Holo Display Screen |
| --- | --- |
| ![Live USGS seismic pipeline running on the board with Quake Data Wrangler, Quake Dataset Store, Major Quake Branch, Seismic Voice Sink, and 3D Holo Display](docs/screenshots/Observatory-—-Agentic-OS3-12-21-2026_08_09_AM.png) | ![Close-up of a physical 3D Holo Display screen showing live USGS earthquake story 2 of 40 with clickable PREV, NEXT, SAY, and PIN buttons](docs/screenshots/Observatory-—-Agentic-OS4-12-21-2026_08_09_AM.png) |

Click `◎ PIN` on any 3D Holo Display and watch a glowing **Ballistic Pin Arc** soar across the tabletop straight into the **3D World Globe**, which expands smoothly into a full-viewport **Mapbox GL 3D** overlay with live aircraft, marine, event, trail, and alert layers plus on-click agent analysis:

![Full-viewport Mapbox GL 3D Globe overlay zoomed into a live USGS seismic event with layer toggles and live agent analysis card](docs/screenshots/Observatory-—-Agentic-OS5-12-21-2026_08_10_AM.png)

- **Click any cable** to open the **Wiretap Drawer** — inspect live packet streams, highlight changed keys, replay packets, or fire custom test JSON comets down the wire.
- **Drop files directly onto the deck** — JSON/CSV seeds a store buffer, URLs spin up live pollers, and images are analyzed via your local VLM.
- **Web Worker Sandbox:** Browser `data-transform` JS executes inside an isolated Blob Web Worker (`evaluateDataTransformAsync`) with stripped globals and a hard 800 ms `worker.terminate()` timeout.

---

### Living Architecture: Memory Sky, 4D Time Machine & Director Controls

- **Memory Sky & Calibration Stars:** Durable memories and resolved forecast Calibration Stars (emerald for well-calibrated `TW-Brier < 0.15`, amber when overconfident `≥ 0.25`) float overhead inside the **Glass Cathedral Dome** linked by hybrid embeddings + BM25 similarity, with an interactive 3D holographic inspection screen.
- **4D Time Machine:** Scrub up to 40 persistent snapshots with instant 3D diff highlights (`+` emerald added, `~` amber changed, `-` crimson removed), **Restore**, or **Fork Ghost** behind **Warden's Amber Hex-Shield** with 2× fast-forward **Ghost Rehearsal** packets.
- **Director Atmosphere & Procedural Soundscape:** Switch between `Minimal`, `Balanced`, and `Cinema` density; grade lighting with `Obs`, `Foundry`, or `Daylight` film stocks; glide or hard-cut between saved camera presets `C01`–`C04`; hold `Alt` for smoked-glass **X-Ray** inspection; and enjoy zero-MP3 procedural Web Audio with `1.4s` convolution reverb and automatic `-18 dB` sidechain ducking.

---

### Tactile 3D Circular Node Ring

Press **`Space`**, click the **3D Ring** button, or click any empty tile to spin through categorized 3D hardware models (housed cleanly in `src/lib/catalog/`) — composable pipelines, geospatial streams, local AI & OS control, 3D robot agents, databases, compute, queues, caches, and more — and drop them straight onto an unbounded, auto-expanding build plate.

| Databases Tier — Graph Database | Compute Tier — Container Orchestrator |
| --- | --- |
| ![3D Circular Node Ring carousel displaying Databases tier with Graph Database selected in the foreground](docs/screenshots/Observatory-—-Agentic-OS6-12-21-2026_08_22_AM.png) | ![3D Circular Node Ring carousel displaying Compute tier with Container Orchestrator selected in the foreground](docs/screenshots/Observatory-—-Agentic-OS7-12-21-2026_08_22_AM.png) |

---

### Collaborative Local Voice OS (`voice-sidecar/`)

Zero macOS `say` / `window.speechSynthesis` fallback anywhere. Observatory runs a **100% CPU-pinned Pipecat** voice stack on `http://127.0.0.1:8765` so your local LLM keeps 100% of GPU/unified memory:

- **Turn Detection & AEC:** 20 Hz `-36 dBFS` AEC settle tone + `FirstSpeechGuard` + 3.0s AEC-aware `speech_onset` lead-in + **Silero VAD** + **Pipecat Smart Turn v3.2** (CPU ONNX) + `VoiceCommandGate` (`yes`/`no`/`stop` releasing `ApprovalGate` packets without an LLM turn).
- **STT:** **`Systran/faster-whisper-base.en`** (CTranslate2 INT8 on CPU).
- **TTS:** **Kyutai Pocket TTS 24 kHz** (15 English voices, SHA-256 pinned manifests, thread-serialized `_synth_lock` shared cleanly between live streaming and sub-agent `POST /tts`).
- **KV-Cache-Preserving Native Tool Mind:** Keeps `messages[0]` static across turns, injects `LIVE WORKSPACE BRIEFING` (including active forecasts & rolling Brier Skill Score) onto the final user message, skips re-injection on `role == "tool"` follow-ups, strips `<think>` tags with budget enforcement, and routes 25+ native OS tools over RTVI.

→ Deep dive: **[docs/voice-engine.md](docs/voice-engine.md)**

---

### Forge 3-Tier Coding Agent, Vision Gate & Overnight Dream Mode (`coding-sidecar/`)

An external local Node daemon on `http://127.0.0.1:8766` powers **Forge** across three isolated tiers — complete with **4 concentric drydock verification iris rings** in 3D space, a **3-tier Context Manager** (`context-manager.mjs`), and **macOS Seatbelt** sandboxing:

1. **Tier 1 — Artifact Forge (`artifact`):** Builds standalone scripts, utilities, and mini web apps inside `workspace/artifacts/` — materialized beside Forge as glowing **Holo-Monoliths** and openable inside the sandboxed **App Portal Modal**.
2. **Tier 2 — Hot-Pluggable MCP Tool Forge (`mcp_tool`):** Writes, tests (inside Seatbelt), launches (reaping any replaced slug's prior process/port), and **hot-mounts live JSON-RPC 2.0 MCP tool servers** onto the 3D board — including blind-spot sensors queued by Biscuit via `POST /api/dream/roadmap`.
3. **Tier 3 — Self-Evolution (`self_evolution`):** Edits Observatory itself inside an isolated `git worktree`, runs a **Pre-Stage + Staged Immutable Kernel Guard** + **4-stage Warden Verification Gate** (`tsc`+`build` → Survival Spine invariants & sandboxed tests → Shadow boot + **Playwright / Qwen 4 Vision Critic** → Clean-tree merge via `execFile("git", ...)` guarded by a **15-second Canary Watchdog** with automatic rollback).

Flip on **☾ Dream Mode** to run an unattended 8+ hour **4-cycle anti-entropy loop** (`capability` → `visual` → `functional` → `consolidation` with zero new features), automatic `roadmap.json` draining on promotion, silent quiet-hours logging, archived visual snapshots playable via **Morning Reel**, and a spoken **Morning Briefing**.

→ Deep dive: **[docs/forge-and-dream-mode.md](docs/forge-and-dream-mode.md)**

---

### Even Realities G2 Smart Glasses (`glasses/`)

Wear Observatory on your face via a dedicated `576×288` monochrome green HUD featuring 2×2 tile Bayer-dithered rendering, dirty-tile diffing, custom 3×5 typography, live HUD status reflection, a 1-line **`VITALS` Forecast Glint** (`KP>=G3 45% +18PP · 2D`), **`VOX` caption sync**, **Approve / Reject pending gates** directly from the glasses menu, **Sky View toggle**, and a desktop **G2 Operator Lock Reticle**.

| `SCOPE` — Isometric Board & Agent Card | `VITALS` — Radar Scope & Telemetry |
| --- | --- |
| ![Even Realities G2 smart glasses SCOPE view showing the monochrome green isometric board and Biscuit Graph Builder card](docs/screenshots/Screenshot%202026-12-21%20at%2008.14.43.png) | ![Even Realities G2 smart glasses VITALS view showing the sweeping radar scope, tokens/s, latency, alerts, and tasks](docs/screenshots/Screenshot%202026-12-21%20at%2008.15.54.png) |

→ Deep dive: **[docs/even-g2-glasses.md](docs/even-g2-glasses.md)**

---

## Quick Start

### Prerequisites
- **Node.js** 22+ & **pnpm** (plus **Bun** for running TypeScript unit tests)
- **Apple Silicon Mac** + **Python 3.12** (recommended for CPU `voice-sidecar`; web app still runs standalone without it)
- A local OpenAI-compatible LLM server (recommended: **MTPLX** serving **Qwen 4 35B-A3B**, or Ollama / LM Studio / vLLM / llama.cpp)

### Run Everything

```bash
pnpm install
pnpm dev
```

`pnpm dev` (via [scripts/dev-all.mjs](scripts/dev-all.mjs)) launches all four local services together:

| Service | Script | Address | Purpose |
| --- | --- | --- | --- |
| **Observatory Web OS** | `pnpm dev:web` | `http://localhost:3000` | SolidJS + Three.js 3D OS & Nitro server |
| **Voice Sidecar** | `pnpm dev:voice` | `http://127.0.0.1:8765` | Pipecat CPU `faster-whisper` + Smart Turn v3.2 + Kyutai Pocket TTS |
| **Coding Sidecar** | `pnpm dev:coding` | `http://127.0.0.1:8766` | 3-Tier Forge, Seatbelt Sandbox, Vision Gate, Dream Mode & Canary |
| **Even G2 Relay** | `pnpm dev:relay` | `http://localhost:3010` | Smart-glasses HUD, approvals, Forecast Glint & live PCM audio relay |

Disable individual sidecars anytime with `OBSERVATORY_NO_VOICE=1`, `OBSERVATORY_NO_CODING=1`, or `OBSERVATORY_NO_RELAY=1`.

### Optional: Enable Full Playwright WebGL Vision Gate

```bash
npm i -D playwright
npx playwright install chromium
```

### Production Build

```bash
pnpm build
node .output/server/index.mjs
```

---

## Verification & Test Suites

```bash
# Typechecks & full production build (web + SSR + Nitro)
npx tsc --noEmit && (cd glasses && npx tsc --noEmit) && pnpm build

# Forecasting I&W engine & runtime behavior suites (Bun)
bun test tests/forecast-engine.test.ts tests/runtime-behaviors.test.ts

# Pillar invariants, Survival Spine & Forge Tier 1/2/3 suites (Node)
node --test tests/pillars-completion.test.mjs \
  tests/survival-invariants.test.mjs \
  coding-sidecar/test_coding_sidecar.mjs

# Voice sidecar pipeline unit tests (Python)
voice-sidecar/.venv/bin/python -m unittest voice-sidecar/test_voice_pipeline.py -v
```

---

## Keyboard Shortcuts & Controls

| Key / Gesture | Action |
| --- | --- |
| `V` | Toggle live voice listening (Mac mic or Even G2 glasses mic) |
| `⌘K` / `Ctrl+K` | Focus the bottom OS command bar |
| `T` | Open/close the on-demand **Task Deck** (Tasks, Intel, Health, Forge, Dream Mode, OS Memory, Audio, Snapshots) |
| `Space` | Open the **3D Circular Node Ring** picker |
| Hold `Alt` | Activate smoked-glass **X-Ray** inspection across the 3D scene |
| `C01`–`C04` (header menu) | Click: crane glide · `Shift+Click`: hard cut · `Alt+Shift+Click`: save current camera angle |
| `Esc` | Close active overlay, popover, node ring, or globe expansion |

---

## Documentation Index

- **[Architecture & 3D Runtime](docs/architecture.md)** — Master Core hierarchy, Autonomous I&W / Superforecasting Engine, Pipeline Engine 2.0 primitives, all 22 spatial extension plugins, Memory Sky, 4D Time Machine, Wiretap/Flamegraph/App Portal tools, Director controls, Warden Security Policy & Secrets Vault.
- **[Collaborative Voice Engine](docs/voice-engine.md)** — CPU-only Pipecat + `faster-whisper` + Kyutai Pocket TTS stack, KV-cache-preserving briefing injection, 20 Hz AEC priming, `VoiceCommandGate`, and 25+ native RTVI OS tools.
- **[Forge, Vision Gate & Dream Mode](docs/forge-and-dream-mode.md)** — 3-tier local coding agent, 3-tier Context Manager, macOS Seatbelt sandbox, Pre-Stage + Staged Immutable Kernel Guard, Qwen 4 Vision Critic, 15s Canary auto-rollback, and closed-loop `roadmap.json` overnight Dream Mode.
- **[Even Realities G2 Companion](docs/even-g2-glasses.md)** — `576×288` 2×2 tile rendering, Bayer dithering, `SCOPE`/`VITALS`/`VOX` views, Forecast Glint, pending-approval actions, Sky View toggle, and live glasses mic streaming.

---

## Security & Local Safety Notes

- **Local persistence & sandboxes (all gitignored):** Workspace state lives in `.observatory/`, Forge artifacts & MCP tools in `workspace/`, Tier 3 worktrees in `.observatory-worktrees/`, and Dream Mode journals/snapshots in `.observatory-evolution/`.
- **Warden Egress Policy & AES-256-GCM Secrets Vault:** Configure outbound private-IP/IPv6-ULA blocking, domain allow/deny rules, session token budgets, and webhook gating directly on the **Warden** node popover. Store API credentials as `vault://NAME` (encrypted at `.observatory/vault.enc` with a chmod `0600` local key, or exposed via explicit `OBSERVATORY_SECRET_*` env vars — bare host env vars are never resolved).
- **Sidecar & Local Opt-In Env Gates:**
  - `OBSERVATORY_SIDECAR_TOKEN` (and `VITE_OBSERVATORY_SIDECAR_TOKEN`) — enables Bearer auth + single-use `/api/sse-ticket` auth on `coding-sidecar`.
  - `OBSERVATORY_GLASSES_TOKEN` — enables Bearer/query token auth on `POST /api/glasses/command` on the G2 relay.
  - `OBSERVATORY_GRAVITY_ROOTS` — comma-separated allowlisted base directories for local git repo / Markdown vault connectors (defaults strictly to `[process.cwd()]`).
  - `OBSERVATORY_ALLOW_WORKSPACE_WATCH=1` — enables server-side `file-watcher` repo/git monitoring.
  - `OBSERVATORY_ALLOW_UNSAFE_TRANSFORM=1` — enables arbitrary server-side `transformCode` JS.
  - `OBSERVATORY_ALLOW_SHELL=1` — enables server-side shell execution (`ext_shell_command`).
- **Keep your git working tree committed before Tier 3 self-evolution:** If uncommitted edits are detected, Forge safely preserves the verified branch and pauses in `awaiting_clean_tree` rather than overwriting your work.
