"""Intercepts standalone spoken yes/no/stop/wait commands during armed prompts/tasks."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable
from typing import Any, Optional

from pipecat.frames.frames import (
    Frame,
    TranscriptionFrame,
    TTSSpeakFrame,
    VADUserStartedSpeakingFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.turns.empty_user_turn import DEFAULT_EMPTY_USER_TURN_INTERRUPTED_PROMPT

YES_WORDS = frozenset(
    {
        "yes",
        "yes please",
        "yeah",
        "yep",
        "ok",
        "okay",
        "sure",
        "go ahead",
        "do it",
        "yes do it",
        "yes go ahead",
        "confirm",
        "allow",
        "allow it",
    }
)
NO_WORDS = frozenset(
    {
        "no",
        "no thanks",
        "no thank you",
        "nope",
        "dont",
        "do not",
        "deny",
        "decline",
        "no dont",
    }
)
STOP_WORDS = frozenset(
    {
        "stop",
        "stop it",
        "stop that",
        "stop now",
        "please stop",
        "stop please",
        "stop everything",
        "stop the task",
        "cancel",
        "cancel that",
        "cancel it",
        "abort",
        "wait",
        "wait a moment",
        "wait a second",
        "hold on",
        "pause",
        "pause it",
    }
)
HOLD_WORDS = frozenset(
    {"wait", "wait a moment", "wait a second", "hold on", "pause", "pause it"}
)

HOLD_GRACE_SECS = 0.6
BLANK_TRANSCRIPT = " "
NEEDS_CLICK_TEXT = "This one needs your click on the screen."


def normalize_command(text: str) -> str:
    return " ".join(re.sub(r"[^a-z ]+", "", text.lower().replace("-", " ")).split())


def is_hold_word(text: str) -> bool:
    return normalize_command(text) in HOLD_WORDS


def match_spoken_command(text: str) -> Optional[str]:
    norm = normalize_command(text)
    if norm in STOP_WORDS:
        return "stop"
    if norm in YES_WORDS:
        return "yes"
    if norm in NO_WORDS:
        return "no"
    return None


class VoiceCommandGate(FrameProcessor):
    """Consumes standalone control utterances so they never trigger an LLM turn."""

    def __init__(
        self,
        notify: Callable[[dict[str, Any]], Awaitable[None]],
        *,
        hold_grace_secs: float = HOLD_GRACE_SECS,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._notify = notify
        self._hold_grace_secs = hold_grace_secs
        self._speaking = False
        self._held: Optional[tuple[TranscriptionFrame, FrameDirection]] = None
        self._hold_task: Optional[asyncio.Task[None]] = None
        self._question: Optional[tuple[str, bool]] = None
        self._task_active = False
        self._told_click = False
        self._took_command = False

    def open_question(self, question_id: str, voice_ok: bool) -> None:
        self._question = (question_id, voice_ok)
        self._told_click = False

    def close_question(self, question_id: Optional[str] = None) -> None:
        if question_id is None or (self._question and self._question[0] == question_id):
            self._question = None

    def set_task_active(self, active: bool) -> None:
        self._task_active = active
        if not active:
            self._question = None

    @property
    def armed(self) -> bool:
        return self._question is not None or self._task_active

    @property
    def took_command(self) -> bool:
        return self._took_command

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if isinstance(frame, VADUserStartedSpeakingFrame):
            self._speaking = True
            self._took_command = False
            await self._release_held()
        elif isinstance(frame, VADUserStoppedSpeakingFrame):
            self._speaking = False

        if isinstance(frame, TranscriptionFrame):
            await self._release_held()
            if self.armed and is_hold_word(frame.text):
                if self._speaking:
                    await self.push_frame(frame, direction)
                    return
                self._held = (frame, direction)
                self._hold_task = self.create_task(self._fire_held_after_grace())
                return
            if self.armed and await self._consume(frame.text):
                self._took_command = True
                await self.push_frame(
                    TranscriptionFrame(
                        BLANK_TRANSCRIPT,
                        frame.user_id,
                        frame.timestamp,
                        frame.language,
                        finalized=frame.finalized,
                    ),
                    direction,
                )
                return

        await self.push_frame(frame, direction)

    async def cleanup(self) -> None:
        await super().cleanup()
        if self._hold_task is not None:
            await self.cancel_task(self._hold_task)
            self._hold_task = None
        self._held = None

    async def _release_held(self) -> None:
        if self._held is None:
            return
        frame, direction = self._held
        self._held = None
        if self._hold_task is not None:
            await self.cancel_task(self._hold_task)
            self._hold_task = None
        await self.push_frame(frame, direction)

    async def _fire_held_after_grace(self) -> None:
        await asyncio.sleep(self._hold_grace_secs)
        if self._held is None:
            return
        frame, direction = self._held
        self._held = None
        self._hold_task = None
        if not self.armed:
            await self.push_frame(frame, direction)
            return
        await self._consume(frame.text)
        self._took_command = True
        await self.push_frame(
            TranscriptionFrame(
                BLANK_TRANSCRIPT,
                frame.user_id,
                frame.timestamp,
                frame.language,
                finalized=frame.finalized,
            ),
            direction,
        )

    async def _consume(self, text: str) -> bool:
        cmd = match_spoken_command(text)
        if cmd is None:
            return False
        if cmd == "stop":
            self._question = None
            await self._notify({"type": "voice-stop"})
            return True
        if self._question is None:
            return False
        qid, voice_ok = self._question
        if cmd == "yes" and not voice_ok:
            if not self._told_click:
                self._told_click = True
                await self.push_frame(
                    TTSSpeakFrame(NEEDS_CLICK_TEXT, append_to_context=False)
                )
            return True
        self._question = None
        await self._notify({"type": "voice-answer", "id": qid, "answer": cmd})
        return True


class EmptyTurnUnlessCommand:
    """Suppresses Pipecat's 'please repeat' recovery when VoiceCommandGate took the turn."""

    idle_prompt: Optional[str] = None
    max_consecutive_recoveries: int = 1

    def __init__(self, gate: VoiceCommandGate) -> None:
        self._gate = gate

    @property
    def interrupted_prompt(self) -> Optional[str]:
        return None if self._gate.took_command else DEFAULT_EMPTY_USER_TURN_INTERRUPTED_PROMPT
