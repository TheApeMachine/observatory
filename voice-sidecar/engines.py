"""
Single-process serialized MLX Speech Engines:
  - AsrEngine:       parakeet-tdt-0.6b-v3 -> mlx-audio STT -> mlx-whisper
  - MasterTtsEngine: Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit -> Kokoro-82M fallback
  - KokoroTtsEngine: Kokoro-82M-bf16 for sub-agents & POST /tts

All MLX GPU calls run strictly serialized through a single Lock + single-worker
ThreadPoolExecutor so Metal command buffers never collide.
"""

from __future__ import annotations

import asyncio
import io
import os
import tempfile
import threading
import time
import wave
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Optional

import numpy as np

from turn_detector import resample_linear

SAMPLE_RATE = 24000

DEFAULT_ASR_MODEL = "mlx-community/parakeet-tdt-0.6b-v3"
DEFAULT_WHISPER_MODEL = "mlx-community/whisper-small.en-mlx"
DEFAULT_MASTER_TTS_MODEL = "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"
DEFAULT_MASTER_TTS_VOICE = "Vivian"
DEFAULT_MASTER_TTS_INSTRUCT = (
    "Warm, calm, perceptive, natural conversational cadence."
)
DEFAULT_KOKORO_REPO = "mlx-community/Kokoro-82M-bf16"

KOKORO_ROLE_VOICES: dict[str, str] = {
    "biscuit": "am_adam",
    "graph-builder": "am_adam",
    "architect": "am_adam",
    "warden": "bm_george",
    "warden-guard": "bm_george",
    "alert": "bf_emma",
    "critical": "bf_emma",
    "seismic": "bf_emma",
    "audio-output": "bf_emma",
    "vesper": "af_sky",
    "pathfinder": "af_sky",
    "sparky": "am_michael",
    "zeta": "am_michael",
    "kestrel": "am_michael",
    "paladin": "am_michael",
    "subagent": "af_sky",
    "os": "af_heart",
    "default": "af_heart",
}

_WHISPER_HALLUCINATIONS = {
    "you",
    "thank you",
    "thank you.",
    "thanks for watching",
    "thanks for watching.",
    "bye.",
    "subtitles by the amara.org community",
}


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


def resolve_kokoro_voice(voice: Optional[str], role: Optional[str]) -> tuple[str, str]:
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


def clean_transcript(text: str) -> str:
    s = " ".join((text or "").split()).strip()
    if not s:
        return ""
    if s.lower() in _WHISPER_HALLUCINATIONS:
        return ""
    if not any(ch.isalnum() for ch in s):
        return ""
    return s


class AsrEngine:
    """Fast Apple Silicon MLX STT: parakeet-tdt-0.6b-v3 -> mlx-audio -> mlx-whisper."""

    def __init__(
        self,
        backend: str,
        model_id: str,
        whisper_fallback: str,
        mlx_lock: threading.Lock,
        executor: ThreadPoolExecutor,
        enabled: bool = True,
    ) -> None:
        self.requested_backend = backend
        self.model_id = model_id
        self.whisper_fallback = whisper_fallback
        self._lock = mlx_lock
        self._executor = executor
        self.enabled = enabled
        self.active_backend = "disabled" if not enabled else "loading"
        self.state = "disabled" if not enabled else "idle"
        self.error = ""
        self._model: Any = None

    def _ensure_loaded_sync(self) -> tuple[str, Any]:
        if self._model is not None:
            return self.active_backend, self._model

        candidates: list[str]
        if self.requested_backend == "parakeet":
            candidates = ["parakeet"]
        elif self.requested_backend == "qwen3":
            candidates = ["mlx-audio"]
        elif self.requested_backend == "whisper":
            candidates = ["whisper"]
        else:
            candidates = ["parakeet", "mlx-audio", "whisper"]

        self.state = "loading"
        last_err = ""
        for cand in candidates:
            try:
                if cand == "parakeet":
                    import parakeet_mlx

                    model = parakeet_mlx.from_pretrained(self.model_id)
                    self._model = model
                    self.active_backend = f"parakeet ({os.path.basename(self.model_id)})"
                    self.state = "ready"
                    self.error = ""
                    return self.active_backend, model
                if cand == "mlx-audio":
                    from mlx_audio.stt.utils import load as load_stt

                    model = load_stt(self.model_id)
                    self._model = model
                    self.active_backend = f"mlx-audio ({os.path.basename(self.model_id)})"
                    self.state = "ready"
                    self.error = ""
                    return self.active_backend, model
                if cand == "whisper":
                    import mlx_whisper  # noqa: F401

                    self._model = "mlx-whisper"
                    self.active_backend = (
                        f"mlx-whisper ({os.path.basename(self.whisper_fallback)})"
                    )
                    self.state = "ready"
                    self.error = ""
                    return self.active_backend, self._model
            except Exception as exc:
                last_err = str(exc)
                continue

        self.state = "error"
        self.error = last_err or "No ASR backend available"
        raise RuntimeError(self.error)

    def _transcribe_sync(self, audio_16k: np.ndarray) -> tuple[str, int, str]:
        t0 = time.perf_counter()
        with self._lock:
            label, model = self._ensure_loaded_sync()
            if label.startswith("parakeet"):
                import soundfile as sf

                tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
                tmp_path = tmp.name
                tmp.close()
                try:
                    sf.write(tmp_path, audio_16k, 16000, subtype="PCM_16")
                    res = model.transcribe(tmp_path)
                    raw_text = str(getattr(res, "text", res))
                finally:
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass
            elif label.startswith("mlx-audio"):
                import soundfile as sf

                tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
                tmp_path = tmp.name
                tmp.close()
                try:
                    sf.write(tmp_path, audio_16k, 16000, subtype="PCM_16")
                    res = model.generate(tmp_path)
                    raw_text = str(getattr(res, "text", res))
                finally:
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass
            else:
                import mlx_whisper

                res = mlx_whisper.transcribe(
                    audio_16k,
                    path_or_hf_repo=self.whisper_fallback,
                    language="en",
                    fp16=True,
                    condition_on_previous_text=False,
                    verbose=False,
                )
                raw_text = str(res.get("text", ""))

        ms = int((time.perf_counter() - t0) * 1000)
        return clean_transcript(raw_text), ms, label

    async def transcribe(self, audio_16k: np.ndarray) -> tuple[str, int, str]:
        if not self.enabled:
            return "", 0, "disabled"
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, self._transcribe_sync, audio_16k)

    def warm_sync(self) -> None:
        if not self.enabled:
            return
        with self._lock:
            self._ensure_loaded_sync()


