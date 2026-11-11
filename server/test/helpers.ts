import { openDatabase } from '../src/db.js';
import { createRepository } from '../src/repo.js';
import type { MonitorInput } from '../src/types.js';

export function memoryRepo() {
  return createRepository(openDatabase(':memory:'));
}

export function monitorInput(overrides: Partial<MonitorInput> = {}): MonitorInput {
  return {
    name: 'API',
    url: 'https://api.example.test/health',
    method: 'GET',
    intervalSeconds: 60,
    timeoutMs: 5000,
    expectedStatus: 200,
    keyword: null,
    failureThreshold: 2,
    webhookUrl: null,
    ...overrides,
  };
}

export const ok = { ok: true, statusCode: 200, latencyMs: 100, error: null };
export const fail = { ok: false, statusCode: 503, latencyMs: 80, error: 'Expected HTTP 200, got 503' };
