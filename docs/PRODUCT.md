# DomuFrame – Coding-Agent Briefing

> Your home. Your day. Your display.

## 1. Auftrag und Produktvision
Implementiere eine native Home-Assistant-App (Add-on), lokal betrieben als Supervisor-verwalteter Container, für digitale Familienkalender und kontextabhängige Smart-Home-Informationen. Home Assistant (HA) ist Datenquelle, nicht Rendering-Plattform. Alte Tablets sind First-Class-Clients. Das Produkt ist kein generischer Lovelace-Ersatz.

Referenzgerät: MEDION Lifetab X10302 MD 60347, 10,1 Zoll, Zielauflösung 1200 × 1920 im Hochformat. Tatsächliche Android-/WebView-Version vor der Freigabe am Gerät prüfen. Weitere Ziele: Google Nest Hub im Querformat, normale Browser und geeignete Smart-TV-Browser. Alle Displays nutzen denselben Server, aber individuelle Profile.

## 2. Verbindliche Produktprinzipien
- Local-first; kein Cloud-Konto, keine Telemetrie, keine externen Fonts oder CDNs zur Laufzeit.
- Standardmäßig read-only; ausschließlich explizit freigegebene Aktionsbuttons dürfen definierte HA-Aktionen auslösen. Kein direkter HA-Zugriff aus dem Display-Browser.
- Performance vor Animationen und visuellen Effekten.
- Bedienbar aus der Entfernung und per Touch, auch ohne Maus.
- Kalender bleibt Kernfunktion. Smart-Home-Informationen sind ergänzend und kontextabhängig.
- Keine Annahmen über Entity-IDs oder vorhandene Integrationen; alles konfigurierbar.
- Deutsch als Default, Englisch als zweite Sprache; Zeitzone Europe/Berlin als konfigurierbarer Default.

## 3. Architektur
```mermaid
flowchart TD
  HA[Home Assistant REST API] --> AD[HA Adapter]
  AD --> CA[Normalized cache]
  CA --> PR[Profile and alert engine]
  PR --> HTTP[HTTP server / SSR / JSON API]
  CFG[YAML config] --> PR
  ADMIN[Admin browser] --> HTTP
  HTTP --> MED[Medion / Kiosk browser]
  HTTP --> NEST[Nest Hub / DashCast]
  HTTP --> OTHER[Other browsers / TV]
```

Backend: unterstützte Node.js-LTS-Version, schlanker HTTP-Server (Express als vorgeschlagener Default), YAML-Parser mit sicheren Optionen, serverseitige Templates mit konsequentem HTML-Escaping. Keine Datenbank für V1 erforderlich. Cache im RAM, optional atomarer Snapshot im Datenvolume. Keine Geheimnisse im Cache. Polling serverseitig, dedupliziert über alle Displays. Separate Adapter-, Domain-, HTTP- und UI-Schichten. Admin-UI darf moderne Browser voraussetzen; Display-UI nicht.

### Verbindliche Struktur
Siehe `docs/ARCHITECTURE.md`; App-Verzeichnis ist selbstständiger Docker-Build-Kontext.

## 4. UI-Spezifikation
Dunkles, ruhiges Design: Hintergrund #10151d, Karten #1b2531, primärer Text #edf2f7, sekundärer Text #a2afbf, Trennlinien #283442. Kalenderfarben beispielsweise Blau #60a5fa, Violett #c084fc, Grün #6ee7b7, Amber #e5b96c. Farben durch Namen/Labels ergänzen. Systemschrift, keine Schatten, Blur-Effekte oder Animationen. Optional helles Theme. Alle Größen responsiv anhand des CSS-Viewports, nicht anhand physischer Pixel. Mindestens 44 CSS-Pixel große primäre Touchziele, sofern der Viewport dies zulässt. Testbreiten 600 × 960 und 1200 × 1920 sowie 1024 × 600 und 1280 × 800.

