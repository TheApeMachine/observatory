# Forge Coding Agent, Vision Gate & Overnight Dream Mode

`coding-sidecar/` runs **outside Vite/Nitro** on `http://127.0.0.1:8766` (zero extra npm dependencies — pure Node ESM). Keeping the supervisor external ensures that even if a self-edit crashes the frontend bundle, `coding-sidecar` stays alive and automatically restores the last known-good git commit.

---

## 3-Tier Forge Capability Architecture

| Tier | Workspace | Port Range | Verification & Outcome |
| --- | --- | --- | --- |
| **Tier 1 — Artifact Forge (`artifact`)** | `workspace/artifacts/<slug>-<id>/` | `3300–3399` | Isolated git-initialized folder. Runs `testCommand` + optional managed HTTP preview server health probe. |
| **Tier 2 — Hot-Pluggable MCP Tool Forge (`mcp_tool`)** | `workspace/mcp-tools/<slug>/` | `3200–3299` | Builds a Streamable-HTTP JSON-RPC 2.0 MCP server, tests `tools/list` schema & optional smoke `tools/call`, persists for auto-restart, and **hot-mounts a live `local-agent-bridge` 3D node** wired straight into Biscuit. |
| **Tier 3 — Self-Evolution (`self_evolution`)** | `.observatory-worktrees/evo-<id>` | `4173–4189` (shadow) | Isolated `git worktree` → 4-Stage Warden Verification Gate → `obs-good-*` tag → autonomous `git merge --no-ff` → **15-second Canary Watchdog** with automatic rollback. |

---

## Native MTPLX Coding Loop (`coding-sidecar/coder.mjs`)

- Speaks OpenAI-compatible `POST {baseUrl}/chat/completions` directly to local **MTPLX (`Qwen 4 35B-A3B`)**.
- Supports standard `tool_calls` plus fenced-JSON fallback and `<think>...</think>` stripping.
- Compacts older large tool outputs while keeping the latest 6 tool turns verbatim so local 35B-A3B stays fast and sharp.
- Exposes surgical, strictly path-contained tools: `fs_list`, `fs_search`, `fs_read`, `fs_edit`, `fs_write`, `exec_cmd`, `git_diff`, and `verify_and_finish` (up to 24 turns / 3 verification cycles).

---

## Immutable Kernel Guard & Survival Spine

Hard-enforced in `coding-sidecar/guard.mjs` (cannot be bypassed by prompts):

- Blocks Tier 3 writes to `coding-sidecar/**`, `tests/survival-invariants.*`, `src/services/codingBridge.ts`, `.git/**`, `.env*`, `**/secrets*`, and `.observatory-evolution/**`.
- Blocks `preinstall`, `postinstall`, and `prepare` lifecycle hooks inside `package.json`.
- **Stage 2 Mandatory Invariants (`tests/survival-invariants.test.mjs`):** Verifies guard integrity, canary heartbeat & `voiceBridge` wiring, starter node/DAG contracts, and runtime crash isolation of the extension registry.
- **Dirty Working Tree Guard:** If your main checkout has uncommitted human edits, Tier 3 never clobbers them — it preserves the verified branch and pauses in `awaiting_clean_tree`.

---

## 4-Stage Warden Verification Gate & Qwen 4 Vision Critic

1. **Static Integrity:** `npx tsc --noEmit` + full production build (`npm run build`).
2. **Automated Tests & Survival Spine:** Runs `tests/survival-invariants.test.mjs` plus any mission test command.
3. **Shadow Boot + Multimodal Vision Gate (`coding-sidecar/visual-gate.mjs`):**
   - Launches the worktree's built server on a shadow port (`4173–4189`).
   - Captures a **1280×800 WebGL PNG** via local Playwright Chromium (Apple Silicon `--use-angle=metal`, SwiftShader fallback) while collecting `pageerror`, console, and WebGL/shader errors.
   - Sends **BEFORE vs. AFTER** screenshots directly to local MTPLX **`Qwen 4 35B-A3B` Vision**.
   - Strictly rejects `shader_or_webgl_artifacts`, `hud_overlap_or_clipping`, blank canvases, or runtime errors — feeding `summary` + `fix_instructions` straight back to Forge so it can visually fix its own shader/CSS/Three.js code on the next turn!
   - Gracefully degrades to deterministic HTML/build/invariant checks if Playwright Chromium isn't installed or if a text-only model rejects image payloads.
4. **Autonomous Merge & 15-Second Canary Watchdog:**
   - Tags `obs-good-<timestamp>-<shortHash>` and updates `refs/observatory/last-known-good`.
   - Merges cleanly into the live checkout and waits up to 15 s for `POST /api/canary/heartbeat { commitHash, ok: true }` from the live browser (checked on **both** fresh page `onMount` **and** SSE `self_evolution_merged`).
   - On `ok: false` or timeout: tags `obs-failed-<id>`, runs `git reset --hard <preMergeRef>`, cleans only newly created untracked files inside safe source roots, and announces recovery.

---

## Modular Extension Seams (`src/lib/extensions/`)

Overnight evolutions drop clean standalone plugins into `src/lib/extensions/plugins/*.ts` instead of bloating `isometric-grid.tsx` or `index.tsx`. Every plugin supports `sceneLayer`, `blueprintPattern`, and `hudWidget` hooks, auto-discovered via Vite eager glob (`import.meta.glob`), and crash-isolated in `try/catch` so a broken plugin auto-disables itself without touching the 60 fps scene.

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

When `quietHoursVoice` is ON, overnight completions stay silent and feed directly into Master Core's **Morning Briefing** (*"Good morning — what did you evolve last night?"*).

### Optional: Enable Full Playwright WebGL Screenshots

```bash
npm i -D playwright
npx playwright install chromium
```
