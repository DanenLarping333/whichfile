# Release preparation checklist (historical pre-publication record)

> Historical snapshot from 2026-12-27 prior to GitHub publication. Source has since been published to `DanenLarping333/whichfile` with hosted GitHub Actions CI green; npm publication remains deferred (`private: true`).

Local preparation was completed before initial GitHub publication. Package version 0.1.0 remains source-only without an npm release.

## Name and ownership

- [x] Keep the current whichfile repository/package/CLI name.
- [x] On 2026-12-27, npm registry lookups for whichfile and @danenlarping333/whichfile returned HTTP 404. Public GitHub lookup for DanenLarping333/whichfile also returned HTTP 404.
- [ ] Recheck the name at publication time. These lookups neither reserve a name nor establish registration rights. Public GitHub lookup cannot exclude a private repository; global GitHub search was rate-limited.

## Licensing and package contents

- [x] Owner selected MIT for original code/documentation; root LICENSE carries Copyright (c) 2026 Danen.
- [x] npm-derived code retains its full ISC notice in THIRD_PARTY_NOTICES.md; source fixtures retain their original LICENSE and provenance.
- [x] package.json declares MIT and includes an explicit runtime file allowlist. The npm tarball contains 11 files, including both notices; tests, upstream generator, work files, and git metadata are excluded.
- [x] README explains local execution without dependency installation and clearly states that npm publication has not happened.
- [x] Keep private=true as a publication guard.

## Validation

- [x] Windows Node 22.0.0 and 26.13.1 suites: 24 passed, 0 failed, 1 privilege-related symlink skip on r4. Separate administrator file-symlink test: passed without skip.
- [x] Ubuntu 24.04.5 WSL2 with native Node 22.0.0 on the identical r4 source: 17 passed, 0 failed, 8 explicit Windows-only skips.
- [x] After packaging-only changes (metadata, attribution comment, and documentation), Windows Node 26 suite: 24 passed, 0 failed, 1 skip; fixture checksum checks passed.
- [x] Actual local npm pack --ignore-scripts --offline succeeded. Packed help/version, native inspection, npm-shim inspection, and offline installation into an isolated Windows prefix passed. Packed inspection smoke tests used Node 22.0.0; installed Windows launcher version check used the installed supported Node runtime.
- [ ] Run GitHub-hosted Actions for the intended release commit once push is authorized. Local test commands do not verify checkout/setup-node actions or hosted runner images.

## GitHub publication (not authorized yet)

- [x] Review the final complete diff and prepare this local release-preparation changeset. The resulting commit is recorded in git history and the external project note.
- [ ] Confirm the intended repository path/visibility, create or connect the repository, then push only when authorized.
- [ ] Check hosted Windows/Ubuntu Node 22 CI for that exact commit before announcing a release.

## Optional npm publication (separate decision)

- [ ] Decide whether npm distribution is needed for the first GitHub portfolio release; it is not required to publish source.
- [ ] If authorized later, recheck package ownership/name, remove private=true intentionally, regenerate and inspect the final tarball, and publish that reviewed artifact. A private-flag change requires a fresh package checksum.

Evidence is stored in the local whichfile-release-preparation directory: package-verification.json, pack.json, whichfile-0.1.0.tgz plus SHA-256, and name-and-license-checks.json. Earlier r4 and local-CI archives remain immutable; this preparation is a supplement.
