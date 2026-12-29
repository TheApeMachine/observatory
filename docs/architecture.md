# Observatory Architecture & 3D Runtime

Observatory is built on one core premise: **the 3D node graph *is* the operating system.** Every AI model, live stream, diff detector, approval gate, persistent store, interactive 3D display, sandboxed app portal, voice sink, webhook, MCP tool server, and autonomous agent exists physically on an auto-expanding isometric build plate.

---

## System Topology

```mermaid
flowchart TB
  subgraph Client["SolidJS + Three.js Frontend (:3000)"]
    UI["Spatial Canvas, Drawers & Zero-Sidebar HUD"]
    Head["Master Core (facecap.glb 26k pts + 52 ARKit morphs)"]
    Pipe["Pipeline Engine 2.0 (DAG & Stream Runtime)"]
    Ext["22 Crash-Isolated 3D Plugins (src/lib/extensions/)"]
    Mem["Memory Sky, I&W Orrery & 4D Time Machine"]
  end

  subgraph Server["Nitro Server Security Kernel"]
    Bridge["runtime-bridge.ts (os_* & ext_* Tools)"]
    Warden["warden-policy.ts (SSRF, Domains, Token Budget)"]
    Vault["secrets-vault.ts (AES-256-GCM vault://NAME)"]
  end

  subgraph Sidecars["100% Local Daemons"]
    LLM["MTPLX / OpenAI-Compat LLM (Qwen 4 35B-A3B)"]
    Voice["voice-sidecar (:8765) — Python Pipecat CPU"]
    Coding["coding-sidecar (:8766) — Node ESM"]
    Relay["glasses/relay (:3010) — Even G2 Relay"]
  end

  subgraph Hardware["Companion Hardware"]
    G2["Even Realities G2 Glasses (576×288)"]
  end

  UI <--> Bridge
  Bridge --> Warden
  Bridge --> Vault
  UI <--> Voice
  UI <--> Coding
  UI <--> Relay
  Voice --> LLM
  Coding --> LLM
  Pipe --> Bridge
  Bridge --> LLM
  Relay <--> G2
```

---

## Agent Hierarchy & Spatial Council

| Role | Identity | Responsibilities |
| --- | --- | --- |
| **Master Core** | Floating 3D point-cloud head (`OBSERVATORY OS · MASTER CORE`) | Single conversational orchestrator you talk to by voice or text. Streams grounded replies, renders a 10-branch 3D Neural Thought Tree + living voice waveform ribbon, tracks workspace state, and delegates sub-tasks via luminous arcs and physical **Data Batons**. |
| **Graph Builder** | **Biscuit** (`os-architect`) | Specialized worker robot that searches the web, probes API schemas, spawns & wires composable pipeline nodes, dry-runs transforms (`os_test_transform`), and performs closed-loop self-healing. |
| **Policy Guard** | **Warden** (`guardrails`) | Enforces governance mode (`Auto OS` vs. `Warden: Approval` Ghost Blueprints), SSRF/domain/budget policy (`warden-policy.ts`), the server-side Secrets Vault, and approval-gate / hex-shield containment. |
| **Coding Agent** | **Forge** (`coding-agent`, `sparky` chassis) | Local 3-tier software engineer managed by `coding-sidecar` — builds standalone artifacts, hot-mounts live MCP tool servers, and evolves Observatory inside isolated git worktrees. |

### Spatial Council (`os_convene_council`)

For open-ended architecture or tradeoff decisions, Master Core can convene 2–3 robot agents in a **Spatial Council**. Participating agents illuminate floor rings (`council-arcs.ts`), receive prior blackboard turns, and take turns speaking through a luminous beam to Master Core before publishing a concise consensus headline.

### Concurrent Per-Agent Scheduler & 5-Step I&W Intelligence Cycle

`selectNextQueuedTasks(tasks, runningAgentIds, 3)` in `src/lib/task-scheduler.ts` runs up to 3 independent tasks concurrently across distinct agents without blocking unrelated queues — while tracking per-turn durations and tokens/sec for the Flamegraph Drawer.

When the operator has no active goals, `createIdleArchitectDirective()` runs a disciplined **5-Step Indications & Warnings (I&W) / Superforecasting Intelligence Cycle** gated by `src/lib/salience-engine.ts`:

