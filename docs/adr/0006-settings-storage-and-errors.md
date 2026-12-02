# ADR 0006 — Settings storage and configuration errors
Status: Accepted; storage location superseded by ADR 0008
Date: 2026-12-01

## Context
ARCHITECTURE.md makes `/data/settings.yaml` canonical, versioned and
atomically written; `/data/options.json` belongs to the Supervisor.
Invalid configuration must be reported clearly and never activated.

## Decision
- On first start the app seeds `/data/settings.yaml` from
  `examples/settings.example.yaml` (mock mode) with mode 0600. An existing
  file is never overwritten.
- Writes go through `writeAtomic` (temp file in the same directory, fsync,
  rename) and keep `settings.yaml.previous`.
- Loading = size check (256 KiB) → YAML core schema → migrations
  (`src/config/migrations.js`, version registry, no downgrade) → strict
  validation. Errors are collected with paths.
- **Invalid settings do not crash-loop the container.** The app starts in a
  `misconfigured` state: display routes answer 503 with a generic page,
  `/readyz` reports `misconfigured`, the admin page lists all errors.
- The Supervisor options schema stays empty; all configuration is in
  `settings.yaml` (editing via admin UI in M3).

## Alternatives
- Exiting on invalid config: Supervisor would restart in a loop and the
  user could not see why in the sidebar.
- Options in `options.json`: the Supervisor UI cannot express nested,
  cross-referenced profiles well.

## Consequences and risks
- In 0.1.0 users cannot edit `/data/settings.yaml` on HAOS without
  advanced access. Acceptable while only mock data exists. **Open for M3**:
  admin editing plus YAML export/import so that YAML stays usable without
  the admin UI (PRODUCT.md §7).
- Backups of `/data` may contain household structure; documented.

## Validation and rollback
Unit tests cover atomic writes, seeding, migrations and validation;
integration tests cover the misconfigured state. Rollback: restore
`settings.yaml.previous` or a Supervisor backup.
