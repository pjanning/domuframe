# Testing

All commands run in `domuframe/`.

| Command | What it checks |
|---|---|
| `npm run lint` | ESLint: modern rules for backend/tests, **ES5 parser** for `public/display`, forbidden legacy APIs |
| `npm test` | Node test runner: unit tests (`tests/unit`) and HTTP integration tests (`tests/integration`) |
| `npm run check:legacy` | acorn ES5 parse of every display script and the served bundle; forbidden JS APIs and CSS features; no inline script/style in display views |
| `npm run check:budget` | initial display load per profile (HTML + CSS + theme + JS) ≤ 50 KiB gzip, no external references |
| `npm run check:manifest` | Supervisor manifest least-privilege rules, version consistency, translations, pinned base image |
| `npm run test:e2e` | Playwright (Chromium) against the real server with a fixed clock: 4 viewports × 3 modes, touch targets, navigation state, idle → standby, night, filter, day agenda, offline indicator, no external requests |
| `npm run screenshots` | regenerates `docs/screenshots/` (all modes, test viewports) |
| `npm run ci` | lint + test + legacy + budget + manifest |

First-time E2E setup: `npx playwright install chromium`.

## Coverage of PRODUCT.md §14
- Unit: time windows, month boundaries, leap years, DST (23/25-hour days,
  gap and ambiguous times), all-day exclusive end, multi-day events,
  priority ordering, schema validation, unknown/unavailable states.
- Integration: HA 401/403/429/500/timeout, empty calendars, cache fallback
  with stale marking, ETag/304, concurrent display requests, profile
  isolation, admin source restriction and header spoofing, route
  separation, XSS via event titles, invalid configuration, restart.
- Not yet covered (later milestones): CSRF and enrolment (M3), action
  security (M4), hysteresis (M2), real HA instance (M2).

## Hardware tests (human gate)
Emulated Chromium does not replace real devices. Record results in
docs/STATUS.md with device, Android/WebView version, viewport and numbers:
1. MEDION Lifetab X10302: open `/display/flur`, report `navigator.userAgent`
   and viewport (`window.innerWidth × innerHeight`).
2. Cold start: median of 10 loads until the month grid is visible (target
   ≤ 2 s on local Wi-Fi).
3. Mode switch: p95 of 20 switches (target ≤ 150 ms); the page logs nothing,
   so use a stopwatch video or remote debugging.
4. 24 h run: memory of the WebView process at start and after 24 h (no
   continuous growth).
5. Nest Hub (landscape 1024×600) via Cast once M3 adds the framing
   exception.

## Test data
All fixtures are synthetic (`src/adapters/mock-ha.js`,
`tests/fixtures/`). Never add real names, calendars or tokens.
