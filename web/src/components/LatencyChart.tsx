import type { LatencyBucket, LatencyRange } from '@pulse/server/types';
import { Area, Bar, CartesianGrid, ComposedChart, Tooltip, type TooltipContentProps, XAxis, YAxis } from 'recharts';
import { formatDateTime, formatMs, formatTime } from '../format';

const INK = 'var(--color-ink)';
const FAINT = 'var(--color-ink-faint)';
const GRID = 'var(--color-grid)';
const DOWN = 'var(--color-down)';

function BucketTooltip({ active, payload }: TooltipContentProps) {
  const bucket = payload[0]?.payload as LatencyBucket | undefined;
  if (!active || !bucket) return null;
  return (
    <div className="rounded-md border border-rule bg-sheet px-3 py-2 text-sm shadow-lg shadow-ink/5">
      <p className="font-semibold">{formatDateTime(bucket.start)}</p>
      <p className="text-ink-soft">
        Average {formatMs(bucket.avgMs)}, slowest {formatMs(bucket.maxMs)}
      </p>
      <p className={bucket.failed ? 'text-down' : 'text-ink-soft'}>
        {bucket.failed ? `${bucket.failed} of ${bucket.total} checks failed` : `${bucket.total} checks, all passed`}
      </p>
    </div>
  );
}

/** Average response time per bucket, with failed-check counts as red bars along the bottom. */
export function LatencyChart({ buckets, range }: { buckets: LatencyBucket[]; range: LatencyRange }) {
  if (buckets.length === 0) {
    return (
      <div className="chart-paper grid h-64 place-items-center rounded-md border border-rule text-sm text-ink-soft">
        No checks in this range yet.
      </div>
    );
  }

  const tick = (t: number) => (range === '24h' ? formatTime(t) : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
  const maxFailed = Math.max(1, ...buckets.map((b) => b.failed));

  return (
    <div className="chart-paper rounded-md border border-rule p-2 pt-4">
      <ComposedChart
        responsive
        data={buckets}
        style={{ width: '100%', height: 256 }}
        margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
        accessibilityLayer
      >
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis
          dataKey="start"
          type="number"
          scale="time"
          domain={['dataMin', 'dataMax']}
          tickFormatter={tick}
          stroke={FAINT}
          tickLine={false}
          fontSize={12}
          minTickGap={40}
        />
        <YAxis yAxisId="ms" width="auto" tickFormatter={(v: number) => formatMs(v)} stroke={FAINT} tickLine={false} axisLine={false} fontSize={12} />
        <YAxis yAxisId="failed" orientation="right" hide domain={[0, maxFailed * 5]} />
        <Tooltip content={BucketTooltip} cursor={{ stroke: INK, strokeDasharray: '3 3' }} />
        <Bar yAxisId="failed" dataKey="failed" fill={DOWN} barSize={4} isAnimationActive={false} />
        <Area
          yAxisId="ms"
          dataKey="avgMs"
          type="monotone"
          stroke={INK}
          strokeWidth={1.75}
          fill={INK}
          fillOpacity={0.06}
          connectNulls={false}
          isAnimationActive={false}
          activeDot={{ r: 3.5, fill: INK, stroke: 'var(--color-sheet)', strokeWidth: 2 }}
        />
      </ComposedChart>
    </div>
  );
}
