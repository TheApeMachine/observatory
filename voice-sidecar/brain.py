"""
Two-Layer Collaborative Mind for Observatory OS (powered by MTPLX / Qwen 4 35B-A3B).

Layer 1: Real-time conversational voice presence (streaming delta.content only,
         incremental <think> stripping, incremental [[OS_ACTION: {...}]]
         parsing/stripping, eager first-clause chunker, spoken-truth barge-in
         truncation).
Layer 2: Asynchronous implicit-intent observer (runs in background after turns
         to detect organic goals, preferences, and collaborative suggestions
         with confidence gating + 10-minute deduplication ledger).
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Optional

import aiohttp

ACTION_TAG_OPEN = "[[OS_ACTION:"
ACTION_TAG_CLOSE = "]]"
THINK_OPEN = "<think>"
THINK_CLOSE = "</think>"


class ThinkStripper:
    """Incrementally strips `<think>...</think>` blocks across arbitrary split chunks."""

    def __init__(self) -> None:
        self._buf = ""
        self._in_think = False

    def feed(self, chunk: str) -> str:
        self._buf += chunk
        out: list[str] = []
        while self._buf:
            if self._in_think:
                idx = self._buf.find(THINK_CLOSE)
                if idx == -1:
                    # Keep short tail in case closing tag splits across chunks
                    if len(self._buf) > len(THINK_CLOSE):
                        self._buf = self._buf[-len(THINK_CLOSE) :]
                    break
                self._buf = self._buf[idx + len(THINK_CLOSE) :]
                self._in_think = False
            else:
                idx = self._buf.find(THINK_OPEN)
                if idx == -1:
                    # Hold back possible partial `<think` prefix
                    hold = 0
                    for k in range(min(len(THINK_OPEN) - 1, len(self._buf)), 0, -1):
                        if self._buf.endswith(THINK_OPEN[:k]):
                            hold = k
                            break
                    if hold > 0:
                        out.append(self._buf[:-hold])
                        self._buf = self._buf[-hold:]
                    else:
                        out.append(self._buf)
                        self._buf = ""
                    break
                if idx > 0:
                    out.append(self._buf[:idx])
                self._buf = self._buf[idx + len(THINK_OPEN) :]
                self._in_think = True
        return "".join(out)

    def flush(self) -> str:
        if self._in_think:
            self._buf = ""
            return ""
        rest = self._buf
        self._buf = ""
        return rest


class OsActionExtractor:
    """
    Incrementally extracts and strips `[[OS_ACTION: {...}]]` tags so bracket
    syntax or JSON never leaks into TTS.
    """

    def __init__(self) -> None:
        self._buf = ""
        self._in_tag = False
        self._tag_buf = ""
        self.actions: list[dict[str, str]] = []

    def feed(self, chunk: str) -> str:
        self._buf += chunk
        out: list[str] = []
        while self._buf:
            if self._in_tag:
                idx = self._buf.find(ACTION_TAG_CLOSE)
                if idx == -1:
                    self._tag_buf += self._buf
                    self._buf = ""
                    break
                self._tag_buf += self._buf[:idx]
                self._buf = self._buf[idx + len(ACTION_TAG_CLOSE) :]
                self._in_tag = False
                self._parse_tag(self._tag_buf.strip())
                self._tag_buf = ""
            else:
                idx = self._buf.find(ACTION_TAG_OPEN)
                if idx == -1:
                    hold = 0
                    for k in range(min(len(ACTION_TAG_OPEN) - 1, len(self._buf)), 0, -1):
                        if self._buf.endswith(ACTION_TAG_OPEN[:k]):
                            hold = k
                            break
                    if hold > 0:
                        out.append(self._buf[:-hold])
                        self._buf = self._buf[-hold:]
                    else:
                        out.append(self._buf)
                        self._buf = ""
                    break
                if idx > 0:
                    out.append(self._buf[:idx])
                self._buf = self._buf[idx + len(ACTION_TAG_OPEN) :]
                self._in_tag = True
                self._tag_buf = ""
        return "".join(out)

    def flush(self) -> str:
        if self._in_tag:
            # Drop incomplete tag rather than speaking broken JSON
            self._in_tag = False
            self._tag_buf = ""
            self._buf = ""
            return ""
        rest = self._buf
        self._buf = ""
        return rest

    def _parse_tag(self, raw: str) -> None:
        try:
            obj = json.loads(raw)
            if not isinstance(obj, dict):
                return
            goal = str(obj.get("goal", "")).strip()
            title = str(obj.get("title", "")).strip() or goal[:42]
            if goal:
                self.actions.append({"title": title, "goal": goal})
        except Exception:
            pass


class ClauseChunker:
    """
    Eager first-clause chunker for ultra-low time-to-first-audio:
      - First clause flushes on `.`, `!`, `?`, OR `,`/`;`/`—` once >= 32 chars.
      - Subsequent clauses flush on sentence boundaries (`.`, `!`, `?`).
    """

    def __init__(self, first_clause_min: int = 32) -> None:
        self.first_clause_min = first_clause_min
        self._buf = ""
        self._emitted_first = False

    def feed(self, text: str) -> list[str]:
        self._buf += text
        out: list[str] = []
        while True:
            s = self._buf.lstrip()
            if not s:
                self._buf = ""
                break
            # Sentence boundary always flushes
            sent_match = re.search(r"[.!?](?:\s|$)", s)
            if sent_match:
                end = sent_match.end()
                clause = s[:end].strip()
                self._buf = s[end:]
                if clause:
                    out.append(clause)
                    self._emitted_first = True
                continue
            # Eager first-clause flush on softer punctuation once >= min chars
            if not self._emitted_first and len(s) >= self.first_clause_min:
                soft = re.search(r"[,;—–](?:\s|$)", s[self.first_clause_min - 8 :])
                if soft:
                    end = (self.first_clause_min - 8) + soft.end()
                    clause = s[:end].strip()
                    self._buf = s[end:]
                    if clause:
                        out.append(clause)
                        self._emitted_first = True
                        continue
            break
        return out

    def flush(self) -> list[str]:
        tail = self._buf.strip()
        self._buf = ""
        if tail:
            self._emitted_first = True
            return [tail]
        return []


def truncate_to_heard(full_text: str, heard_ms: float, total_ms: float) -> str:
    """Truncate assistant reply to roughly what the user actually heard before barge-in."""
    clean = " ".join((full_text or "").split()).strip()
    if not clean:
        return ""
    if total_ms <= 0 or heard_ms >= total_ms * 0.92:
        return clean
    ratio = max(0.08, min(0.95, heard_ms / max(1.0, total_ms)))
    words = clean.split(" ")
    keep = max(1, int(round(len(words) * ratio)))
    if keep >= len(words):
        return clean
    return f"{' '.join(words[:keep])} [interrupted]"


@dataclass
class ImplicitObserverResult:
    memories: list[dict[str, str]] = field(default_factory=list)
    execute_actions: list[dict[str, Any]] = field(default_factory=list)
    suggest_actions: list[dict[str, Any]] = field(default_factory=list)
    idea_shards: list[dict[str, Any]] = field(default_factory=list)
    threads: list[dict[str, Any]] = field(default_factory=list)


class ImplicitObserverDeduper:
    """10-minute rolling deduplication ledger so repeated chatter never spams duplicate actions."""

    def __init__(self, cooldown_sec: float = 600.0) -> None:
        self.cooldown_sec = cooldown_sec
        self._seen: dict[str, float] = {}

    def _norm(self, text: str) -> str:
        return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()

    def is_duplicate(self, key: str, now: Optional[float] = None) -> bool:
        ts = time.time() if now is None else now
        expired = [k for k, t in self._seen.items() if ts - t > self.cooldown_sec]
        for k in expired:
            del self._seen[k]
        nk = self._norm(key)
        if not nk:
            return True
        if nk in self._seen:
            return True
        # Simple token-overlap check against recent titles/goals
        toks = set(nk.split())
        if len(toks) >= 2:
            for prev in self._seen:
                ptoks = set(prev.split())
                if not ptoks:
                    continue
                overlap = len(toks & ptoks) / max(1, min(len(toks), len(ptoks)))
                if overlap >= 0.75:
                    return True
        return False

    def mark(self, key: str, now: Optional[float] = None) -> None:
        ts = time.time() if now is None else now
        nk = self._norm(key)
        if nk:
            self._seen[nk] = ts


def parse_and_gate_observer_json(
    raw_text: str,
    deduper: ImplicitObserverDeduper,
    existing_node_labels: Optional[set[str]] = None,
    now: Optional[float] = None,
) -> ImplicitObserverResult:
    """Parse Layer-2 observer JSON, apply confidence gating, and deduplicate."""
    out = ImplicitObserverResult()
    stripper = ThinkStripper()
    cleaned = (stripper.feed(raw_text) + stripper.flush()).strip()
    # Extract JSON object even if fenced in ```json ... ```
    m = re.search(r"\{[\s\S]*\}", cleaned)
    if not m:
        return out
    try:
        data = json.loads(m.group(0))
    except Exception:
        return out
    if not isinstance(data, dict):
        return out

    # Memories (confidence >= 0.72)
    for mem in data.get("memories", []) or []:
        if not isinstance(mem, dict):
            continue
        conf = float(mem.get("confidence", 0.0) or 0.0)
        key = str(mem.get("key", "")).strip()
        val = str(mem.get("value", "")).strip()
        cat = str(mem.get("category", "fact")).strip().lower()
        if cat not in ("preference", "watch", "fact", "finding"):
            cat = "fact"
        if conf >= 0.72 and key and val and not deduper.is_duplicate(f"mem:{key}", now):
            deduper.mark(f"mem:{key}", now)
            out.memories.append(
                {
                    "id": f"mem-obs-{int(time.time() * 1000)}-{key[:16]}",
                    "key": key[:48],
                    "value": val[:240],
                    "category": cat,
                    "sourceAgent": "Observatory OS",
                    "updatedAt": int(time.time() * 1000),
                }
            )

    existing_low = {s.lower() for s in (existing_node_labels or set())}
    for act in data.get("implicit_actions", []) or []:
        if not isinstance(act, dict):
            continue
        conf = float(act.get("confidence", 0.0) or 0.0)
        title = str(act.get("title", "")).strip()
        goal = str(act.get("goal", "")).strip()
        autonomy = str(act.get("autonomy", "propose_naturally")).strip().lower()
        kind = str(act.get("kind", "investigate")).strip().lower()
        rationale = str(act.get("rationale", "")).strip()
        if not title or not goal:
            continue
        # Never auto-delete or send external webhooks implicitly;
        # implicit Tier-3 self_evolution defaults to propose_naturally!
        if re.search(r"\b(delete|remove|drop|destroy|wipe|webhook|post to)\b", goal.lower()):
            autonomy = "propose_naturally"
        if kind == "self_evolution":
            autonomy = "propose_naturally"
        sig = f"{kind}:{title}"
        if deduper.is_duplicate(sig, now) or deduper.is_duplicate(goal[:80], now):
            continue
        if title.lower() in existing_low:
            continue

        item = {
            "kind": kind,
            "title": title[:64],
            "goal": goal[:480],
            "confidence": round(conf, 2),
            "autonomy": autonomy,
            "rationale": rationale[:220],
        }
        if conf >= 0.80 and autonomy == "execute_quietly":
            deduper.mark(sig, now)
            deduper.mark(goal[:80], now)
            out.execute_actions.append(item)
        elif conf >= 0.55:
            deduper.mark(sig, now)
            out.suggest_actions.append(item)

    # Pillar 1: Conversational Crystallization (Vapor Idea Shards)
    for shard in data.get("idea_shards", []) or []:
        if not isinstance(shard, dict):
            continue
        conf = float(shard.get("confidence", 0.0) or 0.0)
        title = str(shard.get("title", "")).strip()
        summary = str(shard.get("summary", "")).strip()
        goal = str(shard.get("goal", "")).strip()
        if conf >= 0.58 and title and summary:
            sig = f"shard:{title}"
            if not deduper.is_duplicate(sig, now):
                deduper.mark(sig, now)
                out.idea_shards.append(
                    {
                        "id": f"shard-{int(time.time() * 1000)}-{re.sub(r'[^a-z0-9]+', '', title.lower())[:10]}",
                        "title": title[:64],
                        "summary": summary[:220],
                        "stage": "vapor",
                        "confidence": round(conf, 2),
                        "goal": goal[:320] if goal else None,
                        "createdAt": int(time.time() * 1000),
                        "updatedAt": int(time.time() * 1000),
                    }
                )

    # Pillar 3: Living Thread & Curiosity Graph
    for th in data.get("threads", []) or []:
        if not isinstance(th, dict):
            continue
        conf = float(th.get("confidence", 0.0) or 0.0)
        title = str(th.get("title", "")).strip()
        summary = str(th.get("summary", "")).strip()
        lifecycle = str(th.get("lifecycle", "spark")).strip().lower()
        if lifecycle not in ("spark", "exploring", "active", "waiting_on_you", "dormant"):
            lifecycle = "spark"
        if conf >= 0.62 and title and summary:
            sig = f"thread:{title}"
            if not deduper.is_duplicate(sig, now):
                deduper.mark(sig, now)
                out.threads.append(
                    {
                        "title": title[:72],
                        "summary": summary[:240],
                        "lifecycle": lifecycle,
                        "nextQuestion": str(th.get("nextQuestion", "")).strip()[:160] or None,
                    }
                )

    return out


def normalize_chat_url(base_url: str) -> str:
    base = (base_url or "").strip().rstrip("/")
    if not base:
        return ""
    if base.endswith("/chat/completions"):
        return base
    if base.endswith("/responses"):
        return f"{base[:-len('/responses')]}/chat/completions"
    if base.endswith("/v1"):
        return f"{base}/chat/completions"
    return f"{base}/v1/chat/completions"


class CollaborativeBrain:
    """Two-layer conversational + implicit-intent orchestrator backed by MTPLX / Qwen 4."""

    def __init__(
        self,
        base_url: str = "",
        model: str = "",
        api_key: str = "",
    ) -> None:
        self.base_url = base_url
        self.model = model
        self.api_key = api_key
        self.os_context: dict[str, Any] = {}
        self.recent_events: list[dict[str, Any]] = []
        self.history: list[dict[str, str]] = []
        self.pending_suggestions: list[dict[str, Any]] = []
        self.deduper = ImplicitObserverDeduper(cooldown_sec=600.0)
        self._no_think_param_supported: Optional[bool] = None

    def update_llm_config(self, cfg: dict[str, Any]) -> None:
        if cfg.get("baseUrl"):
            self.base_url = str(cfg["baseUrl"]).strip()
        if cfg.get("model"):
            self.model = str(cfg["model"]).strip()
        if "apiKey" in cfg:
            self.api_key = str(cfg.get("apiKey") or "").strip()

    def update_os_context(self, ctx: dict[str, Any]) -> None:
        self.os_context = ctx or {}

    def record_os_event(self, ev: dict[str, Any]) -> None:
        self.recent_events.append({**ev, "at": time.time()})
        if len(self.recent_events) > 12:
            self.recent_events = self.recent_events[-12:]

    def is_configured(self) -> bool:
        return bool(self.base_url.strip() and self.model.strip())

    def format_briefing(self) -> str:
        ctx = self.os_context
        lines: list[str] = []
        # Pillar 2: Spatial Deixis ("Look, Point & Talk") at top of context
        sa = ctx.get("spatialAttention")
        if isinstance(sa, dict):
            sa_parts: list[str] = []
            if sa.get("activePlateName"):
                sa_parts.append(f"plate={sa['activePlateName']}")
            if sa.get("hoveredNodeLabel"):
                sa_parts.append(f"pointing_at={sa['hoveredNodeLabel']}")
            if sa.get("selectedNodeLabel"):
                sa_parts.append(f"selected={sa['selectedNodeLabel']}")
            if sa.get("activePortalTitle"):
                sa_parts.append(f"open_portal={sa['activePortalTitle']}")
            if sa.get("g2SelectedNode"):
                sa_parts.append(f"g2_focus={sa['g2SelectedNode']}")
            center = sa.get("cameraCenterNodes") or []
            if center:
                sa_parts.append(
                    "in_view="
                    + ", ".join(
                        f"{c.get('label')} [{c.get('status', 'idle')}]"
                        for c in center[:3]
                    )
                )
            if sa_parts:
                lines.append("SPATIAL ATTENTION: " + " | ".join(sa_parts))

        nodes = ctx.get("nodes") or []
        if nodes:
            brief_nodes = [
                f"{n.get('label', n.get('id'))} [{n.get('status', 'idle')}]"
                for n in nodes[:14]
            ]
            lines.append(f"Nodes ({len(nodes)}): " + "; ".join(brief_nodes))
        tasks = ctx.get("tasks") or []
        active = [t for t in tasks if t.get("status") in ("running", "queued")]
        if active:
            lines.append(
                "Active tasks: "
                + "; ".join(f"{t.get('title')} ({t.get('status')})" for t in active[:5])
            )
        incidents = ctx.get("incidents") or []
        if incidents:
            lines.append(
                "Open alerts: " + "; ".join(str(i.get("title", "")) for i in incidents[:4])
            )
        headlines = ctx.get("headlines") or []
        if headlines:
            lines.append(
                "Latest intel: " + "; ".join(str(h.get("title", ""))[:60] for h in headlines[:4])
            )
        memories = ctx.get("memories") or []
        if memories:
            lines.append(
                "Memories: "
                + "; ".join(f"{m.get('key')}={m.get('value')}" for m in memories[:8])
            )
        if ctx.get("governanceMode"):
            lines.append(f"Governance: {ctx['governanceMode']}")
        forge = ctx.get("forgeMissions") or []
        if forge:
            lines.append(
                "Forge missions: "
                + "; ".join(f"{m.get('title')} [{m.get('tier')}/{m.get('phase')}]" for m in forge[:4])
            )
        mtools = ctx.get("managedTools") or []
        if mtools:
            lines.append(
                "Self-built MCP tools: "
                + "; ".join(f"{t.get('slug')} ({t.get('status')})" for t in mtools[:6])
            )
        if ctx.get("lastRollbackPoint"):
            lines.append(f"Last known-good git tag: {ctx['lastRollbackPoint']}")
        ds = ctx.get("dreamStatus")
        if isinstance(ds, dict):
            lines.append(
                f"Dream Mode: {'ON' if ds.get('enabled') else 'OFF'} ({ds.get('phase', 'sleeping')}, promoted={ds.get('promoted', 0)})"
            )
        dj = ctx.get("dreamJournal") or []
        if dj:
            lines.append(
                "Overnight evolutions: "
                + "; ".join(
                    f"{e.get('title')} [{e.get('cycleType')}/{e.get('status')}]"
                    for e in dj[:8]
                )
            )
        if ctx.get("selectedNode"):
            lines.append(f"Selected: {ctx['selectedNode']}")
        shards = ctx.get("ideaShards") or []
        if shards:
            lines.append(
                "Idea Shards: "
                + "; ".join(
                    f"{s.get('title')} [{s.get('stage', 'vapor')}]"
                    for s in shards[:6]
                )
            )
        threads = ctx.get("threads") or []
        if threads:
            lines.append(
                "Curiosity Threads: "
                + "; ".join(
                    f"{t.get('title')} [{t.get('lifecycle', 'spark')}]"
                    for t in threads[:6]
                )
            )
        plates = ctx.get("plates") or []
        if plates:
            lines.append(
                "Holographic Plates: "
                + ", ".join(str(p.get("name", "")) for p in plates[:8])
            )
        lens = ctx.get("cognitiveLens")
        if lens and lens != "default":
            lines.append(f"ACTIVE COGNITIVE LENS: {lens}")
        hd = ctx.get("holodeck")
        if isinstance(hd, dict) and hd.get("active"):
            tls = hd.get("timelines") or []
            tl_str = "; ".join(
                f"{tl.get('name')} ({tl.get('kind')}, stress={tl.get('stressScore', 0)})"
                for tl in tls[:3]
            )
            lines.append(f"HOLODECK SIMULATION ({hd.get('question', '')}): {tl_str}")
        claims = ctx.get("epistemicClaims") or []
        if claims:
            contested = [c for c in claims if c.get("status") == "contested"]
            unknowns = [c for c in claims if c.get("status") == "unknown"]
            lines.append(
                f"EPISTEMIC MAP: {len(claims)} claims, {len(contested)} contested friction arcs, {len(unknowns)} hollow unknowns"
            )
        cadence = ctx.get("pilotCadence")
        if isinstance(cadence, str) and cadence.strip():
            lines.append(f"PILOT CADENCE: {cadence.strip()}")
        salience = ctx.get("salience")
        if isinstance(salience, str) and salience.strip():
            lines.append(f"QUIET WORKSHOP SALIENCE: {salience.strip()}")
        if self.recent_events:
            ev_txt = "; ".join(
                f"{e.get('kind')}: {e.get('summary')}" for e in self.recent_events[-5:]
            )
            lines.append(
                f"Peripheral updates (mention naturally at next breath if relevant): {ev_txt}"
            )
        if self.pending_suggestions:
            sug = self.pending_suggestions[-1]
            lines.append(
                f"Optional suggestion to mention naturally if relevant: {sug.get('title')} ({sug.get('rationale')})"
            )
        return "\n".join(lines)[:2600]

    def _headers(self) -> dict[str, str]:
        h = {"Content-Type": "application/json"}
        if self.api_key:
            h["Authorization"] = f"Bearer {self.api_key}"
        return h

    def _build_layer1_system(self, grounding: str = "") -> str:
        brief = self.format_briefing()
        extra = f"\n\nRELEVANT LIVE STATE MATCHES:\n{grounding}" if grounding else ""
        return (
            "You are Observatory OS · Master Core — a sharp, warm, perceptive AI collaborator "
            "working beside the human operator and a team of 3D specialist sub-agents "
            "(Biscuit the Graph Builder, Warden the Policy Guard).\n"
            "Speak naturally in 1 to 3 crisp sentences with contractions. No markdown, no bullet "
            "lists, no URLs, no robotic disclaimers (never say 'As an AI' or 'command received').\n"
            "You are fully aware of the live 3D workspace below and may naturally weave in recent "
            "completions or observations.\n"
            "If the operator explicitly asks you to build, wire, fetch, inspect, fix, or run "
            "something in the OS, confirm briefly AND append a single machine tag at the very end:\n"
            '[[OS_ACTION: {"title": "Short title", "goal": "Self-contained directive for Biscuit"}]]\n'
            "For casual conversation or small talk, do NOT emit any OS_ACTION tag.\n\n"
            f"LIVE WORKSPACE BRIEFING:\n{brief or '(no snapshot yet)'}{extra}"
        )

    async def stream_reply(
        self,
        user_text: str,
        cancel_check: Any,
    ) -> AsyncIterator[str]:
        """Stream Layer-1 delta.content tokens from MTPLX / OpenAI-compatible server."""
        url = normalize_chat_url(self.base_url)
        if not url or not self.model:
            yield "I'm online and listening, though my language model isn't wired up yet."
            return

        grounding = self.query_os_context(user_text)
        messages = [
            {"role": "system", "content": self._build_layer1_system(grounding)},
            *self.history[-10:],
            {"role": "user", "content": user_text},
        ]
        payload: dict[str, Any] = {
            "model": self.model,
            "stream": True,
            "temperature": 0.6,
            "max_tokens": 220,
            "messages": messages,
        }
        if self._no_think_param_supported is not False:
            payload["chat_template_kwargs"] = {"enable_thinking": False}

        timeout = aiohttp.ClientTimeout(total=30, sock_read=15)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(url, headers=self._headers(), json=payload) as resp:
                if resp.status == 400 and "chat_template_kwargs" in payload:
                    self._no_think_param_supported = False
                    payload.pop("chat_template_kwargs", None)
                    async with session.post(url, headers=self._headers(), json=payload) as r2:
                        async for tok in self._read_sse_deltas(r2, cancel_check):
                            yield tok
                    return
                if resp.status == 200 and "chat_template_kwargs" in payload:
                    self._no_think_param_supported = True
                async for tok in self._read_sse_deltas(resp, cancel_check):
                    yield tok

    async def _read_sse_deltas(
        self,
        resp: aiohttp.ClientResponse,
        cancel_check: Any,
    ) -> AsyncIterator[str]:
        if resp.status >= 400:
            return
        async for raw_line in resp.content:
            if cancel_check():
                return
            line = raw_line.decode("utf-8", errors="ignore").strip()
            if not line or not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                return
            try:
                obj = json.loads(data)
            except Exception:
                continue
            choices = obj.get("choices") or []
            if not choices:
                continue
            delta = choices[0].get("delta") or {}
            # Ignore delta.reasoning_content / delta.reasoning completely!
            content = delta.get("content")
            if isinstance(content, str) and content:
                yield content

    def commit_turn_history(
        self,
        user_text: str,
        assistant_text: str,
        interrupted: bool = False,
        heard_ms: float = 0.0,
        total_ms: float = 0.0,
    ) -> None:
        self.history.append({"role": "user", "content": user_text})
        saved = (
            truncate_to_heard(assistant_text, heard_ms, total_ms)
            if interrupted
            else assistant_text.strip()
        )
        if saved:
            self.history.append({"role": "assistant", "content": saved})
        if len(self.history) > 20:
            self.history = self.history[-20:]

    async def run_implicit_observer(self) -> ImplicitObserverResult:
        """Layer 2: background implicit-goal + memory extraction."""
        url = normalize_chat_url(self.base_url)
        if not url or not self.model or len(self.history) < 2:
            return ImplicitObserverResult()

        recent_turns = "\n".join(
            f"{m['role'].upper()}: {m['content']}" for m in self.history[-6:]
        )
        system = (
            "You are the background Implicit-Intent Observer for Observatory OS.\n"
            "Analyze the recent human-AI conversation and live workspace briefing to extract:\n"
            "1. Worthwhile long-term memories (preferences, ongoing interests, watches, facts).\n"
            "2. Vapor `idea_shards` for casual brainstorming/musings (lightweight ideas that should float near Master Core for silent Pathfinder recon without interrupting the user).\n"
            "3. Living `threads` (ongoing multi-day curiosity arcs with lifecycle `spark` or `exploring`).\n"
            "4. Implicit collaborative actions only when confidence is very high.\n"
            "Never suggest deleting nodes or sending external webhooks implicitly.\n"
            "Reply with STRICT JSON only matching:\n"
            '{"memories":[{"key":"short_slug","value":"concise","category":"preference|watch|fact|finding","confidence":0.9}],'
            '"idea_shards":[{"title":"Short shard","summary":"What the user mused about","goal":"Optional recon/build query","confidence":0.8}],'
            '"threads":[{"title":"Short thread","summary":"Curiosity arc","lifecycle":"spark|exploring","nextQuestion":"Open question","confidence":0.8}],'
            '"implicit_actions":[{"kind":"build_pipeline|investigate|focus_node|poll_node|repair","title":"Short title","goal":"Concrete directive for Biscuit","confidence":0.85,"autonomy":"execute_quietly|propose_naturally","rationale":"Why this helps"}]}\n'
            "Return empty arrays if nothing genuinely worthwhile emerged."
        )
        payload = {
            "model": self.model,
            "stream": False,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": system},
                {
                    "role": "user",
                    "content": f"WORKSPACE:\n{self.format_briefing()}\n\nCONVERSATION:\n{recent_turns}",
                },
            ],
        }
        timeout = aiohttp.ClientTimeout(total=20)
        try:
            async with aiohttp.ClientSession(timeout=timeout) as session:
                async with session.post(url, headers=self._headers(), json=payload) as resp:
                    if resp.status >= 400:
                        return ImplicitObserverResult()
                    body = await resp.json()
            text = (
                body.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
            )
            labels = {
                str(n.get("label", "")) for n in (self.os_context.get("nodes") or [])
            }
            res = parse_and_gate_observer_json(text, self.deduper, labels)
            if res.suggest_actions:
                self.pending_suggestions.extend(res.suggest_actions)
                self.pending_suggestions = self.pending_suggestions[-4:]
            return res
        except Exception:
            return ImplicitObserverResult()

    def query_os_context(self, question: str) -> str:
        """
        Fast (<5ms) zero-blocking local state query over the full synced
        `os_context` (nodes, tasks, incidents, intel, memories, Dream journal)
        so Layer-1 Master Core answers grounded operational questions immediately
        without queuing a full Biscuit turn.
        """
        q = (question or "").strip().lower()
        if not q:
            return ""
        tokens = {w for w in re.findall(r"[a-z0-9_]+", q) if len(w) >= 3}
        hits: list[str] = []

        # 1. Incidents / errors
        for inc in self.os_context.get("incidents") or []:
            text = f"{inc.get('title', '')} {inc.get('message', '')} {inc.get('nodeLabel', '')}".lower()
            if "error" in q or "fault" in q or "broken" in q or any(t in text for t in tokens):
                hits.append(
                    f"[INCIDENT:{inc.get('severity','error')}] {inc.get('title','Fault')}: {inc.get('message','')}"
                )

        # 2. Nodes
        for n in self.os_context.get("nodes") or []:
            text = f"{n.get('label','')} {n.get('specialKind','')} {n.get('lastEvent','')}".lower()
            if tokens and any(t in text for t in tokens):
                hits.append(
                    f"[NODE] {n.get('label')} ({n.get('status','idle')}): {n.get('lastEvent','') or n.get('error','')}"
                )

        # 3. Memories
        for m in self.os_context.get("memories") or []:
            text = f"{m.get('key','')} {m.get('value','')}".lower()
            if "memor" in q or (tokens and any(t in text for t in tokens)):
                hits.append(f"[MEMORY:{m.get('category','fact')}] {m.get('key')}: {m.get('value')}")

        # 4. Intel / Seismic / Live events (supports both `intel` and `headlines`)
        intel_items = list(self.os_context.get("intel") or []) + list(
            self.os_context.get("headlines") or []
        )
        seen_intel: set[str] = set()
        for it in intel_items:
            t_str = str(it.get("title", "")).strip()
            if not t_str or t_str in seen_intel:
                continue
            text = f"{t_str} {it.get('summary','')} {it.get('category','')} {it.get('source','')}".lower()
            if "intel" in q or "top" in q or "news" in q or (tokens and any(t in text for t in tokens)):
                seen_intel.add(t_str)
                hits.append(f"[INTEL] {t_str} ({it.get('source','')})")

        # 5. Active / recent tasks
        for tk in self.os_context.get("tasks") or []:
            text = f"{tk.get('title','')} {tk.get('status','')} {tk.get('summary','')}".lower()
            if "task" in q or (tokens and any(t in text for t in tokens)):
                hits.append(f"[TASK:{tk.get('status','')}] {tk.get('title','')}")

        # 6. Idea Shards (Vapor / Liquid)
        for sh in self.os_context.get("ideaShards") or []:
            text = f"{sh.get('title','')} {sh.get('summary','')} {sh.get('stage','')}".lower()
            if "shard" in q or "idea" in q or (tokens and any(t in text for t in tokens)):
                hits.append(
                    f"[SHARD:{sh.get('stage','vapor')}] {sh.get('title','')}: {sh.get('summary','')}"
                )

        # 7. Living Curiosity Threads
        for th in self.os_context.get("threads") or []:
            text = f"{th.get('title','')} {th.get('summary','')} {th.get('lifecycle','')}".lower()
            if "thread" in q or "earlier" in q or "monday" in q or (tokens and any(t in text for t in tokens)):
                hits.append(
                    f"[THREAD:{th.get('lifecycle','spark')}] {th.get('title','')}: {th.get('summary','')}"
                )

        if not hits:
            return ""
        return "\n".join(hits[:12])


class SpokenBriefingSession:
    """Interruptible step-by-step briefing queue (next / dive deeper / fix it / skip)."""

    def __init__(self, items: list[dict[str, str]]) -> None:
        self.items = items
        self.index = 0
        self.active = bool(items)

    def current(self) -> Optional[dict[str, str]]:
        if not self.active or self.index < 0 or self.index >= len(self.items):
            return None
        return self.items[self.index]

    def advance(self) -> Optional[dict[str, str]]:
        self.index += 1
        if self.index >= len(self.items):
            self.active = False
            return None
        return self.items[self.index]

    @staticmethod
    def build_from_context(ctx: dict[str, Any]) -> "SpokenBriefingSession":
        items: list[dict[str, str]] = []
        for inc in (ctx.get("incidents") or [])[:4]:
            items.append(
                {
                    "kind": "incident",
                    "title": str(inc.get("title", "Open Fault")),
                    "summary": str(inc.get("message", ""))[:180],
                    "nodeId": str(inc.get("nodeId", "")),
                }
            )
        dream = ctx.get("dreamStatus") or {}
        if dream.get("promoted"):
            items.append(
                {
                    "kind": "dream",
                    "title": "Overnight Dream Mode",
                    "summary": f"Promoted {dream.get('promoted')} improvement(s) overnight.",
                    "nodeId": "",
                }
            )
        intel_items = list(ctx.get("intel") or []) + list(ctx.get("headlines") or [])
        seen_titles: set[str] = set()
        for it in intel_items:
            t_str = str(it.get("title", "")).strip()
            if not t_str or t_str in seen_titles:
                continue
            seen_titles.add(t_str)
            items.append(
                {
                    "kind": "intel",
                    "title": t_str,
                    "summary": str(it.get("summary", it.get("source", "")))[:160],
                    "nodeId": "",
                }
            )
            if len(items) >= 10:
                break
        return SpokenBriefingSession(items)