0. **Self-Heal:** Repairs any broken pipeline node first.
1. **Resolve & Grade (`resolve_grade` — Warden):** Polls due hypotheses past `resolvesAt`, computes **Time-Weighted (Integral) Brier** (`computeTimeWeightedBrier`) and end-state Brier, and promotes emerald/amber **Calibration Stars** into **Memory Sky**.
2. **Hunt Missing / Disconfirming Signals (`hunt_blind_spots` — Biscuit):** Fills hollow wireframe unknown pedestals (`missingSignals`) by wiring real `http-source → data-transform → diff-watcher → data-store` pipelines — or queues a Tier 2 MCP sensor spec into `.observatory-evolution/roadmap.json` via `os_queue_sensor_roadmap` for overnight Forge synthesis.
3. **Adversarial Red-Team & Blind Council (`warden_red_team` — Warden):** Injects Observatory's empirical domain bias history (`formatCalibrationBiasForWarden`), audits syndicated echo independence (`detectEvidenceEcho`), pools blind Pathfinder + Warden estimates (`poolBlindAgentEstimates` with Satopää extremization), and enforces regularized 1D Brier-minimizing domain shrinkage (`computeDomainShrinkage`).
4. **Cross-Domain Convergence & Portfolio Hygiene (`scan_anomalies` — Pathfinder):** Scans `diff-watcher` / `merge-join` outputs for multi-domain convergence, caps active hypotheses at 6–10 across `24-72h` / `1-2w` / `30d` horizons, and attaches pre-registered deterministic sensor tripwires (`indicators`) and auto-resolution oracles (`resolutionSpec`) evaluated with zero LLM latency on every `runPipelinePass()`.

---

## Pipeline Engine 2.0 Primitives

Pipelines are built from domain-agnostic, composable building blocks rather than hardcoded widgets:

### Core Sources, Transforms & Sinks
- **`cron-trigger` (Schedule Trigger):** Fires periodic pulses every `intervalSec` to force-poll sources, trigger sinks, or queue recurring agent goals.
- **`http-source` (HTTP / Feed Poller):** Polls any public JSON, GeoJSON, RSS/Atom, or text URL (`GET` or `POST`).
- **`data-transform` (Data Wrangler):** Extracts arrays via `extractPath`, filters with `filterExpr`, maps fields via `fieldMapJson`, or runs browser `transformCode` inside an isolated Blob Web Worker (`evaluateDataTransformAsync`) with stripped globals and an 800 ms `worker.terminate()` timeout.
- **`llm-transform` (AI Wrangler):** Pipes batches of records through the wired/primary LLM using `promptTemplate` to summarize, classify, score, or infer `lat`/`lng`.
- **`condition-router` (Branch / Router):** Evaluates `matchExpr` and branches records cleanly to output `0` (`Matched`) or output `1` (`Else`).
- **`data-store` (Dataset Store):** Accumulates and deduplicates records over time (`dedupeKey`, `maxRecords`).
- **`intel-reader-display` (3D Holo Display):** Physical canvas-textured glass screen standing on the board with direct UV-raycasted 3D buttons (`◀ PREV`, `NEXT ▸`, `🔊 SAY`, `◎ PIN`).
- **`audio-output` (Audio / Voice Sink):** Speaks live records via local Kyutai Pocket TTS (`POST /tts`) with configurable templates and cooldowns.
- **`http-sink` (Webhook / Action Sink):** Sends outbound `POST`/`PUT`/`PATCH` payloads using `bodyTemplate` (gated by Warden policy).
- **`world-globe` (3D World Globe):** Plots geolocated records (`lat`/`lng`) onto the 3D tabletop globe and expands into a full-viewport Mapbox GL 3D overlay.
- **`local-agent-bridge` (MCP Tool Server):** Connects any Streamable-HTTP JSON-RPC 2.0 MCP server — including Tier 2 servers forged autonomously by Observatory itself.

### New Composable Primitives
- **`stream-source` (Live Stream Source):** Server-proxied SSE or WebSocket streamer reading bounded chunks via `res.body.getReader()` (1.5s read budget, 12 KB / 6-event cap, clean `reader.cancel()`), ring-buffered emissions, and auto-extracted `geo_out` coordinates.
- **`diff-watcher` (Diff Watcher):** Stateful change detector that strips volatile timestamp/id fields, compares snapshots by `diffKeyField`, and emits **only** `added`, `changed`, or `removed` deltas.
- **`merge-join` (Merge & Join):** Dual-input correlator supporting `union`, inner-join (shared key / fuzzy title), and geo-proximity-join (`joinRadiusKm`).
- **`approval-gate` (Approval Gate):** Human-in-the-loop pause gate emitting `awaiting_approval` behind an amber 3D containment beacon until approved or rejected from the desktop popover or **Even Realities G2** glasses.
- **`file-watcher` (Workspace Watcher):** Opt-in server-side file & git commit watcher (strictly gated by `OBSERVATORY_ALLOW_WORKSPACE_WATCH=1`) streaming live repo events onto 3D cables.
- **`app-portal` (Spatial App Portal):** Data-wired sandboxed micro-app/dashboard rendering Forge Tier 1 HTML or built-in KPI boards inside an `<iframe sandbox="allow-scripts">` fed live via `postMessage`.
- **`module-group` (3D Module Plinth):** Collapsible composite sub-graph plinth encapsulating multiple nodes and internal edges while mirroring boundary ports and rendering stacked glass wafers (`module-shells.ts`).