### 4.1 Monatsmodus (Hochformat)
- Header: große Uhrzeit, lokalisiertes Datum, Wetter-Icon und Temperatur.
- Monatskopf: vorheriger/nächster Monat, Heute.
- Sieben Spalten Montag bis Sonntag; 4–6 Wochen je nach Monat. Wochenenden dezent absetzen, heutigen Tag hervorheben.
- Farbige Terminlabels mit gekürztem Text, Überlauf als +N, mehrtägige und ganztägige Termine korrekt behandeln.
- Legende und Kalenderfilter.
- Darunter Liste der nächsten Termine (heute/morgen zuerst), Uhrzeit, Titel, Kalendername.
- Unten optional 2–3 Sensorwerte, etwa Raumtemperatur, PV-Leistung und Speicher-SoC.
- Antippen eines Tages zeigt dessen vollständige Agenda; Schließen führt zur bisherigen Ansicht zurück.
- Bei wenig Platz Agenda kürzen oder kontrolliert scrollbar machen; keine horizontale Scrollbar.

### 4.2 Wochenmodus
- Gleicher Header; Kalenderwoche und Navigationssteuerung.
- Sieben horizontal angeordnete Tageszeilen untereinander, jeweils Datum, Wochentag, Termine mit Zeit und Kalenderfarbe.
- Ganztägige Termine zuerst, danach chronologisch. Leere Tage verständlich anzeigen.
- Heute hervorheben. Vorherige/nächste Woche sowie Heute unterstützen.

### 4.3 Standbymodus
- Uhr als dominantes Element, Datum, Wetter.
- Nächster Termin (oder keine anstehenden Termine).
- Maximal 1–2 relevante Hinweiskarten; ohne Hinweise bewusst Leerraum.
- Optionale Sensorleiste. Aus mehreren Metern lesbar.
- Nach konfigurierbarer Inaktivität (Default 120 s) automatisch wechseln; Berührung stellt vorherigen Kalenderzustand wieder her. Standby darf auch als dauerhafter Startmodus konfiguriert werden.

### 4.4 Querformat / Nest Hub
- Header mit Uhr, Datum und Wetter; darunter zweispaltiges Layout.
- Links Agenda heute/morgen oder kompakter Wochen-/Monatskalender abhängig vom Modus.
- Rechts Hinweise und optional Energie-/Sensorinformationen.
- Kleine Displays priorisieren Agenda statt sieben eng gepackter Kalenderspalten; bei Bedarf Monatsansicht als expliziter Modus weiterhin verfügbar.
- Touchsteuerung optional; Kerninformationen müssen auch auf nicht interaktiven Clients sichtbar bleiben.

### 4.5 Navigation und Nachtmodus
- Sichtbare Modussteuerung Monat/Woche/Standby, optional horizontale Wischgesten als Ergänzung, nie als einzige Steuerung.
- Keine automatische Rückkehr zu Heute bei normalem Datenrefresh; nur bewusste Navigation.
- Nachtmodus per Profilzeitfenster (auch über Mitternacht): dunkleres Theme, reduzierte Informationsdichte. Display-Helligkeit und echtes Ausschalten nur über geeignete Geräteintegration (Fully Kiosk/HA), nicht durch vorgetäuschte Browser-APIs.
- Keine automatischen Screenshots oder Kamerazugriffe.

## 5. Home-Assistant-Integration
Alle HA-Requests ausschließlich serverseitig. Im App-Modus `http://supervisor/core/api` als API-Basis und `SUPERVISOR_TOKEN` als Bearer verwenden; `homeassistant_api: true`, kein manuell erstellter Token. Im lokalen Entwicklungsmodus Mock-Adapter; optional explizit konfigurierter HA-Token für Standalone-Entwicklung. Nur freigegebene GET-Endpunkte und exakt validierte Aktionen; keine generische Proxy-Route.