class KokoroTtsEngine:
    """Fast Kokoro-82M (`mlx-audio`) synthesizer for sub-agents & POST /tts."""

    def __init__(
        self,
        repo_id: str,
        mlx_lock: threading.Lock,
        executor: ThreadPoolExecutor,
        enabled: bool = True,
    ) -> None:
        self.repo_id = repo_id
        self.enabled = enabled
        self.state = "disabled" if not enabled else "idle"
        self.error = ""
        self._model: Any = None
        self._lock = mlx_lock
        self._executor = executor
        self._cache: OrderedDict[tuple[str, str, float], bytes] = OrderedDict()

    def _ensure_loaded_sync(self) -> Any:
        if self._model is not None:
            return self._model
        self.state = "loading"
        from mlx_audio.tts.utils import load_model

        model = load_model(self.repo_id)
        self._model = model
        self.state = "ready"
        self.error = ""
        return model

    def synthesize_array_sync(
        self,
        text: str,
        voice: str,
        lang_code: str,
        speed: float,
        cancel_event: Optional[threading.Event] = None,
    ) -> np.ndarray:
        with self._lock:
            model = self._ensure_loaded_sync()
            chunks: list[np.ndarray] = []
            sr = SAMPLE_RATE
            for result in model.generate(
                text=text,
                voice=voice,
                speed=speed,
                lang_code=lang_code,
                verbose=False,
            ):
                if cancel_event and cancel_event.is_set():
                    break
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
                return np.empty(0, dtype=np.float32)
            merged = np.concatenate(chunks)
            if sr != SAMPLE_RATE:
                merged = resample_linear(merged, sr, SAMPLE_RATE)
            self.error = ""
            return merged

    def _synthesize_wav_sync(
        self, text: str, voice: str, lang_code: str, speed: float
    ) -> bytes:
        key = (text, voice, round(speed, 2))
        cached = self._cache.get(key)
        if cached is not None:
            self._cache.move_to_end(key)
            return cached
        arr = self.synthesize_array_sync(text, voice, lang_code, speed)
        if arr.size == 0:
            raise RuntimeError("Kokoro generated empty audio")
        wav_bytes = float32_to_wav_bytes(arr, SAMPLE_RATE)
        self._cache[key] = wav_bytes
        while len(self._cache) > 48:
            self._cache.popitem(last=False)
        return wav_bytes

    async def synthesize_wav(
        self, text: str, voice: str, lang_code: str, speed: float
    ) -> bytes:
        if not self.enabled:
            raise RuntimeError("Kokoro TTS disabled")
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(
            self._executor,
            self._synthesize_wav_sync,
            text,
            voice,
            lang_code,
            speed,
        )

    def warm_sync(self) -> None:
        if not self.enabled:
            return
        with self._lock:
            self._ensure_loaded_sync()


