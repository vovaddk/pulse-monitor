import { serveStatic } from '@hono/node-server/serve-static';
import { zValidator } from '@hono/zod-validator';
import { Hono, type ValidationTargets } from 'hono';
import { z } from 'zod';
import type { Repository } from './repo.js';
import type { Scheduler } from './scheduler.js';
import {
  checksQuerySchema,
  idParamSchema,
  incidentsQuerySchema,
  latencyQuerySchema,
  monitorInputSchema,
} from './schemas.js';
import type { LatencyRange, StatusPage } from './types.js';
import { aggregateUptime, DAY_MS, dailyBars, overallStatus, utcDay } from './uptime.js';

export interface AppDeps {
  repo: Repository;
  scheduler: Pick<Scheduler, 'schedule' | 'unschedule'>;
  now?: () => number;
}

const STATUS_DAYS = 90;
const STATUS_INCIDENT_DAYS = 14;

/** Window length and bucket size per chart range; buckets keep every range around 150-180 points. */
const RANGES: Record<LatencyRange, { windowMs: number; bucketMs: number }> = {
  '24h': { windowMs: DAY_MS, bucketMs: 10 * 60_000 },
  '7d': { windowMs: 7 * DAY_MS, bucketMs: 60 * 60_000 },
  '30d': { windowMs: 30 * DAY_MS, bucketMs: 4 * 60 * 60_000 },
};

const validate = <T extends z.ZodType, Target extends keyof ValidationTargets>(target: Target, schema: T) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json({ error: 'Validation failed', fieldErrors: z.flattenError(result.error).fieldErrors }, 400);
    }
  });

export function createApi({ repo, scheduler, now = Date.now }: AppDeps) {
  const notFound = { error: 'Monitor not found' };
  const findSummary = (id: number) => repo.summaries(now()).find((m) => m.id === id);

  return new Hono()
    .get('/health', (c) => c.json({ ok: true }))

    .get('/monitors', (c) => c.json(repo.summaries(now())))

    .post('/monitors', validate('json', monitorInputSchema), (c) => {
      const monitor = repo.createMonitor(c.req.valid('json'), now());
      scheduler.schedule(monitor.id, monitor.intervalSeconds);
      return c.json(monitor, 201);
    })

    .get('/monitors/:id', validate('param', idParamSchema), (c) => {
      const summary = findSummary(c.req.valid('param').id);
      return summary ? c.json(summary) : c.json(notFound, 404);
    })

    .put('/monitors/:id', validate('param', idParamSchema), validate('json', monitorInputSchema), (c) => {
      const monitor = repo.updateMonitor(c.req.valid('param').id, c.req.valid('json'));
      if (!monitor) return c.json(notFound, 404);
      scheduler.schedule(monitor.id, monitor.intervalSeconds);
      return c.json(monitor);
    })

    .delete('/monitors/:id', validate('param', idParamSchema), (c) => {
      const { id } = c.req.valid('param');
      scheduler.unschedule(id);
      return repo.deleteMonitor(id) ? c.body(null, 204) : c.json(notFound, 404);
    })

    .get('/monitors/:id/checks', validate('param', idParamSchema), validate('query', checksQuerySchema), (c) => {
      const { id } = c.req.valid('param');
      if (!repo.getMonitor(id)) return c.json(notFound, 404);
      return c.json(repo.recentChecks(id, c.req.valid('query').limit));
    })

    .get('/monitors/:id/latency', validate('param', idParamSchema), validate('query', latencyQuerySchema), (c) => {
      const { id } = c.req.valid('param');
      if (!repo.getMonitor(id)) return c.json(notFound, 404);
      const { windowMs, bucketMs } = RANGES[c.req.valid('query').range];
      const from = Math.floor((now() - windowMs) / bucketMs) * bucketMs;
      return c.json(repo.latencyBuckets(id, from, bucketMs));
    })

    .get('/incidents', validate('query', incidentsQuerySchema), (c) => {
      const { limit, monitorId } = c.req.valid('query');
      return c.json(repo.listIncidents(limit, monitorId));
    })

    .get('/status', (c) => {
      const at = now();
      const stats = Map.groupBy(repo.dailyStatsSince(utcDay(at - (STATUS_DAYS - 1) * DAY_MS)), (s) => s.monitorId);
      const monitors = repo.listMonitors().map((m) => {
        const own = stats.get(m.id) ?? [];
        return { id: m.id, name: m.name, status: m.status, uptime90: aggregateUptime(own), bars: dailyBars(own, STATUS_DAYS, at) };
      });
      const page: StatusPage = {
        overall: overallStatus(monitors.map((m) => m.status)),
        generatedAt: at,
        monitors,
        incidents: repo.incidentsSince(at - STATUS_INCIDENT_DAYS * DAY_MS, 20),
      };
      return c.json(page);
    });
}

/** Full HTTP app: JSON API under /api and, in production, the built dashboard as an SPA. */
export function createApp(deps: AppDeps, options: { webDist?: string } = {}) {
  const app = new Hono();
  const notFound = () => Response.json({ error: 'Not found' }, { status: 404 });
  app.route('/api', createApi(deps));
  app.all('/api/*', notFound); // keep unknown API paths out of the SPA fallback
  app.notFound(notFound);
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'Internal server error' }, 500);
  });

  if (options.webDist) {
    const root = options.webDist;
    const spaShell = serveStatic({ root, path: 'index.html' });
    app.use('*', serveStatic({ root }));
    // Client-side routes (/status, /monitors/:id) fall back to the SPA shell; a missing
    // file such as a stale /assets/x.js gets a real 404 instead of HTML.
    app.get('*', async (c, next) =>
      /\.[a-z0-9]+$/i.test(c.req.path) ? notFound() : ((await spaShell(c, next)) ?? notFound()),
    );
  }
  return app;
}
