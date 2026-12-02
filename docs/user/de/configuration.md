# Konfiguration (`settings.yaml`, Schema-Version 1)

DomuFrame liest in der App `/config/settings.yaml` – auf dem Host
`addon_configs/local_domuframe/settings.yaml`, erreichbar über die App
**Samba share** oder **SSH** – bzw. bei der Entwicklung
`domuframe/.dev-data/settings.yaml`. Beim ersten Start wird die Datei aus
[`examples/settings.example.yaml`](../../../domuframe/examples/settings.example.yaml)
angelegt.

Bearbeiten in der Verwaltung (**Konfiguration bearbeiten → Speichern &
anwenden**) oder extern und dann **Datei neu laden**; ein Neustart ist nicht
nötig (ADR 0010). Die Datei wird streng geprüft: unbekannte Schlüssel,
falsche Typen, unbekannte Verweise, ungültige Farben, Zeitfenster oder
Wertebereiche werden mit ihrer Position in der Verwaltung und im Log
gemeldet. **Ungültige Einstellungen werden nie aktiviert**; Displays zeigen
dann „nicht bereit“.

Alle Entity-IDs in Beispielen sind Platzhalter.

## `version`
Pflicht, muss `1` sein. Neuere Versionen werden abgelehnt (Backup
zurückspielen oder DomuFrame aktualisieren).

## `server`
| Schlüssel | Standard | Hinweise |
|---|---|---|
| `displayPort` | `8090` | nur Entwicklung; die App nutzt den Port aus dem Manifest |
| `adminPort` | `8099` | nur Entwicklung; die App nutzt den Ingress-Port 8099; muss sich von `displayPort` unterscheiden |
| `locale` | `de-DE` | `de` oder `en` mit optionaler Region (`en-GB`); bestimmt die Sprache der Oberfläche; Uhr im 24-h-Format |
| `timezone` | `Europe/Berlin` | IANA-Zeitzone; alle Datumswerte werden auf dem Server berechnet |
| `displayBaseUrl` | keine | Adresse, unter der Tablets den Display-Port erreichen, z. B. `http://192.0.2.10:8090`; für Anmelde-Links und QR-Codes (ohne Angabe schlägt die Verwaltung eine vor) |
| `trustedProxies` | keine | bis zu 5 IP-Adressen von TLS-Reverse-Proxys vor dem Display-Port; nur deren `X-Forwarded-Proto: https` gilt als sichere Verbindung für Aktionen |

## `homeAssistant`
| Schlüssel | Standard | Bereich |
|---|---|---|
| `mode` | `mock` | `mock` (Beispieldaten), `supervisor` (Home-Assistant-App, nutzt das Supervisor-Token) oder `standalone` (Entwicklung, `DOMUFRAME_HA_URL`/`DOMUFRAME_HA_TOKEN`). Bei echten Daten müssen Displays angemeldet werden (ADR 0007). |
| `polling.calendarsSeconds` | 60 | 15–3600 |
| `polling.sensorsSeconds` | 30 | 10–3600 |
| `polling.weatherSeconds` | 300 | 60–86400 |
| `requestTimeoutSeconds` | 10 | 1–60 |
| `maxConcurrency` | 4 | 1–8 gleichzeitige Anfragen an Home Assistant |
| `horizonMonths` | 12 | 1–24; so weit lässt sich vor und zurück blättern |

## `calendars` (max. 20)
| Schlüssel | Pflicht | Hinweise |
|---|---|---|
| `id` | ja | `[a-z0-9][a-z0-9_-]{0,31}`, eindeutig |
| `entity` | ja | `calendar.*` |
| `label` | ja | ≤ 40 Zeichen, in Legende und Listen angezeigt |
| `color` | ja | `#rrggbb`; immer zusammen mit dem Namen angezeigt |
| `role` | nein | `default` oder `waste` (Abfallkalender) |

## `weather`
`entity: weather.*` – aktueller Zustand und Temperatur.
`forecastDays` (0–5, Standard 3) zeigt eine Tagesvorhersage im Standby und
die heutige Höchst-/Tiefsttemperatur im Kopf. Dafür wird der lesende
HA-Dienst `weather.get_forecasts` genutzt (ADR 0009); `0` schaltet das ab.

## `sensors` (max. 20, max. 6 je Display)
`id`, `entity`, `label` (Pflicht); `decimals` (0–3, Standard 1), `unit`
(ersetzt die Einheit aus HA), `icon` (`thermometer`, `bolt`, `battery`,
`info`, `trash`, `clock`, `washer`, `bell`, `moon`, `sun`, `power`, `bulb`,
`play`, `home`). Unbekannte oder nicht verfügbare Werte erscheinen als
„nicht verfügbar“; es werden nie Werte erfunden.

