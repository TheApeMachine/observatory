![Observatory logo](logo.jpeg)

# Observatory — 3D Spatial Agentic OS

**The 3D node graph *is* the operating system.**

Observatory is a **100% local**, voice-first, self-healing, **self-evolving** 3D Spatial Agentic OS built with **SolidJS**, **Three.js**, **Apple Silicon MLX**, and **Even Realities G2** smart glasses. Instead of chatting inside a flat text box, you collaborate directly with a living holographic **Master Core** suspended over an infinitely expanding isometric board of AI models, live data pipelines, interactive 3D glass displays, MCP tool servers, autonomous worker robots, and a 3-tier local coding agent that can literally upgrade its own codebase overnight.

![Observatory 3D Spatial Agentic OS showing the floating Master Core point-cloud head above the isometric node graph with vLLM, Biscuit, Warden, and the 3D World Globe](docs/screenshots/Observatory-—-Agentic-OS-12-21-2026_08_08_AM.png)

---

## Why Observatory Feels Different

- **One living 3D world, zero persistent sidebars:** Models, pollers, wranglers, routers, stores, glass reader screens, voice sinks, and 3D robot agents live physically on the board and wire together with PCB-routed glowing conduits.
- **100% local on Apple Silicon:** Designed around local OpenAI-compatible servers (**MTPLX running Qwen 4 35B-A3B**), local MLX speech (**Parakeet v3**, **Qwen3-TTS**, **Kokoro-82M**), and a local Node coding supervisor — zero cloud lock-in or external agent subscriptions.
- **Talk naturally — don't micromanage:** Speak via your **Mac microphone** or **Even Realities G2 glasses** to **Master Core**, who handles casual conversation, picks up on *implicit* goals in the background, delegates graph engineering to **Biscuit**, and dispatches coding missions to **Forge**.
- **Closed-loop autonomy & overnight self-evolution:** Pipelines diagnose and heal themselves. **Forge** builds standalone software artifacts, hot-mounts brand-new MCP tools right onto the 3D board, and evolves Observatory itself inside isolated git worktrees guarded by a **Qwen 4 Multimodal Vision Gate** and a **15-second Canary Watchdog** with automatic rollback.

---

## Feature Showcase

### Master Core, Neural Thought Tree & Live Delegation

The floating **Master Core** (`OBSERVATORY OS · MASTER CORE`) is a 26,000-particle holographic point-cloud built from ARKit-rigged `facecap.glb` with **all 52 facial blendshapes on the GPU**, depth-only inner occlusion, real-time FFT lip-sync, and a **10-branch 3D Neural Thought Tree**.

| Reasoning State & Branching Thought Tree | Live Delegation Beam & Diegetic 3D Glass Tags |
| --- | --- |
| ![Master Core in violet REASONING state with multi-colored branching bezier thought filaments fanning upward from the head](docs/screenshots/Observatory-—-Agentic-OS-12-21-2026_08_09_AM.png) | ![Close-up of Master Core projecting a delegation beam onto Biscuit · Graph Builder beside vLLM and Warden · Policy Guard](docs/screenshots/Observatory-—-Agentic-OS2-12-21-2026_08_09_AM.png) |

As Master Core listens, reasons, explores in `AUTO-OS`, or delegates work, regional color waves ripple across the point cloud while glowing energy pulses travel down cubic-bezier arcs to **Biscuit · Graph Builder**, **Warden · Policy Guard**, and **Forge · Coding Agent**.

→ Deep dive: **[docs/architecture.md](docs/architecture.md)**

---

### Autonomous Live Data Pipelines & Interactive 3D Holo Displays

Ask for any live domain — seismic activity, robotics news, GitHub releases, aviation, SEC filings — and **Biscuit** searches the web, probes live JSON/RSS endpoints, spawns generic composable primitives (`http-source` → `data-transform` → `condition-router` → `data-store` → `intel-reader-display` / `audio-output` / `world-globe`), wires them with collision-free A\* conduits, and verifies the live stream before concluding.

| Live Multi-Stage Seismic Pipeline on the 3D Board | Directly Interactive 3D Holo Display Screen |
| --- | --- |
| ![Live USGS seismic pipeline running on the board with Quake Data Wrangler, Quake Dataset Store, Major Quake Branch, Seismic Voice Sink, and 3D Holo Display](docs/screenshots/Observatory-—-Agentic-OS3-12-21-2026_08_09_AM.png) | ![Close-up of a physical 3D Holo Display screen showing live USGS earthquake story 2 of 40 with clickable PREV, NEXT, SAY, and PIN buttons](docs/screenshots/Observatory-—-Agentic-OS4-12-21-2026_08_09_AM.png) |

