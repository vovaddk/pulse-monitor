const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatPercent(value: number | null): string {
  return value === null ? 'No data' : `${value.toFixed(2)}%`;
}

export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'n/a';
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`;
}

export function formatDuration(ms: number): string {
  if (ms < MINUTE) return `${Math.max(1, Math.round(ms / 1000))}s`;
  if (ms < HOUR) return `${Math.round(ms / MINUTE)}m`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const m = Math.round((ms % HOUR) / MINUTE);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(ms / DAY);
  const h = Math.round((ms % DAY) / HOUR);
  return h ? `${d}d ${h}h` : `${d}d`;
}

export function formatAgo(timestamp: number, now: number): string {
  const diff = now - timestamp;
  return diff < 5_000 ? 'just now' : `${formatDuration(diff)} ago`;
}

export function formatInterval(seconds: number): string {
  if (seconds % 3600 === 0) return seconds === 3600 ? 'every hour' : `every ${seconds / 3600} h`;
  if (seconds % 60 === 0) return seconds === 60 ? 'every minute' : `every ${seconds / 60} min`;
  return `every ${seconds} s`;
}

const dateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export const formatDateTime = (t: number) => dateTime.format(t);
export const formatTime = (t: number) => timeOnly.format(t);
/** Status-page days are UTC calendar days (YYYY-MM-DD). */
export const formatDay = (day: string) => dateOnly.format(new Date(`${day}T00:00:00Z`));

export type UptimeTone = 'good' | 'degraded' | 'poor' | 'none';

/** Shared thresholds so table cells and status bars always agree. */
export function uptimeTone(value: number | null): UptimeTone {
  if (value === null) return 'none';
  if (value >= 99) return 'good';
  return value >= 95 ? 'degraded' : 'poor';
}
