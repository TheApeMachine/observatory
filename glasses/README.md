# Observatory · Even Realities G2 integration

Live Observatory workspace (agent graph, tasks, incidents) rendered on Even
Realities G2 smart glasses: a 2.5D isometric scope with animated packets and
status lamps, a vitals radar, a catalog list, plus a glanceable Dashboard
widget. Built as one Even Hub app (Plugin + Widget) in this folder, with a
relay that carries live state from the main Observatory app.

```
Observatory web app (browser)          G2 app (phone WebView → glasses)
┌─────────────────────────┐            ┌──────────────────────────────┐
│ src/routes/index.tsx    │  POST push │ glasses/ (this folder)       │
│  startGlassesPublisher ─┼───────────►│  plugin: iso scene + HUD     │
│                         │            │  widget: dashboard card      │
└─────────────────────────┘            └──────────────────────────────┘
              relay/server.mjs (node, :3010)
              GET /api/glasses/state   ← plugin polls (5 s)
              GET /api/glasses/widget  ← native widget fetch
```

Without the relay everything still runs on a built-in simulated workspace
(demo mode), so the app is fully usable in the simulator and on hardware with
no server at all.

## Layout

| Path | What it is |
| --- | --- |
| `app.json` | Even Hub manifest (`com.theapemachine.observatoryg2`) |
| `src/render/` | 2.5D renderer: isometric projection, prism/lamp/packet drawing, 3×5 pixel font, 16-level quantizer with gradient-only dithering |
| `src/glasses/controller.ts` | SDK bridge: page lifecycle, frame scheduler (serialized tile sends), input routing, contextual menu, IMU, persistence |
| `src/glasses/core.ts` | Shared state + frame production (data source, view, selection, feed) |
| `src/data/` | Workspace model, demo simulation, relay polling with fallback |
| `src/phone/` | Phone-side control UI (also the no-host preview mode) |
| `public/widget/` | Dashboard widget: `manifest.json`, `layout.json`, `fixture.json`, `icon.png` |
| `relay/server.mjs` | Zero-dependency relay (push/state/widget endpoints, CORS open) |
| `relay/publisher.ts` | Imported by the main app (`src/routes/index.tsx`) to push snapshots |
| `scripts/` | `frames` (headless PNG renders), `icon` (widget icon), `probe-shot` (simulator screenshot → viewable grayscale) |

## Run it

```bash
cd glasses
npm install            # own node_modules; the parent repo stays on pnpm
npm run dev            # vite dev server on :5173 (host-exposed)
npm run sim            # official simulator → glasses window + webview
```

On real glasses:

```bash
npm run build
npx evenhub qr --url http://<your-lan-ip>:5173/
# Even Realities app → Even Hub → profile → Developer hub → scan QR
```

Package for install/beta:

```bash
npm run build
npx evenhub pack app.json dist -o observatory-g2.ehpk --sdk-ver 0.0.16
npx evenhub login && npx evenhub create observatory-g2.ehpk --name "Observatory G2"
```

## Controls (glasses)

| Input | Action |
| --- | --- |
| Swipe up/down | Move feed focus (native list scroll) |
| Click | Select focused node/task → iso scene highlights it, detail card updates |
| Double click | System exit dialog (`shutDownPageContainer(1)`, root-page contract) |
| Tap + hold | Contextual menu: view switch / refresh / head-track / relay sync |
| Head track (menu) | IMU-driven parallax on the iso board (ambience, not navigation) |

Phone side (webview or plain browser at `:5173`): live mirror of the glasses
page, view/fps/head-track controls, relay URL + mode, device battery, exit.

## Views

- **SCOPE** — isometric board: nodes as extruded prisms (height = load),
  protocol traces with traveling packets, status lamps using the mockup's
  blink patterns (crit 0.34 s, warn 0.9 s, busy 1.8 s), selection ring +
  brackets, detail card with meter/metrics/protocols/last event.
- **VITALS** — radar sweep with blips per node, runtime block meters,
  task strip.
- **CATALOG** — full-height feed list (nodes → tasks → incidents).

## How the hardware constraints are met

The G2 SDK has no CSS, no DOM, no animation primitives: 576×288 canvas,
16-level green, ≤4 image containers (each ≤288×144 on SDK 0.0.16), ≤8 text
containers, one input-capturing container, no concurrent image sends.

- The 576×144 scene strip is tiled as **two 288×144 image containers**;
  frames are rendered at 2× supersample, box-downsampled, quantized to 16
  levels (Bayer dithering only where the source has real gradients, so flat
  art stays clean), packed as 8-bit greyscale rows and sent via
  `updateImageRawData`, **serialized** with adaptive pacing (measured send
  EMA gates the next frame; queue depth 1, stale frames dropped).
- Live numbers live in a **text container** updated with
  `textContainerUpgrade` (flicker-free), not in the scene.
- The feed is a **native list container** (input capture). Lists can't
  update in place, so the page rebuilds only when feed *content* changes
  (status transitions), debounced 1.5 s.
