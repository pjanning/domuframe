# ADR 0015 — Google Cast without DashCast
Status: **Proposed** (needs owner decisions and a hardware spike before
implementation)
Date: 2026-12-03

## Context
Cast smart displays (Google Nest Hub, Lenovo Smart Display) should show a
DomuFrame display page. The owner requires a solution **without DashCast**
(third-party receiver, unreliable). Constraints from PRODUCT/SECURITY:
displays never receive a Home Assistant token, live data only for enrolled
devices, no aggressive takeover of a Cast device, no guarantee of continuous
Cast, local browsers stay fully usable.

Facts established by desk research on 2026-12-03 (sources below; nothing
verified on a device yet):
- Cast devices only run *receiver apps* identified by an app ID registered
  in the Google Cast SDK Developer Console (one-time USD 5 per developer
  account). Unpublished apps run only on devices registered by serial
  number; published apps run on every device. Published receiver URLs must
  be HTTPS. Google requires the receiver SDK to be loaded from gstatic.com.
- A receiver idles out after about 10 minutes on Nest Hub unless it sets
  `disableIdleTimeout` and keeps a media element active (Home Assistant's
  own receiver reloads a dummy image every 9 minutes for this reason).
- Home Assistant's `media_player.play_media` can launch an arbitrary app
  ID (`media_content_type: cast`, `{"app_id": …}`) but cannot pass it a URL.
  Speaking the Cast v2 protocol directly (TLS to port 8009, length-prefixed
  protobuf `CastMessage`, JSON payloads) is small enough to implement in
  Node without dependencies. The Cast control channel itself is
  unauthenticated on the LAN; this is inherent to Cast.
- A receiver page that embeds DomuFrame in an iframe makes DomuFrame a
  cross-site frame: the current `SameSite=Strict` device cookie is never
  sent there.

## Options
| Option | Summary | Verdict |
|---|---|---|
| A. HA Cast (`cast.show_lovelace_view`) + Webpage card | No own app ID; Lovelace on the device, DomuFrame in an iframe | Rejected as product path: needs a long-lived DomuFrame credential in a Lovelace card (readable by every HA user), heavy Lovelace runtime on the device, timeouts reported by users. May be documented later as an unsupported workaround. |
| B. Per-household receiver app | Every user registers an own app ID pointing to their own DomuFrame URL | Rejected as default: USD 5 and Google console work per household. |
| **C. Project receiver + DomuFrame sender** | One published receiver app owned by the project, static page on GitHub Pages; DomuFrame backend launches it and tells it which display URL to show | **Proposed** |

## Proposed design (option C)
1. **Receiver** (`cast/receiver/` in this repository, published to GitHub
   Pages, ≈ 100 lines, no build step): loads the Cast receiver SDK from
   gstatic (Google requirement; this page is not a DomuFrame display page,
   so the display CSP is unaffected), sets `disableIdleTimeout` and
   `touchScreenOptimizedApp`, keeps a tiny media element alive, listens on
   the namespace `urn:x-cast:io.github.pjanning.domuframe` for
   `{ "type": "show", "url": "https://…" }` and shows that URL full-screen
   in an iframe. It accepts only `https:` URLs and stores nothing.
2. **Sender in DomuFrame** (`src/adapters/cast-client.js`, `node:tls`,
   hand-written protobuf framing): Cast devices are configured by IP or
   host name in settings (no mDNS; no `host_network` permission). The admin
   page gets *Cast now* / *Stop* per device; optional schedule per display
   profile. Before launching, DomuFrame checks `RECEIVER_STATUS`: if
   another app is running it does **not** take over unless the owner
   enabled `takeover` for that device. After a user stops the cast, the
   automatic re-launch pauses until the next scheduled window.
3. **Authentication of the cast session**: DomuFrame mints a one-time,
   60-second launch token per launch and sends
   `https://<display-host>/display/<id>/cast?t=<token>`. The server
   exchanges it once for a **cast session cookie**
   (`HttpOnly; Secure; SameSite=None; Partitioned`, 24 h, renewed by
   re-launch), bound to one display profile and stored as a hash like
   device tokens. Cast sessions are **read-only**: action buttons are never
   rendered or accepted for them. They require TLS via
   `server.trustedProxies`; plain-HTTP cast sessions are refused. Fallback
   if the device rejects partitioned cookies (spike question): the page
   keeps the token in memory and sends it as a request header, never in
   later URLs.
