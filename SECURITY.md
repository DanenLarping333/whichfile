# Security Policy

## Threat Model and Non-Execution Guarantee

`whichfile` is a read-only diagnostic CLI for inspecting Windows command launchers and tracing supported wrapper chains. Its primary security boundary is **strict non-execution**:

- `whichfile` never executes, spawns, imports, dot-sources, or evaluates any inspected launcher, `.cmd`/`.bat`/`.ps1` shim, or referenced script target.
- A `present` or `resolved` finding only confirms that the referenced path exists as a regular file on disk within static scope. It never certifies that a binary or script is signed, uncorrupted, compatible, or safe to run.

## Defensive Boundaries

To handle untrusted `PATH` directories and hostile launcher files safely, `whichfile` enforces:

- **Windows namespace rejection**: device and extended-length namespaces (`\\?\`, `\\.\`, `//?/`, `//./`, and mixed-separator variants) are rejected after separator normalization before filesystem adapters probe them (`invalid-arguments` on `--file`, partial coverage on `PATH`).
- **Symlink targets**: a followed launcher or script symlink that points into a device namespace, or to a UNC share other than the link's own, is not probed (`discovery-incomplete`, partial coverage). Directory junctions that are part of a path are still resolved by the OS.
- **Argument boundary**: `--` terminates flag parsing so leading-dash or shell-metacharacter paths are treated as literal arguments (quoting and CMD `%VAR%` expansion before invocation still belong to the caller's shell).
- **Operational budgets (DoS resistance)**:
  - `64 KiB` maximum read per wrapper file (enforced incrementally on open descriptors, never after unbounded reads).
  - `4 MiB` cumulative wrapper bytes read per invocation.
  - `16` maximum hops per candidate chain, `256` retained unique candidates, `512` `PATH` tokens, and `32` `PATHEXT` tokens.
- **Physical identity and mutation checks**: distinct `PATH` junctions pointing to shared storage retain separate candidates, hard-linked targets are grouped accurately, and descriptor reads detect same-size wrapper changes between `lstat` and open.
- **Static template allowlist**: only pinned `npm/cmd-shim` templates and simple literal `%~dp0` batch forwarders are parsed ([docs/supported-wrappers.md](docs/supported-wrappers.md)); dynamic or unrecognized wrappers fail closed to `unresolved` (`template-mismatch`) with partial coverage (`exit 2`).

## Explicit Non-Goals and Residual Risks

- `whichfile` is not an atomic filesystem snapshot or OS sandbox. Concurrent hostile filesystem mutation (TOCTOU races), kernel filter drivers, remote/network filesystem semantics, and arbitrary shell runtime behavior (PowerShell profiles, aliases, Registry `App Paths`, `PATHEXT` hijacks outside inspected scope) remain residual risks.
- Fixture files under `test/fixtures/` are inert test data and must never be executed.

## Reporting a Vulnerability

If you discover a security issue (such as arbitrary command execution, unbounded memory/disk read, Windows path-policy bypass, symlink/junction containment bug, or terminal-output injection):

- **Do not upload proprietary binaries, private scripts, or real local user paths** in public issues.
- Use GitHub Private Vulnerability Reporting (Security tab -> Report a vulnerability) when available, or provide a minimal synthetic launcher fixture reproducing the bug.
- Include OS version, Node.js version, exact CLI invocation, synthetic input bytes, observed exit code/JSON output, and expected behavior.
