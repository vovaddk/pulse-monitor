import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scheduler } from '../src/scheduler.js';

describe('Scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs a check immediately and then every interval', async () => {
    const runCheck = vi.fn(() => Promise.resolve());
    const scheduler = new Scheduler({ runCheck });
    scheduler.schedule(1, 30);

    await vi.advanceTimersByTimeAsync(0);
    expect(runCheck).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(runCheck).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(runCheck).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runCheck).toHaveBeenCalledTimes(4);
    expect(runCheck).toHaveBeenCalledWith(1);
  });

  it('honours the first-run delay used to stagger start-up', async () => {
    const runCheck = vi.fn(() => Promise.resolve());
    new Scheduler({ runCheck }).schedule(1, 60, 5_000);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(runCheck).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(runCheck).toHaveBeenCalledTimes(1);
  });

  it('never overlaps runs when a check is slower than its interval', async () => {
    let active = 0;
    let maxActive = 0;
    const runCheck = vi.fn(async () => {
      maxActive = Math.max(maxActive, ++active);
      await new Promise((resolve) => setTimeout(resolve, 45_000)); // slower than the 30 s interval
      active--;
    });
    new Scheduler({ runCheck }).schedule(1, 30);

    await vi.advanceTimersByTimeAsync(0); // run 1 starts
    await vi.advanceTimersByTimeAsync(44_999); // the 30 s mark passes while run 1 is still going
    expect(runCheck).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); // run 1 ends at 45 s; it is overdue, so run 2 is armed with no delay
    await vi.advanceTimersByTimeAsync(1); // well short of another 30 s interval
    expect(runCheck).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  it('keeps a steady cadence by subtracting the check duration from the wait', async () => {
    const startedAt: number[] = [];
    const runCheck = vi.fn(async () => {
      startedAt.push(Date.now());
      await new Promise((resolve) => setTimeout(resolve, 10_000)); // each check takes 10 s
    });
    const t0 = Date.now();
    new Scheduler({ runCheck }).schedule(1, 30);

    await vi.advanceTimersByTimeAsync(90_000);
    expect(startedAt.map((t) => t - t0)).toEqual([0, 30_000, 60_000, 90_000]);
  });

  it('stops running after unschedule', async () => {
    const runCheck = vi.fn(() => Promise.resolve());
    const scheduler = new Scheduler({ runCheck });
    scheduler.schedule(1, 30);
    await vi.advanceTimersByTimeAsync(0);
    scheduler.unschedule(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(runCheck).toHaveBeenCalledTimes(1);
    expect(scheduler.isScheduled(1)).toBe(false);
  });

  it('does not re-arm a monitor that was removed while its check was in flight', async () => {
    let finish: () => void = () => undefined;
    const runCheck = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const scheduler = new Scheduler({ runCheck });
    scheduler.schedule(1, 30);
    await vi.advanceTimersByTimeAsync(0);

    scheduler.unschedule(1);
    finish();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(runCheck).toHaveBeenCalledTimes(1);
  });

  it('applies a new interval on reschedule, after the in-flight run settles', async () => {
    let finish: () => void = () => undefined;
    const runCheck = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const scheduler = new Scheduler({ runCheck });
    scheduler.schedule(1, 30);
    await vi.advanceTimersByTimeAsync(0);

    scheduler.schedule(1, 120); // edit while run 1 is still in flight
    await vi.advanceTimersByTimeAsync(0);
    expect(runCheck).toHaveBeenCalledTimes(1); // waits instead of overlapping

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(runCheck).toHaveBeenCalledTimes(2); // rescheduled run starts right after
    finish();
    await vi.advanceTimersByTimeAsync(119_999);
    expect(runCheck).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(runCheck).toHaveBeenCalledTimes(3);
  });

  it('keeps the loop alive when a check throws and reports the error', async () => {
    const onError = vi.fn();
    const runCheck = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);
    new Scheduler({ runCheck, onError }).schedule(7, 30);

    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith(7, expect.objectContaining({ message: 'boom' }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runCheck).toHaveBeenCalledTimes(2);
  });

  it('stop() cancels every monitor', async () => {
    const runCheck = vi.fn(() => Promise.resolve());
    const scheduler = new Scheduler({ runCheck });
    scheduler.schedule(1, 30, 1_000);
    scheduler.schedule(2, 30, 1_000);
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runCheck).not.toHaveBeenCalled();
  });
});
