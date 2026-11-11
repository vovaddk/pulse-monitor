// Shared API contract. The web app imports these types via `@pulse/server/types`.

export const HTTP_METHODS = ['GET', 'HEAD', 'POST'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type MonitorStatus = 'pending' | 'up' | 'down';

export interface MonitorInput {
  name: string;
  url: string;
  method: HttpMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatus: number;
  keyword: string | null;
  failureThreshold: number;
  webhookUrl: string | null;
}

export interface Monitor extends MonitorInput {
  id: number;
  status: MonitorStatus;
  consecutiveFailures: number;
  createdAt: number;
}

export interface CheckResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  error: string | null;
}

export interface Check extends CheckResult {
  id: number;
  monitorId: number;
  checkedAt: number;
}

export interface Incident {
  id: number;
  monitorId: number;
  monitorName: string;
  startedAt: number;
  resolvedAt: number | null;
  cause: string;
}

/** Uptime percentages (0-100) per window; null when no checks ran in that window. */
export interface Uptime {
  day: number | null;
  week: number | null;
  month: number | null;
}

export interface LatencyPoint {
  checkedAt: number;
  latencyMs: number;
  ok: boolean;
}

export interface MonitorSummary extends Monitor {
  uptime: Uptime;
  lastCheck: Check | null;
  recent: LatencyPoint[];
}

export interface LatencyBucket {
  start: number;
  avgMs: number;
  maxMs: number;
  total: number;
  failed: number;
}

export const LATENCY_RANGES = ['24h', '7d', '30d'] as const;
export type LatencyRange = (typeof LATENCY_RANGES)[number];

export interface DailyBar {
  /** UTC calendar day, YYYY-MM-DD. */
  day: string;
  uptime: number | null;
}

export type OverallStatus = 'operational' | 'partial_outage' | 'major_outage' | 'unknown';

export interface StatusPageMonitor {
  id: number;
  name: string;
  status: MonitorStatus;
  uptime90: number | null;
  bars: DailyBar[];
}

export interface StatusPage {
  overall: OverallStatus;
  generatedAt: number;
  monitors: StatusPageMonitor[];
  incidents: Incident[];
}
