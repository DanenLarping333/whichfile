# whichfile

Inspect Windows command launchers and trace supported wrappers without running them.

`whichfile` discovers launcher candidate files across `PATH` (or inspects one explicit file), statically recognizes pinned `npm/cmd-shim` wrappers and simple `%~dp0` literal batch forwarders, checks whether referenced targets exist on disk, and reports findings in plain text or Contract v2 JSON.

## Scope and boundaries

`whichfile` is a read-only launcher-chain inspector, not a shell emulator:
- It never executes, imports, dot-sources, or evaluates any inspected launcher or target script.
- A `present` or `resolved` result means the referenced file exists on disk within static scope. It does not prove the binary or script is runnable, compatible, signed, or safe.
- It does not simulate PowerShell aliases, functions, cmdlets, profiles, execution policy, Windows Registry `App Paths`, or CMD association rules. Candidates are reported as `PATHEXT` matches, `PowerShell script` supplements, `extensionless file` matches, or `explicit file` entries rather than claiming a single shell winner.
- In `<name>` mode, `whichfile` searches `PATH` directories only; it does not implicitly search the current working directory (`cwd`) unless `.` or the current directory path is explicitly present in `PATH` (unlike `cmd.exe`, which checks `cwd` first).
- Dynamic wrappers (such as Node's built-in `npm.cmd` and `npx.cmd` that execute `npm-prefix.js` to compute paths at runtime) do not match a static template and are reported as `unresolved` (`template-mismatch`).

See [docs/supported-wrappers.md](docs/supported-wrappers.md) for the exact grammar and template catalog. See [discovery and physical identity](docs/discovery-and-identity.md) for PATH alias handling and script grouping. Measured comparisons with where.exe and Get-Command are in [real Windows cases](docs/real-world-cases.md). See [SECURITY.md](SECURITY.md) for the threat model, non-execution boundaries, and vulnerability reporting.

## Requirements

- Windows (`win32`) for CLI inspection (`--help`, `--version`, and pure parser/policy unit tests also run on Linux).
- Node.js `>= 22.0.0` (ES modules, standard library only, zero runtime dependencies).

## Run locally

From a source checkout on Windows with Node.js 22 or newer:

```powershell
node bin/whichfile.mjs --help
node bin/whichfile.mjs node
node bin/whichfile.mjs --file 'C:\tools\example.cmd' --json
```

No dependency installation is required. Source is published at `DanenLarping333/whichfile`; `package.json` remains `private: true` (no npm package release is published yet).

## Usage

```text
whichfile <name> [--json]
whichfile --file <path> [--json]
whichfile --json -- <name>
whichfile --json --file -- <path>
whichfile --help
whichfile --version
```

- `<name>` searches `PATH` directories for a single command basename. Names containing `\` or `/` are rejected; use `--file <path>` for file paths.
- `--file <path>` inspects one launcher path directly (relative paths resolve against the current working directory). Windows device namespaces are rejected after separator normalization, including forward-slash and mixed-separator spellings.
- `--json` writes a single Contract v2 JSON object (`schemaVersion: 2`) followed by `LF` to `stdout`. See [docs/json-contract-v2.md](docs/json-contract-v2.md) for the envelope schema, exit precedence, and output escaping rules.
- `--` ends option parsing. Put flags before it; use `--json --file -- '-tool name & [literal] %!#++.cmd'` in PowerShell for a leading-dash file path. Shell quoting and CMD percent expansion still belong to the invoking shell; whichfile never evaluates the path as shell code.
- Text reports begin with a three-line diagnosis: candidate count, confirmed distinct script target-group count, first broken chain location if detected, and coverage. Native executables and unknown targets do not create script target groups.
- JSON fields, reason codes, and Option A runtime behavior remain Contract v2. Dynamic npm-prefix launcher findings have a more specific message, while their unsupported status and unknown target/runtime remain unchanged.

## Examples

Inspecting a directory containing an npm `.cmd` and `.ps1` shim pair pointing to the same package script when no local `node.exe` sits beside the shims (Option A external runtime):

```text
$ node bin/whichfile.mjs example
Command: example (mode: name)
Working directory: C:\demo
Diagnosis: 2 launcher candidates; 1 distinct script target group.
First broken chain: none detected.
Coverage: complete (within static scope)

[c1] C:\demo\bin\example.cmd
  Discovery: PATH[0], PATHEXT[3] match
  Trace status: resolved
    hop 0: (n1) launcher/npm-shim status=present template=npm-cmd-shim-9.0.2-node-cmd path=C:\demo\bin\example.cmd
    hop 1: (n2) script/script status=present path=C:\demo\bin\node_modules\example\bin\cli.js
  Script target: present -> C:\demo\bin\node_modules\example\bin\cli.js
  Runtime: external (runtime-external) [bare-command: node]
  Target group: g1 (same script target across c1, c2)

[c2] C:\demo\bin\example.ps1
  Discovery: PATH[0], PowerShell script
  Trace status: resolved
    hop 0: (n4) launcher/npm-shim status=present template=npm-cmd-shim-9.0.2-node-ps1 path=C:\demo\bin\example.ps1
    hop 1: (n2) script/script status=present path=C:\demo\bin\node_modules\example\bin\cli.js
  Script target: present -> C:\demo\bin\node_modules\example\bin\cli.js
  Runtime: external (runtime-external) [bare-command: node.exe]
  Target group: g1 (same script target across c1, c2)

Target groups:
  g1: C:\demo\bin\node_modules\example\bin\cli.js (candidates: c1, c2)

Findings:
  - [info] pathext-default-used: PATHEXT is unset or empty; using product default (.COM, .EXE, .BAT, .CMD).
  - [info] runtime-external: [c1, c2, n1, n3, n4] Local node.exe is absent; the bare Node fallback is recorded as external and not resolved in scope.
  - [info] multiple-candidates: [c1, c2] Found 2 launcher candidates.
```

If `node_modules\example\bin\cli.js` is deleted, `whichfile` reports `[error] target-missing` on `Script target: missing (target-missing)` and exits with code `1`.

## Exit codes

| Exit code | Meaning |
| ---: | --- |
| `0` | Inspection complete within static scope; no missing or non-file required targets |
| `1` | Inspection complete within static scope; no candidates found or a required launcher/script target is missing or not a regular file |
| `2` | Partial coverage (unsupported wrapper template, unreadable entry, ambiguous `PATH`/`PATHEXT` token, cycle, or operational budget reached) |
| `3` | Invalid CLI arguments, unsupported platform, or internal error |

## Operational limits

- Single wrapper text read: `64 KiB` (enforced while reading file descriptors, never after reading unbounded files)
- Cumulative wrapper text read per invocation: `4 MiB`
- Maximum relationship hops per candidate chain: `16`
- Maximum retained unique candidates: `256`
- Maximum non-empty `PATH` tokens before deduplication: `512`
- Maximum non-empty `PATHEXT` tokens before deduplication: `32`

## Running tests

Run the portable parser, policy, contract, and CLI tests plus Windows disk integration tests. On non-Windows hosts, disk integration tests report explicit skips. Fixtures are read as inert data:

```bash
npm test
# or directly:
node --test test/wrappers.test.mjs test/discover.test.mjs test/inspect.test.mjs test/cli.test.mjs
```

To refresh the Windows evidence document using only discovery metadata and static inspection, run `node scripts/capture-real-world-cases.mjs` on Windows. The utility uses disposable child-process PATH overrides and never launches an inspected command.

## License and upstream attribution

Original code and documentation are licensed under [MIT](LICENSE), Copyright (c) 2026 Danen. Pinned npm-derived portions retain their ISC notice in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The package remains `"private": true` until npm publication is explicitly authorized.

Test fixtures and pinned npm template structures under `test/fixtures/` are derived from [`npm/cmd-shim`](https://github.com/npm/cmd-shim) `v9.0.2` (commit `7667c245e7d9259b5f88b77fb71b497ffcc26976`), Copyright (c) npm, Inc. and Contributors, distributed under the ISC License. The source checkout includes `test/fixtures/LICENSE` and `test/fixtures/provenance.json`; the minimal runtime tarball includes the complete ISC notice in `THIRD_PARTY_NOTICES.md`.
