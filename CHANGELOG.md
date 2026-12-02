# Changelog

The app changelog shown in Home Assistant is maintained in
[domuframe/CHANGELOG.md](domuframe/CHANGELOG.md). Repository-level changes
(documentation, CI, tooling) are listed here.

## Unreleased — 2026-12-02
- Documentation reworked for publication: README, status report without
  installation-specific details, German user documentation, issue and pull
  request templates; the original agent start task moved to
  `docs/archive/initial-task.md`.
- Release workflow (locked) and arm64 CI job.

## 2026-12-01
- Repository structure for the native Home Assistant app (`repository.yaml`,
  `domuframe/` build context), Docker Compose for local development.
- CI workflow (lint, tests, legacy/budget/manifest gates, Playwright E2E,
  container build and smoke tests).
- ADRs 0001–0006, user and development documentation, status report.
