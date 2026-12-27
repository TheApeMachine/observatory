"""Reasoning-tag splitter and turn budget tracking for voice conversations.

Prevents internal chain-of-thought (either in `delta.reasoning` /
`delta.reasoning_content` or inline `<think>...</think>` style tags) from
ever reaching TTS, while streaming thoughts cleanly to the UI when enabled.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from typing import Optional

_TAG_NAMES = ("think", "thinking", "thought", "reasoning", "reflect", "deepthink")
_OPEN_RE = re.compile(
    r"<(%s)>|<\|?channel\|?>\s*thought\b" % "|".join(_TAG_NAMES), re.IGNORECASE
)
_CHANNEL_CLOSE_RE = re.compile(r"</?\|?channel\|?>", re.IGNORECASE)
_CHANNEL_PENDING_RE = re.compile(
    r"<\|?channel\|?>\s*(?:t(?:h(?:o(?:u(?:g(?:ht?)?)?)?)?)?)?$", re.IGNORECASE
)
_STRAY_RE = re.compile(
    r"</(%s)>|</?\|?channel\|?>" % "|".join(_TAG_NAMES), re.IGNORECASE
)
_MAX_TAG_HOLD = 24

SAY = "say"
THINK = "think"

CHARS_PER_TOKEN = 4
UNWANTED_THOUGHT_TOKENS = 150
DIRECT_INSTRUCTION = (
    "Answer right away in one to three short spoken sentences. "
    "Do not reason step by step first. /no_think"
)
NO_ANSWER_SENTENCE = "Sorry, I did not get an answer together. Please ask me again."


def _hold_tail_len(text: str) -> int:
    m = _CHANNEL_PENDING_RE.search(text)
    if m is not None:
        return len(text) - m.start()
    idx = text.rfind("<")
    if idx == -1 or (len(text) - idx) > _MAX_TAG_HOLD or ">" in text[idx:]:
        return 0
    return len(text) - idx


def _strip_stray_closers(pieces: list[tuple[str, str]]) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for kind, text in pieces:
        cleaned = _STRAY_RE.sub("", text) if kind == SAY else text
        if cleaned:
            out.append((kind, cleaned))
    return out


class ThoughtSplitter:
    """Incrementally partitions streamed LLM content into `(SAY | THINK, text)`."""

    def __init__(self) -> None:
        self._buf = ""
        self._close_re: Optional[re.Pattern[str]] = None

    @property
    def thinking(self) -> bool:
        return self._close_re is not None

    def feed(self, chunk: str) -> list[tuple[str, str]]:
        self._buf += chunk
        out: list[tuple[str, str]] = []
        while self._buf:
            if self._close_re is None:
                m = _OPEN_RE.search(self._buf)
                if m is None:
                    keep = _hold_tail_len(self._buf)
                    cut = len(self._buf) - keep
                    if cut > 0:
                        out.append((SAY, self._buf[:cut]))
                        self._buf = self._buf[cut:]
                    break
                if m.start() > 0:
                    out.append((SAY, self._buf[: m.start()]))
                name = m.group(1)
                self._close_re = (
                    re.compile(rf"</{re.escape(name)}>", re.IGNORECASE)
                    if name
                    else _CHANNEL_CLOSE_RE
                )
                self._buf = self._buf[m.end() :]
            else:
                m = self._close_re.search(self._buf)
                if m is None:
                    keep = _hold_tail_len(self._buf)
                    cut = len(self._buf) - keep
                    if cut > 0:
                        out.append((THINK, self._buf[:cut]))
                        self._buf = self._buf[cut:]
                    break
                if m.start() > 0:
                    out.append((THINK, self._buf[: m.start()]))
                self._close_re = None
                self._buf = self._buf[m.end() :]
        return _strip_stray_closers(out)

    def flush(self) -> list[tuple[str, str]]:
        rest = self._buf
        self._buf = ""
        kind = THINK if self._close_re is not None else SAY
        self._close_re = None
        return _strip_stray_closers([(kind, rest)]) if rest else []


def without_thoughts(text: Optional[str]) -> Optional[str]:
    if not text:
        return text
    splitter = ThoughtSplitter()
    pieces = splitter.feed(text) + splitter.flush()
    return "".join(piece for kind, piece in pieces if kind == SAY).strip()


class ThinkingOverBudget(Exception):
    """Raised when a model exceeds its allowed thinking character budget."""


@dataclass
class ThinkingTurn:
    direct: bool = False
    bare: bool = False
    budget_chars: Optional[int] = None
    thought_chars: int = 0
    said: bool = False
    tool_called: bool = False
    thought_started: Optional[float] = None
    thought_open: bool = False
    splitter: ThoughtSplitter = field(default_factory=ThoughtSplitter)

    def record_thought(self, text: str) -> None:
        if self.thought_started is None:
            self.thought_started = time.monotonic()
        self.thought_chars += len(text)

    def over_budget(self) -> bool:
        return (
            not self.direct
            and self.budget_chars is not None
            and not self.said
            and not self.tool_called
            and self.thought_chars > self.budget_chars
        )

    def thought_secs(self) -> float:
        if self.thought_started is None:
            return 0.0
        return round(time.monotonic() - self.thought_started, 2)

    @property
    def answered(self) -> bool:
        return self.said or self.tool_called