- Contextual menu is re-declared on every rebuild (it's replaced wholesale).
- `zOrderIndex` set on every container (all-or-nothing firmware rule).
- Root double-tap calls `shutDownPageContainer(1)` (QA requirement).

## Live data (relay)

```bash
node relay/server.mjs          # :3010 (GLASSES_RELAY_PORT to override)
```

The main app already pushes snapshots (`startGlassesPublisher` in
`src/routes/index.tsx`, throttled to 2 s, silent when the relay is down).
In the phone UI set mode = `relay` and the relay URL (your machine's LAN IP,
e.g. `http://192.168.1.20:3010`); it persists via bridge localStorage.

For on-device plugin fetches the origin must also be listed in
`app.json` → `permissions[network].whitelist` (full origin, one per entry;
the whitelist is an Even-side gate, **not** a CORS bypass — the relay sends
`Access-Control-Allow-Origin: *`).

Widget endpoint: replace `http://localhost:3010/api/glasses/widget` in
`public/widget/manifest.json` with a phone-reachable origin (HTTPS required
for release packages), then rebuild.

## Voice input (glasses MIC → Observatory)

The G2 microphone is wired into the Observatory voice-input pipeline:

```
Observatory app (mic button, source = 🕶 glasses)
  → POST relay /api/voice/command {action:"arm"}
G2 plugin polls the relay → bridge.audioControl(true, AudioInputSource.Glasses)
  → PCM frames (onEvenHubEvent → audioEvent.audioPcm) → base64 chunks
  → POST relay /api/voice/audio → relay buffers one session
session end (manual / 2.5 s silence / 12 s no-speech / 60 s cap)
  → relay writes WAV (relay/voice-dump/) → STT → GET /api/voice/status
Observatory polls status → transcript → enqueueUserGoal(fromVoice: true)
```

- Three triggers for the same session: the Observatory mic button (source
  toggle 🎙/🕶 sits next to it), the phone UI **VOICE INPUT** panel, and the
  glasses contextual menu (**Voice: start/stop**). The glasses status bar
  shows `● REC <s>` while a session is live.
- STT engine (first hit wins, all optional via env on the relay):
  `GLASSES_STT_CMD` (shell command, `$FILE` → wav path), whisper.cpp
  (`whisper-cli` on PATH + a `ggml-*.bin` in `~/models`; override with
  `GLASSES_WHISPER_BIN` / `GLASSES_WHISPER_MODEL`), or an OpenAI-compatible
  `/audio/transcriptions` endpoint (`GLASSES_STT_URL`, `GLASSES_STT_MODEL`,
  `GLASSES_STT_API_KEY`). With no engine, audio is still dumped to WAV.
- PCM is assumed **16-bit signed LE mono**. The SDK does not document the
  sample rate — if transcripts sound chipmunked/demonic set `GLASSES_VOICE_SR`
  (default 16000) and inspect a dumped WAV.
- On hardware the relay origin must be in `app.json →
  permissions[network].whitelist` (same Even-side gate as the state endpoint).
- Headless verification without hardware: `npm run voice-test` (relay must be
  running; drives the real `GlassesMic` class through arm → stream →
  VAD-end → STT with a `say`-generated utterance).

## Dashboard widget

Card (352×288) + Expanded (576×288), three shared text bindings
(`title` / `summary` / `detail`), 300 s refresh. Preview: Even Realities app
→ Even Hub → Developer hub → **Widget preview** → scan the QR from a running
dev server (the simulator does *not* preview widgets). `defaultData` and
`fixture.json` keep both views populated before the relay has data.
`icon.png` is a 24×24 monochrome dome glyph built from 2×2 blocks
(regenerate: `npm run icon`).

## Verification already done

- Headless renders (`npm run frames` → `out/frames/*.png`) for scope/vitals.
- Full loop through the official simulator + its HTTP automation API:
  boot → ready marker → click select (card + brackets + list border) →
  contextual menu (4 custom items) → menu-driven view switches
  (scope/vitals/catalog) → double-tap exit. Zero console errors/warnings.
- `updateImageRawData` with raw 8-bit greyscale `number[]` decodes correctly
  in the simulator (the format the SDK README documents).
- Relay endpoints exercised with curl (push/state/widget/503/CORS).
- Parent app: `tsc --noEmit` clean, `pnpm build` clean with the publisher
  import in place.

Still to confirm on hardware: image send latency/tearing between the two
tiles, IMU parallax feel, list focus rendering, real-device font glyphs.

## Known compromises

- 16-level monochrome: the mockup's six color families become brightness/
  pattern differences (top-face glyphs, lamp blink cadence).
- Animation is frame-streamed, so effective fps is limited by BLE send
  pacing (~2–4 fps for the full scene); the scheduler adapts instead of
  dropping frames.
- In-scene labels use an embedded 3×5 pixel font (the firmware LVGL font is
  not reachable from our renderer); primary reading stays in text containers.