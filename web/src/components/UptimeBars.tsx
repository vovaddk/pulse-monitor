import type { DailyBar } from '@pulse/server/types';
import { useState } from 'react';
import { formatDay, formatPercent, type UptimeTone, uptimeTone } from '../format';

const BAR_COLOR: Record<UptimeTone, string> = { good: 'bg-up', degraded: 'bg-wait', poor: 'bg-down', none: 'bg-rule' };

const describe = (bar: DailyBar) =>
  `${formatDay(bar.day)}: ${bar.uptime === null ? 'no data recorded' : `${formatPercent(bar.uptime)} uptime`}`;

/**
 * One bar per day. Hovering a bar shows that day in the caption; assistive tech
 * gets a single summary instead of 90 separate stops.
 */
export function UptimeBars({ bars, uptime }: { bars: DailyBar[]; uptime: number | null }) {
  const [active, setActive] = useState<DailyBar | null>(null);
  const first = bars[0];
  const badDays = bars.filter((b) => b.uptime !== null && b.uptime < 99).length;
  const summary = `${formatPercent(uptime)} uptime over ${bars.length} days, ${badDays === 0 ? 'no days' : badDays === 1 ? '1 day' : `${badDays} days`} below 99%`;

  return (
    <div>
      <div role="img" aria-label={summary} className="flex h-9 items-stretch gap-px sm:gap-[2px]" onMouseLeave={() => setActive(null)}>
        {bars.map((bar) => (
          <span
            key={bar.day}
            title={describe(bar)}
            onMouseEnter={() => setActive(bar)}
            className={`flex-1 rounded-[2px] transition-opacity hover:opacity-70 ${BAR_COLOR[uptimeTone(bar.uptime)]}`}
          />
        ))}
      </div>
      <div aria-hidden className="mt-2 flex justify-between gap-4 text-xs text-ink-faint">
        {active ? (
          <span className="text-ink">{describe(active)}</span>
        ) : (
          <>
            <span>{first ? formatDay(first.day) : ''}</span>
            <span className="text-ink-soft">{formatPercent(uptime)} over {bars.length} days</span>
            <span>Today</span>
          </>
        )}
      </div>
    </div>
  );
}
