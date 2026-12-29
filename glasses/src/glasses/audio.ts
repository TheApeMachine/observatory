/**
 * GlassesMic — routes the G2 microphone into the Observatory voice pipeline.
 *
 * Flow:
 *   Observatory app → relay POST /api/voice/command {action:"arm"}
 *   → this module polls the relay, opens the glasses MIC via
 *     bridge.audioControl(true, AudioInputSource.Glasses)
 *   → PCM frames arrive through onEvenHubEvent (audioEvent.audioPcm)
 *   → chunked base64 POSTs to relay /api/voice/audio
 *   → session end (manual / silence / no-speech / max) → relay runs STT
 *   → transcript surfaces on /api/voice/status → app injects it as voice input.
 *
 * The relay is the single source of truth for session state; this module is
 * a thin capture+relay client so the phone UI, the glasses menu and the
 * Observatory app can all drive the same session.
 *
 * Hardware notes:
 *  - audioControl(true, Glasses) requires the startup page to exist first
 *    (Even SDK FAQ) — the controller starts this module after createPage.
 *  - audioPcm arrives as Uint8Array from the SDK's event parser, but older
 *    hosts may deliver number[] or base64 — toBytes() normalizes all three.
 *  - PCM is assumed 16-bit signed LE mono (sample rate is undocumented in
 *    the SDK; the relay owns GLASSES_VOICE_SR + WAV dumps for verification).
 */

import { AudioInputSource, type EvenAppBridge } from "@evenrealities/even_hub_sdk";

export interface VoiceState {
  active: boolean;
  sessionId: string;
  seconds: number;
  bytes: number;
  /** 0..1 smoothed input level (RMS of the glasses MIC). */
  level: number;
  /** STT engine reported by the relay ("" until known). */
  stt: string;
  /** Latest transcript the relay produced (any session). */
  lastText: string;
  lastTextAt: number;
  lastError: string;
  /** True while the relay is running STT on the finished session. */
  finalizing: boolean;
  relayReachable: boolean;
  error: string;
}

export function idleVoiceState(): VoiceState {
  return {
    active: false,
    sessionId: "",
    seconds: 0,
    bytes: 0,
    level: 0,
    stt: "",
    lastText: "",
    lastTextAt: 0,
    lastError: "",
    finalizing: false,
    relayReachable: false,
    error: "",
  };
}

/** Raw audioEvent shape as delivered through onEvenHubEvent (loose). */
export interface RawAudioEvent {
  audioPcm?: Uint8Array | number[] | string;
  source?: string;
  direction?: number | null;
  speakerRole?: string;
}

const COMMAND_POLL_MS = 450;
const STATUS_POLL_MS = 2000;
const FLUSH_MS = 90;
const FLUSH_MIN_BYTES = 2560; // ~80ms @ 16 kHz mono int16 LE for full-duplex streaming
const VOICE_THRESHOLD = 0.02; // RMS gate for "user is speaking"
const SILENCE_END_MS = 2500; // end session this long after last voice frame
const NO_SPEECH_END_MS = 12_000; // end if nothing but noise this long
const MAX_SESSION_MS = 60_000;

function toBytes(pcm: unknown): Uint8Array {
  if (pcm instanceof Uint8Array) return pcm;
  if (Array.isArray(pcm)) return Uint8Array.from(pcm as number[]);
  if (typeof pcm === "string" && pcm.length > 0) {
    try {
      const bin = atob(pcm);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return new Uint8Array(0);
    }
  }
  return new Uint8Array(0);
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  const CH = 8192; // stay far below the apply() argument limit
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  }
  return btoa(bin);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function rmsLevel(bytes: Uint8Array): number {
  const n = Math.floor(bytes.length / 2);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v =
      bytes[i * 2] | (bytes[i * 2 + 1] << 8); // int16 LE
    const s = v & 0x8000 ? v - 0x10000 : v;
    sum += s * s;
  }
  return Math.min(1, Math.sqrt(sum / n) / 6000);
}

export class GlassesMic {
  private bridge: EvenAppBridge | null = null;
  private relayUrl = "";
  private state: VoiceState = idleVoiceState();
  private onChange: (s: VoiceState) => void = () => {};

  private sessionId = "";
  private startedAt = 0;
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private lastRole = "";
  private lastDir: number | null = null;
  private lastVoiceAt = 0;
  private failStreak = 0;