Vorgesehene HA REST-Endpunkte (gegen installierte HA-Version im Integrationstest verifizieren):
- GET /api/calendars: Kalender für Admin-Auswahl entdecken.
- GET /api/calendars/{calendar_entity_id}?start={ISO8601}&end={ISO8601}: Terminlisten je Kalender.
- GET /api/states/{entity_id}: konfigurierte Sensoren und Wetterzustand.
- GET /api/states: optional zur Admin-Entitätssuche, Ergebnisse serverseitig filtern; nicht an Displays durchreichen.

Wetter V1: aktueller Zustand und Temperatur aus weather-Entity; optionale Prognose erst nach Prüfung des passenden HA-Mechanismus. Forecast nicht aus veralteten Entity-Attributen voraussetzen. Abfallkalender ist ein normaler Kalender mit Rolle waste; alternativ explizit konfigurierter Sensor.

### Polling und Cache
- Kalender alle 60 s; Sensoren alle 30 s; Wetter alle 300 s als konfigurierbare Defaults.
- Ein Kalenderabruf pro Entity und Zeitfenster, unabhängig von Displayzahl. Begrenzte Parallelität (4), Timeout 10 s, Backoff bei Fehlern bis 5 min, keine überlappenden Poll-Zyklen.
- Kalenderfenster: laufender Monat plus je ein angrenzender Monat; weitere Monate bei Navigation bedarfsgerecht abrufen, mit Cache, Rate-Limit und begrenztem Horizont (Default ±12 Monate).
- Bei HA-Ausfall letzte erfolgreiche Daten behalten, als veraltet markieren. Keine erfundenen Sensorwerte; unknown/unavailable als nicht verfügbar behandeln.
- Persistenter Snapshot optional; bei Aktivierung restriktive Dateirechte und dokumentierte Aufbewahrung, da private Kalenderdaten enthalten sein können.

### Normalisiertes Ereignismodell
```json
{
  "id": "stable-derived-id",
  "calendarId": "family",
  "title": "Familientermin",
  "start": "2026-12-03T15:00:00+01:00",
  "end": "2026-12-03T16:00:00+01:00",
  "allDay": false,
  "color": "#6ee7b7"
}
```
Ganztägige Termine als lokale YYYY-MM-DD-Daten modellieren, Ende exklusiv; nicht versehentlich als UTC-Mitternacht interpretieren. Terminintervalle schneiden, mehrtägige Termine über relevante Tage darstellen, Sommerzeit berücksichtigen. Keine Deduplizierung nur anhand des Titels; stabile IDs aus HA-ID soweit vorhanden, sonst Kalender und Ereignismerkmalen ableiten. Beschreibungen/Orte standardmäßig nicht an Clients übertragen.

## 6. Regelbasierte Hinweiskarten
Regeln serverseitig auswerten, Ergebnis pro Profil filtern und priorisieren. Kein eval, keine beliebigen Code-Ausdrücke. V1 unterstützt:
- waste_tomorrow: Abfalltermin am Folgetag in lokaler Zeitzone; Anzeige z. B. ab 17 Uhr.
- upcoming_event: Termin beginnt innerhalb 30 min.
- entity_equals: z. B. Waschmaschinenstatus fertig.
- numeric_threshold: z. B. Netzeinspeisung größer 2000 W; Vorzeichen und Einheit explizit konfigurieren.
- Optional Kombination all/any aus einfachen Bedingungen, Hysterese, Mindestdauer, Ablaufzeit.

Karten enthalten ID, Titel, Text, Icon-ID, Priorität, Zeitstempel und optional expiresAt. Karten nach Priorität und Aktualität sortieren, stabile Reihenfolge. Maximal zwei im Standby, konfigurierbar für andere Modi. Bei unbekannten oder zu alten Sensorwerten keine neuen irreführenden Hinweise generieren. Keine Alarm-/Sicherheitsfunktion versprechen.

