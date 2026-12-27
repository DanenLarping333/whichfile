# whichfile fixture pack

Two unmodified launcher fixtures generated from npm/cmd-shim 9.0.2, commit `7667c245e7d9259b5f88b77fb71b497ffcc26976`. No whichfile parser or CLI is included.

## Files

- example.cmd: Node shim, CRLF, UTF-8 without BOM.
- example.ps1: Node shim, LF, UTF-8 without BOM.
- LICENSE: complete, unchanged upstream ISC notice.
- provenance.json: source identity, generation conditions, byte lengths and SHA-256.
- SHA256SUMS: hashes of every file except SHA256SUMS itself.
- upstream/: unchanged generator, its helper and package manifest for provenance.
- synthetic-input/cli.js: the inert, shebang-only input used during generation.
- .gitattributes: preserves exact fixture and upstream bytes when copied into Git.

## Generation and verification

The reviewed upstream generator was invoked twice in separate scratch trees on Windows. It received a target at node_modules/example/bin/cli.js relative to the launcher directory and the basename example. No interpreter arguments or environment assignments were supplied. The two runs produced byte-identical outputs. No generated launcher or synthetic target was executed. No npm install, lifecycle script or upstream test suite was run.

The child Node process used its permission system, a minimal environment, read access restricted to the preparation directory and write access restricted to scratch. No network, subprocess, worker or addon permissions were granted. The generator and helper are included unchanged; no parser or copied snapshot code generated these fixtures.

The upstream .cmd snapshot at this commit differs from the generator in PATHEXT placement. These fixtures follow lib/index.js, not that snapshot. The upstream extensionless sh output was generated only in scratch and is excluded from this pack.

## Use as test data

Read the launchers as data; do not execute them. The referenced node_modules/example/bin/cli.js is intentionally absent from this pack. For future tests of a present target, copy synthetic-input/cli.js to that relative location inside a disposable tree. This directory is not an installation or a launchability test.

Copy .gitattributes with the fixtures so a Git checkout does not change line endings and invalidate hashes. On Windows, PowerShell Get-FileHash with SHA256 can verify individual files against SHA256SUMS. Checksums detect changes; they are not publisher signatures.

## Attribution

Generated fixtures are derived from npm/cmd-shim. Preserve LICENSE and this provenance when redistributing or adapting the pack. Copyright (c) npm, Inc. and Contributors. A license for the future whichfile project has not been selected here.

## Variation dataset

The variants/ directory adds 195 authored grammar cases with expected outcomes, SHA-256 and an integrity report. See variants/README.md and variants/cases.json. These are expectations, not parser test results. The two original golden fixtures and upstream provenance are unchanged.

## Contract v2 revision

The current variant manifest targets output contract v2 (dataset format remains v2). Option A treats a known bare runtime fallback as external information. Four UTF-32 BOM cases were added; the original 191 fixture bytes remain unchanged. See scenarios/ for authored policy cases and evidence/ for actual trusted synthetic Windows symlink probes. No product implementation or fixture execution occurred. Historical review ZIPs are immutable snapshots of the older contract.
