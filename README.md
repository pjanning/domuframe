# DomuFrame

Your home. Your day. Your display.

DomuFrame is a native **Home Assistant app** for calm, lightweight household
displays: family calendars, contextual notices, weather and energy values,
plus a few approved action buttons. Old Android tablets are first-class
clients. Home Assistant is the data source; DomuFrame renders its own
minimal UI on the server, so even old WebViews stay fast (≈ 14 KiB gzip
initial load, ES5 client, no external requests).

*Deutsch: Benutzer-Dokumentation unter [docs/user/de](docs/user/de).*

> **Status: 0.10.0, experimental.** Running on Home Assistant OS with live
> data, device enrolment and action buttons on the reference installation.
> Not yet tested on the reference tablet; Google Cast is not available yet.
> See [docs/STATUS.md](docs/STATUS.md).

| Month (portrait 600×960) | Week | Standby | Landscape standby (1024×600) |
|---|---|---|---|
| ![Month view](docs/screenshots/flur-month-600x960.png) | ![Week view](docs/screenshots/flur-week-600x960.png) | ![Standby view](docs/screenshots/flur-standby-600x960.png) | ![Landscape standby](docs/screenshots/kueche-standby-1024x600.png) |

Screenshots use synthetic sample data. More: [docs/screenshots](docs/screenshots).

## Features
- **Month, week and standby views** for portrait and landscape, day agenda,
  calendar filter, idle-to-standby, night window, offline indicator.
- **Live Home Assistant data**: calendars (all-day, multi-day, DST-correct),
  weather with daily forecast, up to six sensor values per display.
- **Notice cards** from declarative rules: waste collection tomorrow,
  upcoming events, entity states, numeric thresholds with hysteresis and
  minimum duration, all/any combinations.
- **Several displays, one server**: per-display profiles, shared polling
  (no extra Home Assistant load per display).
- **Device enrolment** with a one-time code or **QR code**, revocable per
  device; displays never receive a Home Assistant token.
- **Action buttons** for approved targets only (scripts, scenes, lights,
  switches, input_booleans) with confirmation, cooldown and an action log.
- **Administration in the Home Assistant sidebar**: configuration editor
  that applies changes without restart, live preview, entity search,
  settings export/import.
- German and English UI.

## Installation (local app)
1. Copy the `domuframe/` folder to `/addons/domuframe/` on the Home Assistant
   host (e.g. with the Samba share app).
2. **Settings → Apps → App store → ⋮ → Check for updates**, install
   **DomuFrame** from **Local apps**, start it and enable **Show in sidebar**.
3. Enable the display port (**Network**, `8090/tcp`) and open
   `http://<home-assistant>:8090/display/flur` on a tablet.

DomuFrame starts with synthetic sample data; switch to your own data in the
admin page. Details: [installation](docs/user/installation.md),
[configuration](docs/user/configuration.md), [displays](docs/user/displays.md).
Once the repository is public it can also be added as an app repository
(`https://github.com/pjanning/domuframe`); prebuilt images follow with the
first release.

## Development
```sh
cd domuframe
npm ci
npm run dev          # http://127.0.0.1:8090/display/flur, admin http://127.0.0.1:8099/
npm run ci           # lint, tests, ES5/budget/manifest checks
npm run test:e2e     # browser tests (npx playwright install chromium first)
```
Docker Compose (mock data, localhost only): `docker compose up --build`.
See [docs/development](docs/development).

## Security in short
- Admin only through Home Assistant ingress; separate listeners and routers
  for admin and displays; the admin listener accepts only the Supervisor.
- Live data only for enrolled devices; device tokens stored as hashes.
- Home Assistant is read server-side; services are called only for
  allowlisted action buttons. Locks, covers and alarms are excluded.
- Strict CSP, no external resources, all text escaped on the server.
- Independent security review with all findings fixed (ADR 0014).
- Report vulnerabilities privately: [SECURITY.md](SECURITY.md). Threat model:
  [docs/SECURITY.md](docs/SECURITY.md).

## Documentation
| Topic | English | Deutsch |
|---|---|---|
| User guides | [docs/user](docs/user) | [docs/user/de](docs/user/de) |
| Development, testing, release | [docs/development](docs/development) | – |
| Architecture and decisions | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/adr](docs/adr) | – |
| Security and actions | [docs/SECURITY.md](docs/SECURITY.md), [docs/ACTIONS.md](docs/ACTIONS.md) | – |
| Product specification | – | [docs/PRODUCT.md](docs/PRODUCT.md) |
| Roadmap and status | [docs/ROADMAP.md](docs/ROADMAP.md), [docs/STATUS.md](docs/STATUS.md) | – |
| Engineering rules | [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md) | – |

## Licence
[MIT](LICENSE) © 2026 Patrick Janning. The `design/` folder contains an early
visual reference.
