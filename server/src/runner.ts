import { type CheckTarget, performCheck } from './checker.js';
import { nextState } from './incident.js';
import type { Repository } from './repo.js';
import { sendWebhook } from './webhook.js';

/** Settings that change what a check measures; editing any of them invalidates an in-flight result. */
const CHECK_FIELDS = ['url', 'method', 'timeoutMs', 'expectedStatus', 'keyword'] as const satisfies (keyof CheckTarget)[];

export interface RunnerDeps {
  repo: Repository;
  fetch?: typeof fetch;
  now?: () => number;
  log?: Pick<Console, 'info' | 'warn'>;
}

/** Builds the function the scheduler calls: check, persist, detect incidents, notify. */
export function createCheckRunner({ repo, fetch: fetchImpl = fetch, now = Date.now, log = console }: RunnerDeps) {
  return async function runCheck(monitorId: number): Promise<void> {
    const monitor = repo.getMonitor(monitorId);
    if (!monitor) return;

    const result = await performCheck(monitor, fetchImpl);
    // The monitor may have been deleted or edited while the request was in flight;
    // a result measured against the old target must not count for the new one.
    const current = repo.getMonitor(monitorId);
    if (!current || CHECK_FIELDS.some((field) => current[field] !== monitor[field])) return;

    const { state, transition } = nextState(current, result.ok, current.failureThreshold);
    const timestamp = now();
    const incident = repo.applyCheck({ monitorId, checkedAt: timestamp, result, state, transition });
    if (!incident || !transition) return;

    log.info(`[pulse] ${current.name} is ${transition.toUpperCase()}${transition === 'down' ? `: ${incident.cause}` : ''}`);
    if (!current.webhookUrl) return;
    const payload = {
      event: transition === 'down' ? ('monitor.down' as const) : ('monitor.up' as const),
      monitor: { id: current.id, name: current.name, url: current.url },
      incident,
      timestamp,
    };
    // Notification failures must not fail the check itself.
    await sendWebhook(current.webhookUrl, payload, fetchImpl).catch((err: unknown) => {
      log.warn(`[pulse] webhook for ${current.name} failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  };
}
