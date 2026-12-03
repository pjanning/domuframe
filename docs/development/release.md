# Release process

**No release has been published yet.** Licence (MIT) and repository
(`github.com/pjanning/domuframe`) are set and CI passes on GitHub.
Publishing images needs explicit owner approval (`RELEASE_ENABLED` and the
`release` environment); see *First release* below.

## Versioning
- SemVer. The version appears in `domuframe/package.json`,
  `domuframe/config.yaml`, `domuframe/Dockerfile` (`BUILD_VERSION` default)
  and `domuframe/CHANGELOG.md`; `npm run check:manifest` and the release
  workflow fail if they diverge.
- Breaking changes (settings schema, URLs, API) require a version bump, a
  migration in `src/config/migrations.js` with tests where data changes,
  and a changelog entry with rollback instructions.

## Reproducible build
The image is reproducible: two builds without cache with the same
`SOURCE_DATE_EPOCH` produce byte-identical OCI archives (verified
2026-12-02, manifest `sha256:99a23897…` both times).

```sh
epoch=$(git log -1 --format=%ct)
docker buildx build --no-cache --platform linux/amd64 \
  --build-arg SOURCE_DATE_EPOCH=$epoch \
  --output type=oci,dest=domuframe-amd64.tar,rewrite-timestamp=true domuframe
sha256sum domuframe-amd64.tar
```

Inputs are pinned: Node base image by digest, npm dependencies by
`package-lock.json` (`npm ci`), no network access at runtime.

## Release checklist (M5)
| # | Check | How | Status |
|---|---|---|---|
| 1 | Tests | `npm ci && npm run ci && npm run test:e2e` | automated |
| 2 | Container amd64 + smoke | CI job `container` | automated |
| 3 | Container aarch64 + smoke (emulated) | CI job `arm64` | automated, passing |
| 4 | Reproducible image | see above | verified locally |
| 5 | HAOS install / update | local app, update 0.1→0.7 | verified (amd64) |
| 6 | HAOS restart | Settings → Apps → DomuFrame → Restart; displays reconnect, devices stay enrolled | human test |
| 7 | HA backup and restore | partial backup incl. DomuFrame; restore; settings, devices and audit log present | human test |
| 8 | Uninstall | record what remains afterwards (`/data` is removed with the app; whether `addon_configs/local_domuframe` stays depends on the HA uninstall dialog/version) | human test |
| 9 | Rollback | install previous version (see below); settings still valid | human test |
| 10 | Hardware matrix | docs/user/compatibility.md | MEDION pending |
| 11 | Soak test | `scripts/soak.js`; 24 h on target hardware | partly (dev machine) |
| 12 | Screenshots, docs, changelog | `npm run screenshots`, review | per release |
| 13 | Owner, licence, repository URL | MIT, `pjanning/domuframe` | decided |
| 14 | Workflow supply chain | actions pinned to commit SHAs, `tests/unit/release.test.js` | automated |

## Release workflow (prepared, locked)
`.github/workflows/release.yaml` runs on tags `vX.Y.Z`:
1. **verify**: versions match the tag and changelog; full test suite.
2. **build**: reproducible amd64 and aarch64 OCI archives with checksums as
   workflow artifacts.
3. **publish**: only if the repository variable `RELEASE_ENABLED` is `true`
   **and** the protected environment `release` is approved by a reviewer.
   Pushes `ghcr.io/<owner>/{amd64,aarch64}-domuframe:<version>`.

After the first published release, `config.yaml` gets
`image: ghcr.io/<owner>/{arch}-domuframe` in a reviewed commit (and the
manifest check is updated accordingly), so Home Assistant installs images
instead of building locally. aarch64 is added to `arch` only after the CI
arm64 job and a hardware test pass.

## First release (owner steps, in order)
Everything below is done by the repository owner on GitHub; nothing is
published automatically.

1. **Make the repository public** (Settings → General → Danger zone).
   Home Assistant can only add public Git repositories as app repositories.
2. **Enable private vulnerability reporting** (Settings → Security);
   [SECURITY.md](../../SECURITY.md) links to it.
3. **Create the environment `release`** (Settings → Environments) with
   yourself as required reviewer and *Deployment tags* restricted to `v*`.
4. **Set the repository variable `RELEASE_ENABLED=true`** (Settings →
   Secrets and variables → Actions → Variables).
5. **Tag and push** the release commit:
   `git tag -a v0.10.0 -m "DomuFrame 0.10.0" && git push origin v0.10.0`.
   The workflow verifies versions and tests, builds both architectures and
   waits for your approval before pushing to GHCR.
6. **Make the packages public**: github.com/pjanning?tab=packages →
   `amd64-domuframe` and `aarch64-domuframe` → Package settings → Change
   visibility → Public. (The image label
   `org.opencontainers.image.source` links them to the repository.)
7. **Switch the manifest to prebuilt images** in a reviewed commit:
   add `image: ghcr.io/pjanning/{arch}-domuframe` to
   `domuframe/config.yaml` (`npm run check:manifest` accepts exactly this
   value). Optionally create a GitHub release with the changelog section.

From then on every version bump must be tagged **and** published before or
together with the commit that changes `version` in `config.yaml` reaches
`main`; otherwise Home Assistant offers an update whose image does not
exist yet. Local installs from a copied folder keep building locally only
while `image` is absent; after step 7 they pull the published image too.

## Rollback
- **Settings**: every save keeps `settings.yaml.previous` in
  `addon_configs/local_domuframe/`. Restore it and press *Reload file* in
  the admin page. Settings newer than the running version are refused with a
  clear message (no silent downgrade).
- **App version (local install)**: copy the previous `domuframe/` folder to
  `/addons/domuframe/`, *Check for updates*, then *Rebuild*. Features of the
  newer version present in `settings.yaml` (e.g. `actions` before 0.7.0) make
  the older version report a configuration error; remove them or restore
  `settings.yaml.previous` from before the update.
- **Full rollback**: restore the Home Assistant backup taken before the
  update (Supervisor offers one when updating).
- Device enrolments (`/data/displays.json`) are compatible across versions
  since 0.2.0.
