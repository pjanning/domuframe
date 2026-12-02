# ADR 0005 — Runtime image, init and time zones
Status: Accepted
Date: 2026-12-01

## Context
The manifest sketch in ARCHITECTURE.md uses `init: false`. Supervisor
builds local apps from `domuframe/Dockerfile`. The app must handle
Europe/Berlin (and other zones) correctly, including DST, without client
support.

## Decision
- **Base image**: official `node:24.13.0-alpine` (Node 24 is the active LTS
  line), pinned by multi-arch index digest in the Dockerfile. Two stages:
  `npm ci --omit=dev --ignore-scripts` in the first, runtime files only in
  the second; npm/corepack/yarn removed from the final image.
- **Init**: the manifest keeps the Supervisor default (`init` not set, i.e.
  Docker's tiny init) because the Node image has no init system of its own.
  `init: false` from the sketch is meant for s6-overlay base images. The
  process also handles SIGTERM/SIGINT itself (graceful shutdown, exit 0,
  5 s hard timeout).
- **User**: the process runs as root inside the unprivileged container,
  because `/data` is created root-owned by the Supervisor. No capabilities
  or privileges are requested; files are written with mode 0600.
- **Time zones**: Node's bundled full ICU via `Intl.DateTimeFormat`
  (`src/lib/time.js`); civil dates are `YYYY-MM-DD` keys, never UTC
  midnight instants. Non-existent local times move forward, ambiguous ones
  take the later offset (unit-tested).
- **Architectures**: amd64 only. aarch64 follows after a verified CI build
  and smoke test (ROADMAP M5); the check script rejects it until then.

## Alternatives
- HA base images (`ghcr.io/home-assistant/*-base`) with s6-overlay: more
  moving parts than a single Node process needs.
- Dropping root via `su-exec` after fixing `/data` ownership: possible
  later hardening; needs testing with Supervisor backups/restores.

## Consequences and risks
- Image size is ~228 MB on disk (Docker Desktop, containerd store); Node
  dominates. Acceptable for HAOS; revisit with a slimmer runtime if needed.
- Updating Node requires updating the digest, `engines` and CI together.

## Validation and rollback
Local build and smoke tests recorded in docs/STATUS.md (RSS ≈ 31 MiB idle,
graceful stop exit 0). Rollback: revert the Dockerfile; no data format
depends on the runtime version.
