# Configuration reference (`settings.yaml`, schema version 1)

DomuFrame reads `/config/settings.yaml` in the app — on the host
`addon_configs/local_domuframe/settings.yaml`, reachable via the Samba or
SSH app — or
`domuframe/.dev-data/settings.yaml` (development). On first start the file is
created from [`examples/settings.example.yaml`](../../domuframe/examples/settings.example.yaml).
Edit it in the admin page (**Edit configuration** → **Save & apply**) or
externally and press **Reload file**; no restart is needed (ADR 0010). The
file is validated strictly: unknown keys, wrong types, unknown
references, invalid colours, time windows or ranges are reported with their
path on the admin page and in the log. **Invalid settings are never
activated**; displays then show a "not ready" page.

All entity IDs in examples are placeholders. Do not assume any entity
exists.

## `version`
Required, must be `1`. Newer versions are refused (restore a backup or
update DomuFrame).

## `server`
| Key | Default | Notes |
|---|---|---|
| `displayPort` | `8090` | Development only; the app uses the manifest port. |
| `adminPort` | `8099` | Development only; the app uses ingress port 8099. Must differ from `displayPort`. |
| `locale` | `de-DE` | `de` or `en` with optional region (`en-GB`). Selects UI language. Clock is 24 h. |
| `timezone` | `Europe/Berlin` | IANA zone; all dates are computed on the server. |
| `displayBaseUrl` | none | address tablets use to reach the display port, e.g. `http://192.0.2.10:8090`; used for enrolment links and QR codes (without it the admin page suggests one) |
| `trustedProxies` | none | up to 5 IP addresses of TLS reverse proxies in front of the display port; only their `X-Forwarded-Proto: https` counts as secure transport for actions |

## `homeAssistant`
| Key | Default | Range |
|---|---|---|
| `mode` | `mock` | `mock` (synthetic data), `supervisor` (Home Assistant app, uses the Supervisor token) or `standalone` (development, `DOMUFRAME_HA_URL`/`DOMUFRAME_HA_TOKEN`). With live data, displays require enrolment (ADR 0007). |
| `polling.calendarsSeconds` | 60 | 15–3600 |
| `polling.sensorsSeconds` | 30 | 10–3600 |
| `polling.weatherSeconds` | 300 | 60–86400 |
| `requestTimeoutSeconds` | 10 | 1–60 |
| `maxConcurrency` | 4 | 1–8 parallel requests to Home Assistant |
| `horizonMonths` | 12 | 1–24; navigation limit in both directions |

## `calendars` (max 20)
| Key | Required | Notes |
|---|---|---|
| `id` | yes | `[a-z0-9][a-z0-9_-]{0,31}`, unique |
| `entity` | yes | `calendar.*` |
| `label` | yes | ≤ 40 characters, shown in legend and lists |
| `color` | yes | `#rrggbb`; always paired with the label |
| `role` | no | `default` or `waste` (waste collection calendar) |

## `weather`
`entity: weather.*` — current condition and temperature.
`forecastDays` (0–5, default 3) shows a daily forecast in standby and today's
high/low in the header. It uses the read-only HA service
`weather.get_forecasts` (ADR 0009); `0` disables it.

## `sensors` (max 20, max 6 per display)
`id`, `entity`, `label` (required); `decimals` (0–3, default 1), `unit`
(overrides the HA unit), `icon` (`thermometer`, `bolt`, `battery`, `info`,
`trash`, `clock`, `washer`, `bell`, `moon`, `sun`, `power`, `bulb`, `play`,
`home`). Unknown or unavailable
states are shown as "not available"; no values are invented.

## `alerts` (max 50)
Common keys: `id`, `type`, `priority` (0–100, default 50), `title`, `text`,
`icon`, `maxAgeSeconds` (30–86400, default 900; older source data never
triggers a card). Cards are sorted by priority, then recency, then ID.

| `type` | Extra keys | Fires when |
|---|---|---|
| `waste_tomorrow` | `calendar` (calendar ID), `showAfter` (`HH:MM`, default 17:00) | the calendar has an event tomorrow (local date) and the local time is after `showAfter` |
| `upcoming_event` | `withinMinutes` (1–1440, default 30), optional `calendars` | a timed event of the display starts within the window |
| `entity_equals` | `entity`, `value`, `title` (required), `forSeconds` | the state equals `value` exactly |
| `numeric_threshold` | `entity`, `above` and/or `below`, `unit` (required), `title` (required), `hysteresis`, `forSeconds` | the numeric state crosses the threshold **and** the HA unit equals `unit` |
| `combined` | `match` (`all`/`any`), `conditions` (1–5), `title` (required), `forSeconds` | all/any conditions hold; each condition is `{entity, value}` or `{entity, above/below, unit}` |

- `forSeconds` (0–86400): the condition must hold continuously this long
  before the card appears (measured after every sensor poll, also when no
  display is open; restarts after an interruption or an app restart).
- `hysteresis` (numeric_threshold): once active, the card stays until the
  value is beyond the threshold by this amount (e.g. `above: 2000`,
  `hysteresis: 200` clears below 1800 W).
- Missing, unavailable or stale data (`maxAgeSeconds`) and unit mismatches
  never trigger a card and reset `forSeconds`.

Example — high feed-in for 10 minutes, without flicker:

```yaml
- id: grid_export
  type: numeric_threshold
  entity: sensor.export_power
  above: 2000
  unit: W
  hysteresis: 200
  forSeconds: 600
  title: Hohe Einspeisung
```

Alert cards are information, not an alarm system.

## `actions` (max 20)
Action buttons; see [actions.md](actions.md).

## `displays` (1–20 profiles)
The key is the profile ID used in `/display/<id>`. `api` and `assets` are
reserved.

| Key | Default | Notes |
|---|---|---|
| `orientation` | `portrait` | Metadata for previews; the layout follows the actual viewport. |
| `defaultMode` | first allowed | `month`, `week` or `standby` |
| `allowedModes` | all three | at least one |
| `idleSeconds` | 120 | 5–86400, or `0` to disable automatic standby |
| `theme` | `dark` | `dark` or `light` |
| `calendars` | all | calendar IDs shown on this display |
| `sensors` | none | up to 6 sensor IDs, shown in rows of up to three. On small portrait screens (600×960) with more than 3 sensors set `upcomingLimit: 3` so everything fits without scrolling. |
| `alerts` | none | alert IDs evaluated for this display |
| `night` | none | `{start: 'HH:MM', end: 'HH:MM'}`, may cross midnight |
| `cast` | disabled | `{enabled, mediaPlayer: media_player.*}` — metadata for a later HA automation |
| `upcomingLimit` | 5 | 1–12 entries in "Upcoming" |
| `maxAlerts` | `{standby: 2, other: 3}` | standby 0–2, other 0–5 |
| `actions` | none | action button IDs for this display (max 8), see [actions.md](actions.md) |
| `actionsOverHttp` | `false` | with live data, allow actions over plain HTTP (explicit risk acceptance, ADR 0014) |
