import type { MonitorStatus } from '@pulse/server/types';

const DOT: Record<MonitorStatus, string> = {
  up: 'bg-up',
  down: 'bg-down down-beat',
  pending: 'bg-wait',
};

const LABEL: Record<MonitorStatus, string> = {
  up: 'Up',
  down: 'Down',
  pending: 'Pending',
};

const TEXT: Record<MonitorStatus, string> = {
  up: 'text-up',
  down: 'text-down',
  pending: 'text-wait',
};

export function StatusDot({ status, className = '' }: { status: MonitorStatus; className?: string }) {
  return <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full ${DOT[status]} ${className}`} />;
}

export function StatusLabel({ status }: { status: MonitorStatus }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-semibold ${TEXT[status]}`}>
      <StatusDot status={status} />
      {LABEL[status]}
    </span>
  );
}
