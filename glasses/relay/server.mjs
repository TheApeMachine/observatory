/**
 * Observatory → G2 relay server.
 *
 * Zero-dependency Node HTTP server that sits between the Observatory web app
 * (browser, pushes workspace snapshots) and the G2 plugin / dashboard widget
 * (fetches snapshots). Run it next to the Observatory dev server:
 *
 *   node relay/server.mjs            # port 3010 (GLASSES_RELAY_PORT to change)
 *
 * Endpoints (all CORS-open so the phone WebView and the native widget
 * fetch layer can reach it):
 *   POST /api/glasses/push    <- snapshot JSON from the Observatory app
 *   GET  /api/glasses/state   -> last snapshot (503 until the first push)
 *   GET  /api/glasses/widget  -> display-ready strings for the G2 widget
 *   GET  /                    -> health blurb
 *
 * Voice bridge (glasses MIC → Observatory voice input):
 *   POST /api/voice/command   <- {action:"arm"|"cancel"} from the app
 *   GET  /api/voice/command   -> pending command, consumed (one-shot) by plugin
 *   POST /api/voice/audio     <- {s, pcm(base64 int16 LE), role, dir, end, reason, note}
 *   GET  /api/voice/status    -> {active, seconds, bytes, level, stt, finalizing, last}
 *
 * STT engine resolution (first hit wins):
 *   GLASSES_STT_CMD      custom shell command; $FILE → wav path (or appended)
 *   whisper.cpp          GLASSES_WHISPER_BIN or PATH (whisper-cli/whisper-cpp/main)
 *                        + GLASSES_WHISPER_MODEL or auto-discovered ggml-*.bin
 *   GLASSES_STT_URL      OpenAI-compatible /audio/transcriptions endpoint
 *                        (+ GLASSES_STT_MODEL, GLASSES_STT_API_KEY)
 *   none                 audio is still dumped to relay/voice-dump/*.wav
 *
 * PCM assumptions: 16-bit signed little-endian mono. Sample rate is NOT
 * documented by the Even SDK — set GLASSES_VOICE_SR if transcripts sound
 * chipmunked/demonic (default 16000). Every finalized session is dumped as
 * WAV so you can verify rate/quality directly.
 *
 * For on-device testing the Observatory machine's LAN origin must also be
 * added to glasses/app.json network.whitelist (plugin WebView fetches are
 * whitelist-gated; widget fetches go through the native layer).
 */

import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.GLASSES_RELAY_PORT ?? 3010);
const MAX_BODY = 256 * 1024;
const VOICE_MAX_BODY = 4 * 1024 * 1024;
const VOICE_SR = Number(process.env.GLASSES_VOICE_SR ?? 16000);
const VOICE_SESSION_TIMEOUT_MS = 45_000; // no chunks for this long → finalize
const VOICE_KEEP_DUMPS = 20;
const RELAY_DIR = dirname(fileURLToPath(import.meta.url));
const DUMP_DIR =
  process.env.GLASSES_VOICE_DUMP_DIR ?? join(RELAY_DIR, "voice-dump");
const DISK_STATE_PATH = join(RELAY_DIR, "..", "..", ".observatory", "state.json");