---

## Interactive Spatial Tools & Drawers

- **Wiretap Drawer (`src/components/ui/wiretap-drawer.tsx`):** Click any cable to inspect live packets/sec, diff changed keys vs. the previous packet, replay a captured packet downstream, cut the edge, or **inject custom JSON** (`⚡ Shoot Test Comet`).
- **App Portal Modal (`src/components/ui/app-portal-modal.tsx`):** Opens any `app-portal` node in a full-canvas sandboxed iframe with live record streaming and bidirectional `observatory:portal-event` emission.
- **Mission Flamegraph & Latency Drawer (`src/components/ui/flamegraph-drawer.tsx`):** Displays real-time **Voice Cascade** bars (`VAD → ASR → LLM TTFT → TTS TTFA`) alongside parallel agent execution spans (duration + tokens/sec), with hover-to-highlight node linking.
- **Memory Lens (`src/components/ui/memory-lens.tsx`):** Click any star in the **Memory Sky** to view hit count, source agent, constellation neighbors, edit/delete inline, or send the memory directly to an agent.
- **Drag-and-Drop Ingestion:** Drop `.json` or `.csv` files directly onto the board to seed a store buffer, drop URLs to spawn live pollers, or drop images for local VLM analysis (`ext_vision_analyze`).
- **Tidy Board (`src/lib/auto-layout.ts`):** One-click (or voice-triggered) topological left-to-right layered DAG layout that groups connected subgraphs into collision-free horizontal pipeline lanes.

---

## Memory Sky & 4D Time Machine

### Hybrid Semantic + Graph Memory (`src/lib/memory-graph.ts`)
- Stores durable `preference`, `watch`, `fact`, and `finding` entries with auto-inferred tags (`inferMemoryTags`) and semantic constellation edges (`buildMemoryConstellationEdges`).
- `retrieveHybridMemories` combines provider embeddings (when configured) with a zero-dependency local **BM25 / TF-IDF cosine similarity** + tag/link boost so `os_recall` always works 100% locally.
- Overhead stars flare brightly and shoot a vertical starlight beam down to Master Core whenever recalled.

### 4D Time Machine (`src/lib/time-machine.ts`)
- Persists a compressed ring buffer of up to **40 workspace checkpoints** inside `.observatory/state.json`.
- Opening **◷ 4D Timeline** renders color-coded 3D structural diffs directly over the board (`time-machine-diff.ts`):
  - **Amber translucent silhouette:** moved or config-changed nodes
  - **Crimson ghost wireframe:** nodes removed since the scrubbed checkpoint
  - **Emerald ring pulse:** nodes added after the checkpoint
- Actions: **↺ Restore** (automatically records a safety snapshot first) or **⑂ Fork Ghost** (`checkpointToGhostProposal`) to inspect the diff safely behind Warden's Hex-Shield before committing.

---

## Spatial Craft, 22 Extension Plugins & Soundscape

### Rendering & Direction
- **PCB-Style Conduit Routing (`src/lib/edge-router.ts`):** `ChannelRouter` runs A\* strictly along half-integer corridors between plinths with lane staggering and quadratic-bezier fillets.
- **Unbounded Auto-Expanding Control Plane:** `computeBoardHalf(nodes)` dynamically resizes the floor plate, pedestal, rim, brackets, slot grid, radar rings, camera `maxDistance`, and Master Core position.
- **Post-Processing:** `EffectComposer` + `RenderPass` + tuned `UnrealBloomPass` + `OutputPass`.
- **Visual Density Director Dial:** Instant toggle between `Minimal` (pure satin slate focus), `Balanced` (prestige cinema default), and `Cinema` (all plugins, god-rays, ripples, full bloom).
- **3 Film Stocks:** Switch lighting grade and harmonic key between **Obs** (`observatory`), **Foundry** (`andor`), and **Daylight** (`oblivion`).
- **Director Camera Switcher (`C01`–`C04`):** Click for crane glide, `Shift+Click` for hard cut, `Alt+Shift+Click` to save the current camera angle.
- **Hold-`Alt` X-Ray View:** Smoked-glass transparency pass with chiaroscuro subgraph spotlighting.
- **Three Theme Families:** **Observatory**, **Phosphor**, and **Atelier** across **Light**, **Dim**, **Dark**, and **HC** (high contrast).

