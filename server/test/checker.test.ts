import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CheckTarget, performCheck } from '../src/checker.js';

// A real local HTTP server exercises fetch, timeouts and body handling end to end.
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/slow') {
      setTimeout(() => res.end('late'), 2_000);
      return;
    }
    if (req.url === '/broken') {
      res.writeHead(500).end('boom');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' }).end('status: healthy');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const target = (path: string, overrides: Partial<CheckTarget> = {}): CheckTarget => ({
  url: `${base}${path}`,
  method: 'GET',
  timeoutMs: 1_000,
  expectedStatus: 200,
  keyword: null,
  ...overrides,
});

describe('performCheck', () => {
  it('passes on the expected status and measures latency', async () => {
    const result = await performCheck(target('/'));
    expect(result).toMatchObject({ ok: true, statusCode: 200, error: null });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('fails on an unexpected status', async () => {
    expect(await performCheck(target('/broken'))).toMatchObject({
      ok: false,
      statusCode: 500,
      error: 'Expected HTTP 200, got 500',
    });
  });

  it('accepts a non-200 status when that is what is expected', async () => {
    expect((await performCheck(target('/broken', { expectedStatus: 500 }))).ok).toBe(true);
  });

  it('checks for a keyword in the body', async () => {
    expect((await performCheck(target('/', { keyword: 'healthy' }))).ok).toBe(true);
    expect(await performCheck(target('/', { keyword: 'degraded' }))).toMatchObject({
      ok: false,
      error: 'Keyword "degraded" not found in response body',
    });
  });

  it('times out slow endpoints', async () => {
    const result = await performCheck(target('/slow', { timeoutMs: 200 }));
    expect(result).toMatchObject({ ok: false, statusCode: null, error: 'Timed out after 200 ms' });
  });

  it('reports connection errors with their code', async () => {
    // Grab a free port, then release it so nothing is listening there.
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise((resolve) => probe.close(resolve));

    const result = await performCheck(target('/', { url: `http://127.0.0.1:${port}/` }));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/ECONNREFUSED/);
  });
});