Every 3D Holo Display supports direct UV-raycasted interaction in 3D space (`◀ PREV`, `NEXT ▸`, `🔊 SAY`, `◎ PIN`). When pinned, the **3D World Globe** expands smoothly into a full-viewport **Mapbox GL 3D** overlay with live aircraft, marine, event, trail, and alert layers plus on-click agent analysis:

![Full-viewport Mapbox GL 3D Globe overlay zoomed into a live USGS seismic event with layer toggles and live agent analysis card](docs/screenshots/Observatory-—-Agentic-OS5-12-21-2026_08_10_AM.png)

---

### Tactile 3D Circular Node Ring

Open the **3D Ring** from the top bar (or click any empty tile) to spin through categorized 3D hardware models — composable pipelines, geospatial streams, local AI & OS control, 3D robot agents, databases, compute, queues, caches, and more — and drop them straight onto an unbounded, auto-expanding build plate.

| Databases Tier — Graph Database | Compute Tier — Container Orchestrator |
| --- | --- |
| ![3D Circular Node Ring carousel displaying Databases tier with Graph Database selected in the foreground](docs/screenshots/Observatory-—-Agentic-OS6-12-21-2026_08_22_AM.png) | ![3D Circular Node Ring carousel displaying Compute tier with Container Orchestrator selected in the foreground](docs/screenshots/Observatory-—-Agentic-OS-12-21-2026_08_22_AM.png) |

---

### Collaborative Local Voice OS (`voice-sidecar/`)

Zero macOS `say` / `window.speechSynthesis` fallback anywhere. Observatory runs a single-process serialized MLX voice stack on `ws://127.0.0.1:8765`:

- **CPU Turn Detection:** 300 ms pre-roll ring buffer + **Silero VAD** + **Pipecat Smart Turn v3.2** (INT8 ONNX on CPU, zero GPU contention) + backchannel-aware barge-in with spoken-truth history truncation.
- **STT:** **`parakeet-tdt-0.6b-v3`** (MLX) with automatic fallback to `mlx-audio` / `mlx-whisper`.
- **Dual TTS Cast:** Expressive **`Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit`** for Master Core + ultra-fast **`Kokoro-82M-bf16`** with distinct voice presets per sub-agent (`am_adam` Biscuit, `bm_george` Warden, `bf_emma` Alerts).
- **Zero-Chop Playback:** Dedicated `AudioWorklet` ring buffer with 44.1/48 kHz resampling, 120 ms jitter cushion, and glitch-free 6 ms barge-in fade-out.
- **Two-Layer MTPLX Mind:** Layer 1 streams real-time conversational replies (stripping `<think>...</think>` and `[[OS_ACTION: ...]]` incrementally); Layer 2 asynchronously spots implicit goals and durable memories in the background.

→ Deep dive: **[docs/voice-engine.md](docs/voice-engine.md)**

---

### Forge 3-Tier Coding Agent, Vision Gate & Overnight Dream Mode (`coding-sidecar/`)

An external local daemon on `http://127.0.0.1:8766` empowers **Forge** across three isolated tiers:

1. **Tier 1 — Artifact Forge (`artifact`):** Builds standalone scripts, utilities, and mini web apps inside `workspace/artifacts/`.
2. **Tier 2 — Hot-Pluggable MCP Tool Forge (`mcp_tool`):** Writes, tests, launches, and **hot-mounts live JSON-RPC 2.0 MCP tool servers** directly onto the 3D board — permanently expanding what Biscuit and other agents can do without restarting the OS.
3. **Tier 3 — Self-Evolution (`self_evolution`):** Edits Observatory itself inside an isolated `git worktree`, runs a **4-stage Warden Verification Gate** (`tsc`+`build` → Survival Spine invariants → Shadow boot + **Playwright / Qwen 4 Vision Critic** comparing BEFORE vs. AFTER screenshots → Clean-tree merge guarded by a **15-second Canary Watchdog** that automatically rolls back git if anything bricks).

Flip on **☾ Dream Mode** to run an unattended 8+ hour **4-cycle anti-entropy loop** (`capability` → `visual` → `functional` → `consolidation` with zero new features), silent quiet-hours logging, archived visual time-lapse snapshots, and a spoken **Morning Briefing** (*"Good morning — what did you evolve last night?"*).

→ Deep dive: **[docs/forge-and-dream-mode.md](docs/forge-and-dream-mode.md)**

---

### Even Realities G2 Smart Glasses (`glasses/`)

