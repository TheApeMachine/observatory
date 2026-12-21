"""
CPU-only turn detection, pre-roll ring buffer, Silero VAD, and
Pipecat Smart Turn v3.2 (INT8 ONNX) with zero MLX GPU contention.
"""

from __future__ import annotations

import os
import re
import time
import urllib.request
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np

CACHE_DIR = Path(
    os.environ.get(
        "OBSERVATORY_VOICE_CACHE",
        os.path.join(Path.home(), ".cache", "observatory-voice"),
    )
)

SILERO_VAD_URL = (
    "https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx"
)
SMART_TURN_REPO = "pipecat-ai/smart-turn-v3"
SMART_TURN_FILE = "smart-turn-v3.2-cpu.onnx"

INPUT_SR = 24000
VAD_SR = 16000
VAD_FRAME_SAMPLES = 512  # 32 ms @ 16 kHz
PREROLL_SAMPLES_24K = int(INPUT_SR * 0.30)  # 300 ms pre-roll

PAUSE_CHECK_SEC = float(os.environ.get("VAD_PAUSE_CHECK_SEC", "0.22"))
MAX_INCOMPLETE_PAUSE_SEC = float(os.environ.get("VAD_MAX_INCOMPLETE_PAUSE_SEC", "1.65"))
SMART_TURN_RECHECK_SEC = 0.25
BARGE_IN_MIN_SPEECH_SEC = float(os.environ.get("BARGE_IN_MIN_SPEECH_SEC", "0.22"))
MIN_UTTERANCE_SPEECH_SEC = float(os.environ.get("VAD_MIN_SPEECH_SEC", "0.28"))
MAX_UTTERANCE_SEC = float(os.environ.get("VAD_MAX_UTTERANCE_SEC", "20.0"))
VAD_THRESHOLD = float(os.environ.get("VAD_THRESHOLD", "0.5"))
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


