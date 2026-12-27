#!/usr/bin/env python3
"""Observatory OS Voice Sidecar — Pipecat + Kyutai Pocket TTS + faster-whisper (CPU).

HTTP & WebSocket surface (default http://127.0.0.1:8765):
  GET  /health    liveness, model state, available voices & role presets
  GET  /voices    full 15-voice Kyutai Pocket TTS catalog with install status
  POST /session   validates SessionConfig, issues single-use ticket -> {wsUrl, token}
  WS   /ws        RTVI over protobuf frames for @pipecat-ai/websocket-transport
  POST /tts       synthesize short text (sub-agents/alerts) as 24 kHz mono WAV
  POST /speak     alias for /tts
  POST /sample    preview sentence for any installed/downloadable Pocket TTS voice
"""

from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import os
import secrets
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from loguru import logger
from pydantic import ValidationError

from brain import CollaborativeBrain
from config import VOICE_NAME_RE, SessionConfig, format_validation_error
from engines import SAMPLE_RATE, SpeechEngines, load_speech_engines
from models import (
    DEFAULT_MODELS_DIR,
    POCKET_VOICES,
    ROLE_VOICES,
    installed_voices,
    resolve_pocket_voice,
    voices_catalog,
)
from turn_detector import SmartTurnV3, create_pipecat_turn_analyzer

WS_FORBIDDEN = 4403
WS_NOT_READY = 4503
TICKET_TTL_SECS = 30.0
MAX_BODY_BYTES = 1024 * 1024
MAX_TTS_CHARS = 1200


@dataclass
class _Ticket:
    config: SessionConfig
    expires_at: float


class TicketStore:
    def __init__(self, ttl_secs: float = TICKET_TTL_SECS) -> None:
        self._ttl = ttl_secs
        self._tickets: dict[str, _Ticket] = {}

    def issue(self, config: SessionConfig) -> str:
        now = time.monotonic()
        self._tickets = {k: v for k, v in self._tickets.items() if v.expires_at >= now}
        while len(self._tickets) >= 8:
            self._tickets.pop(next(iter(self._tickets)))
        token = secrets.token_urlsafe(32)
        self._tickets[token] = _Ticket(config=config, expires_at=now + self._ttl)
        return token

    def redeem(self, token: Optional[str]) -> Optional[SessionConfig]:
        if not token:
            return None
        found: Optional[_Ticket] = None
        for known in list(self._tickets):
            if hmac.compare_digest(known.encode(), token.encode()):
                found = self._tickets.pop(known)
        if found is None or found.expires_at < time.monotonic():
            return None
        return found.config


@dataclass
class _ActiveSession:
    worker: Any
    relay: Any
    control: Any
    task: asyncio.Task[Any]


