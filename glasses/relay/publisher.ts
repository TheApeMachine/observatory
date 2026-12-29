/**
 * Observatory-side publisher: pushes workspace snapshots to the G2 relay.
 *
 * Import from the main app (one line in the root route):
 *
 *   import { startGlassesPublisher } from "../../glasses/relay/publisher";
 *   onMount(() =>
 *     startGlassesPublisher(() => ({
 *       nodes: nodes(),
 *       edges: edges(),
 *       tasks: tasks(),
 *       incidents: incidents(),
 *     })),
 *   );
 *
 * The getter is sampled on signal changes but POSTs are throttled to 2 s.
 * Relay unreachable → silent no-op (the app never depends on the relay).
 */

export interface PublisherNode {
  id: string;
  label?: string;
  category?: string;
  grid?: [number, number];
  componentId?: string;
  specialKind?: string;
  config?: {
    url?: string;
    extractPath?: string;
    dedupeKey?: string;
    announceMode?: string;
    webhookUrl?: string;
    webhookMethod?: string;
    intervalSec?: number;
    matchExpr?: string;
    model?: string;
  };
  runtimeState?: {
    status?: string;
    lastEvent?: string;
    /** Unknown on purpose: named interfaces lack the index signature a
     *  Record<string, …> target requires; nodeLoad casts defensively. */
    metrics?: unknown;
  };
}

export interface PublisherEdge {
  id: string;
  fromNode?: string;
  toNode?: string;
  protocol?: string;
}

export interface PublisherTask {
  id: string;
  title?: string;
  status?: string;
  assignedAgentLabel?: string;
}

export interface PublisherIncident {
  id: string;
  severity?: string;
  message?: string;
  title?: string;
  fingerprint?: string;
  nodeLabel?: string;
}

export interface PublisherIntelItem {
  id: string;
  title?: string;
  source?: string;
  category?: string;
}

export interface PublisherHudStatus {
  tag: "VOX" | "ARCH";
  text: string;
  at: number;
  expiresAt?: number;
}

export interface PublisherPendingApproval {
  id: string;
  sourceKind: "approval-gate" | "ghost-proposal";
  title: string;
  summary: string;
  nodeLabel?: string;
}

export interface PublisherInput {
  nodes: PublisherNode[];
  edges: PublisherEdge[];
  tasks: PublisherTask[];
  incidents: PublisherIncident[];
  intel?: PublisherIntelItem[];
  edgeCounts?: Record<string, number>;
  pendingApproval?: PublisherPendingApproval | null;
  voxCaption?: { user?: string; reply?: string; level?: number } | null;
  forecastGlint?: string | null;
  nodeItemCounts?: Record<string, number>;
  governance?: string;
  hudStatus?: PublisherHudStatus | null;
}

const TASK_STATUS: Record<string, string> = {
  queued: "queued",
  running: "running",
  completed: "done",
  failed: "failed",
  paused: "queued",
};

const NODE_STATUS: Record<string, string> = {
  idle: "idle",
  running: "busy",
  streaming: "busy",
  thinking: "busy",
  retrieving: "busy",
  tool_calling: "busy",
  mutating_graph: "busy",
  busy: "busy",
  working: "busy",
  awaiting_approval: "warn",
  warn: "warn",
  warning: "warn",
  error: "crit",
  crit: "crit",
  failed: "crit",
  off: "off",
  stopped: "off",
};

const SPECIAL_TAGS: Record<string, string> = {
  "http-source": "HTTP",
  "data-transform": "XFRM",
  "llm-transform": "AI",
  "condition-router": "IF",
  "data-store": "DB",
  "intel-reader-display": "DISP",
  "audio-output": "AUD",
  "http-sink": "HOOK",
  "cron-trigger": "CRON",
  "world-globe": "GLB",
  "local-llm-provider": "LLM",
  "os-architect": "ARCH",
  "adsb-aviation-stream": "ADSB",
  "ais-marine-stream": "AIS",
  "local-agent-bridge": "MCP",
};

function nodeTag(n: PublisherNode): string {
  if (n.specialKind && SPECIAL_TAGS[n.specialKind]) {
    return SPECIAL_TAGS[n.specialKind];
  }
  const base = n.specialKind ?? n.componentId ?? n.id;
  return base.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "NODE";
}

