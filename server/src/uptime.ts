import type { DailyBar, MonitorStatus, OverallStatus } from './types.js';

export const DAY_MS = 86_400_000;

/**
 * Percentage of successful checks, truncated (not rounded) to two decimals so a
 * single failure never displays as a perfect 100%. Null when nothing was checked.
 */
export function uptimePercent(ok: number, total: number): number | null {
  if (total === 0) return null;
  return Math.floor((ok / total) * 10_000) / 100;
}

export function utcDay(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

export interface DailyStat {
  day: string;
  total: number;
  ok: number;
}

/** One bar per UTC day, oldest first, ending today. Days without data get `uptime: null`. */
export function dailyBars(stats: DailyStat[], days: number, now: number): DailyBar[] {
  const byDay = new Map(stats.map((s) => [s.day, s]));
  return Array.from({ length: days }, (_, i) => {
    const day = utcDay(now - (days - 1 - i) * DAY_MS);
    const stat = byDay.get(day);
    return { day, uptime: stat ? uptimePercent(stat.ok, stat.total) : null };
  });
}

export function aggregateUptime(stats: DailyStat[]): number | null {
  const ok = stats.reduce((sum, s) => sum + s.ok, 0);
  const total = stats.reduce((sum, s) => sum + s.total, 0);
  return uptimePercent(ok, total);
}

/** Pending monitors have no verdict yet, so they never affect the overall banner. */
export function overallStatus(statuses: MonitorStatus[]): OverallStatus {
  const decided = statuses.filter((s) => s !== 'pending');
  if (decided.length === 0) return 'unknown';
  const down = decided.filter((s) => s === 'down').length;
  if (down === 0) return 'operational';
  return down === decided.length ? 'major_outage' : 'partial_outage';
}