class VoiceServer:
    def __init__(
        self,
        *,
        host: str = "127.0.0.1",
        port: int = 8765,
        models_dir: Path = DEFAULT_MODELS_DIR,
        standby: bool = False,
        no_models: bool = False,
    ) -> None:
        self.host = host
        self.port = port
        self.models_dir = models_dir
        self.standby = standby
        self.no_models = no_models

        self.state = "standby" if (standby or no_models) else "loading"
        self.error = ""
        self.engines: Optional[SpeechEngines] = None
        self._engines_ready = asyncio.Event()
        if standby or no_models:
            self._engines_ready.set()

        self.brain = CollaborativeBrain(
            base_url=os.environ.get("OBSERVATORY_LLM_BASE_URL", "").strip(),
            model=os.environ.get("OBSERVATORY_LLM_MODEL", "").strip(),
            api_key=os.environ.get("OBSERVATORY_LLM_API_KEY", "").strip(),
        )

        self._tickets = TicketStore()
        self._active: Optional[_ActiveSession] = None
        self._synth_lock = asyncio.Lock()
        self._closing = False
        _, detected_turn_backend = create_pipecat_turn_analyzer(
            use_onnx=not (standby or no_models)
        )
        if detected_turn_backend == "silero-vad-timeout" and not (standby or no_models):
            st = SmartTurnV3(enabled=True)
            detected_turn_backend = st.backend
        self.turn_detector_backend: str = detected_turn_backend
        self.app = self.create_app()

    def set_engines(self, engines: SpeechEngines) -> None:
        self.engines = engines
        self.state = "ready"
        self.error = ""
        self._engines_ready.set()

    def set_failed(self, msg: str) -> None:
        self.state = "error"
        self.error = msg
        self._engines_ready.set()

    def mode_label(self) -> str:
        if self.state == "ready":
            return "duplex_cascade"
        if self.state == "loading":
            return "loading"
        if self.state == "error":
            return "error"
        return "standby"

    def health_payload(self) -> dict[str, Any]:
        return {
            "ok": True,
            "status": "ok",
            "state": self.state,
            "mode": self.mode_label(),
            "engine": "pipecat+pocket-tts",
            "sampleRate": SAMPLE_RATE,
            "frameSize": 960,
            "vad": "silero-vad-onnx",
            "smartTurn": self.turn_detector_backend,
            "asr": {
                "enabled": not self.no_models,
                "state": self.state,
                "backend": "faster-whisper (base.en, int8 CPU)",
                "error": self.error or None,
            },
            "masterTts": {
                "enabled": not self.no_models,
                "state": self.state,
                "backend": "pocket-tts (Kyutai, CPU)",
                "error": self.error or None,
            },
            "voices": list(POCKET_VOICES),
            "installedVoices": installed_voices(self.models_dir),
            "presets": ROLE_VOICES,
            "events": ["turn_metrics", "thought", "os_memory", "os_implicit_action", "briefing_item"],
            "sessionActive": self._active is not None,
            "error": self.error or None,
        }

    async def start_text_turn(self, prompt_text: str, source: str = "system") -> int:
        """Inject a direct text/briefing turn into the active Pipecat session without ASR."""
        clean = (prompt_text or "").strip()
        if not clean or self._active is None:
            return 0
        await self._active.control.inject_text_turn(clean, source=source)
        return 1

    async def trigger_briefing_turn(self, prompt: str) -> int:
        """Run a spoken briefing prompt through the active session without invoking ASR."""
        return await self.start_text_turn(prompt, source="briefing")

    async def _stop_active(self) -> None:
        active, self._active = self._active, None
        if active is None:
            return
        active.relay.cancel_all()
        try:
            await active.worker.cancel()
        except Exception:
            pass
        try:
            await asyncio.wait_for(asyncio.shield(active.task), timeout=3.0)
        except Exception:
            active.task.cancel()

    async def shutdown(self) -> None:
        self._closing = True
        await self._stop_active()

    def create_app(self) -> FastAPI:
        app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
        app.add_middleware(
            CORSMiddleware,
            allow_origin_regex=r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$",
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["content-type", "authorization"],
            max_age=600,
        )

        @app.get("/health")
        async def health():
            return self.health_payload()

        @app.get("/voices")
        async def list_voices():
            return {
                "voices": voices_catalog(self.models_dir),
                "presets": ROLE_VOICES,
            }

        @app.post("/session")
        async def create_session(request: Request):
            if self._closing:
                return JSONResponse(
                    {"error": "Voice sidecar is shutting down."}, status_code=503
                )
            body = await request.body()
            if len(body) > MAX_BODY_BYTES:
                return JSONResponse(
                    {"error": "Session configuration too large."}, status_code=413
                )
            try:
                raw = json.loads(body)
                if isinstance(raw, dict) and isinstance(raw.get("voice"), str):
                    raw["voice"] = resolve_pocket_voice(raw["voice"])
                config = SessionConfig.model_validate(raw)
            except ValidationError as exc:
                return JSONResponse(
                    {"error": format_validation_error(exc)}, status_code=422
                )
            except (ValueError, UnicodeDecodeError):
                return JSONResponse(
                    {"error": "Session configuration is not valid JSON."},
                    status_code=400,
                )

            if self.state == "error":
                return JSONResponse(
                    {"error": self.error or "Voice models failed to load."},
                    status_code=503,
                )
            if self.engines is not None:
                try:
                    await asyncio.to_thread(self.engines.get_voice_state, config.voice)
                except Exception as exc:
                    return JSONResponse(
                        {"error": f"Could not prepare voice '{config.voice}': {exc}"},
                        status_code=500,
                    )

            ticket = self._tickets.issue(config)
            ws_host = "127.0.0.1" if self.host in ("0.0.0.0", "::") else self.host
            return {
                "wsUrl": f"ws://{ws_host}:{self.port}/ws",
                "token": ticket,
            }

        async def _handle_tts(request: Request):
            if self._closing:
                return JSONResponse(
                    {"error": "Voice sidecar is shutting down."}, status_code=503
                )
            body = await request.body()
            if len(body) > MAX_BODY_BYTES:
                return JSONResponse({"error": "Request too large."}, status_code=413)
            try:
                raw = json.loads(body)
                text = str(raw.get("text") or "").strip()
                voice = raw.get("voice")
                role = raw.get("role")
                speed = float(raw.get("speed", 1.0) or 1.0)
            except Exception:
                return JSONResponse({"error": "Invalid JSON body."}, status_code=400)

            if not text:
                return JSONResponse({"error": "Text is required."}, status_code=422)
            if len(text) > MAX_TTS_CHARS:
                return JSONResponse(
                    {"error": f"Text exceeds {MAX_TTS_CHARS} characters."}, status_code=413
                )
            if self.state != "ready" or self.engines is None:
                return JSONResponse(
                    {"error": f"Pocket TTS unavailable (state={self.state})."},
                    status_code=503,
                )
            resolved = resolve_pocket_voice(
                voice if isinstance(voice, str) else None,
                role if isinstance(role, str) else None,
            )
            async with self._synth_lock:
                try:
                    wav_bytes = await asyncio.to_thread(
                        self.engines.synthesize_wav, text, resolved, None, speed
                    )
                except Exception as exc:
                    logger.error(f"TTS failed: {type(exc).__name__}: {exc}")
                    return JSONResponse(
                        {"error": f"TTS synthesis failed ({type(exc).__name__})."},
                        status_code=500,
                    )
            return Response(
                content=wav_bytes,
                media_type="audio/wav",
                headers={"cache-control": "no-store"},
            )

        @app.post("/tts")
        async def tts_endpoint(request: Request):
            return await _handle_tts(request)

        @app.post("/speak")
        async def speak_endpoint(request: Request):
            return await _handle_tts(request)

        @app.post("/sample")
        async def sample_endpoint(request: Request):
            if self._closing:
                return JSONResponse(
                    {"error": "Voice sidecar is shutting down."}, status_code=503
                )
            body = await request.body()
            if len(body) > MAX_BODY_BYTES:
                return JSONResponse({"error": "Request too large."}, status_code=413)
            try:
                raw = json.loads(body)
                voice = str(raw.get("voice") or "alba").strip().lower()
            except Exception:
                return JSONResponse({"error": "Invalid JSON body."}, status_code=400)
            if not VOICE_NAME_RE.fullmatch(voice):
                return JSONResponse({"error": "Invalid voice name."}, status_code=422)
            if self.state != "ready" or self.engines is None:
                return JSONResponse(
                    {"error": f"Pocket TTS unavailable (state={self.state})."},
                    status_code=503,
                )
            resolved = resolve_pocket_voice(voice)
            async with self._synth_lock:
                try:
                    wav_bytes = await asyncio.to_thread(
                        self.engines.sample_wav, resolved
                    )
                except Exception as exc:
                    logger.error(f"Sample failed: {type(exc).__name__}: {exc}")
                    return JSONResponse(
                        {"error": f"Voice sample failed ({type(exc).__name__})."},
                        status_code=500,
                    )
            return Response(
                content=wav_bytes,
                media_type="audio/wav",
                headers={"cache-control": "no-store"},
            )

        @app.websocket("/ws")
        async def session_ws(websocket: WebSocket):
            if self._closing:
                await websocket.close(code=WS_FORBIDDEN)
                return
            config = self._tickets.redeem(websocket.query_params.get("token"))
            if config is None:
                await websocket.close(code=WS_FORBIDDEN)
                return
            await websocket.accept()
            await self._run_session(websocket, config)

        return app

    async def _run_session(self, websocket: WebSocket, config: SessionConfig) -> None:
        from pipeline import build_worker, run_worker

        await self._engines_ready.wait()
        if self._closing or self.engines is None:
            await websocket.close(code=WS_NOT_READY)
            return

        async with self._synth_lock:
            try:
                await asyncio.to_thread(self.engines.get_voice_state, config.voice)
            except Exception as exc:
                logger.error(f"Failed loading voice '{config.voice}': {exc}")
                await websocket.close(code=WS_NOT_READY)
                return

        await self._stop_active()

        worker, relay, control = build_worker(
            websocket, config, self.engines, self.brain
        )
        task = asyncio.current_task()
        assert task is not None
        active = _ActiveSession(
            worker=worker, relay=relay, control=control, task=task
        )
        self._active = active
        shown = (
            len(config.tools)
            if config.active_tools is None
            else len(config.active_tools)
        )
        logger.info(
            f"Voice session started | voice={config.voice} | tools={shown} | model={config.llm.model}"
        )
        try:
            await run_worker(worker)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error(f"Voice session ended with error: {type(exc).__name__}: {exc}")
        finally:
            relay.cancel_all()
            if self._active is active:
                self._active = None
            logger.info("Voice session ended.")


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Observatory Pipecat Voice Sidecar")
    parser.add_argument(
        "--host", default=os.environ.get("VOICE_HOST", "127.0.0.1")
    )
    parser.add_argument(
        "--port", type=int, default=int(os.environ.get("VOICE_PORT", "8765"))
    )
    parser.add_argument(
        "--models-dir",
        type=Path,
        default=DEFAULT_MODELS_DIR,
    )
    parser.add_argument("--standby", action="store_true")
    parser.add_argument("--no-models", action="store_true")
    # Legacy flags kept harmlessly for compatibility with old invocations
    parser.add_argument("--no-stt", action="store_true")
    parser.add_argument("--no-tts", action="store_true")
    parser.add_argument("--no-onnx", action="store_true")
    return parser.parse_args(argv)


