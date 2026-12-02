# ADR 0008 — Settings in the per-app config folder
Status: Accepted (supersedes the storage location of ADR 0006)
Date: 2026-12-01

## Context
ADR 0006 placed `settings.yaml` in `/data`. On Home Assistant OS users
cannot reach `/data` without advanced access, so the only way to leave mock
mode was missing until the admin editor (M3). PRODUCT.md requires that YAML
stays usable without the admin UI. The Supervisor offers a per-app,
user-accessible config folder (`map: addon_config`), mounted at `/config`
in the container and visible as `addon_configs/<slug>/` (Samba, SSH, File
editor). For a locally installed app the slug is `local_domuframe`.

## Decision
- Map `addon_config` read-write. `settings.yaml` lives at
  `/config/settings.yaml` (app runtime).
- On first start of this version, an existing `/data/settings.yaml` is
  copied once to `/config/settings.yaml`; otherwise the example is used.
  The old file stays untouched as a fallback.
- Credentials stay private: `/data/displays.json` (device token hashes) is
  **not** moved to the user-visible folder.
- Changes to `settings.yaml` take effect after restarting the app (hot
  reload is a later improvement). Invalid files are still never activated
  (ADR 0006 behaviour unchanged).
- `scripts/check-manifest.js` allows exactly this one mapping.

## Alternatives
- Supervisor options (`options.json`): poor fit for nested profiles.
- Wait for the admin editor: blocks live data for users now.

## Consequences and risks
- The settings file is readable by anyone with Samba/SSH access to the HA
  host; it contains no secrets (schema v1 has none) — keep it that way.
- Both folders are included in Home Assistant backups.

## Validation and rollback
Unit tests cover the one-time migration; the runtime test asserts the paths.
Rollback: previous versions read `/data/settings.yaml`, which is not
modified by the migration.