## 7. Konfigurationsschema (Beispiel)
```yaml
version: 1
server:
  displayPort: 8090
  adminPort: 8099
  locale: de-DE
  timezone: Europe/Berlin
homeAssistant:
  mode: supervisor
  polling:
    calendarsSeconds: 60
    sensorsSeconds: 30
    weatherSeconds: 300
calendars:
  - id: person_a
    entity: calendar.person_a
    label: Person A
    color: '#60a5fa'
  - id: person_b
    entity: calendar.person_b
    label: Person B
    color: '#c084fc'
  - id: family
    entity: calendar.familie
    label: Familie
    color: '#6ee7b7'
  - id: waste
    entity: calendar.abfall
    label: Abfall
    role: waste
    color: '#e5b96c'
weather:
  entity: weather.home
sensors:
  - id: room_temp
    entity: sensor.wohnzimmer_temperatur
    label: Wohnzimmer
    decimals: 1
  - id: pv_power
    entity: sensor.pv_leistung
    label: Solarleistung
    decimals: 1
  - id: battery_soc
    entity: sensor.batterie_soc
    label: Speicher
    decimals: 0
alerts:
  - id: waste_reminder
    type: waste_tomorrow
    calendar: waste
    showAfter: '17:00'
    priority: 80
  - id: next_event
    type: upcoming_event
    withinMinutes: 30
    priority: 60
  - id: washing_done
    type: entity_equals
    entity: sensor.waschmaschine_status
    value: finished
    title: Waschmaschine fertig
    priority: 70
actions:
  - id: good_night
    type: trigger
    label: Gute Nacht
    icon: moon
    service: script.turn_on
    entity: script.gute_nacht
    confirm: true
    modes: [month, week]
displays:
  flur:
    orientation: portrait
    defaultMode: month
    allowedModes: [month, week, standby]
    idleSeconds: 120
    theme: dark
    calendars: [person_a, person_b, family, waste]
    sensors: [room_temp, pv_power, battery_soc]
    actions: [good_night]
    alerts: [waste_reminder, next_event, washing_done]
    night: {start: '22:30', end: '06:30'}
  kueche:
    orientation: landscape
    defaultMode: standby
    allowedModes: [month, week, standby]
    idleSeconds: 120
    theme: dark
    calendars: [family, waste]
    sensors: [pv_power, battery_soc]
    alerts: [waste_reminder, washing_done]
    night: {start: '23:00', end: '06:00'}
    cast:
      enabled: true
      mediaPlayer: media_player.nest_hub_kueche
```
Alle Entity-IDs sind Platzhalter. `cast` ist zunächst Metadaten für die HA-Automation, kein direkter Cast-Controller. Schema validieren (Typen, Referenzen, Farben, Zeitfenster, eindeutige IDs, erlaubte Modi, numerische Grenzen). Fehler bei Start klar melden; fehlerhafte Admin-Änderung niemals aktivieren. YAML atomar schreiben, vorherige Version sichern, Konfigurationsänderungen ohne Neustart soweit sinnvoll anwenden. Secrets niemals über Admin-GET oder Display-API ausgeben.

## 8. HTTP-API
| Methode / Pfad | Zweck |
|---|---|
| GET /display/:id | Serverseitig gerenderte initiale Display-Seite |
| GET /api/v1/displays/:id/snapshot?month=YYYY-MM | Gefilterte Termine, Sensoren, Wetter, Hinweise, Profil und Frischemetadaten |
| GET /api/v1/displays/:id/control | Optionaler temporärer Moduswechsel mit Revision und Ablauf |
| GET /healthz | Liveness ohne private Daten |
| GET /readyz | Bereitschaft, HA-Ausfall ggf. als degraded melden; keine Secrets |
| POST /api/v1/displays/:id/actions/:actionId | Ausschließlich profilgebundene Aktion, siehe ACTIONS.md |
| GET /admin | Ausschließlich Ingress-Listener |
| GET /api/v1/admin/config | Bereinigte Konfiguration |
| PUT /api/v1/admin/config | Validieren und atomar speichern |
| GET /api/v1/admin/entities | HA-Entitätssuche, serverseitig gefiltert |
| GET /api/v1/admin/status | Cache, HA-Erreichbarkeit, Profile, letzte Updates |
| POST /api/v1/admin/displays/:id/control | Optional: Moduswechsel mit TTL |

