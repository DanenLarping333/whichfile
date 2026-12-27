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

## Dynamic npm-prefix diagnostics

For a rejected `.cmd` or `.ps1` wrapper, the inspector can identify the structural combination of an `NPM_PREFIX_JS` assignment ending in `npm-prefix.js`, the runtime prefix lookup (`FOR /F` in `.cmd` or `$NPM_PREFIX=(& $NODE_EXE $NPM_PREFIX_JS)` in `.ps1`), and dispatch through `NPM_CLI_JS` or `NPX_CLI_JS`. This adds a human-readable explanation to the existing `template-mismatch` finding message. It does not recognize a new template or infer a script/runtime target. A filename or a comment merely mentioning `npm-prefix.js` is not enough. All decoding and bounded-read rules still apply.

The text diagnosis counts confirmed script target groups, identifies the first confirmed broken hop (`missing`, `not-a-file`, `cycle`) in candidate order, and falls back to an `error`-level runtime finding when the broken runtime is on a separate branch. Unsupported/incomplete launchers are reported under `Coverage: partial (...)` rather than as broken chains, and an external runtime under Option A is not a break. Formatting the diagnosis does not mutate the JSON report.

## Additional package-manager templates: deferred to v0.2

Research performed on 2026-12-27:

- The older [pnpm/cmd-shim repository](https://github.com/pnpm/cmd-shim) is archived. Its inspected revision is [8e0d7bfd91465cf772205eaf41f932d0468fae37](https://github.com/pnpm/cmd-shim/commit/8e0d7bfd91465cf772205eaf41f932d0468fae37). The [package metadata](https://github.com/pnpm/cmd-shim/blob/8e0d7bfd91465cf772205eaf41f932d0468fae37/package.json) identifies `@zkochan/cmd-shim` version `9.0.8`, licensed BSD-2-Clause; see its [license](https://github.com/pnpm/cmd-shim/blob/8e0d7bfd91465cf772205eaf41f932d0468fae37/LICENSE).
- The inspected [pnpm project-aware shim documentation](https://github.com/pnpm/pnpm/blob/fb81389739ee6a597ea6e1c6c4dc699ae6d91ddd/pnpm/docs/cli/shim.md) describes a newer feature family, including native Windows executable shims since v12.3.0 instead of the earlier `.cmd`/`.ps1` pair for those project-aware global commands. That is not the same scope as the archived text shim generator.

Decision: defer new pnpm text templates to v0.2. A package-manager name alone does not identify one stable text grammar. Adding a legacy template now without selecting a precise supported generation/version, licensed fixture capture, independent byte reproduction, and an adversarial negative corpus would expand the MVP's claims prematurely. No pnpm source or fixtures were vendored, no new TemplateId was added, and the existing frozen fixture catalog is unchanged. Native `.exe` dispatch remains a native terminal within the existing static scope; it is not decoded as a shim.
