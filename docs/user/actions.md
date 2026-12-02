# Action buttons

Displays can show a few buttons that trigger approved Home Assistant
actions. The calendar stays the main content; buttons appear as a compact
row below the sensors in month and week view (never in standby or during
the night window).

> Actions are a write path into your home. Only assign harmless targets,
> and remember that scripts or automations can have indirect effects (they
> may open, unlock or switch other things). Locks, covers/garage doors,
> alarms and similar domains are rejected by DomuFrame.

## Configuration

```yaml
actions:
  - id: test
    type: toggle
    label: Test
    entity: input_boolean.domuframe_test
  - id: good_night
    type: trigger
    label: Gute Nacht
    icon: moon
    entity: script.gute_nacht
    confirm: true
    cooldownSeconds: 30
  - id: show_week
    type: navigation
    label: Woche
    target: week

displays:
  flur:
    actions: [test, good_night, show_week]
```

| Key | Notes |
|---|---|
| `type` | `trigger`, `toggle` or `navigation` |
| `entity` | `trigger`: `script.*` (turn_on), `scene.*` (turn_on), `input_button.*` (press), `automation.*` (trigger). `toggle`: `light.*`, `switch.*`, `input_boolean.*` (turn_on/turn_off with an explicit target state) |
| `service` | optional, only for readability; must match the allowed service (e.g. `script.turn_on`) |
| `target` | `navigation` only: `month`, `week` or `standby` (local, no request) |
| `label`, `icon` | up to 24 characters; icons: `power`, `bulb`, `play`, `home`, `moon`, `sun`, `bell`, `bolt`, … |
| `confirm` | `true` asks "Run …?" on the display; the server issues a one-time confirmation valid for 30 s |
| `modes` | `[month, week]` (default) or a subset |
| `cooldownSeconds` | minimum time between executions (default 2 for toggles, 10 for triggers) |
| `maxAgeSeconds` | the target state must be this fresh (default 120) |

Every display that should show a button lists it under `actions`
(deny by default). Profiles with `cast.enabled` cannot have actions.

## Plain HTTP and secure transport
With live data, actions are refused on the plain-HTTP display port
(`insecure_transport`), because a device cookie sent over HTTP could be
captured on the network. Choose one:
- **Recommended**: put a TLS reverse proxy in front of the display port and
  list its IP under `server.trustedProxies`; requests arriving over HTTPS
  through it may execute actions.
- **Accept the risk** for a trusted, isolated network: set
  `actionsOverHttp: true` on the display profile.

## Behaviour
- Live data: only **enrolled devices** of that display can trigger actions.
- The button shows *pending* while sending, a green outline when Home
  Assistant accepted the call and a red outline on errors. Toggles show the
  state Home Assistant reports after the next refresh — never a guess.
- Unavailable or stale targets disable the button; the server refuses them
  as well.
- Double taps are absorbed (request IDs and cooldown); failed or timed-out
  calls are **not repeated automatically**.

## Action log
The admin page shows recent attempts with display, device, action and
outcome (e.g. `accepted`, `cooldown`, `confirmation_required`,
`target_unavailable`, `outcome_unknown`). The log is stored in
`/data/audit.log` without credentials or calendar data.

## Outcomes (HTTP)
| Outcome | Meaning |
|---|---|
| `accepted` (202) | Home Assistant accepted the service call |
| `duplicate` (200) | same request already handled; not executed again |
| `confirmation_required` (428) | confirmation missing, wrong, expired or reused |
| `cooldown` (429) | wait `Retry-After` seconds |
| `insecure_transport` (403) | live data over plain HTTP without `trustedProxies`/`actionsOverHttp` |
| `target_unavailable` / `target_stale` (409) | target entity unavailable or not current |
| `outcome_unknown` (504) | Home Assistant did not answer in time; check the device, nothing is retried |
| `ha_*` (502) | Home Assistant returned an error |
