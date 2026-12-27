"""Shared CPU speech engines: faster-whisper base.en + Kyutai Pocket TTS.

Both models load once per process on CPU (zero GPU contention with local LLMs)
and are shared across active Pipecat voice sessions, `/tts`, `/speak`, and `/sample`.
"""

from __future__ import annotations

import io
import os
import tempfile
import threading
import wave
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import numpy as np

from models import (
    DEFAULT_MODELS_DIR,
    DEFAULT_VOICE,
    POCKET_VOICES,
    STARTUP_VOICES,
    STT_DIR,
    TTS_DIR,
    ensure_core_models,
    ensure_voice,
    installed_voices,
    resolve_pocket_voice,
)

SAMPLE_RATE = 24000
SAMPLE_SENTENCE = "Hello. This is how I sound when I answer you."


def _default_stt_threads() -> int:
    override = os.environ.get("OBSERVATORY_VOICE_STT_THREADS", "").strip()
    if override.isdigit():
        return max(1, int(override))
    return max(1, min(4, (os.cpu_count() or 2) // 2))


def _build_local_pocket_config(tts_dir: Path) -> str:
    """Create a local-only Pocket TTS YAML config so nothing fetches remotely at load."""
    import yaml
    from pocket_tts.models import tts_model as pocket_module

    base_cfg = Path(pocket_module.CONFIGS_DIR) / "english.yaml"
    cfg = yaml.safe_load(base_cfg.read_text(encoding="utf-8"))
    cfg["weights_path"] = str(tts_dir / "model.safetensors")
    cfg.pop("weights_path_without_voice_cloning", None)
    cfg["flow_lm"]["lookup_table"]["tokenizer_path"] = str(tts_dir / "tokenizer.model")
    return yaml.safe_dump(cfg)


def load_pocket_tts(tts_dir: Path) -> Any:
    from pocket_tts import TTSModel

    fd, cfg_path = tempfile.mkstemp(prefix="observatory-pocket-tts-", suffix=".yaml")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(_build_local_pocket_config(tts_dir))
        return TTSModel.load_model(config=cfg_path)
    finally:
        try:
            os.unlink(cfg_path)
        except OSError:
            pass


def _pcm_to_wav(pcm: bytes, sample_rate: int = SAMPLE_RATE) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buf.getvalue()


@dataclass
class SpeechEngines:
    whisper: Any
    tts: Any
    models_dir: Path = DEFAULT_MODELS_DIR
    tts_sample_rate: int = SAMPLE_RATE
    voice_states: dict[str, Any] = field(default_factory=dict)
    _voice_lock: threading.Lock = field(default_factory=threading.Lock)
    _synth_lock: threading.Lock = field(default_factory=threading.Lock)
    _wav_cache: OrderedDict[tuple[str, str], bytes] = field(default_factory=OrderedDict)

    def has_voice(self, name: str) -> bool:
        resolved = resolve_pocket_voice(name)
        return resolved in POCKET_VOICES

    def installed_voice_names(self) -> list[str]:
        return installed_voices(self.models_dir)

    def get_voice_state(self, name: str) -> Any:
        """Return cached voice state, downloading and loading the embedding on demand."""
        resolved = resolve_pocket_voice(name)
        state = self.voice_states.get(resolved)
        if state is not None:
            return state
        with self._voice_lock:
            state = self.voice_states.get(resolved)
            if state is not None:
                return state
            path = ensure_voice(self.models_dir, resolved)
            state = self.tts.get_state_for_audio_prompt(str(path))
            self.voice_states[resolved] = state
            return state

    def synthesize_wav(
        self,
        text: str,
        voice: Optional[str] = None,
        role: Optional[str] = None,
        speed: float = 1.0,
    ) -> bytes:
        """Blocking: synthesize `text` into 24 kHz mono signed 16-bit PCM WAV bytes."""
        del speed  # Pocket TTS uses natural pacing per voice embedding
        import torch

        clean = " ".join((text or "").split()).strip()
        if not clean:
            raise ValueError("Cannot synthesize empty text")
        resolved = resolve_pocket_voice(voice, role)
        cache_key = (resolved, clean)
        cached = self._wav_cache.get(cache_key)
        if cached is not None:
            self._wav_cache.move_to_end(cache_key)
            return cached

        state = self.get_voice_state(resolved)
        with self._synth_lock:
            chunks = [
                (chunk.clamp(-1.0, 1.0) * 32767.0).to(torch.int16).numpy().tobytes()
                for chunk in self.tts.generate_audio_stream(state, clean, copy_state=True)
            ]
        pcm = b"".join(chunks)
        if not pcm:
            raise RuntimeError("Pocket TTS produced empty audio")
        wav_bytes = _pcm_to_wav(pcm, self.tts_sample_rate)
        if len(clean) <= 280:
            self._wav_cache[cache_key] = wav_bytes
            while len(self._wav_cache) > 48:
                self._wav_cache.popitem(last=False)
        return wav_bytes

    def sample_wav(self, voice: str) -> bytes:
        return self.synthesize_wav(SAMPLE_SENTENCE, voice=voice)


def load_speech_engines(
    models_dir: Path = DEFAULT_MODELS_DIR,
    startup_voices: tuple[str, ...] = STARTUP_VOICES,
) -> SpeechEngines:
    """Blocking: download missing pinned models, load CPU runtimes, and warm up."""
    from tqdm import tqdm

    # Prevent multiprocessing resource-tracker child processes inside tqdm
    tqdm.set_lock(threading.RLock())

    stt_dir, tts_dir = ensure_core_models(models_dir, startup_voices=startup_voices)

    from faster_whisper import WhisperModel

    threads = _default_stt_threads()
    whisper = WhisperModel(
        str(stt_dir),
        device="cpu",
        compute_type="int8",
        cpu_threads=threads,
        local_files_only=True,
    )

    tts = load_pocket_tts(tts_dir)
    engines = SpeechEngines(
        whisper=whisper,
        tts=tts,
        models_dir=models_dir,
        tts_sample_rate=int(getattr(tts, "sample_rate", SAMPLE_RATE)),
    )

    for v in startup_voices:
        try:
            engines.get_voice_state(v)
        except Exception:
            pass

    # Pre-warm both runtimes so the first conversational turn avoids lazy init
    segments, _ = whisper.transcribe(
        np.zeros(16000, dtype=np.float32), language="en", beam_size=1
    )
    list(segments)
    warm_voice = DEFAULT_VOICE if DEFAULT_VOICE in engines.voice_states else (
        next(iter(engines.voice_states), None)
    )
    if warm_voice:
        st = engines.voice_states[warm_voice]
        for _ in tts.generate_audio_stream(st, "Ready.", copy_state=True):
            break

    return engines


def resolve_models_dirs(models_dir: Path = DEFAULT_MODELS_DIR) -> tuple[Path, Path]:
    return models_dir / STT_DIR, models_dir / TTS_DIR