function nodeLoad(n: PublisherNode): number {
  const m = (n.runtimeState?.metrics ?? {}) as Record<string, unknown>;
  if (typeof m.tokensPerSec === "number" && m.tokensPerSec > 0) {
    return Math.min(1, m.tokensPerSec / 80);
  }
  if (typeof m.throughput === "number" && m.throughput > 0) {
    return Math.min(1, m.throughput / 40);
  }
  if (typeof m.entityCount === "number" && m.entityCount > 0) {
    return Math.min(1, m.entityCount / 30);
  }
  if (typeof m.latencyMs === "number" && m.latencyMs > 0) {
    return Math.min(1, m.latencyMs / 2000);
  }
  const mapped = NODE_STATUS[n.runtimeState?.status ?? "idle"] ?? "idle";
  if (mapped === "busy") return 0.65;
  if (mapped === "crit") return 0.9;
  if (mapped === "warn") return 0.5;
  return 0.2;
}

function shortStatus(raw?: string): string {
  return (raw ?? "idle").toUpperCase().slice(0, 10);
}

function nodeMetrics(
  n: PublisherNode,
  itemCount?: number,
): Array<{ label: string; value: string }> {
  const m = (n.runtimeState?.metrics ?? {}) as Record<string, unknown>;
  const second =
    typeof itemCount === "number" && itemCount >= 0
      ? { label: "RECS", value: String(itemCount) }
      : { label: "ST", value: shortStatus(n.runtimeState?.status) };
  if (n.specialKind === "http-source" && n.config?.url) {
    try {
      const host = new URL(n.config.url).hostname.replace(/^www\./, "");
      return [{ label: "HOST", value: host.slice(0, 18) }, second];
    } catch {
      // Fall through to default metrics
    }
  }
  if (n.specialKind === "data-transform" && n.config?.extractPath) {
    return [{ label: "PATH", value: n.config.extractPath.slice(0, 16) }, second];
  }
  if (n.specialKind === "data-store") {
    return [
      { label: "KEY", value: (n.config?.dedupeKey ?? "title").slice(0, 12) },
      second,
    ];
  }
  if (n.specialKind === "audio-output") {
    return [
      { label: "MODE", value: (n.config?.announceMode ?? "new-only").toUpperCase().slice(0, 10) },
      { label: "ST", value: shortStatus(n.runtimeState?.status) },
    ];
  }
  if (n.specialKind === "llm-transform") {
    return [
      { label: "MOD", value: (n.config?.model ?? "PRIMARY").split("/").pop()?.slice(0, 12) ?? "AI" },
      second,
    ];
  }
  if (n.specialKind === "condition-router") {
    return [{ label: "RULE", value: (n.config?.matchExpr || "ALL").slice(0, 14) }, second];
  }
  if (n.specialKind === "cron-trigger") {
    return [
      { label: "EVERY", value: `${Math.max(10, n.config?.intervalSec ?? 60)}S` },
      { label: "ST", value: shortStatus(n.runtimeState?.status) },
    ];
  }
  if (n.specialKind === "http-sink") {
    const sent = typeof m.sentCount === "number" ? m.sentCount : 0;
    const errs = typeof m.deliveryErrors === "number" ? m.deliveryErrors : 0;
    let host = "UNSET";
    if (n.config?.webhookUrl) {
      try {
        host = new URL(n.config.webhookUrl).hostname.replace(/^www\./, "").slice(0, 14);
      } catch {
        host = "URL";
      }
    }
    return [
      { label: "HOOK", value: sent > 0 || errs > 0 ? `${sent}OK/${errs}E` : host },
      { label: "ST", value: shortStatus(n.runtimeState?.status) },
    ];
  }
  if (n.specialKind === "world-globe" && typeof m.entityCount === "number") {
    return [
      { label: "ENTS", value: String(m.entityCount) },
      { label: "ST", value: shortStatus(n.runtimeState?.status) },
    ];
  }
  return [
    { label: "ST", value: shortStatus(n.runtimeState?.status) },
    {
      label: "EVT",
      value: (n.runtimeState?.lastEvent ?? "").slice(0, 16),
    },
  ];
}

