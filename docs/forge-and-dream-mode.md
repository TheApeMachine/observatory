# Forge Coding Agent, Vision Gate & Overnight Dream Mode

`coding-sidecar/` runs **outside Vite/Nitro** on `http://127.0.0.1:8766` (zero extra npm dependencies — pure Node ESM). Keeping the supervisor external ensures that even if a self-edit crashes the frontend bundle, `coding-sidecar` stays alive and automatically restores the last known-good git commit.

---

## 3-Tier Forge Capability Architecture

| Tier | Workspace | Port Range | Verification & Outcome |
| --- | --- | --- | --- |
| **Tier 1 — Artifact Forge (`artifact`)** | `workspace/artifacts/<slug>-<id>/` | `3300–3399` | Isolated git-initialized folder. Runs Seatbelt-sandboxed `testCommand` + optional HTTP preview probe. Materializes beside Forge as a glowing **Holo-Monolith** (`artifact-monoliths.ts`) and can be wired into a sandboxed **App Portal Modal**. |
| **Tier 2 — Hot-Pluggable MCP Tool Forge (`mcp_tool`)** | `workspace/mcp-tools/<slug>/` | `3200–3299` | Builds a Streamable-HTTP JSON-RPC 2.0 MCP server, runs Seatbelt-sandboxed `testCommand`, tests `tools/list` schema & smoke `tools/call`, reaps any prior process/port for the same `slug`, persists for auto-restart, and **hot-mounts a live `local-agent-bridge` 3D node** wired straight into Biscuit. |
| **Tier 3 — Self-Evolution (`self_evolution`)** | `.observatory-worktrees/evo-<id>` | `4173–4189` (shadow) | Isolated `git worktree` → 4-Stage Warden Verification Gate → `obs-good-*` tag → autonomous `git merge --no-ff` → **15-second Canary Watchdog** with automatic rollback. |

---

## 4-Stage Verification & Canary Loop

```mermaid
flowchart LR
  WT["Isolated git worktree"] --> S1["Stage 1: tsc + build"]
  S1 --> S2["Stage 2: Survival Spine & Tests"]
  S2 --> S3["Stage 3: Shadow Boot + Qwen 4 Vision Critic"]
  S3 -- "Visual/Error Reject" --> WT
  S3 -- "Pass" --> Clean{"Main Tree Clean?"}
  Clean -- "No" --> Pause["Pause: awaiting_clean_tree"]
  Clean -- "Yes" --> Merge["Tag obs-good-* & Merge"]
  Merge --> Canary{"15s Canary Heartbeat?"}
  Canary -- "ok: true" --> Live["Live & Journaled"]
  Canary -- "ok: false / timeout" --> Roll["Tag obs-failed-* & Auto-Rollback"]
```

In 3D space, active missions illuminate **4 concentric verification iris rings** (`static`, `tests`, `shadow`, `canary`) and orbiting diff ribbons around Forge (`src/lib/extensions/plugins/forge-drydock.ts`).

---

## Native MTPLX Coding Loop & 3-Tier Context Manager (`coder.mjs`, `context-manager.mjs`)

- Speaks OpenAI-compatible `POST {baseUrl}/chat/completions` directly to local **MTPLX (`Qwen 4 35B-A3B`)**.
- Supports standard `tool_calls` plus fenced-JSON fallback and `<think>...</think>` stripping.
- **3-Tier Context Manager (`context-manager.mjs`):** Probes live model context limits, compacts both old tool outputs AND old `assistant.tool_calls` `fs_write`/`fs_edit` argument blobs, dynamically shrinks the window on HTTP 400 overflows, and injects a ground-truth `git status --short` + `git diff --stat` re-anchor after compaction.
- Exposes surgical, strictly path-contained tools: `fs_list`, `fs_search`, `fs_read`, `fs_edit`, `fs_write`, `exec_cmd` (under macOS Seatbelt), `git_diff`, and `verify_and_finish` (up to 24 turns / 3 verification cycles).

---

## Immutable Kernel Guard, Seatbelt Sandbox & Survival Spine

Hard-enforced in `coding-sidecar/guard.mjs` and `verifier.mjs` (cannot be bypassed by prompts):

- **Pre-Stage + Staged Kernel Guard:** Validates all dirty worktree files via `git diff --name-only HEAD` + `git ls-files --others` **before** running `tsc`/`npm run build`/`testCommand`, and again on staged files before commit. Blocks Tier 3 writes to `coding-sidecar/**`, `tests/survival-invariants.*`, `src/services/codingBridge.ts`, `src/server/warden-policy.ts`, `src/server/secrets-vault.ts`, `vite.config.ts`, `.git/**`, `.env*`, `**/secrets*`, and `.observatory-evolution/**`.
- **macOS Seatbelt Sandbox (`buildSeatbeltProfile`):** Restricts writes to the mission root + temp directories and denies reads on `.env*`, `.observatory/.vault.key`, `~/.ssh`, `~/.aws`, `~/.kube`, and `~/.gnupg` (placed last so SBPL last-match-wins holds).
- **Safe `execFile("git", ...)` Execution:** All git worktree, commit, merge, tag, and rollback operations use `execFile` with strict `isSafeGitRef()` validation (zero shell interpolation).
- **Optional Sidecar Auth (`OBSERVATORY_SIDECAR_TOKEN`):** Enforces `Authorization: Bearer` across HTTP routes and single-use 60s `POST /api/sse-ticket` tokens for browser `EventSource` (`/api/events?ticket=...`).
- **Stage 2 Mandatory Invariants (`tests/survival-invariants.test.mjs`):** Verifies guard integrity, canary heartbeat & `voiceBridge` wiring, starter node/DAG contracts, and runtime crash isolation of the extension registry.
- **Dirty Working Tree Guard:** If your main checkout has uncommitted human edits, Tier 3 never clobbers them — it preserves the verified branch and pauses in `awaiting_clean_tree`.