### Crash-Isolated 3D Plugin Catalog (`src/lib/extensions/plugins/`)

Auto-discovered via Vite eager glob and wrapped in `try/catch` so a throwing plugin auto-disables itself without affecting the 60 fps scene:

| Plugin | Effect |
| --- | --- |
| `observatory-dome.ts` | Monumental geodesic meridian dome (r=48), 36-tick compass horizon ring (r=28), and diagonal volumetric god-ray tracking local sun angle. |
| `circadian-atmosphere.ts` | Secondary directional key light following the real clock, plus a warm tungsten 2 AM task-lamp cone over Forge during Dream Mode. |
| `floor-sectors.ts` | Whisper-thin recessed zone outlines etched flush onto the deck around connected pipeline subgraphs. |
| `hero-microworlds.ts` | Orbiting telemetry satellites around the Globe, growing crystalline wafer stacks on Data Stores, and a token supercollider core rotating above AI Model nodes. |
| `memory-sky.ts` | Floating star constellation overhead linked by semantic similarity with recall beams down to Master Core, plus enlarged emerald/amber **Calibration Stars** from resolved forecasts. |
| `epistemic-tension.ts` | **3D Probability Orrery**: active hypotheses orbit on horizon rings (`24-72h` inner → `30d` outer, drifting inward as `resolvesAt` nears) at `probability` altitude tethered to `baseRate` ghost shells and gold market rings, with tabletop-to-crystal evidence filaments, causal web arcs, amber friction arcs, and hollow unknown pedestals. |
| `holodeck-timelines.ts` | 3 parallel counterfactual Ghost Timeline lanes (Baseline / Escalation / Warden Tail Risk) floating above the board, launchable directly from any Forecast Ledger card. |
| `idea-shards.ts` | Vapor & liquid Idea Shards drifting near Master Core for silent Pathfinder recon before crystallization. |
| `memory-patina.ts` | Physicalized temporal decay patina on untouched non-core nodes (Warden and core OS plinths are strictly protected). |
| `voice-ribbon.ts` | Living 48-point waveform filament in front of Master Core (amber while listening, cyan/violet while speaking). |
| `warden-shield.ts` | Shimmering amber hexagonal barrier separating pending Ghost Blueprint proposals from the live board. |
| `ghost-rehearsal.ts` | 2× speed cyan phantom-packets racing across proposed ghost edges before you approve them. |
| `approval-gate-beacons.ts` | Amber containment halo and hovering rotating diamond over paused `approval-gate` nodes. |
| `council-arcs.ts` | Turn-taking floor rings and speaker beams linking Master Core to active Spatial Council participants. |
| `forge-drydock.ts` | 4 concentric verification iris rings (`static`, `tests`, `shadow`, `canary`) and diff ribbons around Forge. |
| `artifact-monoliths.ts` | Glowing miniature glass monoliths hovering beside Forge displaying completed Tier 1 artifact titles. |
| `data-baton.ts` | Spinning polyhedral light-baton arcing on handoffs + floating glass snapshot billboard during **Morning Reel**. |
| `ballistic-pin.ts` | Teal ballistic projectile soaring from a 3D Holo Display straight into the World Globe on `◎ PIN` with a shockwave ripple. |
| `time-machine-diff.ts` | Amber / crimson / emerald 3D structural diff overlays while scrubbing the 4D Timeline. |
| `module-shells.ts` | Stacked translucent glass wafers under collapsed `module-group` plinths. |
| `focus-eclipse.ts` | Calm 25-minute orbital eclipse progress arc along the distant horizon ring for flow-state focus. |
| `g2-reticle.ts` | Phosphor-green targeting ring highlighting the node currently focused on Even Realities G2 glasses. |

*(Plus `ambient-horizon-ring.example.ts` as a minimal reference template for Forge.)*

### Procedural Web Audio Soundscape (`src/lib/sound-engine.ts`)
- Zero external audio files — all node drops, completions, rewinds, and ambient tones route through a shared **1.4s procedural stereo convolution reverb** bus (`18%` wet, `3.5 kHz` low-pass).
- Opt-in **Room Tone** harmonic bed shifts pitch & musical interval to match the active film stock and mood (`idle` / `busy` / `dream`), with automatic **-18 dB sidechain ducking** during speech.

