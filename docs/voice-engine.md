# Collaborative Voice Engine (`voice-sidecar/`)

Observatory uses a **100% local, CPU-only Pipecat + Kyutai Pocket TTS + faster-whisper** full-duplex voice engine connected to SolidJS via **RTVI over protobuf WebSockets** (`http://127.0.0.1:8765`), freeing 100% of Apple Silicon GPU/Metal memory for local LLMs.

> **Zero OS TTS Guarantee:** `src/lib/audio-mixer.ts` contains zero `window.speechSynthesis` fallback. Every Master Core sentence and sub-agent alert routes strictly through local **Kyutai Pocket TTS** (or a soft Web Audio chime if the sidecar is offline).

---

## Real-Time Pipecat Pipeline

```mermaid
flowchart LR
  Mic["Mac Mic (20Hz AEC Prime) / Even G2 Mic"] --> WS["RTVI Protobuf WebSocket (/ws)"]
  WS --> VAD["Silero VAD + Smart Turn v3.2 (CPU)"]
  VAD --> STT["faster-whisper base.en INT8 (CPU, 3s Lead-In)"]
  STT --> Gate["VoiceCommandGate (yes/no/stop/wait)"]
  Gate --> LLM["ObservatoryChatLLMService (Native OpenAI Tools + Thinking Filter)"]
  LLM --> TTS["Kyutai Pocket TTS 24 kHz (Clause-First, 15 Voices)"]
  TTS --> Mixer["ObservatoryAudioMixer Ring Buffer + 6 ms Barge-In Fade"]
  Mixer --> Lip["52-Blendshape Lip-Sync + 3D Voice Ribbon"]
  LLM -. "RTVI Tool Relay" .-> Tools["25+ Native Observatory OS Tools"]
  VAD -. "turn_metrics" .-> Flame["Flamegraph & Latency Drawer"]
```

---

## Speech Stack (CPU-Only, Zero GPU Contention)

| Layer | Default Model / Engine | Purpose |
| --- | --- | --- |
| **Transport & Pipeline** | **Pipecat `1.12.0`** + `@pipecat-ai/client-js` / `websocket-transport` | Proven full-duplex RTVI protobuf framing, barge-in, auto-summarization, and latency observers. |
| **VAD & Turn Detection** | **Silero VAD** + **Pipecat Smart Turn v3.2** (CPU ONNX) | Distinguishes mid-thought pauses from finished turns with `min_volume=0.5` for quiet AEC barge-in. |
| **STT (Speech-to-Text)** | **`Systran/faster-whisper-base.en`** (CTranslate2 INT8 CPU) | Fast greedy transcription with 3.0s AEC-aware lead-in buffer (`speech_onset`) so opening words aren't clipped. |
| **TTS (Master & Agents)** | **Kyutai Pocket TTS (`pocket-tts==2.1.0`)**, 15 English voices | Natural 24 kHz streaming synthesis on CPU (`alba` Master OS, `charles` Biscuit, `george` Warden, `eve` Alerts, `jane` Scouts, `michael` Sparky), serialized across live streaming and `POST /tts` via shared `engines._synth_lock`. |
| **KV-Cache Grounding** | **`ObservatoryChatLLMService` (`pipeline.py`)** | Keeps `messages[0]` static across turns, injects `LIVE WORKSPACE BRIEFING` (including active forecasts & rolling Brier Skill Score) + `query_os_context()` ephemerally onto the final user message, and skips re-injection on `role == "tool"` follow-ups. |
| **Native Tool Calling** | **OpenAI Function Calling via RTVI `ToolRelay`** | 25+ live OS tools including `os_forecast_ledger` (`list`, `open_portal`, `holodeck`, `log_pilot_estimate`, `log_premortem`, `run_cycle`), `os_epistemic_map`, `os_holodeck_simulate`, `os_cognitive_mirror`, `os_vision_glance`, `os_inspect_workspace`, `os_delegate_goal`, `os_remember`, `os_recall`, `os_focus_camera`, `os_convene_council`, `os_tidy_board`, `os_approve_pending`, `os_web_search`, and `os_start_briefing`. |
| **Reasoning Filter** | **`ThoughtSplitter` + `ThinkingTurn`** | Never speaks `reasoning_content` or `<think>...</think>` blocks; enforces configurable thinking budget with `/no_think` direct retry. |

