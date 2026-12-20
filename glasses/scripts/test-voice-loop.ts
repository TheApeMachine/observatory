/**
 * Headless test of the real GlassesMic plugin code against the live relay:
 * fake Even Hub bridge (audioControl → true), synthetic PCM frames from a
 * `say`-generated utterance, VAD-driven session end, transcript assertion.
 *
 * Run: cd glasses && npx tsx ../<scratch>/test-voice-loop.ts
 * (requires relay/server.mjs running on :3010)
 */
import { readFileSync } from "node:fs";
import { GlassesMic } from "../src/glasses/audio";

const RELAY = "http://localhost:3010";

async function main() {
  const pcm = readFileSync("/tmp/ovg2-test.pcm");
  const mic = new GlassesMic();
  const fakeBridge = {
    audioControl: async (isOpen: boolean, _src?: unknown) => {
      console.log(`[fake-bridge] audioControl(${isOpen})`);
      return true;
    },
  };
  // attach() only stores the bridge; cast through unknown (structural test double)
  mic.attach(fakeBridge as never);
  mic.subscribe((s) => {
    if (s.active || s.error || s.lastText) {
      console.log(
        `[state] active=${s.active} sec=${s.seconds.toFixed(1)} bytes=${s.bytes} lvl=${s.level.toFixed(2)} stt=${s.stt} err=${s.error || "-"} heard="${s.lastText}"`,
      );
    }
  });

  mic.setRelayUrl(RELAY);
  mic.start();

  // Observatory app side: queue the arm command
  await fetch(`${RELAY}/api/voice/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "arm" }),
  });
  console.log("[test] arm queued — waiting for plugin to pick it up…");

  // Wait until the session goes active (command poll is 700ms)
  const t0 = Date.now();
  let relaySid = "";
  while (Date.now() - t0 < 5000) {
    const st = await (await fetch(`${RELAY}/api/voice/status`)).json();
    if (st.active) {
      relaySid = st.id;
      console.log(`[test] relay session active: ${relaySid}`);
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!relaySid) {
    console.log("[test] FAIL — relay never saw an active session");
    process.exit(1);
  }

  // Stream synthetic frames like the SDK event loop would
  const CHUNK = 8192;
  for (let i = 0; i < pcm.length; i += CHUNK) {
    const piece = new Uint8Array(pcm.subarray(i, Math.min(i + CHUNK, pcm.length)));
    mic.handleAudioEvent({ audioPcm: piece, speakerRole: "self", direction: 2 });
    await new Promise((r) => setTimeout(r, 120));
  }
  console.log("[test] frames delivered — waiting for VAD silence-end + STT…");

  // Wait for THIS session's transcript on the relay (stale `last` from
  // earlier test runs must not satisfy the wait).
  const t1 = Date.now();
  let last: Record<string, unknown> | null = null;
  while (Date.now() - t1 < 60_000) {
    const st = (await (await fetch(`${RELAY}/api/voice/status`)).json()) as {
      last?: Record<string, unknown>;
    };
    if (st.last && (st.last as { id?: string }).id === relaySid) {
      last = st.last;
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  mic.stop();

  if (last && (last as { text: string }).text) {
    console.log(`[test] PASS — transcript: "${(last as { text: string }).text}"`);
    console.log(`[test] stt=${(last as { stt?: string }).stt} ms=${(last as { ms?: number }).ms} reason=${(last as { reason?: string }).reason} wav=${(last as { wav?: string }).wav}`);
    process.exit(0);
  } else {
    console.log(`[test] FAIL — no transcript for ${relaySid} within 60s: ${JSON.stringify(last)}`);
    process.exit(1);
  }
}

void main();