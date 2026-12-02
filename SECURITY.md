# Security policy

## Supported versions
DomuFrame is experimental; only the latest version receives fixes.

## Reporting a vulnerability
Please report vulnerabilities **privately** through GitHub's
[private vulnerability reporting](https://github.com/pjanning/domuframe/security/advisories/new)
for this repository, not in public issues. Do not include real calendar
data, tokens, cookies or personal information.

We aim to acknowledge reports within 7 days and publish fixes together with
a changelog entry describing impact and mitigation.

## Scope and design
The threat model and trust boundaries are documented in
[docs/SECURITY.md](docs/SECURITY.md) and [docs/ACTIONS.md](docs/ACTIONS.md);
relevant decisions in [docs/adr](docs/adr), including the latest security
review ([ADR 0014](docs/adr/0014-security-review-2026-12.md)). Network
isolation is not a substitute for authentication; do not expose DomuFrame's
display port to the internet.
