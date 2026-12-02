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
