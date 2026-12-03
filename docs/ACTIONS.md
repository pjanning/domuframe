# Configurable action buttons

V1 types: trigger (script, scene, approved automation or input_button), toggle (approved light/switch/input_boolean with actual state), navigation (local view changes, no HA request), context action (visibility condition plus underlying trigger/toggle). Admin chooses label, icon, order, color, allowed modes, per-display assignment, optional confirmation, cooldown and visibility rules. Context rules are declarative, no arbitrary JS, templates or shell commands. Layout optional compact bottom row or dedicated action panel; calendar remains primary, at least 44 CSS px touch target, overflow accessible. Standby hides actions by default. Provide pending, success, failure and unavailable feedback, no animation needed. State reflects HA, not optimistic guesses.

## Contract
`POST /api/v1/displays/:id/actions/:actionId` accepts a bounded request ID and, for toggles, explicit desired boolean state. The server resolves action ID to immutable allowlisted service/entity/parameters from persisted config, never from client. Validate display authentication, action assignment, capability, context, cooldown, and confirmation requirement. Confirmation can use short-lived one-time server challenge bound to display/action/request; it prevents accidental activation, not unauthorized access. Deny when entity unavailable or state too stale. Duplicate request IDs suppress repeated execution; do not automatically retry ambiguous failures. Return 202 only if accepted, show actual state separately; do not imply physical success. Use explicit turn_on/turn_off rather than blind toggle. Navigation never calls API.

## Example (synthetic entity IDs)
```yaml
actions:
  - id: good_night
    type: trigger
    label: Good night
    icon: moon
    service: script.turn_on
    entity: script.good_night
    confirm: true
    modes: [month, week]
    cooldownSeconds: 10
  - id: kitchen_light
    type: toggle
    label: Kitchen light
    entity: light.kitchen
    modes: [week]
    cooldownSeconds: 2
```
Map only explicitly supported domain/service pairs; no generic `service_data` from display. Admin warns that scripts can have indirect sensitive effects. Locks, garage doors, alarms, security systems, purchases and arbitrary service calls excluded from V1; sole exception: `lock.unlock`/`lock.open`/`cover.open_cover`/`cover.close_cover` inside an active camera card under the conditions of ADR 0016 (accepted, not implemented). HTTP-only/legacy and Cast profiles read-only by default; enabling writes requires a deliberately provisioned secure client and validated transport. Audit timestamp, display ID, action ID, outcome; never log tokens or calendar data. Test cross-profile attacks, replay, double taps, CSRF, unknown service, stale state, HA timeout, failure after execution, and disabled action.
