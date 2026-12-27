# Real Windows command-resolution cases

Captured: 2026-12-27T12:47:27.380Z. Host: Windows_NT 10.0.26300 x64. Node: v26.13.1.

These are measured outputs, not illustrative transcripts. The first three cases are disposable on-disk reproductions using byte-identical copies of the pinned npm/cmd-shim fixtures. They do not describe broken or conflicting installations on the host. The final three commands are the host's actual installed node, npm, and npx commands.

Only node running whichfile, the system where.exe, and Windows PowerShell running Get-Command metadata queries were executed. No inspected launcher or target was executed, imported, or dot-sourced. PowerShell profiles were disabled. Controlled PATH/PATHEXT overrides applied only to child processes.

The disposable working directory was sanitized as <TEMP>\whichfile-real-world and removed after capture. Local user/repo paths and WindowsApps package identifiers are redacted. Re-run with node scripts/capture-real-world-cases.mjs on Windows to regenerate local raw JSON evidence at docs/evidence/real-world-cases.json (gitignored); paths, PATH contents, and installed versions may differ.

The whichfile blocks below are verbatim sanitized excerpts of the three diagnosis lines from actual text output.

## Healthy npm shim pair: wf-healthy

Source: controlled on-disk reproduction.

Child PATH: <TEMP>\whichfile-real-world\healthy. Child PATHEXT: .EXE;.CMD.

where.exe wf-healthy (exit 0):

```text
<TEMP>\whichfile-real-world\healthy\wf-healthy.cmd
```

Get-Command -All wf-healthy, selected Name/CommandType/Path as JSON (exit 0):

```json
[{"Name":"wf-healthy.ps1","CommandType":"ExternalScript","Path":"<TEMP>\\whichfile-real-world\\healthy\\wf-healthy.ps1"},{"Name":"wf-healthy.cmd","CommandType":"Application","Path":"<TEMP>\\whichfile-real-world\\healthy\\wf-healthy.cmd"}]
```

node bin/whichfile.mjs wf-healthy (exit 0):

```text
Diagnosis: 2 launcher candidates; 1 distinct script target group.
First broken chain: none detected.
Coverage: complete (within static scope)
```

Both discovery tools locate launchers. whichfile additionally confirms that two launchers share one existing script target. Missing local node.exe is reported as runtime external under Option A, without resolving the bare fallback.

## npm shim with missing script target: wf-broken

Source: controlled on-disk reproduction.

Child PATH: <TEMP>\whichfile-real-world\broken. Child PATHEXT: .EXE;.CMD.

where.exe wf-broken (exit 0):

```text
<TEMP>\whichfile-real-world\broken\wf-broken.cmd
```

Get-Command -All wf-broken, selected Name/CommandType/Path as JSON (exit 0):

```json
[{"Name":"wf-broken.cmd","CommandType":"Application","Path":"<TEMP>\\whichfile-real-world\\broken\\wf-broken.cmd"}]
```

node bin/whichfile.mjs wf-broken (exit 1):

```text
Diagnosis: 1 launcher candidate; 0 distinct script target groups.
First broken chain: [c1] hop 1: <TEMP>\whichfile-real-world\broken\node_modules\example\bin\cli.js (path-not-found)
Coverage: complete (within static scope)
```

Both discovery tools still succeed because the launcher exists. whichfile reports the missing script target, identifies the first broken hop, and exits 1.

## Two installations in PATH: wf-conflict

Source: controlled on-disk reproduction.

Child PATH: <TEMP>\whichfile-real-world\install-one;<TEMP>\whichfile-real-world\install-two. Child PATHEXT: .EXE;.CMD.

where.exe wf-conflict (exit 0):

```text
<TEMP>\whichfile-real-world\install-one\wf-conflict.cmd
<TEMP>\whichfile-real-world\install-two\wf-conflict.cmd
```

Get-Command -All wf-conflict, selected Name/CommandType/Path as JSON (exit 0):

