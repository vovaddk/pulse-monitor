import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { createRepository } from './repo.js';
import { createCheckRunner } from './runner.js';
import { Scheduler } from './scheduler.js';

const HOUR_MS = 3_600_000;
/** Spread start-up checks so a restart does not fire every monitor at once. */
const STARTUP_STAGGER_MS = 750;

const config = loadConfig();
const db = openDatabase(config.DB_PATH);
const repo = createRepository(db);

const scheduler = new Scheduler({
  runCheck: createCheckRunner({ repo }),
  onError: (id, err) => console.error(`[pulse] check for monitor ${id} crashed`, err),
});
repo.listMonitors().forEach((m, i) => scheduler.schedule(m.id, m.intervalSeconds, i * STARTUP_STAGGER_MS));

const prune = () => {
  const removed = repo.prune(Date.now(), config.RETENTION_DAYS);
  if (removed.checks || removed.dailyStats) {
    console.info(`[pulse] pruned ${removed.checks} checks and ${removed.dailyStats} daily rollups`);
  }
};
prune();
const pruneTimer = setInterval(prune, HOUR_MS);

const webDist = existsSync(config.WEB_DIST) ? config.WEB_DIST : undefined;
const app = createApp({ repo, scheduler }, { webDist });

const server = serve({ fetch: app.fetch, port: config.PORT, hostname: config.HOST }, (info) => {
  console.info(`[pulse] listening on http://localhost:${info.port}${webDist ? '' : ' (API only, web build not found)'}`);
});

function shutdown() {
  clearInterval(pruneTimer);
  scheduler.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