Wear Observatory on your face via a dedicated `576×288` monochrome green HUD featuring 2×2 tile Bayer-dithered rendering, dirty-tile diffing, custom 3×5 typography, live HUD status reflection, and hot-swappable glasses microphone streaming directly into `voice-sidecar`.

| `SCOPE` — Isometric Board & Agent Card | `VITALS` — Radar Scope & Telemetry |
| --- | --- |
| ![Even Realities G2 smart glasses SCOPE view showing the monochrome green isometric board and Biscuit Graph Builder card](docs/screenshots/Screenshot%202026-12-21%20at%2008.14.43.png) | ![Even Realities G2 smart glasses VITALS view showing the sweeping radar scope, tokens/s, latency, alerts, and tasks](docs/screenshots/Screenshot%202026-12-21%20at%2008.15.54.png) |

→ Deep dive: **[docs/even-g2-glasses.md](docs/even-g2-glasses.md)**

---

## Quick Start

### Prerequisites
- **Node.js** 22+ (tested on v26.13.0) & **pnpm**
- **Apple Silicon Mac** + **Python 3.12** (recommended for MLX `voice-sidecar`; web app still runs standalone without it)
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
| **Voice Sidecar** | `pnpm dev:voice` | `ws://127.0.0.1:8765` | Parakeet v3 + Smart Turn v3.2 + Qwen3-TTS/Kokoro |
| **Coding Sidecar** | `pnpm dev:coding` | `http://127.0.0.1:8766` | 3-Tier Forge, Vision Gate, Dream Mode & Canary |
| **Even G2 Relay** | `pnpm dev:relay` | `http://127.0.0.1:8787` | Smart-glasses HUD & live PCM audio relay |

Disable individual sidecars anytime with `OBSERVATORY_NO_VOICE=1`, `OBSERVATORY_NO_CODING=1`, or `OBSERVATORY_NO_RELAY=1`.

### Optional: Enable Full Playwright WebGL Vision Gate

To upgrade Tier 3 shadow verification from deterministic HTML/build checks to live **1280×800 Metal WebGL screenshot inspection** via Qwen 4 Vision:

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
npx tsc --noEmit && (cd glasses && npx tsc --noEmit) && npm run build

# Survival Spine invariants, Forge Tier 1/2/3 & Dream/Vision Gate suites
node --test tests/survival-invariants.test.mjs \
  coding-sidecar/test_coding_sidecar.mjs \
  coding-sidecar/test_dream_engine.mjs

# Voice sidecar pipeline unit tests
voice-sidecar/.venv/bin/python -m unittest voice-sidecar/test_voice_pipeline.py -v
```

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `V` | Toggle live voice listening (Mac mic or Even G2 glasses mic) |
| `⌘K` / `Ctrl+K` | Focus the bottom OS command bar |
| `T` | Open/close the on-demand **Task Deck** (Tasks, Intel, Health, Forge, Dream Mode, OS Memory) |
| `Esc` | Close active overlay, popover, node ring, or globe expansion |

---

## Documentation Index

- **[Architecture & 3D Runtime](docs/architecture.md)** — Master Core hierarchy, composable pipeline primitives, PCB conduit routing, auto-expanding board, persistence, self-healing, and security boundaries.
- **[Collaborative Voice Engine](docs/voice-engine.md)** — MLX speech stack, Smart Turn v3.2, AudioWorklet ring buffers, Two-Layer MTPLX Mind, and lip-sync.
- **[Forge, Vision Gate & Dream Mode](docs/forge-and-dream-mode.md)** — 3-tier local coding agent, Immutable Kernel Guard, Qwen 4 Vision Critic, 15s Canary auto-rollback, modular `src/lib/extensions/` seams, and overnight 4-cycle evolution.
- **[Even Realities G2 Companion](docs/even-g2-glasses.md)** — `576×288` 2×2 tile rendering, Bayer dithering, `SCOPE` & `VITALS` views, and live glasses mic streaming.

---

## Security & Local Safety Notes

- **Workspace persistence** lives in `.observatory/` (gitignored), **Forge artifacts & MCP tools** in `workspace/` (gitignored), **Tier 3 worktrees** in `.observatory-worktrees/` (gitignored), and **Dream Mode journals/snapshots** in `.observatory-evolution/` (gitignored).
- Keep your git working tree committed before running **Tier 3 self-evolution** — if uncommitted edits are detected, Forge safely preserves the verified branch and pauses in `awaiting_clean_tree` rather than overwriting your work.
- Arbitrary server-side transform JS is disabled unless `OBSERVATORY_ALLOW_UNSAFE_TRANSFORM=1` is set, and shell execution is gated behind server-side `OBSERVATORY_ALLOW_SHELL=1`.
