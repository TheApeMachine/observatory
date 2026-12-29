"""Pipecat STT and TTS services backed by shared CPU speech engines.

Includes:
  - ClauseFirstAggregator: starts TTS on the first clause once >= 18 chars & >= 4 words
  - speech_onset: finds true utterance start inside a 3.0s lead-in buffer (AEC barge-in)
  - SharedWhisperSTTService: faster-whisper base.en on CPU (greedy, raw PCM)
  - SharedPocketTTSService: Kyutai Pocket TTS 24 kHz streaming on CPU
  - HttpSTTService / HttpTTSService: optional OpenAI-compatible HTTP speech endpoints
"""

from __future__ import annotations

import asyncio
import io
import wave
from collections.abc import AsyncGenerator, AsyncIterator
from typing import Any, Optional

import numpy as np
from loguru import logger
from pipecat.frames.frames import (
    ErrorFrame,
    Frame,
    InputAudioRawFrame,
    TranscriptionFrame,
)
from pipecat.processors.frame_processor import FrameDirection
from pipecat.services.pocket_tts.tts import PocketTTSSettings
from pipecat.services.settings import STTSettings
from pipecat.services.stt_service import SegmentedSTTService
from pipecat.services.tts_service import TTSService
from pipecat.transcriptions.language import Language
from pipecat.utils.text.base_text_aggregator import Aggregation, AggregationType
from pipecat.utils.text.simple_text_aggregator import SimpleTextAggregator
from pipecat.utils.time import time_now_iso8601

WHISPER_SAMPLE_RATE = 16000
CLAUSE_MIN_CHARS = 18
CLAUSE_MIN_WORDS = 4

LEAD_IN_SECS = 3.0
LEAD_IN_ALWAYS_SECS = 1.0
LEAD_IN_MARGIN_SECS = 0.2
LEAD_IN_GAP_SECS = 0.6
LEAD_IN_FRAME_SECS = 0.02

SOUND_PATIENCE_SECS = 30.0
HTTP_SPEECH_TIMEOUT_SECS = 120.0

_WHISPER_HALLUCINATIONS = {
    "you",
    "thank you",
    "thank you.",
    "thanks for watching",
    "thanks for watching.",
    "bye.",
    "subtitles by the amara.org community",
}


def speakable(text: str) -> bool:
    """Return True if text contains at least one alphanumeric character."""
    return any(ch.isalnum() for ch in (text or ""))


def clean_transcript(text: str) -> str:
    s = " ".join((text or "").split()).strip()
    if not s or s.lower() in _WHISPER_HALLUCINATIONS or not speakable(s):
        return ""
    return s