async def _serve(args: argparse.Namespace) -> None:
    import uvicorn

    no_models = bool(args.no_models or (args.no_stt and args.no_tts))
    vs = VoiceServer(
        host=args.host,
        port=args.port,
        models_dir=args.models_dir,
        standby=args.standby,
        no_models=no_models,
    )
    loop = asyncio.get_running_loop()

    def _bg_load() -> None:
        if args.standby or no_models:
            return
        try:
            print(
                f"[voice-sidecar] Loading faster-whisper + Kyutai Pocket TTS from {args.models_dir}...",
                flush=True,
            )
            engines = load_speech_engines(args.models_dir)
            loop.call_soon_threadsafe(vs.set_engines, engines)
            print(
                f"[voice-sidecar] Ready | voices={', '.join(engines.installed_voice_names())}",
                flush=True,
            )
        except BaseException as exc:
            msg = f"{type(exc).__name__}: {exc}"
            print(f"[voice-sidecar] Model load error: {msg}", file=sys.stderr, flush=True)
            loop.call_soon_threadsafe(vs.set_failed, msg)

    threading.Thread(target=_bg_load, name="voice-model-load", daemon=True).start()

    config = uvicorn.Config(
        vs.app,
        host=args.host,
        port=args.port,
        access_log=False,
        log_level="warning",
        ws_max_size=2 * 1024 * 1024,
        timeout_graceful_shutdown=2,
    )
    server = uvicorn.Server(config)
    print(
        f"[voice-sidecar] Listening on http://{args.host}:{args.port} (engine=pipecat+pocket-tts)",
        flush=True,
    )
    try:
        await server.serve()
    finally:
        await vs.shutdown()


def main() -> None:
    args = parse_args()
    asyncio.run(_serve(args))


if __name__ == "__main__":
    main()
