# Architecture and repository contract

## Topology
One Supervisor-managed Docker container, two separate HTTP listeners. 8099 serves only ingress admin routes, 8090 only display assets and scoped display API. The latter is optionally mapped to LAN by Supervisor. Both share internal services but not middleware or routers by accident. No admin listener published. Use relative ingress URLs and verify subpath redirects/assets. Restrict ingress listener to Supervisor source per official documentation; never trust a client-supplied ingress header alone. No HA frontend on display. HA core proxy via SUPERVISOR_TOKEN, token stays server-side.

## Target tree (create incrementally)
```text
AGENTS.md
README.md
CONTRIBUTING.md
SECURITY.md
LICENSE                    # after approval
CHANGELOG.md
repository.yaml
.github/workflows/{ci,release}.yaml
docs/{PRODUCT,ARCHITECTURE,ACTIONS,SECURITY,ROADMAP,STATUS,REFERENCES}.md
docs/adr/
docs/user/{installation,configuration,displays,actions,cast,troubleshooting}.md
docs/development/{setup,testing,release}.md
design/
compose.yaml              # local dev; build: ./domuframe
domuframe/
  config.yaml             # Supervisor manifest only
  build.yaml              # if needed for selected image strategy
  Dockerfile
  .dockerignore
  README.md
  DOCS.md
  CHANGELOG.md
  icon.png
  logo.png
  translations/{en,de}.yaml
  package.json
  package-lock.json
  src/
    main.js               # composition root / lifecycle only
    config/{schema,loader,store,migrations}.js
    adapters/{ha-client,mock-ha}.js
    domain/{calendar,weather,sensors,alerts,profiles,actions}.js
    services/{poller,cache,snapshots,action-executor,display-auth}.js
    http/{admin-server,display-server,errors}.js
    http/routes/{admin,display,actions,health}.js
    views/{admin,display}.js
  public/display/{app.js,calendar.js,week.js,standby.js,actions.js,styles.css,icons.svg}
  public/admin/
  locales/{en,de}.json
  examples/settings.example.yaml
  scripts/{check-legacy,check-budget}.js
  tests/{unit,integration,e2e,fixtures}/
```
All runtime files inside app build context; avoid references to parent folders in Dockerfile. No monorepo tooling needed. Backend dependencies must not enter display bundles. Avoid CSS grid, custom properties, fetch, promises and other unverified legacy APIs in display; use XHR, flexbox with fallbacks, ES5 syntax, system fonts. Test actual WebView. Admin uses separate assets. Core domain pure, adapters isolate I/O, services orchestrate, routes validate/authenticate, views escape data.

## Manifest design (illustrative, validate against target Supervisor)
```yaml
name: DomuFrame
version: '0.1.0'
slug: domuframe
description: Lightweight household displays
arch: [amd64]
startup: application
boot: auto
init: false
ingress: true
ingress_port: 8099
panel_icon: mdi:calendar-clock
panel_title: DomuFrame
homeassistant_api: true
ports:
  8090/tcp: null
ports_description:
  8090/tcp: Display HTTP interface (LAN only)
options: {}
schema: {}
```
Use Supervisor UI for sidebar visibility; confirm manifest fields against current docs. Do not set `hassio_api`, elevated roles, privileged, host network or unnecessary mounts unless separately justified. Repository manifest needs name, URL and maintainer once owner is known. Local app installation must work before GHCR publishing. Add image field only for available matching release images. Version manifest/image/changelog consistently. Build amd64 first; aarch64 only after validation.

## Persistence and APIs
`/data/settings.yaml` is canonical, schema versioned, atomic write + previous version, locking/concurrency guard, strict validation and migration tests. `/data/options.json` is Supervisor-owned; do not overwrite. Credential hashes and session state separate; backup/restore and revoke displays documented. Keep only necessary cached data; avoid disk cache by default. Deduplicated HA polling with jitter, timeouts, backoff and last-good snapshots. HA outage degrades display; writes fail closed. No infinite retries on POST. API v1 with explicit DTOs, revision/ETag, bounded ranges, no secret fields. See PRODUCT.md and ACTIONS.md.

## Release engineering
CI: npm ci, lint, node unit/integration tests, ES5 parse check, asset budget, browser E2E, manifest YAML validation, Docker build + smoke tests; permissions minimal. Release workflow gated by tags and human approval, immutable version tags, documented rollback/backup; no unreviewed deployment. Pin actions and image bases to reviewed versions/digests where practical. README badges only once workflows exist.

## Implemented tree (0.1.0) and deviations from the target tree
The target tree above remains the contract. As of 0.1.0 the following
exists; deviations are intentional and documented in ADRs.

```text
repository.yaml  compose.yaml  .github/workflows/ci.yaml
domuframe/
  config.yaml  Dockerfile  .dockerignore  README.md  DOCS.md  CHANGELOG.md
  icon.png  logo.png  translations/{en,de}.yaml  package.json  package-lock.json
  eslint.config.js  playwright.config.js
  src/
    main.js                  # process lifecycle only
    app.js                   # composition root (services + both listeners), used by tests
    i18n.js                  # server-side texts and date formatting (de/en)
    runtime/env.js           # app vs dev runtime, fixed app paths/ports, fake clock (dev)
    config/{schema,loader,store,migrations}.js
    adapters/{mock-ha,errors}.js            # ha-client.js arrives in M2
    domain/{calendar,weather,sensors,alerts,profiles,entity-state}.js
    services/{poller,cache,snapshots,display-auth,status}.js
    http/{server,router,respond,errors,rate-limit,assets,display-server,admin-server}.js
    http/routes/{display,admin,health}.js   # actions.js arrives in M4
    views/{display,admin,icons}.js
    lib/{time,hash,html,log}.js
  public/display/{core,clock,view,app}.js, styles.css
  public/admin/{admin.js,admin.css}
  locales/{de,en}.json  examples/settings.example.yaml
  scripts/{check-legacy,check-budget,check-manifest,screenshots,generate-brand-images}.js
  tests/{unit,integration,e2e,fixtures}/  tests/helpers.js
```

Deviations:
- `domain/actions.js`, `services/action-executor.js`, `http/routes/actions.js`
  and `public/display/actions.js` are **not created** before M4 (no empty
  placeholders).
- `adapters/ha-client.js` is not created before M2.
- Display JS is split by concern (`core`, `clock`, `view`, `app`) instead of
  by mode, because modes share all logic; the server concatenates the files
  unchanged into one hashed asset (ADR 0002).
- Icons are inline SVG from `views/icons.js` instead of `icons.svg`
  (external `<use>` references are unreliable on old WebViews).
- `views/display.js` also renders the per-display `theme.css` (calendar
  colours), because the CSP forbids inline styles.
- `release.yaml` is not created before owner/licence approval (M5).
- Manifest keeps the Supervisor default `init` instead of `init: false`
  (ADR 0005).