class ClauseFirstAggregator(SimpleTextAggregator):
    """Emits the first clause on `,`/`;`/`:` for low TTFA, then full sentences."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._first = True

    async def aggregate(self, text: str) -> AsyncIterator[Aggregation]:
        if self._aggregation_type == AggregationType.TOKEN:
            async for piece in super().aggregate(text):
                yield piece
            return
        for ch in text:
            self._text += ch
            piece = await self._check_sentence_with_lookahead(ch)
            if piece is None and self._first:
                piece = self._try_first_clause()
            if piece is not None:
                self._first = False
                yield piece

    def _try_first_clause(self) -> Optional[Aggregation]:
        if len(self._text) < 2 or self._text[-1] != " " or self._text[-2] not in ",;:":
            return None
        head = self._text.strip()
        if len(head) < CLAUSE_MIN_CHARS or len(head.split()) < CLAUSE_MIN_WORDS:
            return None
        self._text = ""
        return Aggregation(text=head, type=AggregationType.SENTENCE)

    async def flush(self) -> Optional[Aggregation]:
        tail = await super().flush()
        self._first = True
        return tail

    async def handle_interruption(self) -> None:
        await super().handle_interruption()
        self._first = True

    async def reset(self) -> None:
        await super().reset()
        self._first = True


def speech_onset(pcm: bytes, rate: int) -> int:
    """Find byte offset of utterance onset inside a 16-bit mono lead-in buffer.

    Always preserves at least the last `LEAD_IN_ALWAYS_SECS`. Earlier frames are
    scanned backwards across 20 ms RMS windows to capture quiet barge-in words
    that browser echo cancellation temporarily attenuated.
    """
    usable = len(pcm) - (len(pcm) % 2)
    samples = np.frombuffer(pcm[:usable], dtype=np.int16).astype(np.float32)
    frame_len = max(1, int(rate * LEAD_IN_FRAME_SECS))
    always_len = int(rate * LEAD_IN_ALWAYS_SECS)
    if samples.size <= always_len:
        return 0

    n_frames = samples.size // frame_len
    tail = samples[samples.size - n_frames * frame_len :].reshape(n_frames, frame_len)
    rms = np.sqrt(np.mean(tail * tail, axis=1))
    kept_frames = max(1, min(n_frames, always_len // frame_len))
    loudest = float(rms[n_frames - kept_frames :].max())
    floor = float(np.percentile(rms, 10))
    threshold = max(1.0, loudest * 0.10, min(floor * 2.0, loudest * 0.50))
    gap_frames = max(1, int(LEAD_IN_GAP_SECS / LEAD_IN_FRAME_SECS))

    first = n_frames - kept_frames
    quiet = 0
    for idx in range(n_frames - kept_frames - 1, -1, -1):
        if rms[idx] >= threshold:
            first = idx
            quiet = 0
        else:
            quiet += 1
            if quiet >= gap_frames:
                break

    if first == n_frames - kept_frames:
        return (samples.size - always_len) * 2
    start_sample = samples.size - (n_frames - first) * frame_len - int(rate * LEAD_IN_MARGIN_SECS)
    return max(0, start_sample) * 2


class SharedWhisperSTTService(SegmentedSTTService):
    """Shared CPU faster-whisper STT with 3.0s AEC-aware lead-in buffer."""

    Settings = STTSettings
    _settings: Settings

    def __init__(self, *, whisper_model: Any, on_latency_ms: Any = None, **kwargs: Any) -> None:
        super().__init__(
            sample_rate=WHISPER_SAMPLE_RATE,
            ttfs_p99_latency=1.5,
            settings=self.Settings(model="base.en", language=Language.EN),
            **kwargs,
        )
        self._shared_model = whisper_model
        self._on_latency_ms = on_latency_ms
        self._lead_in_bytes = int(WHISPER_SAMPLE_RATE * LEAD_IN_SECS) * 2
        self._rx_frames = 0
        self._rx_peak = 0

    async def setup(self, setup: Any) -> None:
        await super().setup(setup)
        self._lead_in_bytes = int(self.sample_rate * LEAD_IN_SECS) * 2

    async def process_audio_frame(
        self, frame: InputAudioRawFrame, direction: FrameDirection
    ) -> None:
        self._user_id = getattr(frame, "user_id", "")
        self._rx_frames += 1
        if self._rx_frames == 1:
            logger.info(
                f"Mic audio stream active ({len(frame.audio)} B/frame @ {frame.sample_rate} Hz)"
            )
        elif self._rx_frames <= 65:
            usable = len(frame.audio) - (len(frame.audio) % 2)
            if usable > 0:
                peak = int(np.max(np.abs(np.frombuffer(frame.audio[:usable], dtype=np.int16))))
                if peak > self._rx_peak:
                    self._rx_peak = peak
            if self._rx_frames == 65 and self._rx_peak == 0:
                logger.warning("First 2s of mic audio are digital silence (peak=0) — check mic input device/permissions.")
        buf: bytearray = getattr(self, "_audio_buffer")
        buf += frame.audio
        if not getattr(self, "_user_speaking") and len(buf) > self._lead_in_bytes:
            del buf[: len(buf) - self._lead_in_bytes]

    async def _handle_user_started_speaking(self, frame: Frame) -> None:
        buf: bytearray = getattr(self, "_audio_buffer")
        if not getattr(self, "_user_speaking"):
            del buf[: speech_onset(bytes(buf), self.sample_rate)]
        await super()._handle_user_started_speaking(frame)

    @property
    def wants_wav_segments(self) -> bool:
        return False

    def can_generate_metrics(self) -> bool:
        return True

    def language_to_service_language(self, language: Language) -> Optional[str]:
        return "en"

    async def run_stt(self, audio: bytes) -> AsyncGenerator[Frame, None]:
        import time

        await self.start_processing_metrics()
        t0 = time.perf_counter()
        usable = len(audio) - (len(audio) % 2)
        samples = np.frombuffer(audio[:usable], dtype=np.int16).astype(np.float32) / 32768.0

        def _transcribe() -> str:
            segments, _ = self._shared_model.transcribe(
                samples,
                language="en",
                beam_size=1,
                without_timestamps=True,
                condition_on_previous_text=False,
            )
            return clean_transcript(
                " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.4)
            )

        try:
            text = await asyncio.to_thread(_transcribe)
        except Exception as exc:
            await self.stop_processing_metrics()
            logger.error(f"STT failed: {type(exc).__name__}")
            yield ErrorFrame(error=f"Speech recognition failed ({type(exc).__name__}).")
            return
        await self.stop_processing_metrics()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        if self._on_latency_ms is not None:
            try:
                self._on_latency_ms(elapsed_ms)
            except Exception:
                pass
        if text:
            logger.info(f"STT heard ({elapsed_ms:.0f}ms): {text!r}")
            yield TranscriptionFrame(text, self._user_id, time_now_iso8601(), Language.EN)


class SharedPocketTTSService(TTSService):
    """Streaming Kyutai Pocket TTS on CPU using a preloaded shared model + voice state."""

    Settings = PocketTTSSettings
    _settings: Settings

    def __init__(
        self,
        *,
        tts_model: Any,
        voice_state: Any,
        voice: str,
        synth_lock: Any = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(
            push_start_frame=True,
            push_stop_frames=True,
            stop_frame_timeout_s=SOUND_PATIENCE_SECS,
            settings=self.Settings(model=None, voice=voice, language=Language.EN),
            **kwargs,
        )
        self._model = tts_model
        self._voice_state = voice_state
        self._synth_lock = synth_lock
        stock = getattr(self, "_text_aggregator")
        setattr(
            self,
            "_text_aggregator",
            ClauseFirstAggregator(
                aggregation_type=AggregationType.SENTENCE,
                language=stock.language,
            ),
        )

    def can_generate_metrics(self) -> bool:
        return True

    async def _push_tts_frames(self, src_frame: Any, *args: Any, **kwargs: Any) -> None:
        if not speakable(getattr(src_frame, "text", "")):
            return
        await super()._push_tts_frames(src_frame, *args, **kwargs)

    def language_to_service_language(self, language: Language) -> str:
        return "english"

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Frame, None]:
        import torch

        def _next_chunk(gen: Any) -> Any:
            if self._synth_lock is not None:
                with self._synth_lock:
                    try:
                        return next(gen)
                    except StopIteration:
                        return None
            try:
                return next(gen)
            except StopIteration:
                return None

        async def _pcm_iter() -> AsyncIterator[bytes]:
            def _open_stream() -> Any:
                if self._synth_lock is not None:
                    with self._synth_lock:
                        return self._model.generate_audio_stream(
                            self._voice_state, text, copy_state=True
                        )
                return self._model.generate_audio_stream(
                    self._voice_state, text, copy_state=True
                )

            stream = await asyncio.to_thread(_open_stream)
            while True:
                chunk = await asyncio.to_thread(_next_chunk, stream)
                if chunk is None:
                    return
                yield (chunk.clamp(-1.0, 1.0) * 32767.0).to(torch.int16).numpy().tobytes()

        try:
            await self.start_tts_usage_metrics(text)
            async for frame in self._stream_audio_frames_from_iterator(
                _pcm_iter(),
                in_sample_rate=int(getattr(self._model, "sample_rate", 24000)),
                context_id=context_id,
            ):
                await self.stop_ttfb_metrics()
                yield frame
        except Exception as exc:
            logger.error(f"Pocket TTS synthesis failed: {type(exc).__name__}")
            yield ErrorFrame(error=f"Speech synthesis failed ({type(exc).__name__}).")
        finally:
            await self.stop_ttfb_metrics()


def pcm_to_wav(pcm: bytes, sample_rate: int = WHISPER_SAMPLE_RATE) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buf.getvalue()


def wav_to_pcm(data: bytes) -> tuple[bytes, int]:
    """Parse mono 16-bit PCM bytes and sample rate from a WAV response (streaming-safe)."""
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("Speech service did not return a WAV payload")
    rate: Optional[int] = None
    pos = 12
    while pos + 8 <= len(data):
        kind = data[pos : pos + 4]
        size = int.from_bytes(data[pos + 4 : pos + 8], "little")
        if kind == b"fmt ":
            channels = int.from_bytes(data[pos + 10 : pos + 12], "little")
            rate = int.from_bytes(data[pos + 12 : pos + 16], "little")
            bits = int.from_bytes(data[pos + 22 : pos + 24], "little")
            if channels != 1 or bits != 16:
                raise ValueError(f"Expected mono 16-bit WAV, got {channels}ch/{bits}bit")
        elif kind == b"data":
            if rate is None:
                raise ValueError("WAV payload missing fmt chunk")
            pcm = data[pos + 8 :]
            return pcm[: len(pcm) - (len(pcm) % 2)], rate
        pos += 8 + size + (size % 2)
    raise ValueError("WAV payload missing data chunk")


def _auth_headers(api_key: Any) -> dict[str, str]:
    key = api_key.get_secret_value() if api_key is not None else ""
    return {"Authorization": f"Bearer {key}"} if key else {}


class HttpSTTService(SharedWhisperSTTService):
    """Optional OpenAI-compatible HTTP transcription endpoint."""

    def __init__(self, *, url: str, model: str, api_key: Any = None, **kwargs: Any) -> None:
        super().__init__(whisper_model=None, **kwargs)
        self._url = url
        self._model_name = model
        self._api_key = api_key

    async def run_stt(self, audio: bytes) -> AsyncGenerator[Frame, None]:
        import httpx

        await self.start_processing_metrics()
        try:
            async with httpx.AsyncClient(timeout=HTTP_SPEECH_TIMEOUT_SECS) as client:
                resp = await client.post(
                    self._url,
                    headers=_auth_headers(self._api_key),
                    files={
                        "file": (
                            "utterance.wav",
                            pcm_to_wav(audio, WHISPER_SAMPLE_RATE),
                            "audio/wav",
                        )
                    },
                    data={"model": self._model_name, "response_format": "json"},
                )
            if resp.status_code >= 400:
                raise RuntimeError(f"HTTP {resp.status_code}")
            text = clean_transcript(str(resp.json().get("text") or ""))
        except Exception as exc:
            await self.stop_processing_metrics()
            yield ErrorFrame(
                error=f"HTTP STT ({self._model_name}) failed: {type(exc).__name__}"
            )
            return
        await self.stop_processing_metrics()
        if text:
            yield TranscriptionFrame(text, self._user_id, time_now_iso8601(), Language.EN)


class HttpTTSService(SharedPocketTTSService):
    """Optional OpenAI-compatible HTTP speech synthesis endpoint."""

    def __init__(
        self,
        *,
        url: str,
        model: str,
        voice: Optional[str] = None,
        api_key: Any = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(
            tts_model=None, voice_state=None, voice=voice or "default", **kwargs
        )
        self._url = url
        self._model_name = model
        self._voice_name = voice
        self._api_key = api_key

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Frame, None]:
        import httpx

        async def _chunks(pcm: bytes) -> AsyncIterator[bytes]:
            step = 9600
            for idx in range(0, len(pcm), step):
                yield pcm[idx : idx + step]

        body: dict[str, Any] = {
            "model": self._model_name,
            "input": text,
            "response_format": "wav",
        }
        if self._voice_name:
            body["voice"] = self._voice_name
        try:
            await self.start_tts_usage_metrics(text)
            async with httpx.AsyncClient(timeout=HTTP_SPEECH_TIMEOUT_SECS) as client:
                resp = await client.post(
                    self._url, headers=_auth_headers(self._api_key), json=body
                )
            if resp.status_code >= 400:
                raise RuntimeError(f"HTTP {resp.status_code}")
            pcm, rate = wav_to_pcm(resp.content)
            async for frame in self._stream_audio_frames_from_iterator(
                _chunks(pcm), in_sample_rate=rate, context_id=context_id
            ):
                await self.stop_ttfb_metrics()
                yield frame
        except Exception as exc:
            yield ErrorFrame(
                error=f"HTTP TTS ({self._model_name}) failed: {type(exc).__name__}"
            )
        finally:
            await self.stop_ttfb_metrics()