  private commandTimer: ReturnType<typeof setInterval> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  attach(bridge: EvenAppBridge) {
    this.bridge = bridge;
  }

  setRelayUrl(url: string) {
    this.relayUrl = url.trim().replace(/\/+$/, "");
  }

  subscribe(fn: (s: VoiceState) => void): () => void {
    this.onChange = fn;
    fn({ ...this.state });
    return () => {};
  }

  get active(): boolean {
    return this.state.active;
  }

  get seconds(): number {
    if (!this.state.active) return 0;
    return Math.max(0, (Date.now() - this.startedAt) / 1000);
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.commandTimer = setInterval(() => void this.pollCommand(), COMMAND_POLL_MS);
    this.statusTimer = setInterval(() => void this.pollStatus(), STATUS_POLL_MS);
    this.tickTimer = setInterval(() => {
      if (this.state.active) this.emit();
    }, 1000);
    void this.pollCommand();
    void this.pollStatus();
  }

  stop() {
    this.started = false;
    if (this.commandTimer) clearInterval(this.commandTimer);
    if (this.statusTimer) clearInterval(this.statusTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.vadTimer) clearInterval(this.vadTimer);
    this.commandTimer = null;
    this.statusTimer = null;
    this.flushTimer = null;
    this.tickTimer = null;
    this.vadTimer = null;
    if (this.state.active) {
      // Best-effort teardown; the relay's inactivity guard is the backstop.
      void this.endSession("detach", { flush: false });
    }
  }

  // ------------------------------------------------------------- commands

  private async pollCommand() {
    if (!this.relayUrl) return;
    try {
      const res = await fetch(`${this.relayUrl}/api/voice/command`, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.failStreak = 0;
      const body = (await res.json()) as {
        command?: { action?: string } | null;
      };
      const action = body.command?.action;
      if (action === "arm" && !this.state.active) {
        await this.beginSession();
      } else if (action === "cancel" && this.state.active) {
        await this.endSession("cancel");
      }
      this.setState({ relayReachable: true, error: "" });
    } catch {
      this.noteFailure();
    }
  }

  private async pollStatus() {
    if (!this.relayUrl) return;
    try {
      const res = await fetch(`${this.relayUrl}/api/voice/status`, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.failStreak = 0;
      const body = (await res.json()) as {
        stt?: string;
        finalizing?: boolean;
        last?: { text?: string; at?: number; error?: string } | null;
      };
      const lastText = body.last?.text ?? "";
      const lastTextAt = body.last?.at ?? 0;
      const lastError = body.last?.error ?? "";
      const patch: Partial<VoiceState> = {
        stt: body.stt ?? this.state.stt,
        finalizing: !!body.finalizing,
        relayReachable: true,
      };
      if (lastTextAt !== this.state.lastTextAt) {
        patch.lastText = lastText;
        patch.lastTextAt = lastTextAt;
        patch.lastError = lastError;
      }
      this.setState(patch);
    } catch {
      this.noteFailure();
    }
  }

  private noteFailure() {
    this.failStreak++;
    if (this.failStreak >= 3) {
      this.setState({ relayReachable: false });
    }
  }

  // -------------------------------------------------------------- session

  async beginSession(): Promise<void> {
    if (this.state.active) return;
    if (!this.relayUrl) {
      this.setState({ error: "set the relay URL first (phone UI → DATA SOURCE)" });
      return;
    }
    if (!this.bridge) {
      this.setState({ error: "no Even Hub bridge (preview mode)" });
      return;
    }
    let ok = false;
    try {
      // Even SDK FAQ: the startup page must exist before opening the MIC.
      ok = await this.bridge.audioControl(true, AudioInputSource.Glasses);
    } catch {
      ok = false;
    }
    if (!ok) {
      this.setState({
        error: "glasses MIC unavailable (host refused — simulator has no mic)",
      });
      return;
    }
    this.sessionId = `ovg2-${Date.now().toString(36)}`;
    this.startedAt = Date.now();
    this.lastVoiceAt = 0;
    this.pending = [];
    this.pendingBytes = 0;
    this.setState({
      active: true,
      sessionId: this.sessionId,
      seconds: 0,
      bytes: 0,
      level: 0,
      error: "",
    });
    this.postAudio({ s: this.sessionId, note: "start" });
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => this.flush(false), FLUSH_MS);
    }
    // VAD watchdog: frames normally keep arriving while the MIC is open, but
    // a stalled host must not leave the session hanging until the relay's
    // inactivity guard fires.
    if (!this.vadTimer) {
      this.vadTimer = setInterval(() => this.checkVadEnd(), 500);
    }
    console.log(`[observatory-g2] voice session ${this.sessionId} started`);
  }

