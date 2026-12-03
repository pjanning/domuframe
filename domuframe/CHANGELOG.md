# Changelog

All notable changes to the DomuFrame Home Assistant app. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## 0.10.0 — 2026-12-02 (unreleased, experimental)

### Added
- QR code for device enrolment in the admin page: scan with the tablet
  camera, the enrolment form opens prefilled. New optional setting
  `server.displayBaseUrl` (address tablets use to reach the display port).
- In-house QR encoder (no runtime dependency), verified with an independent
  decoder in the tests.

### Changed
- Documentation prepared for publication (README, status report, German
  user docs, issue and pull request templates).
- GitHub Actions pinned to commit SHAs (guarded by a test); image labels
  for licence, version and source repository; the manifest check accepts
  `image: ghcr.io/<owner>/{arch}-domuframe` for prebuilt images.

## 0.9.0 — 2026-12-02 (unreleased, experimental)

Fixes from the security review (ADR 0014).

### Changed (action buttons, live data)
- **Actions over plain HTTP are refused** (`insecure_transport`) unless the
  request comes over TLS through a configured reverse proxy
  (`server.trustedProxies`) or the display profile opts in with
  `actionsOverHttp: true`. Existing setups with actions on plain HTTP must
  choose one of both after updating.

### Fixed
- Device store: a failed write no longer blocks later writes; revocations
  can no longer reappear after a restart.
- Concurrent duplicate action requests execute only once.
- Allowlist lookups ignore inherited object keys.
- Confirmation challenges are bound to the device.
- Rejected action attempts (CSRF, missing enrolment, rate limit) are logged.
- Replay and cooldown protection survive applying new settings.
- Display listener connection cap; development admin listener rejects
  foreign Host headers (DNS rebinding).

## 0.8.0 — 2026-12-02 (unreleased, experimental)

Release preparation (M5).

### Added
- Diagnostics mode `?diag=1` on display pages: user agent, viewport, load
  time, feature support and mode-switch timing, shown locally only.
- Soak test script, reproducible OCI build instructions, compatibility
  matrix, release checklist and rollback guide.
- CI: arm64 image build and smoke test under emulation; release workflow
  prepared but locked (manual approval, `RELEASE_ENABLED`).
- Test that German and English UI texts are complete and consistent.
- German user documentation (`docs/user/de/`), bilingual `DOCS.md` (ADR 0013).

## 0.7.0 — 2026-12-02 (unreleased, experimental)

### Added
- Action buttons (M4, ADR 0012): `trigger` (script, scene, input_button,
  automation), `toggle` (light, switch, input_boolean with explicit target
  state) and local `navigation`. Per-display opt-in, optional server-side
  confirmation, cooldown, replay suppression, no automatic retries.
- Action log in the admin page and `/data/audit.log`.

### Security
- Service calls only for allowlisted domain/service pairs, enforced in the
  schema and again in the adapter; locks, covers, alarms and similar domains
  are rejected. Live actions require an enrolled device; Cast profiles stay
  read-only.

## 0.6.0 — 2026-12-02 (unreleased, experimental)

### Added
- Admin preview of every display profile at tablet, Nest Hub and landscape
  sizes, with real data and without device enrolment (admin listener only,
  ADR 0011).
- Settings backup: export `settings.yaml` as a download; restore by loading a
  file into the editor (validated like any other change).

### Changed
- Display IDs `api` and `assets` are reserved.

## 0.5.0 — 2026-12-02 (unreleased, experimental)

### Added
- Alert rules: `forSeconds` (minimum duration) for state rules, `hysteresis`
  for `numeric_threshold`, new type `combined` (`all`/`any` of up to 5
  conditions). Durations are tracked after every sensor poll.

### Changed
- Up to 6 sensors per display, laid out in rows of up to three.

### Fixed
- Admin entity search: word-based matching (`pv power dc`, `pv_power_dc`),
  exact matches first, larger state lists from big installations accepted,
  concrete error codes instead of a generic failure.

## 0.4.0 — 2026-12-02 (unreleased, experimental)

### Added
- Configuration editor in the admin page (ADR 0010): validate, save & apply,
  reload after external edits. Invalid settings are never written or
  activated; the previous version is kept as `settings.yaml.previous`.
- Settings are applied without restarting the app; enrolled devices keep
  working. Parallel edits (e.g. via Samba) are detected (HTTP 409).

## 0.3.0 — 2026-12-02 (unreleased, experimental)

### Added
- Daily weather forecast via the read-only service `weather.get_forecasts`
  (ADR 0009): 3-day strip in standby, today's high/low in the header.
  New option `weather.forecastDays` (0–5, default 3).

## 0.2.0 — 2026-12-01 (unreleased, experimental)

Live Home Assistant data with display enrolment.

### Changed
- Settings moved to the per-app config folder: `/config/settings.yaml` in
  the container, `addon_configs/local_domuframe/settings.yaml` via Samba/SSH
  (ADR 0008). An existing `/data/settings.yaml` is copied once. Restart the
  app after editing.

### Added
- Read-only Home Assistant REST adapter (`/api/calendars`, `/api/states`):
  Supervisor proxy with `SUPERVISOR_TOKEN` in the app, `DOMUFRAME_HA_URL`/
  `DOMUFRAME_HA_TOKEN` in development. No redirects, size-limited JSON,
  closed error codes.
- Admin entity search `GET /api/v1/admin/entities?domain=&q=` (filtered,
  cached 30 s, ingress only).
- `homeAssistant.mode: supervisor | standalone` accepted when credentials
  exist.
- Display enrolment (ADR 0007): one-time codes from the admin, `/enrol` form
  on the display port, HttpOnly device cookie bound to one display, hashed
  tokens in `/data/displays.json`, revocation. Required for live data.
- Admin: device list, enrol and revoke buttons; CSRF-protected mutations.

### Security
- Display CSP `form-action` is now `self` (enrolment form).

## 0.1.0 — 2026-12-01 (unreleased, experimental)

First vertical slice (milestones M0 and M1). Mock data only.

### Added
- Native Home Assistant app packaging: Supervisor manifest, ingress on port
  8099, optional LAN display port 8090, translations, icon and logo.
- Two separate HTTP listeners: display (pages, scoped display API, assets)
  and admin (ingress only, Supervisor source address enforced).
- Display UI with month, week and standby modes, portrait and landscape
  layouts, day agenda, calendar filter, idle-to-standby, night window,
  swipe as a supplement to buttons. ES5 client, no runtime CDN, about
  11 KiB gzip initial load with fixture data.
- Server-side calendar normalization (all-day exclusive end, multi-day,
  DST), rule-based alert cards (`waste_tomorrow`, `upcoming_event`,
  `entity_equals`, `numeric_threshold`), weather and sensor readings.
- Deduplicated polling with bounded concurrency, timeouts, backoff and
  last-good data, served from an in-memory cache.
- JSON snapshot API and region-based view API with ETag/304.
- Strict settings schema (v1) with migrations framework, atomic writes and
  first-start seeding of `/data/settings.yaml`.
- Read-only admin status page (configuration validity, display paths,
  polling state).
- Mock Home Assistant adapter with deterministic synthetic data.

### Not yet available
- Live Home Assistant data (M2): `homeAssistant.mode` other than `mock` is
  rejected with a clear message.
- Display enrolment/revocation, configuration editing, Cast exception (M3).
- Action buttons (M4): `actions` keys are rejected.

### Security
- Displays may be served without credentials only in mock mode; any other
  data source fails closed until enrolment exists (ADR 0004).
