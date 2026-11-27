# Pulse

A self-hosted uptime monitor with a public status page, built on Node 24's built-in SQLite. One process, one database file, no accounts.

[![CI](https://github.com/vovaddk/pulse-monitor/actions/workflows/ci.yml/badge.svg)](https://github.com/vovaddk/pulse-monitor/actions/workflows/ci.yml)

![Dashboard](docs/dashboard.png)

| Monitor detail | Public status page |
| --- | --- |
| ![Monitor detail](docs/monitor-detail.png) | ![Status page](docs/status-page.png) |

## Features

- **HTTP monitors**: URL, method (GET, HEAD, POST), interval from 30 seconds to 1 hour, expected status code, timeout and an optional "response must contain" keyword.
- **Background scheduler**: one timer loop per monitor, never overlapping runs, staggered start-up after a restart.
- **Incident detection**: a monitor goes down after N consecutive failures (default 2) and recovers on the first success. Incidents are stored with their cause and duration.
- **Dashboard**: live state of every monitor, a heartbeat trace of the last 40 checks, uptime for 24 hours, 7 days and 30 days, and a recent-incidents timeline.
- **Monitor detail**: response-time chart (24 h, 7 d, 30 d, downsampled server-side), failed checks marked on the chart, incident timeline and the latest raw checks.
- **Public status page** at `/status`: overall state banner, 90-day uptime bars per monitor and incidents from the last 14 days. It never exposes URLs or settings.
- **Webhooks**: an optional URL per monitor gets a JSON `POST` when the monitor goes down or recovers.
- **Retention**: raw checks are pruned after 30 days (configurable). Daily rollups are kept for 90 days, so the status page outlives raw retention.
- **Seed script** with five demo monitors and synthetic history, so a fresh install has something to look at.

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Runtime | Node 24 | `node:sqlite` and modern `fetch` are built in, so there are no native modules to compile. |
| Storage | `node:sqlite` (SQLite, WAL mode) | A single file is the right size for a self-hosted monitor; synchronous queries keep the data layer simple. |
| API | Hono + `@hono/node-server` | Small, typed, Web-standard `Request`/`Response`, and `app.request()` makes route tests trivial. |
| Validation | zod 4 via `@hono/zod-validator` | One schema validates the API input and produces per-field errors the form displays. |
| Frontend | React 19 + Vite + TypeScript | Fast dev loop, the router and chart bundle are split so the dashboard stays light. |
| Styling | Tailwind CSS 4 | Design tokens live in one `@theme` block; no component library. |
| Charts | Recharts 3 | Declarative SVG charts; the heartbeat trace and status bars are hand-drawn SVG/CSS. |
| Tests | Vitest | Fake timers for the scheduler, in-memory SQLite for the API. |

## Architecture

```mermaid
flowchart LR
  subgraph server["Node 24 process"]
    scheduler["Scheduler<br/>one timer loop per monitor"] --> runner["Check runner"]
    runner --> checker["performCheck<br/>fetch, timeout, keyword"]
    runner --> machine["Incident state machine<br/>pure nextState()"]
    runner --> db[("SQLite<br/>node:sqlite")]
    runner --> webhook["Webhook POST"]
    api["Hono REST API<br/>zod validation"] --> db
    api --> scheduler
    prune["Hourly retention prune"] --> db
  end
  dashboard["React dashboard"] -->|"/api"| api
  status["Public /status page"] -->|"/api/status"| api
  checker -->|HTTP| targets["Monitored URLs"]
  webhook -->|JSON| hook["Your webhook endpoint"]
```

How a check flows:

1. The **scheduler** fires a monitor's timer. The next run is armed only after this one settles, so a slow endpoint can never stack up concurrent checks. The wait is shortened by the check's own duration, so runs stay one interval apart instead of drifting.
2. The **runner** calls `performCheck`, which never throws: timeouts, DNS failures, wrong status codes and missing keywords all become a failed result with a readable error.
3. The pure **state machine** (`nextState`) turns the current monitor state plus the result into a new state and an optional `down` or `up` transition.
4. `applyCheck` writes the check, bumps the daily rollup, updates the monitor state and opens or resolves the incident in **one SQLite transaction**.
5. On a transition, the runner posts the **webhook**. Webhook failures are logged and never fail the check.

Data model: `monitors`, `checks` (raw results, pruned after `RETENTION_DAYS`), `daily_stats` (per-day totals that power the 90-day bars) and `incidents`.

## Getting started

Requires Node 24 or newer.

```bash
npm install
npm run seed     # optional: five demo monitors with 90 days of synthetic history
npm run dev      # API on http://localhost:3001, dashboard on http://localhost:5173
```

The status page is at http://localhost:5173/status in development.

The server schedules monitors from the database when it starts, and monitors added through the API or dashboard are scheduled immediately. The seed script writes to the database directly, so if you seed while the server is running, restart the server afterwards.

For production, build once and run a single process that serves both the API and the dashboard:

```bash
npm run build
npm start        # http://localhost:3001
```

### Docker

```bash
docker compose up -d --build
# optional demo data; restart so the running server schedules the seeded monitors
docker compose exec pulse node server/dist/seed.js && docker compose restart pulse
```

The database lives in the `pulse-data` volume at `/data/pulse.db`. Inside the container the app listens on all interfaces (`HOST=0.0.0.0`), but the compose file publishes the port on the host's loopback only (`127.0.0.1:3001`). CI builds the image and checks that the container answers on `/api/health` (the `docker` job in `.github/workflows/ci.yml`).

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | HTTP port. |
| `HOST` | `127.0.0.1` | Interface to bind. Loopback by default; see [Security](#security) before changing it. |
| `DB_PATH` | `server/data/pulse.db` | SQLite file; created on first start. |
| `WEB_DIST` | `web/dist` | Built dashboard to serve. If missing, the server runs API-only. |
| `RETENTION_DAYS` | `30` | Days of raw checks to keep, from 30 to 365. The minimum is 30 because the 7-day and 30-day uptime figures and the 30-day response-time chart are computed from raw checks. |

### Security

Pulse has no authentication yet. Anyone who can reach the port can read the dashboard and create, edit or delete monitors. Monitors make HTTP requests from the server, so an exposed instance could be used to probe hosts on its network, including internal services and cloud metadata endpoints. Internal URLs are deliberately not blocked, because watching internal services is a normal use of a self-hosted monitor.

That is why the server binds to `127.0.0.1` by default and the compose file publishes on loopback only. To share the dashboard or the status page, put Pulse behind a reverse proxy that adds authentication (and expose only `/status` and `/api/status` publicly), or run it on a network you trust.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API (`node --watch` with the tsx loader) and the Vite dev server together. |
| `npm run build` | Builds the dashboard (`web/dist`) and compiles the server (`server/dist`). |
| `npm start` | Runs the compiled server, which also serves the dashboard. |
| `npm run seed` | Adds demo monitors if the database is empty. Pass `-- --no-history` to skip synthetic history. |
| `npm run lint` | ESLint (flat config, type-aware rules, React hooks rules). |
| `npm run typecheck` | `tsc --noEmit` for both workspaces, strict mode. |
| `npm test` | Vitest suite for the server. |

## Testing

```bash
npm test
```

The suite covers the parts where bugs would be silent:

- **Uptime math** (`uptime.test.ts`): truncation so a failure never shows as 100%, check-weighted aggregation, UTC day bars with gaps, overall status rules.
- **Incident state machine** (`incident.test.ts`): threshold handling, blips below the threshold, one `down` per outage, recovery; plus the runner end to end with a fake `fetch`: incidents open and resolve in the database, webhooks fire, a failing webhook does not break checks, a result is discarded if the monitor was deleted or its URL, method, timeout, expected status or keyword changed while the check was in flight.
- **Scheduler** (`scheduler.test.ts`, fake timers): interval cadence without drift, start-up delay, no overlapping runs when a check is slower than its interval, rescheduling while a check is in flight, error isolation, `stop()`.
- **HTTP checks** (`checker.test.ts`): against a real local HTTP server for status codes, keywords, timeouts and connection errors.
- **API routes** (`api.test.ts`, in-memory SQLite): validation errors per field, create/update/delete with scheduler calls, cascade deletes, uptime windows, latency bucketing, the status page not leaking URLs or webhooks, retention pruning.
- **Static serving** (`static.test.ts`): built files are served, client-side routes fall back to `index.html`, missing files such as stale `/assets/*.js` return 404 instead of HTML.

## API overview

All endpoints are under `/api` and speak JSON. Validation errors return `400` with `{ error, fieldErrors }`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness check. |
| `GET` | `/monitors` | All monitors with state, uptime (24 h, 7 d, 30 d), last check and the last 40 latencies. |
| `POST` | `/monitors` | Create a monitor. Starts checking immediately. |
| `GET` | `/monitors/:id` | One monitor with the same summary fields. |
| `PUT` | `/monitors/:id` | Replace a monitor's settings and reschedule it. |
| `DELETE` | `/monitors/:id` | Delete a monitor with its checks and incidents. |
| `GET` | `/monitors/:id/checks?limit=50` | Latest raw checks. |
| `GET` | `/monitors/:id/latency?range=24h` | Response time buckets for `24h`, `7d` or `30d`. |
| `GET` | `/incidents?monitorId=&limit=50` | Incidents, newest first. |
| `GET` | `/status` | Public status page data: overall state, 90-day bars, recent incidents. |

Example:

```bash
curl -X POST http://localhost:3001/api/monitors \
  -H 'content-type: application/json' \
  -d '{"name":"Docs","url":"https://example.com","intervalSeconds":60,"keyword":"Example Domain"}'
```

Webhook payload:

```json
{
  "event": "monitor.down",
  "monitor": { "id": 5, "name": "Checkout API", "url": "https://api.example.com/health" },
  "incident": { "id": 12, "monitorId": 5, "monitorName": "Checkout API", "startedAt": 1794378929000, "resolvedAt": null, "cause": "Expected HTTP 200, got 503" },
  "timestamp": 1794378929000
}
```

## Project structure

```
pulse-monitor/
├── server/                 Hono API, scheduler and SQLite storage
│   ├── src/
│   │   ├── index.ts        entry point: wiring, retention timer, graceful shutdown
│   │   ├── app.ts          REST routes and static/SPA serving
│   │   ├── scheduler.ts    per-monitor timer loops
│   │   ├── runner.ts       check, persist, detect incidents, notify
│   │   ├── checker.ts      one HTTP check
│   │   ├── incident.ts     pure incident state machine
│   │   ├── uptime.ts       uptime math and status bars
│   │   ├── repo.ts         all SQL
│   │   ├── db.ts           schema and transactions
│   │   ├── schemas.ts      zod request schemas
│   │   ├── webhook.ts      webhook delivery
│   │   ├── config.ts       environment parsing
│   │   ├── seed.ts         demo data
│   │   └── types.ts        API types shared with the web app
│   └── test/               Vitest suites
├── web/                    React dashboard and status page
│   └── src/
│       ├── pages/          Dashboard, MonitorDetail, StatusPage
│       ├── components/     heartbeat trace, uptime bars, chart, form, incidents
│       ├── api.ts          typed API client
│       ├── hooks.ts        polling and clock hooks
│       └── format.ts       number, time and uptime formatting
├── docs/                   screenshots
├── Dockerfile
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Roadmap

- **Authentication** for the dashboard and write endpoints, so the status page can be exposed without a reverse proxy (see [Security](#security)).
- **More check types**: TCP port, TLS certificate expiry and DNS.
- **Multi-region checks** to tell a real outage from a network problem near the monitor.
- **Schema migrations** with a version table, before the data model changes for the first time.

## License

[MIT](LICENSE) © 2026 Vova Dudnyk
