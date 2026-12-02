# Displays

Jedes Display-Profil hat eine eigene Adresse auf dem Display-Port:

```
http://<home-assistant-host>:<display-port>/display/<profil-id>
```

Optional wählt `?mode=month|week|standby` die Startansicht (nur erlaubte
Ansichten); `?diag=1` blendet die Diagnose ein (siehe
[compatibility.md](compatibility.md)). Alle Displays teilen sich einen
Server und einen gemeinsamen Datenabruf; weitere Displays erzeugen keine
zusätzliche Last in Home Assistant.

## Ansichten
- **Monat** – Kopf (Uhr, Datum, Wetter), Monatsraster Montag–Sonntag mit
  4–6 Wochen, farbige Terminlabels, `+N` für weitere Termine,
  Legende/Kalenderfilter, nächste Termine, Hinweise, bis zu sechs
  Sensorwerte und optionale Aktionsknöpfe. Tippen auf einen Tag zeigt die
  vollständige Tagesagenda; Schließen führt zurück.
- **Woche** – ISO-Kalenderwoche, sieben Tageszeilen, ganztägige Termine
  zuerst, dann chronologisch; leere Tage sind gekennzeichnet. „N weitere“
  öffnet die Tagesagenda.
- **Standby** – große Uhr, Datum, Wetter mit Vorhersage, nächster Termin
  und bis zu zwei Hinweise; im Querformat zusätzlich heute/morgen. Aus
  mehreren Metern lesbar. Jede Berührung kehrt zur vorherigen Ansicht samt
  Navigationsstand zurück.

Navigation: ‹ / › und **Heute** für Monat oder Woche, Ansichtsknöpfe,
optional waagerechtes Wischen, Tastatur ←/→/Esc. Die regelmäßige
Aktualisierung springt nie von selbst zurück auf heute.

## Layout
Das Layout richtet sich nach dem Browser-Fenster (CSS-Pixel), nicht nach
den physischen Pixeln des Geräts:
- **Hochformat** (emuliert getestet mit 600×960 und 1200×1920): Inhalte
  untereinander, nächste Termine und Hinweise nebeneinander.
- **Querformat** (1024×600, 1280×800): Kalender links; Legende, Hinweise,
  nächste Termine und Sensoren rechts. Im Standby die Uhr links und die
  Agenda rechts.

## Automatischer Standby und Nacht
- Nach `idleSeconds` ohne Berührung wechselt das Display in den Standby.
- Im `night`-Zeitfenster wird die Darstellung dunkler und reduziert.
  Echte Helligkeitssteuerung oder Ausschalten braucht eine
  Geräte-Integration (z. B. Fully Kiosk Browser über Home Assistant);
  DomuFrame täuscht das nicht vor.

## Verhalten ohne Verbindung
Das Display aktualisiert alle 30 s mit ETags (unveränderte Daten kosten nur
eine winzige 304-Antwort). Bei Netzwerkfehlern bleibt die letzte Ansicht
sichtbar, der Hinweis „Verbindung unterbrochen“ erscheint und neue Versuche
werden bis auf 5 Minuten gestreckt. Veraltete oder fehlende Daten aus Home
Assistant werden im Kopf gekennzeichnet.

## Hinweise zur Tablet-Einrichtung
- Jeder Browser funktioniert; ein Kiosk-Browser wie Fully Kiosk Browser ist
  optional (unterstützte Android-Version und Lizenz prüfen).
- Das Tablet in ein abgetrenntes Netzsegment stellen und nur den
  Display-Port erlauben. Akku vor Dauerladebetrieb prüfen.
- Auf dem MEDION-Referenztablet noch nicht getestet (siehe
  [compatibility.md](compatibility.md)).

## Welche Daten ein Display erhält
Nur Termintitel, Zeiten, Kalendernamen und -farben, Wetter, konfigurierte
Sensorwerte und Hinweise des eigenen Profils. Terminbeschreibungen, Orte und
Entity-IDs werden nie übertragen.

## Tablet anmelden (echte Daten)
Mit echten Daten aus Home Assistant (`homeAssistant.mode: supervisor`) muss
jedes Display-Gerät einmalig angemeldet werden:

1. Seitenleiste → **DomuFrame** → **Display-Profile** → **Gerät anmelden**
   beim gewünschten Profil. Ein QR-Code, ein Link und ein Code wie
   `K7QM-2XPA` erscheinen (10 Minuten gültig).
2. Den QR-Code mit der Tablet-Kamera scannen (oder den Link öffnen, oder
   `http://<home-assistant>:<display-port>/enrol` öffnen und den Code
   eintippen), dann **Anmelden** tippen. Mit `server.displayBaseUrl` zeigt
   der QR-Code auf die Adresse, die Tablets verwenden.
3. Das Tablet wechselt zu seinem Display und bleibt angemeldet
   (HttpOnly-Cookie). Nach dem Löschen der Browserdaten ist ein neuer Code
   nötig.
4. **Angemeldete Geräte** listet alle Tablets mit letzter Aktivität;
   **Widerrufen** entzieht den Zugriff sofort.

Ein Gerät gehört zu genau einem Profil. Im Mock-Modus bleiben Displays
offen; die Anmeldung funktioniert dort trotzdem, um Tablets vor dem Wechsel
auf echte Daten vorzubereiten. Der Display-Port nutzt unverschlüsseltes
HTTP: Tablets in einem vertrauenswürdigen, abgetrennten Netz betreiben oder
einen TLS-Reverse-Proxy vorschalten.
