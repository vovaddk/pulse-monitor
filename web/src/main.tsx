import './index.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { Shell } from './components/Shell';
import { Dashboard } from './pages/Dashboard';
import { StatusPage } from './pages/StatusPage';

// The chart library is only needed on the detail page, so keep it out of the main bundle.
const MonitorDetail = lazy(() => import('./pages/MonitorDetail').then((m) => ({ default: m.MonitorDetail })));

function NotFound() {
  return (
    <section>
      <h1 className="text-3xl font-bold tracking-tight">This page does not exist.</h1>
      <Link to="/" className="mt-4 inline-block font-semibold underline underline-offset-2">
        Go to your monitors
      </Link>
    </section>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/status" element={<StatusPage />} />
        <Route element={<Shell />}>
          <Route index element={<Dashboard />} />
          <Route
            path="/monitors/:id"
            element={
              <Suspense fallback={<p className="text-ink-soft">Loading monitor</p>}>
                <MonitorDetail />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
