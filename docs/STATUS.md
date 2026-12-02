# Implementation status

Last update: 2026-12-02 · Version **0.10.0** (unreleased, experimental).
Not published yet. Licence MIT; repository `github.com/pjanning/domuframe`.

## Milestones

| Milestone | State | Evidence |
|---|---|---|
| M0 foundation, native HA app | **done, verified on HAOS** | local install, ingress admin, display port, updates 0.1 → 0.9 |
| M1 display vertical slice | done; **hardware gate open** | 21 emulated browser tests; MEDION tablet not yet measured |
| M2 live Home Assistant data | **done, verified on HAOS** | real calendars, sensors, weather forecast; alert rules incl. minimum duration and hysteresis |
| M3 management, multi-display | done except Cast | enrolment/revocation, editor with hot apply, preview, export/import, QR enrolment |
| M4 action buttons | **done, verified on HAOS** | harmless `input_boolean` toggled from an enrolled tablet; security test suite |
| M5 release candidate | in progress | security review fixed (ADR 0014), reproducible build, locked release workflow, soak test; human checks and owner decisions open |

"Verified on HAOS" means the **reference installation**: Home Assistant OS
18.4, Supervisor 2026.11.0, Core 2026.11.0, amd64, local app install.

## Verification (2026-12-02, dev machine: Windows 11, Node 24.13.0, Docker 29.1.3)
All commands in `domuframe/` unless noted.

| Command | Result |
|---|---|
| `npm ci` | lockfile consistent |
| `npm run lint` | 0 problems |
| `npm test` | **227 tests pass** (unit + integration) |
| `npm run check:legacy` | 6 display scripts + bundle parse as ES5; CSS/views clean |
| `npm run check:budget` | 14.2 KiB gzip (`flur`), 13.7 KiB (`kueche`), budget 50 KiB |
| `npm run check:manifest` | pass (amd64, ingress 8099, display port 8090/tcp) |
| `npm run test:e2e` | **21 passed** (Playwright Chromium, 4 viewports) |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Reproducible build (`docker buildx … rewrite-timestamp=true`, twice, no cache) | byte-identical OCI archives |
| Container smoke, app runtime | display 200, admin from non-Supervisor source 403, dev overrides refused, SIGTERM → exit 0 |

The GitHub workflows (`ci.yaml`, `release.yaml`) have **not run yet** (no
remote). The arm64 image is built only in CI (no local emulation).

## Measurements

| Metric | Value | Conditions |
|---|---|---|
| Initial display load | 14.2 KiB gzip (HTML, CSS, theme, JS; icons inline) | mock data, busy fixture day |
| External runtime requests | 0 | budget script, E2E |
| Mode switch p95 | 2–18 ms | **emulated** Chromium, not hardware |
| Server render | page median 2.1 ms, view API 0.5 ms | loopback, dev machine |
| Container memory idle | ≈ 30 MiB | Docker Desktop |
| Soak test, 30 min | 10 simulated displays, 17,510 requests, 0 errors, heap 14.3 → 13.2 MiB | dev machine; not a 24 h result |

## Security
- Independent review of 0.8.0: no critical or high findings; 2 medium and 7
  low findings verified and fixed with regression tests (ADR 0014).
- Owner decision on the reference installation: one live profile uses
  `actionsOverHttp: true` (risk of cookie capture on the home LAN accepted).
- To observe on real Supervisor networking: per-source rate-limit buckets
  behind port publishing (review item L6).

## Open items requiring a person
1. **MEDION Lifetab X10302** (M1 hardware gate): `?diag=1` values, cold-start
   median of 10 loads (≤ 2 s), mode switch p95 (≤ 150 ms), 24 h memory;
   record in docs/user/compatibility.md.
2. **HAOS checks** (M5): restart with enrolled tablets, partial backup and
   restore, uninstall behaviour.
3. **DST**: observe all-day and timed events across a real DST change
   (next: 2027-03-28).
4. **Publication**: create the GitHub repository, push the prepared clean
   history, enable private vulnerability reporting, let CI run once, then
   pin the GitHub Actions to commit SHAs.
5. **Cast** (deferred): requires HTTPS reachability, preferably without
   DashCast (ROADMAP).

## Defaults and assumptions
- Node.js 24 LTS, Alpine base image pinned by digest (ADR 0005); one runtime
  dependency (`yaml`, ADR 0003).
- Settings in the user-editable `addon_configs` folder (ADR 0008); device
  credentials and audit log in `/data`.
- Mock data keeps displays open; live data requires enrolment (ADR 0007).
- 24 h clock, UI language from `server.locale` (de/en).
- `user-scalable=no` on display pages (kiosk trade-off, ADR 0002).

The detailed history of each step is in the git log and in the ADRs.
