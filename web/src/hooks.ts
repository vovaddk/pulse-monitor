import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface PollState<T> {
  data: T | undefined;
  error: Error | undefined;
  reload: () => void;
}

/**
 * Loads `load()` now and every `intervalMs`, skipping ticks while the tab is hidden.
 * Changing `key` refetches immediately (e.g. when a route param changes).
 */
export function usePoll<T>(load: () => Promise<T>, intervalMs: number, key: unknown = null): PollState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const loadRef = useRef(load);
  useLayoutEffect(() => {
    loadRef.current = load;
  });

  // Responses can arrive out of order (e.g. switching chart range quickly); only the latest request may win.
  const latestRequest = useRef(0);

  const reload = useCallback(() => {
    const request = ++latestRequest.current;
    const isLatest = () => request === latestRequest.current;
    loadRef.current().then(
      (value) => {
        if (!isLatest()) return;
        setData(value);
        setError(undefined);
      },
      (err: unknown) => {
        if (isLatest()) setError(err instanceof Error ? err : new Error(String(err)));
      },
    );
  }, []);

  useEffect(() => {
    reload();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [reload, intervalMs, key]);

  return { data, error, reload };
}

/** Current time, refreshed every `intervalMs`, for "x ago" labels and running durations. */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
