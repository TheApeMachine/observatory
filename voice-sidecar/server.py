#!/usr/bin/env python3
"""
Observatory OS — Local Collaborative Voice Sidecar (`duplex_cascade`).

Replaces `moshi_mlx` / `rustymimi` with a single-process, serialized MLX
conversational voice engine + CPU off-GPU turn detection:
  - CPU Turn Detection: 300ms pre-roll + Silero VAD + Pipecat Smart Turn v3.2
                        + backchannel-aware barge-in
  - STT:                parakeet-tdt-0.6b-v3 -> mlx-audio -> mlx-whisper
  - Master OS TTS:      Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit -> Kokoro-82M
  - Sub-Agent TTS:      Kokoro-82M (`POST /tts`) with per-role voice presets
  - Brain:              Two-Layer MTPLX / Qwen 4 35B-A3B Mind (Layer 1 instant
                        streaming voice presence + Layer 2 async implicit-goal
                        & memory observer)

All MLX GPU work runs strictly serialized in-process through one shared
`threading.Lock` + single-worker `ThreadPoolExecutor` so Metal command buffers
never collide.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

import numpy as np
from aiohttp import WSMsgType, web

from brain import (
    ClauseChunker,
    CollaborativeBrain,
    OsActionExtractor,
    ThinkStripper,
)
from engines import (
    DEFAULT_ASR_MODEL,
    DEFAULT_KOKORO_REPO,
    DEFAULT_MASTER_TTS_INSTRUCT,
    DEFAULT_MASTER_TTS_MODEL,
    DEFAULT_MASTER_TTS_VOICE,
    DEFAULT_WHISPER_MODEL,
    KOKORO_ROLE_VOICES,
    SAMPLE_RATE,
    AsrEngine,
    KokoroTtsEngine,
    MasterTtsEngine,
    float32_to_int16_bytes,
    resolve_kokoro_voice,
)
from turn_detector import TurnDetector, is_backchannel, resample_linear

FRAME_SAMPLES_40MS = 960  # 40 ms @ 24 kHz
FRAME_BYTES_40MS = FRAME_SAMPLES_40MS * 2  # signed 16-bit LE mono

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
}


def pcm_s16le_bytes_to_float32(raw: bytes) -> np.ndarray:
    usable = len(raw) - (len(raw) % 2)
    if usable <= 0:
        return np.empty(0, dtype=np.float32)
    return np.frombuffer(raw[:usable], dtype="<i2").astype(np.float32) / 32768.0


def compute_level(samples: np.ndarray) -> float:
    if samples.size == 0:
        return 0.0
    rms = float(np.sqrt(np.mean(samples * samples)))
    return float(max(0.0, min(1.0, rms / 0.18)))


class VoiceSidecar:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.host = args.host
        self.port = args.port
        self.standby = bool(args.standby)

        # Single serialized MLX GPU execution lane
        self.mlx_lock = threading.Lock()
        self.mlx_executor = ThreadPoolExecutor(
            max_workers=1, thread_name_prefix="mlx-serial"
        )

        # Off-GPU CPU turn detector (Silero VAD + Smart Turn v3.2 INT8 ONNX)
        self.turn_detector = TurnDetector(use_onnx=not args.no_onnx)

        # Engines
        asr_backend = os.environ.get("ASR_BACKEND", "auto").strip().lower()
        asr_model = os.environ.get("ASR_MODEL", DEFAULT_ASR_MODEL).strip()
        whisper_fallback = os.environ.get(
            "STT_MODEL", DEFAULT_WHISPER_MODEL
        ).strip()
        self.asr = AsrEngine(
            backend=asr_backend,
            model_id=asr_model,
            whisper_fallback=whisper_fallback,
            mlx_lock=self.mlx_lock,
            executor=self.mlx_executor,
            enabled=not args.no_stt,
        )

        kokoro_repo = os.environ.get("KOKORO_HF_REPO", DEFAULT_KOKORO_REPO).strip()
        self.kokoro = KokoroTtsEngine(
            repo_id=kokoro_repo,
            mlx_lock=self.mlx_lock,
            executor=self.mlx_executor,
            enabled=not args.no_tts,
        )

        master_backend = os.environ.get("MASTER_TTS_BACKEND", "qwen3").strip().lower()
        master_model = os.environ.get(
            "MASTER_TTS_MODEL", DEFAULT_MASTER_TTS_MODEL
        ).strip()
        master_voice = os.environ.get(
            "MASTER_TTS_VOICE", DEFAULT_MASTER_TTS_VOICE
        ).strip()
        master_instruct = os.environ.get(
            "MASTER_TTS_INSTRUCT", DEFAULT_MASTER_TTS_INSTRUCT
        ).strip()
        self.master_tts = MasterTtsEngine(
            backend=master_backend,
            model_id=master_model,
            voice=master_voice,
            instruct=master_instruct,
            kokoro=self.kokoro,
            mlx_lock=self.mlx_lock,
            executor=self.mlx_executor,
            enabled=not args.no_tts,
        )

        # Two-Layer Collaborative Brain
        self.brain = CollaborativeBrain(
            base_url=os.environ.get("OBSERVATORY_LLM_BASE_URL", "").strip(),
            model=os.environ.get("OBSERVATORY_LLM_MODEL", "").strip(),
            api_key=os.environ.get("OBSERVATORY_LLM_API_KEY", "").strip(),
        )

        # Runtime state
        self.mode = "standby" if self.standby else "duplex_cascade"
        self.clients: set[web.WebSocketResponse] = set()
        self.input_source = "mac"
        self.muted = False
        self.ducked = False
        self.announce_completions = True

        self.turn_id = 0
        self.active_turn_task: Optional[asyncio.Task[None]] = None
        self.active_cancel = threading.Event()
        self.observer_task: Optional[asyncio.Task[None]] = None
        self.assistant_speaking = False
        self.user_speaking = False

        # Spoken-truth tracking for barge-in truncation
        self._turn_user_text = ""
        self._turn_assistant_text = ""
        self._turn_audio_total_ms = 0.0
        self._turn_tts_started_at = 0.0
        self._last_assistant_end_at = 0.0
        self._last_user_speech_at = 0.0
        self._pending_heard_turn_id = 0
        self._pending_heard_ms: Optional[float] = None
        self._proactive_queue: list[dict[str, Any]] = []
        self._proactive_task: Optional[asyncio.Task[None]] = None
        self._warm_task: Optional[asyncio.Task[None]] = None
        self._pcm_send_lock = asyncio.Lock()
        self._closing = False

    def health_payload(self) -> dict[str, Any]:
        td = self.turn_detector.status()
        return {
            "ok": True,
            "mode": self.mode,
            "sampleRate": SAMPLE_RATE,
            "frameSize": FRAME_SAMPLES_40MS,
            "vad": td["vad"],
            "smartTurn": td["smartTurn"],
            "asr": {
                "enabled": self.asr.enabled,
                "state": self.asr.state,
                "backend": self.asr.active_backend,
                "model": self.asr.model_id,
                "error": self.asr.error or None,
            },
            "masterTts": {
                "enabled": self.master_tts.enabled,
                "state": self.master_tts.state,
                "backend": self.master_tts.active_backend,
                "model": self.master_tts.model_id,
                "voice": self.master_tts.voice,
                "error": self.master_tts.error or None,
            },
            "kokoro": {
                "enabled": self.kokoro.enabled,
                "state": self.kokoro.state,
                "repo": self.kokoro.repo_id,
                "error": self.kokoro.error or None,
            },
            "llmConfigured": self.brain.is_configured(),
            "llmModel": self.brain.model or None,
            "presets": KOKORO_ROLE_VOICES,
            "clients": len(self.clients),
        }

    def ready_payload(self) -> dict[str, Any]:
        td = self.turn_detector.status()
        detail = (
            f"Parakeet/ASR: {self.asr.active_backend} · "
            f"TTS: {self.master_tts.active_backend} · "
            f"Turn: {td['smartTurn']}"
        )
        return {
            "type": "ready",
            "mode": self.mode,
            "model": self.brain.model or self.master_tts.model_id,
            "sampleRate": SAMPLE_RATE,
            "frameSize": FRAME_SAMPLES_40MS,
            "vad": td["vad"],
            "smartTurn": td["smartTurn"],
            "asr": self.asr.active_backend,
            "masterTts": self.master_tts.active_backend,
            "detail": detail,
        }

    async def broadcast_json(self, obj: dict[str, Any]) -> None:
        if not self.clients:
            return
        payload = json.dumps(obj)
        dead: list[web.WebSocketResponse] = []
        for ws in list(self.clients):
            try:
                if not ws.closed:
                    await ws.send_str(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def broadcast_pcm(self, raw: bytes) -> None:
        if not self.clients or not raw:
            return
        async with self._pcm_send_lock:
            dead: list[web.WebSocketResponse] = []
            for ws in list(self.clients):
                try:
                    if not ws.closed:
                        await ws.send_bytes(raw)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                self.clients.discard(ws)

    async def warm_models_async(self) -> None:
        if self.standby:
            return
        loop = asyncio.get_running_loop()
        if self.asr.enabled or self.master_tts.enabled or self.kokoro.enabled:
            self.mode = "loading"
            await self.broadcast_json(
                {
                    "type": "status",
                    "state": "loading",
                    "detail": "Warming Parakeet v3, Qwen3-TTS, and Kokoro on MLX…",
                }
            )
        try:
            if self.asr.enabled:
                await loop.run_in_executor(self.mlx_executor, self.asr.warm_sync)
        except Exception as exc:
            print(f"[voice-sidecar] ASR warm note: {exc}", file=sys.stderr, flush=True)
        try:
            if self.master_tts.enabled:
                await loop.run_in_executor(
                    self.mlx_executor, self.master_tts.warm_sync
                )
        except Exception as exc:
            print(
                f"[voice-sidecar] Master TTS warm note: {exc}",
                file=sys.stderr,
                flush=True,
            )
        try:
            if self.kokoro.enabled:
                await loop.run_in_executor(self.mlx_executor, self.kokoro.warm_sync)
        except Exception as exc:
            print(
                f"[voice-sidecar] Kokoro warm note: {exc}",
                file=sys.stderr,
                flush=True,
            )
        self.mode = "duplex_cascade"
        await self.broadcast_json(self.ready_payload())
        print(
            f"[voice-sidecar] Ready ({self.mode}) | ASR={self.asr.active_backend} | "
            f"TTS={self.master_tts.active_backend} | VAD={self.turn_detector.vad.backend} | "
            f"SmartTurn={self.turn_detector.smart_turn.backend}",
            flush=True,
        )

    def _estimate_heard_ms(self) -> float:
        if self._turn_tts_started_at <= 0:
            return 0.0
        elapsed = (time.monotonic() - self._turn_tts_started_at) * 1000.0
        return max(0.0, min(self._turn_audio_total_ms, elapsed))

    async def trigger_barge_in(self, reason: str = "user") -> None:
        prev_turn = self.turn_id
        had_active = (
            self.assistant_speaking
            or (self.active_turn_task is not None and not self.active_turn_task.done())
        )
        self.active_cancel.set()
        self.turn_id += 1
        heard_ms = (
            self._pending_heard_ms
            if self._pending_heard_turn_id == prev_turn
            and self._pending_heard_ms is not None
            else self._estimate_heard_ms()
        )
        total_ms = self._turn_audio_total_ms
        heard_ratio = (
            round(max(0.0, min(1.0, heard_ms / total_ms)), 3)
            if total_ms > 0
            else 0.0
        )

        if self.active_turn_task is not None and not self.active_turn_task.done():
            self.active_turn_task.cancel()
            try:
                await self.active_turn_task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass
        self.active_turn_task = None

        if had_active and self._turn_user_text and self._turn_assistant_text:
            self.brain.commit_turn_history(
                self._turn_user_text,
                self._turn_assistant_text,
                interrupted=True,
                heard_ms=heard_ms,
                total_ms=total_ms,
            )
            self._turn_user_text = ""
            self._turn_assistant_text = ""

        self.assistant_speaking = False
        self._last_assistant_end_at = time.monotonic()
        if had_active:
            await self.broadcast_json(
                {
                    "type": "barge_in_ack",
                    "turnId": prev_turn,
                    "heardRatio": heard_ratio,
                    "reason": reason,
                }
            )
            await self.broadcast_json({"type": "tts_end", "turnId": prev_turn})

    async def handle_pcm_24k(self, samples: np.ndarray, source: str) -> None:
        if self.standby or self.muted or samples.size == 0:
            return
        events = self.turn_detector.push_audio_24k(
            samples,
            source=source,
            assistant_speaking=self.assistant_speaking or self.ducked,
        )
        for ev in events:
            if ev.kind == "speech_start":
                self.user_speaking = True
                self._last_user_speech_at = time.monotonic()
                await self.broadcast_json(
                    {
                        "type": "speech_start",
                        "source": ev.source,
                        "timestamp": int(ev.timestamp),
                    }
                )
            elif ev.kind == "barge_in":
                self.user_speaking = True
                self._last_user_speech_at = time.monotonic()
                if not self.ducked:
                    await self.trigger_barge_in(reason="vad")
            elif ev.kind == "turn_complete" and ev.audio_16k is not None:
                self.user_speaking = False
                self._last_user_speech_at = time.monotonic()
                asyncio.create_task(self._process_user_utterance(ev.audio_16k, ev.source))

    async def _process_user_utterance(
        self, audio_16k: np.ndarray, source: str
    ) -> None:
        if not self.asr.enabled or self.muted:
            return
        try:
            text, latency_ms, engine = await self.asr.transcribe(audio_16k)
        except Exception as exc:
            await self.broadcast_json(
                {"type": "status", "state": "error", "detail": f"ASR error: {exc}"}
            )
            return
        if not text:
            return

        # Backchannel filter: don't kill or steal the turn for "mhm" / "yeah"
        if self.assistant_speaking and is_backchannel(text):
            return

        await self.broadcast_json(
            {
                "type": "user_transcript",
                "text": text,
                "isFinal": True,
                "source": source,
                "engine": engine,
                "latencyMs": latency_ms,
                "timestamp": int(time.time() * 1000),
            }
        )

        # Track latest ASR latency for voice cascade metrics
        self._last_asr_ms = float(latency_ms)

        # Start Layer-1 conversational turn (cancelling any prior turn cleanly)
        await self.start_text_turn(text, source=source)

    async def start_text_turn(self, prompt_text: str, source: str = "system") -> int:
        """Start a Layer-1 conversational + TTS turn directly from text (never invokes ASR)."""
        clean = (prompt_text or "").strip()
        if not clean:
            return self.turn_id
        if self.active_turn_task is not None and not self.active_turn_task.done():
            await self.trigger_barge_in(reason=f"new_turn:{source}")
        self.turn_id += 1
        my_turn_id = self.turn_id
        self.active_cancel = threading.Event()
        self.active_turn_task = asyncio.create_task(
            self._run_conversation_turn(my_turn_id, clean, self.active_cancel)
        )
        return my_turn_id

    async def _stream_spoken_clause(
        self,
        turn_id: int,
        clause: str,
        cancel_ev: threading.Event,
    ) -> None:
        if not clause.strip() or cancel_ev.is_set() or self.ducked:
            return
        pcm_rem = bytearray()
        loop = asyncio.get_running_loop()

        def on_chunk(arr: np.ndarray) -> None:
            if cancel_ev.is_set() or self.turn_id != turn_id:
                return
            if self._turn_tts_started_at <= 0:
                self._turn_tts_started_at = time.monotonic()
            self._turn_audio_total_ms += (arr.size / float(SAMPLE_RATE)) * 1000.0
            pcm_rem.extend(float32_to_int16_bytes(arr))
            while len(pcm_rem) >= FRAME_BYTES_40MS:
                frame = bytes(pcm_rem[:FRAME_BYTES_40MS])
                del pcm_rem[:FRAME_BYTES_40MS]
                loop.create_task(self.broadcast_pcm(frame))

        await self.master_tts.synthesize_stream(
            clause,
            speed=1.0,
            cancel_event=cancel_ev,
            on_chunk_async=on_chunk,
        )
        # Flush any final partial 40ms frame
        if pcm_rem and not cancel_ev.is_set() and self.turn_id == turn_id:
            await self.broadcast_pcm(bytes(pcm_rem))

    async def _run_conversation_turn(
        self,
        turn_id: int,
        user_text: str,
        cancel_ev: threading.Event,
    ) -> None:
        self._turn_user_text = user_text
        self._turn_assistant_text = ""
        self._turn_audio_total_ms = 0.0
        self._turn_tts_started_at = 0.0
        self.assistant_speaking = True

        think_stripper = ThinkStripper()
        action_ext = OsActionExtractor()
        chunker = ClauseChunker(first_clause_min=32)

        spoken_parts: list[str] = []
        tts_started_sent = False
        turn_started_at = time.monotonic()
        llm_first_tok_at = 0.0

        async def ensure_tts_start() -> None:
            nonlocal tts_started_sent
            if not tts_started_sent:
                tts_started_sent = True
                await self.broadcast_json({"type": "tts_start", "turnId": turn_id})

        try:
            async for raw_tok in self.brain.stream_reply(
                user_text, cancel_check=lambda: cancel_ev.is_set() or self.turn_id != turn_id
            ):
                if llm_first_tok_at <= 0:
                    llm_first_tok_at = time.monotonic()
                if cancel_ev.is_set() or self.turn_id != turn_id:
                    return
                no_think = think_stripper.feed(raw_tok)
                if not no_think:
                    continue
                visible = action_ext.feed(no_think)
                if not visible:
                    continue
                spoken_parts.append(visible)
                self._turn_assistant_text = "".join(spoken_parts)
                await self.broadcast_json(
                    {
                        "type": "assistant_token",
                        "turnId": turn_id,
                        "text": visible,
                    }
                )
                if self.master_tts.enabled and not self.ducked:
                    for clause in chunker.feed(visible):
                        if cancel_ev.is_set() or self.turn_id != turn_id:
                            return
                        await ensure_tts_start()
                        await self._stream_spoken_clause(turn_id, clause, cancel_ev)

            # Flush incremental parsers
            tail_think = think_stripper.flush()
            tail_vis = action_ext.feed(tail_think) + action_ext.flush()
            if tail_vis:
                spoken_parts.append(tail_vis)
                self._turn_assistant_text = "".join(spoken_parts)
                await self.broadcast_json(
                    {
                        "type": "assistant_token",
                        "turnId": turn_id,
                        "text": tail_vis,
                    }
                )
            if self.master_tts.enabled and not self.ducked and not cancel_ev.is_set():
                tail_clauses = (
                    chunker.feed(tail_vis) + chunker.flush()
                    if tail_vis
                    else chunker.flush()
                )
                for clause in tail_clauses:
                    if cancel_ev.is_set() or self.turn_id != turn_id:
                        return
                    await ensure_tts_start()
                    await self._stream_spoken_clause(turn_id, clause, cancel_ev)

            full_reply = "".join(spoken_parts).strip()
            await self.broadcast_json(
                {
                    "type": "turn_metrics",
                    "turnId": turn_id,
                    "asrMs": round(float(getattr(self, "_last_asr_ms", 0.0)), 1),
                    "llmTtftMs": round((llm_first_tok_at - turn_started_at) * 1000.0, 1)
                    if llm_first_tok_at > 0
                    else 0.0,
                    "ttsTtfaMs": round((self._turn_tts_started_at - turn_started_at) * 1000.0, 1)
                    if self._turn_tts_started_at > 0
                    else 0.0,
                }
            )
            await self.broadcast_json(
                {
                    "type": "assistant_done",
                    "turnId": turn_id,
                    "text": full_reply,
                }
            )
            if tts_started_sent:
                await self.broadcast_json({"type": "tts_end", "turnId": turn_id})

            # Emit any explicit OS_ACTION commands
            for act in action_ext.actions:
                await self.broadcast_json(
                    {
                        "type": "os_action",
                        "turnId": turn_id,
                        "title": act["title"],
                        "goal": act["goal"],
                    }
                )

            # Commit full spoken reply to history
            self.brain.commit_turn_history(user_text, full_reply, interrupted=False)
            self._turn_user_text = ""
            self._turn_assistant_text = ""

            # Spawn Layer-2 asynchronous implicit-intent observer (non-blocking!)
            if self.brain.is_configured():
                if self.observer_task and not self.observer_task.done():
                    self.observer_task.cancel()
                self.observer_task = asyncio.create_task(self._run_observer_bg())

        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self.broadcast_json(
                {
                    "type": "status",
                    "state": "error",
                    "detail": f"Voice brain error: {exc}",
                }
            )
        finally:
            if self.turn_id == turn_id:
                self.assistant_speaking = False
                self._last_assistant_end_at = time.monotonic()

    async def _run_observer_bg(self) -> None:
        try:
            res = await self.brain.run_implicit_observer()
            if res.memories:
                await self.broadcast_json(
                    {"type": "os_memory", "entries": res.memories}
                )
            for act in res.execute_actions:
                await self.broadcast_json(
                    {
                        "type": "os_implicit_action",
                        "mode": "execute",
                        "title": act["title"],
                        "goal": act["goal"],
                        "rationale": act["rationale"],
                        "confidence": act["confidence"],
                    }
                )
            for act in res.suggest_actions:
                await self.broadcast_json(
                    {
                        "type": "os_implicit_action",
                        "mode": "suggest",
                        "title": act["title"],
                        "goal": act["goal"],
                        "rationale": act["rationale"],
                        "confidence": act["confidence"],
                    }
                )
        except asyncio.CancelledError:
            pass
        except Exception:
            pass

    def _schedule_proactive_checkin(self, ev: dict[str, Any]) -> None:
        if not self.announce_completions or not self.clients or self.standby:
            return
        if ev.get("kind") not in ("task_complete", "self_heal"):
            return
        summary = str(ev.get("summary", "")).strip()
        if not summary:
            return
        self._proactive_queue.append(ev)
        if self._proactive_task is None or self._proactive_task.done():
            self._proactive_task = asyncio.create_task(self._proactive_loop())

    async def _proactive_loop(self) -> None:
        try:
            while self._proactive_queue and not self._closing:
                await asyncio.sleep(1.0)
                now = time.monotonic()
                if self.user_speaking or self.assistant_speaking or self.ducked:
                    continue
                if now - self._last_assistant_end_at < 6.0:
                    continue
                if now - self._last_user_speech_at < 5.0:
                    continue
                ev = self._proactive_queue.pop(0)
                summary = str(ev.get("summary", "")).strip()
                if not summary:
                    continue
                text = f"Heads up — {summary}."
                self.turn_id += 1
                tid = self.turn_id
                self.active_cancel = threading.Event()
                self.assistant_speaking = True
                self._turn_user_text = ""
                self._turn_assistant_text = text
                self._turn_audio_total_ms = 0.0
                self._turn_tts_started_at = 0.0
                try:
                    await self.broadcast_json(
                        {"type": "assistant_token", "turnId": tid, "text": text}
                    )
                    if self.master_tts.enabled and not self.ducked:
                        await self.broadcast_json({"type": "tts_start", "turnId": tid})
                        await self._stream_spoken_clause(tid, text, self.active_cancel)
                        await self.broadcast_json({"type": "tts_end", "turnId": tid})
                    await self.broadcast_json(
                        {"type": "assistant_done", "turnId": tid, "text": text}
                    )
                finally:
                    if self.turn_id == tid:
                        self.assistant_speaking = False
                        self._last_assistant_end_at = time.monotonic()
        except asyncio.CancelledError:
            pass

    async def handle_json_message(
        self, ws: web.WebSocketResponse, msg: dict[str, Any]
    ) -> None:
        mtype = msg.get("type")
        if mtype == "ping":
            await ws.send_str(json.dumps({"type": "pong", "ts": time.time()}))
            return
        if mtype == "config":
            src = str(msg.get("inputSource", "mac")).strip().lower()
            if src in ("mac", "glasses"):
                self.input_source = src
            if "announceCompletions" in msg:
                self.announce_completions = bool(msg["announceCompletions"])
            await ws.send_str(json.dumps(self.ready_payload()))
            return
        if mtype == "os_context":
            ctx = msg.get("context")
            if isinstance(ctx, dict):
                self.brain.update_os_context(ctx)
            return
        if mtype == "llm_config":
            cfg = msg.get("config")
            if isinstance(cfg, dict):
                self.brain.update_llm_config(cfg)
            return
        if mtype == "os_event":
            ev = {
                "kind": str(msg.get("kind", "info")),
                "summary": str(msg.get("summary", "")).strip(),
                "nodeId": msg.get("nodeId"),
            }
            if ev["summary"]:
                self.brain.record_os_event(ev)
                self._schedule_proactive_checkin(ev)
            return
        if mtype == "barge_in":
            await self.trigger_barge_in(reason="client")
            return
        if mtype == "playback_heard":
            tid = int(msg.get("turnId") or 0)
            played_ms = float(msg.get("playedMs") or 0.0)
            self._pending_heard_turn_id = tid
            self._pending_heard_ms = max(0.0, played_ms)
            return
        if mtype == "start_briefing":
            from brain import SpokenBriefingSession

            session = SpokenBriefingSession.build_from_context(self.brain.os_context)
            self._briefing = session
            first = session.current()
            if not first:
                await ws.send_str(
                    json.dumps(
                        {
                            "type": "status",
                            "state": self.mode,
                            "detail": "Nothing new to brief — all clear.",
                        }
                    )
                )
                return
            await self.broadcast_json(
                {
                    "type": "briefing_item",
                    "index": 0,
                    "total": len(session.items),
                    "item": first,
                }
            )
            prompt = f"Present briefing item 1 of {len(session.items)} crisply in 1-2 sentences and invite next/skip/fix it: {first['title']} — {first['summary']}"
            await self.start_text_turn(prompt, source="briefing")
            return
        if mtype == "briefing_cue":
            cue = str(msg.get("cue", "next")).lower()
            session = getattr(self, "_briefing", None)
            if not session or not session.active:
                return
            cur = session.current()
            if cue in ("fix", "fix it") and cur and cur.get("kind") == "incident":
                await self.broadcast_json(
                    {
                        "type": "os_action",
                        "turnId": self.turn_id,
                        "title": f"Fix {cur.get('title', 'Incident')}",
                        "goal": f"Fix incident: {cur.get('title')} — {cur.get('summary')}",
                    }
                )
            nxt = session.advance()
            if not nxt:
                await self.broadcast_json({"type": "briefing_done"})
                return
            await self.broadcast_json(
                {
                    "type": "briefing_item",
                    "index": session.index,
                    "total": len(session.items),
                    "item": nxt,
                }
            )
            prompt = f"Present briefing item {session.index + 1} of {len(session.items)} crisply in 1-2 sentences: {nxt['title']} — {nxt['summary']}"
            await self.start_text_turn(prompt, source="briefing")
            return
        if mtype == "mute":
            self.muted = bool(msg.get("muted", False))
            if self.muted:
                self.turn_detector.reset_utterance()
                self.user_speaking = False
            return
        if mtype == "duck":
            self.ducked = bool(msg.get("ducked", False))
            return
        if mtype == "reset":
            await self.trigger_barge_in(reason="reset")
            self.turn_detector.reset_utterance()
            self.brain.history.clear()
            self.brain.pending_suggestions.clear()
            self._proactive_queue.clear()
            await ws.send_str(
                json.dumps(
                    {
                        "type": "status",
                        "state": self.mode,
                        "detail": "Conversation reset",
                    }
                )
            )
            return
        if mtype == "g2_pcm":
            b64 = msg.get("pcm")
            if not isinstance(b64, str) or not b64:
                return
            try:
                raw = base64.b64decode(b64)
            except Exception:
                return
            sr = int(msg.get("sampleRate") or 16000)
            samples = pcm_s16le_bytes_to_float32(raw)
            if samples.size == 0:
                return
            lvl = compute_level(samples)
            await ws.send_str(json.dumps({"type": "g2_level", "level": lvl}))
            if sr != SAMPLE_RATE:
                samples = resample_linear(samples, sr, SAMPLE_RATE)
            await self.handle_pcm_24k(samples, source="glasses")

    async def handle_ws(self, request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse(max_msg_size=4 * 1024 * 1024, heartbeat=25.0)
        await ws.prepare(request)
        self.clients.add(ws)
        await ws.send_str(json.dumps(self.ready_payload()))
        try:
            async for msg in ws:
                if msg.type == WSMsgType.BINARY:
                    samples = pcm_s16le_bytes_to_float32(msg.data)
                    if samples.size > 0:
                        await self.handle_pcm_24k(samples, source=self.input_source)
                elif msg.type == WSMsgType.TEXT:
                    try:
                        obj = json.loads(msg.data)
                    except Exception:
                        continue
                    if isinstance(obj, dict):
                        await self.handle_json_message(ws, obj)
                elif msg.type in (WSMsgType.ERROR, WSMsgType.CLOSE):
                    break
        finally:
            self.clients.discard(ws)
        return ws

    async def handle_root(self, request: web.Request) -> web.StreamResponse:
        if request.headers.get("Upgrade", "").lower() == "websocket":
            return await self.handle_ws(request)
        return web.json_response(self.health_payload(), headers=CORS_HEADERS)

    async def handle_health(self, _request: web.Request) -> web.Response:
        return web.json_response(self.health_payload(), headers=CORS_HEADERS)

    async def handle_options(self, _request: web.Request) -> web.Response:
        return web.Response(status=204, headers=CORS_HEADERS)

    async def handle_tts(self, request: web.Request) -> web.Response:
        if not self.kokoro.enabled:
            return web.json_response(
                {"ok": False, "error": "Kokoro TTS disabled"},
                status=503,
                headers=CORS_HEADERS,
            )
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
                {"ok": False, "error": "Missing text"},
                status=400,
                headers=CORS_HEADERS,
            )
        text = text[:1200]
        raw_voice = body.get("voice")
        raw_role = body.get("role")
        voice, lang = resolve_kokoro_voice(
            str(raw_voice) if isinstance(raw_voice, str) else None,
            str(raw_role) if isinstance(raw_role, str) else None,
        )
        try:
            speed = float(body.get("speed", 1.04))
        except Exception:
            speed = 1.04
        speed = max(0.6, min(1.8, speed))

        try:
            wav_bytes = await self.kokoro.synthesize_wav(text, voice, lang, speed)
            headers = {
                **CORS_HEADERS,
                "Content-Type": "audio/wav",
                "Cache-Control": "no-store",
                "X-Kokoro-Voice": voice,
            }
            return web.Response(body=wav_bytes, status=200, headers=headers)
        except Exception as exc:
            return web.json_response(
                {"ok": False, "error": str(exc)},
                status=500,
                headers=CORS_HEADERS,
            )

    def create_app(self) -> web.Application:
        app = web.Application()
        app.router.add_get("/", self.handle_root)
        app.router.add_get("/health", self.handle_health)
        app.router.add_post("/tts", self.handle_tts)
        app.router.add_route("OPTIONS", "/{tail:.*}", self.handle_options)
        app.on_startup.append(self._on_startup)
        app.on_cleanup.append(self._on_cleanup)
        return app

    async def _on_startup(self, _app: web.Application) -> None:
        if self.args.preload and not self.standby:
            self._warm_task = asyncio.create_task(self.warm_models_async())

    async def _on_cleanup(self, _app: web.Application) -> None:
        self._closing = True
        self.active_cancel.set()
        for task in (
            self._warm_task,
            self.active_turn_task,
            self.observer_task,
            self._proactive_task,
        ):
            if task and not task.done():
                task.cancel()
        for ws in list(self.clients):
            try:
                await ws.close()
            except Exception:
                pass
        self.clients.clear()
        self.mlx_executor.shutdown(wait=False, cancel_futures=True)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Observatory Collaborative Voice Sidecar (Parakeet v3 + Smart Turn v3.2 + Qwen3-TTS/Kokoro)"
    )
    p.add_argument("--host", default=os.environ.get("VOICE_HOST", "127.0.0.1"))
    p.add_argument(
        "--port", type=int, default=int(os.environ.get("VOICE_PORT", "8765"))
    )
    p.add_argument("--standby", action="store_true")
    p.add_argument("--no-stt", action="store_true")
    p.add_argument("--no-tts", action="store_true")
    p.add_argument("--no-onnx", action="store_true")
    p.add_argument("--preload", action="store_true")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    sidecar = VoiceSidecar(args)
    app = sidecar.create_app()
    print(
        f"[voice-sidecar] Listening on http://{args.host}:{args.port} "
        f"(mode={sidecar.mode}, vad={sidecar.turn_detector.vad.backend}, "
        f"smartTurn={sidecar.turn_detector.smart_turn.backend})",
        flush=True,
    )
    web.run_app(app, host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
