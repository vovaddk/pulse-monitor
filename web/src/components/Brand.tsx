import { Link } from 'react-router';

export function Brand({ to = '/', suffix }: { to?: string; suffix?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 rounded-md text-lg font-bold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" className="fill-ink" />
        <path
          d="M4 17h6l2.5-7 4 13 3-9 1.5 3H28"
          fill="none"
          className="stroke-paper"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>
        Pulse{suffix && <span className="font-medium text-ink-soft"> {suffix}</span>}
      </span>
    </Link>
  );
}
