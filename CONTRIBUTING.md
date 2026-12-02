# Contributing

Contributions are accepted under the [MIT licence](LICENSE).

Read [AGENTS.md](AGENTS.md) first; its rules apply to humans and coding
agents alike. Product behaviour is defined in [docs/PRODUCT.md](docs/PRODUCT.md),
refined by ARCHITECTURE, SECURITY and ACTIONS; [docs/ROADMAP.md](docs/ROADMAP.md)
defines the gates. Conflicts are resolved explicitly in an ADR.

## Workflow
1. Inspect the existing code and ADRs before changing anything.
2. Implement a vertical slice. Update **code, tests, docs, examples and
   `domuframe/CHANGELOG.md` in the same change.**
3. Run in `domuframe/`: `npm run ci` and `npm run test:e2e`.
4. Record commands, results and remaining blockers in
   [docs/STATUS.md](docs/STATUS.md). Never claim hardware results without a
   real measurement.
5. Commits (if requested) follow Conventional Commits; no automatic push.

## Code rules (short)
- Backend: Node 24 LTS, ES modules, JSDoc types, small pure functions,
  dependencies pointing inward (`lib` ← `domain` ← `services` ← `http`/`views`).
- Display client (`public/display`): **ES5 only**, no new browser APIs
  without an ADR; checked by `npm run check:legacy`.
- Admin client (`public/admin`): modern browsers allowed, relative URLs only
  (ingress).
- Every interpolated value in HTML goes through `esc()`. No inline scripts
  or styles. No `eval`, no shell execution.
- New dependencies need a reason in the PR and an exact version.
- Fixtures are synthetic. Never commit credentials, real calendar data or
  personal names.
- English for repository docs and code; UI strings in `locales/de.json` and
  `locales/en.json`.
