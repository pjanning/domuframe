# Changelog

The app changelog shown in Home Assistant is maintained in
[domuframe/CHANGELOG.md](domuframe/CHANGELOG.md). Repository-level changes
(documentation, CI, tooling) are listed here.

## Unreleased — 2026-12-03
- GitHub Actions pinned to commit SHAs (guarded by a unit test).
- Cast without DashCast proposed (ADR 0015); static Cast receiver page in
  `cast/receiver/` with unit tests and a GitHub Pages workflow
  (unverified on devices, sender not implemented).
- ADR 0016 (accepted, not implemented): camera cards triggered by Home
  Assistant entities or events, snapshot/MJPEG per display, door/garage
  (open/close) actions only inside an active camera card.
- ADR 0015: Assistant timers/alarms vs. the Cast session (keep-alive stop
  risk and mitigations); Cast spike checklist in the compatibility docs.

## 2026-12-02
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
