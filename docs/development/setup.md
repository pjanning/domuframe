# Development setup

Requirements: Node.js 24 LTS (tested with 24.13.0), npm 11; optionally
Docker for container builds. All commands run in `domuframe/`.

```sh
cd domuframe
npm ci
npm run dev          # restarts on changes in src/, public/, locales/
```

- Display: <http://127.0.0.1:8090/display/flur> (portrait profile) and
  <http://127.0.0.1:8090/display/kueche> (landscape, starts in standby)
- Admin: <http://127.0.0.1:8099/>

The first start creates `domuframe/.dev-data/settings.yaml` (git-ignored)
from the example. Data is synthetic (mock adapter).

## Environment variables (development runtime only)
All `DOMUFRAME_*` development variables are **rejected** in the Home
Assistant app runtime (detected via `SUPERVISOR_TOKEN`).

| Variable | Default | Purpose |
|---|---|---|
| `DOMUFRAME_DATA_DIR` | `.dev-data` | data directory |
| `DOMUFRAME_SETTINGS` | `<data>/settings.yaml` | explicit settings file (never seeded) |
| `DOMUFRAME_BIND_HOST` | `127.0.0.1` | display listener address; `0.0.0.0` to test with a tablet in the LAN |
| `DOMUFRAME_DISPLAY_PORT` / `DOMUFRAME_ADMIN_PORT` | from settings | port overrides |
| `DOMUFRAME_ADMIN_ALLOW` | `loopback` | `any` only for Docker Compose (host binding restricts access) |
| `DOMUFRAME_FAKE_NOW` | – | ISO timestamp the clock starts at, e.g. `2026-12-01T17:26:00+01:00` |
| `DOMUFRAME_HA_URL` / `DOMUFRAME_HA_TOKEN` | – | live Home Assistant for `homeAssistant.mode: standalone` (long-lived token of a dedicated, non-admin HA user; never commit it) |
| `DOMUFRAME_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` (allowed in both runtimes) |

Example for a tablet test in the LAN (trusted network only):

```sh
DOMUFRAME_BIND_HOST=0.0.0.0 npm start
```

## Docker Compose (mock data)

```sh
docker compose up --build      # from the repository root
```

Ports are bound to `127.0.0.1` on the host. The container runs read-only
with all capabilities dropped; settings live in the `domuframe-dev-data`
volume.

## Simulating the app runtime locally

```sh
docker build -t domuframe:local domuframe
docker run --rm -e SUPERVISOR_TOKEN=dummy -p 127.0.0.1:8090:8090 -p 127.0.0.1:8099:8099 --tmpfs /data domuframe:local
```

The admin listener then answers 403 because requests do not come from the
Supervisor ingress address — this is expected.

## Project layout
See [docs/ARCHITECTURE.md](../ARCHITECTURE.md) ("Implemented tree") and the
ADRs in [docs/adr](../adr).
