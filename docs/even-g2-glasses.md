# Even Realities G2 Companion Integration (`glasses/`)

Observatory treats the **Even Realities G2** smart glasses as a first-class hardware viewport, approval controller, and wireless voice input — respecting every real display, container, and BLE bandwidth constraint.

---

## Bidirectional Relay Loop

```mermaid
flowchart LR
  OS["Observatory Web OS (:3000)"] -- "Graph, Headlines, VOX Captions & pendingApproval" --> Relay["glasses/relay (:3010)"]
  Relay -- "2×2 Bayer-Dithered Tiles (576×288)" --> G2["Even Realities G2 Glasses"]
  G2 -- "Menu: Approve / Reject / Sky View / Poll" --> Relay
  G2 -- "90 ms PCM Audio Frames" --> Relay
  Relay -- "SSE /api/voice/stream → 24 kHz PCM" --> Voice["voice-sidecar (:8765)"]
  Relay -- "os_command" --> OS
```

When G2 sync is active, Observatory projects a phosphor-green **G2 Operator Lock Reticle** (`src/lib/extensions/plugins/g2-reticle.ts`) around your currently focused node on the 3D desktop board.

---

## On-Device HUD Views (`576×288`)

| Scope View (`SCOPE`) | Vitals View (`VITALS`) |
| --- | --- |
| ![Even Realities G2 SCOPE view displaying the monochrome green isometric 3D board and Biscuit inspection card](screenshots/Screenshot%202026-12-21%20at%2008.14.43.png) | ![Even Realities G2 VITALS view displaying a sweeping radar scope, tokens/s, latency, alerts, and task feed](screenshots/Screenshot%202026-12-21%20at%2008.15.54.png) |

- **`SCOPE` View:** Live monochrome green isometric projection of the 3D node graph (`LLM`, `TASK`, `VOX`, `BLD`, `GRD`, `GLB`, `MEM`, `UP`) alongside an active node/agent telemetry card showing load, step count, protocol, and status.
- **`VITALS` View:** Sweeping radar scope paired with live `TOKENS/S`, `LATENCY`, `ALERTS`, task queue progress, active feed sector indicators, and a crisp 1-line monochrome **Forecast Glint** (`forecastGlint`, e.g. `KP>=G3 45% +18PP · 2D`) highlighting the highest-velocity active I&W hypothesis.
- **`VOX` View & Captions:** Dedicated voice view in the phone companion (`glasses/src/phone/App.tsx`) synced with live `voxCaption` (`user`, `reply`, `level`), while `VOX` / `ARCH` HUD status banners (including cumulative 24h `|Δp| ≥ 15pp` multi-domain forecast shifts and deterministic tripwire hits) push directly from Observatory via `POST /api/glasses/hud-status`.

---

## On-Device Actions & Human-in-the-Loop Approvals

The G2 menu (`glasses/src/glasses/controller.ts`) sends live OS commands straight back to Observatory:

- **`Approve pending` / `Reject pending`:** Authorize or block paused `approval-gate` packets or Warden `ghost-proposal` blueprints right from your glasses (`pendingApproval` published via `glasses/relay/publisher.ts`).
- **`Toggle Sky View`:** Switch into/out of the overhead **Memory Sky** constellation perspective.
- **Poll All / Focus Node / Fire Node:** Trigger upstream refreshes or spotlight specific nodes on the board.

---

## Hardware-Respecting Rendering Architecture

- **2×2 Tile Budget:** Renders within the G2's 4-container / `288×144` limit using four `288×131` tiles.
- **Dirty-Tile Diffing & Serialized Flushes:** Only changed tiles transmit over the relay with EMA-paced serialization.
- **Variance-Gated Bayer 4×4 Dithering:** Flat monochrome fills stay razor-crisp while shaded gradients dither cleanly.
- **Custom 3×5 Pixel Font:** Crisp readable typography even at compact HUD sizes.
- **Startup-Page-Before-Mic Ordering:** Ensures reliable BLE audio initialization.
- **Incidents First:** `glasses/src/glasses/core.ts` prioritizes open alerts ahead of catalog truncation so critical incidents are never silently dropped.
- **Per-Canvas Scan-Wipe Isolation:** Transition scan-wipe state in `glasses/src/render/scene.ts` is keyed per canvas via `WeakMap` so the phone mirror and glasses controller never contend over wipe frames.
- **Optional LAN Auth (`OBSERVATORY_GLASSES_TOKEN`):** Set `OBSERVATORY_GLASSES_TOKEN` to require a Bearer header or `?token=` query parameter on `POST /api/glasses/command`.

---

## Hot-Swappable Glasses Microphone

Click the mic-source toggle (`🕶`) in Observatory's bottom comms dock to stream the G2's built-in microphones directly through the relay SSE endpoint (`/api/voice/stream`):

1. `glasses/src/glasses/audio.ts` flushes compact audio frames (`2560` bytes / `90 ms`) to the local relay.
2. `src/services/voiceBridge.ts` resamples incoming PCM to **16 kHz mono signed 16-bit LE** and pipes it straight into the exact same `voice-sidecar` Silero VAD + Smart Turn v3.2 + `faster-whisper` + Kyutai Pocket TTS pipeline as the Mac mic.
3. Live mic levels reflect back in the UI, and replies play out smoothly through Observatory's audio mixer while Master Core lip-syncs in 3D.

---

## Running the Relay & Companion App

```bash
# Start just the G2 relay (included automatically in `pnpm dev`)
pnpm dev:relay

# Typecheck the standalone glasses package
cd glasses && npx tsc --noEmit
```
