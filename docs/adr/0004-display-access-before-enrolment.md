# ADR 0004 — Display access before enrolment exists
Status: Superseded by ADR 0007 for live data sources (mock behaviour unchanged)
Date: 2026-12-01

## Context
SECURITY.md requires per-profile, revocable display credentials and "no
unauthenticated private data". Enrolment (one-time code → scoped HttpOnly
cookie, Cast link exception) is scheduled for M3, but the display vertical
slice (M1) must be usable on tablets now.

## Decision
`src/services/display-auth.js` defines the access policy:
- **`open-mock`**: when `homeAssistant.mode` is `mock`, display routes are
  served without credentials. Only deterministic synthetic data exists.
- **`deny-all`**: for any other data source every display request is
  answered with 401 `enrolment_required`.
Additionally, `src/app.js` refuses non-mock data sources in this version and
reports a configuration error in the admin UI, so no code path can serve
live Home Assistant data to an unauthenticated display.

## Alternatives
- Implementing enrolment now: larger scope than M0/M1 and needs the admin
  mutation stack (CSRF, body limits) from M3.
- Shared static token in the URL: rejected; leaks via logs/referrer and is
  not revocable per display.

## Consequences and risks
- Anyone who can reach the display port can see the synthetic demo; no
  private data is at risk.
- **M2 must not enable live data before the M3 enrolment work is complete**
  or an equivalent per-display credential exists. This ADR must be
  superseded when that happens.

## Validation and rollback
Integration test "live data sources are rejected until M2 and displays fail
closed" asserts `deny-all` and 503/401 behaviour.
