import type {
  GlassesEdge,
  GlassesIncident,
  GlassesNode,
  GlassesTask,
  GlassesWorkspace,
  NodeStatus,
} from "./model";

/** Deterministic RNG so verification frames are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MockNodeSeed {
  id: string;
  label: string;
  tag: string;
  category: string;
  grid: [number, number];
  status: NodeStatus;
  baseLoad: number;
  protocols: string[];
  lastEvent: string;
  metric: (r: () => number, t: number) => { label: string; value: string }[];
}

const NODE_SEEDS: MockNodeSeed[] = [
  {
    id: "local-llm",
    label: "AI Model · Responses API",
    tag: "LLM",
    category: "Local AI",
    grid: [-1, 0],
    status: "busy",
    baseLoad: 0.62,
    protocols: ["openai"],
    lastEvent: "Streaming completion · biscuit",
    metric: (_r, t) => [
      { label: "TOK/S", value: `${Math.round(38 + 14 * Math.sin(t / 3.1))}` },
      { label: "LAT", value: `${Math.round(210 + 60 * Math.sin(t / 5.3))}ms` },
    ],
  },
  {
    id: "architect",
    label: "Biscuit · Graph Builder",
    tag: "BLD",
    category: "Agents",
    grid: [0, 0],
    status: "busy",
    baseLoad: 0.48,
    protocols: ["openai", "mcp"],
    lastEvent: "Planning graph mutation · 2 steps",
    metric: (_r, t) => [
      { label: "THRU", value: `${Math.round(10 + 4 * Math.sin(t / 2.7))}/m` },
      { label: "STEP", value: `${2 + (Math.floor(t / 7) % 3)}` },
    ],
  },
  {
    id: "warden-guard",
    label: "Warden · Policy Guard",
    tag: "GRD",
    category: "Agents",
    grid: [0, -1],
    status: "idle",
    baseLoad: 0.12,
    protocols: ["mcp"],
    lastEvent: "Policy boundary active",
    metric: (_r, t) => [
      { label: "LAT", value: `${Math.round(3 + 2 * Math.abs(Math.sin(t / 4.1)))}ms` },
      { label: "RULES", value: "47" },
    ],
  },
  {
    id: "globe-main",
    label: "3D World Globe",
    tag: "GLB",
    category: "Geo",
    grid: [1, 0],
    status: "busy",
    baseLoad: 0.35,
    protocols: ["https", "sse"],
    lastEvent: "ADS-B burst · 128 entities",
    metric: (_r, t) => [
      { label: "ENTS", value: `${96 + Math.round(40 * Math.abs(Math.sin(t / 6.3)))}` },
      { label: "FEED", value: "ADS-B" },
    ],
  },
  {
    id: "task-deck",
    label: "Task Deck · Scheduler",
    tag: "TASK",
    category: "Ops",
    grid: [-1, 1],
    status: "busy",
    baseLoad: 0.4,
    protocols: ["mcp", "ws"],
    lastEvent: "Queued: vectorize memory bank",
    metric: (_r, t) => [
      { label: "QUEUE", value: `${2 + (Math.floor(t / 11) % 3)}` },
      { label: "DONE", value: `${17 + (Math.floor(t / 23) % 5)}` },
    ],
  },
  {
    id: "memory-bank",
    label: "Memory Bank · Vector",
    tag: "MEM",
    category: "Data",
    grid: [1, -1],
    status: "idle",
    baseLoad: 0.22,
    protocols: ["sql", "https"],
    lastEvent: "Index compacted · 4.2k vectors",
    metric: (_r, t) => [
      { label: "VEC", value: "4.2k" },
      { label: "QPS", value: `${Math.round(30 + 12 * Math.sin(t / 4.7))}` },
    ],
  },
  {
    id: "voice-link",
    label: "Voice Link · STT/TTS",
    tag: "VOX",
    category: "I/O",
    grid: [0, 1],
    status: "idle",
    baseLoad: 0.08,
    protocols: ["ws"],
    lastEvent: "Mic idle · wake word armed",
    metric: (_r) => [
      { label: "STT", value: "ARM" },
      { label: "TTS", value: "RDY" },
    ],
  },
  {
    id: "uplink",
    label: "Uplink · MCP Bridge",
    tag: "UP",
    category: "Edge",
    grid: [2, 0],
    status: "idle",
    baseLoad: 0.18,
    protocols: ["mcp", "https"],
    lastEvent: "3 MCP servers connected",
    metric: (_r, t) => [
      { label: "SRV", value: "3" },
      { label: "RTT", value: `${Math.round(24 + 8 * Math.sin(t / 3.9))}ms` },
    ],
  },
];

const EDGE_SEEDS: { from: string; to: string; protocol: string; activity: number }[] = [
  { from: "local-llm", to: "architect", protocol: "openai", activity: 0.85 },
  { from: "architect", to: "warden-guard", protocol: "mcp", activity: 0.3 },
  { from: "architect", to: "globe-main", protocol: "https", activity: 0.55 },
  { from: "architect", to: "task-deck", protocol: "mcp", activity: 0.45 },
  { from: "task-deck", to: "memory-bank", protocol: "sql", activity: 0.35 },
  { from: "globe-main", to: "memory-bank", protocol: "sse", activity: 0.25 },
  { from: "voice-link", to: "architect", protocol: "ws", activity: 0.15 },
  { from: "uplink", to: "warden-guard", protocol: "mcp", activity: 0.2 },
  { from: "uplink", to: "globe-main", protocol: "https", activity: 0.3 },
];

const TASK_SEEDS: { title: string; status: GlassesTask["status"]; agent: string }[] = [
  { title: "Rebuild isometric grid shader", status: "running", agent: "biscuit" },
  { title: "Vectorize memory bank", status: "queued", agent: "biscuit" },
  { title: "Policy audit sweep", status: "done", agent: "warden" },
  { title: "Fetch ADS-B feeds · EU", status: "running", agent: "scout" },
  { title: "Compact vector index", status: "queued", agent: "librarian" },
];

export interface MockWorkspaceState {
  workspace: GlassesWorkspace;
  /** Advance the simulation. Returns the same (mutated) workspace. */
  tick: (tSeconds: number) => GlassesWorkspace;
}