Snapshot enthält schemaVersion, revision, generatedAt, serverTime, locale, timezone, profile, calendars, events, weather, sensors, alerts und freshness. Revision/ETag nur bei relevanter Datenänderung ändern; volatile Zeitstempel nicht zur Revision zählen. If-None-Match unterstützen; 304 ohne Body. Private Antworten mit geeigneten Cache-Control-Headern versehen (private, no-cache für Snapshot; no-store für sensible Admin-Daten). Fehler als verständliche JSON-Struktur, 400/401/403/404/429/503 nach Bedeutung. Strikte Eingabevalidierung, keine beliebigen HA-URL-Proxys.

## 9. Legacy-Frontend und Performance
- Display-JS syntaktisch ES5: var, function, XMLHttpRequest; keine Pfeilfunktionen, Module, Promise-/Fetch-Pflicht, optional chaining oder async/await.
- CSS Grid, CSS Custom Properties und Flex-gap nicht als notwendige Grundlage. Kalender mit HTML table oder einfachen Blocklayouts, Flexbox nur mit getesteten Fallbacks.
- Datum/Zeitzone auf dem Server vorberechnen, keine Abhängigkeit von moderner Intl-Unterstützung auf alten Geräten.
- Initiales HTML enthält bereits Kalender und relevante Informationen. Client erweitert es um Navigation und inkrementelle Aktualisierung.
- Polling ca. alle 30 s; ETag/304; kein WebSocket nötig. Uhr lokal pro Minute aktualisieren, periodisch mit Serverzeit synchronisieren. Bei Netzfehler letzte Ansicht erhalten, Backoff und sichtbare Frischeanzeige.
- DOM-Updates gezielt nach geänderten Bereichen; keine vollständigen Re-Renders pro Sekunde, keine Timer-Leaks, keine Animationen. Termintexte über textContent oder escaped Templates einfügen.
- Zielbudget initial: <= 50 KiB komprimierte eigene Display-Assets inkl. HTML/CSS/JS bei repräsentativen Beispieldaten, keine externen Laufzeitrequests. Große Kalenderantworten separat messen und begrenzen, keine stillen Terminverluste.
- Zielwerte auf Referenzgerät im lokalen WLAN: sichtbare Nutzbarkeit innerhalb 2 s (Median aus 10 Kaltstarts), Moduswechsel <= 150 ms bei gecachten Daten (p95 aus 20 Wechseln), 24 h stabil ohne fortlaufendes Speicherwachstum. Zielwerte erst nach echter Hardwaremessung als erfüllt markieren.
- ES5-Parsing im CI, Browser-Tests mit emulierten Viewports plus echter Android-WebView als verbindlicher Abnahmetest. Moderne Browseremulation ersetzt keinen Legacy-Test.

## 10. Google Cast / Fully Kiosk
### Tablet
Browser-URL `/display/flur`; Fully Kiosk als mögliche Laufzeitumgebung, abhängig von tatsächlich kompatibler Android-/WebView-Version. Autostart, Bildschirmsteuerung und Bewegungsaktivierung optional über Fully/HA; diese Funktionen und mögliche Lizenzkosten getrennt dokumentieren. Browseranzeige muss auch ohne Fully funktionieren.

### Nest Hub
V1: HA-seitig DashCast oder eine nachweislich funktionierende Cast-Webseiten-Lösung nutzen. Kein eigener Cast-Receiver als MVP-Anforderung. URL `/display/kueche`, geeignetes Querformat. Kompatibilität der konkreten Nest-Hub-Generation, Firmware, HTTPS/DNS-Erreichbarkeit, Receiver-Start und Touchinteraktion praktisch testen. Keine Garantie für permanenten Kioskmodus oder beliebige Webseiten. Cast-Sitzungen können unterbrochen werden.

