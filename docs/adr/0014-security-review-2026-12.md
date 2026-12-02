# ADR 0014 — Security review December 2026: findings and resolutions
Status: Accepted (amends ADR 0007 and ADR 0012)
Date: 2026-12-02

## Context
An independent review (separate reviewer given only code and threat model)
of version 0.8.0 found no critical or high issues; listener separation,
display authentication, CSRF defences, XSS escaping, secret handling and
DoS bounds were confirmed. It reported two medium and seven low findings.
Each finding was re-verified against the code before fixing.

## Decisions

| ID | Finding | Resolution |
|---|---|---|
| M1 | Device store write chain stayed rejected after one failed write; revocations could reappear after restart | Write queue recovers from failures; new devices become valid only after being stored; revocation takes effect in memory immediately and a failed write is reported (persisted with the next write) |
| M2 | Write actions possible over plain HTTP, contradicting ACTIONS.md/SECURITY.md ("legacy HTTP read-only by default") | **With live data, actions are refused over plain HTTP** (`insecure_transport`) unless the request arrives over TLS through a configured reverse proxy (`server.trustedProxies`, `X-Forwarded-Proto: https`) or the profile explicitly accepts the risk with `actionsOverHttp: true`. Mock data is unaffected. |
| L1 | Concurrent requests with the same request ID both executed | Placeholder registered synchronously before any await; duplicates wait for and report the first result |
| L2 | Allowlist lookups matched inherited keys (`constructor.x` passed schema, domain logic and adapter check) | Allowlist object without prototype and `Object.hasOwn` lookups at all three layers |
| L3 | Confirmation challenge bound to display + action only | Bound to display + action + device |
| L4 | Rejections before execution (CSRF, missing enrolment, rate limit) not audited | Audited as `rejected_<code>` with the claimed device ID |
| L5 | Applying settings reset replay/cooldown/challenge state | State object created once per process and shared by rebuilt executors |
| L6 | (unverified) rate-limit buckets may collapse behind Docker port publishing; no connection cap | `maxConnections = 256` on the display listener; per-source behaviour to be observed on real Supervisor networking (docs/STATUS.md) |
| L7 | Development admin listener reachable via DNS rebinding | In the loopback development runtime the admin listener only accepts `Host: localhost / 127.0.0.1 / [::1]` |

## Consequences and risks
- **Behaviour change for live installations with actions**: after updating,
  buttons on plain-HTTP displays answer `insecure_transport` until the
  owner either sets up a TLS reverse proxy (and lists it in
  `server.trustedProxies`) or sets `actionsOverHttp: true` on the profile,
  accepting that a LAN attacker who captures the device cookie could trigger
  that display's actions until the device is revoked.
- `trustedProxies` must list only the proxy's address; the header from any
  other source is ignored.

## Validation and rollback
`tests/integration/review-fixes.test.js` (M1, M2, L1, L3, L4, L5, L7) and
additional allowlist assertions (L2) in `tests/integration/actions.test.js`
and `tests/unit/config.test.js`. Rollback of M2 per profile:
`actionsOverHttp: true`.
