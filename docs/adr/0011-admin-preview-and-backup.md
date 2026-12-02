# ADR 0011 — Admin preview, settings backup and Cast deferral
Status: Accepted
Date: 2026-12-02

## Context
M3 asks for a preview in the administration, backup/restore of the
configuration, and an optional Cast (Nest Hub) path with an explicit,
read-only, revocable link exception (SECURITY.md).

## Decision
- **Preview** is served by the **admin listener** under `/preview/<id>`
  (page, theme, assets, view API) using the same snapshot service and views
  as the display listener. It needs no device enrolment because the admin
  listener is already restricted to Home Assistant ingress. The display
  listener, its routes and its access policy are unchanged. The admin page
  embeds the preview in an iframe; the admin CSP allows `frame-src 'self'`
  only. Display IDs `api` and `assets` are reserved.
- **Backup**: `GET /api/v1/admin/config/export` downloads `settings.yaml`
  (no secrets in schema v1). Device credentials (`/data/displays.json`) are
  intentionally excluded; devices are re-enrolled after a restore to another
  installation. Full backups remain the Home Assistant backup.
- **Restore**: a file is loaded into the editor in the browser and goes
  through the normal validate/save path (ADR 0010); there is no separate
  import endpoint that could bypass validation.
- **Cast deferred**: no Nest Hub exists in the reference installation, so
  the framing exception and long-lived read-only link cannot be validated on
  hardware. It stays an open M3 item; until then display pages keep
  `frame-ancestors 'none'` and no token-in-URL access exists.

## Alternatives
- Preview on the display listener with a temporary token: would add a new
  credential type to the LAN-facing listener; rejected.
- Exporting device credentials: would make backups sensitive; rejected.

## Consequences and risks
- Preview requests run the same rendering as displays on the server; load is
  negligible and only while the admin page is open.

## Validation and rollback
Integration tests: preview works in live mode without enrolment on the admin
listener and 404 on the display listener, input validation, admin CSP
`frame-src 'self'` only, export headers and content. Browser smoke: preview
at 600×960 and 1024×600, export download, import into the editor.
