# DomuFrame

*Deutsch · [English below](#english)*

DomuFrame zeigt ruhige, gut lesbare Haushalts-Displays – Kalender, Hinweise,
Wetter und einige Energiewerte – auf Wandtablets und anderen Browsern. Home
Assistant liefert die Daten; DomuFrame rendert selbst und sparsam, damit
auch alte Android-Tablets flüssig bleiben.

> **Experimentell.** Auf echten Tablets noch nicht getestet.

## Mit Beispieldaten starten

Nach der Installation zeigt DomuFrame synthetische Beispieldaten
(Modus `mock`), damit du die Displays ausprobieren kannst, bevor du deine
Kalender verbindest.

1. Seitenleiste → **DomuFrame** zeigt Konfigurationsstatus, Display-Profile,
   Vorschau, angemeldete Geräte und Datenabruf.
2. **Einstellungen → Apps → DomuFrame → Netzwerk**: für `8090/tcp` einen
   Host-Port eintragen (z. B. `8090`) und die App neu starten.
3. Auf dem Tablet `http://<home-assistant>:8090/display/flur` (Hochformat)
   oder `/display/kueche` (Querformat) öffnen. Mit
   `?mode=month|week|standby` lässt sich die Startansicht wählen.

## Eigene Daten verwenden

1. In der Verwaltung **Konfiguration bearbeiten** öffnen (oder
   `addon_configs/local_domuframe/settings.yaml` per Samba/SSH bearbeiten
   und danach **Datei neu laden** drücken).
2. `homeAssistant.mode: supervisor` setzen.
3. Die Beispiel-Entity-IDs (`calendar.*`, `weather.*`, `sensor.*`) durch
   deine eigenen ersetzen; **Entitäten suchen** in der Verwaltung hilft
   beim Finden.
4. **Speichern & anwenden** – Änderungen wirken sofort, ohne Neustart.
   Fehler werden mit Position angezeigt; ungültige Einstellungen werden nie
   gespeichert oder aktiviert.
5. Jedes Tablet anmelden (nächster Abschnitt). Mit echten Daten zeigen
   nicht angemeldete Displays nur einen Anmelde-Link.

## Tablet anmelden

1. Verwaltung → **Display-Profile** → **Gerät anmelden** beim gewünschten
   Profil. Ein QR-Code und ein Code wie `K7QM-2XPA` erscheinen (10 Minuten
   gültig).
2. QR-Code mit der Tablet-Kamera scannen (oder
   `http://<home-assistant>:8090/enrol` öffnen und den Code eintippen), dann
   **Anmelden** tippen. Tipp: `server.displayBaseUrl` auf die Adresse setzen,
   unter der Tablets DomuFrame erreichen.
3. Das Tablet öffnet sein Display und bleibt angemeldet. **Widerrufen** in
   der Verwaltung entzieht den Zugriff sofort.

## Vorschau und Sicherung

- **Vorschau** zeigt jedes Profil im Tablet- oder Nest-Hub-Format mit
  echten Daten, ohne ein Gerät anzumelden.
- **Exportieren** im Editor lädt `settings.yaml` herunter; **Datei laden …**
  holt eine gespeicherte Datei in den Editor, übernommen wird sie erst beim
  Speichern. Angemeldete Geräte sind nicht Teil des Exports.

## Aktionsknöpfe

Knöpfe für freigegebene Ziele (Skripte, Szenen, Lichter, Schalter,
`input_boolean`; nie Schlösser, Rollläden/Tore oder Alarmanlagen) lassen
sich je Display zuweisen. Am besten mit einem harmlosen Test-Helfer
beginnen. Jeder Versuch erscheint im **Aktionsprotokoll**.

## Ein Tablet testen

`/display/<profil>?diag=1` zeigt Browser-/WebView-Version, Bildschirmgröße
und Ladezeit und misst Ansichtswechsel. Die Werte bitte für die
Kompatibilitätsliste melden.

## Sicherheitshinweise

- Die Verwaltung ist nur über den Home-Assistant-Ingress erreichbar; ihr
  Port wird nie freigegeben.
- DomuFrame liest die Daten serverseitig mit dem Supervisor-Token; kein
  Token erreicht ein Display. Gelesen werden nur Kalender und die
  konfigurierten Zustände; Dienste werden nur für zugewiesene Aktionsknöpfe
  aufgerufen (Freigabeliste, Bestätigung, Protokoll).
- Displays erhalten nur Termintitel, Zeiten und die Werte ihres Profils –
  keine Beschreibungen oder Orte.
- Der Display-Port nutzt unverschlüsseltes HTTP. Tablets in einem
  vertrauenswürdigen, abgetrennten Netz betreiben (oder einen
  TLS-Reverse-Proxy vorschalten) und den Port nie ins Internet freigeben.

Ausführliche deutsche Anleitungen: `docs/user/de/` im Repository.

---

<a id="english"></a>

# DomuFrame (English)

DomuFrame renders calm, readable household displays — calendars, notices,
weather and a few energy values — for wall tablets and other browsers. Home
Assistant is the data source; DomuFrame does its own lightweight rendering
so that old Android tablets stay fast.

> **Experimental.** Not yet tested on real tablets.

## Start with sample data

After installation DomuFrame shows synthetic sample data (`mock` mode).

1. Sidebar → **DomuFrame** shows configuration status, display profiles,
   preview, enrolled devices and data polling.
2. **Settings → Apps → DomuFrame → Network**: enter a host port for
   `8090/tcp` (e.g. `8090`) and restart the app.
3. On a tablet open `http://<home-assistant>:8090/display/flur` (portrait)
   or `/display/kueche` (landscape). Add `?mode=month|week|standby` to
   preselect a view.

## Use your own data

1. Admin page → **Edit configuration** (or edit
   `addon_configs/local_domuframe/settings.yaml` via Samba/SSH and press
   **Reload file**).
2. Set `homeAssistant.mode: supervisor`.
3. Replace the example entity IDs with your own; **Search entities** helps.
4. **Save & apply** — effective immediately, no restart. Errors are listed
   with their position; invalid settings are never saved or activated.
5. Enrol every tablet. With live data, displays without enrolment only show
   an enrolment link.

## Enrol a tablet

1. Admin page → **Display profiles** → **Enrol device**. A QR code and a
   code like `K7QM-2XPA` appear (valid 10 minutes).
2. Scan the QR code with the tablet (or open
   `http://<home-assistant>:8090/enrol` and type the code), then tap
   **Enrol**. Tip: set `server.displayBaseUrl` to the address tablets use.
3. The tablet opens its display and stays enrolled. **Revoke** removes
   access immediately.

## Preview, backup, actions, testing

- **Preview** shows any profile at tablet or Nest Hub size with live data.
- **Export** downloads `settings.yaml`; **Load file …** puts a file into the
  editor (applied on save). Enrolled devices are not exported.
- **Action buttons** for approved targets (scripts, scenes, lights, switches,
  input_booleans; never locks, covers or alarms) can be assigned per
  display; every attempt appears in the **action log**.
- `/display/<profile>?diag=1` shows browser/WebView version, viewport and
  load time and measures mode switches.

## Security notes

- Admin only through Home Assistant ingress; its port is never published.
- Data is read server-side with the Supervisor token; no token reaches a
  display. Services are called only for assigned action buttons
  (allowlisted, confirmation, action log).
- Displays receive only titles, times and their profile's values.
- The display port is plain HTTP: keep tablets in a trusted, isolated
  network (or use a TLS reverse proxy); never expose it to the internet.

## Support

Report problems via the project's issue tracker (repository URL pending).
Never attach real calendar content or tokens to bug reports.