function loadFallbackSnapshotFromDisk() {
  try {
    if (!existsSync(DISK_STATE_PATH)) return null;
    const raw = JSON.parse(readFileSync(DISK_STATE_PATH, "utf8"));
    const nodes = Array.isArray(raw?.nodes) ? raw.nodes : [];
    const edges = Array.isArray(raw?.edges) ? raw.edges : [];
    const tasks = Array.isArray(raw?.tasks) ? raw.tasks : [];
    const incidents = Array.isArray(raw?.incidents) ? raw.incidents : [];
    const intel = Array.isArray(raw?.intel) ? raw.intel : [];
    if (nodes.length === 0) return null;
    const statusMap = {
      idle: "idle",
      streaming: "busy",
      thinking: "busy",
      acting: "busy",
      warning: "warn",
      error: "crit",
      offline: "off",
    };
    return {
      nodes: nodes.map((n) => ({
        id: n.id,
        label: n.label ?? n.id,
        tag: String(n.specialKind ?? n.componentId ?? "NODE").slice(0, 6).toUpperCase(),
        category: n.category ?? "",
        grid: Array.isArray(n.grid) ? n.grid : [0, 0],
        status: statusMap[n.runtimeState?.status ?? "idle"] ?? "idle",
        load: 0.25,
        metrics: [
          { label: "ST", value: String(n.runtimeState?.status ?? "idle").toUpperCase().slice(0, 10) },
          { label: "EVT", value: String(n.runtimeState?.lastEvent ?? "").slice(0, 16) },
        ],
        protocols: [],
        lastEvent: n.runtimeState?.lastEvent ?? "",
      })),
      edges: edges.map((e) => ({
        id: e.id,
        from: e.fromNode ?? "",
        to: e.toNode ?? "",
        protocol: e.protocol ?? "",
        activity: 0.25,
      })),
      tasks: tasks.slice(0, 8).map((t) => ({
        id: t.id,
        title: t.title ?? t.id,
        status: t.status === "running" ? "running" : t.status === "completed" ? "done" : "queued",
        agent: t.assignedAgentLabel ?? "",
      })),
      incidents: incidents
        .filter((i) => i.status !== "resolved")
        .slice(0, 4)
        .map((i) => ({
          id: i.id,
          severity: i.severity === "error" ? "crit" : "warn",
          title: i.title ?? i.message ?? "Incident",
          node: i.nodeLabel ?? "",
        })),
      headlines: intel.slice(0, 6).map((h, idx) => ({
        id: h.id ?? `hl-${idx}`,
        title: h.title ?? "",
        source: h.source ?? "",
        category: h.category ?? "",
      })),
      runtime: {
        running: Boolean(raw?.runtimeRunning ?? true),
        governance: String(raw?.governanceMode ?? "autonomous"),
        tokensPerSec: 0,
        maxLatencyMs: 0,
      },
      pushedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

/** Last pushed snapshot (null until the first push). */
let snapshot = null;
let pushedAt = 0;
/** Brief VOX / ARCH status reflection pushed to the 576×288 G2 HUD. */
let hudStatus = null;
/** One-shot command queue from glasses/phone → Observatory web app. */
let osCommand = null;
/** Live SSE subscribers for low-latency G2 PCM streaming -> moshi_mlx router. */
const voiceStreamClients = new Set();

function broadcastVoiceStream(event) {
  if (voiceStreamClients.size === 0) return;
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of voiceStreamClients) {
    try {
      res.write(line);
    } catch {
      voiceStreamClients.delete(res);
    }
  }
}

const LAN_OR_LOCAL_ORIGIN_RE =
  /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/i;

export function isAllowedRelayOrigin(originHeader) {
  const origin = String(originHeader ?? "").trim();
  if (!origin || origin === "null" || origin.startsWith("capacitor://") || origin.startsWith("file://")) {
    return true;
  }
  if (LAN_OR_LOCAL_ORIGIN_RE.test(origin)) return true;
  const extra = String(process.env.GLASSES_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(origin.toLowerCase());
}

function buildCorsHeaders(req) {
  const rawOrigin = String(req?.headers?.origin ?? "").trim();
  const allowOrigin =
    rawOrigin && isAllowedRelayOrigin(rawOrigin)
      ? rawOrigin
      : "http://127.0.0.1:3000";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

function send(res, code, body, type = "application/json", req = null) {
  const payload =
    typeof body === "string" ? body : JSON.stringify(body);
  const corsHeaders = buildCorsHeaders(req ?? res._req);
  res.writeHead(code, {
    ...corsHeaders,
    "Content-Type": `${type}; charset=utf-8`,
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error("payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function statusWord(nodes) {
  const order = ["off", "idle", "busy", "warn", "crit"];
  let worst = "off";
  for (const n of nodes ?? []) {
    if (order.indexOf(n.status) > order.indexOf(worst)) worst = n.status;
  }
  if ((snapshot?.incidents ?? []).length > 0) return "ALERT";
  return worst.toUpperCase();
}

function activeHudStatus() {
  if (!hudStatus) return null;
  if (hudStatus.expiresAt && Date.now() > hudStatus.expiresAt) {
    hudStatus = null;
    return null;
  }
  return hudStatus;
}

function widgetPayload() {
  const ws = snapshot;
  const hud = activeHudStatus();
  if (!ws) {
    return {
      title: "OBSERVATORY",
      summary: hud ? `${hud.tag}: ${hud.text.slice(0, 28)}` : "waiting for app",
      detail: "open Observatory to link",
      hudStatus: hud,
    };
  }
  const nodes = ws.nodes ?? [];
  const running = (ws.tasks ?? []).filter((t) => t.status === "running").length;
  const incidents = ws.incidents ?? [];
  const latestHeadline = ws.headlines?.[0]?.title
    ? String(ws.headlines[0].title).slice(0, 42)
    : "";
  const governance = ws.runtime?.governance
    ? String(ws.runtime.governance).toUpperCase()
    : "AUTONOMOUS";
  const detail = hud
    ? `${hud.tag} / ${hud.text.slice(0, 40)}`
    : incidents.length > 0
      ? `${statusWord(nodes)} / ${incidents.length} ALERT${incidents.length === 1 ? "" : "S"}`
      : latestHeadline || `${statusWord(nodes)} / ${governance}`;
  return {
    title: "OBSERVATORY",
    summary: `${nodes.length}N ${running}R · ${governance}`,
    detail,
    headline: latestHeadline,
    governance,
    hudStatus: hud,
    ageSec: pushedAt > 0 ? Math.max(0, Math.round((Date.now() - pushedAt) / 1000)) : null,
  };
}

// ------------------------------------------------------------- voice bridge

/**
 * voice.command — one-shot command for the plugin (consumed on GET).
 * voice.session — single active recording session (one glasses, one slot).
 * voice.finalizing — set while STT runs for a just-ended session.
 * voice.last — last finalized session result (transcript lives here).
 */
const voice = {
  command: null,
  session: null,
  finalizing: null,
  last: null,
};

function which(bin) {
  try {
    const out = spawnSync("/usr/bin/which", [bin], {
      encoding: "utf8",
      timeout: 3000,
    });
    const p = (out.stdout ?? "").trim();
    return out.status === 0 && p ? p : null;
  } catch {
    return null;
  }
}

const MODEL_PREFER = [
  "ggml-small.en.bin",
  "ggml-base.en.bin",
  "ggml-medium.en.bin",
  "ggml-small.bin",
  "ggml-base.bin",
  "ggml-tiny.en.bin",
];

function findWhisperModel() {
  if (process.env.GLASSES_WHISPER_MODEL) return process.env.GLASSES_WHISPER_MODEL;
  const dirs = [
    join(homedir(), "models"),
    join(homedir(), ".cache", "whisper-cpp"),
    join(RELAY_DIR, "models"),
  ];
  for (const d of dirs) {
    let files;
    try {
      files = readdirSync(d).filter(
        (f) => f.startsWith("ggml-") && f.endsWith(".bin"),
      );
    } catch {
      continue;
    }
    for (const p of MODEL_PREFER) {
      if (files.includes(p)) return join(d, p);
    }
    if (files.length > 0) return join(d, files.sort()[0]);
  }
  return null;
}

/** Resolve the STT engine. Cheap; called on finalize + status requests. */
function sttConfig() {
  if (process.env.GLASSES_STT_CMD) {
    return { kind: "cmd", cmd: process.env.GLASSES_STT_CMD };
  }
  const binCandidates = [
    process.env.GLASSES_WHISPER_BIN,
    "whisper-cli",
    "whisper-cpp",
    "main",
  ].filter(Boolean);
  for (const c of binCandidates) {
    const bin = c.includes("/") && existsSync(c) ? c : which(c);
    if (bin) {
      const model = findWhisperModel();
      return { kind: "whispercpp", bin, model };
    }
  }
  if (process.env.GLASSES_STT_URL) {
    return {
      kind: "http",
      url: process.env.GLASSES_STT_URL,
      model: process.env.GLASSES_STT_MODEL ?? "whisper-1",
      key: process.env.GLASSES_STT_API_KEY ?? "",
    };
  }
  return { kind: "off" };
}

function describeStt(cfg = sttConfig()) {
  switch (cfg.kind) {
    case "cmd":
      return "custom-cmd";
    case "whispercpp":
      return cfg.model
        ? `whisper.cpp · ${basename(cfg.model)}`
        : "whisper.cpp (NO MODEL — set GLASSES_WHISPER_MODEL)";
    case "http":
      return `http · ${cfg.model}`;
    default:
      return "off (no STT engine found — audio dumped only)";
  }
}

function chunkRmsLevel(buf) {
  // 16-bit LE samples → normalized RMS (0..1), tuned for voice headroom.
  const n = Math.floor(buf.length / 2);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = buf.readInt16LE(i * 2);
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / n) / 6000);
}

function writeWav(path, pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  writeFileSync(path, Buffer.concat([header, pcm]));
}

function cleanupDumps() {
  try {
    const files = readdirSync(DUMP_DIR)
      .filter((f) => f.endsWith(".wav"))
      .sort();
    while (files.length > VOICE_KEEP_DUMPS) {
      unlinkSync(join(DUMP_DIR, files.shift()));
    }
  } catch {
    // best-effort
  }
}

function ensureVoiceSession(id) {
  if (voice.session && voice.session.id === id) return voice.session;
  if (voice.session) void finalizeVoiceSession("replaced");
  voice.session = {
    id,
    chunks: [],
    bytes: 0,
    level: 0,
    startedAt: Date.now(),
    lastChunkAt: Date.now(),
    lastRole: "",
    lastDir: null,
  };
  console.log(`[observatory-g2 voice] session ${id} opened`);
  return voice.session;
}

async function transcribeWav(wavPath, cfg) {
  if (cfg.kind === "cmd") {
    const quoted = JSON.stringify(wavPath);
    const cmdStr = cfg.cmd.includes("$FILE")
      ? cfg.cmd.replaceAll("$FILE", quoted)
      : `${cfg.cmd} ${quoted}`;
    const out = spawnSync("/bin/bash", ["-c", cmdStr], {
      encoding: "utf8",
      timeout: 300_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (out.status !== 0) {
      throw new Error(`STT cmd exit ${out.status}: ${(out.stderr || "").slice(0, 200)}`);
    }
    return out.stdout ?? "";
  }
  if (cfg.kind === "whispercpp") {
    if (!cfg.model) throw new Error("whisper.cpp model not found (GLASSES_WHISPER_MODEL)");
    const out = spawnSync(
      cfg.bin,
      ["-m", cfg.model, "-f", wavPath, "-nt", "-np"],
      { encoding: "utf8", timeout: 300_000, maxBuffer: 8 * 1024 * 1024 },
    );
    if (out.status !== 0) {
      throw new Error(`whisper exit ${out.status}: ${(out.stderr || "").slice(0, 200)}`);
    }
    return out.stdout ?? "";
  }
  if (cfg.kind === "http") {
    const base = cfg.url.trim().replace(/\/+$/, "");
    const url = base.endsWith("/audio/transcriptions")
      ? base
      : base.endsWith("/v1")
        ? `${base}/audio/transcriptions`
        : `${base}/v1/audio/transcriptions`;
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(readFileSync(wavPath))], { type: "audio/wav" }),
      "voice.wav",
    );
    form.append("model", cfg.model);
    form.append("language", "en");
    const headers = cfg.key ? { Authorization: "Bearer " + cfg.key } : {};
    const res = await fetch(url, { method: "POST", headers, body: form });
    if (!res.ok) throw new Error(`STT HTTP ${res.status}`);
    const j = await res.json();
    return typeof j?.text === "string" ? j.text : "";
  }
  return "";
}

async function finalizeVoiceSession(reason) {
  const s = voice.session;
  if (!s) return;
  voice.session = null;
  const pcm = Buffer.concat(s.chunks);
  const seconds = Math.round(((Date.now() - s.startedAt) / 1000) * 10) / 10;
  const result = {
    id: s.id,
    reason: reason ?? "end",
    bytes: pcm.length,
    seconds,
    at: Date.now(),
    stt: "",
    ms: 0,
    text: "",
    error: "",
    wav: "",
  };
  voice.finalizing = { id: s.id, startedAt: Date.now() };

  if (pcm.length === 0) {
    result.error = "no audio received";
    voice.finalizing = null;
    voice.last = result;
    console.log(`[observatory-g2 voice] ${s.id}: ${result.error}`);
    return;
  }

  try {
    mkdirSync(DUMP_DIR, { recursive: true });
    result.wav = join(DUMP_DIR, `${s.id}.wav`);
    writeWav(result.wav, pcm, VOICE_SR);
    cleanupDumps();
  } catch (err) {
    result.error = `dump failed: ${err instanceof Error ? err.message : String(err)}`;
  }

  const cfg = sttConfig();
  result.stt = describeStt(cfg);
  if (!result.error && cfg.kind !== "off") {
    const t0 = Date.now();
    try {
      const text = await transcribeWav(result.wav, cfg);
      result.ms = Date.now() - t0;
      result.text = (text ?? "").replace(/\s+/g, " ").trim();
      if (!result.text) result.error = "empty transcript";
    } catch (err) {
      result.ms = Date.now() - t0;
      result.error = err instanceof Error ? err.message : String(err);
    }
  }
  voice.finalizing = null;
  voice.last = result;
  console.log(
    `[observatory-g2 voice] ${s.id}: ${result.seconds}s → "${result.text}" ` +
      `(${result.ms}ms · ${result.stt})${result.error ? ` · ERR ${result.error}` : ""}`,
  );
}

// Stale-session guard: a session whose plugin vanished must not block forever.
setInterval(() => {
  const s = voice.session;
  if (s && Date.now() - s.lastChunkAt > VOICE_SESSION_TIMEOUT_MS) {
    void finalizeVoiceSession("timeout");
  }
}, 5000);

function voiceStatusPayload() {
  const s = voice.session;
  return {
    active: !!s,
    id: s?.id ?? voice.last?.id ?? "",
    seconds: s
      ? Math.round(((Date.now() - s.startedAt) / 1000) * 10) / 10
      : (voice.last?.seconds ?? 0),
    bytes: s?.bytes ?? voice.last?.bytes ?? 0,
    level: s?.level ?? 0,
    stt: describeStt(),
    finalizing: !!voice.finalizing,
    last: voice.last,
    sampleRate: VOICE_SR,
    dumpDir: DUMP_DIR,
  };
}

// ------------------------------------------------------------------- server

const MUTATING_PATHS = new Set([
  "/api/glasses/command",
  "/api/voice/command",
  "/api/glasses/push",
  "/api/glasses/hud-status",
  "/api/voice/audio",
]);

function isGlassesTokenAuthorized(req) {
  const requiredToken = (process.env.OBSERVATORY_GLASSES_TOKEN ?? "").trim();
  if (!requiredToken) return true;
  const auth = String(req.headers.authorization ?? "").trim();
  const queryTok = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("token") ?? "";
  return auth === `Bearer ${requiredToken}` || queryTok === requiredToken;
}

const server = createServer(async (req, res) => {
  res._req = req;
  const url = (req.url ?? "/").split("?")[0];
  const rawOrigin = String(req.headers.origin ?? "").trim();

  if (rawOrigin && !isAllowedRelayOrigin(rawOrigin)) {
    if (req.method === "OPTIONS" || (req.method === "POST" && MUTATING_PATHS.has(url))) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Forbidden origin" }));
      return;
    }
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, buildCorsHeaders(req));
    res.end();
    return;
  }

  if (req.method === "GET" && url === "/api/glasses/state") {
    if (!snapshot) {
      snapshot = loadFallbackSnapshotFromDisk();
    }
    if (!snapshot) {
      send(res, 503, { error: "no snapshot yet — start the Observatory app" });
      return;
    }
    const hud = activeHudStatus();
    send(res, 200, hud ? { ...snapshot, hudStatus: hud } : snapshot);
    return;
  }

  if (req.method === "POST" && url === "/api/glasses/hud-status") {
    try {
      const body = await readBody(req, 16 * 1024);
      const parsed = JSON.parse(body.toString("utf8") || "{}");
      const tag = parsed?.tag === "ARCH" ? "ARCH" : "VOX";
      const text = String(parsed?.text ?? "").replace(/[^\x20-\x7E]/g, " ").trim().slice(0, 48);
      const ttlMs = Math.max(1000, Math.min(30_000, Number(parsed?.ttlMs ?? 6000)));
      if (!text) {
        hudStatus = null;
      } else {
        hudStatus = { tag, text, at: Date.now(), expiresAt: Date.now() + ttlMs };
        if (snapshot) snapshot = { ...snapshot, hudStatus };
      }
      send(res, 200, { ok: true, hudStatus });
    } catch (err) {
      send(res, 400, {
        error: err instanceof Error ? err.message : "invalid JSON",
      });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/glasses/widget") {
    send(res, 200, widgetPayload());
    return;
  }

  // ---- glasses → Observatory OS command queue ----

  if (req.method === "POST" && url === "/api/glasses/command") {
    if (!isGlassesTokenAuthorized(req)) {
      send(res, 401, { error: "Unauthorized: invalid OBSERVATORY_GLASSES_TOKEN" });
      return;
    }
    try {
      const body = await readBody(req, 32 * 1024);
      const parsed = JSON.parse(body.toString("utf8") || "{}");
      const action = parsed?.action;
      const allowedActions = [
        "run_directive",
        "poll_all",
        "focus_node",
        "fire_node",
        "approve_pending",
        "reject_pending",
        "cam_slot",
        "toggle_sky_view",
      ];
      if (!allowedActions.includes(action)) {
        send(res, 400, {
          error: `action must be one of: ${allowedActions.map((a) => `'${a}'`).join(", ")}`,
        });
        return;
      }
      let slot;
      if (parsed.slot !== undefined) {
        const n = Number(parsed.slot);
        if (!Number.isFinite(n) || n < 1 || n > 4) {
          send(res, 400, { error: "slot must be a number between 1 and 4" });
          return;
        }
        slot = Math.round(n);
      } else if (action === "cam_slot") {
        send(res, 400, { error: "cam_slot requires a numeric slot (1-4)" });
        return;
      }
      osCommand = {
        action,
        text: typeof parsed.text === "string" ? parsed.text.slice(0, 600) : undefined,
        nodeId: typeof parsed.nodeId === "string" ? parsed.nodeId.slice(0, 128) : undefined,
        id: typeof parsed.id === "string" ? parsed.id.slice(0, 256) : undefined,
        slot,
        at: Date.now(),
      };
      console.log(`[observatory-g2] OS command queued: ${action}`);
      send(res, 200, { ok: true, command: osCommand });
    } catch (err) {
      send(res, 400, {
        error: err instanceof Error ? err.message : "invalid JSON",
      });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/glasses/command") {
    const command = osCommand;
    osCommand = null;
    send(res, 200, { command });
    return;
  }

  if (req.method === "POST" && url === "/api/glasses/push") {
    try {
      const body = await readBody(req, MAX_BODY);
      const parsed = JSON.parse(body.toString("utf8"));
      if (!parsed || !Array.isArray(parsed.nodes)) {
        send(res, 400, { error: "snapshot must contain nodes[]" });
        return;
      }
      snapshot = parsed;
      pushedAt = Date.now();
      send(res, 200, { ok: true, nodes: parsed.nodes.length });
    } catch (err) {
      send(res, 400, {
        error: err instanceof Error ? err.message : "invalid JSON",
      });
    }
    return;
  }

  // ---- voice bridge ----

  if (req.method === "POST" && url === "/api/voice/command") {
    if (!isGlassesTokenAuthorized(req)) {
      send(res, 401, { error: "Unauthorized: invalid OBSERVATORY_GLASSES_TOKEN" });
      return;
    }
    try {
      const body = await readBody(req, 16 * 1024);
      const parsed = JSON.parse(body.toString("utf8") || "{}");
      const action = parsed?.action;
      if (action !== "arm" && action !== "cancel") {
        send(res, 400, { error: "action must be 'arm' or 'cancel'" });
        return;
      }
      voice.command = { action, at: Date.now() };
      console.log(`[observatory-g2 voice] command queued: ${action}`);
      send(res, 200, { ok: true, command: voice.command });
    } catch (err) {
      send(res, 400, {
        error: err instanceof Error ? err.message : "invalid JSON",
      });
    }
    return;
  }

  if (req.method === "GET" && url === "/api/voice/command") {
    const command = voice.command;
    voice.command = null; // one-shot consumption by the plugin
    send(res, 200, { command });
    return;
  }

  if (req.method === "GET" && url === "/api/voice/status") {
    send(res, 200, voiceStatusPayload());
    return;
  }

  if (req.method === "GET" && url === "/api/voice/stream") {
    res.writeHead(200, {
      ...buildCorsHeaders(req),
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    });
    res.write(`data: ${JSON.stringify({ type: "ready", sampleRate: VOICE_SR, active: !!voice.session })}\n\n`);
    voiceStreamClients.add(res);
    const keepalive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepalive);
        voiceStreamClients.delete(res);
      }
    }, 15_000);
    req.on("close", () => {
      clearInterval(keepalive);
      voiceStreamClients.delete(res);
    });
    return;
  }

  if (req.method === "POST" && url === "/api/voice/audio") {
    if (!isGlassesTokenAuthorized(req)) {
      send(res, 401, { error: "Unauthorized: invalid OBSERVATORY_GLASSES_TOKEN" });
      return;
    }
    let parsed;
    try {
      const body = await readBody(req, VOICE_MAX_BODY);
      parsed = JSON.parse(body.toString("utf8") || "{}");
    } catch (err) {
      send(res, 400, {
        error: err instanceof Error ? err.message : "invalid JSON",
      });
      return;
    }
    const id = typeof parsed?.s === "string" ? parsed.s.slice(0, 64) : "";
    if (!id) {
      send(res, 400, { error: "missing session id 's'" });
      return;
    }
    const sess = ensureVoiceSession(id);
    if (typeof parsed.pcm === "string" && parsed.pcm.length > 0) {
      const buf = Buffer.from(parsed.pcm, "base64");
      sess.chunks.push(buf);
      sess.bytes += buf.length;
      sess.lastChunkAt = Date.now();
      sess.level = sess.level * 0.5 + chunkRmsLevel(buf) * 0.5;
      if (typeof parsed.role === "string") sess.lastRole = parsed.role;
      if (typeof parsed.dir === "number") sess.lastDir = parsed.dir;
      // Forward live PCM frame immediately to SolidJS voiceBridge -> moshi_mlx
      broadcastVoiceStream({
        type: "pcm",
        s: id,
        pcm: parsed.pcm,
        sampleRate: VOICE_SR,
        level: sess.level,
        role: sess.lastRole,
        dir: sess.lastDir,
      });
    } else if (parsed.note === "start") {
      broadcastVoiceStream({
        type: "start",
        s: id,
        sampleRate: VOICE_SR,
      });
    }
    if (parsed.end === true) {
      broadcastVoiceStream({
        type: "end",
        s: id,
        reason: parsed.reason ?? "end",
      });
      // Respond first; STT may take seconds — the app polls /api/voice/status.
      send(res, 200, { ok: true, finalizing: true, reason: parsed.reason ?? "end" });
      void finalizeVoiceSession(parsed.reason ?? "end");
      return;
    }
    send(res, 200, {
      ok: true,
      active: !!voice.session,
      bytes: sess.bytes,
    });
    return;
  }

  if (req.method === "GET" && (url === "/" || url === "/health")) {
    send(
      res,
      200,
      `observatory-g2 relay · snapshot: ${snapshot ? `${snapshot.nodes?.length ?? 0} nodes, ${Math.round((Date.now() - pushedAt) / 1000)}s ago` : "none yet"} · voice stt: ${describeStt()}`,
      "text/plain",
    );
    return;
  }

  send(res, 404, { error: "not found" });
});

server.listen(PORT, () => {
  console.log(`[observatory-g2 relay] listening on http://localhost:${PORT}`);
  console.log(
    `[observatory-g2 relay] push from app → POST /api/glasses/push · plugin polls GET /api/glasses/state`,
  );
  console.log(`[observatory-g2 relay] voice: PCM ${VOICE_SR} Hz int16 mono · STT: ${describeStt()}`);
  console.log(`[observatory-g2 relay] voice dumps → ${DUMP_DIR}`);
});