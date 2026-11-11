import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { transaction } from './db.js';
import type { MonitorState, Transition } from './incident.js';
import type {
  Check,
  CheckResult,
  Incident,
  LatencyBucket,
  Monitor,
  MonitorInput,
  MonitorSummary,
} from './types.js';
import { DAY_MS, type DailyStat, uptimePercent, utcDay } from './uptime.js';

const MONITOR_COLUMNS = `
  id, name, url, method,
  interval_seconds AS intervalSeconds, timeout_ms AS timeoutMs, expected_status AS expectedStatus,
  keyword, failure_threshold AS failureThreshold, webhook_url AS webhookUrl,
  status, consecutive_failures AS consecutiveFailures, created_at AS createdAt`;

const CHECK_COLUMNS = `
  id, monitor_id AS monitorId, checked_at AS checkedAt, ok,
  status_code AS statusCode, latency_ms AS latencyMs, error`;

const INCIDENT_SELECT = `
  SELECT i.id, i.monitor_id AS monitorId, m.name AS monitorName,
         i.started_at AS startedAt, i.resolved_at AS resolvedAt, i.cause
  FROM incidents i JOIN monitors m ON m.id = i.monitor_id`;

/** Number of most recent checks returned for the dashboard sparkline. */
export const RECENT_CHECKS = 40;

/** Daily rollups are kept long enough to draw the 90-day status bars. */
export const DAILY_STATS_DAYS = 90;

type Row = Record<string, unknown>;

// node:sqlite returns loosely typed rows; the SQL aliases above define their shape.
const as = <T>(row: unknown) => row as T;
const toCheck = (row: Row) => ({ ...as<Check>(row), ok: row.ok === 1 });
const toInput = (input: MonitorInput): Record<string, SQLInputValue> => ({ ...input });

export interface ApplyCheckParams {
  monitorId: number;
  checkedAt: number;
  result: CheckResult;
  state: MonitorState;
  transition: Transition;
}

export type Repository = ReturnType<typeof createRepository>;

