# Review status

Implementation and review owner: Codex. Current review is self-review, not independent review.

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

The dedicated WhichfileCI Ubuntu Base WSL distro is retained for tests. Run wsl -d WhichfileCI -u root, then cd /opt/whichfile-ci/source and /opt/whichfile-ci/node --test "test/*.test.mjs". This tree is the frozen r4 snapshot, not an automatically synchronized checkout. Refresh and verify source hashes before testing later changes. Evidence is in the local whichfile-local-ci-validation bundle.

## Release preparation

See [release-checklist.md](release-checklist.md). Root MIT license and complete upstream ISC notices are present. The 11-file runtime tarball and isolated offline Windows installation passed smoke tests; private=true still blocks accidental npm publication. Registry/public GitHub name checks returned 404, which is not a name reservation. Local commit work is authorized; no push or publication was performed.
