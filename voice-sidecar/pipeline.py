"""Pipecat voice session pipeline for Observatory OS.

Pipeline flow:
  transport.input() -> STT (faster-whisper CPU) -> VoiceCommandGate
    -> user aggregator (Silero VAD + Smart Turn v3.2)
    -> ObservatoryChatLLMService (OpenAI-compat + tools + thinking filter + grounding)
    -> TTS (Kyutai Pocket TTS 24 kHz CPU, clause-first)
    -> transport.output() -> OwedAnswer -> assistant aggregator (auto-summarization)
"""

from __future__ import annotations

import asyncio
import os
import time
from typing import Any, Optional

from loguru import logger
from openai import APIStatusError
from pipecat.adapters.schemas.tools_schema import ToolsSchema
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.frames.frames import (
    Frame,
    InterruptionFrame,
    LLMContextFrame,
    TTSSpeakFrame,
)
from pipecat.observers.user_bot_latency_observer import UserBotLatencyObserver
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import NOT_GIVEN, LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMAssistantAggregatorParams,
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.processors.frameworks.rtvi import RTVIObserverParams
from pipecat.processors.frameworks.rtvi.observer import RTVIFunctionCallReportLevel
from pipecat.serializers.protobuf import ProtobufFrameSerializer
from pipecat.services.openai.llm import OpenAILLMService
from pipecat.transports.websocket.fastapi import (
    FastAPIWebsocketParams,
    FastAPIWebsocketTransport,
)
from pipecat.turns.user_stop import (
    SpeechTimeoutUserTurnStopStrategy,
    TurnAnalyzerUserTurnStopStrategy,
)
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.utils.context.llm_context_summarization import (
    LLMAutoContextSummarizationConfig,
    LLMContextSummaryConfig,
)
from pipecat.workers.runner import WorkerRunner

from brain import CollaborativeBrain, SpokenBriefingSession
from commands import EmptyTurnUnlessCommand, VoiceCommandGate
from config import MAX_PROMPT_CHARS, LlmExtra, SessionConfig, ThinkingConfig
from engines import SpeechEngines
from speech import (
    HttpSTTService,
    HttpTTSService,
    SharedPocketTTSService,
    SharedWhisperSTTService,
)
from thinking import (
    CHARS_PER_TOKEN,
    DIRECT_INSTRUCTION,
    NO_ANSWER_SENTENCE,
    SAY,
    UNWANTED_THOUGHT_TOKENS,
    ThinkingOverBudget,
    ThinkingTurn,
    without_thoughts,
)
from tools import OwedAnswer, RelayRTVIProcessor, ToolRelay, register_tools, tools_schema
from turn_detector import create_pipecat_turn_analyzer

AUDIO_IN_RATE = 16000
AUDIO_OUT_RATE = 24000
VAD_MIN_VOLUME = 0.5
PREWARM_TIMEOUT_SECS = 60.0
PUSH_TO_TALK_RELEASE_SECS = 0.15
THINKING_FIELDS = ("reasoning_effort", "extra_body")
HOLD_SENTENCE = "One moment, I am still working on that."
REQUEST_LIMIT_PREFIX = "Request limit: "
MAX_SAY_CHARS = 500
MAX_KEY_CHARS = 8192


class ClientFrameSerializer(ProtobufFrameSerializer):
    """Omits InterruptionFrame since the JS client handles barge-in via RTVI events."""

    async def serialize(self, frame: Frame) -> str | bytes | None:
        if isinstance(frame, InterruptionFrame):
            return None
        return await super().serialize(frame)


