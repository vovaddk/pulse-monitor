import type { Incident, Monitor } from './types.js';

export interface WebhookPayload {
  event: 'monitor.down' | 'monitor.up';
  monitor: Pick<Monitor, 'id' | 'name' | 'url'>;
  incident: Incident;
  timestamp: number;
}

const WEBHOOK_TIMEOUT_MS = 5_000;

export async function sendWebhook(url: string, payload: WebhookPayload, fetchImpl: typeof fetch = fetch): Promise<void> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'pulse-monitor/0.1' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
  });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`Webhook responded with HTTP ${res.status}`);
}
