# Compatibility matrix

Only results measured on real hardware count as "verified". Emulated
browser tests are listed separately and never replace device tests
(PRODUCT.md §9, ROADMAP M1).

## Home Assistant

| Platform | Version | Status | Evidence |
|---|---|---|---|
| Home Assistant OS, amd64 | HAOS 18.4, Supervisor 2026.11.0, Core 2026.11.0 | **verified** | local install, updates 0.1→0.7, ingress admin, display port, live data, enrolment, actions (docs/STATUS.md) |
| Home Assistant OS, aarch64 (e.g. Raspberry Pi, HA Green/Yellow) | – | not available | CI builds and smoke-tests the arm64 image under emulation; enabled in the manifest only after that and a hardware test |
| Home Assistant Container / Core | – | not supported | apps require the Supervisor |

## Display clients

| Device / browser | OS / WebView | Viewport | Status | Notes |
|---|---|---|---|---|
| MEDION Lifetab X10302 (MD 60347) | pending | pending | **not yet tested** | reference device; human gate M1 |
| Chromium (Playwright, emulated) | Chromium 143 headless | 600×960, 1200×1920, 1024×600, 1280×800 | emulated only | 21 E2E tests; mode switch p95 ≈ 2–18 ms on a dev machine |
| Google Nest Hub | Cast receiver | 1024×600 | **not supported yet** | Cast deferred; requires HTTPS, see ROADMAP |
| Lenovo Smart Display 10 | Cast receiver | 1280×800 | **not supported yet** | as above |
| Desktop browsers (Chrome, Firefox, Edge) | current | any | works (used during development) | not a kiosk target |

## How to test a device (diagnostics mode)

1. Enrol the device (live data) or use mock mode.
2. Open `http://<home-assistant>:8090/display/<profile>?diag=1`.
3. A black box at the bottom shows user agent (Android/WebView version),
   viewport, pixel ratio, load time and feature support. Tap
   **Measure mode switch** for median/p95 of 20 switches.
4. Record in this table: device, Android version, WebView/browser version
   from the user agent, viewport, cold-start time (median of 10 reloads,
   target ≤ 2 s), mode switch p95 (target ≤ 150 ms).
5. 24-hour test: leave `/display/<profile>` open for 24 h; note the WebView
   memory at start and end (Android: Settings → Developer options → Running
   services, or `adb shell dumpsys meminfo`). Target: no continuous growth.

Nothing measured in diagnostics mode is sent anywhere.

## Cast spike checklist (Nest Hub, Lenovo Smart Display)

Not runnable by end users yet: needs the unpublished receiver app and a
registered device ([cast-receiver.md](../development/cast-receiver.md)).
Record per device and firmware version; questions from ADR 0015.

| # | Test | Pass if |
|---|---|---|
| 1 | Receiver showing a display page for 24 h | still shown, no idle exit, no ambient mode |
| 2 | Re-launch and device reboot | cast session cookie still valid |
| 3 | Touch: month navigation in the calendar | taps reach the page |
| 4 | Lenovo Smart Display 10 | receiver SDK and ES5 display load |
| 5a | User stops the cast (touch / Google Home app) | DomuFrame does not re-launch until the next window |
| 5b | Another app is cast | DomuFrame does not take over (unless `takeover`) |
| 6a | "Hey Google, set a timer for 1 minute" while DomuFrame is shown | timer starts; note whether a countdown is visible |
| 6b | Timer rings | alert audible with overlay; DomuFrame still running afterwards |
| 6c | Ringing timer silenced with "Hey Google, stop" | only the alert stops; note if the cast ends |
| 6d | Ringing timer dismissed by touch | only the alert stops; note if the cast ends |
| 6e | Alarm and reminder ring | as 6b–6d |
| 6f | "Hey Google, stop" with no alert ringing | note whether the cast ends |

## Server stability (soak test)

`node --expose-gc scripts/soak.js <minutes> <displays>` runs the server with
simulated displays (view polling every second, month navigation, page
reloads) and reports heap growth. Results are recorded in docs/STATUS.md.
The full 24 h run should be repeated on the target HA hardware.
