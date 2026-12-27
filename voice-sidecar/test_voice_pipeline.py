"""Unit tests for Observatory's Pipecat + Kyutai Pocket TTS + faster-whisper sidecar."""

from __future__ import annotations

import asyncio
import sys
import unittest
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))

from brain import CollaborativeBrain, SpokenBriefingSession
from commands import VoiceCommandGate, is_hold_word, match_spoken_command
from config import SessionConfig
from models import POCKET_VOICES, resolve_pocket_voice
from pipeline import fold_announcements
from server import VoiceServer
from speech import ClauseFirstAggregator, clean_transcript, speech_onset, wav_to_pcm, pcm_to_wav
from thinking import SAY, THINK, ThinkingTurn, ThoughtSplitter, without_thoughts
from tools import ToolRelay


class TestModelsAndVoices(unittest.TestCase):
    def test_resolve_pocket_voices_and_legacy_aliases(self) -> None:
        self.assertEqual(len(POCKET_VOICES), 15)
        self.assertEqual(resolve_pocket_voice("alba"), "alba")
        self.assertEqual(resolve_pocket_voice("VERA"), "vera")
        self.assertEqual(resolve_pocket_voice("af_heart"), "alba")
        self.assertEqual(resolve_pocket_voice("am_adam"), "charles")
        self.assertEqual(resolve_pocket_voice("bm_george"), "george")
        self.assertEqual(resolve_pocket_voice(None, "biscuit"), "charles")
        self.assertEqual(resolve_pocket_voice(None, "warden-guard"), "george")
        self.assertEqual(resolve_pocket_voice(None, "alert"), "eve")
        self.assertEqual(resolve_pocket_voice(None, "unknown-agent"), "alba")


class TestThinking(unittest.TestCase):
    def test_thought_splitter_across_arbitrary_chunks(self) -> None:
        sp = ThoughtSplitter()
        chunks = [
            "Hello ",
            "<th",
            "ink>secret",
            " reasoning</thi",
            "nk>world!",
            " <|channel|>thought internal",
            "</channel> Done.",
        ]
        pieces = []
        for c in chunks:
            pieces.extend(sp.feed(c))
        pieces.extend(sp.flush())
        said = "".join(t for k, t in pieces if k == SAY)
        thought = "".join(t for k, t in pieces if k == THINK)
        self.assertIn("Hello world!", said)
        self.assertIn("Done.", said)
        self.assertNotIn("secret", said)
        self.assertNotIn("internal", said)
        self.assertIn("secret reasoning", thought)
        self.assertIn("internal", thought)

    def test_without_thoughts(self) -> None:
        self.assertEqual(
            without_thoughts("<think>plan</think>Final spoken answer."),
            "Final spoken answer.",
        )

    def test_thinking_turn_budget(self) -> None:
        turn = ThinkingTurn(budget_chars=10)
        turn.record_thought("12345")
        self.assertFalse(turn.over_budget())
        turn.record_thought("678901")
        self.assertTrue(turn.over_budget())


class TestSpeechHelpers(unittest.TestCase):
    def test_clause_first_aggregator(self) -> None:
        async def _run() -> list[str]:
            agg = ClauseFirstAggregator()
            out = []
            for ch in "Well I checked the live board, and everything looks healthy.":
                async for piece in agg.aggregate(ch):
                    out.append(piece.text)
            tail = await agg.flush()
            if tail:
                out.append(tail.text)
            return out

        parts = asyncio.run(_run())
        self.assertEqual(parts[0], "Well I checked the live board,")
        self.assertIn("and everything looks healthy.", parts[1])

    def test_speech_onset_preserves_quiet_lead_in(self) -> None:
        sr = 16000
        silence = np.zeros(sr * 1, dtype=np.int16)
        tone = (np.sin(np.arange(sr * 2) * 2 * np.pi * 300 / sr) * 8000).astype(np.int16)
        pcm = np.concatenate([silence, tone]).tobytes()
        offset = speech_onset(pcm, sr)
        self.assertLess(offset, int(sr * 1.2) * 2)
        self.assertGreaterEqual(offset, 0)

    def test_wav_roundtrip_and_transcript_clean(self) -> None:
        raw_pcm = (np.zeros(480, dtype=np.int16)).tobytes()
        wav = pcm_to_wav(raw_pcm, 16000)
        out_pcm, rate = wav_to_pcm(wav)
        self.assertEqual(rate, 16000)
        self.assertEqual(out_pcm, raw_pcm)
        self.assertEqual(clean_transcript("Thank you."), "")
        self.assertEqual(clean_transcript("Show me the globe."), "Show me the globe.")


class TestCommandsAndPipelineHelpers(unittest.TestCase):
    def test_command_matching(self) -> None:
        self.assertEqual(match_spoken_command("Yes, please!"), "yes")
        self.assertEqual(match_spoken_command("No thanks."), "no")
        self.assertEqual(match_spoken_command("Stop!"), "stop")
        self.assertEqual(match_spoken_command("wait"), "stop")
        self.assertTrue(is_hold_word("Hold on"))
        self.assertIsNone(match_spoken_command("yes but check the globe first"))

    def test_fold_announcements(self) -> None:
        msgs = [
            {"role": "assistant", "content": "Let me check that."},
            {
                "role": "assistant",
                "content": "",
                "tool_calls": [{"id": "c1", "type": "function", "function": {"name": "os_inspect_workspace", "arguments": "{}"}}],
            },
        ]
        folded = fold_announcements(msgs)
        self.assertIsNotNone(folded)
        assert folded is not None
        self.assertEqual(len(folded), 1)
        self.assertEqual(folded[0]["content"], "Let me check that.")
        self.assertEqual(len(folded[0]["tool_calls"]), 1)

    def test_command_gate_armed_state(self) -> None:
        async def noop(_msg):
            pass

        gate = VoiceCommandGate(noop)
        self.assertFalse(gate.armed)
        gate.open_question("q1", True)
        self.assertTrue(gate.armed)
        gate.close_question("q1")
        self.assertFalse(gate.armed)

    def test_tool_relay_drops_unknown_results(self) -> None:
        relay = ToolRelay()
        self.assertFalse(relay.resolve("missing", "os_tidy_board", {"status": "completed", "text": "ok"}))