export function mapWorkspace(input: PublisherInput) {
  const protocolsByNode = new Map<string, string[]>();
  const statusByNode = new Map<string, string>();
  for (const n of input.nodes ?? []) {
    statusByNode.set(n.id, NODE_STATUS[n.runtimeState?.status ?? "idle"] ?? "idle");
  }
  for (const e of input.edges ?? []) {
    if (!e.protocol) continue;
    for (const id of [e.fromNode, e.toNode]) {
      if (!id) continue;
      const list = protocolsByNode.get(id) ?? [];
      if (!list.includes(e.protocol)) list.push(e.protocol);
      protocolsByNode.set(id, list);
    }
  }

  const edgeCounts = input.edgeCounts ?? {};
  const itemCounts = input.nodeItemCounts ?? {};
  let totalTokensPerSec = 0;
  let maxLatencyMs = 0;
  for (const n of input.nodes ?? []) {
    const m = (n.runtimeState?.metrics ?? {}) as Record<string, unknown>;
    if (typeof m.tokensPerSec === "number" && Number.isFinite(m.tokensPerSec) && m.tokensPerSec > 0) {
      totalTokensPerSec += m.tokensPerSec;
    }
    if (typeof m.latencyMs === "number" && Number.isFinite(m.latencyMs) && m.latencyMs > maxLatencyMs) {
      maxLatencyMs = m.latencyMs;
    }
  }

  return {
    nodes: (input.nodes ?? []).map((n) => ({
      id: n.id,
      label: n.label ?? n.id,
      tag: nodeTag(n),
      category: n.category ?? "",
      grid: (n.grid ?? [0, 0]) as [number, number],
      status: statusByNode.get(n.id) ?? "idle",
      load: nodeLoad(n),
      metrics: nodeMetrics(n, itemCounts[n.id]),
      protocols: protocolsByNode.get(n.id) ?? [],
      lastEvent: n.runtimeState?.lastEvent ?? "",
    })),
    edges: (input.edges ?? []).map((e) => {
      const fromSt = statusByNode.get(e.fromNode ?? "") ?? "idle";
      const toSt = statusByNode.get(e.toNode ?? "") ?? "idle";
      const statusActivity =
        fromSt === "busy" || toSt === "busy"
          ? 0.85
          : fromSt === "crit" || toSt === "crit"
            ? 0.35
            : fromSt === "warn" || toSt === "warn"
              ? 0.55
              : 0.18;
      const count = edgeCounts[e.id] ?? 0;
      const flowActivity = count > 0 ? Math.min(1, 0.28 + count / 20) : 0;
      const activity = Math.max(statusActivity, flowActivity);
      return {
        id: e.id,
        from: e.fromNode ?? "",
        to: e.toNode ?? "",
        protocol: e.protocol ?? "",
        activity,
      };
    }),
    tasks: (input.tasks ?? []).slice(0, 8).map((t) => ({
      id: t.id,
      title: t.title ?? t.id,
      status: TASK_STATUS[t.status ?? "queued"] ?? "queued",
      agent: t.assignedAgentLabel ?? "",
    })),
    incidents: (input.incidents ?? [])
      .filter((i) => (i as { status?: string }).status !== "resolved")
      .slice(0, 4)
      .map((i) => ({
        id: i.id,
        severity: i.severity === "error" ? "crit" : "warn",
        message: (i.message ?? i.title ?? i.fingerprint ?? i.nodeLabel ?? i.id).slice(0, 48),
      })),
    headlines: (input.intel ?? []).slice(0, 8).map((h) => ({
      id: h.id,
      title: (h.title ?? "").slice(0, 56),
      source: (h.source ?? "OS").slice(0, 16),
      category: (h.category ?? "data").slice(0, 12),
    })),
    runtime: {
      running: true,
      governance: input.governance ?? "autonomous",
      tokensPerSec: Math.round(totalTokensPerSec),
      latencyMs: Math.round(maxLatencyMs),
    },
    hudStatus: input.hudStatus ?? null,
    pendingApproval: input.pendingApproval ?? null,
    voxCaption: input.voxCaption ?? null,
    forecastGlint: input.forecastGlint ?? null,
    updatedAt: Date.now(),
  };
}

export interface PublisherOptions {
  /** Relay origin. Defaults to localStorage 'ovg-relay-url' or http://localhost:3010. */
  url?: string;
  /** Minimum ms between POSTs. Default 2000. */
  intervalMs?: number;
}

export function startGlassesPublisher(
  getInput: () => PublisherInput,
  opts: PublisherOptions = {},
): () => void {
  const url =
    opts.url ??
    (typeof localStorage !== "undefined"
      ? localStorage.getItem("ovg-relay-url")
      : null) ??
    "http://localhost:3010";
  const intervalMs = opts.intervalMs ?? 2000;
  let lastPush = 0;
  let warned = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const push = async () => {
    const now = Date.now();
    if (now - lastPush < intervalMs) return;
    lastPush = now;
    try {
      const res = await fetch(`${url}/api/glasses/push`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mapWorkspace(getInput())),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      warned = false;
    } catch (err) {
      if (!warned) {
        console.debug("[observatory-g2] relay unreachable:", err);
        warned = true;
      }
    }
  };

  // Sample on an interval (signals may churn faster than we can push).
  timer = setInterval(() => void push(), intervalMs);
  void push();

  return () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
}