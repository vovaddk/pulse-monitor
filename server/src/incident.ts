import type { MonitorStatus } from './types.js';

export interface MonitorState {
  status: MonitorStatus;
  consecutiveFailures: number;
}

/** 'down' opens an incident, 'up' resolves the open one. */
export type Transition = 'down' | 'up' | null;

/**
 * Pure incident state machine. A monitor is declared down only after
 * `threshold` consecutive failures (filters out one-off blips) and recovers on
 * the first successful check.
 */
export function nextState(
  current: MonitorState,
  checkOk: boolean,
  threshold: number,
): { state: MonitorState; transition: Transition } {
  if (checkOk) {
    return {
      state: { status: 'up', consecutiveFailures: 0 },
      transition: current.status === 'down' ? 'up' : null,
    };
  }
  const consecutiveFailures = current.consecutiveFailures + 1;
  if (current.status !== 'down' && consecutiveFailures >= threshold) {
    return { state: { status: 'down', consecutiveFailures }, transition: 'down' };
  }
  return { state: { status: current.status, consecutiveFailures }, transition: null };
}
