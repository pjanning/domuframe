# ADR 0016 — Camera cards with triggers and context-bound sensitive actions
Status: **Accepted** (owner decisions 2026-12-03); **not implemented**.
Stream behaviour, latency and old-WebView support are unverified.
Date: 2026-12-03

## Context
The owner wants a camera card that appears on chosen displays when
something happens outside (doorbell, motion) and, next to the image,
buttons to open the door or the garage.

This conflicts with existing rules, which this ADR amends explicitly:
- PRODUCT.md §13 "Explizit nicht V1" lists camera streams.
- ACTIONS.md excludes locks and garage doors from V1. ADR 0012 rejects the
  domains `lock`, `cover` and `camera` for actions.
- PRODUCT.md §4.5 "Keine automatischen Screenshots oder Kamerazugriffe"
  refers to the display device's own camera and screenshots of the display.
  That rule stays unchanged: DomuFrame never accesses a display's camera.

Facts from the code base:
- The HA adapter polls REST only, at 10 s or more for sensors. Displays poll
  their snapshot every 30 s by default. Both are too slow for a doorbell.
- Node 24 (runtime image) has a built-in `WebSocket` client, so HA's
  WebSocket API needs no new dependency.
- HA offers `GET /api/camera_proxy/<entity>` (still image) and
  `GET /api/camera_proxy_stream/<entity>` (MJPEG) behind the Supervisor
  proxy. HLS/WebRTC need `camera/stream` over the WebSocket and a video
  player. Old Android WebViews and the 50 KB legacy budget make that a later
  step.
- Cast sessions are read-only (ADR 0015). Over plain HTTP, actions are
  refused unless the profile sets `actionsOverHttp` (ADR 0014).

Owner decisions (2026-12-03):
1. Image: both snapshots **and** a stream, selectable per display, so each
   device gets what it can handle.
2. Trigger: both configured Home Assistant entities **and** an event fired
   by a Home Assistant automation.