HA-Automation als dokumentiertes Beispiel: Tagesübersicht zu konfigurierter Uhrzeit starten; optional manuelle Wiederaufnahme oder vorsichtige Wiederverbindung nach Unterbrechung mit Backoff. Keine aggressive Recast-Schleife; laufende Musik/Video, Nutzerinteraktion und Ruhezeiten respektieren. Exakte DashCast-Service-Syntax erst nach Prüfung der installierten Version dokumentieren. Falls Cast nicht funktioniert, bleibt DomuFrame auf normalen Browsern vollständig nutzbar.

## 11. Sicherheit und Datenschutz
- Admin ausschließlich über Supervisor-Ingress; separate Listener und Zugriffsbeschränkung auf den Supervisor, CSRF-Schutz, Rate-Limit. Kein direkter Admin-Port im LAN. Entwicklungsmodus nur localhost.
- Displays erhalten einen je Profil scoped, widerrufbaren Zugriff auf freigegebene Daten und optional Aktions-IDs. Bevorzugt URL zur einmaligen Provisionierung und anschließendes Session-Cookie auf Browser-Clients. Für Cast ggf. separater langer zufälliger Display-Link, nur im isolierten Netz; keine Tokens in Access-Logs oder Referrer (no-referrer), keine externen Requests. Auth-/Framing-Verhalten mit Cast testen; Ausnahmen ausschließlich pro Display und dokumentiert. Keine ungeschützten privaten Kalender im Internet.
- TLS für Admin und normale Clients über Reverse Proxy vorsehen. Bei Legacy-Clients Zertifikats-/TLS-Kompatibilität prüfen; falls HTTP erforderlich, nur isoliertes vertrauenswürdiges Netz mit stark begrenztem Zugriff und dokumentiertem Restrisiko. HA-Zertifikatsprüfung nicht pauschal deaktivieren.
- Keine HA-Token im Client, keine Secrets oder Termininhalte in Standardlogs. HTML-Escaping, CSP passend zum Client, keine beliebigen HTML-Inhalte oder Shell-Ausführung.
- HA-Host aus vertrauenswürdiger serverseitiger Konfiguration, nicht aus Display-Requests. Keine unkontrollierten Redirects mit Bearer-Token.
- Altes Android in IoT-VLAN ohne unnötigen Internetzugang; nur benötigte Verbindungen erlauben. Für Cast notwendige Discovery-/Netzwerkpfade gesondert testen. Akku vor Dauerladebetrieb prüfen.

## 12. Native HA-App und Betrieb
HAOS ist primäres Deployment. Root `repository.yaml`, App-Metadaten `domuframe/config.yaml`, Dockerfile und Build-Kontext innerhalb `domuframe/`. Ingress auf 8099, Sidebar, separater optionaler LAN-Display-Port 8090; keine Veröffentlichung des Admin-Ports. Persistenz `/data`, atomare Speicherung von `settings.yaml` und Schema-Migrationen. Supervisor verwaltet Start, Stop, Update, Backup. Keine privilegierten Container, kein host_network, kein Docker-Socket, kein unnötiger Supervisor-API-Zugriff. Unterstützte Node-LTS-Version und Basisimage pinnen, Lockfile und npm ci. amd64 zunächst, aarch64 nach CI-Build und Smoke-Test. Docker Compose nur als lokaler Entwicklungsweg mit Mock-Daten und localhost-Portbindung. Siehe ARCHITECTURE.md und SECURITY.md.

## 13. Implementierungsreihenfolge
### Phase 1 – UI-Prototyp (MVP-A)
Fixture-Modus ohne HA, Start per Docker Compose und npm; native App-Metadaten und installierbarer Container von Beginn an. Alle drei Modi, Hoch-/Querformat, Touch, Navigation, Kalenderfilter, Nacht- und Standbylogik. Beispieldaten für volle/leere Tage und lange Titel. Zuerst auf dem Medion testen; erst nach Legacy-Gate weitere Komplexität hinzufügen.

