# Review status

Initial local upgrade implementation and self-review: Codex. Subsequent independent review, fixes, and 5-environment verification: Antigravity (local commit above `23128ab`; not pushed or published).


## Local upgrade above 23128ab (2026-12-27)

Local commit authorized by user on 2026-12-27. Do not push, publish, or replace historical archives without a new user instruction. The earlier release-preparation notes below are historical context, not current authorization.

Changes verified:

- CLI process.exitCode was already present in the baseline and remains in place. A portable delayed-pipe regression now checks complete JSON larger than 256 KiB on Windows and Linux.
- Package and CI test commands explicitly name only wrappers.test.mjs, discover.test.mjs, inspect.test.mjs, and cli.test.mjs. Fixture JavaScript is never a test entry point. No npm wrapper was executed during validation.
- CLI -- terminates option parsing; --json --file -- <path> supports leading-dash paths. Spaces and shell metacharacters are passed literally to inspection and never evaluated as commands.
- Text output has a three-line diagnosis for candidate and confirmed script-group counts, first broken chain location (`missing`, `not-a-file`, `cycle`, or `error`-level runtime finding only; unsupported/incomplete entries do not mask broken chains and are reported under `Coverage`), and coverage. An external runtime under Option A remains complete and is not a broken chain.
- Rejected dynamic npm/npx `.cmd` and `.ps1` launchers matching the `npm-prefix.js` lookup pattern include a specific diagnostic message. The existing JSON field sets, TemplateId catalog, reason codes, target projections, and Option A runtime statuses remain Contract v2. The descriptive finding message is intentionally more specific; JSON text is not claimed byte-identical for those rejected dynamic launchers.
- Additional pnpm templates are deferred to v0.2; the research, immutable source references, and licensing decision are in supported-wrappers.md. No new third-party fixture or recognition template was added.
- Six Windows comparisons were captured by scripts/capture-real-world-cases.mjs: three controlled on-disk reproductions and three actual installed commands (node, npm, npx). docs/real-world-cases.md distinguishes those categories, normalizes LF line endings, and redacts local user/repo/WindowsApps paths. Raw JSON evidence is regenerated locally at docs/evidence/real-world-cases.json (gitignored). No launcher or target was executed.

Regression sequence: five new tests failed before the corresponding production/configuration changes, then passed. The pipe-drain regression already passed at baseline because the existing entry point correctly used process.exitCode; no artificial production regression was introduced. Six tests were added, raising the suite from 25 to 31.

Exact suite command:

```text
node --test test/wrappers.test.mjs test/discover.test.mjs test/inspect.test.mjs test/cli.test.mjs
```

| Host | Node | Passed | Failed | Skipped |
| --- | --- | ---: | ---: | ---: |
| Windows_NT 10.0.26300 x64, PowerShell | 26.13.1 | 30 | 0 | 1 |
| Windows_NT 10.0.26300 x64, PowerShell | 22.0.0 | 30 | 0 | 1 |
| Windows_NT 10.0.26300 x64, CMD /d | 26.13.1 | 30 | 0 | 1 |
| Windows_NT 10.0.26300 x64, Git Bash without profiles | 26.13.1 | 30 | 0 | 1 |
| Ubuntu 24.04.5, WSL2, current working tree | 22.24.0 | 22 | 0 | 9 |

Windows skips are limited to unprivileged file-symlink creation returning EPERM. Real junction and hard-link cases pass. Linux skips are the explicitly Windows-only disk cases; portable Contract v2, parser, CLI argument, diagnosis, and pipe-drain tests pass. Windows inspection remains unsupported by the Linux CLI, by design. The frozen /opt/whichfile-ci/source tree was not changed.

Integrity and limitations:

- All 218 existing files below test/fixtures match the pre-change SHA-256 baseline, including golden wrappers, upstream files, license, manifests, and all 195 grammar/decode cases.
- No WHICHFILE_FIXTURE_EXECUTED marker exists in the repository or the disposable evidence tree. The evidence utility checked its entire tree before cleanup.
- package.json remains private with zero runtime dependencies; no install or publish command was run.
- GitHub-hosted Actions for these local changes have not run. New local elevated file-symlink testing was not performed; current EPERM and skip are reported explicitly.
- Local commit is authorized; no push, GitHub repo creation, or npm publication has been made.

## Independent review fixes above Codex local upgrade (2026-12-27)

Independent review and fixes verified before local commit above `23128ab` (no push or publish):