## `alerts` (Hinweiskarten, max. 50)
Gemeinsame Schlüssel: `id`, `type`, `priority` (0–100, Standard 50),
`title`, `text`, `icon`, `maxAgeSeconds` (30–86400, Standard 900; ältere
Quelldaten lösen nie eine Karte aus). Karten werden nach Priorität, dann
Aktualität, dann ID sortiert.

| `type` | Weitere Schlüssel | Erscheint, wenn |
|---|---|---|
| `waste_tomorrow` | `calendar` (Kalender-ID), `showAfter` (`HH:MM`, Standard 17:00) | der Kalender morgen (lokales Datum) einen Termin hat und es nach `showAfter` ist |
| `upcoming_event` | `withinMinutes` (1–1440, Standard 30), optional `calendars` | ein Termin mit Uhrzeit innerhalb des Zeitfensters beginnt |
| `entity_equals` | `entity`, `value`, `title` (Pflicht), `forSeconds` | der Zustand exakt `value` ist |
| `numeric_threshold` | `entity`, `above` und/oder `below`, `unit` (Pflicht), `title` (Pflicht), `hysteresis`, `forSeconds` | der Zahlenwert die Schwelle überschreitet **und** die Einheit aus HA gleich `unit` ist |
| `combined` | `match` (`all`/`any`), `conditions` (1–5), `title` (Pflicht), `forSeconds` | alle bzw. mindestens eine Bedingung erfüllt ist; jede Bedingung ist `{entity, value}` oder `{entity, above/below, unit}` |

- `forSeconds` (0–86400): Die Bedingung muss so lange ununterbrochen gelten,
  bevor die Karte erscheint (gemessen nach jeder Sensorabfrage, auch ohne
  geöffnetes Display; beginnt nach einer Unterbrechung oder einem Neustart
  der App von vorn).
- `hysteresis` (nur `numeric_threshold`): Eine aktive Karte bleibt, bis der
  Wert die Schwelle um diesen Betrag unterschreitet (z. B. `above: 2000`,
  `hysteresis: 200` verschwindet erst unter 1800 W).
- Fehlende, nicht verfügbare oder veraltete Daten (`maxAgeSeconds`) und
  abweichende Einheiten lösen nie eine Karte aus und setzen `forSeconds`
  zurück.

Beispiel – hohe Einspeisung seit 10 Minuten, ohne Flackern:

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

Hinweiskarten sind Informationen, keine Alarmanlage.

## `actions` (max. 20)
Aktionsknöpfe, siehe [actions.md](actions.md).

## `displays` (1–20 Profile)
Der Schlüssel ist die Profil-ID in `/display/<id>`. `api` und `assets` sind
reserviert.

| Schlüssel | Standard | Hinweise |
|---|---|---|
| `orientation` | `portrait` | Angabe für die Vorschau; das Layout folgt dem tatsächlichen Bildschirm |
| `defaultMode` | erste erlaubte | `month`, `week` oder `standby` |
| `allowedModes` | alle drei | mindestens eine |
| `idleSeconds` | 120 | 5–86400, oder `0` für keinen automatischen Standby |
| `theme` | `dark` | `dark` oder `light` |
| `calendars` | alle | Kalender-IDs für dieses Display |
| `sensors` | keine | bis zu 6 Sensor-IDs, in Reihen zu je höchstens drei. Auf kleinen Hochformat-Bildschirmen (600×960) mit mehr als 3 Sensoren `upcomingLimit: 3` setzen, damit alles ohne Scrollen passt. |
| `alerts` | keine | Hinweis-IDs für dieses Display |
| `night` | keine | `{start: 'HH:MM', end: 'HH:MM'}`, darf über Mitternacht gehen |
| `cast` | aus | `{enabled, mediaPlayer: media_player.*}` – nur Angabe für eine spätere HA-Automation |
| `upcomingLimit` | 5 | 1–12 Einträge in „Nächste Termine“ |
| `maxAlerts` | `{standby: 2, other: 3}` | Standby 0–2, sonst 0–5 |
| `actions` | keine | Aktionsknöpfe für dieses Display (max. 8), siehe [actions.md](actions.md) |
| `actionsOverHttp` | `false` | bei echten Daten Aktionen auch über unverschlüsseltes HTTP erlauben (bewusste Risikoübernahme, ADR 0014) |
