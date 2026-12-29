/**
 * Glasses voice-input bridge (Observatory side).
 *
 * Connects the Even Realities G2 microphone to the Observatory voice input:
 *
 *   1. armGlassesVoice()      → relay queues an "arm" command
 *   2. G2 plugin (phone)      → polls the relay, opens the glasses MIC via
 *                               bridge.audioControl(true, Glasses), streams
 *                               PCM chunks back to the relay
 *   3. relay                  → buffers the session, runs STT (whisper.cpp /
 *                               custom cmd / OpenAI-compatible endpoint)
 *   4. waitForGlassesTranscript() → polls relay status, resolves with the
 *                               transcript → injected as normal voice input
 *
 * The relay is glasses/relay/server.mjs (same origin the workspace publisher
 * uses: localStorage "ovg-relay-url", else http://localhost:3010).
 */

const DEFAULT_RELAY = "http://localhost:3010";

export function glassesRelayUrl(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const v = (localStorage.getItem("ovg-relay-url") ?? "").trim();
      if (v) return v;
    }
  } catch {
    // SSR / private mode / non-browser: Node exposes a throwing localStorage
    // getter without --localstorage-file — fall through to the default.
  }
  return DEFAULT_RELAY;
}

export function glassesRelayToken(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return (localStorage.getItem("ovg-relay-token") ?? "").trim();
    }
  } catch {
    // SSR / non-browser
  }
  return "";
}

function relayAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const tok = glassesRelayToken();
  return {
    ...(extra ?? {}),
    ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
  };
}

export interface GlassesVoiceLast {
  id: string;
  text: string;
  at: number;
  ms: number;
  seconds: number;
  stt: string;
  error: string;
  reason?: string;
}

export interface GlassesVoiceStatus {
  active: boolean;
  id: string;
  seconds: number;
  bytes: number;
  level: number;
  stt: string;
  finalizing: boolean;
  last: GlassesVoiceLast | null;
  sampleRate: number;
  dumpDir?: string;
}

async function jfetch(url: string, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGlassesVoiceStatus(): Promise<GlassesVoiceStatus | null> {
  try {
    const res = await jfetch(`${glassesRelayUrl()}/api/voice/status`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as GlassesVoiceStatus;
  } catch {
    return null;
  }
}

/** Queue the "arm" command the G2 plugin polls for. */
export async function armGlassesVoice(): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await jfetch(`${glassesRelayUrl()}/api/voice/command`, {
      method: "POST",
      headers: relayAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ action: "arm" }),
    });
    if (!res.ok) return { ok: false, error: `relay HTTP ${res.status}` };
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: `G2 relay unreachable at ${glassesRelayUrl()} — run glasses/relay/server.mjs`,
    };
  }
}

/** Best-effort cancel of an in-flight glasses session. */
export async function cancelGlassesVoice(): Promise<void> {
  try {
    await jfetch(`${glassesRelayUrl()}/api/voice/command`, {
      method: "POST",
      headers: relayAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ action: "cancel" }),
    });
  } catch {
    // best-effort
  }
}

/**
 * Push a brief status reflection to the Even Realities G2 HUD
 * (VOX / ARCH view, clamped to fit the 576×288 top status bar).
 */
export async function pushGlassesHudStatus(
  tag: "VOX" | "ARCH",
  text: string,
  ttlMs = 6000,
): Promise<boolean> {
  const clean = text.replace(/[^\x20-\x7E]/g, " ").trim().slice(0, 48);
  try {
    const res = await jfetch(`${glassesRelayUrl()}/api/glasses/hud-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag, text: clean, ttlMs }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface WaitForTranscriptOpts {
  /** Only transcripts finalized at/after this timestamp count. */
  since: number;
  timeoutMs?: number;
  onTick?: (status: GlassesVoiceStatus) => void;
}

export interface WaitForTranscriptResult {
  ok: boolean;
  text?: string;
  error?: string;
}

/**
 * Poll the relay until a session finalized after `since` produces a
 * transcript (or an error). Resolves early on empty/no-speech sessions so
 * the UI doesn't hang for the full timeout.
 */
export async function waitForGlassesTranscript(
  opts: WaitForTranscriptOpts,
): Promise<WaitForTranscriptResult> {
  const timeoutMs = opts.timeoutMs ?? 40_000;
  const t0 = Date.now();
  let sawSession = false;
  while (Date.now() - t0 < timeoutMs) {
    const s = await fetchGlassesVoiceStatus();
    if (s) {
      opts.onTick?.(s);
      if (s.active) sawSession = true;
      const last = s.last;
      if (last && last.at >= opts.since) {
        if (last.text) return { ok: true, text: last.text };
        if (last.error) return { ok: false, error: last.error };
      }
      // Session gone, STT done, nothing usable → don't wait out the timeout.
      if (!s.active && !s.finalizing && sawSession && Date.now() - t0 > 3000) {
        return { ok: false, error: "no speech captured" };
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return { ok: false, error: "timed out waiting for the glasses transcript" };
}