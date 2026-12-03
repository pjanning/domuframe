# Google Cast / Nest Hub

**Noch nicht verfügbar.** Ein Cast-Weg ohne DashCast ist in Vorbereitung
(ADR 0015: eigene Empfänger-App, von DomuFrame gestartet, nur lesende
Cast-Sitzungen über HTTPS). Cast-Geräte können beliebige Webseiten nicht
von sich aus öffnen.

## Aktueller Stand
- Der `cast`-Block eines Display-Profils (`enabled`, `mediaPlayer`) wird
  nur geprüft und gespeichert. Es wird nichts automatisch gecastet. Profile
  mit `cast.enabled` können keine Aktionsknöpfe haben (bewusst nur lesend).
- Display-Seiten senden `X-Frame-Options: DENY` und
  `frame-ancestors 'none'`; Cast-Empfänger für Webseiten können sie nicht
  einbetten.
- Das Querformat-Layout mit 1024×600 (Nest Hub) und 1280×800 (Lenovo
  Smart Display 10) ist durch emulierte Browsertests und die Vorschau in
  der Verwaltung abgedeckt.

## Geplante Richtung
Bevorzugt wird eine Lösung **ohne DashCast**. In Prüfung:
1. eine eigene Cast-Empfänger-Anwendung (Registrierung im Google Cast SDK,
   Empfängerseite über HTTPS), oder
2. das eingebaute Casten eines Home-Assistant-Dashboards, das DomuFrame
   einbettet.

Beides setzt voraus, dass DomuFrame per **HTTPS mit einem Zertifikat
erreichbar ist, dem das Cast-Gerät vertraut** (Browser blockieren
HTTP-Inhalte in HTTPS-Seiten), dazu einen ausdrücklichen, nur lesenden und
widerrufbaren Display-Link sowie eine Einbettungs-Ausnahme je Display
(SECURITY.md). Vor einer dokumentierten Automation muss auf echter Hardware
getestet werden: Gerätegeneration und Firmware, Start des Empfängers,
Berührung, Unterbrechung durch Medienwiedergabe und ein behutsames
Wiederverbinden mit wachsenden Abständen (keine aggressiven
Cast-Schleifen).

Ohne Cast bleibt DomuFrame in normalen Browsern vollständig nutzbar.