### Phase 2 – Live-Daten (MVP-B)
HA-Adapter, Cache, Normalisierung, konfigurierbare Kalender/Sensoren, Wetter, Abfall und Hinweise, Frischeanzeige. Integrationstests mit Mock-HA und realer HA-Instanz ohne Schreibzugriff.

### Phase 3 – Multi-Display und Cast
Profile, getrennte Datenfreigaben, mehrere Displays ohne zusätzliche HA-Pollinglast, Querformat, Cast-Dokumentation und praktischer Nest-Hub-Test. Optional temporäre serverseitige Modussteuerung.

### Phase 4 – Administration
Profile und Entitäten verwalten, Vorschau, Verbindungsstatus, Validierung, sichere Speicherung und Ingress. Aktionsbuttons samt Zustandsanzeige, Bestätigung und Sicherheitsprüfungen implementieren. Konfiguration exportieren ohne Secrets. YAML bleibt auch ohne Admin-UI nutzbar.

### Explizit nicht V1
Terminbearbeitung, Einkaufsliste, Aufgabenverwaltung, beliebige Lovelace-Karten, Kamerastreams (Ausnahme: ausgelöste Kamerakarten, ADR 0016), eigener Cast-Receiver (Ausnahme: ADR 0015), Cloud-Sync, beliebige Smart-Home-Service-Aufrufe außerhalb der Aktions-Allowlist, KI-Funktionen. Später nur nach Bedarf ergänzen.

## 14. Tests und Definition of Done
- Unit: Zeitfenster, Monatsgrenzen, Schaltjahr, DST, ganztägige/exklusive Enddaten, mehrtägige Termine, Priorisierung, Hysterese, Schema, Entity-Status unknown/unavailable.
- Integration: HA 401/403/429/500, Timeout, leere Kalender, Cache-Fallback, ETag, gleichzeitige Display-Anfragen, Profilisolation, Auth, CSRF, XSS durch Termintexte, ungültige Konfiguration, Wiederanlauf.
- UI: 4–6 Kalenderwochen, lange Texte, viele Termine, Wechsel Monat/Woche/Standby, Erhalt von Navigationszustand, Touch, Nachtfenster über Mitternacht, keine horizontale Scrollbar, deutsch/englisch, Querformat.
- Hardware: Medion echte WebView und Fully optional; Nest Hub echte Cast-Sitzung, Unterbrechung durch Medien, Wiederaufnahme; Langzeittest 24 h. Ergebnisse mit Hardware-/Softwareversion festhalten; nicht getestete Plattformen als experimentell kennzeichnen.
- Betrieb: Docker-Neustart, Datenvolume, Secret-Isolation, Logs ohne private Daten, Backup/Restore der Konfiguration.
- README mit Quickstart, Konfiguration, Supervisor-Integration, Security, Display-URLs, Cast, Troubleshooting und Screenshots aller Modi. MIT-Lizenz als Vorschlag, vor Veröffentlichung bestätigen.

## 15. Arbeitsanweisung für den Coding-Agenten
Erstelle zunächst ein kurzes ADR zu Architektur und Legacy-Strategie. Implementiere Phase 1 als tatsächlich lauffähige Anwendung, nicht als statische Grafik oder bloßes Architekturpapier. Erzeuge Fixtures, Tests, App-Metadaten, Dockerfile, Compose und README gleichzeitig. Führe Tests und Legacy-Syntaxprüfung aus und berichte konkrete Ergebnisse. Zeige anschließend die URLs der drei Ansichten bzw. dokumentiere den Moduswechsel. Implementiere weitere Phasen inkrementell auf derselben Architektur. Keine unnötigen Abhängigkeiten, keine echten Zugangsdaten, keine Behauptung über erfolgreiche Hardwaretests ohne Messung. Bei nicht entscheidenden offenen Punkten den hier genannten Default verwenden und Entscheidungen dokumentieren. Bei bereits vorhandenem Repository dessen Struktur und Konventionen zuerst prüfen.
