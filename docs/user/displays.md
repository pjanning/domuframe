# Displays

Each display profile has its own URL on the display port:

```
http://<home-assistant-host>:<display-port>/display/<profile-id>
```

Optional `?mode=month|week|standby` selects the start mode (only allowed
modes are honoured); `?diag=1` shows the diagnostics overlay (see
[compatibility.md](compatibility.md)). All displays share one server and one polling cycle;
adding displays does not add Home Assistant load.

## Modes
- **Month** — header (clock, date, weather), month grid Monday–Sunday with
  4–6 weeks, coloured labels, `+N` for more events, legend/calendar filter,
  upcoming events, notices, up to six sensor values and optional action
  buttons. Tap a day for its full agenda; close returns to the month.
- **Week** — ISO calendar week, seven day rows with all-day events first,
  then chronological; empty days say so. "N more" opens the day agenda.
- **Standby** — large clock, date, weather, next event and up to two
  notices; in landscape also today/tomorrow. Readable from a distance.
  Any touch returns to the previous calendar view and navigation state.

Navigation: ‹ / › and **Today** for month or week, mode buttons, optional
horizontal swipe, keyboard ←/→/Esc. Regular data refresh never jumps back to
today.

## Layout
The layout follows the browser viewport (CSS pixels), not the device's
physical pixels:
- **Portrait** (tested in emulation at 600×960 and 1200×1920): stacked
  layout, upcoming and notices side by side.
- **Landscape** (1024×600, 1280×800): calendar left, legend, notices,
  upcoming and sensors right. Standby shows the clock left and the agenda
  right.

## Automatic standby and night
- After `idleSeconds` without touch the display switches to standby.
- Inside the `night` window the theme gets darker and less dense. Real
  brightness control or screen-off needs a device integration (e.g. Fully
  Kiosk Browser via Home Assistant); DomuFrame does not fake it.

## Offline behaviour
The display refreshes every 30 s using ETags (unchanged data costs one tiny
304 response). On network errors the last view stays visible, an indicator
"Connection lost" appears, and retries back off up to 5 minutes. Stale or
missing Home Assistant data is labelled in the header.

## Tablet setup notes
- Any browser works; a kiosk browser such as Fully Kiosk Browser is
  optional (check its supported Android version and licence terms).
- Put the tablet in an isolated network segment and allow only the display
  port. Check the battery for long-term charging.
- Not yet tested on the reference MEDION tablet or on Nest Hub (see
  docs/STATUS.md).

## Data shown to displays
Displays receive event titles, times, calendar labels/colours, weather,
configured sensor values and notices of their own profile only. Event
descriptions, locations and entity IDs are never sent.

## Enrolling a tablet (live data)
With live Home Assistant data (`homeAssistant.mode: supervisor`) every
display device must be enrolled once:

1. Sidebar → **DomuFrame** → **Display profiles** → **Enrol device** next to
   the profile. A QR code, a link and a code such as `K7QM-2XPA` appear
   (valid 10 minutes).
2. Scan the QR code with the tablet camera (or open the link, or open
   `http://<home-assistant>:<display-port>/enrol` and type the code), then
   tap **Enrol**. Set `server.displayBaseUrl` so the QR code points to the
   address tablets use.
3. The tablet is redirected to its display and stays enrolled (HttpOnly
   cookie). Clearing the browser data requires a new code.
4. **Enrolled devices** lists all tablets with last activity; **Revoke**
   removes access immediately.

A device is bound to exactly one profile. In mock mode displays stay open;
enrolment works there too, to prepare tablets before switching to live data.
The display port uses plain HTTP: keep tablets in a trusted, isolated
network or put a TLS reverse proxy in front.
