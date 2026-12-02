# Fehlerbehebung

| Problem | Prüfen |
|---|---|
| Verwaltung zeigt Konfiguration „Ungültig“ | Die Verwaltung listet jeden Fehler mit Position, z. B. `displays.flur.calendars[0]: unknown reference`. `settings.yaml` korrigieren; bei Bedarf `settings.yaml.previous` oder ein Backup zurückspielen. |
| Display zeigt „DomuFrame ist noch nicht einsatzbereit“ | Konfiguration ungültig, oder `homeAssistant.mode` passt nicht (`supervisor` nur als Home-Assistant-App). Verwaltung prüfen. |
| Display zeigt „Dieses Gerät ist für dieses Display nicht angemeldet“ | Echte Daten erfordern eine Anmeldung: Verwaltung → **Gerät anmelden**, dann den Code am Tablet unter `/enrol` eingeben. Gelöschte Browserdaten entfernen die Anmeldung. |
| Display zeigt „für ein anderes Display angemeldet“ | Das Gerät gehört zu einem anderen Profil. In der Verwaltung widerrufen und für dieses Profil neu anmelden. |
| Display zeigt „Display-Profil nicht gefunden“ | Die ID in `/display/<id>` muss einem Schlüssel unter `displays` entsprechen; IDs sind kleingeschrieben. |
| Aktionsknopf mit rotem Rand | Ergebnis im Aktionsprotokoll der Verwaltung ansehen (z. B. `cooldown`, `target_unavailable`, `outcome_unknown`), siehe [actions.md](actions.md). |
| Änderungen an `settings.yaml` wirken nicht | Im Editor der Verwaltung **Datei neu laden** (oder dort speichern); ungültige Dateien werden nicht übernommen, die Fehler werden angezeigt. |
| Entity in der Suche nicht gefunden | Nach Wörtern suchen, z. B. `pv power` oder `lumi temperature`; deaktivierte Entities erscheinen nicht. |
| Tablet erreicht DomuFrame nicht | Display-Port unter **Netzwerk** freigegeben? Richtiger Host-Port? Erlauben Firewall/VLAN den Zugriff auf diesen Port? |
| Hinweis „Verbindung unterbrochen“ | Das Tablet hat den Server verloren; die letzte Ansicht bleibt sichtbar, neue Versuche erfolgen in wachsenden Abständen bis 5 Minuten. |
| „Daten veraltet“ im Kopf | Daten aus Home Assistant konnten nicht aktualisiert werden; die Uhrzeit in Klammern ist die letzte erfolgreiche Aktualisierung. Status des Datenabrufs in der Verwaltung prüfen. |
| Falsche Uhrzeit auf dem Tablet | Die Uhr folgt der Serverzeit und `server.timezone`, nicht der Tablet-Uhr. Uhrzeit des Home-Assistant-Hosts prüfen. |
| Verwaltung antwortet mit 403 | Anfragen an die Verwaltung müssen über den Home-Assistant-Ingress kommen; direkter Zugriff auf Port 8099 wird bewusst abgelehnt. |
| `429 rate_limited` | Zu viele Anfragen von einer Adresse (z. B. Neulade-Schleife). Wartezeit steht in `Retry-After`. |

## Logs
**Einstellungen → Apps → DomuFrame → Protokoll**. Logs enthalten nie
Kalenderinhalte oder Tokens.

## Status-Adressen (Display-Port)
- `/healthz` – Prozess läuft.
- `/readyz` – `ok`, `degraded` (Fehler beim Datenabruf), `starting` oder
  `misconfigured` (HTTP 503).

Bei Fehlermeldungen bitte Version, Browser-/WebView-Version und den Status
aus der Verwaltung angeben, aber nie echte Kalenderinhalte oder Tokens.
