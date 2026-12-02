# Installation

DomuFrame is a Home Assistant **app** (formerly "add-on") managed by the
Supervisor. Home Assistant OS or Supervised installations are required;
Home Assistant Container/Core installations cannot run apps.

> Experimental. Verified on Home Assistant OS 18.4 (amd64); see
> [compatibility.md](compatibility.md).

## Install as a local app

1. Make the `addons` share available, e.g. with the official **Samba share**
   or **Advanced SSH & Web Terminal** app.
2. Copy the repository folder `domuframe/` to `/addons/domuframe/` so that
   `/addons/domuframe/config.yaml` exists. Do not copy the repository root.
3. In Home Assistant: **Settings → Apps → App store**, menu **⋮ → Check for
   updates**, then open **Local apps → DomuFrame**.
4. **Install** (the Supervisor builds the image locally; this takes a few
   minutes on small hardware), then **Start**.
5. Enable **Show in sidebar** and open **DomuFrame**. The admin page shows
   configuration status, display profiles, devices, preview and editor.

DomuFrame starts with synthetic sample data. To use your own calendars,
sensors and weather see [configuration.md](configuration.md); with live data
every tablet is enrolled once ([displays.md](displays.md)).

Installation from a repository URL becomes available once the public
repository and release images exist (milestone M5).

## Enable the display port

The display interface uses container port `8090/tcp`, which is disabled by
default. Under **Settings → Apps → DomuFrame → Network** enter a host port
(e.g. `8090`) and restart the app. Then open
`http://<home-assistant-host>:8090/display/<profile>` on a tablet.

The admin port (8099) is never exposed; the admin page is reachable only
through the sidebar (ingress).

## Files
| Location (host) | Content |
|---|---|
| `addon_configs/local_domuframe/settings.yaml` | configuration (editable; `.previous` = last version) |
| app data `/data/displays.json` | enrolled devices (token hashes only) |
| app data `/data/audit.log` | action log |

## Update, backup, uninstall

- **Update**: replace `/addons/domuframe/` with the new version, then
  **Check for updates** and **Update**. Read `CHANGELOG.md` first. The app
  restarts and loads the settings.
- **Backup**: Home Assistant backups include the app data and its config
  folder. Treat backups as sensitive (household structure, device list).
  The admin page can also export `settings.yaml`.
- **Rollback**: see [docs/development/release.md](../development/release.md).
- **Uninstall** removes the container and its `/data`.

## Local development without Home Assistant

See [docs/development/setup.md](../development/setup.md).
