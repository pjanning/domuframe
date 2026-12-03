# Google Cast / Nest Hub

**Not available yet.** A Cast path without DashCast is in preparation
(ADR 0015: own receiver app, launched by DomuFrame, read-only cast
sessions over HTTPS). Cast devices cannot open arbitrary web pages on their
own.

## Current state
- The `cast` block of a display profile (`enabled`, `mediaPlayer`) is
  validated metadata only. Nothing is cast automatically. Profiles with
  `cast.enabled` cannot have action buttons (read-only by design).
- Display pages send `X-Frame-Options: DENY` and `frame-ancestors 'none'`;
  they cannot be embedded by Cast web-page receivers.
- The landscape layout at 1024×600 (Nest Hub) and 1280×800 (Lenovo Smart
  Display 10) is covered by emulated browser tests and the admin preview.

## Planned direction
The project prefers a solution **without DashCast**. Options under
evaluation:
1. an own Cast receiver application (Google Cast SDK registration, receiver
   page served over HTTPS), or
2. Home Assistant's built-in cast of a dashboard that embeds DomuFrame.

Both require DomuFrame to be reachable via **HTTPS with a certificate the
Cast device trusts** (browsers block HTTP content inside HTTPS pages), plus
an explicit, read-only, revocable display link and a per-display framing
exception (SECURITY.md). Before documenting an automation, the following
must be tested on real hardware: device generation and firmware, receiver
start, touch, interruption by media playback, and a gentle reconnect with
backoff (no aggressive re-cast loops).

If Cast is not available, DomuFrame stays fully usable in normal browsers.
