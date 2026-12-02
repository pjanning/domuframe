# Troubleshooting

| Symptom | Check |
|---|---|
| Sidebar page shows "Invalid" configuration | The admin page lists each error with its path, e.g. `displays.flur.calendars[0]: unknown reference`. Fix `settings.yaml`; restore `settings.yaml.previous` or a backup if needed. |
| Display shows "DomuFrame is not ready yet" | Configuration invalid, or `homeAssistant.mode` cannot run here (`supervisor` only as Home Assistant app). Check the admin page. |
| Display shows "This device is not enrolled" | Live data requires enrolment: admin page → **Enrol device**, then enter the code at `/enrol` on the tablet. Clearing browser data removes the enrolment. |
| Display shows "enrolled for another display" | The device belongs to another profile. Revoke it in the admin page and enrol it for this profile. |
| Action button outlined red | See the action log in the admin page for the outcome (e.g. `cooldown`, `target_unavailable`, `outcome_unknown`) and [actions.md](actions.md). |
| Changes to `settings.yaml` have no effect | Press **Reload file** in the admin editor (or save there); invalid files are not applied and the errors are listed. |
| Display shows "Display profile not found" | The ID in `/display/<id>` must match a key under `displays`. IDs are lower case. |
| Tablet cannot connect | Display port enabled under **Network**? Correct host port? Firewall/VLAN rules allow the tablet to reach the port? |
| "Connection lost" badge | The tablet lost the server; the last view stays visible and the display retries with backoff up to 5 minutes. |
| "Data outdated" in the header | Home Assistant data could not be refreshed; the time in brackets is the last successful update. See polling state on the admin page. |
| Wrong time on the tablet | The clock follows the server time and zone (`server.timezone`), not the tablet clock. Check the Home Assistant host time. |
| Entity not found in the search | Search by words, e.g. `pv power` or `lumi temperature`; disabled entities are not listed. |
| Admin page returns 403 | Admin requests must come through Home Assistant ingress. Direct access to port 8099 is rejected by design. |
| `429 rate_limited` | Too many requests from one address (e.g. a reload loop). Waits are given in `Retry-After`. |

## Logs
**Settings → Apps → DomuFrame → Log**. Logs never contain calendar content
or tokens. Set `DOMUFRAME_LOG_LEVEL=debug` only in development.

## Health endpoints (display port)
- `/healthz` — process alive.
- `/readyz` — `ok`, `degraded` (data source errors), `starting` or
  `misconfigured` (HTTP 503).

When reporting issues, include version, browser/WebView version and the
admin status, but never real calendar content or tokens.
