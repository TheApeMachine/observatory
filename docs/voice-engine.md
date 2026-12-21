# Collaborative Voice Engine (`voice-sidecar/`)

Observatory replaces generic browser STT and robotic OS TTS (`say` / `window.speechSynthesis`) with a **100% local, serialized Apple Silicon MLX conversational voice engine** (`duplex_cascade`) connected to SolidJS over `ws://127.0.0.1:8765`.

> **Zero OS TTS Guarantee:** `src/lib/audio-mixer.ts` contains zero `window.speechSynthesis` fallback. Every Master Core sentence and sub-agent alert routes strictly through local neural MLX TTS (or a soft Web Audio chime if the sidecar is offline).

---

## Real-Time Cascade

```mermaid
flowchart LR
  Mic["Mac Mic / Even G2 Mic"] --> VAD["300 ms Pre-Roll + Silero VAD (CPU)"]
  VAD --> Turn["Smart Turn v3.2 (INT8 ONNX)"]
  Turn --> ASR["Parakeet v3 STT (MLX)"]
  ASR --> Brain["Two-Layer MTPLX Mind (Qwen 4 35B-A3B)"]
  Brief["start_text_turn (Briefings)"] --> Brain
  Brain --> TTS["Qwen3-TTS (Master) / Kokoro-82M (Agents)"]
  TTS --> Worklet["AudioWorklet Ring Buffer + 6 ms Barge-In Fade"]
  Worklet --> Lip["52-Blendshape Lip-Sync + 3D Voice Ribbon"]
  Turn -. "turn_metrics" .-> Flame["Flamegraph & Latency Drawer"]
```

---

## Speech Stack

| Layer | Default Model / Engine | Purpose |
| --- | --- | --- |
| **Pre-Roll & VAD** | 300 ms ring buffer + **Silero VAD** (CPU ONNX, adaptive RMS+ZCR fallback) | Never clips the opening syllable; runs on CPU with zero GPU contention. |
| **Semantic Turn Detection** | **Pipecat Smart Turn v3.2** (`smart-turn-v3.2-cpu.onnx`, INT8 ONNX on CPU) | Pure-numpy 80-bin Whisper log-mel spectrogram `(1, 80, 800)` distinguishes mid-thought pauses from finished turns. |
| **STT (Speech-to-Text)** | **`mlx-community/parakeet-tdt-0.6b-v3`** (`parakeet-mlx`) | Near-instant transcription with punctuation/capitalization; falls back cleanly to `mlx-audio` STT or `mlx-whisper`. |
| **Master OS TTS** | **`mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit`** (`mlx-audio`) | Warm, expressive conversational voice; auto-falls back to `Kokoro-82M-bf16` if weights fail to load. |
| **Sub-Agent / Alert TTS** | **`mlx-community/Kokoro-82M-bf16`** (`POST /tts`) | Ultra-fast distinct cast voices (`am_adam` Biscuit, `bm_george` Warden, `bf_emma` Alerts, `af_sky` Scouts). |
| **Conversational Brain** | **Local MTPLX (`Qwen 4 35B-A3B`)** | Two-Layer Mind synced automatically from the board's primary LLM node. |

---

## Zero-Chop Audio & Thread Safety

- **Single-Process Serialized MLX:** All GPU inference (Parakeet STT, Qwen3-TTS, Kokoro) runs strictly through one shared `threading.Lock` + single-worker `ThreadPoolExecutor` so Metal command buffers never collide.
- **Capture Worklet (`public/audio/pcm-processor.worklet.js`):** Applies a real one-pole anti-alias low-pass filter, carries `prevSample` seamlessly across 128-sample Web Audio blocks, and emits tight **40 ms (`960`-sample) 24 kHz Int16 PCM** frames.
- **Playback Worklet (`public/audio/pcm-playback.worklet.js`):** Lock-free 6-second circular ring buffer (`144,000` samples), fractional resampling (`24 kHz -> 44.1/48 kHz`), **120 ms jitter cushion** (bypassed on `eos` for short replies), 6 ms linear fade-out on barge-in `flush`, 4 ms fade-out on underrun, and ~15 Hz `{ speaking, bufferedMs, playedMs }` telemetry.
- **Backchannel-Aware Barge-In & Spoken-Truth History:** Short bursts (`< 180 ms`) and backchannels (`"mhm"`, `"yeah"`, `"got it"`) won't cut off Master Core. Sustained speech interrupts cleanly, flushes the worklet with a 6 ms ramp, and truncates the saved assistant message to roughly what you *actually heard* (`[interrupted]`).

