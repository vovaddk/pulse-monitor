import type { OverallStatus, StatusPage as StatusPageData } from '@pulse/server/types';
import { useEffect } from 'react';
import { api } from '../api';
import { Brand } from '../components/Brand';
import { IncidentList } from '../components/IncidentList';
import { StatusLabel } from '../components/Status';
import { UptimeBars } from '../components/UptimeBars';
import { formatAgo } from '../format';
import { useNow, usePoll } from '../hooks';

const BANNER: Record<OverallStatus, { text: string; tone: string }> = {
  operational: { text: 'All systems operational', tone: 'bg-up text-paper' },
  partial_outage: { text: 'Some systems are down', tone: 'bg-wait text-paper' },
  major_outage: { text: 'Major outage', tone: 'bg-down text-paper' },
  unknown: { text: 'Waiting for the first checks', tone: 'bg-ink-soft text-paper' },
};

/** Public, read-only page. It only ever shows monitor names, never URLs or settings. */
export function StatusPage() {
  const status = usePoll(api.status, 30_000);
  const now = useNow();

  useEffect(() => {
    document.title = 'Status | Pulse';
    return () => {
      document.title = 'Pulse';
    };
  }, []);

  return (
    <div className="min-h-dvh">
      <div className="mx-auto max-w-3xl px-5 pt-10 pb-20">
        <header className="mb-10">
          <Brand to="/status" suffix="status" />
        </header>
        {status.data ? (
          <Content page={status.data} now={now} />
        ) : status.error ? (
          <p role="alert" className="text-down">
            Status is unavailable right now. The page retries every 30 seconds.
          </p>
        ) : (
          <p className="text-ink-soft">Loading status</p>
        )}
        <footer className="mt-16 border-t border-rule pt-5 text-sm text-ink-faint">Monitored with Pulse, a self-hosted uptime monitor.</footer>
      </div>
    </div>
  );
}

function Content({ page, now }: { page: StatusPageData; now: number }) {
  const banner = BANNER[page.overall];
  return (
    <>
      <section aria-live="polite" className={`rounded-lg px-6 py-5 ${banner.tone}`}>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{banner.text}</h1>
        <p className="mt-1 text-sm opacity-85">Updated {formatAgo(page.generatedAt, now)}</p>
      </section>

      <section aria-labelledby="services-heading" className="mt-10">
        <h2 id="services-heading" className="sr-only">
          Services
        </h2>
        {page.monitors.length === 0 ? (
          <p className="text-ink-soft">No services are being monitored yet.</p>
        ) : (
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-sheet">
            {page.monitors.map((m) => (
              <li key={m.id} className="px-6 py-5">
                <div className="mb-3 flex items-baseline justify-between gap-4">
                  <h3 className="font-semibold">{m.name}</h3>
                  <StatusLabel status={m.status} />
                </div>
                <UptimeBars bars={m.bars} uptime={m.uptime90} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="past-heading" className="mt-14">
        <h2 id="past-heading" className="mb-5 text-lg font-semibold tracking-tight">
          Incidents in the last 14 days
        </h2>
        <IncidentList incidents={page.incidents} showMonitor now={now} empty="No incidents in the last 14 days." />
      </section>
    </>
  );
}