- `First broken chain` now reports only confirmed broken nodes (`missing`, `not-a-file`, `cycle`) or `error`-level findings (including broken runtime branches); `unsupported`/`incomplete` launchers no longer mask a real broken chain on a later candidate and are reported under `Coverage`.
- `describeDynamicNpmLauncher` covers both `.cmd` and `.ps1` rejected dynamic npm/npx launchers with wording narrowed to `"Matches dynamic npm/npx launcher pattern (npm-prefix.js runtime prefix lookup)..."`.
- `npm.cmd pack --dry-run` verified the 11-file runtime tarball cleanly excludes `scripts/`, `test/`, and `docs/evidence/`.
- `--help --` and `--version --` are rejected (`fatal`, exit 3), and `--file --foo.cmd` hints `--file -- <path>`.
- `bin/whichfile.mjs` attaches `stdout`/`stderr` error handlers for direct CLI execution so a broken pipe (`EPIPE`) exits `3` without an unhandled `'error'` traceback or misleading exit `1`, and removes unused `isMain` dead code.
- Added two portable OS pipe regression tests in `test/cli.test.mjs` (real OS pipe >256 KiB reader backpressure and broken stdout pipe `EPIPE`), raising the suite from 31 to 33 tests.
- `scripts/capture-real-world-cases.mjs` normalizes CRLF to LF and redacts local user, repo, and WindowsApps paths; `docs/evidence/` is gitignored and `docs/real-world-cases.md` was regenerated with zero local path leaks and zero CRLF.

Post-fix verification runs (33 tests total):

| Host | Node | Passed | Failed | Skipped |
| --- | --- | ---: | ---: | ---: |
| Windows_NT 10.0.26300 x64, PowerShell | 26.13.1 | 32 | 0 | 1 |
| Windows_NT 10.0.26300 x64, PowerShell (portable zip, SHA-256 verified, cleaned up) | 22.24.0 | 32 | 0 | 1 |
| Windows_NT 10.0.26300 x64, CMD /d | 26.13.1 | 32 | 0 | 1 |
| Windows_NT 10.0.26300 x64, Git Bash (`--noprofile --norc`) | 26.13.1 | 32 | 0 | 1 |
| Ubuntu 24.04.5, WSL2 (`WhichfileCI`), current working tree | 22.24.0 | 24 | 0 | 9 |

*(Historical snapshot at commit `23128ab` prior to publication; source has since been published to `DanenLarping333/whichfile` with hosted GitHub Actions CI green.)*

## Baseline validation history

- PATH aliases keep distinct invocation contexts; repeated identical normalized paths retain their combined origins.
- Physical script grouping uses exact filesystem identifiers and covers hard links and adjacent 64-bit values.
- Windows disk tests have explicit host guards; portable tests retain policy, contract, and CLI coverage.
- PATH rule 9 is corrected by discovery-and-identity.md. The immutable v2 handoff is historical.
- Authored discovery scenarios: 36. Grammar/decode fixtures: 195; contract scenarios: 16; symlink scenarios: 7.
- Windows Node 22.0.0 and 26.13.1: 25 tests, 24 passed, 0 failed, 1 skipped for EPERM file-symlink creation. Real junction and hard-link tests passed.
- Regression tests were also run against baseline discovery/inspection source in a disposable copy and failed before the fixes.
- Ubuntu 24.04.5 WSL2 with native Node 22.0.0: 25 tests, 17 passed, 0 failed, 8 explicit Windows-only disk skips. Windows/Git Bash with Node 22.0.0: 24 passed, 0 failed, 1 privilege-related skip. All 234 frozen source-file hashes matched r4 on both platforms.
- The separate administrator file-symlink test passed on Windows Node 22.0.0 with no skip.
- The local workflow test-command matrix is verified. GitHub-hosted Actions (checkout/setup-node/runner images/current Node 22 patch) have not run; no push or publication was performed.

Golden launchers, upstream source, ISC license, and grammar byte fixtures remain unchanged. Updated scenario and parent SHA-256 manifests cover the metadata correction. Contract v2 and grammar revision 2 remain unchanged.

Before release: recheck name ownership, run the GitHub-hosted Actions matrix when pushing is authorized, and request publication authorization. MIT is selected; the current whichfile name is retained subject to registration-time checks. Independent review remains optional additional assurance. This snapshot is not published.

## r4 self-review corrections

Three regression tests failed against r3 inspection source in a disposable tree, then passed after fixes:

- A missing script file ID inherits the uniquely confirmed identity at its equal canonical path; unrelated canonical paths remain identity-unresolved.
- Descriptor reads reject an mtimeNs change since lstat even if file size and identity are unchanged.
- Reads that fail after consuming data retain their consumed-byte count for the cumulative budget.

Metadata checks are best effort, not an atomic filesystem snapshot. No implementation can guarantee that files remain unchanged after inspection.

## Repeating local Ubuntu validation

The dedicated WhichfileCI Ubuntu Base WSL distro is retained for tests. The tree at /opt/whichfile-ci/source is the frozen r4 snapshot and must not be overwritten for current local development. Test the current working tree with `wsl -d WhichfileCI --cd /mnt/c/<repo-path> --exec node --test test/wrappers.test.mjs test/discover.test.mjs test/inspect.test.mjs test/cli.test.mjs`. Historical evidence remains in the local whichfile-local-ci-validation bundle.

## Release preparation

See [release-checklist.md](release-checklist.md). Root MIT license and complete upstream ISC notices are present. The 11-file runtime tarball and isolated offline Windows installation passed smoke tests; private=true still blocks accidental npm publication. Registry/public GitHub name checks returned 404, which is not a name reservation. The earlier local commit authorization described this historical release-preparation stage; it does not authorize a commit for the current local upgrade. No push or publication was performed at that stage.