```json
[{"Name":"wf-conflict.cmd","CommandType":"Application","Path":"<TEMP>\\whichfile-real-world\\install-one\\wf-conflict.cmd"},{"Name":"wf-conflict.cmd","CommandType":"Application","Path":"<TEMP>\\whichfile-real-world\\install-two\\wf-conflict.cmd"}]
```

node bin/whichfile.mjs wf-conflict (exit 0):

```text
Diagnosis: 2 launcher candidates; 2 distinct script target groups.
First broken chain: none detected.
Coverage: complete (within static scope)
```

The discovery tools list both launcher locations. whichfile additionally confirms two physically distinct script target groups. Multiple targets are informational, so this complete inspection exits 0.

## Installed Node executable: node

Source: actual installed command.

where.exe node (exit 0):

```text
C:\Program Files\nodejs\node.exe
```

Get-Command -All node, selected Name/CommandType/Path as JSON (exit 0):

```json
[{"Name":"node.exe","CommandType":"Application","Path":"C:\\Program Files\\nodejs\\node.exe"}]
```

node bin/whichfile.mjs node (exit 0):

```text
Diagnosis: 1 launcher candidate; 0 distinct script target groups.
First broken chain: none detected.
Coverage: complete (within static scope)
```

## Installed dynamic npm launcher: npm

Source: actual installed command.

where.exe npm (exit 0):

```text
C:\Program Files\nodejs\npm
C:\Program Files\nodejs\npm.cmd
```

Get-Command -All npm, selected Name/CommandType/Path as JSON (exit 0):

```json
[{"Name":"npm.ps1","CommandType":"ExternalScript","Path":"C:\\Program Files\\nodejs\\npm.ps1"},{"Name":"npm.cmd","CommandType":"Application","Path":"C:\\Program Files\\nodejs\\npm.cmd"},{"Name":"npm","CommandType":"Application","Path":"C:\\Program Files\\nodejs\\npm"}]
```

node bin/whichfile.mjs npm (exit 2):

```text
Diagnosis: 3 launcher candidates; 0 distinct script target groups.
First broken chain: none detected.
Coverage: partial (template-mismatch, unsupported-file-type)
```

Measured dynamic-launcher explanation:

```text
Matches dynamic npm/npx launcher pattern (npm-prefix.js runtime prefix lookup). Static inspection does not run this lookup, so the selected script and runtime are not inferred.
```

The installed launcher is not a pinned static cmd-shim template. Target and runtime selection remain unknown, coverage is partial, and no runtime prefix lookup is executed.

## Installed dynamic npx launcher: npx

Source: actual installed command.

where.exe npx (exit 0):

```text
C:\Program Files\nodejs\npx
C:\Program Files\nodejs\npx.cmd
```

Get-Command -All npx, selected Name/CommandType/Path as JSON (exit 0):

```json
[{"Name":"npx.ps1","CommandType":"ExternalScript","Path":"C:\\Program Files\\nodejs\\npx.ps1"},{"Name":"npx.cmd","CommandType":"Application","Path":"C:\\Program Files\\nodejs\\npx.cmd"},{"Name":"npx","CommandType":"Application","Path":"C:\\Program Files\\nodejs\\npx"}]
```

node bin/whichfile.mjs npx (exit 2):

```text
Diagnosis: 3 launcher candidates; 0 distinct script target groups.
First broken chain: none detected.
Coverage: partial (template-mismatch, unsupported-file-type)
```

Measured dynamic-launcher explanation:

```text
Matches dynamic npm/npx launcher pattern (npm-prefix.js runtime prefix lookup). Static inspection does not run this lookup, so the selected script and runtime are not inferred.
```

The installed launcher is not a pinned static cmd-shim template. Target and runtime selection remain unknown, coverage is partial, and no runtime prefix lookup is executed.

## Interpretation limits

Target-group counts describe confirmed script groups only, not all executables or unknown targets. The first broken chain is selected in candidate order and then hop order, with a runtime-branch fallback; it is not a claim about a shell's preferred command. Complete coverage means complete within the documented static scope, not proof of launchability or safety.

No execution marker was found in any disposable case directory before cleanup. The capture does not replace the explicit unit-test suite or the immutable fixture checksums.
