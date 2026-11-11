import type { LatencyPoint } from '@pulse/server/types';
import { formatMs } from '../format';

const SLOTS = 40;
const STEP = 12;
const HEIGHT = 36;
const BASE = 24;

/**
 * Draws the latest checks as an ECG-style trace: one beat per check, spike
 * height relative to the slowest check shown, failed checks as red drops.
 */
export function Heartbeat({ points }: { points: LatencyPoint[] }) {
  const shown = points.slice(-SLOTS);
  const offset = SLOTS - shown.length; // right-align so the newest check is always at the edge
  const slowest = Math.max(1, ...shown.filter((p) => p.ok).map((p) => p.latencyMs));

  let trace = `M${offset * STEP} ${BASE}`;
  const drops: string[] = [];
  shown.forEach((p, i) => {
    const x = (offset + i) * STEP;
    if (!p.ok) {
      drops.push(`M${x + 6} ${BASE - 10} V${BASE + 9}`);
      trace += ` H${x + STEP}`;
      return;
    }
    const h = 3 + 15 * (p.latencyMs / slowest);
    trace += ` L${x + 3} ${BASE} L${x + 5} ${(BASE - h).toFixed(1)} L${x + 7} ${BASE + 3} L${x + 9} ${BASE} L${x + STEP} ${BASE}`;
  });

  const failed = shown.length - shown.filter((p) => p.ok).length;
  const label = shown.length
    ? `Last ${shown.length} checks: ${failed} failed, slowest ${formatMs(slowest)}`
    : 'No checks yet';

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${SLOTS * STEP} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="h-9 w-full"
    >
      <title>{label}</title>
      {offset > 0 && (
        <path d={`M0 ${BASE} H${offset * STEP}`} className="stroke-rule" strokeWidth={1.5} strokeDasharray="2 4" fill="none" />
      )}
      <path
        d={trace}
        className="stroke-ink"
        strokeWidth={1.5}
        strokeLinejoin="round"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
      {drops.length > 0 && (
        <path
          d={drops.join(' ')}
          className="stroke-down"
          strokeWidth={3}
          strokeLinecap="round"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
