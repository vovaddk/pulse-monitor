/**
 * Seeds demo monitors so a fresh install has something to show.
 *
 *   npm run seed               monitors + 90 days of synthetic history
 *   npm run seed -- --no-history   monitors only
 *
 * History is generated, not measured: it is replayed through the real incident
 * state machine so incidents, uptime and rollups stay mutually consistent.
 */
import { loadConfig } from './config.js';
import { openDatabase, transaction } from './db.js';
import { type MonitorState, nextState } from './incident.js';
import { createRepository, type Repository } from './repo.js';
import type { MonitorInput } from './types.js';
import { DAY_MS, utcDay } from './uptime.js';

interface Profile {
  baseMs: number;
  jitterMs: number;
  /** Probability that an isolated check fails (a blip below the incident threshold). */
  blipRate: number;
  /** Past outages: [days ago, duration in minutes]. */
  outages: [number, number][];
}

const config = loadConfig();
const defaults = { method: 'GET', timeoutMs: 10_000, expectedStatus: 200, keyword: null, failureThreshold: 2, webhookUrl: null } as const;

const DEMO: { input: MonitorInput; profile: Profile }[] = [
  {
    input: { ...defaults, name: 'Example Domain', url: 'https://example.com', intervalSeconds: 60, keyword: 'Example Domain' },
    profile: { baseMs: 120, jitterMs: 60, blipRate: 0.002, outages: [[12, 40]] },
  },
  {
    input: { ...defaults, name: 'Hono docs', url: 'https://hono.dev', intervalSeconds: 120 },
    profile: { baseMs: 180, jitterMs: 90, blipRate: 0.004, outages: [[3, 25], [41, 90]] },
  },
  {
    input: { ...defaults, name: 'GitHub', url: 'https://github.com', method: 'HEAD', intervalSeconds: 300 },
    profile: { baseMs: 260, jitterMs: 140, blipRate: 0.003, outages: [[67, 180]] },
  },
  {
    input: {
      ...defaults,
      name: 'Pulse API (self-check)',
      url: `http://127.0.0.1:${config.PORT}/api/health`,
      intervalSeconds: 30,
      keyword: '"ok":true',
    },
    profile: { baseMs: 4, jitterMs: 3, blipRate: 0, outages: [] },
  },
  {
    // Always answers 503, so it goes DOWN on the first real checks and shows a live incident.
    input: { ...defaults, name: 'Always-503 demo endpoint', url: 'https://httpbin.org/status/503', intervalSeconds: 60 },
    profile: { baseMs: 340, jitterMs: 160, blipRate: 0.01, outages: [[8, 55]] },
  },
];

/** Deterministic PRNG (mulberry32) so every seed produces the same demo data. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const HISTORY_STEP_MS = 10 * 60_000;
/** Raw checks for the minimum retention window; older days get rollups only. */
const RAW_DAYS = 30;
const ROLLUP_DAYS = 90;

function seedHistory(repo: Repository, monitorId: number, threshold: number, profile: Profile, now: number) {
  const rand = random(monitorId * 7919);
  const inOutage = (t: number) =>
    profile.outages.some(([daysAgo, minutes]) => {
      const start = now - daysAgo * DAY_MS;
      return t >= start && t < start + minutes * 60_000;
    });

  // Older days: rollups only (raw checks would be pruned anyway).
  for (let d = ROLLUP_DAYS - 1; d > RAW_DAYS; d--) {
    const total = DAY_MS / HISTORY_STEP_MS;
    const outageChecks = profile.outages.filter(([daysAgo]) => daysAgo === d).reduce((n, [, min]) => n + Math.ceil(min / 10), 0);
    const blips = Math.round(total * profile.blipRate * rand() * 2);
    repo.addDailyStat(monitorId, { day: utcDay(now - d * DAY_MS), total, ok: total - outageChecks - blips });
  }

  // Recent days: real check rows replayed through the incident state machine.
  let state: MonitorState = { status: 'pending', consecutiveFailures: 0 };
  for (let t = now - RAW_DAYS * DAY_MS + HISTORY_STEP_MS; t < now - HISTORY_STEP_MS; t += HISTORY_STEP_MS) {
    const down = inOutage(t);
    const ok = !down && rand() >= profile.blipRate;
    const latencyMs = Math.round(profile.baseMs + rand() * profile.jitterMs + (rand() < 0.02 ? profile.baseMs * 2 : 0));
    const result = ok
      ? { ok, statusCode: 200, latencyMs, error: null }
      : { ok, statusCode: 503, latencyMs, error: 'Expected HTTP 200, got 503' };
    const next = nextState(state, ok, threshold);
    repo.applyCheck({ monitorId, checkedAt: t, result, state: next.state, transition: next.transition });
    state = next.state;
  }
}

const db = openDatabase(config.DB_PATH);
const repo = createRepository(db);
const withHistory = !process.argv.includes('--no-history');

if (repo.listMonitors().length > 0) {
  console.info('[seed] monitors already exist, nothing to do. Delete the database file to reseed.');
} else {
  const now = Date.now();
  transaction(db, () => {
    for (const { input, profile } of DEMO) {
      const monitor = repo.createMonitor(input, now - ROLLUP_DAYS * DAY_MS);
      if (withHistory) seedHistory(repo, monitor.id, input.failureThreshold, profile, now);
    }
  });
  console.info(`[seed] created ${DEMO.length} demo monitors${withHistory ? ' with synthetic history' : ''} in ${config.DB_PATH}`);
}
db.close();
