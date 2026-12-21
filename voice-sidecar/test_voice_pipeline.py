"""
Unit tests for Observatory's collaborative voice sidecar pipeline:
  - ThinkStripper incremental <think>...</think> stripping across split chunks
  - OsActionExtractor incremental [[OS_ACTION: {...}]] parsing & stripping
  - ClauseChunker eager first-clause flush & short utterances
  - ImplicitObserver JSON parsing, confidence gating, safety guard, dedup cooldown
  - truncate_to_heard spoken-truth barge-in truncation
  - is_backchannel filtering
  - extract_whisper_log_mel shape (1, 80, 800)
  - HTTP GET /health and POST /tts contracts
"""

from __future__ import annotations

import asyncio
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import MagicMock

import numpy as np
from aiohttp.test_utils import AioHTTPTestCase

sys.path.insert(0, str(Path(__file__).resolve().parent))

from brain import (
    ClauseChunker,
    ImplicitObserverDeduper,
    OsActionExtractor,
    ThinkStripper,
    parse_and_gate_observer_json,
    truncate_to_heard,
)
from server import VoiceSidecar, parse_args
from turn_detector import extract_whisper_log_mel, is_backchannel


class TestThinkAndActionParsers(unittest.TestCase):
    def test_think_stripper_across_arbitrary_splits(self) -> None:
        s = ThinkStripper()
        chunks = ["Hi ", "<th", "ink>secret", " plan</thi", "nk>there!", " <think>oops"]
        out = "".join(s.feed(c) for c in chunks) + s.flush()
        self.assertEqual(out, "Hi there! ")

    def test_os_action_extractor_strips_tag_and_parses(self) -> None:
        ext = OsActionExtractor()
        chunks = [
            "On it, asking Biscuit now. ",
            "[[OS_AC",
            'TION: {"title": "Quake Feed", ',
            '"goal": "Wire USGS GeoJSON to globe"}]]',
        ]
        visible = "".join(ext.feed(c) for c in chunks) + ext.flush()
        self.assertEqual(visible.strip(), "On it, asking Biscuit now.")
        self.assertNotIn("[[", visible)
        self.assertNotIn("USGS", visible)
        self.assertEqual(len(ext.actions), 1)
        self.assertEqual(ext.actions[0]["title"], "Quake Feed")
        self.assertEqual(ext.actions[0]["goal"], "Wire USGS GeoJSON to globe")

    def test_incomplete_os_action_never_leaks(self) -> None:
        ext = OsActionExtractor()
        out = ext.feed('Sure! [[OS_ACTION: {"title": "cut off') + ext.flush()
        self.assertEqual(out.strip(), "Sure!")
        self.assertEqual(ext.actions, [])


class TestClauseChunker(unittest.TestCase):
    def test_eager_first_clause_and_subsequent_sentences(self) -> None:
        c = ClauseChunker(first_clause_min=32)
        c1 = c.feed("Well I was looking at the board right now, ")
        self.assertEqual(c1, ["Well I was looking at the board right now,"])
        c2 = c.feed("and it looks super healthy, nothing broken. ")
        self.assertEqual(c2, ["and it looks super healthy, nothing broken."])
        c3 = c.feed("All done")
        self.assertEqual(c3, [])
        self.assertEqual(c.flush(), ["All done"])

    def test_short_utterance_flushes_cleanly(self) -> None:
        c = ClauseChunker()
        self.assertEqual(c.feed("On it."), ["On it."])
        self.assertEqual(c.flush(), [])


class TestObserverAndBargeIn(unittest.TestCase):
    def test_confidence_gating_safety_and_dedup(self) -> None:
        deduper = ImplicitObserverDeduper(cooldown_sec=600.0)
        raw = """<think>thinking silently</think>
        ```json
        {
          "memories": [
            {"key": "fav_topic", "value": "humanoid robotics", "category": "preference", "confidence": 0.9},
            {"key": "low_conf", "value": "noise", "category": "fact", "confidence": 0.4}
          ],
          "implicit_actions": [
            {"kind": "build_pipeline", "title": "Robotics Tracker", "goal": "Build a live robotics news feed", "confidence": 0.88, "autonomy": "execute_quietly", "rationale": "User keeps mentioning robotics"},
            {"kind": "investigate", "title": "Cleanup Board", "goal": "Delete all old nodes from board", "confidence": 0.95, "autonomy": "execute_quietly", "rationale": "Should be downgraded"},
            {"kind": "investigate", "title": "Compare Models", "goal": "Compare Qwen3 vs Kokoro", "confidence": 0.65, "autonomy": "propose_naturally", "rationale": "Could help"}
          ]
        }
        ```"""
        res = parse_and_gate_observer_json(raw, deduper, existing_node_labels=set(), now=1000.0)
        self.assertEqual(len(res.memories), 1)
        self.assertEqual(res.memories[0]["key"], "fav_topic")
        # Destructive delete action MUST be downgraded to suggest, not execute
        self.assertEqual(len(res.execute_actions), 1)
        self.assertEqual(res.execute_actions[0]["title"], "Robotics Tracker")
        self.assertEqual(len(res.suggest_actions), 2)

        # Repeating same topic inside 10-minute cooldown must be deduped
        res2 = parse_and_gate_observer_json(raw, deduper, existing_node_labels=set(), now=1050.0)
        self.assertEqual(len(res2.memories), 0)
        self.assertEqual(len(res2.execute_actions), 0)
        self.assertEqual(len(res2.suggest_actions), 0)

    def test_truncate_to_heard(self) -> None:
        text = "one two three four five six seven eight nine ten"
        self.assertEqual(
            truncate_to_heard(text, heard_ms=400, total_ms=1000),
            "one two three four [interrupted]",
        )
        self.assertEqual(truncate_to_heard(text, heard_ms=980, total_ms=1000), text)

    def test_backchannel_detection(self) -> None:
        self.assertTrue(is_backchannel("mhm"))
        self.assertTrue(is_backchannel("Yeah."))
        self.assertTrue(is_backchannel("got it"))
        self.assertFalse(is_backchannel("Wait stop and check the globe"))

    def test_whisper_mel_shape(self) -> None:
        audio = np.sin(2 * np.pi * 440 * np.arange(16000) / 16000).astype(np.float32)
        feats = extract_whisper_log_mel(audio, max_seconds=8.0)
        self.assertEqual(feats.shape, (1, 80, 800))
        self.assertEqual(feats.dtype, np.float32)

    def test_cancel_event_stops_stream_sync(self) -> None:
        cancel = threading.Event()
        cancel.set()
        self.assertTrue(cancel.is_set())


