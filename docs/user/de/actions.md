# Aktionsknöpfe

Displays können einige Knöpfe zeigen, die freigegebene Aktionen in Home
Assistant auslösen. Der Kalender bleibt der Hauptinhalt; die Knöpfe
erscheinen als kompakte Reihe unter den Sensoren in Monats- und
Wochenansicht (nie im Standby und nicht im Nachtzeitfenster).

> Aktionen sind ein schreibender Zugriff auf dein Zuhause. Nur harmlose
> Ziele zuweisen und bedenken, dass Skripte oder Automationen indirekte
> Folgen haben können (sie können andere Dinge öffnen, entriegeln oder
> schalten). Schlösser, Rollläden/Garagentore, Alarmanlagen und ähnliche
> Bereiche lehnt DomuFrame ab.

## Konfiguration

```yaml
actions:
  - id: test
    type: toggle
    label: Test
    entity: input_boolean.domuframe_test
  - id: good_night
    type: trigger
    label: Gute Nacht
    icon: moon
    entity: script.gute_nacht
    confirm: true
    cooldownSeconds: 30
  - id: show_week
    type: navigation
    label: Woche
    target: week

displays:
  flur:
    actions: [test, good_night, show_week]
```

| Schlüssel | Hinweise |
|---|---|
| `type` | `trigger`, `toggle` oder `navigation` |
| `entity` | `trigger`: `script.*` (turn_on), `scene.*` (turn_on), `input_button.*` (press), `automation.*` (trigger). `toggle`: `light.*`, `switch.*`, `input_boolean.*` (turn_on/turn_off mit ausdrücklichem Zielzustand) |
| `service` | optional, nur zur Lesbarkeit; muss dem erlaubten Dienst entsprechen (z. B. `script.turn_on`) |
| `target` | nur `navigation`: `month`, `week` oder `standby` (lokal, keine Anfrage) |
| `label`, `icon` | bis 24 Zeichen; Symbole: `power`, `bulb`, `play`, `home`, `moon`, `sun`, `bell`, `bolt`, … |
| `confirm` | `true` fragt auf dem Display „… ausführen?“; der Server vergibt dafür eine einmalige Bestätigung (30 s gültig) |
| `modes` | `[month, week]` (Standard) oder eine Teilmenge |
| `cooldownSeconds` | Mindestabstand zwischen zwei Ausführungen (Standard 2 bei Schaltern, 10 bei Auslösern) |
| `maxAgeSeconds` | so aktuell muss der Zustand des Ziels sein (Standard 120) |

Jedes Display, das einen Knopf zeigen soll, führt ihn unter `actions` auf
(nichts ist standardmäßig erlaubt). Profile mit `cast.enabled` können keine
Aktionen haben.

## Unverschlüsseltes HTTP und sichere Verbindung
Mit echten Daten lehnt DomuFrame Aktionen über den unverschlüsselten
HTTP-Display-Port ab (`insecure_transport`), weil ein über HTTP gesendetes
Geräte-Cookie im Netz mitgelesen werden könnte. Eine der beiden Lösungen
wählen:
- **Empfohlen**: einen TLS-Reverse-Proxy vor den Display-Port setzen und
  seine IP unter `server.trustedProxies` eintragen; Anfragen, die per HTTPS
  über ihn kommen, dürfen Aktionen ausführen.
- **Risiko bewusst übernehmen** in einem vertrauenswürdigen, abgetrennten
  Netz: `actionsOverHttp: true` im Display-Profil setzen.

## Verhalten
- Mit echten Daten können nur **angemeldete Geräte** des jeweiligen
  Displays Aktionen auslösen.
- Der Knopf zeigt *wartend* beim Senden, einen grünen Rand, wenn Home
  Assistant den Aufruf angenommen hat, und einen roten Rand bei Fehlern.
  Schalter zeigen den Zustand, den Home Assistant nach der nächsten
  Aktualisierung meldet – nie eine Vermutung.
- Nicht verfügbare oder veraltete Ziele deaktivieren den Knopf; der Server
  lehnt sie ebenfalls ab.
- Doppeltes Tippen wird abgefangen (Anfrage-IDs und Wartezeit);
  fehlgeschlagene oder unbeantwortete Aufrufe werden **nicht automatisch
  wiederholt**.

## Aktionsprotokoll
Die Verwaltung zeigt die letzten Versuche mit Display, Gerät, Aktion und
Ergebnis (z. B. `accepted`, `cooldown`, `confirmation_required`,
`target_unavailable`, `outcome_unknown`). Das Protokoll liegt in
`/data/audit.log`, ohne Zugangsdaten oder Kalenderinhalte.

## Ergebnisse (HTTP)
| Ergebnis | Bedeutung |
|---|---|
| `accepted` (202) | Home Assistant hat den Dienstaufruf angenommen |
| `duplicate` (200) | dieselbe Anfrage wurde schon bearbeitet; nicht erneut ausgeführt |
| `confirmation_required` (428) | Bestätigung fehlt, ist falsch, abgelaufen oder schon verbraucht |
| `cooldown` (429) | `Retry-After` Sekunden warten |
| `insecure_transport` (403) | echte Daten über unverschlüsseltes HTTP ohne `trustedProxies`/`actionsOverHttp` |
| `target_unavailable` / `target_stale` (409) | Ziel nicht verfügbar oder nicht aktuell |
| `outcome_unknown` (504) | Home Assistant hat nicht rechtzeitig geantwortet; Gerät prüfen, es wird nichts wiederholt |
| `ha_*` (502) | Home Assistant hat einen Fehler gemeldet |