class TestBrainAndBriefing(unittest.TestCase):
    def test_query_os_context_and_briefing(self) -> None:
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

    def test_spatial_deixis_idea_shards_and_threads(self) -> None:
        from brain import ImplicitObserverDeduper, parse_and_gate_observer_json

        b = CollaborativeBrain()
        b.update_os_context(
            {
                "spatialAttention": {
                    "activePlateName": "Robotics Table",
                    "hoveredNodeLabel": "ArXiv Feed",
                    "openPortalTitle": "Battery Calculator",
                    "cameraCenterNodes": [{"label": "World Globe", "status": "streaming"}],
                },
                "ideaShards": [
                    {"id": "s1", "title": "Solar Battery ROI", "summary": "Home battery payback in northern Italy", "stage": "liquid"}
                ],
                "threads": [
                    {"id": "t1", "title": "Home Energy Storage", "summary": "Comparing LFP prices", "lifecycle": "exploring"}
                ],
                "plates": [{"id": "p1", "name": "Robotics Table"}],
            }
        )
        brief = b.format_briefing()
        self.assertIn("SPATIAL ATTENTION:", brief)
        self.assertIn("pointing_at=ArXiv Feed", brief)
        self.assertIn("Solar Battery ROI [liquid]", brief)
        self.assertIn("Home Energy Storage [exploring]", brief)
        self.assertIn("Robotics Table", brief)

        deduper = ImplicitObserverDeduper()
        raw = '{"memories":[],"idea_shards":[{"title":"Battery ROI","summary":"Check northern Italy solar payback","confidence":0.85}],"threads":[{"title":"Home Energy","summary":"Solar + battery economics","lifecycle":"spark","confidence":0.82}],"implicit_actions":[]}'
        res = parse_and_gate_observer_json(raw, deduper)
        self.assertEqual(len(res.idea_shards), 1)
        self.assertEqual(res.idea_shards[0]["stage"], "vapor")
        self.assertEqual(len(res.threads), 1)
        self.assertEqual(res.threads[0]["lifecycle"], "spark")


class TestHttpContracts(unittest.TestCase):
    def setUp(self) -> None:
        self.vs = VoiceServer(host="127.0.0.1", port=8765, standby=True, no_models=True)
        self.client = TestClient(self.vs.app)

    def test_health_and_voices_and_standby_tts(self) -> None:
        r = self.client.get("/health")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["engine"], "pipecat+pocket-tts")
        self.assertEqual(data["mode"], "standby")
        self.assertEqual(data["sampleRate"], 24000)
        self.assertEqual(data["smartTurn"], self.vs.turn_detector_backend)
        self.assertEqual(data["smartTurn"], "silero-vad-timeout")
        self.assertIn("alba", data["voices"])
        self.assertIn("turn_metrics", data["events"])

        rv = self.client.get("/voices")
        self.assertEqual(rv.status_code, 200)
        self.assertEqual(len(rv.json()["voices"]), 15)

        rt = self.client.post("/tts", json={"text": "hello"})
        self.assertEqual(rt.status_code, 503)

        rs = self.client.post("/sample", json={"voice": "alba"})
        self.assertEqual(rs.status_code, 503)

    def test_session_ticket_validation_and_redemption(self) -> None:
        payload = {
            "llm": {"base_url": "http://127.0.0.1:8080/v1", "model": "qwen4"},
            "system_prompt": "Be concise.",
            "voice": "af_heart",  # legacy Kokoro ID should map cleanly to "alba"
            "tools": [
                {
                    "type": "function",
                    "function": {
                        "name": "os_tidy_board",
                        "description": "Tidy nodes",
                        "parameters": {"type": "object", "properties": {}},
                    },
                }
            ],
        }
        r = self.client.post("/session", json=payload)
        self.assertEqual(r.status_code, 200)
        ticket = r.json()
        self.assertEqual(ticket["wsUrl"], "ws://127.0.0.1:8765/ws")
        self.assertTrue(len(ticket["token"]) > 16)

        bad = self.client.post("/session", json={"llm": {"base_url": "ftp://bad", "model": "x"}})
        self.assertEqual(bad.status_code, 422)

    def test_session_config_rejects_reserved_extra(self) -> None:
        with self.assertRaises(Exception):
            SessionConfig.model_validate(
                {
                    "llm": {
                        "base_url": "http://127.0.0.1:8080/v1",
                        "model": "qwen",
                        "extra": {"messages": []},
                    }
                }
            )

    def test_health_reflects_configured_turn_detector_backend(self) -> None:
        self.vs.turn_detector_backend = "smart-turn-v3.2-cpu"
        r = self.client.get("/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["smartTurn"], "smart-turn-v3.2-cpu")
        self.vs.turn_detector_backend = "silero-vad-timeout"
        r2 = self.client.get("/health")
        self.assertEqual(r2.json()["smartTurn"], "silero-vad-timeout")


if __name__ == "__main__":
    unittest.main()
