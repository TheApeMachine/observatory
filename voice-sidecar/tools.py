"""RTVI client-side tool relay for Observatory OS voice sessions.

The sidecar never executes OS tools itself. Instead, Pipecat emits
`llm-function-call-in-progress` to the Observatory SolidJS frontend, which runs
the requested OS tool and replies with `llm-function-call-result`.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any, Optional

from loguru import logger
from pipecat.adapters.schemas.function_schema import FunctionSchema
from pipecat.adapters.schemas.tools_schema import ToolsSchema
from pipecat.frames.frames import (
    Frame,
    FunctionCallResultFrame,
    FunctionCallResultProperties,
    LLMContextFrame,
    LLMFullResponseStartFrame,
    TTSSpeakFrame,
    UserStartedSpeakingFrame,
    UserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.processors.frameworks.rtvi import RTVIProcessor
from pipecat.services.llm_service import FunctionCallParams, LLMService

from config import ToolSpec

MAX_RESULT_CHARS = 65_536
FILLER_TEXT = "One moment."
FILLER_AFTER_SECS = 2.5
FILLER_GAP_SECS = 20.0
OWED_GRACE_SECS = 0.5

_CANCEL_SENTINEL = object()


def format_result_for_llm(result: Any) -> str:
    if isinstance(result, dict):
        if result.get("status") == "completed" and isinstance(result.get("text"), str):
            text = result["text"][:MAX_RESULT_CHARS]
            return f"{text}\n[output truncated]" if result.get("truncated") else text
        if isinstance(result.get("error"), str):
            return f"Error: {result['error'][:MAX_RESULT_CHARS]}"
        return json.dumps(result, ensure_ascii=False)[:MAX_RESULT_CHARS]
    return str(result)[:MAX_RESULT_CHARS]


def is_progress_update(result: Any) -> bool:
    return isinstance(result, dict) and result.get("status") == "progress"


class _PendingCall:
    def __init__(self, name: str, long_running: bool) -> None:
        self.name = name
        self.long_running = long_running
        self.queue: asyncio.Queue[Any] = asyncio.Queue()
        self.settled = False


class ToolRelay:
    """Parks each LLM tool call until Observatory returns its result over RTVI."""

    def __init__(
        self,
        long_running: frozenset[str] = frozenset(),
        *,
        filler_after_secs: float = FILLER_AFTER_SECS,
    ) -> None:
        self._pending: dict[str, _PendingCall] = {}
        self._long_running = long_running
        self._filler_after_secs = filler_after_secs
        self._last_filler_at = float("-inf")

    @property
    def pending_ids(self) -> list[str]:
        return list(self._pending.keys())

    async def handle(self, params: FunctionCallParams) -> None:
        call = _PendingCall(
            params.function_name,
            params.function_name in self._long_running,
        )
        self._pending[params.tool_call_id] = call
        filler_task = (
            None
            if call.long_running
            else asyncio.create_task(self._maybe_speak_filler(params))
        )
        try:
            while True:
                item = await call.queue.get()
                if item is _CANCEL_SENTINEL:
                    raise asyncio.CancelledError()
                if not is_progress_update(item):
                    break
                if call.long_running:
                    msg = item.get("text")
                    progress = (
                        f"Still running. {msg[:500]}"
                        if isinstance(msg, str) and msg
                        else "Still running."
                    )
                    await params.result_callback(
                        progress,
                        properties=FunctionCallResultProperties(
                            is_final=False, run_llm=False
                        ),
                    )
        finally:
            self._pending.pop(params.tool_call_id, None)
            if filler_task is not None:
                filler_task.cancel()
        await params.result_callback(format_result_for_llm(item))

    async def _maybe_speak_filler(self, params: FunctionCallParams) -> None:
        await asyncio.sleep(self._filler_after_secs)
        now = asyncio.get_running_loop().time()
        if now - self._last_filler_at < FILLER_GAP_SECS:
            return
        self._last_filler_at = now
        await params.llm.push_frame(TTSSpeakFrame(FILLER_TEXT, append_to_context=False))

    def resolve(self, tool_call_id: str, function_name: str, result: Any) -> bool:
        call = self._pending.get(tool_call_id)
        if call is None:
            return False
        if call.name != function_name or call.settled:
            logger.warning("Dropped mismatched or duplicate tool result.")
            return False
        if not is_progress_update(result):
            call.settled = True
        call.queue.put_nowait(result)
        return True

    def cancel_all(self) -> None:
        for call in list(self._pending.values()):
            call.settled = True
            call.queue.put_nowait(_CANCEL_SENTINEL)
        self._pending.clear()


class RelayRTVIProcessor(RTVIProcessor):
    """Routes incoming RTVI function-call results exclusively through ToolRelay."""

    def __init__(self, relay: ToolRelay, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._relay = relay

    async def _handle_function_call_result(self, data: Any) -> None:
        self._relay.resolve(data.tool_call_id, data.function_name, data.result)


def tools_schema(tools: list[ToolSpec]) -> Optional[ToolsSchema]:
    if not tools:
        return None
    return ToolsSchema(
        standard_tools=[
            FunctionSchema(
                name=t.function.name,
                description=t.function.description,
                properties=t.function.parameters.get("properties", {}),
                required=t.function.parameters.get("required", []),
            )
            for t in tools
        ]
    )


def register_tools(
    llm: LLMService,
    relay: ToolRelay,
    tools: list[ToolSpec],
    long_running_tools: list[str],
    timeout_secs: float,
) -> None:
    long_set = set(long_running_tools)
    for spec in tools:
        name = spec.function.name
        is_long = name in long_set
        llm.register_function(
            name,
            relay.handle,
            cancel_on_interruption=not is_long,
            cancellable_by_llm=is_long,
            timeout_secs=timeout_secs,
        )


class OwedAnswer(FrameProcessor):
    """Ensures a final tool result arriving mid-user-turn always receives an answer."""

    def __init__(
        self, context: Any, *, grace_secs: float = OWED_GRACE_SECS, **kwargs: Any
    ) -> None:
        super().__init__(**kwargs)
        self._context = context
        self._grace_secs = grace_secs
        self._user_speaking = False
        self._owed = False
        self._answers_started = 0
        self._waiting: Optional[asyncio.Task[None]] = None

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if direction == FrameDirection.DOWNSTREAM:
            if isinstance(frame, UserStartedSpeakingFrame):
                self._user_speaking = True
            elif isinstance(frame, UserStoppedSpeakingFrame):
                self._user_speaking = False
                if self._owed and self._waiting is None:
                    self._waiting = self.create_task(
                        self._prompt_if_silent(self._answers_started)
                    )
            elif isinstance(frame, LLMFullResponseStartFrame):
                self._answers_started += 1
                self._owed = False
            elif isinstance(frame, FunctionCallResultFrame) and self._user_speaking:
                final = frame.properties is None or frame.properties.is_final is not False
                wants_llm = frame.properties is None or frame.properties.run_llm is not False
                if final and wants_llm:
                    self._owed = True
        await self.push_frame(frame, direction)

    async def _prompt_if_silent(self, before_count: int) -> None:
        try:
            await asyncio.sleep(self._grace_secs)
            if (
                self._owed
                and not self._user_speaking
                and self._answers_started == before_count
            ):
                self._owed = False
                await self.push_frame(
                    LLMContextFrame(context=self._context), FrameDirection.UPSTREAM
                )
        finally:
            self._waiting = None