---

## Two-Layer Collaborative Mind (`voice-sidecar/brain.py`)

1. **Layer 1 — Real-Time Voice Presence:**
   - Streams `delta.content` from `{baseUrl}/chat/completions` while ignoring `reasoning_content` and incrementally stripping `<think>...</think>` blocks and `[[OS_ACTION: {...}]]` tags so internal reasoning or JSON never leaks into TTS.
   - Uses an eager first-clause chunker (flushes on soft punctuation once `>= 32` chars) for ultra-low time-to-first-audio.
   - Grounded live via `query_os_context(user_text)` — reading live nodes, active tasks, open alerts, both `intel` and `headlines`, memories, Forge missions, self-built MCP tools, Dream Mode status, and overnight journal entries.
   - Emits top-level `os_action` events directly to the OS runtime.
2. **Direct Text-Turn Briefings (`start_text_turn`):**
   - Morning Briefings and system-initiated spoken prompts run through `start_text_turn(prompt_text, source="briefing")` inside `voice-sidecar/server.py`, bypassing ASR entirely while keeping full streaming TTS, barge-in, and action support.
3. **Layer 2 — Asynchronous Implicit-Intent Observer:**
   - Runs as a non-blocking background `asyncio.Task` after exchanges to extract durable memories (`os_memory`) and organic collaborative actions (`os_implicit_action`) with confidence gating and a 10-minute deduplication ledger.
   - High-confidence non-destructive `artifact` / `mcp_tool` opportunities can execute quietly; implicit Tier 3 `self_evolution` ideas always default to `propose_naturally` so Master Core asks first.
   - Respects Dream Mode's **`quietHoursVoice`** setting so overnight evolutions never wake you up.

---

## Telemetry, Dual Input Sources & 3D Lip-Sync

- **Cascade Latency Telemetry (`turn_metrics`):** Every completed turn emits `{ type: "turn_metrics" }` with per-stage timings (`VAD → ASR → LLM TTFT → TTS TTFA`) streamed straight into Observatory's **Mission Flamegraph & Latency Drawer** via `onTurnMetrics`.
- **Hot-Swappable Input:** Switch seamlessly between the **Local Mac Mic** (AudioWorklet) and the **Even Realities G2 Glasses Mic** (SSE `/api/voice/stream`, resampled to 24 kHz PCM) from the bottom comms dock.
- **3D Lip-Sync & Ribbon:** Outgoing audio feeds dual Web Audio `AnalyserNode` buses (`duplexAnalyser` + `alertAnalyser` with automatic ducking, plus `-18 dB` ambient **Room Tone** ducking) driving all **52 ARKit blendshapes** on the floating `facecap.glb` Master OS Head and the living **3D Voice Waveform Ribbon** (`voice-ribbon.ts`).

---

## Environment Variables (`voice-sidecar/start.sh`)

| Variable | Default | Description |
| --- | --- | --- |
| `VOICE_HOST` / `VOICE_PORT` | `127.0.0.1` / `8765` | Sidecar bind host and port |
| `ASR_BACKEND` | `auto` | `auto \| parakeet \| qwen3 \| whisper` |
| `ASR_MODEL` | `mlx-community/parakeet-tdt-0.6b-v3` | Primary MLX STT model |
| `MASTER_TTS_BACKEND` | `qwen3` | `qwen3 \| kokoro` |
| `MASTER_TTS_MODEL` | `mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit` | Master OS voice model |
| `MASTER_TTS_VOICE` | `Vivian` | Speaker preset for Qwen3-TTS |
| `KOKORO_HF_REPO` | `mlx-community/Kokoro-82M-bf16` | Sub-agent & `POST /tts` model |
| `OBSERVATORY_LLM_BASE_URL` / `MODEL` | *(synced from board)* | Optional static override for MTPLX |
