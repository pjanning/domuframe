# ADR 0002 — Legacy display strategy
Status: Accepted
Date: 2026-12-01

## Context
The reference device (MEDION Lifetab X10302, 10.1", 1200×1920 portrait) runs
an old Android WebView of unknown version. Google Nest Hub and TV browsers
are further targets. Budgets: ≤ 50 KiB gzip initial assets, usable within
2 s, mode switch ≤ 150 ms (PRODUCT.md §9, ROADMAP M1).

## Decision
- **JavaScript**: ES5 syntax only (`var`, `function`), `XMLHttpRequest`,
  `JSON`, `querySelectorAll`, `addEventListener`, `textContent`. No
  Promise, fetch, classList, dataset, Intl, requestAnimationFrame or
  WebSocket. Four small files (`core`, `clock`, `view`, `app`) are
  concatenated unchanged into one hashed asset; no transpiler, no bundler.
- **CSS**: tables and floats for layout, `rem` sizes scaled by
  orientation/width media queries, `rgba()` colours. No grid, custom
  properties, flex gap, `calc`-based layout, sticky, shadows, blur or
  animation. Calendar colours come from a small per-display stylesheet
  because the CSP forbids inline styles.
- **Rendering**: complete server-side HTML for all modes; mode switches are
  local class changes (no network). Navigation and polling fetch a JSON
  object of region HTML strings (escaped on the server) with ETag/304; only
  changed regions are replaced.
- **Dates and time**: formatted on the server. The client clock shows
  device time corrected by server skew (HTTP `Date`, initial `data-now`) and
  the server-provided zone offset; it ticks once per minute.
- **Icons**: inline SVG paths (no external sprite references).
- **Touch**: buttons ≥ 44 CSS px; `user-scalable=no` avoids double-tap
  delay on old WebViews; swipe is only a supplement.
- **Gates in CI**: ESLint with `ecmaVersion: 5` for display scripts,
  `scripts/check-legacy.js` (acorn ES5 parse, forbidden APIs, forbidden CSS,
  no inline script/style), `scripts/check-budget.js`, Playwright tests at
  600×960, 1200×1920, 1024×600 and 1280×800.

## Alternatives
- Transpiling modern code (Babel + polyfills): rejected; larger payloads,
  build complexity, still no guarantee for very old engines.
- Client-side rendering from the JSON snapshot: rejected; would duplicate
  date/time-zone logic in ES5.
- CSS Flexbox with fallbacks: not needed so far; tables cover all layouts.

## Consequences and risks
- Emulated Chromium is not a legacy WebView. Real-device validation on the
  Medion (Android/WebView version, cold start, mode switch, 24 h memory) is
  a **human gate** and has not been performed.
- `user-scalable=no` reduces accessibility for zooming; accepted for kiosk
  use, revisit if browser use without kiosk grows.

## Validation and rollback
Measured: 11.3 KiB gzip initial load (`flur`), see docs/STATUS.md. Rollback
is per-file; no data migration involved.
