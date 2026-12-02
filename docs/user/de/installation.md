# Installation

DomuFrame ist eine Home-Assistant-**App** (früher „Add-on“), die vom
Supervisor verwaltet wird. Voraussetzung ist Home Assistant OS oder eine
Supervised-Installation; Home Assistant Container/Core kann keine Apps
ausführen.

> Experimentell. Geprüft mit Home Assistant OS 18.4 (amd64), siehe
> [compatibility.md](compatibility.md).

## Als lokale App installieren

1. Die Freigabe `addons` verfügbar machen, z. B. mit der offiziellen App
   **Samba share** oder **Advanced SSH & Web Terminal**.
2. Den Repository-Ordner `domuframe/` nach `/addons/domuframe/` kopieren,
   sodass `/addons/domuframe/config.yaml` existiert. Nicht das ganze
   Repository kopieren.
3. In Home Assistant: **Einstellungen → Apps → App-Store**, Menü
   **⋮ → Nach Updates suchen**, dann **Lokale Apps → DomuFrame** öffnen.
4. **Installieren** (der Supervisor baut das Image lokal; auf kleiner
   Hardware dauert das einige Minuten), dann **Starten**.
5. **In Seitenleiste anzeigen** aktivieren und **DomuFrame** öffnen. Die
   Verwaltung zeigt Konfigurationsstatus, Display-Profile, Geräte, Vorschau
   und Editor.

DomuFrame startet mit synthetischen Beispieldaten. Für eigene Kalender,
Sensoren und Wetter siehe [configuration.md](configuration.md); bei echten
Daten wird jedes Tablet einmalig angemeldet ([displays.md](displays.md)).

Die Installation über eine Repository-URL ist möglich, sobald das
öffentliche Repository und fertige Images existieren (Meilenstein M5).

## Display-Port freigeben

Die Display-Oberfläche nutzt den Container-Port `8090/tcp`, der
standardmäßig deaktiviert ist. Unter **Einstellungen → Apps → DomuFrame →
Netzwerk** einen Host-Port eintragen (z. B. `8090`) und die App neu
starten. Dann auf dem Tablet `http://<home-assistant-host>:8090/display/<profil>`
öffnen.

Der Verwaltungs-Port (8099) wird nie freigegeben; die Verwaltung ist nur
über die Seitenleiste (Ingress) erreichbar.

## Dateien
| Ort (Host) | Inhalt |
|---|---|
| `addon_configs/local_domuframe/settings.yaml` | Konfiguration (bearbeitbar; `.previous` = letzte Version) |
| App-Daten `/data/displays.json` | angemeldete Geräte (nur Hashwerte der Tokens) |
| App-Daten `/data/audit.log` | Aktionsprotokoll |

## Update, Sicherung, Deinstallation

- **Update**: `/addons/domuframe/` durch die neue Version ersetzen, dann
  **Nach Updates suchen** und **Aktualisieren**. Vorher `CHANGELOG.md`
  lesen. Die App startet neu und lädt die Einstellungen.
- **Sicherung**: Home-Assistant-Backups enthalten die App-Daten und den
  Konfigurationsordner. Backups vertraulich behandeln (Haushaltsstruktur,
  Geräteliste). Die Verwaltung kann `settings.yaml` zusätzlich exportieren.
- **Zurück zu einer älteren Version**: siehe
  [docs/development/release.md](../../development/release.md) (Englisch).
- **Deinstallation** entfernt den Container und dessen `/data`.

## Lokale Entwicklung ohne Home Assistant

Siehe [docs/development/setup.md](../../development/setup.md) (Englisch).