3. Door/garage: allowed **only in the camera context** (option "only while
   the card is active"), never as a normal button. The garage must also be
   closable from the card (owner, 2026-12-03).

## Decision

### Configuration (schema version bump with migration; synthetic IDs)
```yaml
cameras:                       # max 8
  - id: front_door
    entity: camera.front_door  # camera.* only
    label: Front door
cameraCards:                   # max 10
  - id: doorbell
    camera: front_door
    displays: [hallway, kitchen]
    durationSeconds: 60        # 15–300
    triggers:                  # max 5; optional when only HA events are used
      - entity: binary_sensor.doorbell
        to: "on"               # required for non-event entities
      - entity: event.doorbell # event.*: every new event triggers
    sensitiveActions: [open_door, open_garage, close_garage]   # max 4
sensitiveActions:              # max 8, only referenced from cameraCards
  - id: open_door
    label: Open door
    service: lock.unlock       # allowlist below
    entity: lock.front_door
  - id: open_garage
    label: Open garage
    service: cover.open_cover
    entity: cover.garage
  - id: close_garage
    label: Close garage
    service: cover.close_cover
    entity: cover.garage
displays:
  - id: hallway
    camera:
      mode: snapshot           # off | snapshot | mjpeg (default snapshot)
      snapshotSeconds: 2       # 1–10
    allowSensitiveActions: false   # explicit opt-in per profile
```

### Trigger path
- New adapter `adapters/ha-websocket.js` connects to
  `ws://supervisor/core/websocket` with the Supervisor token. It
  subscribes to state triggers for the configured trigger entities and to
  the event type `domuframe_camera`. It reconnects with backoff and jitter.
  While it is disconnected, the trigger entities fall back to REST polling
  at `sensorsSeconds`, and the admin status shows "camera triggers
  degraded".
- HA event payload: `{ "card": "<cameraCard id>" }`, optionally
  `"displays": [...]` (must be a subset of the card's displays),
  `"durationSeconds"` (clamped to 15–300) and `"dismiss": true`. The event
  can only refer to configured cards. Camera entities, URLs and actions
  never come from the event. Unknown values are ignored and logged without
  the payload.
- `services/camera-cards.js` keeps the active card sessions in memory:
  random session ID, card, displays, start and end. A new trigger extends a
  running session. Nothing is persisted, so a restart ends all sessions.
- Displays receive card sessions through a long-poll
  `GET /api/v1/displays/:id/events?cursor=…`, held for up to 25 s and
  implemented with ES5 XHR. EventSource and WebSocket are not used on the
  display (legacy WebViews). Display auth is the same as for snapshots.
  Target: card visible within 2 s of the trigger on the LAN (to be
  measured).

### Images
- `GET /api/v1/displays/:id/cameras/:cameraId/snapshot` and `…/stream`
  answer **only while a card session for this display and camera is
  active**. Otherwise they return 404. There is no browsing of cameras from
  displays.
- Snapshot: the server fetches `camera_proxy` once per camera and interval,
  shared by all displays. Responses must be `image/jpeg` or `image/png` and
  at most 2 MiB. Headers: `Cache-Control: no-store`, `nosniff`.
- MJPEG: proxied from `camera_proxy_stream`, one upstream per viewer at
  first, with limits of 1 stream per device and 4 concurrent streams in
  total. Over the limit, the display falls back to snapshots. The server
  closes the stream when the session ends. Slow clients are dropped rather
  than buffered.
- Camera images exist only in memory for the duration of a request. They
  are never written to disk, logs, backups or the audit log.
- Admin (ingress only) can show a snapshot preview per camera to check the
  configuration.
- HLS/WebRTC are deferred. They may be added as `mode: hls` for capable
  devices (e.g. Nest Hub) in a later ADR.

### Display behaviour
- The card is a full-screen overlay above every mode, including standby
  and night mode. It wakes the idle timer and shows camera label, image,
  remaining time, a close button (local only) and the sensitive action
  buttons, if allowed. When the session ends, the previous view returns
  unchanged.
- No sound from the display (autoplay restrictions; the doorbell rings
  itself). Turning a dark screen on stays a Home Assistant automation
  (e.g. Fully Kiosk integration). DomuFrame does not fake it.
- Cast sessions show the card read-only (ADR 0015).

### Sensitive actions (exception to ACTIONS.md and ADR 0012)
- Allowlisted pairs, in a separate adapter check
  `assertAllowedSensitiveCall` next to `assertAllowedCall`: `lock.unlock`,
  `lock.open`, `cover.open_cover`, `cover.close_cover`. `alarm_control_panel`,
  `siren`, `valve`, `camera`, `button`, `shell_command`, `rest_command` and
  `notify` stay forbidden. Normal display actions keep rejecting
  `lock`/`cover`.
- Endpoint `POST /api/v1/displays/:id/camera-sessions/:sessionId/actions/:actionId`
  with the same CSRF, origin, fetch-metadata, body-size and rate-limit
  rules as ADR 0012. The executor additionally requires all of the
  following:
  1. live data, an enrolled device and not a Cast session;
  2. the profile has `allowSensitiveActions: true`;
  3. the card session is active, belongs to this display and lists this
     action. The action is usable at most 120 s after the last trigger,
     even if the card stays longer;
  4. transport over TLS through `server.trustedProxies`, or
     `sensitiveActionsOverHttp: true` on the profile. This flag is separate
     from `actionsOverHttp`, and the admin page shows a strong warning;
  5. always a server-side confirmation challenge (cannot be disabled),
     bound to display, session and action, valid for 30 s and single use;
  6. a cooldown of at least 10 s and at most 2 executions per action and
     session;
  7. the target is available and fresh, and its state allows the service:
     `cover.open_cover` only when the cover is not `open`/`opening`,
     `cover.close_cover` only when it is not `closed`/`closing`. The card
     shows only the buttons that currently apply.
- Audit records session ID, trigger (entity or event), display, device,
  action and outcome. Images and payloads are never recorded.
- 202 means accepted by Home Assistant, not "door is open". The card shows
  the lock or cover state from Home Assistant.

## Alternatives
- Sensitive actions only through user scripts (normal trigger actions):
  rejected by the owner. It also hides the sensitivity from DomuFrame's
  checks.
- Sensitive buttons always visible with a PIN: rejected. Tying the buttons
  to a short camera context limits exposure better. A PIN can be added
  later as an extra factor.
- HLS/WebRTC first: rejected for now because of old WebViews and the
  asset budget.
- Push to displays via WebSocket/EventSource: rejected because legacy
  support is uncertain. Long-poll works everywhere.
- Inbound webhook from Home Assistant to DomuFrame: not needed. The
  WebSocket subscription covers events without a new listener or secret.

## Consequences and risks
- New write surface on physical access. A stolen device cookie plus a
  trigger (someone rings the doorbell) allows unlocking within 120 s.
  Mitigations: per-profile opt-in, TLS by default, confirmation, short
  window, audit, revocation. Documented in the user docs as an explicit
  owner decision.
- Anyone who can fire HA events (HA admins, automations) can show camera
  images on the configured displays. That is the same trust as today's HA
  configuration.
- Camera images become visible in the household room where the display
  hangs. Users choose displays per card.
- Closing a garage remotely can hit a person or car in the door path.
  DomuFrame cannot see the path. Obstacle detection (photo eye) is the
  cover's own responsibility; the user docs warn about it, and the action
  needs the camera card and confirmation like every sensitive action.
- MJPEG costs CPU and bandwidth on the HA host. Limits above; to be
  measured.
- The adapter gains a long-lived WebSocket connection and must keep the
  same timeouts and backoff discipline as the poller.

## Implementation order (each slice with docs, tests, changelog)
1. WebSocket adapter, entity and event triggers, card sessions, long-poll,
   snapshot overlay (read-only), mock camera with synthetic images, admin
   configuration and preview.
2. MJPEG mode with limits and fallback.
3. Sensitive actions with the security test suite below.
4. Hardware: latency and MJPEG on the MEDION tablet, card via Cast on
   the Nest Hub.

## Validation and rollback
- Tests: trigger → session → long-poll delivery; event with unknown card,
  foreign display or out-of-range duration; image endpoints 404 without an
  active session or for a foreign display or camera; content type and size
  limits; `no-store`; stream limits and close on session end; WebSocket
  reconnect and REST fallback; nothing camera-related in logs, audit or
  backups.
- Security tests for sensitive actions: each of the 7 conditions failing
  alone, expired window, replay, double tap, CSRF, cross-profile session
  ID, Cast session, plain HTTP with and without the opt-in, a forbidden
  pair refused by the adapter, a normal action with `lock.*` or `cover.*`
  still rejected, open/close refused in a non-matching cover state.
- Rollback: remove `cameraCards` and `sensitiveActions` (or set
  `allowSensitiveActions: false`). Displays and the actions of ADR 0012 are
  unaffected.
