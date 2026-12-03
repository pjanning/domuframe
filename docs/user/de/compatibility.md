# Kompatibilität

Als „geprüft“ gilt nur, was auf echter Hardware gemessen wurde. Emulierte
Browsertests stehen getrennt und ersetzen keine Gerätetests (PRODUCT.md §9,
ROADMAP M1). Die aktuelle Tabelle wird in der englischen Fassung
[compatibility.md](../compatibility.md) gepflegt.

## Home Assistant

| Plattform | Version | Status |
|---|---|---|
| Home Assistant OS, amd64 | HAOS 18.4, Supervisor 2026.11.0, Core 2026.11.0 | **geprüft** (Installation, Updates, Verwaltung, Display-Port, echte Daten, Anmeldung, Aktionen) |
| Home Assistant OS, aarch64 (z. B. Raspberry Pi, HA Green/Yellow) | – | noch nicht freigegeben; die CI baut und testet das arm64-Image emuliert, Freigabe erst nach Hardwaretest |
| Home Assistant Container / Core | – | nicht unterstützt (Apps brauchen den Supervisor) |

## Display-Geräte

| Gerät / Browser | Status |
|---|---|
| MEDION Lifetab X10302 (MD 60347) | **noch nicht getestet** (Referenzgerät) |
| Chromium, emuliert (600×960, 1200×1920, 1024×600, 1280×800) | nur emuliert, 21 Browsertests |
| Google Nest Hub, Lenovo Smart Display 10 | **noch nicht unterstützt** (Cast zurückgestellt) |
| Desktop-Browser (Chrome, Firefox, Edge) | funktioniert (Entwicklung), kein Kiosk-Ziel |

## Cast-Prüfliste (Nest Hub, Lenovo Smart Display)

Noch nicht für Endnutzer durchführbar: Sie braucht die unveröffentlichte
Receiver-App und ein registriertes Gerät. Die Ergebnisse werden in der
englischen Fassung festgehalten; die Fragen stammen aus ADR 0015.

| # | Test | Bestanden, wenn |
|---|---|---|
| 1 | Display-Seite 24 h per Cast anzeigen | weiterhin sichtbar, kein Abbruch, kein Ambient-Modus |
| 2 | Neustart der App und des Geräts | Cast-Sitzung bleibt gültig |
| 3 | Touch: Monat im Kalender wechseln | Tippen kommt an |
| 4 | Lenovo Smart Display 10 | Receiver und Display laden |
| 5a | Cast vom Nutzer beendet (Touch / Google-Home-App) | DomuFrame startet erst im nächsten Zeitfenster neu |
| 5b | Andere App wird gecastet | DomuFrame übernimmt nicht (außer bei `takeover`) |
| 6a | „Hey Google, stell einen Timer auf 1 Minute“, während DomuFrame läuft | Timer startet; notieren, ob ein Countdown sichtbar ist |
| 6b | Timer klingelt | Ton und Einblendung; DomuFrame läuft danach weiter |
| 6c | Klingelnder Timer mit „Hey Google, stopp“ beendet | nur der Alarm endet; notieren, ob der Cast endet |
| 6d | Klingelnder Timer per Touch beendet | nur der Alarm endet; notieren, ob der Cast endet |
| 6e | Wecker und Erinnerung klingeln | wie 6b–6d |
| 6f | „Hey Google, stopp“ ohne klingelnden Alarm | notieren, ob der Cast endet |

## Ein Gerät testen (Diagnosemodus)

1. Gerät anmelden (echte Daten) oder Mock-Modus nutzen.
2. `http://<home-assistant>:8090/display/<profil>?diag=1` öffnen.
3. Ein schwarzer Kasten unten zeigt Browserkennung (Android- und
   WebView-Version), Bildschirmgröße, Pixeldichte, Ladezeit und
   unterstützte Funktionen. **Measure mode switch** misst Median und p95
   von 20 Ansichtswechseln.
4. Festhalten: Gerät, Android-Version, WebView-/Browser-Version aus der
   Kennung, Bildschirmgröße, Kaltstartzeit (Median aus 10 Neuladungen, Ziel
   ≤ 2 s), Ansichtswechsel p95 (Ziel ≤ 150 ms).
5. 24-Stunden-Test: `/display/<profil>` 24 h geöffnet lassen; Speicher der
   WebView am Anfang und Ende notieren (Android: Einstellungen →
   Entwickleroptionen → Aktive Dienste, oder `adb shell dumpsys meminfo`).
   Ziel: kein stetiges Wachstum.

Im Diagnosemodus wird nichts übertragen; alle Werte bleiben auf dem Gerät.
