#!/usr/bin/env python3
"""
Observatory Full-Duplex Voice + Kokoro-82M TTS Sidecar (Apple M4 Max / MLX).

Runs locally on Apple Silicon and connects to the pure SolidJS Observatory
frontend on port 8765 via aiohttp:
  - WebSocket  ws://127.0.0.1:8765/         full-duplex moshi_mlx (8-bit) PCM + events
  - HTTP GET   http://127.0.0.1:8765/health health, moshi state, kokoro presets
  - HTTP POST  http://127.0.0.1:8765/tts    Kokoro-82M (mlx-audio) -> 24 kHz mono WAV

Wire protocol (ws://127.0.0.1:8765/):
  Binary frames (client -> server): raw 24 kHz mono signed 16-bit LE PCM
  Binary frames (server -> client): raw 24 kHz mono signed 16-bit LE PCM
  JSON text frames (client -> server):
    {"type":"config","inputSource":"mac"|"glasses","sampleRate":24000}
    {"type":"barge_in"} | {"type":"reset"} | {"type":"ping"}
    {"type":"mute","muted":bool} | {"type":"duck","ducked":bool}
    {"type":"g2_pcm","pcm":"<b64>","sampleRate":16000,"sessionId":"...","level":0.2}
  JSON text frames (server -> client):
    {"type":"ready",...} | {"type":"status",...} | {"type":"assistant_token","text":"..."}
    {"type":"user_transcript",...} | {"type":"g2_level",...} | {"type":"pong",...}
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import io
import json
import multiprocessing
import os
import queue
import signal
import threading
import time
import wave
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, Optional

import numpy as np
from aiohttp import WSMsgType, web

SAMPLE_RATE = 24000
FRAME_SIZE = 1920  # 80 ms @ 24 kHz (Mimi codec framerate 12.5 Hz)

DEFAULT_HF_REPO_Q8 = "kyutai/moshiko-mlx-q8"
DEFAULT_HF_REPO_Q4 = "kyutai/moshiko-mlx-q4"
DEFAULT_WHISPER_MODEL = "mlx-community/whisper-small.en-mlx"
DEFAULT_KOKORO_REPO = "mlx-community/Kokoro-82M-bf16"

# Distinct Kokoro voice presets per role/sub-agent (distinct from Master OS moshiko-mlx-q8)
KOKORO_ROLE_VOICES: dict[str, str] = {
    "biscuit": "am_adam",       # Graph Builder — warm energetic male engineer
    "graph-builder": "am_adam",
    "architect": "am_adam",
    "warden": "bm_george",      # Policy Guard — authoritative British guard
    "warden-guard": "bm_george",
    "alert": "bf_emma",         # Critical / autonomous system alerts — crisp announcer
    "critical": "bf_emma",
    "seismic": "bf_emma",
    "audio-output": "bf_emma",
    "vesper": "af_sky",         # Recon / research sub-agents
    "pathfinder": "af_sky",
    "sparky": "am_michael",
    "zeta": "am_michael",
    "kestrel": "am_michael",
    "paladin": "am_michael",
    "subagent": "af_sky",
    "os": "af_heart",
    "default": "af_heart",
}

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
    "Access-Control-Max-Age": "86400",
}

# VAD parameters for parallel non-blocking user transcript tap
VAD_RMS_THRESHOLD = float(os.environ.get("VAD_RMS_THRESHOLD", "0.018"))
VAD_SILENCE_END_SEC = float(os.environ.get("VAD_SILENCE_END_SEC", "0.85"))
VAD_MIN_SPEECH_SEC = float(os.environ.get("VAD_MIN_SPEECH_SEC", "0.35"))
VAD_MAX_UTTERANCE_SEC = float(os.environ.get("VAD_MAX_UTTERANCE_SEC", "18.0"))


def log(level: str, msg: str) -> None:
    ts = time.strftime("%H:%M:%S")
    print(f"[{ts}][voice-sidecar][{level}] {msg}", flush=True)


def int16_bytes_to_float32(buf: bytes) -> np.ndarray:
    usable = (len(buf) // 2) * 2
    if usable <= 0:
        return np.empty(0, dtype=np.float32)
    return np.frombuffer(buf[:usable], dtype="<i2").astype(np.float32) / 32768.0


def float32_to_int16_bytes(arr: np.ndarray) -> bytes:
    clipped = np.clip(arr, -1.0, 1.0)
    return (clipped * 32767.0).astype("<i2").tobytes()


def float32_to_wav_bytes(samples: np.ndarray, sample_rate: int = SAMPLE_RATE) -> bytes:
    pcm = float32_to_int16_bytes(samples)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buf.getvalue()


def resample_linear(samples: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
    if src_sr == dst_sr or samples.size == 0:
        return samples.astype(np.float32, copy=False)
    ratio = dst_sr / float(src_sr)
    out_len = max(1, int(round(samples.size * ratio)))
    x_old = np.linspace(0.0, 1.0, num=samples.size, endpoint=False)
    x_new = np.linspace(0.0, 1.0, num=out_len, endpoint=False)
    return np.interp(x_new, x_old, samples).astype(np.float32)


def rms_level(samples: np.ndarray) -> float:
    if samples.size == 0:
        return 0.0
    val = float(np.sqrt(np.mean(samples * samples)))
    return min(1.0, val / 0.18)


def resolve_kokoro_voice(voice: Optional[str], role: Optional[str]) -> tuple[str, str]:
    """Return (voice_id, lang_code) for Kokoro-82M."""
    chosen = (voice or "").strip()
    if not chosen and role:
        rk = role.strip().lower()
        chosen = KOKORO_ROLE_VOICES.get(rk, "")
        if not chosen:
            for key, preset in KOKORO_ROLE_VOICES.items():
                if key in rk:
                    chosen = preset
                    break
    if not chosen:
        chosen = KOKORO_ROLE_VOICES["default"]
    lang_code = "b" if chosen.startswith("b") else "a"
    return chosen, lang_code


class KokoroTtsEngine:
    """Lazy-loading Kokoro-82M (`mlx-audio`) synthesizer with shared MLX lock and small LRU cache."""

    def __init__(
        self,
        repo_id: str,
        enabled: bool = True,
        mlx_lock: Optional[threading.Lock] = None,
    ) -> None:
        self.repo_id = repo_id
        self.enabled = enabled
        self.state = "disabled" if not enabled else "idle"
        self.error = ""
        self._model: Any = None
        self._lock = mlx_lock if mlx_lock is not None else threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="kokoro-tts")
        self._cache: OrderedDict[tuple[str, str, float], bytes] = OrderedDict()

    def _ensure_loaded(self) -> Any:
        if self._model is not None:
            return self._model
        self.state = "loading"
        log("info", f"Loading Kokoro-82M TTS ({self.repo_id})…")
        from mlx_audio.tts.utils import load_model

        model = load_model(self.repo_id)
        self._model = model
        self.state = "ready"
        self.error = ""
        log("info", f"Kokoro-82M TTS ready ({self.repo_id})")
        return model

    def _synthesize_sync(self, text: str, voice: str, lang_code: str, speed: float) -> bytes:
        key = (text, voice, round(speed, 2))
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
                return cached

            try:
                model = self._ensure_loaded()
                chunks: list[np.ndarray] = []
                sr = SAMPLE_RATE
                for result in model.generate(
                    text=text,
                    voice=voice,
                    speed=speed,
                    lang_code=lang_code,
                    verbose=False,
                ):
                    audio = getattr(result, "audio", None)
                    if audio is None:
                        continue
                    arr = np.asarray(audio, dtype=np.float32).reshape(-1)
                    if arr.size > 0:
                        chunks.append(arr)
                    rsr = getattr(result, "sample_rate", None)
                    if isinstance(rsr, (int, float)) and rsr > 0:
                        sr = int(rsr)

                if not chunks:
                    raise RuntimeError("Kokoro generated empty audio")

                merged = np.concatenate(chunks)
                if sr != SAMPLE_RATE:
                    merged = resample_linear(merged, sr, SAMPLE_RATE)
                wav_bytes = float32_to_wav_bytes(merged, SAMPLE_RATE)

                self._cache[key] = wav_bytes
                while len(self._cache) > 48:
                    self._cache.popitem(last=False)
                return wav_bytes
            except Exception as exc:
                self.state = "error"
                self.error = str(exc)
                log("error", f"Kokoro TTS error: {exc}")
                raise

    async def synthesize(self, text: str, voice: str, lang_code: str, speed: float) -> bytes:
        if not self.enabled:
            raise RuntimeError("Kokoro TTS disabled")
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(
            self._executor,
            self._synthesize_sync,
            text,
            voice,
            lang_code,
            speed,
        )

    def warm_async(self) -> None:
        if not self.enabled:
            return
        self._executor.submit(self._safe_warm)

    def _safe_warm(self) -> None:
        try:
            with self._lock:
                self._ensure_loaded()
        except Exception as exc:
            self.state = "error"
            self.error = str(exc)
            log("warn", f"Kokoro preload skipped: {exc}")

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False)


def _model_worker_proc(
    in_q: multiprocessing.Queue,
    out_q: multiprocessing.Queue,
    hf_repo: str,
    quantized: Optional[int],
    max_steps: int,
    moshi_weight: Optional[str],
    mimi_weight: Optional[str],
    tokenizer_path: Optional[str],
    lm_config_path: Optional[str],
) -> None:
    """Isolated process running MLX Moshi 8-bit inference + Mimi tokenizer."""
    try:
        import huggingface_hub
        import mlx.core as mx
        import mlx.nn as nn
        import rustymimi
        import sentencepiece
        from moshi_mlx import models, utils

        def hf_get(path_or_url: str) -> str:
            if path_or_url.startswith("hf://"):
                parts = path_or_url[5:].split("/")
                return huggingface_hub.hf_hub_download(
                    parts[0] + "/" + parts[1], "/".join(parts[2:])
                )
            return path_or_url

        out_q.put(("status", "loading", f"Resolving {hf_repo} (q{quantized})…"))

        if lm_config_path:
            with open(hf_get(lm_config_path), "r", encoding="utf-8") as f:
                lm_config_dict = json.load(f)
        else:
            try:
                cfg_file = huggingface_hub.hf_hub_download(hf_repo, "config.json")
                with open(cfg_file, "r", encoding="utf-8") as f:
                    lm_config_dict = json.load(f)
            except Exception:
                lm_config_dict = models.config_v0_1()

        def resolve_asset(override: Optional[str], key: str, fallback: str) -> str:
            if override:
                return hf_get(override)
            name = (
                lm_config_dict.get(key)
                if isinstance(lm_config_dict, dict)
                else None
            ) or fallback
            return huggingface_hub.hf_hub_download(hf_repo, name)

        moshi_fallback = (
            "model.q8.safetensors"
            if quantized == 8
            else "model.q4.safetensors"
            if quantized == 4
            else "model.safetensors"
        )
        model_file = resolve_asset(moshi_weight, "moshi_name", moshi_fallback)
        tok_file = resolve_asset(tokenizer_path, "tokenizer_name", "tokenizer_spm_32k_3.model")
        mimi_file = resolve_asset(
            mimi_weight, "mimi_name", "tokenizer-e351c8d8-checkpoint125.safetensors"
        )

        out_q.put(("status", "loading", "Initializing Moshi 8-bit MLX graph…"))
        text_tokenizer = sentencepiece.SentencePieceProcessor(tok_file)  # type: ignore[call-arg]
        mx.random.seed(299792458)

        lm_cfg = (
            models.LmConfig.from_config_dict(lm_config_dict)
            if isinstance(lm_config_dict, dict)
            else lm_config_dict
        )
        nc = (
            lm_config_dict.get("dep_q", 8)
            if isinstance(lm_config_dict, dict)
            else lm_cfg.depformer.num_slices
        )
        max_delay = (
            max(lm_config_dict["delays"])
            if isinstance(lm_config_dict, dict) and "delays" in lm_config_dict
            else max(lm_cfg.audio_delays)
        )

        model = models.Lm(lm_cfg)
        model.set_dtype(mx.bfloat16)
        if quantized is not None:
            group_size = 32 if quantized == 4 else 64
            nn.quantize(model, bits=quantized, group_size=group_size)

        out_q.put(("status", "loading", f"Loading weights {os.path.basename(model_file)}…"))
        model.load_weights(model_file, strict=True)

        ct = (
            model.condition_provider.condition_tensor("description", "very_good")
            if model.condition_provider is not None
            else None
        )

        out_q.put(("status", "loading", "Warming up MLX Metal kernels…"))
        model.warmup(ct)

        def make_tokenizer() -> Any:
            return rustymimi.StreamTokenizer(mimi_file, num_codebooks=nc)  # type: ignore[attr-defined]

        # Keep rolling window safely below rustymimi's internal [8192, 32] ring buffer
        roll_steps = max(400, min(max_steps, 3600))
        audio_tokenizer = make_tokenizer()

        def make_gen() -> Any:
            return models.LmGen(
                model=model,
                max_steps=roll_steps + 16,
                text_sampler=utils.Sampler(),
                audio_sampler=utils.Sampler(),
                check=False,
            )

        gen = make_gen()
        step_count = 0
        encode_count = 0

        def reset_streaming_state(reason: str) -> None:
            nonlocal audio_tokenizer, gen, step_count, encode_count
            try:
                audio_tokenizer.close()
            except Exception:
                pass
            audio_tokenizer = make_tokenizer()
            gen = make_gen()
            step_count = 0
            encode_count = 0
            # Keep status mode as "moshi_mlx" so ingest_pcm_24k keeps accepting audio frames!
            out_q.put(("status", "moshi_mlx", f"Audio stream rolled ({reason})"))

        zero_frame = np.zeros(FRAME_SIZE, dtype=np.float32)
        for i in range(4):
            audio_tokenizer.encode(zero_frame)
            encode_count += 1
            encoded = None
            while encoded is None:
                encoded = audio_tokenizer.get_encoded()
                if encoded is None:
                    time.sleep(0.005)
            data = mx.array(encoded).transpose(1, 0)[:, : gen.main_codebooks]
            gen.step(data, ct=ct)
            step_count += 1
            if i < max_delay:
                continue
            audio_tokens = gen.last_audio_tokens()
            if audio_tokens is not None:
                audio_tokenizer.decode(np.array(audio_tokens).astype(np.uint32))
                for _ in range(25):
                    decoded = audio_tokenizer.get_decoded()
                    if decoded is not None:
                        break
                    time.sleep(0.002)

        out_q.put(("ready", "moshi_mlx", f"Moshi q{quantized} ready ({hf_repo})"))

        while True:
            try:
                cmd, payload = in_q.get(timeout=0.05)
            except queue.Empty:
                continue

            if cmd == "stop":
                break
            if cmd == "reset":
                reset_streaming_state("manual reset")
                continue
            if cmd != "frame":
                continue

            # Proactively roll Mimi + Moshi BEFORE rustymimi's [8192, 32] buffer overflows
            if step_count >= roll_steps or encode_count >= roll_steps:
                reset_streaming_state("cache window")

            pcm_f32: np.ndarray = payload
            audio_tokenizer.encode(pcm_f32)
            encode_count += 1
            while True:
                encoded = audio_tokenizer.get_encoded()
                if encoded is None:
                    break

                if step_count >= roll_steps:
                    reset_streaming_state("step limit")
                    break

                data = mx.array(encoded).transpose(1, 0)[:, : gen.main_codebooks]
                text_token = gen.step(data, ct=ct)
                step_count += 1

                tok_id = int(text_token[0].item())
                if tok_id not in (0, 3):
                    piece = text_tokenizer.id_to_piece(tok_id).replace("▁", " ")
                    out_q.put(("token", piece, None))

                audio_tokens = gen.last_audio_tokens()
                if audio_tokens is not None:
                    audio_tokenizer.decode(np.array(audio_tokens).astype(np.uint32))
                    decoded = None
                    for _ in range(40):
                        decoded = audio_tokenizer.get_decoded()
                        if decoded is not None:
                            break
                        time.sleep(0.001)
                    if decoded is not None:
                        arr = np.asarray(decoded, dtype=np.float32).reshape(-1)
                        out_q.put(("audio", arr, None))
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        out_q.put(("error", str(exc), None))


@dataclass
class UtteranceJob:
    samples_24k: np.ndarray
    source: str
    timestamp: float


class TranscriptTap:
    """Parallel non-blocking user speech transcription tap using mlx-whisper (shared MLX lock)."""

    def __init__(
        self,
        model_name: str,
        emit_callback: Any,
        enabled: bool = True,
        mlx_lock: Optional[threading.Lock] = None,
    ) -> None:
        self.model_name = model_name
        self.emit_callback = emit_callback
        self.enabled = enabled
        self._mlx_lock = mlx_lock if mlx_lock is not None else threading.Lock()
        self.engine_label = f"mlx-whisper ({os.path.basename(model_name)})" if enabled else "off"
        self._jobs: queue.Queue[Optional[UtteranceJob]] = queue.Queue(maxsize=16)
        self._thread: Optional[threading.Thread] = None
        self._buffers: list[np.ndarray] = []
        self._speech_samples = 0
        self._silence_samples = 0
        self._in_speech = False
        self._current_source = "mac"
        self._failed_reason = ""

    def start(self) -> None:
        if not self.enabled:
            return
        self._thread = threading.Thread(target=self._run, name="stt-tap", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if not self.enabled:
            return
        try:
            self._jobs.put_nowait(None)
        except queue.Full:
            pass

    def push(self, samples_24k: np.ndarray, source: str) -> None:
        if not self.enabled or samples_24k.size == 0 or self._failed_reason:
            return
        lvl = rms_level(samples_24k)
        is_voiced = lvl >= (VAD_RMS_THRESHOLD / 0.18)

        if is_voiced:
            if not self._in_speech:
                self._in_speech = True
                self._current_source = source
                self._buffers = []
                self._speech_samples = 0
                self._silence_samples = 0
            self._buffers.append(samples_24k.copy())
            self._speech_samples += samples_24k.size
            self._silence_samples = 0
        elif self._in_speech:
            self._buffers.append(samples_24k.copy())
            self._silence_samples += samples_24k.size

        total_sec = sum(b.size for b in self._buffers) / SAMPLE_RATE if self._buffers else 0.0
        silence_sec = self._silence_samples / SAMPLE_RATE

        if self._in_speech and (
            silence_sec >= VAD_SILENCE_END_SEC or total_sec >= VAD_MAX_UTTERANCE_SEC
        ):
            speech_sec = self._speech_samples / SAMPLE_RATE
            if speech_sec >= VAD_MIN_SPEECH_SEC:
                merged = np.concatenate(self._buffers)
                try:
                    self._jobs.put_nowait(
                        UtteranceJob(
                            samples_24k=merged,
                            source=self._current_source,
                            timestamp=time.time() * 1000.0,
                        )
                    )
                except queue.Full:
                    pass
            self._buffers = []
            self._in_speech = False
            self._speech_samples = 0
            self._silence_samples = 0

    def _run(self) -> None:
        try:
            import mlx_whisper  # noqa: F401
        except Exception as exc:
            self._failed_reason = f"mlx_whisper unavailable: {exc}"
            self.engine_label = f"off ({exc})"
            log("warn", self._failed_reason)
            return

        log("info", f"Transcript tap armed: {self.engine_label}")
        while True:
            job = self._jobs.get()
            if job is None:
                break
            try:
                audio_16k = resample_linear(job.samples_24k, SAMPLE_RATE, 16000)
                with self._mlx_lock:
                    result = mlx_whisper.transcribe(
                        audio_16k,
                        path_or_hf_repo=self.model_name,
                        language="en",
                        fp16=True,
                        condition_on_previous_text=False,
                        verbose=False,
                    )
                text = str(result.get("text", "")).strip()
                if text and text.lower() not in {"you", "thank you.", "thanks for watching."}:
                    self.emit_callback(
                        {
                            "type": "user_transcript",
                            "text": text,
                            "isFinal": True,
                            "source": job.source,
                            "engine": self.engine_label,
                            "timestamp": int(job.timestamp),
                        }
                    )
            except Exception as exc:
                log("warn", f"Transcript tap error: {exc}")


class VoiceSidecarServer:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.clients: set[web.WebSocketResponse] = set()
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self.mode: str = "standby" if args.standby else "loading"
        self.status_detail: str = (
            "Standby (no Moshi weights loaded)" if args.standby else "Initializing…"
        )
        self.input_source: str = "mac"
        self.muted: bool = False
        self.ducked: bool = False
        self.input_level: float = 0.0
        self.output_level: float = 0.0
        self.pcm_in_buf = np.empty(0, dtype=np.float32)

        self.in_q: multiprocessing.Queue = multiprocessing.Queue(maxsize=64)
        self.out_q: multiprocessing.Queue = multiprocessing.Queue(maxsize=128)
        self.worker: Optional[multiprocessing.Process] = None

        # Serialize all main-process MLX Metal work (Whisper STT tap + Kokoro TTS)
        self._mlx_lock = threading.Lock()
        self.stt_tap = TranscriptTap(
            model_name=args.whisper_model,
            emit_callback=self._emit_from_thread,
            enabled=not args.no_stt_tap,
            mlx_lock=self._mlx_lock,
        )
        self.tts = KokoroTtsEngine(
            repo_id=args.kokoro_repo,
            enabled=not args.no_tts,
            mlx_lock=self._mlx_lock,
        )

    def start_worker(self) -> None:
        if self.args.standby:
            log("info", "Starting in --standby mode (WS + STT tap + Kokoro TTS ready)")
            return
        self.worker = multiprocessing.Process(
            target=_model_worker_proc,
            args=(
                self.in_q,
                self.out_q,
                self.args.hf_repo,
                self.args.quantized,
                self.args.steps,
                self.args.moshi_weight,
                self.args.mimi_weight,
                self.args.tokenizer,
                self.args.lm_config,
            ),
            daemon=True,
        )
        self.worker.start()
        log(
            "info",
            f"Spawned Moshi MLX worker pid={self.worker.pid} repo={self.args.hf_repo} q={self.args.quantized}",
        )

    def stop_worker(self) -> None:
        self.stt_tap.stop()
        self.tts.shutdown()
        if self.worker and self.worker.is_alive():
            try:
                self.in_q.put_nowait(("stop", None))
            except Exception:
                pass
            self.worker.terminate()
            self.worker.join(timeout=2.0)

    def _emit_from_thread(self, obj: dict[str, Any]) -> None:
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(self.broadcast_json(obj), self.loop)

    async def broadcast_json(self, obj: dict[str, Any]) -> None:
        if not self.clients:
            return
        payload = json.dumps(obj)
        dead: list[web.WebSocketResponse] = []
        for ws in list(self.clients):
            try:
                await ws.send_str(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def broadcast_pcm(self, data: bytes) -> None:
        if not self.clients or self.ducked:
            return
        dead: list[web.WebSocketResponse] = []
        for ws in list(self.clients):
            try:
                await ws.send_bytes(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def ready_payload(self) -> dict[str, Any]:
        return {
            "type": "ready",
            "mode": self.mode,
            "model": self.args.hf_repo,
            "quant": self.args.quantized,
            "sampleRate": SAMPLE_RATE,
            "frameSize": FRAME_SIZE,
            "sttTap": self.stt_tap.engine_label,
            "ttsEngine": f"kokoro-82m ({self.tts.repo_id})" if self.tts.enabled else "off",
            "ttsState": self.tts.state,
            "detail": self.status_detail,
        }

    def ingest_pcm_24k(self, samples_24k: np.ndarray, source: str) -> None:
        if samples_24k.size == 0 or self.muted:
            return
        lvl = rms_level(samples_24k)
        self.input_level = self.input_level * 0.55 + lvl * 0.45

        self.stt_tap.push(samples_24k, source)

        if self.mode != "moshi_mlx":
            return

        self.pcm_in_buf = np.concatenate([self.pcm_in_buf, samples_24k])
        while self.pcm_in_buf.size >= FRAME_SIZE:
            chunk = self.pcm_in_buf[:FRAME_SIZE]
            self.pcm_in_buf = self.pcm_in_buf[FRAME_SIZE:]
            try:
                self.in_q.put_nowait(("frame", chunk))
            except queue.Full:
                try:
                    self.in_q.get_nowait()
                    self.in_q.put_nowait(("frame", chunk))
                except Exception:
                    pass

    async def handle_options(self, _request: web.Request) -> web.Response:
        return web.Response(status=204, headers=CORS_HEADERS)

    async def handle_health(self, _request: web.Request) -> web.Response:
        return web.json_response(
            {
                "ok": True,
                "mode": self.mode,
                "model": self.args.hf_repo,
                "quant": self.args.quantized,
                "sampleRate": SAMPLE_RATE,
                "clients": len(self.clients),
                "inputSource": self.input_source,
                "sttTap": self.stt_tap.engine_label,
                "tts": {
                    "engine": "kokoro-82m",
                    "repo": self.tts.repo_id,
                    "state": self.tts.state,
                    "error": self.tts.error,
                    "presets": KOKORO_ROLE_VOICES,
                },
                "detail": self.status_detail,
            },
            headers=CORS_HEADERS,
        )

    async def handle_tts(self, request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response(
                {"ok": False, "error": "Invalid JSON body"},
                status=400,
                headers=CORS_HEADERS,
            )
        text = str(body.get("text", "")).strip()
        if not text:
            return web.json_response(
                {"ok": False, "error": "Missing 'text' field"},
                status=400,
                headers=CORS_HEADERS,
            )
        voice_req = body.get("voice")
        role_req = body.get("role")
        speed = max(0.6, min(1.5, float(body.get("speed", 1.04))))
        voice_id, lang_code = resolve_kokoro_voice(voice_req, role_req)

        try:
            wav_bytes = await self.tts.synthesize(
                text=text[:600],
                voice=voice_id,
                lang_code=lang_code,
                speed=speed,
            )
            return web.Response(
                body=wav_bytes,
                content_type="audio/wav",
                headers={
                    **CORS_HEADERS,
                    "X-Kokoro-Voice": voice_id,
                    "X-Kokoro-Lang": lang_code,
                    "Cache-Control": "no-store",
                },
            )
        except Exception as exc:
            return web.json_response(
                {"ok": False, "error": str(exc)},
                status=503,
                headers=CORS_HEADERS,
            )

    async def handle_root_or_ws(self, request: web.Request) -> web.StreamResponse:
        # Plain HTTP GET (no WebSocket upgrade) -> health JSON
        if request.headers.get("Upgrade", "").lower() != "websocket":
            return await self.handle_health(request)

        ws = web.WebSocketResponse(max_msg_size=4 * 1024 * 1024, heartbeat=20.0)
        await ws.prepare(request)
        self.clients.add(ws)
        remote = request.remote or "client"
        log("info", f"Client connected: {remote} (total={len(self.clients)})")

        try:
            await ws.send_str(json.dumps(self.ready_payload()))
            async for msg in ws:
                if msg.type == WSMsgType.BINARY:
                    samples = int16_bytes_to_float32(bytes(msg.data))
                    self.ingest_pcm_24k(samples, self.input_source)
                elif msg.type == WSMsgType.TEXT:
                    try:
                        data = json.loads(msg.data)
                    except Exception:
                        continue
                    await self._handle_json_msg(ws, data)
                elif msg.type in (WSMsgType.ERROR, WSMsgType.CLOSE):
                    break
        finally:
            self.clients.discard(ws)
            log("info", f"Client disconnected: {remote} (total={len(self.clients)})")
        return ws

    async def _handle_json_msg(self, ws: web.WebSocketResponse, msg: dict[str, Any]) -> None:
        mtype = msg.get("type")
        if mtype == "ping":
            await ws.send_str(
                json.dumps({"type": "pong", "timestamp": int(time.time() * 1000)})
            )
        elif mtype == "config":
            src = msg.get("inputSource")
            if src in ("mac", "glasses"):
                self.input_source = src
            await self.broadcast_json(
                {
                    "type": "status",
                    "state": "listening" if self.mode == "moshi_mlx" else self.mode,
                    "inputSource": self.input_source,
                    "inputLevel": round(self.input_level, 3),
                    "outputLevel": round(self.output_level, 3),
                }
            )
        elif mtype == "mute":
            self.muted = bool(msg.get("muted", False))
        elif mtype == "duck":
            self.ducked = bool(msg.get("ducked", False))
        elif mtype in ("barge_in", "reset"):
            self.pcm_in_buf = np.empty(0, dtype=np.float32)
            if mtype == "reset" and self.mode == "moshi_mlx":
                try:
                    self.in_q.put_nowait(("reset", None))
                except queue.Full:
                    pass
        elif mtype == "g2_pcm":
            b64 = msg.get("pcm", "")
            sr = int(msg.get("sampleRate", 16000))
            if b64:
                raw = base64.b64decode(b64)
                samples = int16_bytes_to_float32(raw)
                lvl = float(msg.get("level", rms_level(samples)))
                samples_24k = resample_linear(samples, sr, SAMPLE_RATE)
                self.ingest_pcm_24k(samples_24k, "glasses")
                await self.broadcast_json(
                    {
                        "type": "g2_level",
                        "level": round(lvl, 3),
                        "sessionId": msg.get("sessionId", ""),
                    }
                )

    async def drain_worker_loop(self) -> None:
        while True:
            drained = 0
            while drained < 24:
                try:
                    kind, data, extra = self.out_q.get_nowait()
                except queue.Empty:
                    break
                drained += 1

                if kind == "status":
                    state = str(data)
                    # Only overwrite engine mode for real lifecycle states; never let
                    # transient states like "listening" disable ingest_pcm_24k().
                    if state in ("loading", "moshi_mlx", "standby", "error"):
                        self.mode = state
                    self.status_detail = str(extra or "")
                    log("info", f"[{state}] {self.status_detail}")
                    await self.broadcast_json(
                        {
                            "type": "status",
                            "state": state,
                            "detail": self.status_detail,
                            "inputSource": self.input_source,
                        }
                    )
                elif kind == "ready":
                    self.mode = "moshi_mlx"
                    self.status_detail = str(extra or "Ready")
                    log("info", self.status_detail)
                    await self.broadcast_json(self.ready_payload())
                elif kind == "token":
                    await self.broadcast_json({"type": "assistant_token", "text": str(data)})
                elif kind == "audio":
                    arr: np.ndarray = data
                    self.output_level = rms_level(arr)
                    await self.broadcast_pcm(float32_to_int16_bytes(arr))
                elif kind == "error":
                    self.mode = "standby"
                    self.status_detail = f"Moshi worker error: {data}"
                    log("error", self.status_detail)
                    await self.broadcast_json(
                        {
                            "type": "status",
                            "state": "error",
                            "detail": self.status_detail,
                        }
                    )
            await asyncio.sleep(0.008)

    async def serve_forever(self) -> None:
        self.loop = asyncio.get_running_loop()
        self.stt_tap.start()
        self.start_worker()
        if self.args.preload_tts:
            self.tts.warm_async()

        app = web.Application(client_max_size=4 * 1024 * 1024)
        app.router.add_get("/", self.handle_root_or_ws)
        app.router.add_get("/health", self.handle_health)
        app.router.add_post("/tts", self.handle_tts)
        app.router.add_route("OPTIONS", "/{tail:.*}", self.handle_options)

        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, self.args.host, self.args.port)
        await site.start()

        log(
            "info",
            f"Listening on ws://{self.args.host}:{self.args.port}/ + POST /tts (Kokoro-82M) + GET /health (quant={self.args.quantized}-bit)",
        )

        stop_event = asyncio.Event()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                self.loop.add_signal_handler(sig, stop_event.set)
            except NotImplementedError:
                pass

        drain_task = asyncio.create_task(self.drain_worker_loop())
        await stop_event.wait()

        drain_task.cancel()
        await runner.cleanup()
        self.stop_worker()
        log("info", "Shutdown complete.")


def parse_args() -> argparse.Namespace:
    env_quant = int(os.environ.get("MOSHI_QUANT", "8"))
    default_repo = os.environ.get(
        "MOSHI_HF_REPO",
        DEFAULT_HF_REPO_Q8 if env_quant == 8 else DEFAULT_HF_REPO_Q4,
    )
    parser = argparse.ArgumentParser(
        description="Observatory moshi_mlx (8-bit) + Kokoro-82M TTS Sidecar"
    )
    parser.add_argument("--host", default=os.environ.get("MOSHI_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("MOSHI_PORT", "8765")))
    parser.add_argument("-q", "--quantized", type=int, choices=[4, 8], default=env_quant)
    parser.add_argument("--hf-repo", default=default_repo)
    parser.add_argument("--steps", type=int, default=int(os.environ.get("MOSHI_STEPS", "3600")))
    parser.add_argument("--moshi-weight", default=None)
    parser.add_argument("--mimi-weight", default=None)
    parser.add_argument("--tokenizer", default=None)
    parser.add_argument("--lm-config", default=None)
    parser.add_argument(
        "--whisper-model",
        default=os.environ.get("WHISPER_MODEL", DEFAULT_WHISPER_MODEL),
    )
    parser.add_argument(
        "--kokoro-repo",
        default=os.environ.get("KOKORO_HF_REPO", DEFAULT_KOKORO_REPO),
    )
    parser.add_argument("--no-stt-tap", action="store_true")
    parser.add_argument("--no-tts", action="store_true")
    parser.add_argument(
        "--preload-tts",
        action="store_true",
        help="Warm up Kokoro-82M weights at startup instead of on first POST /tts",
    )
    parser.add_argument(
        "--standby",
        action="store_true",
        help="Start WS + STT tap + Kokoro TTS without loading Moshi weights yet",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    srv = VoiceSidecarServer(args)
    try:
        asyncio.run(srv.serve_forever())
    except KeyboardInterrupt:
        srv.stop_worker()


if __name__ == "__main__":
    main()