  async endSession(reason: string, opts?: { flush?: boolean }): Promise<void> {
    if (!this.state.active) return;
    const flush = opts?.flush !== false;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    const sid = this.sessionId;
    this.setState({ active: false, level: 0, seconds: 0 });
    if (flush) {
      const payload = this.takePending();
      // Awaited: the end packet is what tells the relay to stop buffering
      // and run STT. Fire-and-forget would lose sessions on fast teardown
      // (the relay's inactivity guard is only the backstop).
      await this.postAudio({
        s: sid,
        ...(payload.length > 0 ? { pcm: bytesToB64(payload) } : {}),
        role: this.lastRole,
        dir: this.lastDir,
        end: true,
        reason,
      });
    }
    try {
      await this.bridge?.audioControl(false);
    } catch {
      // best-effort
    }
    console.log(`[observatory-g2] voice session ${sid} ended (${reason})`);
  }

  private takePending(): Uint8Array {
    const out = concatBytes(this.pending);
    this.pending = [];
    this.pendingBytes = 0;
    return out;
  }

  private flush(force: boolean) {
    if (!this.state.active) return;
    if (!force && this.pendingBytes < FLUSH_MIN_BYTES) return;
    if (this.pendingBytes === 0) return;
    const payload = this.takePending();
    this.postAudio({
      s: this.sessionId,
      pcm: bytesToB64(payload),
      role: this.lastRole,
      dir: this.lastDir,
    });
  }

  private postAudio(body: Record<string, unknown>): Promise<void> {
    if (!this.relayUrl) return Promise.resolve();
    const tok =
      typeof localStorage !== "undefined"
        ? (localStorage.getItem("ovg-relay-token") ?? "").trim()
        : "";
    return fetch(`${this.relayUrl}/api/voice/audio`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
      },
      body: JSON.stringify(body),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.failStreak = 0;
        this.setState({ relayReachable: true });
      })
      .catch(() => {
        this.noteFailure();
      })
      .then(() => undefined);
  }

  // ---------------------------------------------------------- audio frames

  handleAudioEvent(raw: RawAudioEvent) {
    if (!this.state.active) return;
    const bytes = toBytes(raw.audioPcm);
    if (bytes.length === 0) return;
    this.pending.push(bytes);
    this.pendingBytes += bytes.length;
    if (typeof raw.speakerRole === "string") this.lastRole = raw.speakerRole;
    if (typeof raw.direction === "number") this.lastDir = raw.direction;

    const level = rmsLevel(bytes);
    if (level > VOICE_THRESHOLD) this.lastVoiceAt = Date.now();

    this.checkVadEnd();
    if (!this.state.active) return; // VAD ended the session on this frame

    this.setState({
      level: this.state.level * 0.6 + level * 0.4,
      bytes: this.state.bytes + bytes.length,
    });
    this.flush(false);
  }

  /**
   * VAD-driven auto-end: silence after speech, nothing but noise for too
   * long, or a hard session cap. Runs from both the frame handler and a
   * 500ms watchdog so a stalled frame stream still terminates the session.
   */
  private checkVadEnd() {
    if (!this.state.active) return;
    const now = Date.now();
    const age = now - this.startedAt;
    if (
      this.lastVoiceAt > 0 &&
      now - this.lastVoiceAt > SILENCE_END_MS &&
      age > 1200
    ) {
      void this.endSession("silence");
      return;
    }
    if (this.lastVoiceAt === 0 && age > NO_SPEECH_END_MS) {
      void this.endSession("no-speech");
      return;
    }
    if (age > MAX_SESSION_MS) {
      void this.endSession("max");
      return;
    }
  }

  private setState(patch: Partial<VoiceState>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof VoiceState)[]) {
      if (this.state[k] !== patch[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit() {
    this.onChange({ ...this.state });
  }
}