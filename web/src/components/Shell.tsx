import { NavLink, Outlet } from 'react-router';
import { Brand } from './Brand';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${isActive ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'}`;

export function Shell() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-rule bg-sheet">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <Brand />
          <nav aria-label="Main" className="flex items-center gap-1">
            <NavLink to="/" end className={navClass}>
              Monitors
            </NavLink>
            <NavLink to="/status" className={navClass}>
              Status page
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 pt-10 pb-20">
        <Outlet />
      </main>
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-down/30 bg-down-soft px-4 py-3 text-sm">
      <p className="font-semibold text-down">Could not reach the Pulse API.</p>
      <p className="mt-1 text-ink-soft">
        {error.message}. Check that the server is running, then{' '}
        <button type="button" onClick={onRetry} className="font-semibold text-ink underline underline-offset-2">
          try again
        </button>
        .
      </p>
    </div>
  );
}
