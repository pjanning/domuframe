# ADR 0007 — Display enrolment with device cookies
Status: Accepted (supersedes ADR 0004 for live data sources)
Date: 2026-12-01

## Context
Live Home Assistant data (M2) must not reach unauthenticated displays
(SECURITY.md, ADR 0004). SECURITY.md asks for per-profile, revocable
credentials, a one-time enrolment code exchanged for a scoped HttpOnly
SameSite cookie, hashes at rest, and no credentials in logs, HTML or
referrers. Old WebViews must be able to enrol without JavaScript.

## Decision
- **Code**: the admin (ingress only) creates a one-time code per display:
  8 characters from a 31-character alphabet without look-alikes (~40 bits),
  valid 10 minutes, one active code per display, memory only.
- **Exchange**: the tablet opens `/enrol` on the display port — a plain HTML
  form (POST, `application/x-www-form-urlencoded`, ≤ 1 KiB, rate limited
  10/min per source). Success returns `303 display/<id>` with
  `Set-Cookie: domuframe_device=<deviceId>.<token>; Path=/; HttpOnly;
  SameSite=Strict; Max-Age=10y`. The code is consumed.
- **Storage**: `/data/displays.json` (mode 0600, atomic writes) holds
  device ID, display, label, creation time and the SHA-256 hash of the
  256-bit token. Raw tokens exist only in the cookie. A corrupt store locks
  all displays rather than guessing.
- **Verification**: every display page, theme, view and snapshot request
  checks the cookie (constant-time hash comparison); a device is bound to
  exactly one display (`403 wrong_display` otherwise). Revocation is
  immediate. The display client reloads on 401/403 and shows the enrol link.
- **Policy**: `mock` keeps displays open (synthetic data, ADR 0004);
  `supervisor`/`standalone` require enrolment (`enrolled`); without a
  usable configuration everything is denied.
- **Admin mutations** (create code, revoke) require the per-process CSRF
  token in `X-DomuFrame-CSRF`, `Sec-Fetch-Site: same-origin` when sent,
  `application/json` and ≤ 1 KiB bodies. No CORS is ever granted.
- `Secure` is not set on the cookie because the display port is plain HTTP;
  behind a TLS reverse proxy the cookie remains host-scoped.

## Alternatives
- Token in the display URL: leaks through history, logs and screenshots;
  rejected for browsers. A separate long random read-only link remains the
  planned, explicit exception for Cast (M3).
- HTTP Basic auth: not revocable per device, prompts on old WebViews.

## Consequences and risks
- Plain HTTP on the LAN allows cookie interception by an active attacker in
  the same network; mitigated by network isolation and read-only scope
  (documented in docs/user/displays.md). Use a TLS proxy where possible.
- Clearing browser data on the tablet requires re-enrolment.
- `lastSeenAt` is kept in memory only (no disk writes per request).

## Validation and rollback
Unit tests (codes, expiry, single use, tampering, revocation, hashes at rest,
corrupt store) and integration tests (401 without cookie, CSRF/Fetch
Metadata/content type/size, cross-display 403, rate limit, revocation).
Rollback: delete `/data/displays.json` to revoke all devices.