---

## 15 Built-In Kyutai Pocket TTS Voices

`alba` (default), `anna`, `azelma`, `charles`, `eponine`, `eve`, `fantine`, `george`, `jane`, `javert`, `marius`, `mary`, `michael`, `paul`, `vera`.

The 6 core Observatory cast voices (`alba`, `charles`, `george`, `eve`, `jane`, `michael`) are pinned with SHA-256 verification and downloaded automatically on first start to `~/.cache/observatory-voice/models`. The remaining 9 voices download on demand (~6–8 MB each) when selected or previewed.

---

## Browser Audio & AEC Priming

- **Capture Worklet (`public/audio/capture-worklet.js`):** Emits clean 20 ms Float32 mono blocks downsampled to 16 kHz Int16 512-sample frames via `StreamResampler` (with `ScriptProcessorNode` fallback).
- **20 Hz `-36 dBFS` AEC Settle Tone & `FirstSpeechGuard`:** Primes browser echo cancellation before the first assistant reply so speaking over the very first sentence barges in reliably without self-echo.
- **60s Pre-Connect Buffer (`HeldAudio`):** Audio spoken immediately after clicking mic is buffered and streamed smoothly once `/ws` connects.
- **Playback Worklet (`public/audio/pcm-playback.worklet.js`):** Preserves Observatory's lock-free 6-second ring buffer, 6 ms barge-in fade, alert/room-tone ducking (tracking `userMicEnabled` separately from `isDucked` so finishing an alert never unmutes a manually muted user), and 52 ARKit blendshape lip-sync.
- **Zero-LLM Approval Commands (`VoiceCommandGate`):** Standalone `"yes"` / `"no"` / `"stop"` commands during armed Ghost Proposals or `ApprovalGate` packets release or reject packets directly via `pipelineEngine.approveGate` / `rejectGate` without burning an LLM turn.
- **No Daily/Sentry Bundling:** `vite.config.ts` aliases `@daily-co/daily-js` to `src/services/voice-no-daily.ts`.

---

## HTTP & WebSocket API (`http://127.0.0.1:8765`)

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/health` | `GET` | Liveness, engine state (`loading` / `ready` / `error`), voice catalog, presets |
| `/voices` | `GET` | Full 15-voice Pocket TTS catalog with install status and attributions |
| `/session` | `POST` | Validates `SessionConfig`, ensures voice is installed, returns one-use `{ wsUrl, token }` |
| `/ws?token=...` | `WS` | RTVI protobuf full-duplex session handled by Pipecat `PipelineWorker` |
| `/tts` · `/speak` | `POST` | Synthesizes short sub-agent/alert text to 24 kHz mono WAV |
| `/sample` | `POST` | Plays `"Hello. This is how I sound when I answer you."` for any voice |

---

## Environment Variables (`voice-sidecar/start.sh`)

| Variable | Default | Description |
| --- | --- | --- |
| `VOICE_HOST` / `VOICE_PORT` | `127.0.0.1` / `8765` | Sidecar bind host and port |
| `OBSERVATORY_VOICE_MODELS_DIR` | `~/.cache/observatory-voice/models` | Local model & voice embedding directory |
| `OBSERVATORY_VOICE_DEFAULT` | `alba` | Default Master OS voice |
| `OBSERVATORY_VOICE_STT_THREADS` | *(auto: half CPU cores, max 4)* | CPU thread cap for `faster-whisper` |
