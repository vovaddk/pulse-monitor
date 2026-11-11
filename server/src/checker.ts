import type { CheckResult, Monitor } from './types.js';

export type CheckTarget = Pick<Monitor, 'url' | 'method' | 'timeoutMs' | 'expectedStatus' | 'keyword'>;

const USER_AGENT = 'pulse-monitor/0.1 (+https://github.com/vovaddk/pulse-monitor)';

/** Performs one HTTP check. Never throws: every failure becomes a failed CheckResult. */
export async function performCheck(target: CheckTarget, fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  let latencyMs: number | null = null;
  try {
    const res = await fetchImpl(target.url, {
      method: target.method,
      signal: AbortSignal.timeout(target.timeoutMs),
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT },
    });
    // Response time is measured to headers, like most uptime tools.
    latencyMs = elapsed();
    let body = '';
    if (target.keyword) body = await res.text();
    else await res.body?.cancel();

    if (res.status !== target.expectedStatus) {
      return { ok: false, statusCode: res.status, latencyMs, error: `Expected HTTP ${target.expectedStatus}, got ${res.status}` };
    }
    if (target.keyword && !body.includes(target.keyword)) {
      return { ok: false, statusCode: res.status, latencyMs, error: `Keyword "${target.keyword}" not found in response body` };
    }
    return { ok: true, statusCode: res.status, latencyMs, error: null };
  } catch (err) {
    return { ok: false, statusCode: null, latencyMs: latencyMs ?? elapsed(), error: describeError(err, target.timeoutMs) };
  }
}

function describeError(err: unknown, timeoutMs: number): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === 'TimeoutError') return `Timed out after ${timeoutMs} ms`;
  // undici wraps network errors as TypeError('fetch failed', { cause: { code: 'ENOTFOUND', ... } }).
  const cause = err.cause;
  if (cause instanceof Error) {
    const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : null;
    return code && !cause.message.includes(code) ? `${code}: ${cause.message}` : cause.message;
  }
  return err.message;
}
