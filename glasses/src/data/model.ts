/**
 * Data model for the Observatory → Even G2 bridge.
 *
 * Mirrors the shapes the Observatory app already produces (graph IR nodes on a
 * grid board, protocol edges, OS tasks, incidents) in a trimmed, display-ready
 * form the glasses renderer consumes directly.
 */

export type NodeStatus = "idle" | "busy" | "warn" | "crit" | "off";

export interface NodeMetric {
  label: string;
  value: string;
}

export interface GlassesNode {
  id: string;
  label: string;
  /** Short tag drawn under the node prism in the iso scene. */
  tag: string;
  category: string;
  /** Board cell [x, z] — same coordinate system as the Observatory grid. */
  grid: [number, number];
  status: NodeStatus;
  /** 0..1 — drives prism height + load meter. */
  load: number;
  metrics: NodeMetric[];
  protocols: string[];
  lastEvent: string;
}

export interface GlassesEdge {
  id: string;
  from: string;
  to: string;
  protocol: string;
  /** 0..1 — drives packet rate + trace brightness. */
  activity: number;
}

export type TaskStatus = "queued" | "running" | "done" | "failed";

export interface GlassesTask {
  id: string;
  title: string;
  status: TaskStatus;
  agent: string;
}

export interface GlassesIncident {
  id: string;
  severity: "warn" | "crit";
  message: string;
}

export interface GlassesRuntime {
  running: boolean;
  governance: "autonomous" | "approval";
  /** e.g. tokens/sec aggregate, used in the vitals view. */
  tokensPerSec: number;
  latencyMs: number;
}

export interface GlassesHeadline {
  id: string;
  title: string;
  source: string;
  category: string;
}

export interface GlassesHudStatus {
  tag: "VOX" | "ARCH";
  text: string;
  at: number;
  expiresAt?: number;
}

export interface GlassesPendingApproval {
  id: string;
  sourceKind: "approval-gate" | "ghost-proposal";
  title: string;
  summary: string;
  nodeLabel?: string;
}

export interface GlassesVoxCaption {
  user?: string;
  reply?: string;
  level?: number;
}

export interface GlassesWorkspace {
  nodes: GlassesNode[];
  edges: GlassesEdge[];
  tasks: GlassesTask[];
  incidents: GlassesIncident[];
  headlines?: GlassesHeadline[];
  runtime: GlassesRuntime;
  hudStatus?: GlassesHudStatus | null;
  pendingApproval?: GlassesPendingApproval | null;
  voxCaption?: GlassesVoxCaption | null;
  forecastGlint?: string | null;
  updatedAt: number;
}

export type ViewMode = "scope" | "vitals" | "catalog" | "vox";

export type DataMode = "demo" | "relay";

export interface RelayStatus {
  mode: DataMode;
  url: string;
  /** 'live' = relay responding, 'fallback' = relay unreachable, demo data shown. */
  state: "live" | "fallback" | "idle";
  lastSyncAt: number;
  lastError: string;
}

export const STATUS_GLYPH: Record<NodeStatus, string> = {
  idle: "○",
  busy: "●",
  warn: "▲",
  crit: "✕",
  off: "·",
};

export const TASK_GLYPH: Record<TaskStatus, string> = {
  queued: "□",
  running: "▶",
  done: "✓",
  failed: "✕",
};

export function worstStatus(nodes: GlassesNode[]): NodeStatus {
  const order: NodeStatus[] = ["off", "idle", "busy", "warn", "crit"];
  let worst: NodeStatus = "off";
  for (const n of nodes) {
    if (order.indexOf(n.status) > order.indexOf(worst)) worst = n.status;
  }
  return worst;
}

export function statusWord(s: NodeStatus): string {
  switch (s) {
    case "idle":
      return "IDLE";
    case "busy":
      return "BUSY";
    case "warn":
      return "WARN";
    case "crit":
      return "CRIT";
    default:
      return "OFF";
  }
}