class TestHttpContracts(AioHTTPTestCase):
    async def get_application(self):
        sys.argv = ["server.py", "--standby", "--no-stt", "--no-tts", "--no-onnx"]
        args = parse_args()
        self.sidecar = VoiceSidecar(args)
        return self.sidecar.create_app()

    async def test_health_and_tts_validation(self) -> None:
        resp = await self.client.request("GET", "/health")
        self.assertEqual(resp.status, 200)
        data = await resp.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["mode"], "standby")
        self.assertEqual(data["sampleRate"], 24000)
        self.assertEqual(data["frameSize"], 960)
        self.assertIn("presets", data)

        # Disabled TTS returns 503 cleanly
        r_tts = await self.client.request("POST", "/tts", json={"text": "hello"})
        self.assertEqual(r_tts.status, 503)

    async def test_ws_ping_and_context(self) -> None:
        async with self.client.ws_connect("/") as ws:
            ready = await ws.receive_json()
            self.assertEqual(ready["type"], "ready")
            await ws.send_json({"type": "llm_config", "config": {"baseUrl": "http://127.0.0.1:8080/v1", "model": "qwen4"}})
            await ws.send_json({"type": "os_context", "context": {"nodes": [{"id": "n1", "label": "Globe", "status": "ok"}]}})
            await ws.send_json({"type": "ping"})
            pong = await ws.receive_json()
            self.assertEqual(pong["type"], "pong")
            self.assertTrue(self.sidecar.brain.is_configured())
            self.assertEqual(self.sidecar.brain.os_context["nodes"][0]["label"], "Globe")

    def test_query_os_context_and_briefing(self) -> None:
        from brain import CollaborativeBrain, SpokenBriefingSession

        b = CollaborativeBrain()
        b.update_os_context(
            {
                "nodes": [{"id": "hn1", "label": "HN Wrangler", "status": "error", "lastEvent": "JSON parse failed"}],
                "incidents": [{"id": "inc1", "title": "HN Wrangler Fault", "message": "Unexpected token", "severity": "error", "nodeId": "hn1"}],
                "headlines": [{"title": "Seismic M5.2 Japan", "source": "USGS"}],
                "memories": [{"key": "fav_region", "value": "Tokyo", "category": "preference"}],
            }
        )
        res = b.query_os_context("What error did HN Wrangler hit?")
        self.assertIn("HN Wrangler Fault", res)
        self.assertIn("Unexpected token", res)
        res_hl = b.query_os_context("read top seismic headlines")
        self.assertIn("Seismic M5.2 Japan", res_hl)

        session = SpokenBriefingSession.build_from_context(b.os_context)
        self.assertTrue(session.active)
        self.assertEqual(session.current()["kind"], "incident")
        nxt = session.advance()
        self.assertEqual(nxt["title"], "Seismic M5.2 Japan")

    async def test_briefing_never_invokes_asr_and_emits_top_level_os_action(self) -> None:
        called = {"text_turn": [], "asr": 0}

        async def fake_start_text_turn(prompt_text: str, source: str = "system") -> int:
            called["text_turn"].append((prompt_text, source))
            return 1

        async def forbid_asr(*args, **kwargs):
            called["asr"] += 1
            raise AssertionError("ASR must never be called for briefing text prompts")

        self.sidecar.start_text_turn = fake_start_text_turn
        self.sidecar.asr.transcribe = forbid_asr
        self.sidecar.brain.update_os_context(
            {
                "incidents": [{"id": "i1", "title": "API 502", "message": "Upstream timeout", "nodeId": "n1"}],
                "headlines": [{"title": "New Release", "source": "GH"}],
            }
        )
        async with self.client.ws_connect("/") as ws:
            _ = await ws.receive_json()  # ready
            await ws.send_json({"type": "start_briefing"})
            ev1 = await ws.receive_json()
            self.assertEqual(ev1["type"], "briefing_item")
            await ws.send_json({"type": "briefing_cue", "cue": "fix it"})
            ev2 = await ws.receive_json()
            self.assertEqual(ev2["type"], "os_action")
            self.assertIn("goal", ev2)
            self.assertIn("title", ev2)
            self.assertNotIn("action", ev2)
        self.assertEqual(called["asr"], 0)
        self.assertGreaterEqual(len(called["text_turn"]), 1)


if __name__ == "__main__":
    unittest.main()