class MasterTtsEngine:
    """
    Expressive Master OS voice: Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit via mlx-audio,
    with automatic graceful fallback to Kokoro-82M.
    """

    def __init__(
        self,
        backend: str,
        model_id: str,
        voice: str,
        instruct: str,
        kokoro: KokoroTtsEngine,
        mlx_lock: threading.Lock,
        executor: ThreadPoolExecutor,
        enabled: bool = True,
    ) -> None:
        self.requested_backend = backend
        self.model_id = model_id
        self.voice = voice
        self.instruct = instruct
        self.kokoro = kokoro
        self._lock = mlx_lock
        self._executor = executor
        self.enabled = enabled
        self.active_backend = "disabled" if not enabled else "idle"
        self.state = "disabled" if not enabled else "idle"
        self.error = ""
        self._qwen_model: Any = None

    def _ensure_loaded_sync(self) -> str:
        if self.active_backend.startswith("qwen3") or self.active_backend.startswith(
            "kokoro"
        ):
            return self.active_backend

        if self.requested_backend == "qwen3":
            self.state = "loading"
            try:
                from mlx_audio.tts.utils import load_model

                self._qwen_model = load_model(self.model_id)
                self.active_backend = f"qwen3-tts ({os.path.basename(self.model_id)})"
                self.state = "ready"
                self.error = ""
                return self.active_backend
            except Exception as exc:
                self.error = f"Qwen3-TTS fallback to Kokoro: {exc}"

        if self.kokoro.enabled:
            self.kokoro._ensure_loaded_sync()
            self.active_backend = f"kokoro ({os.path.basename(self.kokoro.repo_id)})"
            self.state = "ready"
            return self.active_backend

        self.state = "error"
        raise RuntimeError(self.error or "No Master TTS backend available")

    def _synthesize_stream_sync(
        self,
        text: str,
        speed: float,
        cancel_event: threading.Event,
        on_chunk: Callable[[np.ndarray], None],
    ) -> None:
        if not self.enabled or cancel_event.is_set():
            return
        with self._lock:
            backend = self._ensure_loaded_sync()
            if backend.startswith("qwen3") and self._qwen_model is not None:
                model = self._qwen_model
                if hasattr(model, "generate_custom_voice"):
                    gen = model.generate_custom_voice(
                        text=text,
                        speaker=self.voice,
                        language="auto",
                        instruct=self.instruct,
                        stream=True,
                        verbose=False,
                    )
                else:
                    gen = model.generate(
                        text=text,
                        voice=self.voice,
                        instruct=self.instruct,
                        speed=speed,
                        stream=True,
                        verbose=False,
                    )
                for result in gen:
                    if cancel_event.is_set():
                        break
                    audio = getattr(result, "audio", None)
                    if audio is None:
                        continue
                    arr = np.asarray(audio, dtype=np.float32).reshape(-1)
                    if arr.size == 0:
                        continue
                    rsr = getattr(result, "sample_rate", None)
                    sr = int(rsr) if isinstance(rsr, (int, float)) and rsr > 0 else SAMPLE_RATE
                    if sr != SAMPLE_RATE:
                        arr = resample_linear(arr, sr, SAMPLE_RATE)
                    on_chunk(arr)
            else:
                kvoice = self.voice if self.voice.startswith(("a", "b")) else "af_heart"
                vid, lang = resolve_kokoro_voice(kvoice, "os")
                model = self.kokoro._ensure_loaded_sync()
                for result in model.generate(
                    text=text,
                    voice=vid,
                    speed=speed,
                    lang_code=lang,
                    verbose=False,
                ):
                    if cancel_event.is_set():
                        break
                    audio = getattr(result, "audio", None)
                    if audio is None:
                        continue
                    arr = np.asarray(audio, dtype=np.float32).reshape(-1)
                    if arr.size == 0:
                        continue
                    rsr = getattr(result, "sample_rate", None)
                    sr = int(rsr) if isinstance(rsr, (int, float)) and rsr > 0 else SAMPLE_RATE
                    if sr != SAMPLE_RATE:
                        arr = resample_linear(arr, sr, SAMPLE_RATE)
                    on_chunk(arr)

    async def synthesize_stream(
        self,
        text: str,
        speed: float,
        cancel_event: threading.Event,
        on_chunk_async: Callable[[np.ndarray], None],
    ) -> None:
        if not self.enabled or not text.strip():
            return
        loop = asyncio.get_running_loop()

        def _cb(arr: np.ndarray) -> None:
            loop.call_soon_threadsafe(on_chunk_async, arr)

        await loop.run_in_executor(
            self._executor,
            self._synthesize_stream_sync,
            text,
            speed,
            cancel_event,
            _cb,
        )

    def warm_sync(self) -> None:
        if not self.enabled:
            return
        with self._lock:
            self._ensure_loaded_sync()
