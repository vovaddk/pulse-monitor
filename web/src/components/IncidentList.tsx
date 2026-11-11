import type { Incident } from '@pulse/server/types';
import { formatDateTime, formatDuration } from '../format';

interface Props {
  incidents: Incident[];
  showMonitor?: boolean;
  empty: string;
  now: number;
}

/** Vertical timeline, newest first. Ongoing incidents are marked in red. */
export function IncidentList({ incidents, showMonitor = false, empty, now }: Props) {
  if (incidents.length === 0) return <p className="text-sm text-ink-soft">{empty}</p>;

  return (
    <ol className="relative border-l border-rule">
      {incidents.map((incident) => {
        const ongoing = incident.resolvedAt === null;
        const duration = formatDuration((incident.resolvedAt ?? now) - incident.startedAt);
        return (
          <li key={incident.id} className="relative pb-6 pl-5 last:pb-0">
            <span
              aria-hidden
              className={`absolute top-1.5 -left-[5px] size-[9px] rounded-full ring-4 ring-paper ${ongoing ? 'bg-down' : 'bg-ink-faint'}`}
            />
            <p className="text-sm font-semibold">
              {showMonitor && <span>{incident.monitorName} </span>}
              <span className={ongoing ? 'text-down' : 'text-ink-soft'}>
                {ongoing ? `Down for ${duration} and counting` : `Down for ${duration}`}
              </span>
            </p>
            <p className="mt-0.5 text-sm text-ink-soft">
              <time dateTime={new Date(incident.startedAt).toISOString()}>{formatDateTime(incident.startedAt)}</time>
              {incident.resolvedAt !== null && (
                <>
                  {' to '}
                  <time dateTime={new Date(incident.resolvedAt).toISOString()}>{formatDateTime(incident.resolvedAt)}</time>
                </>
              )}
            </p>
            <p className="mt-1 text-sm break-words text-ink">{incident.cause}</p>
          </li>
        );
      })}
    </ol>
  );
}