def resample_linear(samples: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
    if src_sr == dst_sr or samples.size == 0:
        return samples.astype(np.float32, copy=False)
    out_len = max(1, int(round(samples.size * (dst_sr / float(src_sr)))))
    x_old = np.linspace(0.0, 1.0, num=samples.size, endpoint=False)
    x_new = np.linspace(0.0, 1.0, num=out_len, endpoint=False)
    return np.interp(x_new, x_old, samples).astype(np.float32)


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
    mels = np.linspace(_hz_to_mel(np.array(f_min)), _hz_to_mel(np.array(f_max)), n_mels + 2)
    hz = _mel_to_hz(mels)

    fb = np.zeros((n_mels, n_freqs), dtype=np.float32)
    for i in range(n_mels):
        lower, center, upper = hz[i], hz[i + 1], hz[i + 2]
        up = (fft_freqs - lower) / max(1e-6, center - lower)
        down = (upper - fft_freqs) / max(1e-6, upper - center)
        fb[i] = np.maximum(0.0, np.minimum(up, down))
        # Slaney area normalization
        enorm = 2.0 / max(1e-6, upper - lower)
        fb[i] *= enorm
    return fb


_WHISPER_MEL_FB = _build_whisper_mel_filterbank(16000, 400, 80)
_WHISPER_WINDOW = np.hanning(400).astype(np.float32)


def extract_whisper_log_mel(audio_16k: np.ndarray, max_seconds: float = 8.0) -> np.ndarray:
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
    # Center-reflect pad matching Whisper STFT framing
    padded = np.pad(audio, (n_fft // 2, n_fft // 2), mode="reflect")
    n_frames = target_len // hop  # 800 frames for 8.0s
    idx = (np.arange(n_fft)[None, :] + np.arange(n_frames)[:, None] * hop)
    frames = padded[idx] * _WHISPER_WINDOW[None, :]
    spec = np.fft.rfft(frames, n=n_fft, axis=1)
    power = (spec.real ** 2 + spec.imag ** 2).astype(np.float32)  # (800, 201)
    mel = (_WHISPER_MEL_FB.astype(np.float64) @ power.T.astype(np.float64)).astype(
        np.float32
    )  # (80, 800)
    log_mel = np.log10(np.maximum(mel, 1e-10))
    log_mel = np.maximum(log_mel, log_mel.max() - 8.0)
    log_mel = (log_mel + 4.0) / 4.0
    return log_mel[None, :, :].astype(np.float32)


class SileroVad:
    """CPU ONNX Runtime Silero VAD with clean adaptive RMS+ZCR fallback."""

    def __init__(self, enabled: bool = True) -> None:
        self.enabled = enabled
        self.backend = "adaptive-rms"
        self._session = None
        self._state = np.zeros((2, 1, 128), dtype=np.float32)
        self._context = np.zeros((1, 64), dtype=np.float32)
        self._noise_floor = 0.008
        if enabled:
            self._try_load()

    def _try_load(self) -> None:
        try:
            import onnxruntime as ort

            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            model_path = CACHE_DIR / "silero_vad.onnx"
            if not model_path.exists():
                urllib.request.urlretrieve(SILERO_VAD_URL, str(model_path))
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 1
            opts.inter_op_num_threads = 1
            self._session = ort.InferenceSession(
                str(model_path), sess_options=opts, providers=["CPUExecutionProvider"]
            )
            self.backend = "silero-vad-onnx"
        except Exception:
            self._session = None
            self.backend = "adaptive-rms"

    def reset(self) -> None:
        self._state = np.zeros((2, 1, 128), dtype=np.float32)
        self._context = np.zeros((1, 64), dtype=np.float32)

    def speech_prob(self, frame_512_16k: np.ndarray) -> float:
        x = np.asarray(frame_512_16k, dtype=np.float32).reshape(-1)
        if x.size != VAD_FRAME_SAMPLES:
            if x.size < VAD_FRAME_SAMPLES:
                x = np.pad(x, (0, VAD_FRAME_SAMPLES - x.size))
            else:
                x = x[:VAD_FRAME_SAMPLES]

        if self._session is not None:
            try:
                inp = np.concatenate([self._context, x[None, :]], axis=1)
                self._context = x[-64:][None, :].copy()
                sr_arr = np.array(VAD_SR, dtype=np.int64)
                outs = self._session.run(
                    None, {"input": inp, "state": self._state, "sr": sr_arr}
                )
                prob = float(np.asarray(outs[0]).reshape(-1)[0])
                self._state = np.asarray(outs[1], dtype=np.float32)
                return max(0.0, min(1.0, prob))
            except Exception:
                pass

        # Fallback: adaptive noise-floor RMS + zero-crossing rate heuristic
        rms = float(np.sqrt(np.mean(x * x)))
        if rms < self._noise_floor * 1.4:
            self._noise_floor = self._noise_floor * 0.96 + rms * 0.04
        thresh = max(0.015, self._noise_floor * 3.0)
        zcr = float(np.mean(np.abs(np.diff(np.sign(x))))) * 0.5
        if zcr > 0.45:
            return 0.1
        return float(max(0.0, min(1.0, (rms / thresh) * 0.65)))


class SmartTurnV3:
    """Pipecat Smart Turn v3.2 INT8 ONNX on CPU (~12 ms, zero GPU contention)."""

    def __init__(self, enabled: bool = True) -> None:
        self.enabled = enabled
        self.backend = "silence-timeout"
        self._session = None
        self._input_name = "input_features"
        if enabled:
            self._try_load()

    def _try_load(self) -> None:
        try:
            import huggingface_hub
            import onnxruntime as ort

            path = huggingface_hub.hf_hub_download(SMART_TURN_REPO, SMART_TURN_FILE)
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 2
            opts.inter_op_num_threads = 1
            self._session = ort.InferenceSession(
                path, sess_options=opts, providers=["CPUExecutionProvider"]
            )
            inputs = self._session.get_inputs()
            if inputs:
                self._input_name = inputs[0].name
            self.backend = "smart-turn-v3.2-cpu"
        except Exception:
            self._session = None
            self.backend = "silence-timeout"

    def predict_complete(self, audio_16k: np.ndarray) -> tuple[bool, float]:
        """Return (is_complete, probability)."""
        if self._session is None:
            return True, 1.0
        try:
            feats = extract_whisper_log_mel(audio_16k, max_seconds=8.0)
            outs = self._session.run(None, {self._input_name: feats})
            raw = float(np.asarray(outs[0]).reshape(-1)[0])
            # Handle either probability [0,1] or logit
            prob = raw if 0.0 <= raw <= 1.0 else float(1.0 / (1.0 + np.exp(-raw)))
            return prob >= SMART_TURN_THRESHOLD, prob
        except Exception:
            return True, 1.0


@dataclass
class TurnEvent:
    kind: str  # "speech_start" | "barge_in" | "turn_complete"
    audio_24k: Optional[np.ndarray] = None
    audio_16k: Optional[np.ndarray] = None
    source: str = "mac"
    turn_prob: float = 1.0
    timestamp: float = 0.0


class TurnDetector:
    """
    Combines 300ms pre-roll ring buffer, Silero VAD, Pipecat Smart Turn v3.2,
    and sustained-speech barge-in gating.
    """

    def __init__(self, use_onnx: bool = True) -> None:
        self.vad = SileroVad(enabled=use_onnx)
        self.smart_turn = SmartTurnV3(enabled=use_onnx)
        self._preroll: deque[np.ndarray] = deque()
        self._preroll_samples = 0
        self._vad_rem = np.empty(0, dtype=np.float32)

        self._in_speech = False
        self._speech_chunks_24k: list[np.ndarray] = []
        self._speech_sec = 0.0
        self._pause_sec = 0.0
        self._total_sec = 0.0
        self._last_smart_turn_at = 0.0
        self._source = "mac"
        self._barge_in_fired = False
        self._consecutive_barge_sec = 0.0

    def status(self) -> dict[str, str]:
        return {
            "vad": self.vad.backend,
            "smartTurn": self.smart_turn.backend,
        }

    def reset_utterance(self) -> None:
        self._in_speech = False
        self._speech_chunks_24k = []
        self._speech_sec = 0.0
        self._pause_sec = 0.0
        self._total_sec = 0.0
        self._last_smart_turn_at = 0.0
        self._barge_in_fired = False
        self._consecutive_barge_sec = 0.0

    def _push_preroll(self, chunk_24k: np.ndarray) -> None:
        self._preroll.append(chunk_24k)
        self._preroll_samples += chunk_24k.size
        while self._preroll_samples > PREROLL_SAMPLES_24K and len(self._preroll) > 1:
            old = self._preroll.popleft()
            self._preroll_samples -= old.size

    def push_audio_24k(
        self,
        samples_24k: np.ndarray,
        source: str,
        assistant_speaking: bool = False,
    ) -> list[TurnEvent]:
        events: list[TurnEvent] = []
        if samples_24k.size == 0:
            return events

        self._source = source
        if not self._in_speech:
            self._push_preroll(samples_24k.copy())
        else:
            self._speech_chunks_24k.append(samples_24k.copy())
            self._total_sec += samples_24k.size / float(INPUT_SR)

        samples_16k = resample_linear(samples_24k, INPUT_SR, VAD_SR)
        self._vad_rem = np.concatenate([self._vad_rem, samples_16k])

        while self._vad_rem.size >= VAD_FRAME_SAMPLES:
            frame = self._vad_rem[:VAD_FRAME_SAMPLES]
            self._vad_rem = self._vad_rem[VAD_FRAME_SAMPLES:]
            frame_sec = VAD_FRAME_SAMPLES / float(VAD_SR)
            prob = self.vad.speech_prob(frame)
            voiced = prob >= VAD_THRESHOLD

            if assistant_speaking:
                if voiced:
                    self._consecutive_barge_sec += frame_sec
                    if (
                        not self._barge_in_fired
                        and self._consecutive_barge_sec >= BARGE_IN_MIN_SPEECH_SEC
                    ):
                        self._barge_in_fired = True
                        events.append(
                            TurnEvent(
                                kind="barge_in",
                                source=self._source,
                                timestamp=time.time() * 1000.0,
                            )
                        )
                        if not self._in_speech:
                            self._in_speech = True
                            self._speech_chunks_24k = list(self._preroll)
                            self._speech_sec = self._consecutive_barge_sec
                            self._pause_sec = 0.0
                            self._total_sec = (
                                sum(c.size for c in self._speech_chunks_24k)
                                / float(INPUT_SR)
                            )
                else:
                    self._consecutive_barge_sec = 0.0
                    self._barge_in_fired = False
            else:
                self._consecutive_barge_sec = 0.0
                self._barge_in_fired = False

            if voiced:
                if not self._in_speech:
                    self._in_speech = True
                    self._speech_chunks_24k = list(self._preroll)
                    self._speech_sec = 0.0
                    self._pause_sec = 0.0
                    self._total_sec = (
                        sum(c.size for c in self._speech_chunks_24k) / float(INPUT_SR)
                    )
                    events.append(
                        TurnEvent(
                            kind="speech_start",
                            source=self._source,
                            timestamp=time.time() * 1000.0,
                        )
                    )
                self._speech_sec += frame_sec
                self._pause_sec = 0.0
            elif self._in_speech:
                self._pause_sec += frame_sec

                should_commit = False
                turn_prob = 1.0

                if self._total_sec >= MAX_UTTERANCE_SEC:
                    should_commit = True
                elif self._pause_sec >= MAX_INCOMPLETE_PAUSE_SEC:
                    should_commit = True
                elif self._pause_sec >= PAUSE_CHECK_SEC:
                    now = time.monotonic()
                    if now - self._last_smart_turn_at >= SMART_TURN_RECHECK_SEC:
                        self._last_smart_turn_at = now
                        merged_24k = np.concatenate(self._speech_chunks_24k)
                        merged_16k = resample_linear(merged_24k, INPUT_SR, VAD_SR)
                        complete, turn_prob = self.smart_turn.predict_complete(
                            merged_16k
                        )
                        if complete:
                            should_commit = True

                if should_commit:
                    if self._speech_sec >= MIN_UTTERANCE_SPEECH_SEC:
                        merged_24k = np.concatenate(self._speech_chunks_24k)
                        merged_16k = resample_linear(merged_24k, INPUT_SR, VAD_SR)
                        events.append(
                            TurnEvent(
                                kind="turn_complete",
                                audio_24k=merged_24k,
                                audio_16k=merged_16k,
                                source=self._source,
                                turn_prob=turn_prob,
                                timestamp=time.time() * 1000.0,
                            )
                        )
                    self.reset_utterance()

        return events
