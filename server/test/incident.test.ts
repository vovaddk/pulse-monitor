import { describe, expect, it, vi } from 'vitest';
import { type MonitorState, nextState } from '../src/incident.js';
import { createCheckRunner } from '../src/runner.js';
import { memoryRepo, monitorInput } from './helpers.js';

/** Feeds a sequence of check outcomes through the state machine and records transitions. */
function replay(outcomes: boolean[], threshold: number) {
  let state: MonitorState = { status: 'pending', consecutiveFailures: 0 };
  const transitions = outcomes.map((ok) => {
    const next = nextState(state, ok, threshold);
    state = next.state;
    return next.transition;
  });
  return { state, transitions };
}

describe('nextState', () => {
  it('goes down only after N consecutive failures', () => {
    const { state, transitions } = replay([true, false, false], 2);
    expect(transitions).toEqual([null, null, 'down']);
    expect(state).toEqual({ status: 'down', consecutiveFailures: 2 });
  });

  it('ignores isolated blips below the threshold', () => {
    const { state, transitions } = replay([true, false, true, false, true], 2);
    expect(transitions.every((t) => t === null)).toBe(true);
    expect(state.status).toBe('up');
  });

  it('emits down once per outage, not on every failed check', () => {
    const { transitions } = replay([true, false, false, false, false], 2);
    expect(transitions.filter((t) => t === 'down')).toHaveLength(1);
  });

  it('recovers on the first success after an outage', () => {
    const { state, transitions } = replay([false, false, false, true], 2);
    expect(transitions).toEqual([null, 'down', null, 'up']);
    expect(state).toEqual({ status: 'up', consecutiveFailures: 0 });
  });

  it('keeps a new monitor pending while failures stay below the threshold', () => {
    expect(replay([false, false], 3).state).toEqual({ status: 'pending', consecutiveFailures: 2 });
  });

  it('with threshold 1 a single failure is an outage', () => {
    expect(replay([true, false], 1).transitions).toEqual([null, 'down']);
  });

  it('a pending monitor that succeeds becomes up without a recovery event', () => {
    expect(replay([true], 2).transitions).toEqual([null]);
  });
});

describe('check runner', () => {
  function setup(statuses: number[], webhookUrl: string | null = 'https://hooks.example.test/pulse') {
    const repo = memoryRepo();
    const monitor = repo.createMonitor(monitorInput({ webhookUrl }), 0);
    const webhookCalls: unknown[] = [];
    let clock = 1_000;
    // The runner only ever passes string URLs and string bodies.
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === webhookUrl) {
        webhookCalls.push(JSON.parse(init?.body as string));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(new Response('body', { status: statuses.shift() ?? 200 }));
    });
    const log = { info: vi.fn(), warn: vi.fn() };
    const run = createCheckRunner({ repo, fetch: fetchMock as unknown as typeof fetch, now: () => (clock += 1_000), log });
    return { repo, monitor, run, webhookCalls, log, fetchMock };
  }

  it('opens an incident at the threshold and resolves it on recovery', async () => {
    const { repo, monitor, run } = setup([200, 503, 503, 503, 200]);
    for (let i = 0; i < 4; i++) await run(monitor.id);

    let [incident] = repo.listIncidents(10);
    expect(repo.getMonitor(monitor.id)?.status).toBe('down');
    expect(incident).toMatchObject({ monitorId: monitor.id, resolvedAt: null, cause: 'Expected HTTP 200, got 503' });
    expect(repo.listIncidents(10)).toHaveLength(1);

    await run(monitor.id);
    [incident] = repo.listIncidents(10);
    expect(repo.getMonitor(monitor.id)?.status).toBe('up');
    expect(incident?.resolvedAt).toBeGreaterThan(incident?.startedAt ?? Infinity);
    expect(repo.recentChecks(monitor.id, 10)).toHaveLength(5);
  });

  it('posts down and up webhooks with the incident', async () => {
    const { monitor, run, webhookCalls } = setup([503, 503, 200]);
    for (let i = 0; i < 3; i++) await run(monitor.id);

    expect(webhookCalls).toEqual([
      expect.objectContaining({ event: 'monitor.down', monitor: expect.objectContaining({ id: monitor.id }) }),
      expect.objectContaining({ event: 'monitor.up', incident: expect.objectContaining({ resolvedAt: expect.any(Number) }) }),
    ]);
  });

  it('keeps recording checks when the webhook endpoint fails', async () => {
    const { repo, monitor, run, log, fetchMock } = setup([503, 503]);
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(new Response(null, { status: url.includes('hooks') ? 500 : 503 })),
    );
    await run(monitor.id);
    await expect(run(monitor.id)).resolves.toBeUndefined();
    expect(repo.getMonitor(monitor.id)?.status).toBe('down');
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP 500'));
  });

  it('drops a result measured against settings that were edited mid-check', async () => {
    const { repo, monitor, fetchMock, run } = setup([503], null);
    fetchMock.mockImplementationOnce(() => {
      repo.updateMonitor(monitor.id, monitorInput({ url: 'https://api.example.test/v2/health' }));
      return Promise.resolve(new Response(null, { status: 503 }));
    });
    await run(monitor.id);
    expect(repo.recentChecks(monitor.id, 10)).toEqual([]);
    expect(repo.getMonitor(monitor.id)).toMatchObject({ status: 'pending', consecutiveFailures: 0 });
  });

  it('keeps the result when only non-check settings were edited mid-check', async () => {
    const { repo, monitor, fetchMock, run } = setup([200], null);
    fetchMock.mockImplementationOnce(() => {
      repo.updateMonitor(monitor.id, monitorInput({ name: 'Renamed', intervalSeconds: 300 }));
      return Promise.resolve(new Response('ok'));
    });
    await run(monitor.id);
    expect(repo.recentChecks(monitor.id, 10)).toHaveLength(1);
  });

  it('drops the result if the monitor was deleted mid-check', async () => {
    const { repo, monitor, fetchMock, run } = setup([200], null);
    fetchMock.mockImplementationOnce(() => {
      repo.deleteMonitor(monitor.id);
      return Promise.resolve(new Response('ok'));
    });
    await expect(run(monitor.id)).resolves.toBeUndefined();
    expect(repo.listMonitors()).toHaveLength(0);
  });
});
