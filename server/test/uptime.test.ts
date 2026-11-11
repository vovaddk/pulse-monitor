import { describe, expect, it } from 'vitest';
import { aggregateUptime, dailyBars, overallStatus, uptimePercent } from '../src/uptime.js';

describe('uptimePercent', () => {
  it('returns null when nothing was checked', () => {
    expect(uptimePercent(0, 0)).toBeNull();
  });

  it('computes the share of successful checks', () => {
    expect(uptimePercent(3, 4)).toBe(75);
    expect(uptimePercent(1, 3)).toBe(33.33);
  });

  it('never rounds a failure up to a perfect 100%', () => {
    expect(uptimePercent(99_999, 100_000)).toBe(99.99);
    expect(uptimePercent(100_000, 100_000)).toBe(100);
  });
});

describe('dailyBars', () => {
  const now = Date.UTC(2026, 10, 11, 0, 30); // just after midnight UTC

  it('returns one bar per day, oldest first, ending with today', () => {
    const bars = dailyBars([], 90, now);
    expect(bars).toHaveLength(90);
    expect(bars.at(-1)?.day).toBe('2026-11-11');
    expect(bars[0]?.day).toBe('2026-08-14');
    expect(bars.every((b) => b.uptime === null)).toBe(true);
  });

  it('fills days that have data and leaves gaps as null', () => {
    const bars = dailyBars(
      [
        { day: '2026-11-10', total: 1440, ok: 1440 },
        { day: '2026-11-11', total: 30, ok: 27 },
        { day: '2025-01-01', total: 10, ok: 0 }, // outside the window, ignored
      ],
      3,
      now,
    );
    expect(bars).toEqual([
      { day: '2026-11-09', uptime: null },
      { day: '2026-11-10', uptime: 100 },
      { day: '2026-11-11', uptime: 90 },
    ]);
  });
});

describe('aggregateUptime', () => {
  it('weights days by their number of checks rather than averaging percentages', () => {
    // 100% of 1000 checks and 0% of 10 checks is 99.00%, not 50%.
    expect(
      aggregateUptime([
        { day: '2026-11-10', total: 1000, ok: 1000 },
        { day: '2026-11-11', total: 10, ok: 0 },
      ]),
    ).toBe(99);
  });

  it('is null without data', () => {
    expect(aggregateUptime([])).toBeNull();
  });
});

describe('overallStatus', () => {
  it('reports unknown until some monitor has a verdict', () => {
    expect(overallStatus([])).toBe('unknown');
    expect(overallStatus(['pending', 'pending'])).toBe('unknown');
  });

  it('ignores pending monitors', () => {
    expect(overallStatus(['up', 'pending'])).toBe('operational');
    expect(overallStatus(['down', 'pending'])).toBe('major_outage');
  });

  it('distinguishes partial from major outages', () => {
    expect(overallStatus(['up', 'down', 'up'])).toBe('partial_outage');
    expect(overallStatus(['down', 'down'])).toBe('major_outage');
  });
});