---

## Agent Toolset Overview (`src/server/runtime-bridge.ts`)

| Category | Key Tools |
| --- | --- |
| **Graph & Introspection** | `os_inspect_graph`, `os_export_blueprint`, `os_list_node_catalog`, `os_inspect_node_output`, `os_get_diagnostics`, `os_get_live_telemetry`, `os_test_transform` |
| **Mutation & Blueprints** | `os_spawn_node`, `os_connect_nodes`, `os_update_node_config`, `os_remove_node`, `os_disconnect_edge`, `os_list_blueprints`, `os_apply_blueprint` |
| **Coordination & Memory** | `os_delegate_task`, `os_schedule_task`, `os_convene_council`, `os_emit_alert`, `os_publish_intel`, `os_remember`, `os_recall` |
| **I&W Forecasting & Orrery** | `os_list_forecasts`, `os_upsert_forecast`, `os_log_forecast_evidence`, `os_resolve_forecast`, `os_queue_sensor_roadmap` |
| **Forge & Self-Evolution** | `os_deploy_coding_agent`, `os_inspect_coding_missions`, `os_rollback_self_evolution` |
| **External & Vision** | `ext_web_search`, `ext_browse_page`, `ext_http_fetch`, `ext_vision_analyze`, `ext_shell_command` *(opt-in)* |

---

## Persistence, Self-Healing & Security Kernel

- **Always-On Disk Persistence:** Nodes, edges, memories, intel, tasks, chats, incidents, store buffers, cron runs, sink deliveries, settings, and **Time Machine checkpoints** atomically persist to `.observatory/state.json` (gitignored).
- **Kernel Diagnostics & Circuit Breaker:** `src/lib/os-diagnostics.ts` tracks errors, HTTP failures, malformed transforms, and stale nodes with incident fingerprinting, exponential backoff, and a 3-attempt auto-heal circuit breaker.
- **Warden Egress & Budget Policy (`src/server/warden-policy.ts`):**
  - Blocks cloud metadata (`169.254.169.254`, `metadata.google.internal`), blocked sidecar ports (`8765`, `8766`, `3010`, `3200–3299`), IPv6 link-local/ULA (`fe80:`, `fc00::/7` without false-positiving `fda.gov`/`fdic.gov`), and RFC1918/loopback IPs unless explicitly allowlisted (`allowPrivateIps` / `allowedPrivateHosts`).
  - Enforces domain allow/deny lists, webhook approval gating (`requireWebhookApproval`), and session token budgets (`checkTokenBudgetPolicy` / `recordTokenUsage`).
  - Persists to `.observatory/warden-policy.json` and exposes live controls inside the **Warden** node popover.
- **Server-Side Secrets Vault (`src/server/secrets-vault.ts`):**
  - Encrypts credentials at rest using **AES-256-GCM** in `.observatory/vault.enc` with a locally generated 256-bit key in `.observatory/.vault.key` (chmod `0600`).
  - Browser UI and LLM prompts only ever see secret names and `vault://NAME` references (also backed strictly by explicit `OBSERVATORY_SECRET_*` env vars — bare host env vars are never resolved); values are resolved strictly server-side via `resolveVaultRefs`.
- **3D Hardware & Robot Catalog (`src/lib/catalog/`):** All procedural plinth, component, and robot geometry lives inside `src/lib/catalog/` (migrated out of the retired `mockup/` directory).
- **Explicit Opt-In Env Gates:**
  - `OBSERVATORY_SIDECAR_TOKEN` — enables Bearer + single-use `/api/sse-ticket` auth on `coding-sidecar`.
  - `OBSERVATORY_GLASSES_TOKEN` — enables Bearer/query token auth on `POST /api/glasses/command`.
  - `OBSERVATORY_GRAVITY_ROOTS` — comma-separated allowlisted directories for local git repo & Markdown vault scans (`src/server/gravity-bridge.ts`, defaults strictly to `[process.cwd()]`).
  - `OBSERVATORY_ALLOW_WORKSPACE_WATCH=1` — enables `file-watcher` repo/git monitoring.
  - `OBSERVATORY_ALLOW_UNSAFE_TRANSFORM=1` — enables arbitrary server-side `transformCode` JS.
  - `OBSERVATORY_ALLOW_SHELL=1` — enables server-side `ext_shell_command`.
