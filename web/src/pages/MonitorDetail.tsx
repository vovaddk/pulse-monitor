import { type Check, LATENCY_RANGES, type LatencyRange, type MonitorSummary } from '@pulse/server/types';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api';
import { IncidentList } from '../components/IncidentList';
import { LatencyChart } from '../components/LatencyChart';
import { MonitorForm } from '../components/MonitorForm';
import { LoadError } from '../components/Shell';
import { StatusLabel } from '../components/Status';
import { BUTTON_DANGER, BUTTON_QUIET } from '../components/ui';
import { formatAgo, formatDateTime, formatInterval, formatMs, formatPercent } from '../format';
import { useNow, usePoll } from '../hooks';

const POLL_MS = 10_000;
const RANGE_LABEL: Record<LatencyRange, string> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days' };

export function MonitorDetail() {
  const id = Number(useParams().id);
  const [range, setRange] = useState<LatencyRange>('24h');
  const [editing, setEditing] = useState(false);
  const navigate = useNavigate();
  const now = useNow();

  const summary = usePoll(() => api.monitor(id), POLL_MS, id);
  const latency = usePoll(() => api.latency(id, range), 30_000, `${id}-${range}`);
  const checks = usePoll(() => api.checks(id, 15), POLL_MS, id);
  const incidents = usePoll(() => api.incidents(id), POLL_MS, id);

  if (summary.error && !summary.data) {
    return (
      <>
        <BackLink />
        <LoadError error={summary.error} onRetry={summary.reload} />
      </>
    );
  }
  const monitor = summary.data;
  if (!monitor) return <p className="text-ink-soft">Loading monitor</p>;

  async function remove() {
    if (!monitor || !window.confirm(`Delete ${monitor.name} and all of its check history? This cannot be undone.`)) return;
    await api.deleteMonitor(monitor.id);
    await navigate('/');
  }

  return (
    <>
      <BackLink />
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <StatusLabel status={monitor.status} />
          <h1 className="mt-2 text-4xl font-bold tracking-tight break-words">{monitor.name}</h1>
          <a href={monitor.url} target="_blank" rel="noreferrer" className="mt-1 inline-block break-all text-ink-soft underline-offset-2 hover:underline">
            {monitor.url}
          </a>
        </div>
        <div className="flex gap-2">
          <button type="button" className={BUTTON_QUIET} onClick={() => setEditing(true)}>
            Edit
          </button>
          <button type="button" className={BUTTON_DANGER} onClick={() => void remove().catch((err: unknown) => window.alert(`Could not delete the monitor: ${err instanceof Error ? err.message : String(err)}`))}>
            Delete
          </button>
        </div>
      </header>

      <Facts monitor={monitor} now={now} />

      <dl className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-4">
        <Stat label="Uptime, 24 hours" value={formatPercent(monitor.uptime.day)} />
        <Stat label="Uptime, 7 days" value={formatPercent(monitor.uptime.week)} />
        <Stat label="Uptime, 30 days" value={formatPercent(monitor.uptime.month)} />
        <Stat label="Average response, last 40 checks" value={formatMs(averageLatency(monitor))} />
      </dl>

      <section aria-labelledby="chart-heading" className="mt-12">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="chart-heading" className="text-lg font-semibold tracking-tight">
            Response time
          </h2>
          <div role="group" aria-label="Chart range" className="inline-flex rounded-md border border-rule bg-sheet p-0.5">
            {LATENCY_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={r === range}
                onClick={() => setRange(r)}
                className={`rounded px-3 py-1 text-sm font-semibold transition-colors ${r === range ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'}`}
              >
                {RANGE_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
        {latency.data ? <LatencyChart buckets={latency.data} range={range} /> : <div className="chart-paper h-64 rounded-md border border-rule" />}
      </section>

      <div className="mt-14 grid gap-14 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby="incidents-heading">
          <h2 id="incidents-heading" className="mb-5 text-lg font-semibold tracking-tight">
            Incidents
          </h2>
          <IncidentList incidents={incidents.data ?? []} now={now} empty="No incidents. Every outage that crosses the failure threshold shows up here." />
        </section>
        <section aria-labelledby="checks-heading">
          <h2 id="checks-heading" className="mb-5 text-lg font-semibold tracking-tight">
            Latest checks
          </h2>
          <CheckTable checks={checks.data ?? []} />
        </section>
      </div>

      {editing && <MonitorForm monitor={monitor} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); summary.reload(); }} />}
    </>
  );
}

function averageLatency(monitor: MonitorSummary): number | null {
  const ok = monitor.recent.filter((p) => p.ok);
  return ok.length ? Math.round(ok.reduce((sum, p) => sum + p.latencyMs, 0) / ok.length) : null;
}

function BackLink() {
  return (
    <Link to="/" className="mb-6 inline-block text-sm font-semibold text-ink-soft hover:text-ink">
      All monitors
    </Link>
  );
}

function Facts({ monitor, now }: { monitor: MonitorSummary; now: number }) {
  const facts: [string, ReactNode][] = [
    ['Request', `${monitor.method}, ${formatInterval(monitor.intervalSeconds)}`],
    ['Passes when', `HTTP ${monitor.expectedStatus}${monitor.keyword ? ` and the body contains "${monitor.keyword}"` : ''}`],
    ['Down after', `${monitor.failureThreshold} failed ${monitor.failureThreshold === 1 ? 'check' : 'checks'} in a row`],
    ['Notifications', monitor.webhookUrl ? `POST to ${new URL(monitor.webhookUrl).host}` : 'Off'],
    ['Last check', monitor.lastCheck ? formatAgo(monitor.lastCheck.checkedAt, now) : 'Not yet run'],
  ];
  return (
    <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4 text-sm">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-ink-faint">{label}</dt>
          <dd className="mt-0.5 font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-sheet px-5 py-4">
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight">{value}</dd>
    </div>
  );
}

function CheckTable({ checks }: { checks: Check[] }) {
  if (checks.length === 0) return <p className="text-sm text-ink-soft">The first check runs within a few seconds of adding a monitor.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-rule bg-sheet">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-rule text-xs text-ink-faint">
          <tr>
            <th scope="col" className="px-4 py-2.5 font-medium">Time</th>
            <th scope="col" className="px-4 py-2.5 font-medium">Result</th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">Response</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {checks.map((c) => (
            <tr key={c.id}>
              <td className="px-4 py-2.5 whitespace-nowrap text-ink-soft">{formatDateTime(c.checkedAt)}</td>
              <td className={`px-4 py-2.5 ${c.ok ? '' : 'text-down'}`}>
                {c.ok ? `HTTP ${c.statusCode}` : c.error}
              </td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatMs(c.latencyMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
