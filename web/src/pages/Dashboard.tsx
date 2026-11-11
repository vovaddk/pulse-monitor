import type { MonitorSummary } from '@pulse/server/types';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api';
import { Heartbeat } from '../components/Heartbeat';
import { IncidentList } from '../components/IncidentList';
import { MonitorForm } from '../components/MonitorForm';
import { LoadError } from '../components/Shell';
import { StatusDot } from '../components/Status';
import { BUTTON } from '../components/ui';
import { formatAgo, formatMs, formatPercent, type UptimeTone, uptimeTone } from '../format';
import { useNow, usePoll } from '../hooks';

const POLL_MS = 10_000;

export function Dashboard() {
  const monitors = usePoll(api.monitors, POLL_MS);
  const incidents = usePoll(() => api.incidents(), POLL_MS);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const now = useNow();

  if (monitors.error && !monitors.data) return <LoadError error={monitors.error} onRetry={monitors.reload} />;
  if (!monitors.data) return <p className="text-ink-soft">Loading monitors</p>;

  const list = monitors.data;
  const addButton = (
    <button type="button" className={BUTTON} onClick={() => setAdding(true)}>
      Add monitor
    </button>
  );

  return (
    <>
      {list.length === 0 ? (
        <EmptyState action={addButton} />
      ) : (
        <>
          <Overview monitors={list} now={now} action={addButton} />
          <MonitorTable monitors={list} />
          <section aria-labelledby="incidents-heading" className="mt-14 max-w-3xl">
            <h2 id="incidents-heading" className="mb-5 text-lg font-semibold tracking-tight">
              Recent incidents
            </h2>
            <IncidentList incidents={(incidents.data ?? []).slice(0, 8)} showMonitor now={now} empty="No incidents recorded yet." />
          </section>
        </>
      )}
      {adding && <MonitorForm onClose={() => setAdding(false)} onSaved={(m) => void navigate(`/monitors/${m.id}`)} />}
    </>
  );
}

function headline(monitors: MonitorSummary[]): string {
  const down = monitors.filter((m) => m.status === 'down').length;
  const up = monitors.filter((m) => m.status === 'up').length;
  const total = monitors.length;
  if (down > 0) return total === 1 ? 'Your monitor is down.' : `${down} of ${total} monitors ${down === 1 ? 'is' : 'are'} down.`;
  if (up === 0) return 'Waiting for the first checks.';
  if (up === total) return total === 1 ? 'Your monitor is up.' : `All ${total} monitors are up.`;
  return `${up} of ${total} monitors are up, the rest are still being checked.`;
}

function Overview({ monitors, now, action }: { monitors: MonitorSummary[]; now: number; action: ReactNode }) {
  const down = monitors.filter((m) => m.status === 'down');
  const lastCheck = Math.max(0, ...monitors.map((m) => m.lastCheck?.checkedAt ?? 0));

  return (
    <section className="mb-10 grid items-end gap-6 md:grid-cols-[1fr_auto]">
      <div>
        <svg viewBox="0 0 600 48" className={`trace-draw mb-4 h-10 w-full max-w-xl ${down.length ? 'text-down' : 'text-ink'}`} aria-hidden>
          <path
            d="M0 30 H150 L162 30 L170 8 L180 44 L190 30 H330 L342 30 L350 14 L360 40 L368 30 H600"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        <h1 className="max-w-[22ch] text-4xl leading-[1.05] font-bold tracking-tight text-balance sm:text-5xl">{headline(monitors)}</h1>
        <p className="mt-3 text-ink-soft">
          {down.length > 0
            ? `${down.map((m) => m.name).join(', ')} ${down.length === 1 ? 'is' : 'are'} failing checks right now.`
            : 'Every monitor answered its last check.'}{' '}
          {lastCheck > 0 && `Last check ${formatAgo(lastCheck, now)}.`}
        </p>
      </div>
      <div>{action}</div>
    </section>
  );
}

function MonitorTable({ monitors }: { monitors: MonitorSummary[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-rule bg-sheet">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Monitors with their latest checks and uptime</caption>
        <thead className="border-b border-rule text-xs text-ink-faint">
          <tr>
            <th scope="col" className="w-full px-5 py-3 font-medium md:w-[30%]">Monitor</th>
            <th scope="col" className="hidden w-[32%] px-3 py-3 font-medium md:table-cell">Last 40 checks</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">Response</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">24 hours</th>
            <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell">7 days</th>
            <th scope="col" className="hidden px-5 py-3 text-right font-medium sm:table-cell">30 days</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {monitors.map((m) => (
            <tr key={m.id} className="relative transition-colors hover:bg-paper">
              <td className="max-w-0 px-5 py-4">
                <Link
                  to={`/monitors/${m.id}`}
                  className="flex items-center gap-3 font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ink"
                >
                  <StatusDot status={m.status} />
                  <span className="truncate">{m.name}</span>
                </Link>
                <p className="mt-0.5 truncate pl-5.5 text-xs text-ink-faint">{m.url}</p>
              </td>
              <td className="hidden px-3 py-2 md:table-cell">
                <Heartbeat points={m.recent} />
              </td>
              <td className={`px-3 py-4 text-right whitespace-nowrap ${m.lastCheck?.ok === false ? 'text-down' : ''}`}>
                {m.lastCheck ? (m.lastCheck.ok ? formatMs(m.lastCheck.latencyMs) : 'Failed') : 'Pending'}
              </td>
              <UptimeCell value={m.uptime.day} />
              <UptimeCell value={m.uptime.week} className="hidden sm:table-cell" />
              <UptimeCell value={m.uptime.month} className="hidden pr-5 sm:table-cell" />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CELL_TONE: Record<UptimeTone, string> = { good: '', degraded: 'text-wait', poor: 'text-down', none: 'text-ink-faint' };

function UptimeCell({ value, className = '' }: { value: number | null; className?: string }) {
  return <td className={`px-3 py-4 text-right whitespace-nowrap ${CELL_TONE[uptimeTone(value)]} ${className}`}>{value === null ? 'n/a' : formatPercent(value)}</td>;
}

function EmptyState({ action }: { action: ReactNode }) {
  return (
    <section className="chart-paper mx-auto max-w-2xl rounded-lg border border-rule px-8 py-14 text-center">
      <h1 className="text-3xl font-bold tracking-tight">Nothing is being watched yet.</h1>
      <p className="mx-auto mt-3 max-w-md text-ink-soft">
        Add the first URL you care about. Pulse checks it on a schedule, records response times and opens an incident when it stops
        answering.
      </p>
      <div className="mt-6 flex justify-center">{action}</div>
      <p className="mt-6 text-sm text-ink-faint">
        Want sample data instead? Run <code className="rounded bg-grid px-1.5 py-0.5 text-ink">npm run seed</code> and reload.
      </p>
    </section>
  );
}
