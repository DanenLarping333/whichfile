# Supported Wrappers (Contract v2)

`whichfile` performs static, read-only template recognition. It is not a general Windows batch or PowerShell interpreter and never executes launcher files.

## Supported `TemplateId` Catalog

| Template ID | Dispatch Extension | Target Role | Runtime References |
| --- | --- | --- | --- |
| `npm-cmd-shim-9.0.2-node-cmd` | `.cmd` | `script` | Local `node.exe`, fallback bare `node` |
| `npm-cmd-shim-9.0.2-node-ps1` | `.ps1` | `script` | Local `node.exe`, fallback bare `node.exe` |
| `batch-literal-call` | `.cmd`, `.bat` | `launcher` | None modeled |
| `batch-literal-direct` | `.cmd`, `.bat` | `launcher` | None modeled |

Native executables (`.exe` and `.com` by dispatch extension) terminate a launcher chain without text decoding. Symbolic links (`kind: "symlink"`) are followed via link metadata while preserving the entry `invocationPath` and `dispatchExtension`.

## Upstream Provenance for npm Templates

The two npm shim templates are pinned to `npm/cmd-shim` version `9.0.2` (commit `7667c245e7d9259b5f88b77fb71b497ffcc26976`, ISC License, Copyright (c) npm, Inc. and Contributors). See [third-party notices](../THIRD_PARTY_NOTICES.md) for the complete ISC notice. The source repository also includes `test/fixtures/LICENSE` and `test/fixtures/provenance.json`; test data is excluded from the runtime tarball.

Only the Node-shebang output templates without extra interpreter flags or environment variable assignments are matched:
- `.cmd`: exact 16-line template with a single `"%dp0%\<REL_CMD>"` target slot on line 16.
- `.ps1`: exact 28-line template with four `"$basedir/<REL_PS1>"` target slots on lines 14, 16, 22, and 24 that must be byte-for-byte identical.

Dynamic launchers (such as Node's built-in `npm.cmd` and `npx.cmd` that execute `npm-prefix.js` to compute a prefix at runtime) do not match a static template and are reported as `template-mismatch` (`traceStatus: "unresolved"`).

## Literal Batch Forwarders

A `.cmd` or `.bat` file that does not match the npm `.cmd` template is tested against a strict whole-document literal forwarder grammar:

```bat
@echo off
call "%~dp0tools\example.cmd" %*
```

or:

```bat
@"%~dp0tools\example.exe" %*
```

Rules:
- Optional single `@echo off` header (ASCII case-insensitive) before the invocation line.
- Optional truly empty lines (`LF` or `CRLF` with no spaces or tabs).
- Exactly one invocation line (`call` is ASCII case-insensitive; `%~dp0` and `%*` are exact).
- No comments (`REM` or `::`), labels, variable assignments, `cd`/`pushd`, extra arguments, pipes, or redirections.
- Target must satisfy the conservative relative path grammar and end with `.cmd`, `.bat`, `.exe`, or `.com` (ASCII case-insensitive).

## Decoding, Newlines, and Conservative Relative Paths

- **Supported encodings**: UTF-8 without BOM, UTF-8 with one leading BOM, and UTF-16LE with one leading BOM. Four-byte UTF-32LE/BE BOMs and UTF-16BE BOMs are rejected as `unsupported-encoding` before two-byte UTF-16LE checks. Malformed byte sequences or unpaired UTF-16 surrogates fail fatally as `invalid-encoding`.
- **Line endings**: consistent `LF` or `CRLF` across the entire file, with a required final newline. Mixed `LF`/`CRLF` or bare `CR` is rejected as `unsupported-line-endings`.
- **Relative target slot**: segments separated by `\` (for `.cmd`/`.bat`) or `/` (for `.ps1`). Intermediate `.` and `..` are allowed; the final segment must be a valid name. Allowed characters are ASCII `A-Z`, `a-z`, `0-9`, `_`, `-`, `.`, `@`, `+`, and internal `U+0020` spaces (no leading/trailing space, no trailing dot, and no Windows device names `CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`).

## Invocation Context and Option A Runtime

- **Symlink invocation context**: grammar dispatch and wrapper-relative target resolution (`%~dp0`, `$basedir`) use `invocationPath` (the invoked link path), whereas relative OS symlink metadata targets resolve against the symlink's own directory.
- **Option A runtime fallback**: when a recognized npm shim's local `node.exe` is definitively absent (`ENOENT`), the statically selected bare `node` / `node.exe` fallback is recorded as `status: "external"` (`reasonCode: "runtime-external"`, `level: "info"`). Bare fallback resolution is outside static scope and does not mark coverage partial, allowing healthy global shims to exit `0` and shims with missing script targets to exit `1`.

Distinct PATH directory aliases retain separate invocation contexts, including directory junctions. Script grouping uses physical file identity independently. See [discovery and physical identity](discovery-and-identity.md).
