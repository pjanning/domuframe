# ADR 0003 — Minimal dependencies: node:http, hand-written schema, yaml
Status: Accepted
Date: 2026-12-01

## Context
PRODUCT.md proposes Express as a default HTTP server and asks for strict
validation and deliberate, pinned dependencies. The app handles private
household data and runs unattended for years.

## Decision
- **HTTP**: Node's built-in `node:http` with a ~100-line explicit router
  (`src/http/router.js`) instead of Express. Each listener gets its own
  router instance; no global middleware chain exists that could leak admin
  routes to the display port.
- **Validation**: hand-written schema validator (`src/config/schema.js`)
  that returns all errors with precise paths, checks cross-references
  (display → calendar/sensor/alert IDs) and rejects unknown keys.
- **Runtime dependency**: only `yaml` (2.9.1), parsed with the core schema,
  unique keys and bounded alias expansion.
- **Development dependencies**: ESLint 9 + `@eslint/js` + `globals`,
  `acorn` (ES5 gate), `@playwright/test` (E2E, screenshots). All versions
  pinned exactly; `package-lock.json` committed; images install with
  `npm ci --omit=dev --ignore-scripts`.
- **Tests**: Node's built-in test runner (`node --test`).

## Alternatives
- Express/Fastify: well known, but bring middleware conventions and
  transitive dependencies we do not need for ~10 GET routes.
- Ajv/JSON Schema: strong for structural validation, but cross-reference
  checks and readable error paths would need custom code anyway.
- Luxon/date-fns-tz for time zones: unnecessary; Node ships full ICU.

## Consequences and risks
- We own request parsing details (URL length, methods, HEAD, gzip, ETag);
  these are covered by integration tests.
- Body parsing, CSRF and content-type checks must be added deliberately with
  the first mutating route (M3), not inherited from a framework.

## Validation and rollback
`npm ls --omit=dev` shows one runtime package. Switching to a framework
later is contained in `src/http/`.
