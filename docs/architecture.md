# Observatory Architecture & 3D Runtime

Observatory is built on one core premise: **the 3D node graph *is* the operating system.** Every AI model, data poller, transformation stage, persistent store, interactive 3D display, voice sink, webhook, MCP tool server, and autonomous agent exists physically on an auto-expanding isometric build plate.

---

## System Topology

```mermaid
flowchart TB
  subgraph Client["SolidJS + Three.js Frontend (:3000)"]
    UI["Spatial Canvas & Zero-Sidebar HUD"]
    Head["Master Core (facecap.glb 26k pts + 52 ARKit morphs)"]
    Pipe["GraphPipelineEngine (DAG Runtime)"]
    Ext["Extension Registry (src/lib/extensions/)"]
  end

  subgraph Sidecars["100% Local Daemons"]
    LLM["MTPLX / OpenAI-Compat LLM (Qwen 4 35B-A3B)"]
    Voice["voice-sidecar (:8765) — Python MLX"]
    Coding["coding-sidecar (:8766) — Node ESM"]
    Relay["glasses/relay (:8787) — Even G2 Relay"]
  end

  subgraph Hardware["Companion Hardware"]
    G2["Even Realities G2 Glasses (576×288)"]
  end

  UI <--> Voice
  UI <--> Coding
  UI <--> Relay
  Voice --> LLM
  Coding --> LLM
  Pipe --> LLM
  Relay <--> G2
```

---

## Agent Hierarchy

| Role | Identity | Responsibilities |
| --- | --- | --- |
| **Master Core** | Floating 3D point-cloud head (`OBSERVATORY OS · MASTER CORE`) | The single conversational orchestrator you talk to by voice or text. Streams natural replies, renders a 10-branch 3D Neural Thought Tree, tracks live workspace state, and delegates sub-tasks downward via luminous arcs. |
| **Graph Builder** | **Biscuit** (`os-architect`) | Specialized worker robot that searches the web, probes API schemas, spawns & wires generic pipeline nodes, runs dry-run transform checks, and performs closed-loop self-healing when delegated work. |
| **Policy Guard** | **Warden** (`guardrails`) | Enforces governance mode (`Auto OS` vs. `Warden: Approval` Ghost Blueprints), validates mutations, and tracks risk/incident states. |
| **Coding Agent** | **Forge** (`coding-agent`, `sparky` chassis) | Local 3-tier software engineer managed by `coding-sidecar` — builds standalone artifacts, hot-mounts live MCP tool servers, and evolves Observatory itself inside isolated git worktrees. |

---

## Composable Pipeline Primitives

Pipelines are engineered from domain-agnostic building blocks rather than hardcoded widgets:

- **`cron-trigger` (Schedule Trigger):** Fires periodic pulses every `intervalSec` to force-poll sources, trigger sinks, or queue recurring agent goals.
- **`http-source` (HTTP / Feed Poller):** Polls any public JSON, GeoJSON, RSS/Atom, or text URL (`GET` or `POST`).
- **`data-transform` (Data Wrangler):** Extracts arrays via `extractPath`, maps fields via `fieldMapJson`, filters with `filterExpr`, or runs sandboxed transforms.
- **`llm-transform` (AI Wrangler):** Pipes batches of records through the wired/primary LLM using `promptTemplate` to summarize, classify, score, or infer `lat`/`lng`.
- **`condition-router` (Branch / Router):** Evaluates `matchExpr` and branches records cleanly to output `0` (`Matched`) or output `1` (`Else`).
- **`data-store` (Dataset Store):** Accumulates and deduplicates records over time (`dedupeKey`, `maxRecords`).
- **`intel-reader-display` (3D Holo Display):** Physical canvas-textured glass screen standing on the board with direct UV-raycasted 3D buttons (`◀ PREV`, `NEXT ▸`, `🔊 SAY`, `◎ PIN`).
- **`audio-output` (Audio / Voice Sink):** Speaks live records via local Kokoro-82M (`POST /tts`) with configurable templates and cooldowns.
- **`http-sink` (Webhook / Action Sink):** Sends outbound `POST`/`PUT`/`PATCH` payloads using `bodyTemplate`.
- **`world-globe` (3D World Globe):** Plots any geolocated records (`lat`/`lng`) onto the 3D tabletop globe and expands into a full-viewport Mapbox GL 3D overlay.
- **`local-agent-bridge` (MCP Tool Server):** Connects any Streamable-HTTP JSON-RPC 2.0 MCP server — including Tier 2 servers forged autonomously by Observatory itself.

---

## Spatial Craft & Rendering Pipeline

- **PCB-Style Conduit Routing (`src/lib/edge-router.ts`):** `ChannelRouter` runs A\* strictly along half-integer corridors between plinths with lane staggering and quadratic-bezier fillets so conduits never clip hardware models.
- **Unbounded Auto-Expanding Control Plane:** `computeBoardHalf(nodes)` dynamically resizes the floor plate, pedestal, rim, corner brackets, slot grid, radar rings, camera `maxDistance`, and Master Core position whenever nodes approach an edge.
- **Post-Processing & Lighting:** `EffectComposer` + `RenderPass` + tuned `UnrealBloomPass` + `OutputPass` let emissive thought filaments, active cables, and particles glow without washing out UI legibility.
- **Zero-Clutter Diegetic Screens:** Permanent floating 2D labels are replaced with sleek 3D glass `CanvasTexture` plates (`src/lib/holo-screen-builder.ts`) and direct 3D collar port raycasting.
- **Three Theme Families:** Switch instantly between **Observatory**, **Phosphor**, and **Atelier** across **Light**, **Dim**, **Dark**, and **HC** (high contrast).

---

## Persistence & Closed-Loop Self-Healing

- **Always-On Disk Persistence:** Full OS state — nodes, edges, memories, intel feed, tasks, chat histories, incidents, store buffers, cron timestamps, sink deliveries, and settings — atomically persists to `.observatory/state.json` (gitignored) with `beforeunload`/`visibilitychange` flush.
- **Kernel Diagnostics & Circuit Breaker:** `src/lib/os-diagnostics.ts` tracks runtime errors, HTTP failures, malformed transforms, and stale nodes with incident fingerprinting, grace windows, exponential backoff, and a 3-attempt auto-heal circuit breaker.
- **Post-Mutation Verification:** Whenever an agent mutates the board, it receives an automated kernel verification report so it repairs broken configs before concluding.
- **Security Hardening:** Server-side arbitrary `transformCode` is disabled unless `OBSERVATORY_ALLOW_UNSAFE_TRANSFORM=1` is explicitly set, and shell execution (`ext_shell_command`) is gated strictly behind server-side `OBSERVATORY_ALLOW_SHELL=1`.
