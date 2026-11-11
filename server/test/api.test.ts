import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { Repository } from '../src/repo.js';
import type { Scheduler } from '../src/scheduler.js';
import type { LatencyBucket, Monitor, MonitorSummary, StatusPage } from '../src/types.js';
import { DAY_MS } from '../src/uptime.js';
import { fail, memoryRepo, monitorInput, ok } from './helpers.js';

const NOW = Date.UTC(2026, 10, 11, 12, 0);

describe('API', () => {
  let repo: Repository;
  let scheduler: { schedule: Mock<Scheduler['schedule']>; unschedule: Mock<Scheduler['unschedule']> };
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    repo = memoryRepo();
    scheduler = { schedule: vi.fn(), unschedule: vi.fn() };
    app = createApp({ repo, scheduler, now: () => NOW });
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const record = (monitorId: number, checkedAt: number, result: typeof ok | typeof fail) =>
    repo.applyCheck({ monitorId, checkedAt, result, state: { status: result.ok ? 'up' : 'down', consecutiveFailures: 0 }, transition: null });

  describe('POST /api/monitors', () => {
    it('creates a monitor with defaults and schedules it', async () => {
      const res = await send('POST', '/api/monitors', { name: 'Docs', url: 'https://docs.example.test' });
      expect(res.status).toBe(201);
      const monitor = (await res.json()) as Monitor;
      expect(monitor).toMatchObject({
        name: 'Docs',
        method: 'GET',
        intervalSeconds: 60,
        expectedStatus: 200,
        failureThreshold: 2,
        keyword: null,
        status: 'pending',
      });
      expect(scheduler.schedule).toHaveBeenCalledWith(monitor.id, 60);
    });

    it('rejects invalid input with per-field errors', async () => {
      const res = await send('POST', '/api/monitors', {
        name: '',
        url: 'ftp://files.example.test',
        intervalSeconds: 10,
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { fieldErrors: Record<string, string[]> };
      expect(Object.keys(body.fieldErrors).sort()).toEqual(['intervalSeconds', 'name', 'url']);
      expect(scheduler.schedule).not.toHaveBeenCalled();
    });

    it('rejects a timeout that is not shorter than the interval', async () => {
      const res = await send('POST', '/api/monitors', monitorInput({ intervalSeconds: 30, timeoutMs: 30_000 }));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ fieldErrors: { timeoutMs: [expect.stringContaining('shorter')] } });
    });

    it('rejects keyword checks on HEAD requests', async () => {
      const res = await send('POST', '/api/monitors', monitorInput({ method: 'HEAD', keyword: 'healthy' }));
      expect(res.status).toBe(400);
    });

    it('stores an empty keyword as null', async () => {
      const res = await send('POST', '/api/monitors', monitorInput({ keyword: '  ' }));
      expect(((await res.json()) as Monitor).keyword).toBeNull();
    });
  });

  describe('monitor lifecycle', () => {
    it('updates, reschedules and deletes', async () => {
      const { id } = repo.createMonitor(monitorInput(), NOW);

      const put = await send('PUT', `/api/monitors/${id}`, monitorInput({ name: 'Renamed', intervalSeconds: 300 }));
      expect(put.status).toBe(200);
      expect(((await put.json()) as Monitor).name).toBe('Renamed');
      expect(scheduler.schedule).toHaveBeenCalledWith(id, 300);

      const del = await send('DELETE', `/api/monitors/${id}`);
      expect(del.status).toBe(204);
      expect(scheduler.unschedule).toHaveBeenCalledWith(id);
      expect((await send('GET', `/api/monitors/${id}`)).status).toBe(404);
    });

    it('returns 404 for unknown monitors and 400 for malformed ids', async () => {
      expect((await send('PUT', '/api/monitors/999', monitorInput())).status).toBe(404);
      expect((await send('DELETE', '/api/monitors/999')).status).toBe(404);
      expect((await send('GET', '/api/monitors/abc')).status).toBe(400);
    });

    it('cascades delete to checks and incidents', async () => {
      const { id } = repo.createMonitor(monitorInput(), NOW);
      repo.applyCheck({ monitorId: id, checkedAt: NOW, result: fail, state: { status: 'down', consecutiveFailures: 2 }, transition: 'down' });
      await send('DELETE', `/api/monitors/${id}`);
      expect(repo.listIncidents(10)).toEqual([]);
      expect(repo.recentChecks(id, 10)).toEqual([]);
    });
  });

  describe('GET /api/monitors', () => {
    it('reports uptime per window and the recent latency series', async () => {
      const { id } = repo.createMonitor(monitorInput(), NOW - 40 * DAY_MS);
      record(id, NOW - 20 * DAY_MS, fail); // only inside 30d
      record(id, NOW - 3 * DAY_MS, fail); // inside 7d and 30d
      record(id, NOW - 2 * 3_600_000, ok);
      record(id, NOW - 3_600_000, ok);

      const [summary] = (await (await send('GET', '/api/monitors')).json()) as MonitorSummary[];
      expect(summary?.uptime).toEqual({ day: 100, week: 66.66, month: 50 });
      expect(summary?.recent.map((p) => p.ok)).toEqual([false, false, true, true]);
      expect(summary?.lastCheck).toMatchObject({ checkedAt: NOW - 3_600_000, ok: true, statusCode: 200 });
    });

    it('has null uptime for a monitor that never ran', async () => {
      repo.createMonitor(monitorInput(), NOW);
      const [summary] = (await (await send('GET', '/api/monitors')).json()) as MonitorSummary[];
      expect(summary).toMatchObject({ uptime: { day: null, week: null, month: null }, lastCheck: null, recent: [] });
    });
  });

  it('GET /api/monitors/:id/latency buckets checks and averages only successful ones', async () => {
    const { id } = repo.createMonitor(monitorInput(), NOW);
    const bucketStart = Math.floor(NOW / 600_000) * 600_000 - 600_000;
    record(id, bucketStart + 1_000, { ...ok, latencyMs: 100 });
    record(id, bucketStart + 2_000, { ...ok, latencyMs: 300 });
    record(id, bucketStart + 3_000, { ...fail, latencyMs: 9_000 });

    const res = await send('GET', `/api/monitors/${id}/latency?range=24h`);
    const buckets = (await res.json()) as LatencyBucket[];
    expect(buckets).toEqual([{ start: bucketStart, avgMs: 200, maxMs: 300, total: 3, failed: 1 }]);
    expect((await send('GET', `/api/monitors/${id}/latency?range=1y`)).status).toBe(400);
  });

  describe('GET /api/status', () => {
    it('summarises public state without leaking monitor URLs or webhooks', async () => {
      const a = repo.createMonitor(monitorInput({ name: 'Web', webhookUrl: 'https://hooks.example.test/secret' }), NOW);
      const b = repo.createMonitor(monitorInput({ name: 'API' }), NOW);
      record(a.id, NOW - DAY_MS, ok);
      record(a.id, NOW, ok);
      repo.applyCheck({ monitorId: b.id, checkedAt: NOW, result: fail, state: { status: 'down', consecutiveFailures: 2 }, transition: 'down' });

      const res = await send('GET', '/api/status');
      const page = (await res.json()) as StatusPage;
      expect(page.overall).toBe('partial_outage');
      expect(page.monitors.map((m) => [m.name, m.status, m.uptime90])).toEqual([
        ['Web', 'up', 100],
        ['API', 'down', 0],
      ]);
      expect(page.monitors[0]?.bars).toHaveLength(90);
      expect(page.monitors[0]?.bars.at(-2)).toEqual({ day: '2026-11-10', uptime: 100 });
      expect(page.incidents).toEqual([expect.objectContaining({ monitorName: 'API', resolvedAt: null })]);

      const raw = JSON.stringify(page);
      expect(raw).not.toContain('example.test');
    });
  });

  it('prunes raw checks past retention but keeps daily rollups for the status page', async () => {
    const { id } = repo.createMonitor(monitorInput(), NOW);
    record(id, NOW - 31 * DAY_MS, ok);
    record(id, NOW - DAY_MS, ok);

    expect(repo.prune(NOW, 30)).toEqual({ checks: 1, dailyStats: 0 });
    expect(repo.recentChecks(id, 10)).toHaveLength(1);
    const page = (await (await send('GET', '/api/status')).json()) as StatusPage;
    expect(page.monitors[0]?.bars.filter((b) => b.uptime !== null)).toHaveLength(2);
  });

  it('answers unknown API routes with JSON 404', async () => {
    const res = await send('GET', '/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });
});