---

## Qwen 4 Multimodal Vision Gate (`coding-sidecar/visual-gate.mjs`)

- Launches the worktree's built server on a shadow port (`4173–4189`).
- Captures a **1280×800 WebGL PNG** via local Playwright Chromium (Apple Silicon `--use-angle=metal`, SwiftShader fallback) while collecting `pageerror`, console, and WebGL/shader errors.
- Sends **BEFORE vs. AFTER** screenshots directly to local MTPLX **`Qwen 4 35B-A3B` Vision**.
- Strictly rejects `shader_or_webgl_artifacts`, `hud_overlap_or_clipping`, blank canvases, or runtime errors — feeding `summary` + `fix_instructions` straight back to Forge so it can visually repair its own shader/CSS/Three.js code on the next turn!
- Gracefully degrades to deterministic HTML/build/invariant checks if Playwright Chromium isn't installed or if a text-only model rejects image payloads.

---

## Modular Extension Seams (`src/lib/extensions/`)

Overnight evolutions drop clean standalone plugins into `src/lib/extensions/plugins/*.ts` instead of bloating `isometric-grid.tsx` or `index.tsx`. Every plugin supports `sceneLayer`, `blueprintPattern`, and `hudWidget` hooks, auto-discovered via Vite eager glob (`import.meta.glob`), and crash-isolated in `try/catch` so a broken plugin auto-disables itself without touching the 60 fps scene.

**22 live plugins** already power Observatory's visual atmosphere and mechanics — including `epistemic-tension` (**3D Probability Orrery**), `holodeck-timelines`, `idea-shards`, `memory-patina`, `observatory-dome`, `circadian-atmosphere` (with a warm tungsten 2 AM task lamp during Dream Mode), `hero-microworlds`, `memory-sky`, `forge-drydock`, `artifact-monoliths`, `data-baton`, `ballistic-pin`, `warden-shield`, `ghost-rehearsal`, `approval-gate-beacons`, `council-arcs`, `time-machine-diff`, `module-shells`, `focus-eclipse`, and `g2-reticle`. See the complete catalog in **[docs/architecture.md](architecture.md)**.

---

## Overnight Dream Mode (`coding-sidecar/dreamer.mjs`)

Toggle Dream Mode from the top **`☾ Dream`** pill, inside the Task Deck (`T`), or by voice (*"Turn on Dream Mode for tonight"*).

### Balanced 4-Cycle Anti-Entropy Rhythm

| Cycle (`cycleIndex % 4`) | Focus | Guardrails |
| --- | --- | --- |
| **0 — Capability Forge** | Tier 2 MCP tools or Tier 1 artifacts | Avoids duplicating existing tools in `journal.jsonl` |
| **1 — Visual & Spatial 3D** | Visually grounded Tier 3 upgrades | Prefers `src/lib/extensions/plugins/*.ts`; judged by Qwen 4 Vision |
| **2 — Functional** | Pipelines, diagnostics, glasses, UI | Focused diff (`<= maxDiffLines`) |
| **3 — Consolidation** | Cleanup, tests, warnings, refactoring | **Zero new features allowed!** |

Every cycle runs **Dreamer (3 proposals) → Warden Critic (anti-oscillation, duplicate check, `impact >= 7 && risk <= 5`) → Forge**. Results, vision scores, and archived PNG frames persist in `.observatory-evolution/` (`journal.jsonl`, `roadmap.json`, `snapshots/`).

- **Closed-Loop I&W Blind-Spot Sensor Queue (`POST /api/dream/roadmap`):** When Biscuit encounters a Hollow Unknown Pedestal (`missingSignals`) whose public source needs custom HTML/CSV/paginated parsing, `os_queue_sensor_roadmap` appends a high-priority Tier 2 MCP sensor spec into `.observatory-evolution/roadmap.json`. Overnight Dream Mode picks it up during the `capability` cycle, hot-mounts the new MCP server, and automatically drains the completed item from `roadmap.json` upon promotion.

When `quietHoursVoice` is ON, overnight completions stay silent and feed directly into:
- **Morning Briefing:** Spoken cleanly via `voice-sidecar`'s `start_text_turn` (*"Good morning — what did you evolve last night?"*).
- **Morning Reel:** Trigger from the header menu to glide the camera through archived overnight stops while `data-baton.ts` levitates each actual overnight PNG snapshot billboard right above the board.

### Optional: Enable Full Playwright WebGL Screenshots

```bash
npm i -D playwright
npx playwright install chromium
```
