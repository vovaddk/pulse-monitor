import { HTTP_METHODS, type HttpMethod, type Monitor, type MonitorInput } from '@pulse/server/types';
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { formatInterval } from '../format';
import { BUTTON, BUTTON_QUIET, INPUT } from './ui';

const INTERVALS = [30, 60, 120, 300, 600, 1800, 3600];
const THRESHOLDS = [1, 2, 3, 4, 5, 10];

const BLANK: MonitorInput = {
  name: '',
  url: 'https://',
  method: 'GET',
  intervalSeconds: 60,
  timeoutMs: 10_000,
  expectedStatus: 200,
  keyword: null,
  failureThreshold: 2,
  webhookUrl: null,
};

const toInput = (m: Monitor): MonitorInput => ({
  name: m.name,
  url: m.url,
  method: m.method,
  intervalSeconds: m.intervalSeconds,
  timeoutMs: m.timeoutMs,
  expectedStatus: m.expectedStatus,
  keyword: m.keyword,
  failureThreshold: m.failureThreshold,
  webhookUrl: m.webhookUrl,
});

interface Props {
  /** Monitor to edit; omit to create a new one. */
  monitor?: Monitor;
  onClose: () => void;
  onSaved: (monitor: Monitor) => void;
}

export function MonitorForm({ monitor, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<MonitorInput>(monitor ? toInput(monitor) : BLANK);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const set = <K extends keyof MonitorInput>(key: K, value: MonitorInput[K]) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError(undefined);
    try {
      const saved = monitor ? await api.updateMonitor(monitor.id, values) : await api.createMonitor(values);
      onSaved(saved);
    } catch (err) {
      const fieldErrors = err instanceof ApiError ? err.fieldErrors : {};
      setErrors(fieldErrors);
      setFormError(Object.keys(fieldErrors).length ? 'Fix the highlighted fields.' : err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const title = monitor ? `Edit ${monitor.name}` : 'Add a monitor';

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={title}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-rule bg-sheet p-0 text-ink shadow-2xl shadow-ink/20"
    >
      <form onSubmit={(e) => void submit(e)} noValidate className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <header className="border-b border-rule px-6 py-5">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <p className="mt-1 text-sm text-ink-soft">Pulse requests this URL on a schedule and records every result.</p>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          <Field label="Name" error={errors.name} wide>
            {(a) => <input {...a} value={values.name} onChange={(e) => set('name', e.target.value)} className={INPUT} autoFocus />}
          </Field>

          <Field label="URL" error={errors.url} wide>
            {(a) => <input {...a} type="url" value={values.url} onChange={(e) => set('url', e.target.value)} className={INPUT} />}
          </Field>

          <Field label="Method" error={errors.method}>
            {(a) => (
              <select {...a} value={values.method} onChange={(e) => set('method', e.target.value as HttpMethod)} className={INPUT}>
                {HTTP_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            )}
          </Field>

          <Field label="Check" error={errors.intervalSeconds}>
            {(a) => (
              <select {...a} value={values.intervalSeconds} onChange={(e) => set('intervalSeconds', Number(e.target.value))} className={INPUT}>
                {INTERVALS.map((s) => (
                  <option key={s} value={s}>
                    {formatInterval(s)}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field label="Expected status code" error={errors.expectedStatus}>
            {(a) => (
              <input
                {...a}
                type="number"
                min={100}
                max={599}
                value={Number.isNaN(values.expectedStatus) ? '' : values.expectedStatus}
                onChange={(e) => set('expectedStatus', e.target.valueAsNumber)}
                className={INPUT}
              />
            )}
          </Field>

          <Field label="Timeout in seconds" error={errors.timeoutMs}>
            {(a) => (
              <input
                {...a}
                type="number"
                min={1}
                max={30}
                value={Number.isNaN(values.timeoutMs) ? '' : values.timeoutMs / 1000}
                onChange={(e) => set('timeoutMs', Math.round(e.target.valueAsNumber * 1000))}
                className={INPUT}
              />
            )}
          </Field>

          <Field label="Response must contain" hint="Optional. Leave empty to check the status code only." error={errors.keyword} wide>
            {(a) => <input {...a} value={values.keyword ?? ''} onChange={(e) => set('keyword', e.target.value || null)} className={INPUT} />}
          </Field>

          <Field label="Mark as down after" hint="Consecutive failed checks before an incident opens." error={errors.failureThreshold}>
            {(a) => (
              <select {...a} value={values.failureThreshold} onChange={(e) => set('failureThreshold', Number(e.target.value))} className={INPUT}>
                {THRESHOLDS.map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? '1 failed check' : `${n} failed checks`}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field label="Notify URL" hint="Optional. Gets a JSON POST when the monitor goes down or recovers." error={errors.webhookUrl}>
            {(a) => (
              <input
                {...a}
                type="url"
                placeholder="https://"
                value={values.webhookUrl ?? ''}
                onChange={(e) => set('webhookUrl', e.target.value || null)}
                className={INPUT}
              />
            )}
          </Field>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-rule px-6 py-4">
          {formError && (
            <p role="alert" className="mr-auto text-sm text-down">
              {formError}
            </p>
          )}
          <button type="button" onClick={() => dialog.current?.close()} className={BUTTON_QUIET}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={BUTTON}>
            {saving ? 'Saving' : monitor ? 'Save changes' : 'Add monitor'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

interface FieldA11y {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

function Field({
  label,
  hint,
  error,
  wide = false,
  children,
}: {
  label: string;
  hint?: string;
  error: string[] | undefined;
  wide?: boolean;
  children: (a11y: FieldA11y) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  const a11y: FieldA11y = { id, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true } : {}) };

  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children(a11y)}
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-ink-faint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-xs font-medium text-down">
          {error.join(' ')}
        </p>
      )}
    </div>
  );
}
