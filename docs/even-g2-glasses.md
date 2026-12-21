# Even Realities G2 Companion Integration (`glasses/`)

Observatory treats the **Even Realities G2** smart glasses as a first-class hardware viewport and wireless voice input — respecting every real display, container, and BLE bandwidth constraint.

---

## On-Device HUD Views (`576×288`)

| Scope View (`SCOPE`) | Vitals View (`VITALS`) |
| --- | --- |
| ![Even Realities G2 SCOPE view displaying the monochrome green isometric 3D board and Biscuit inspection card](screenshots/Screenshot%202026-12-21%20at%2008.14.43.png) | ![Even Realities G2 VITALS view displaying a sweeping radar scope, tokens/s, latency, alerts, and task feed](screenshots/Screenshot%202026-12-21%20at%2008.15.54.png) |

- **`SCOPE` View:** Live monochrome green isometric projection of the 3D node graph (`LLM`, `TASK`, `VOX`, `BLD`, `GRD`, `GLB`, `MEM`, `UP`) alongside an active node/agent telemetry card showing load, step count, protocol, and status.
- **`VITALS` View:** Sweeping radar scope paired with live `TOKENS/S`, `LATENCY`, `ALERTS`, task queue progress, and active feed sector indicators.
- **`VOX` / `ARCH` Status Reflection:** Voice transcripts, active planning steps, and completion notices push live from Observatory to the glasses HUD via `POST /api/glasses/hud-status`.

---

## Hardware-Respecting Rendering Architecture

- **2×2 Tile Budget:** Renders within the G2's 4-container / `288×144` limit using four `288×131` tiles.
- **Dirty-Tile Diffing & Serialized Flushes:** Only changed tiles transmit over the relay with EMA-paced serialization.
- **Variance-Gated Bayer 4×4 Dithering:** Flat monochrome fills stay razor-crisp while shaded gradients dither cleanly.
- **Custom 3×5 Pixel Font:** Crisp readable typography even at compact HUD sizes.
- **Startup-Page-Before-Mic Ordering:** Ensures reliable BLE audio initialization.
- **Incidents First:** `glasses/src/glasses/core.ts` prioritizes open alerts ahead of catalog truncation so critical incidents are never silently dropped.

---

## Hot-Swappable Glasses Microphone

Click the mic-source toggle (`🕶`) in Observatory's bottom comms dock to stream the G2's built-in microphones directly through the relay SSE endpoint (`/api/voice/stream`):

1. `glasses/src/glasses/audio.ts` flushes compact audio frames (`2560` bytes / `90 ms`) to the local relay.
2. `src/services/voiceBridge.ts` resamples incoming PCM to **24 kHz mono signed 16-bit LE** and pipes it straight into the exact same `voice-sidecar` Silero VAD + Smart Turn v3.2 + Parakeet v3 pipeline as the Mac mic.
3. Live mic levels reflect back in the UI, and replies play out smoothly through Observatory's audio mixer while Master Core lip-syncs in 3D.

---

## Running the Relay & Companion App

```bash
# Start just the G2 relay (included automatically in `pnpm dev`)
pnpm dev:relay

# Typecheck the standalone glasses package
cd glasses && npx tsc --noEmit
```
