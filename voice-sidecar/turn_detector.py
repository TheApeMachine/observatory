"""
CPU-only turn detection helpers and Pipecat Smart Turn v3.2 (INT8 ONNX)
integration with graceful fallback to Silero VAD speech-timeout (`silero-vad-timeout`).
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Optional

import numpy as np

CACHE_DIR = Path(
    os.environ.get(
        "OBSERVATORY_VOICE_CACHE",
        os.path.join(Path.home(), ".cache", "observatory-voice"),
    )
)

SMART_TURN_REPO = "pipecat-ai/smart-turn-v3"
SMART_TURN_FILE = "smart-turn-v3.2-cpu.onnx"

VAD_SR = 16000
SMART_TURN_THRESHOLD = float(os.environ.get("SMART_TURN_THRESHOLD", "0.5"))

_BACKCHANNEL_SET = {
    "mhm",
    "mmhm",
    "uh huh",
    "uhhuh",
    "yeah",
    "yep",
    "yup",
    "yes",
    "okay",
    "ok",
    "right",
    "sure",
    "nice",
    "cool",
    "got it",
    "hmm",
    "hm",
    "oh",
    "ah",
    "aha",
}


def is_backchannel(text: str) -> bool:
    """Return True for brief conversational backchannels that should not interrupt."""
    cleaned = re.sub(r"[^\w\s]", "", text.lower()).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        return True
    if cleaned in _BACKCHANNEL_SET:
        return True
    words = cleaned.split()
    return len(words) == 1 and words[0] in _BACKCHANNEL_SET


def _hz_to_mel(hz: np.ndarray) -> np.ndarray:
    return 2595.0 * np.log10(1.0 + hz / 700.0)


def _mel_to_hz(mel: np.ndarray) -> np.ndarray:
    return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)


def _build_whisper_mel_filterbank(
    sr: int = 16000, n_fft: int = 400, n_mels: int = 80
) -> np.ndarray:
    """Pure-numpy Slaney-normalized 80-bin mel filterbank matching Whisper feature extraction."""
    f_min = 0.0
    f_max = sr / 2.0
    n_freqs = n_fft // 2 + 1
    fft_freqs = np.linspace(0.0, f_max, n_freqs)
    mels = np.linspace(
        _hz_to_mel(np.array(f_min)), _hz_to_mel(np.array(f_max)), n_mels + 2
    )
    hz = _mel_to_hz(mels)

    fb = np.zeros((n_mels, n_freqs), dtype=np.float32)
    for i in range(n_mels):
        lower, center, upper = hz[i], hz[i + 1], hz[i + 2]
        up = (fft_freqs - lower) / max(1e-6, center - lower)
        down = (upper - fft_freqs) / max(1e-6, upper - center)
        fb[i] = np.maximum(0.0, np.minimum(up, down))
        enorm = 2.0 / max(1e-6, upper - lower)
        fb[i] *= enorm
    return fb


_WHISPER_MEL_FB = _build_whisper_mel_filterbank(16000, 400, 80)
_WHISPER_WINDOW = np.hanning(400).astype(np.float32)


def extract_whisper_log_mel(
    audio_16k: np.ndarray, max_seconds: float = 8.0
) -> np.ndarray:
    """
    Pure-numpy Whisper 80-bin log-mel spectrogram shaped (1, 80, 800) for Smart Turn v3.2.
    Trailing audio is aligned to the END of the 8-second window (left zero-padded).
    """
    target_len = int(max_seconds * VAD_SR)
    audio = np.asarray(audio_16k, dtype=np.float32).reshape(-1)
    if audio.size > target_len:
        audio = audio[-target_len:]
    elif audio.size < target_len:
        pad = np.zeros(target_len - audio.size, dtype=np.float32)
        audio = np.concatenate([pad, audio])

    n_fft = 400
    hop = 160
    padded = np.pad(audio, (n_fft // 2, n_fft // 2), mode="reflect")
    n_frames = target_len // hop  # 800 frames for 8.0s
    idx = np.arange(n_fft)[None, :] + np.arange(n_frames)[:, None] * hop
    frames = padded[idx] * _WHISPER_WINDOW[None, :]
    spec = np.fft.rfft(frames, n=n_fft, axis=1)
    power = (spec.real**2 + spec.imag**2).astype(np.float32)
    mel = (_WHISPER_MEL_FB.astype(np.float64) @ power.T.astype(np.float64)).astype(
        np.float32
    )
    log_mel = np.log10(np.maximum(mel, 1e-10))
    log_mel = np.maximum(log_mel, log_mel.max() - 8.0)
    log_mel = (log_mel + 4.0) / 4.0
    return log_mel[None, :, :].astype(np.float32)


def resolve_smart_turn_onnx_path(allow_download: bool = False) -> Optional[str]:
    """Locate the Smart Turn v3.2 ONNX file on disk (or optionally download via HF Hub)."""
    explicit = os.environ.get("OBSERVATORY_SMART_TURN_ONNX", "").strip()
    if explicit and Path(explicit).is_file():
        return explicit

    cached = CACHE_DIR / SMART_TURN_FILE
    if cached.is_file():
        return str(cached)

    try:
        import huggingface_hub

        path = huggingface_hub.hf_hub_download(
            SMART_TURN_REPO,
            SMART_TURN_FILE,
            local_files_only=not allow_download,
        )
        if path and Path(path).is_file():
            return str(path)
    except Exception:
        pass
    return None


class SmartTurnV3:
    """Pipecat Smart Turn v3.2 INT8 ONNX on CPU (~12 ms, zero GPU contention)."""

    def __init__(
        self,
        enabled: bool = True,
        allow_download: bool = False,
        model_path: Optional[str] = None,
    ) -> None:
        self.enabled = enabled
        self.backend = "silero-vad-timeout"
        self.model_path: Optional[str] = model_path
        self._session = None
        self._input_name = "input_features"
        if enabled:
            self._try_load(allow_download=allow_download)

    def _try_load(self, allow_download: bool = False) -> None:
        try:
            import onnxruntime as ort

            path = self.model_path or resolve_smart_turn_onnx_path(
                allow_download=allow_download
            )
            if not path:
                self._session = None
                self.backend = "silero-vad-timeout"
                return
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 2
            opts.inter_op_num_threads = 1
            self._session = ort.InferenceSession(
                path, sess_options=opts, providers=["CPUExecutionProvider"]
            )
            inputs = self._session.get_inputs()
            if inputs:
                self._input_name = inputs[0].name
            self.model_path = path
            self.backend = "smart-turn-v3.2-cpu"
        except Exception:
            self._session = None
            self.backend = "silero-vad-timeout"

    def predict_complete(self, audio_16k: np.ndarray) -> tuple[bool, float]:
        """Return (is_complete, probability)."""
        if self._session is None:
            return True, 1.0
        try:
            feats = extract_whisper_log_mel(audio_16k, max_seconds=8.0)
            outs = self._session.run(None, {self._input_name: feats})
            raw = float(np.asarray(outs[0]).reshape(-1)[0])
            prob = raw if 0.0 <= raw <= 1.0 else float(1.0 / (1.0 + np.exp(-raw)))
            return prob >= SMART_TURN_THRESHOLD, prob
        except Exception:
            return True, 1.0


def create_pipecat_turn_analyzer(
    use_onnx: bool = True,
    allow_download: bool = False,
) -> tuple[Optional[Any], str]:
    """
    Create a Pipecat `LocalSmartTurnAnalyzerV3` instance when Smart Turn v3.2 ONNX
    is available locally, or fall back cleanly to `silero-vad-timeout`.
    """
    if not use_onnx or os.environ.get("OBSERVATORY_DISABLE_SMART_TURN") == "1":
        return None, "silero-vad-timeout"
    path = resolve_smart_turn_onnx_path(allow_download=allow_download)
    if not path:
        return None, "silero-vad-timeout"
    try:
        from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import (
            LocalSmartTurnAnalyzerV3,
        )

        analyzer = LocalSmartTurnAnalyzerV3(
            smart_turn_model_path=path,
            cpu_count=2,
        )
        return analyzer, "smart-turn-v3.2-cpu"
    except Exception:
        return None, "silero-vad-timeout"