4. **HTTPS reachability**: a dedicated hostname for the **display
   listener only** (e.g. `frame.example.org` → port 8090) through the
   owner's tunnel; the admin listener is never exposed (unchanged). Because
   the cast device cannot complete a Cloudflare Access login inside the
   receiver, that hostname needs an Access *bypass* (or IP-restricted
   policy for the home's public address) and relies on DomuFrame's own
   enrolment. This exposes enrolment and display endpoints to the
   internet; the existing rate limits, unauthenticated mock-only behaviour
   in live mode and token hashing apply. Documented as an explicit owner
   decision in the user docs.

## Implementation state
- 2026-12-03: owner agreed to register the Cast developer account and to a
  public display hostname through the tunnel. Receiver page
  (`cast/receiver/`, Pages workflow, unit tests) implemented,
  **unverified on devices**; sender and cast sessions not implemented.
  Maintainer steps: [docs/development/cast-receiver.md](../development/cast-receiver.md).

## Assistant timers, alarms and reminders
Timers, alarms and reminders belong to the Assistant in the device
firmware, not to the running Cast app; a receiver page cannot read, block
or show them. Expected (unverified) behaviour while the receiver runs:
they still ring with a system overlay and answer voice queries, but the
countdown normally shown on the home/ambient screen is not visible.

Risk: the keep-alive image makes the session look like active media
playback. "Hey Google, stop" (said to silence a ringing timer) or a media
stop may then also end the receiver. Under the takeover rule above that
would count as a user stop and keep the display away until the next
scheduled window, although nobody wanted to stop it.

Mitigations, decided after spike question 6:
- If `disableIdleTimeout` alone keeps the receiver alive, drop the media
  keep-alive so the session has no media to stop.
- Otherwise the sender distinguishes the stop reason where the Cast
  status allows it, and treats a stop that is not followed by another app
  as transient: re-launch after a short back-off (e.g. 2 minutes, at most
  a few times per window) instead of pausing until the next window. A
  stop followed by another app keeps the no-takeover rule.

Showing the Assistant's own timers inside DomuFrame is out of scope for
this ADR: Google offers no supported API for them. Timer display would go
through Home Assistant entities and needs its own ADR.

## Spike before implementation (hardware, owner)
With an **unpublished** app ID registered to the owner's devices:
1. Does the receiver stay up 24 h (idle timeout, ambient mode, firmware)?
2. Are `SameSite=None; Partitioned` cookies stored in the cross-site
   iframe, and do they survive re-launch and reboot?
3. Do touch events reach the iframe (calendar navigation)?
4. Does the Lenovo Smart Display (no Google updates since 2023) run the
   receiver SDK and the ES5 display?
5. Behaviour when the user stops the cast or another app is cast.
6. Interaction with Assistant timers, alarms and reminders (see below):
   do they still ring and show an overlay, is the countdown visible, and
   does "Hey Google, stop" or dismissing a ringing timer end the cast
   session or only the alert?
Results go into docs/user/compatibility.md; the design above is adjusted
before code is written.

## Consequences
- Owner decisions needed: register a Google Cast developer account
  (USD 5, owner's Google account becomes the publisher of the receiver),
  enable GitHub Pages for the repository, accept a public display hostname
  with Access bypass.
- New attack surface: internet-reachable display listener; unauthenticated
  LAN control of Cast devices (inherent). Cast sessions cannot trigger
  actions.
- One external dependency at runtime of the *device* (gstatic SDK), none in
  the DomuFrame container.
- Continuous Cast stays best effort (ROADMAP M3); browsers remain the
  primary display path.

## Sources
- Cast registration and publishing: https://developers.google.com/cast/docs/registration
- Receiver SDK hosting: https://developers.google.com/cast/docs/web_receiver/basic
- Receiver options (`disableIdleTimeout`): https://developers.google.com/cast/docs/reference/web_receiver/cast.framework.CastReceiverOptions
- Smart displays and touch: https://developers.google.com/cast/docs/web_receiver/optimize-smart-displays
- Home Assistant receiver keep-alive: https://github.com/home-assistant/frontend/pull/10586
- HA cast `app_id` launch: https://github.com/home-assistant/core/blob/dev/homeassistant/components/cast/media_player.py
- pychromecast quick play apps: https://github.com/home-assistant-libs/pychromecast/blob/master/pychromecast/quick_play.py
- Cast v2 protocol notes: https://github.com/thibauts/node-castv2
- Partitioned cookies: https://privacysandbox.google.com/cookies/guides/embeds
