# Delivery gates

M0 — foundation: repository layout, native app manifest, local Docker and mock adapter, CI, ADRs, docs skeleton. Install on HAOS and open ingress; verify only display port optionally exposed. No hardware claims without test.

M1 — display vertical slice: month/week/standby, portrait and landscape, fixture data, calendar navigation, touch, night and idle logic. Legacy budget <=50 KB compressed initial display assets including HTML/CSS/JS/icons, target <=2 s initial load on Medion LAN, <=150 ms cached mode switch, no runtime CDN. Measure compressed and raw size, cold/warm timing and 24h stability. Real Medion test is a human gate; record exact Android/WebView and actual viewport. Do not add heavy dependencies to fix compatibility.

M2 — read integration: Supervisor API, calendar correctness (DST, all-day exclusive end, multiple days), alerts, weather, energy, cache, failure states; profile isolation; test real HA read-only. Forecast support must follow actual HA API version, not assume weather attributes contain forecast.

M3 — management and multi-display: ingress CRUD, preview, enrol/revoke, settings migration, profile permissions, display URLs, backup/restore. DashCast optional via HA automation; verify receiver version, network, HTTPS, touch, interrupted cast, no aggressive takeover. No guarantee of continuous Cast. Local browser stays fully usable.

M4 — actions: mock first, then safe test script/input_boolean on HA; per-profile allowlist, server-side confirmation, desired state, contextual visibility, audit, security tests. Do not enable sensitive targets. Document risks and fallback read-only mode.

M5 — release candidate: reproducible build, verified HAOS install/update/restart/uninstall behavior, backup/restore, migration and rollback, hardware compatibility matrix, screenshots, English docs and de/en UI. GHCR release after owner/license approval; aarch64 only after verified build and smoke test. No public release claimed by agent without approval.

Every milestone: tests, lint, build output, status report, documentation update, changelog, explicit untested items. Acceptance requires no known critical security bugs, no secrets, no fake functionality, no unsupported performance claims.

## Progress (see docs/STATUS.md for evidence)
- M0 — implemented; HAOS local install, ingress admin page and display port
  verified 2026-12-01 on HAOS 18.4 / Supervisor 2026.11.0 / Core 2026.11.0.
- M1 — implemented with mock data; emulated browser tests and budget pass.
  Real Medion WebView test, 2 s cold start, 150 ms mode switch on hardware
  and 24 h stability are pending (human gate).
- M2 — implemented and verified with real HA data (0.2.0–0.5.0): Supervisor
  REST adapter, forecast (ADR 0009), alert combinations, hysteresis, minimum
  duration. Pending: observation across a real DST change.
- M3 — implemented except Cast: enrolment/revocation (ADR 0007), settings in
  addon_config (ADR 0008), editor with hot apply (ADR 0010), preview and
  settings export/import (ADR 0011). Cast exception pending (Nest Hub and
  Lenovo Smart Display now identified for testing).
- M4 — implemented with the security test suite (ADR 0012) and verified on
  real HA with a harmless input_boolean (2026-12-02).
- M5 — in progress: reproducible build verified, release workflow prepared
  (locked), arm64 CI job, diagnostics mode, soak test, compatibility matrix,
  release checklist and rollback guide. Pending human items: MEDION test,
  HAOS restart/backup/restore/uninstall checks, owner and licence.
- Cast without DashCast: design proposed in ADR 0015 (project-owned
  published receiver app on GitHub Pages, Cast sender in DomuFrame,
  read-only cast sessions over HTTPS). Next: owner decisions and a hardware
  spike with an unpublished app ID on the test devices (Google Nest Hub,
  Lenovo Smart Display 10).
- Camera cards (ADR 0016, accepted 2026-12-03, not implemented): camera
  overlay triggered by HA entities or a `domuframe_camera` event, snapshot
  or MJPEG per display, door/garage (open/close) only inside an active card.
  Slices: triggers + snapshot card, MJPEG, sensitive actions, hardware.
- Constraint for M2 (ADR 0004): live data must not be served to displays
  before per-display enrolment (M3) or an equivalent credential exists.

## Deferred ideas (not scheduled)
- Timer/alarm widget for Google Assistant timers (owner preference,
  2026-12-03): read the timer and alarm sensors of the unofficial HACS
  integration "Google Home" through Home Assistant and show a live
  countdown. DomuFrame never handles Google credentials; the integration is
  documented as unsupported and may break with Google firmware changes.
  Native `timer.*` entities are the supported fallback. Needs its own ADR;
  context in ADR 0015 ("Assistant timers, alarms and reminders").
