# ADR 0012 — Action buttons
Status: Accepted; transport rule and review fixes amended by ADR 0014
Date: 2026-12-02

## Context
M4 adds the first write path from displays to Home Assistant. ACTIONS.md
and SECURITY.md require: deny by default, server-side mapping from action
ID to allowlisted targets, no client-provided services or parameters,
explicit desired state for toggles, optional server-side confirmation,
cooldown, replay suppression, no retries on ambiguous failures, audit, and
a security test suite before enabling writes.

## Decision
- **Configuration**: top-level `actions` (max 20) and an explicit per-display
  `actions` list (max 8). Types: `trigger` (script/scene/input_button/
  automation with their single allowed service), `toggle` (light/switch/
  input_boolean, `turn_on`/`turn_off` only), `navigation` (local view
  change, never an API call). Forbidden domains (lock, cover,
  alarm_control_panel, siren, valve, camera, button, shell_command,
  rest_command, notify) are rejected even if allowlists change. Cast
  profiles cannot have actions. Buttons are never shown in standby.
- **Allowlist twice**: the schema validates targets, and the adapter's
  `callService` refuses any pair outside the allowlist (`assertAllowedCall`)
  — the last line of defence if configuration code changes.
- **Endpoint** `POST /api/v1/displays/:id/actions/:actionId` with JSON
  `{requestId, desired?, challenge?}` (≤ 512 bytes). Required: device access
  (same policy as display data; enrolled device for live data), custom
  header `X-DomuFrame-Request: 1`, same-origin `Origin` and Fetch Metadata
  when sent, per-device rate limit (30/min, burst 6).
- **Executor** (`services/action-executor.js`) checks in order: assignment,
  type/request ID, replay (stored result returned, never executed twice),
  confirmation (one-time 30 s challenge bound to display + action, issued by
  `…/challenge`), allowlisted call, target available and fresh, cooldown —
  then exactly one service call with timeout. Timeouts answer 504
  `outcome_unknown`; errors 502; nothing is retried. 202 means accepted by
  Home Assistant, not physical success; the UI shows the state from the next
  refresh.
- **Audit**: every attempt (including rejections) is recorded with time,
  display, device ID, action, desired state and outcome in
  `/data/audit.log` (0600, rotated at 512 KiB) and shown in the admin page.
  No tokens, cookies or calendar data.
- **Mock mode** keeps displays open (ADR 0004) and therefore also its
  synthetic actions; real actions require live data and an enrolled device.

## Alternatives
- Calling HA services directly from the browser: would expose a token;
  rejected by SECURITY.md.
- Generic service configuration with `service_data`: rejected; arbitrary
  calls and parameters are out of scope for V1.

## Consequences and risks
- Scripts can have indirect, sensitive effects; documented in
  docs/user/actions.md. Users must choose harmless targets.
- Cooldown and replay state are in memory; after a restart a replayed
  request ID could execute once more (rare: request IDs are random per tap).
- Plain HTTP on the LAN: an attacker who steals a device cookie could
  trigger assigned actions until the device is revoked.

## Validation and rollback
`tests/integration/actions.test.js` covers: missing/foreign device (401/403),
unassigned action (404), CSRF header/Origin/Fetch Metadata/content type/size,
desired state required, single execution on replay, cooldown with
Retry-After, challenge required/wrong/replaced/single use, unavailable
target, navigation not executable, timeout without retry, HA errors, rate
limit, allowlist refusal in the adapter, audit without secrets. Browser
tests: toggle state from HA, confirmation cancel/run, local navigation,
hidden in standby, 44 px targets. Rollback: remove `actions` from the
display profiles (read-only again).
