export interface SchedulerOptions {
  runCheck: (monitorId: number) => Promise<void>;
  onError?: (monitorId: number, err: unknown) => void;
}

interface Job {
  intervalMs: number;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Runs one check loop per monitor. Each run is re-armed only after the previous
 * one settles (setTimeout chaining), so a slow endpoint can never pile up
 * overlapping checks, and rescheduling waits for an in-flight run to finish.
 * Runs start one interval apart; a check slower than its interval is followed
 * immediately by the next one.
 */
export class Scheduler {
  private readonly jobs = new Map<number, Job>();
  private readonly running = new Map<number, Promise<void>>();

  constructor(private readonly options: SchedulerOptions) {}

  schedule(monitorId: number, intervalSeconds: number, firstRunInMs = 0): void {
    this.unschedule(monitorId);
    const job: Job = { intervalMs: intervalSeconds * 1000 };
    this.jobs.set(monitorId, job);
    const inFlight = this.running.get(monitorId);
    if (inFlight) void inFlight.then(() => this.arm(monitorId, job, firstRunInMs));
    else this.arm(monitorId, job, firstRunInMs);
  }

  unschedule(monitorId: number): void {
    clearTimeout(this.jobs.get(monitorId)?.timer);
    this.jobs.delete(monitorId);
  }

  stop(): void {
    for (const id of [...this.jobs.keys()]) this.unschedule(id);
  }

  isScheduled(monitorId: number): boolean {
    return this.jobs.has(monitorId);
  }

  private arm(monitorId: number, job: Job, delayMs: number): void {
    if (this.jobs.get(monitorId) !== job) return; // replaced or removed meanwhile
    job.timer = setTimeout(() => void this.tick(monitorId, job), delayMs);
  }

  private async tick(monitorId: number, job: Job): Promise<void> {
    const startedAt = Date.now();
    const run = Promise.resolve()
      .then(() => this.options.runCheck(monitorId))
      .catch((err: unknown) => this.options.onError?.(monitorId, err));
    this.running.set(monitorId, run);
    await run;
    this.running.delete(monitorId);
    // Count the check's own duration against the interval so the cadence does not drift.
    this.arm(monitorId, job, Math.max(0, job.intervalMs - (Date.now() - startedAt)));
  }
}
