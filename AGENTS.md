# DomuFrame — mandatory coding agent instructions
Read README.md and all docs before implementation. PRODUCT.md defines behavior; ARCHITECTURE.md, SECURITY.md and ACTIONS.md refine it; ROADMAP.md defines gates. Resolve conflicts explicitly in an ADR, never silently weaken security or compatibility.

- Inspect existing repository before modifying. Keep modules cohesive, dependencies directed inward, no giant server.js or app.js. Backend modern Node LTS; display code ES5 and legacy CSS; admin may use modern browser features. Prefer JSDoc types, strict validation, explicit interfaces, small pure functions; choose dependencies deliberately and pin lockfile.
- Native HA app is first-class from first commit, not a later packaging task. No separate LXC required. Do not mix display and admin routes or authentication.
- Update documentation, tests, changelog and examples in the same change as behavior. English canonical repository docs/code; localized UI de/en. No personal data in fixtures. Never commit credentials or real calendar details.
- Each milestone: state assumptions, implement vertical slice, run lint/tests/build, record exact commands/results and remaining blockers in docs/STATUS.md. Do not claim hardware validation without real tests. Stop at hardware gate for human testing; continue independent work only if clearly marked unverified.
- Keep unrelated edits out; no destructive migrations or publishing without approval. Use SemVer, conventional commits if commits requested, no automatic push. Document breaking changes and rollback.
- Definition of done: working install/start, documented config, tested failure paths, security boundary tests, performance budget, no TODO pretending to be implemented. Use docs/adr for significant decisions.