export function createMockWorkspace(seed = 20261220): MockWorkspaceState {
  const rnd = mulberry32(seed);
  const start = Date.now();

  const nodes: GlassesNode[] = NODE_SEEDS.map((s) => ({
    id: s.id,
    label: s.label,
    tag: s.tag,
    category: s.category,
    grid: [...s.grid] as [number, number],
    status: s.status,
    load: s.baseLoad,
    metrics: s.metric(rnd, 0),
    protocols: s.protocols,
    lastEvent: s.lastEvent,
  }));

  const edges: GlassesEdge[] = EDGE_SEEDS.map((e, i) => ({
    id: `e${i}-${e.from}-${e.to}`,
    from: e.from,
    to: e.to,
    protocol: e.protocol,
    activity: e.activity,
  }));

  const tasks: GlassesTask[] = TASK_SEEDS.map((t, i) => ({
    id: `t${i}`,
    title: t.title,
    status: t.status,
    agent: t.agent,
  }));

  let incidents: GlassesIncident[] = [];
  let nextIncidentAt = 14 + rnd() * 20;
  let incidentSeq = 0;
  let taskSeq = TASK_SEEDS.length;

  const INCIDENT_POOL: { severity: "warn" | "crit"; message: string }[] = [
    { severity: "warn", message: "LLM latency spike · 2.4s p95" },
    { severity: "warn", message: "MCP bridge retrying · uplink" },
    { severity: "crit", message: "Globe feed stalled · ADS-B" },
    { severity: "warn", message: "Vector index lock contention" },
    { severity: "crit", message: "Policy violation blocked · warden" },
  ];

  function applyStatusDrift(t: number) {
    NODE_SEEDS.forEach((s, i) => {
      const n = nodes[i];
      const wave = 0.5 + 0.5 * Math.sin(t / (5.5 + i * 1.7) + i * 2.1);
      n.load = Math.min(1, Math.max(0.02, s.baseLoad * (0.55 + 0.9 * wave)));
      n.metrics = s.metric(rnd, t);

      // Status: mostly follows the seed, with occasional drift for drama.
      let status: NodeStatus = s.status;
      if (n.load > 0.82) status = "busy";
      if (s.id === "warden-guard" && wave > 0.93) status = "warn";
      if (s.id === "globe-main" && Math.sin(t / 9.1) > 0.985) status = "crit";
      n.status = status;
      if (status !== "idle" && rnd() < 0.02) {
        n.lastEvent = s.lastEvent;
      }
    });
  }

  function stepTasks(t: number) {
    // Progress running tasks; occasionally finish one and promote a queued one.
    for (const task of tasks) {
      if (task.status === "running" && rnd() < 0.006) {
        task.status = "done";
      }
    }
    if (rnd() < 0.01) {
      const queued = tasks.find((x) => x.status === "queued");
      if (queued) queued.status = "running";
      const done = tasks.filter((x) => x.status === "done").length;
      if (done >= 3) {
        for (let i = tasks.length - 1; i >= 0; i--) {
          if (tasks[i].status === "done") tasks.splice(i, 1);
        }
        tasks.push({
          id: `t${taskSeq++}`,
          title: TASK_SEEDS[Math.floor(rnd() * TASK_SEEDS.length)].title,
          status: "queued",
          agent: TASK_SEEDS[Math.floor(rnd() * TASK_SEEDS.length)].agent,
        });
      }
    }
    void t;
  }

  function stepIncidents(t: number) {
    // Expire old incidents.
    incidents = incidents.filter((inc) => {
      const born = Number(inc.id.split("-")[1] ?? 0);
      return t - born < 24;
    });
    if (t >= nextIncidentAt && incidents.length < 2) {
      const pick = INCIDENT_POOL[Math.floor(rnd() * INCIDENT_POOL.length)];
      incidents = [
        ...incidents,
        { id: `inc-${Math.round(t)}-${incidentSeq++}`, severity: pick.severity, message: pick.message },
      ];
      if (pick.severity === "crit") {
        const globe = nodes.find((n) => n.id === "globe-main");
        if (globe) globe.status = "crit";
      }
      nextIncidentAt = t + 18 + rnd() * 30;
    }
  }

  const workspace: GlassesWorkspace = {
    nodes,
    edges,
    tasks,
    incidents,
    headlines: [
      { id: "h0", title: "ADS-B sector active · 128 aircraft", source: "GLB", category: "geo" },
      { id: "h1", title: "Generic HTTP pipeline synced", source: "OS", category: "system" },
    ],
    runtime: {
      running: true,
      governance: "autonomous",
      tokensPerSec: 42,
      latencyMs: 220,
    },
    updatedAt: start,
  };

  function tick(tSeconds: number): GlassesWorkspace {
    const t = tSeconds + (start / 1000) % 1000;
    applyStatusDrift(t);
    stepTasks(t);
    stepIncidents(t);
    workspace.runtime.tokensPerSec = Math.round(30 + 18 * Math.sin(t / 4.2));
    workspace.runtime.latencyMs = Math.round(180 + 90 * Math.sin(t / 6.1));
    workspace.updatedAt = Date.now();
    return workspace;
  }

  tick(0);
  return { workspace, tick };
}