export function createRepository(db: DatabaseSync) {
  const stmt = {
    listMonitors: db.prepare(`SELECT ${MONITOR_COLUMNS} FROM monitors ORDER BY id`),
    getMonitor: db.prepare(`SELECT ${MONITOR_COLUMNS} FROM monitors WHERE id = ?`),
    insertMonitor: db.prepare(`
      INSERT INTO monitors (name, url, method, interval_seconds, timeout_ms, expected_status,
                            keyword, failure_threshold, webhook_url, created_at)
      VALUES (:name, :url, :method, :intervalSeconds, :timeoutMs, :expectedStatus,
              :keyword, :failureThreshold, :webhookUrl, :createdAt)
      RETURNING id`),
    updateMonitor: db.prepare(`
      UPDATE monitors SET name = :name, url = :url, method = :method,
        interval_seconds = :intervalSeconds, timeout_ms = :timeoutMs, expected_status = :expectedStatus,
        keyword = :keyword, failure_threshold = :failureThreshold, webhook_url = :webhookUrl
      WHERE id = :id`),
    deleteMonitor: db.prepare('DELETE FROM monitors WHERE id = ?'),
    setState: db.prepare('UPDATE monitors SET status = ?, consecutive_failures = ? WHERE id = ?'),

    insertCheck: db.prepare(`
      INSERT INTO checks (monitor_id, checked_at, ok, status_code, latency_ms, error)
      VALUES (?, ?, ?, ?, ?, ?)`),
    bumpDaily: db.prepare(`
      INSERT INTO daily_stats (monitor_id, day, total, ok) VALUES (?, ?, ?, ?)
      ON CONFLICT (monitor_id, day) DO UPDATE SET total = total + excluded.total, ok = ok + excluded.ok`),
    recentChecks: db.prepare(`
      SELECT ${CHECK_COLUMNS} FROM checks WHERE monitor_id = ? ORDER BY checked_at DESC LIMIT ?`),
    recentChecksAll: db.prepare(`
      SELECT ${CHECK_COLUMNS} FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY monitor_id ORDER BY checked_at DESC) AS rn FROM checks
      ) WHERE rn <= ? ORDER BY checked_at`),
    uptimeWindows: db.prepare(`
      SELECT monitor_id AS monitorId,
             SUM(checked_at >= :day) AS dayTotal,  SUM(ok AND checked_at >= :day) AS dayOk,
             SUM(checked_at >= :week) AS weekTotal, SUM(ok AND checked_at >= :week) AS weekOk,
             COUNT(*) AS monthTotal, SUM(ok) AS monthOk
      FROM checks WHERE checked_at >= :month GROUP BY monitor_id`),
    latencyBuckets: db.prepare(`
      SELECT CAST((checked_at - :from) / :size AS INTEGER) AS bucket,
             CAST(ROUND(AVG(CASE WHEN ok THEN latency_ms END)) AS INTEGER) AS avgMs,
             MAX(CASE WHEN ok THEN latency_ms END) AS maxMs,
             COUNT(*) AS total, SUM(1 - ok) AS failed
      FROM checks WHERE monitor_id = :id AND checked_at >= :from
      GROUP BY bucket ORDER BY bucket`),
    dailyStatsSince: db.prepare(`
      SELECT monitor_id AS monitorId, day, total, ok FROM daily_stats WHERE day >= ? ORDER BY day`),

    openIncident: db.prepare(`
      INSERT INTO incidents (monitor_id, started_at, cause) VALUES (?, ?, ?) RETURNING id`),
    resolveIncident: db.prepare(`
      UPDATE incidents SET resolved_at = ? WHERE monitor_id = ? AND resolved_at IS NULL RETURNING id`),
    getIncident: db.prepare(`${INCIDENT_SELECT} WHERE i.id = ?`),
    listIncidents: db.prepare(`${INCIDENT_SELECT} ORDER BY i.started_at DESC LIMIT ?`),
    listIncidentsFor: db.prepare(`${INCIDENT_SELECT} WHERE i.monitor_id = ? ORDER BY i.started_at DESC LIMIT ?`),
    listIncidentsSince: db.prepare(`
      ${INCIDENT_SELECT} WHERE i.started_at >= ? OR i.resolved_at IS NULL ORDER BY i.started_at DESC LIMIT ?`),

    pruneChecks: db.prepare('DELETE FROM checks WHERE checked_at < ?'),
    pruneDaily: db.prepare('DELETE FROM daily_stats WHERE day < ?'),
  };

  const getIncident = (id: number) => as<Incident>(stmt.getIncident.get(id));

  const repo = {
    listMonitors: () => stmt.listMonitors.all().map((r) => as<Monitor>(r)),

    getMonitor: (id: number) => as<Monitor | undefined>(stmt.getMonitor.get(id)),

    createMonitor(input: MonitorInput, now: number): Monitor {
      const { id } = as<{ id: number }>(stmt.insertMonitor.get({ ...toInput(input), createdAt: now }));
      return as<Monitor>(stmt.getMonitor.get(id));
    },

    updateMonitor(id: number, input: MonitorInput): Monitor | undefined {
      stmt.updateMonitor.run({ ...toInput(input), id });
      return repo.getMonitor(id);
    },

    deleteMonitor: (id: number) => stmt.deleteMonitor.run(id).changes > 0,

    /** Stores a check result, its daily rollup, the new monitor state and any incident change atomically. */
    applyCheck({ monitorId, checkedAt, result, state, transition }: ApplyCheckParams): Incident | null {
      return transaction(db, () => {
        stmt.insertCheck.run(monitorId, checkedAt, result.ok ? 1 : 0, result.statusCode, result.latencyMs, result.error);
        stmt.bumpDaily.run(monitorId, utcDay(checkedAt), 1, result.ok ? 1 : 0);
        stmt.setState.run(state.status, state.consecutiveFailures, monitorId);
        if (transition === 'down') {
          const { id } = as<{ id: number }>(stmt.openIncident.get(monitorId, checkedAt, result.error ?? 'Check failed'));
          return getIncident(id);
        }
        if (transition === 'up') {
          const row = as<{ id: number } | undefined>(stmt.resolveIncident.get(checkedAt, monitorId));
          return row ? getIncident(row.id) : null;
        }
        return null;
      });
    },

    /** Adds pre-aggregated daily totals (used by the seed script for history older than raw retention). */
    addDailyStat: (monitorId: number, stat: DailyStat) => stmt.bumpDaily.run(monitorId, stat.day, stat.total, stat.ok),

    recentChecks: (monitorId: number, limit: number) => stmt.recentChecks.all(monitorId, limit).map(toCheck),

    summaries(now: number): MonitorSummary[] {
      const windows = new Map(
        stmt.uptimeWindows
          .all({ day: now - DAY_MS, week: now - 7 * DAY_MS, month: now - 30 * DAY_MS })
          .map((r) => [r.monitorId as number, as<Record<string, number>>(r)]),
      );
      const recent = Map.groupBy(stmt.recentChecksAll.all(RECENT_CHECKS).map(toCheck), (c) => c.monitorId);

      return repo.listMonitors().map((monitor) => {
        const w = windows.get(monitor.id);
        const checks = recent.get(monitor.id) ?? [];
        return {
          ...monitor,
          uptime: {
            day: uptimePercent(w?.dayOk ?? 0, w?.dayTotal ?? 0),
            week: uptimePercent(w?.weekOk ?? 0, w?.weekTotal ?? 0),
            month: uptimePercent(w?.monthOk ?? 0, w?.monthTotal ?? 0),
          },
          lastCheck: checks.at(-1) ?? null,
          recent: checks.map(({ checkedAt, latencyMs, ok }) => ({ checkedAt, latencyMs, ok })),
        };
      });
    },

    latencyBuckets(monitorId: number, from: number, bucketMs: number): LatencyBucket[] {
      return stmt.latencyBuckets.all({ id: monitorId, from, size: bucketMs }).map((r) => {
        const { bucket, ...rest } = as<LatencyBucket & { bucket: number }>(r);
        return { ...rest, start: from + bucket * bucketMs };
      });
    },

    dailyStatsSince: (day: string) => stmt.dailyStatsSince.all(day).map((r) => as<DailyStat & { monitorId: number }>(r)),

    listIncidents(limit: number, monitorId?: number): Incident[] {
      const rows = monitorId === undefined ? stmt.listIncidents.all(limit) : stmt.listIncidentsFor.all(monitorId, limit);
      return rows.map((r) => as<Incident>(r));
    },

    /** Incidents started since `since`, plus any still open regardless of age. */
    incidentsSince: (since: number, limit: number) => stmt.listIncidentsSince.all(since, limit).map((r) => as<Incident>(r)),

    /** Deletes raw checks older than the retention window and daily rollups older than the status-page window. */
    prune(now: number, retentionDays: number) {
      return transaction(db, () => ({
        checks: Number(stmt.pruneChecks.run(now - retentionDays * DAY_MS).changes),
        dailyStats: Number(stmt.pruneDaily.run(utcDay(now - DAILY_STATS_DAYS * DAY_MS)).changes),
      }));
    },
  };
  return repo;
}
