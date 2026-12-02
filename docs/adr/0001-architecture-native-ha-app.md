# ADR 0001 — Architecture: native Home Assistant app with two listeners
Status: Accepted
Date: 2026-12-01

## Context
DomuFrame must be a native Home Assistant (HA) app from the first commit
(AGENTS.md, PRODUCT.md §12), serve legacy tablets efficiently, keep the
Supervisor token server-side and separate administration from displays.

## Decision
- **One Supervisor-managed container**, build context `domuframe/`, no LXC,
  no host network, no extra privileges. Persistence only in `/data`.
- **Two HTTP listeners in one process**, each with its own router, security
  headers and access check (`src/http/display-server.js`,
  `src/http/admin-server.js`). They share services, never middleware or
  route registration:
  - `8099` ingress/admin: accepts only the Supervisor ingress source
    `172.30.32.2` in the app runtime (loopback in development); never
    published.
  - `8090` display: pages, scoped display API, assets; optionally mapped to
    the LAN by the user.
- **Layering with inward dependencies**:
  `lib` (pure helpers) ← `domain` (pure rules) ← `services` (cache, poller,
  snapshots, status) ← `http` (routes validate/authenticate) and `views`
  (escaped HTML). `adapters` isolate Home Assistant I/O. `app.js` wires,
  `main.js` handles the process lifecycle only.
- **Server-side rendering with regions**: the initial page contains all
  modes; the client refreshes named regions (header, month, week, …) and
  replaces only those whose hash changed. Dates, time zones and texts are
  computed on the server.
- **Deduplicated polling** into an in-memory cache; displays never trigger
  HA requests directly (except bounded, deduplicated on-demand calendar
  ranges for navigation).
- **Mock adapter first**: it returns HA REST response shapes so the domain
  is exercised exactly as with live data. Live adapters arrive in M2.

## Alternatives
- SPA rendering on the client: rejected; legacy WebViews, payload size and
  duplicated date logic.
- Separate containers for admin and display: rejected; HA apps are single
  containers and two listeners give the same isolation boundary.
- Lovelace/HA frontend on the display: rejected by PRODUCT.md (too heavy,
  token exposure).

## Consequences and risks
- The ingress source check depends on the Supervisor network address
  `172.30.32.2`; this must be re-verified on the target Supervisor (human
  gate M0).
- All rendering load is on the server; acceptable for household scale.
  Measured on a Windows development laptop over loopback (200 requests,
  mock data): page median 2.1 ms / p95 3.2 ms, view API median 0.5 ms.
  Not yet measured on Home Assistant hardware.

## Validation and rollback
Integration tests assert route separation in both directions, spoofed
ingress headers, and 403 for non-Supervisor sources; the CI container smoke
test checks 403 from outside the Supervisor network. Rollback: the app has
no external side effects; uninstalling removes it.
