# ADR 0010 — Configuration editor and applying settings without restart
Status: Accepted
Date: 2026-12-02

## Context
Editing `settings.yaml` via Samba and restarting the app works (ADR 0008)
but is cumbersome and a restart interrupts all displays. PRODUCT.md asks
that faulty admin changes are never activated, that YAML is written
atomically with a backup, and that changes apply without restart where
sensible.

## Decision
- **Editor in the admin UI** (ingress only): raw YAML in a text area with
  *Validate*, *Save & apply* and *Reload file*. A structured form editor is
  deferred; YAML stays the single source of truth and remains editable
  outside the UI.
- **API**: `GET /api/v1/admin/config/raw` (text + content hash),
  `POST …/config/validate`, `PUT /api/v1/admin/config` (`{yaml, baseHash}`),
  `POST …/config/reload`. All mutations need the CSRF header, JSON and a
  bounded body (300 KiB).
- **Never activate invalid settings**: parse → migrate → validate →
  data-source gate; on any error nothing is written and the running
  configuration stays active (HTTP 422 with all error paths).
- **Optimistic concurrency**: `PUT` must name the hash of the version it
  edited; if the file changed meanwhile (e.g. via Samba) the server answers
  409 and does not overwrite. Saves are serialized.
- **Atomic write** with `settings.yaml.previous` (existing store).
- **Hot apply**: configuration-dependent services (poller, cache,
  snapshots, entity directory, access policy, language) form a context that
  is rebuilt and swapped; the old poller is stopped. Listeners, the device
  store and the CSRF secret persist, so enrolled tablets keep working.
  Port changes still need a restart (development runtime only).

## Alternatives
- Restart the process after saving: simpler, but the Supervisor does not
  restart an app that exits cleanly and every display would blink.
- File watching: unreliable on network shares and racy with partial writes;
  an explicit *Reload file* button is predictable.

## Consequences and risks
- During the swap the new cache starts empty; the first request after a
  save waits for the initial poll cycle (bounded by the request timeout).
- Display devices bound to a removed profile are reported as orphaned and
  denied until re-enrolled.

## Validation and rollback
Integration tests: validation without side effects, 422 keeps file and
running config, valid save writes `.previous` and serves new/removed
profiles immediately, 409 on external edits, reload of external edits and
broken files, recovery from a misconfigured start, CSRF and size limits.
Rollback: restore `settings.yaml.previous` and use *Reload file*.