def fold_announcements(messages: list[Any]) -> Optional[list[Any]]:
    """Merge an assistant text-only message into the immediately following tool-call message.

    Prevents local models (e.g., Qwen) from copying an announcement-without-call
    pattern on subsequent turns.
    """
    folded: list[Any] = []
    changed = False
    for msg in messages:
        prev = folded[-1] if folded else None
        if (
            isinstance(msg, dict)
            and isinstance(prev, dict)
            and msg.get("role") == "assistant"
            and msg.get("tool_calls")
            and not msg.get("content")
            and prev.get("role") == "assistant"
            and not prev.get("tool_calls")
            and isinstance(prev.get("content"), str)
            and prev["content"].strip()
        ):
            folded[-1] = {**msg, "content": prev["content"]}
            changed = True
        else:
            folded.append(msg)
    return folded if changed else None


def _request_limit_text(err: APIStatusError) -> str:
    body = getattr(err, "body", None)
    msg = body.get("message") if isinstance(body, dict) else body
    return " ".join(msg.split()) if isinstance(msg, str) else ""


class ObservatoryChatLLMService(OpenAILLMService):
    """OpenAI-compatible LLM service tuned for local models, tool calling, and Observatory grounding."""

    supports_developer_role = False

    def __init__(
        self,
        *,
        thinking: Optional[ThinkingConfig] = None,
        brain: Optional[CollaborativeBrain] = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._brain = brain
        self._on_hold = False
        self._hold_announced = False
        self._turn = ThinkingTurn()
        self._tell_app: Any = None
        self._last_llm_ttft_ms = 0.0
        self._on_turn_finished: Any = None
        self.set_thinking(thinking or ThinkingConfig())

    def set_thinking(
        self, thinking: ThinkingConfig, extra: Optional[dict[str, Any]] = None
    ) -> None:
        budget = thinking.budget_tokens
        if not thinking.wanted:
            budget = (
                UNWANTED_THOUGHT_TOKENS
                if budget is None
                else min(budget, UNWANTED_THOUGHT_TOKENS)
            )
        self._budget_chars = None if budget is None else budget * CHARS_PER_TOKEN
        self._wanted = thinking.wanted
        self._direct_extra = dict(thinking.direct_extra)
        self._always_direct = False
        if extra is not None:
            kept = {
                k: v for k, v in self._settings.extra.items() if k not in THINKING_FIELDS
            }
            self._settings.extra = {**kept, **extra}

    def set_instructions(self, prompt: str) -> None:
        self._base_system_instruction = prompt or None
        self._compose_system_instruction()

    def set_thought_listener(self, fn: Any) -> None:
        self._tell_app = fn

    def set_turn_finished_listener(self, fn: Any) -> None:
        self._on_turn_finished = fn

    def set_hold(self, on: bool) -> None:
        self._on_hold = on
        if not on:
            self._hold_announced = False

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        if self._on_hold and isinstance(frame, LLMContextFrame):
            await FrameProcessor.process_frame(self, frame, direction)
            if not self._hold_announced:
                self._hold_announced = True
                await self.push_frame(
                    TTSSpeakFrame(HOLD_SENTENCE, append_to_context=False)
                )
            return
        if isinstance(frame, LLMContextFrame):
            folded = fold_announcements(frame.context.get_messages())
            if folded is not None:
                frame.context.set_messages(folded)
        await super().process_frame(frame, direction)

    async def _emit_thought(self, payload: dict[str, Any]) -> None:
        if self._tell_app is None:
            return
        try:
            await self._tell_app({"type": "thought", **payload})
        except Exception as exc:
            logger.warning(f"Failed emitting thought event: {type(exc).__name__}")

    async def _record_thought(self, text: str) -> None:
        turn = self._turn
        if not text.strip() and not turn.thought_open:
            return
        turn.record_thought(text)
        if not turn.thought_open:
            turn.thought_open = True
            await self._emit_thought({"phase": "start"})
        await self._emit_thought({"phase": "text", "text": text})
        if turn.over_budget():
            raise ThinkingOverBudget()

    async def _close_thought(self, cut: bool = False) -> None:
        turn = self._turn
        if turn.thought_open:
            turn.thought_open = False
            await self._emit_thought(
                {"phase": "end", "secs": turn.thought_secs(), "cut": cut}
            )

    def _latest_user_text(self, params: dict[str, Any]) -> str:
        msgs = params.get("messages") or []
        for msg in reversed(msgs):
            if isinstance(msg, dict) and msg.get("role") == "user":
                content = msg.get("content")
                if isinstance(content, str):
                    return content
        return ""

    def build_chat_completion_params(self, params_from_context: Any) -> dict[str, Any]:
        params = super().build_chat_completion_params(params_from_context)
        messages = list(params.get("messages") or [])

        # Keep messages[0] (the system prompt) static across turns so local LLM
        # servers (Ollama, llama.cpp, LM Studio, MLX/MTPLX) reuse their prewarmed
        # prompt KV cache. Inject live workspace briefing + query grounding
        # ephemerally onto the final user turn instead — and skip re-injection
        # during tool-call follow-up turns (messages[-1]["role"] == "tool") so
        # the prompt prefix stays byte-identical across multi-tool turns.
        last_role = (
            messages[-1].get("role")
            if messages and isinstance(messages[-1], dict)
            else None
        )
        if self._brain is not None and last_role != "tool":
            q = self._latest_user_text(params)
            grounding = self._brain.query_os_context(q) if q else ""
            briefing = self._brain.format_briefing()
            blocks = []
            if briefing:
                blocks.append(f"LIVE WORKSPACE BRIEFING:\n{briefing}")
            if grounding:
                blocks.append(f"RELEVANT LIVE STATE:\n{grounding}")
            if blocks:
                ctx_text = "\n\n".join(blocks)
                last_user_idx = -1
                for idx in range(len(messages) - 1, -1, -1):
                    m = messages[idx]
                    if (
                        isinstance(m, dict)
                        and m.get("role") == "user"
                        and isinstance(m.get("content"), str)
                    ):
                        last_user_idx = idx
                        break
                if last_user_idx != -1:
                    orig = messages[last_user_idx]
                    messages[last_user_idx] = {
                        **orig,
                        "content": f"[{ctx_text}]\n\nUser: {orig['content']}",
                    }

        if self._turn.direct:
            if self._turn.bare:
                for key in list(self._settings.extra) + list(self._direct_extra):
                    params.pop(key, None)
            else:
                params.update(self._direct_extra)
            if (
                messages
                and isinstance(messages[0], dict)
                and messages[0].get("role") == "system"
                and isinstance(messages[0].get("content"), str)
            ):
                messages[0] = {
                    **messages[0],
                    "content": f"{messages[0]['content']}\n\n{DIRECT_INSTRUCTION}",
                }
            else:
                messages.insert(0, {"role": "system", "content": DIRECT_INSTRUCTION})

        params["messages"] = messages
        return params

    async def get_chat_completions(self, context: Any) -> Any:
        t0 = time.monotonic()
        first_tok = False
        stream = await super().get_chat_completions(context)
        turn = self._turn
        service = self
        spoken_parts: list[str] = []

        async def _filtered_chunks():
            nonlocal first_tok
            async for chunk in stream:
                if not first_tok:
                    first_tok = True
                    service._last_llm_ttft_ms = (time.monotonic() - t0) * 1000.0
                choice = chunk.choices[0] if chunk.choices else None
                delta = choice.delta if choice is not None else None
                if delta is None:
                    yield chunk
                    continue
                reasoning = getattr(delta, "reasoning", None) or getattr(
                    delta, "reasoning_content", None
                )
                if isinstance(reasoning, str) and reasoning:
                    await service._record_thought(reasoning)
                if delta.tool_calls:
                    turn.tool_called = True
                    await service._close_thought()
                if delta.content:
                    said = ""
                    for kind, piece in turn.splitter.feed(delta.content):
                        if kind == SAY:
                            said += piece
                        else:
                            await service._record_thought(piece)
                    if said and (turn.said or said.strip()):
                        if not turn.said:
                            said = said.lstrip()
                        turn.said = True
                        spoken_parts.append(said)
                        await service._close_thought()
                    else:
                        said = ""
                    delta.content = said or None
                yield chunk

            for kind, piece in turn.splitter.flush():
                if kind == SAY and piece.strip():
                    turn.said = True
                    spoken_parts.append(piece)
                    await service._close_thought()
                    await service._push_llm_text(piece)
                elif kind != SAY:
                    await service._record_thought(piece)

            if service._on_turn_finished is not None and spoken_parts:
                full = "".join(spoken_parts).strip()
                if full:
                    try:
                        await service._on_turn_finished(context, full)
                    except Exception:
                        pass

        class _FilteredStream:
            def __aiter__(self):
                return _filtered_chunks()

            async def close(self):
                closer = getattr(stream, "close", None) or getattr(stream, "aclose", None)
                if closer is not None:
                    await closer()

        return _FilteredStream()

    async def _run_attempt(
        self, context: Any, *, direct: bool, bare: bool = False
    ) -> tuple[ThinkingTurn, bool]:
        turn = ThinkingTurn(direct=direct, bare=bare, budget_chars=self._budget_chars)
        self._turn = turn
        refused = False
        try:
            await super()._process_context(context)
            await self._close_thought()
        except ThinkingOverBudget:
            await self._close_thought(cut=True)
            logger.info("Thought exceeded budget; retrying direct answer.")
        except APIStatusError as exc:
            if bare or exc.status_code not in (400, 422):
                raise
            refused = True
            logger.info(
                f"LLM server refused thinking params (HTTP {exc.status_code}); retrying bare."
            )
        except BaseException:
            await self._close_thought()
            raise
        return turn, refused

    async def _process_context(self, context: Any) -> None:
        try:
            if not self._always_direct:
                turn, _ = await self._run_attempt(context, direct=False)
                if not self._wanted and turn.thought_chars > 0:
                    self._always_direct = True
                if turn.answered:
                    return
            turn, refused_again = await self._run_attempt(context, direct=True)
            if turn.answered:
                return
            if refused_again:
                turn, _ = await self._run_attempt(context, direct=True, bare=True)
                if turn.answered:
                    return
            logger.warning("LLM produced no spoken answer or tool call.")
            await self._push_llm_text(NO_ANSWER_SENTENCE)
        except APIStatusError as exc:
            if exc.status_code != 429:
                raise
            await self.push_error(
                error_msg=REQUEST_LIMIT_PREFIX + _request_limit_text(exc),
                exception=exc,
            )
        finally:
            self._turn = ThinkingTurn()

    async def run_inference(self, context: Any, **kwargs: Any) -> Any:
        return without_thoughts(await super().run_inference(context, **kwargs))


class PushToTalkStopStrategy(SpeechTimeoutUserTurnStopStrategy):
    """Holds turn open until push-to-talk key is released."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(user_speech_timeout=PUSH_TO_TALK_RELEASE_SECS, **kwargs)
        self._held = False

    async def set_held(self, held: bool) -> None:
        self._held = held
        if not held:
            await self._maybe_trigger_user_turn_stopped()

    async def _maybe_trigger_user_turn_stopped(self) -> None:
        if self._held:
            return
        await super()._maybe_trigger_user_turn_stopped()


class SessionControl:
    """Handles Observatory RTVI client messages on a live voice session."""

    def __init__(
        self,
        worker: PipelineWorker,
        llm: ObservatoryChatLLMService,
        gate: VoiceCommandGate,
        context: LLMContext,
        tools: list[Any],
        brain: CollaborativeBrain,
        notify: Any,
        push_to_talk: Optional[PushToTalkStopStrategy] = None,
    ) -> None:
        self._worker = worker
        self._llm = llm
        self._gate = gate
        self._context = context
        self._tools = {t.name: t for t in tools}
        self._brain = brain
        self._notify = notify
        self._ptt = push_to_talk
        self._briefing: Optional[SpokenBriefingSession] = None

    async def inject_text_turn(self, prompt_text: str, source: str = "system") -> None:
        """Inject a system/briefing prompt straight into the LLM/TTS (bypasses ASR)."""
        clean = (prompt_text or "").strip()
        if not clean:
            return
        self._context.add_message({"role": "user", "content": f"[{source}] {clean}"})
        await self._worker.queue_frames([LLMContextFrame(context=self._context)])

    async def handle(self, kind: str, data: Any) -> None:
        payload = data if isinstance(data, dict) else {}
        if kind == "os-context":
            ctx = payload.get("context")
            if isinstance(ctx, dict):
                self._brain.update_os_context(ctx)
        elif kind == "os-event":
            summary = str(payload.get("summary") or "").strip()
            if summary:
                self._brain.record_os_event(
                    {
                        "kind": str(payload.get("kind") or "info"),
                        "summary": summary,
                        "nodeId": payload.get("nodeId"),
                    }
                )
        elif kind == "say":
            text = payload.get("text")
            if isinstance(text, str) and text.strip():
                await self._worker.queue_frames(
                    [TTSSpeakFrame(text.strip()[:MAX_SAY_CHARS], append_to_context=False)]
                )
        elif kind == "start-briefing":
            session = SpokenBriefingSession.build_from_context(self._brain.os_context)
            self._briefing = session
            first = session.current()
            if not first:
                await self._notify(
                    {
                        "type": "status",
                        "state": "duplex_cascade",
                        "detail": "Nothing new to brief — all clear.",
                    }
                )
                return
            await self._notify(
                {
                    "type": "briefing_item",
                    "index": 0,
                    "total": len(session.items),
                    "item": first,
                }
            )
            prompt = (
                f"Present briefing item 1 of {len(session.items)} crisply in 1-2 spoken "
                f"sentences and invite next, skip, or fix it: "
                f"{first['title']} — {first['summary']}"
            )
            await self.inject_text_turn(prompt, source="briefing")
        elif kind == "briefing-cue":
            cue = str(payload.get("cue") or "next").lower()
            session = self._briefing
            if not session or not session.active:
                return
            cur = session.current()
            if cue in ("fix", "fix it") and cur and cur.get("kind") == "incident":
                await self._notify(
                    {
                        "type": "os_action",
                        "title": f"Fix {cur.get('title', 'Incident')}",
                        "goal": f"Diagnose and repair incident: {cur.get('title')} — {cur.get('summary')}",
                    }
                )
                return
            nxt = session.advance()
            if not nxt:
                await self._worker.queue_frames(
                    [TTSSpeakFrame("That concludes the briefing.", append_to_context=False)]
                )
                return
            await self._notify(
                {
                    "type": "briefing_item",
                    "index": session.index,
                    "total": len(session.items),
                    "item": nxt,
                }
            )
            prompt = (
                f"Present briefing item {session.index + 1} of {len(session.items)} "
                f"in 1-2 spoken sentences: {nxt['title']} — {nxt['summary']}"
            )
            await self.inject_text_turn(prompt, source="briefing")
        elif kind == "question":
            qid = payload.get("id")
            if isinstance(qid, str) and 0 < len(qid) <= 100:
                self._gate.open_question(qid, payload.get("voice") is True)
                text = payload.get("text")
                if isinstance(text, str) and text.strip():
                    await self._worker.queue_frames(
                        [TTSSpeakFrame(text.strip()[:MAX_SAY_CHARS], append_to_context=False)]
                    )
        elif kind == "question-closed":
            qid = payload.get("id")
            self._gate.close_question(qid if isinstance(qid, str) else None)
        elif kind == "task":
            self._gate.set_task_active(payload.get("active") is True)
        elif kind == "talk":
            if self._ptt is not None and isinstance(payload.get("held"), bool):
                await self._ptt.set_held(payload["held"])
        elif kind == "hold":
            self._llm.set_hold(payload.get("on") is True)
        elif kind == "thinking":
            try:
                thinking = ThinkingConfig(
                    **{
                        k: payload[k]
                        for k in ("wanted", "budget_tokens", "direct_extra")
                        if k in payload
                    }
                )
                extra = LlmExtra(extra=payload.get("extra") or {}).extra
                self._llm.set_thinking(thinking, extra)
            except Exception:
                return
        elif kind == "session-tools":
            names = payload.get("names")
            prompt = payload.get("system_prompt")
            if not isinstance(names, list) or not all(isinstance(n, str) for n in names):
                return
            if prompt is not None and (
                not isinstance(prompt, str) or len(prompt) > MAX_PROMPT_CHARS
            ):
                return
            shown = [self._tools[n] for n in dict.fromkeys(names) if n in self._tools]
            self._context.set_tools(
                ToolsSchema(standard_tools=shown) if shown else NOT_GIVEN
            )
            if isinstance(prompt, str):
                self._llm.set_instructions(prompt)
        elif kind == "llm-key":
            key = payload.get("api_key")
            if isinstance(key, str) and 0 < len(key) <= MAX_KEY_CHARS:
                self._llm._client.api_key = key


def _build_summarization(config: SessionConfig) -> LLMAssistantAggregatorParams:
    limit = config.context_limit_tokens
    if limit is None:
        return LLMAssistantAggregatorParams()
    return LLMAssistantAggregatorParams(
        enable_auto_context_summarization=True,
        auto_context_summarization_config=LLMAutoContextSummarizationConfig(
            max_context_tokens=limit,
            max_unsummarized_messages=None,
            summary_config=LLMContextSummaryConfig(
                target_context_tokens=max(200, min(1200, limit // 4)),
                min_messages_after_summary=6,
                summary_message_template="Summary of the conversation so far: {summary}",
            ),
        ),
    )


async def _prewarm_llm(
    llm: ObservatoryChatLLMService,
    schema: Optional[ToolsSchema],
    notify: Any,
) -> None:
    began = time.monotonic()
    ok = True
    try:
        msgs = [{"role": "user", "content": "Hi"}]
        ctx = LLMContext(messages=msgs, tools=schema) if schema else LLMContext(messages=msgs)
        await asyncio.wait_for(llm.run_inference(ctx, max_tokens=1), PREWARM_TIMEOUT_SECS)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        ok = False
        logger.warning(f"LLM prewarm skipped: {type(exc).__name__}")
    await notify({"type": "warm", "ok": ok, "secs": round(time.monotonic() - began, 2)})


def build_worker(
    websocket: Any,
    config: SessionConfig,
    engines: SpeechEngines,
    brain: CollaborativeBrain,
) -> tuple[PipelineWorker, ToolRelay, SessionControl]:
    """Assemble a complete Pipecat voice session pipeline for one WebSocket."""
    # Keep brain synced with the session LLM configuration for Layer-2 observer
    brain.update_llm_config(
        {
            "baseUrl": config.llm.base_url,
            "model": config.llm.model,
            "apiKey": config.llm.api_key.get_secret_value() if config.llm.api_key else "",
        }
    )

    transport = FastAPIWebsocketTransport(
        websocket=websocket,
        params=FastAPIWebsocketParams(
            audio_in_enabled=True,
            audio_out_enabled=True,
            add_wav_header=False,
            serializer=ClientFrameSerializer(),
            allowed_origins=[],
        ),
    )

    last_asr_ms = 0.0

    def _on_asr_latency(ms: float) -> None:
        nonlocal last_asr_ms
        last_asr_ms = ms

    if config.stt is not None:
        stt = HttpSTTService(
            url=config.stt.url,
            model=config.stt.model,
            api_key=config.stt.api_key,
            on_latency_ms=_on_asr_latency,
        )
    else:
        stt = SharedWhisperSTTService(
            whisper_model=engines.whisper,
            on_latency_ms=_on_asr_latency,
        )

    if config.tts is not None:
        tts = HttpTTSService(
            url=config.tts.url,
            model=config.tts.model,
            voice=config.tts.voice,
            api_key=config.tts.api_key,
        )
    else:
        tts = SharedPocketTTSService(
            tts_model=engines.tts,
            voice_state=engines.get_voice_state(config.voice),
            voice=config.voice,
            synth_lock=getattr(engines, "_synth_lock", None),
        )

    settings_kwargs: dict[str, Any] = {
        "model": config.llm.model,
        "system_instruction": config.system_prompt or None,
        "extra": dict(config.llm.extra),
    }
    if config.llm.temperature is not None:
        settings_kwargs["temperature"] = config.llm.temperature
    if config.llm.max_tokens is not None:
        settings_kwargs["max_tokens"] = config.llm.max_tokens

    llm = ObservatoryChatLLMService(
        api_key=config.llm.api_key.get_secret_value() if config.llm.api_key else "not-needed",
        base_url=config.llm.base_url,
        settings=ObservatoryChatLLMService.Settings(**settings_kwargs),
        thinking=config.thinking,
        brain=brain,
    )

    relay = ToolRelay(frozenset(config.long_running_tools))
    register_tools(
        llm, relay, config.tools, config.long_running_tools, config.tool_timeout_secs
    )

    schema = tools_schema(config.tools)
    all_tools = list(schema.standard_tools) if schema else []
    if schema and config.active_tools is not None:
        active_set = set(config.active_tools)
        filtered = [t for t in all_tools if t.name in active_set]
        schema = ToolsSchema(standard_tools=filtered) if filtered else None

    context = LLMContext(tools=schema) if schema else LLMContext()
    rtvi = RelayRTVIProcessor(relay)
    gate = VoiceCommandGate(rtvi.send_server_message)

    ptt: Optional[PushToTalkStopStrategy] = None
    strategies: Optional[UserTurnStrategies] = None
    if config.push_to_talk:
        ptt = PushToTalkStopStrategy()
        strategies = UserTurnStrategies(stop=[ptt])
    else:
        smart_analyzer, _ = create_pipecat_turn_analyzer(use_onnx=True)
        if smart_analyzer is not None:
            strategies = UserTurnStrategies(
                stop=[TurnAnalyzerUserTurnStopStrategy(turn_analyzer=smart_analyzer)]
            )

    user_params = LLMUserAggregatorParams(
        empty_user_turn=EmptyTurnUnlessCommand(gate),
        vad_analyzer=SileroVADAnalyzer(
            params=VADParams(stop_secs=0.2, min_volume=VAD_MIN_VOLUME)
        ),
        **({"user_turn_strategies": strategies} if strategies else {}),
    )
    aggregators = LLMContextAggregatorPair(
        context,
        user_params=user_params,
        assistant_params=_build_summarization(config),
    )

    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            gate,
            aggregators.user(),
            llm,
            tts,
            transport.output(),
            OwedAnswer(context),
            aggregators.assistant(),
        ]
    )

    latency = UserBotLatencyObserver()
    worker = PipelineWorker(
        pipeline,
        params=PipelineParams(
            audio_in_sample_rate=AUDIO_IN_RATE,
            audio_out_sample_rate=AUDIO_OUT_RATE,
            enable_metrics=True,
        ),
        rtvi_processor=rtvi,
        rtvi_observer_params=RTVIObserverParams(
            function_call_report_level={
                "*": RTVIFunctionCallReportLevel.DISABLED,
                **{
                    name: RTVIFunctionCallReportLevel.ARGUMENTS
                    for name in config.tool_names()
                },
            }
        ),
        observers=[latency],
        idle_timeout_secs=None,
    )

    control = SessionControl(
        worker=worker,
        llm=llm,
        gate=gate,
        context=context,
        tools=all_tools,
        brain=brain,
        notify=rtvi.send_server_message,
        push_to_talk=ptt,
    )

    observer_tasks: list[asyncio.Task[None]] = []
    warming_tasks: list[asyncio.Task[None]] = []

    async def _on_turn_finished(ctx: Any, assistant_text: str) -> None:
        if not brain.is_configured():
            return
        user_text = ""
        for msg in reversed(ctx.get_messages()):
            if isinstance(msg, dict) and msg.get("role") == "user":
                c = msg.get("content")
                if isinstance(c, str) and c.strip():
                    user_text = c.strip()
                    break
        if user_text:
            brain.commit_turn_history(user_text, assistant_text, interrupted=False)

        # Disabled by default to match locally-uncensored: firing a second LLM
        # completion right after every turn contends with the local GPU and
        # evicts the voice conversation's KV cache. Opt-in via env var.
        if os.environ.get("OBSERVATORY_ENABLE_VOICE_OBSERVER") != "1":
            return

        async def _observe() -> None:
            try:
                res = await brain.run_implicit_observer()
                if res.memories:
                    await rtvi.send_server_message(
                        {"type": "os_memory", "entries": res.memories}
                    )
                if res.idea_shards:
                    await rtvi.send_server_message(
                        {"type": "os_idea_shard", "shards": res.idea_shards}
                    )
                if res.threads:
                    await rtvi.send_server_message(
                        {"type": "os_thread_update", "threads": res.threads}
                    )
                for act in res.execute_actions:
                    await rtvi.send_server_message(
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
                    await rtvi.send_server_message(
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

        for old in list(observer_tasks):
            if not old.done():
                old.cancel()
        observer_tasks.clear()
        observer_tasks.append(asyncio.create_task(_observe()))

    llm.set_thought_listener(rtvi.send_server_message)
    llm.set_turn_finished_listener(_on_turn_finished)

    @worker.event_handler("on_pipeline_error")
    async def on_pipeline_error(_worker: Any, frame: Any) -> None:
        logger.error(f"Pipeline error: {getattr(frame, 'error', 'unknown')}")

    @latency.event_handler("on_latency_breakdown")
    async def on_latency_breakdown(_observer: Any, breakdown: Any) -> None:
        total_secs = float(getattr(breakdown, "total_secs", 0.0) or 0.0)
        ttfb_secs = float(getattr(breakdown, "tts_ttfb_secs", 0.0) or 0.0)
        llm_secs = float(getattr(breakdown, "llm_ttfb_secs", 0.0) or 0.0)
        await rtvi.send_server_message(
            {
                "type": "turn_metrics",
                "asrMs": round(last_asr_ms, 1),
                "llmTtftMs": round((llm_secs * 1000.0) if llm_secs > 0 else llm._last_llm_ttft_ms, 1),
                "ttsTtfaMs": round((ttfb_secs * 1000.0) if ttfb_secs > 0 else (total_secs * 1000.0), 1),
                "totalSecs": round(total_secs, 3),
            }
        )

    @rtvi.event_handler("on_client_message")
    async def on_client_message(_rtvi: Any, message: Any) -> None:
        await control.handle(message.type, message.data)

    @rtvi.event_handler("on_client_ready")
    async def on_client_ready(_rtvi: Any) -> None:
        if config.prewarm and not warming_tasks:
            warming_tasks.append(
                asyncio.create_task(
                    _prewarm_llm(llm, schema, rtvi.send_server_message)
                )
            )

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(_transport: Any, _ws: Any) -> None:
        logger.info("Voice client disconnected; closing session.")
        for t in warming_tasks + observer_tasks:
            t.cancel()
        relay.cancel_all()
        await worker.cancel()

    return worker, relay, control


async def run_worker(worker: PipelineWorker) -> None:
    runner = WorkerRunner(handle_sigint=False, handle_sigterm=False)
    await runner.run(worker)
