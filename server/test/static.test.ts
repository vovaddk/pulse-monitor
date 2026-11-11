import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { memoryRepo } from './helpers.js';

describe('serving the built web app', () => {
  let webDist: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    webDist = mkdtempSync(join(tmpdir(), 'pulse-web-'));
    mkdirSync(join(webDist, 'assets'));
    writeFileSync(join(webDist, 'index.html'), '<!doctype html><title>Pulse</title>');
    writeFileSync(join(webDist, 'assets', 'app.js'), 'console.log("pulse")');
    app = createApp({ repo: memoryRepo(), scheduler: { schedule: () => undefined, unschedule: () => undefined } }, { webDist });
  });

  afterAll(() => rmSync(webDist, { recursive: true, force: true }));

  it('serves existing files', async () => {
    const res = await app.request('/assets/app.js');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('pulse');
  });

  it('falls back to the SPA shell for client-side routes', async () => {
    for (const path of ['/', '/status', '/monitors/42']) {
      const res = await app.request(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain('<title>Pulse</title>');
    }
  });

  it('returns 404, not the SPA shell, for missing files', async () => {
    const res = await app.request('/assets/stale-build.js');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('keeps unknown API paths as JSON 404', async () => {
    const res = await app.request('/api/unknown');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });
});
