# Cast receiver (maintainers)

Design: [ADR 0015](../adr/0015-cast-without-dashcast.md). Status:
**receiver page implemented and unit-tested; nothing verified on a Cast
device; the DomuFrame sender is not implemented yet.**

## What it is
`cast/receiver/` is a static Google Cast Web Receiver (HTML, ES5 script,
CSS, a 1×1 keep-alive image). It loads the Cast receiver SDK from gstatic
(Google requirement), waits for `{ "type": "show", "url": "https://…" }` on
the namespace `urn:x-cast:io.github.pjanning.domuframe` and shows that URL
in a full-screen iframe. Only `https:` URLs are accepted. Every 9 minutes
it plays the keep-alive image through the media player so smart displays
do not end the session after about 10 minutes.

Tests: `domuframe/tests/unit/cast-receiver.test.js` (fake receiver
framework, URL rules, ES5 parse, no inline code).

## Hosting
`.github/workflows/pages.yaml` publishes the folder to GitHub Pages on
every change on `main`:
`https://<owner>.github.io/domuframe/receiver/`.
One-time setup: repository **Settings → Pages → Build and deployment →
Source: GitHub Actions** (the repository must be public on the free plan).

## Registering the app (one-time, maintainer)
1. Open the [Google Cast SDK Developer Console](https://cast.google.com/publish)
   with the maintainer's Google account (one-time USD 5 registration fee).
2. **Add new application → Custom Receiver**. Name `DomuFrame`, receiver
   application URL `https://<owner>.github.io/domuframe/receiver/`.
   Note the **application ID** (8 characters).
3. **Add new device** for each test device: serial number (Google Home app
   → device → Settings → Device information, or on the back/bottom of the
   device) and a description. Status turns *Ready for testing* after about
   15 minutes; **restart the device** afterwards.
4. Keep the app **unpublished** during the hardware spike (it then runs
   only on registered devices). Publish only after the spike passed and
   ADR 0015 is accepted.

The application ID is not a secret; it will be a constant in DomuFrame's
sender once published.

## Hardware spike (before sender implementation)
Until the sender exists, launch the receiver from a desktop Chrome sender
page or a small script, then send `show` with a test HTTPS URL. Record for
each device (Nest Hub, Lenovo Smart Display 10) the questions listed in
ADR 0015 in [docs/user/compatibility.md](../user/compatibility.md), using
the checklist there (it includes the timer/alarm cases).
