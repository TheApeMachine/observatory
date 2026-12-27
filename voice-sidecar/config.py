"""Strict Pydantic v2 session configuration schemas for POST /session."""

from __future__ import annotations

import re
from typing import Any, Literal, Optional
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

TOOL_NAME_RE = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
VOICE_NAME_RE = re.compile(r"^[a-z0-9_]{1,40}$")

MAX_TOOLS = 128
MAX_PROMPT_CHARS = 200_000
MAX_TOOL_SCHEMA_CHARS = 32_768
DEFAULT_TOOL_TIMEOUT_SECS = 130.0

_RESERVED_PARAMS = {"model", "messages", "tools", "tool_choice", "stream", "stream_options"}


def _check_no_reserved(value: dict[str, Any], field_name: str) -> dict[str, Any]:
    clash = sorted(_RESERVED_PARAMS.intersection(value))
    if clash:
        raise ValueError(f"{field_name} must not override {', '.join(clash)}")
    return value


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LlmConfig(_StrictModel):
    base_url: str = Field(max_length=2048)
    model: str = Field(min_length=1, max_length=512)
    api_key: Optional[SecretStr] = None
    temperature: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    max_tokens: Optional[int] = Field(default=None, ge=1, le=32_768)
    extra: dict[str, Any] = Field(default_factory=dict)

    @field_validator("base_url")
    @classmethod
    def _validate_url(cls, v: str) -> str:
        parts = urlsplit(v)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise ValueError("base_url must be an http or https URL")
        if parts.username or parts.password:
            raise ValueError("base_url must not contain credentials; use api_key")
        return v.rstrip("/")

    @field_validator("extra")
    @classmethod
    def _validate_extra(cls, v: dict[str, Any]) -> dict[str, Any]:
        return _check_no_reserved(v, "extra")


class LlmExtra(_StrictModel):
    extra: dict[str, Any] = Field(default_factory=dict)

    @field_validator("extra")
    @classmethod
    def _validate_extra(cls, v: dict[str, Any]) -> dict[str, Any]:
        return _check_no_reserved(v, "extra")


class SpeechEndpoint(_StrictModel):
    url: str = Field(max_length=2048)
    model: str = Field(min_length=1, max_length=512)
    voice: Optional[str] = Field(default=None, max_length=100)
    api_key: Optional[SecretStr] = None

    @field_validator("url")
    @classmethod
    def _validate_url(cls, v: str) -> str:
        parts = urlsplit(v)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise ValueError("url must be an http or https URL")
        if parts.username or parts.password:
            raise ValueError("url must not contain credentials; use api_key")
        return v


class ThinkingConfig(_StrictModel):
    wanted: bool = False
    budget_tokens: Optional[int] = Field(default=512, ge=64, le=32_768)
    direct_extra: dict[str, Any] = Field(default_factory=dict)

    @field_validator("direct_extra")
    @classmethod
    def _validate_direct(cls, v: dict[str, Any]) -> dict[str, Any]:
        return _check_no_reserved(v, "direct_extra")


class ToolFunction(_StrictModel):
    name: str
    description: str = Field(default="", max_length=8192)
    parameters: dict[str, Any] = Field(
        default_factory=lambda: {"type": "object", "properties": {}}
    )
    strict: Optional[bool] = None

    @field_validator("name")
    @classmethod
    def _validate_name(cls, v: str) -> str:
        if not TOOL_NAME_RE.match(v):
            raise ValueError(f"tool name must match {TOOL_NAME_RE.pattern}")
        return v

    @field_validator("parameters")
    @classmethod
    def _validate_schema(cls, v: dict[str, Any]) -> dict[str, Any]:
        if v.get("type", "object") != "object":
            raise ValueError("tool parameters must be an object JSON schema")
        if not isinstance(v.get("properties", {}), dict):
            raise ValueError("tool parameters.properties must be an object")
        if not isinstance(v.get("required", []), list):
            raise ValueError("tool parameters.required must be a list")
        if len(repr(v)) > MAX_TOOL_SCHEMA_CHARS:
            raise ValueError("tool parameters schema is too large")
        return v


class ToolSpec(_StrictModel):
    type: Literal["function"] = "function"
    function: ToolFunction


class SessionConfig(_StrictModel):
    llm: LlmConfig
    system_prompt: str = Field(default="", max_length=MAX_PROMPT_CHARS)
    tools: list[ToolSpec] = Field(default_factory=list, max_length=MAX_TOOLS)
    long_running_tools: list[str] = Field(default_factory=list)
    tool_timeout_secs: float = Field(default=DEFAULT_TOOL_TIMEOUT_SECS, ge=1.0, le=620.0)
    voice: str = Field(default="alba", pattern=VOICE_NAME_RE.pattern)
    prewarm: bool = False
    context_limit_tokens: Optional[int] = Field(default=16384, ge=500, le=200_000)
    active_tools: Optional[list[str]] = None
    thinking: ThinkingConfig = Field(default_factory=ThinkingConfig)
    stt: Optional[SpeechEndpoint] = None
    tts: Optional[SpeechEndpoint] = None
    push_to_talk: bool = False

    @model_validator(mode="after")
    def _validate_tools(self) -> "SessionConfig":
        names = [t.function.name for t in self.tools]
        if len(set(names)) != len(names):
            raise ValueError("tool names must be unique")
        reserved = {"cancel_" + n for n in self.long_running_tools}
        clash = sorted(reserved.intersection(names))
        if clash:
            raise ValueError(
                f"tool name reserved for cancellation: {', '.join(clash)}"
            )
        unknown_long = sorted(set(self.long_running_tools) - set(names))
        if unknown_long:
            raise ValueError(
                f"long_running_tools references unknown tool: {', '.join(unknown_long)}"
            )
        unknown_active = sorted(set(self.active_tools or []) - set(names))
        if unknown_active:
            raise ValueError(
                f"active_tools references unknown tool: {', '.join(unknown_active)}"
            )
        return self

    def tool_names(self) -> list[str]:
        return [t.function.name for t in self.tools]


def format_validation_error(err: Exception) -> str:
    """Summarize Pydantic validation errors without echoing submitted secrets."""
    errors_fn = getattr(err, "errors", None)
    if not callable(errors_fn):
        return "Invalid session configuration."
    parts = []
    for item in errors_fn(include_input=False, include_url=False)[:8]:
        loc = ".".join(str(p) for p in item.get("loc", ())) or "body"
        parts.append(f"{loc}: {item.get('msg', 'invalid')}")
    return "Invalid session configuration. " + "; ".join(parts)
