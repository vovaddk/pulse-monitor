import type {
  Check,
  Incident,
  LatencyBucket,
  LatencyRange,
  Monitor,
  MonitorInput,
  MonitorSummary,
  StatusPage,
} from '@pulse/server/types';

/** Error carrying the server's per-field validation messages, if any. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors: Record<string, string[] | undefined> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
  });
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const { error, fieldErrors } = (body ?? {}) as { error?: string; fieldErrors?: Record<string, string[]> };
    throw new ApiError(error ?? `Request failed with HTTP ${res.status}`, res.status, fieldErrors);
  }
  return body as T;
}

const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });

export const api = {
  monitors: () => request<MonitorSummary[]>('/monitors'),
  monitor: (id: number) => request<MonitorSummary>(`/monitors/${id}`),
  createMonitor: (input: MonitorInput) => request<Monitor>('/monitors', json('POST', input)),
  updateMonitor: (id: number, input: MonitorInput) => request<Monitor>(`/monitors/${id}`, json('PUT', input)),
  deleteMonitor: (id: number) => request<undefined>(`/monitors/${id}`, { method: 'DELETE' }),
  checks: (id: number, limit = 25) => request<Check[]>(`/monitors/${id}/checks?limit=${limit}`),
  latency: (id: number, range: LatencyRange) => request<LatencyBucket[]>(`/monitors/${id}/latency?range=${range}`),
  incidents: (monitorId?: number) => request<Incident[]>(`/incidents${monitorId ? `?monitorId=${monitorId}` : ''}`),
  status: () => request<StatusPage>('/status'),
};
