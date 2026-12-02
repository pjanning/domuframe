# ADR 0013 — German user documentation alongside English
Status: Accepted
Date: 2026-12-02

## Context
AGENTS.md makes English the canonical language of repository docs and code,
with a localized de/en UI. The primary users are German-speaking households;
Home Assistant shows exactly one `DOCS.md` per app (no translations).

## Decision
- English stays canonical for code, ADRs, development and architecture docs.
- User documentation is additionally maintained in German:
  `docs/user/de/` mirrors every file of `docs/user/` (same file names).
- `domuframe/DOCS.md` (shown in Home Assistant) is bilingual: German first,
  English below, with UI labels exactly as shown in the respective language.
- A unit test fails if a user doc exists in only one language.
- Behaviour changes update both languages in the same change; if in doubt,
  the English version decides.

## Alternatives
- German only for user docs: would break the English-canonical rule and
  exclude non-German users.
- Machine translation at build time: no build step for docs, quality risk.

## Consequences and risks
- Double maintenance effort for user docs; mitigated by the sync test and by
  keeping detailed tables (e.g. compatibility matrix) canonical in English.

## Validation and rollback
`tests/unit/docs.test.js`. Rollback: remove `docs/user/de/` and the German
part of `DOCS.md`.
