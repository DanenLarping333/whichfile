# JSON Output Contract v2

When invoked with `--json`, `whichfile` writes a single UTF-8 JSON object (`schemaVersion: 2`) terminated by `LF` (`\n`) to `stdout`.

## Top-Level Envelope

Every `--json` invocation (including fatal argument or platform errors) emits the same top-level shape:

```json
{
  "schemaVersion": 2,
  "query": {
    "mode": "name",
    "value": "example",
    "workingDirectory": "C:\\demo"
  },
  "coverage": {
    "complete": true,
    "reasons": []
  },
  "nodes": [],
  "candidates": [],
  "targetGroups": [],
  "findings": [],
  "fatalError": null,
  "exitCode": 0
}
```

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | integer | Always `2`. |
| `query` | object \| `null` | `{ mode: "name" \| "file", value, workingDirectory }`, or `null` when CLI parsing failed before building a query. |
| `coverage` | object | `{ complete: boolean, reasons: string[] }`. `reasons` is the deduplicated, sorted union of discovery and per-candidate incomplete reasons. |
| `nodes` | array | Deduplicated graph nodes (`n1`, `n2`, ...) representing launchers, symlinks, scripts, and runtime references with `path`, `invocationPath`, `dispatchExtension`, `realPath`, `role`, `kind`, `status`, `templateId`, `reasonCode`, and `targetNodeId`. |
| `candidates` | array | Discovered launcher entries (`c1`, `c2`, ...) in deterministic discovery order, each referencing `traceNodeIds`, `scriptTarget`, `runtime`, `targetGroupId`, `traceStatus`, and per-candidate `coverage`. |
| `targetGroups` | array | Physical script-target equivalence groups (`g1`, `g2`, ...) with `targetNodeId` and `candidateIds`. Native executables and unresolved identities do not create script target groups. |
| `findings` | array | Structured diagnostics (`f1`, `f2`, ...) with `reasonCode`, `level` (`info` \| `error` \| `incomplete`), `stage`, `message`, `candidateIds`, `nodeIds`, and `path`. |
| `fatalError` | object \| `null` | `null` on non-fatal runs; `{ reasonCode, stage, message }` on fatal exit `3` (`stage` is `"arguments"`, `"platform"`, or `"internal"`). |
| `exitCode` | integer | Mirrors the CLI process exit code (`0`, `1`, `2`, or `3`). |

## Fatal Envelope (`exitCode: 3`)

On invalid CLI arguments (`invalid-arguments`, `stage: "arguments"`), unsupported host platform (`unsupported-platform`, `stage: "platform"`), or internal failure (`internal-error`, `stage: "internal"`), `whichfile --json` writes a valid Contract v2 JSON object to `stdout` (in text mode, fatal errors write to `stderr`):

```json
{
  "schemaVersion": 2,
  "query": null,
  "coverage": {
    "complete": false,
    "reasons": ["invalid-arguments"]
  },
  "nodes": [],
  "candidates": [],
  "targetGroups": [],
  "findings": [],
  "fatalError": {
    "reasonCode": "invalid-arguments",
    "stage": "arguments",
    "message": "Missing command name or --file <path>. Run 'whichfile --help' for usage."
  },
  "exitCode": 3
}
```

## Exit Code Precedence (`3 > 2 > 1 > 0`)

1. **`3` (Fatal)**: `fatalError !== null` (invalid arguments, device-namespace `--file`, unsupported platform, or internal error).
2. **`2` (Partial coverage)**: `coverage.complete === false` (unsupported wrapper template, unreadable entry, cycle, ambiguous `PATH`/`PATHEXT` token, identity unresolved, or operational budget hit). Partial coverage takes precedence over definite errors so callers do not mistake an incomplete scan for a complete one.
3. **`1` (Complete with definite error)**: `coverage.complete === true` and at least one `error` finding with `reasonCode` in `no-candidates`, `launcher-missing`, `target-missing`, or `not-a-file`.
4. **`0` (Complete, no definite error)**: `coverage.complete === true` and none of the definite error reason codes above occurred (`info` findings such as `multiple-candidates` or `runtime-external` still exit `0`).

## Encoding and Output Safety

- `formatJsonReport` emits valid single-line JSON followed by `\n`.
- In addition to standard JSON escaping (`U+0000..U+001F`, quotes, backslashes), C1 controls (`U+007F..U+009F`), zero-width/bidi format characters (`U+200B..U+200F`, `U+2028..U+202E`, `U+2066..U+2069`), and `U+FEFF` are escaped as `\uXXXX` so output stays safe in terminals and round-trips cleanly through any JSON parser.

## Guidance for Automated Consumers

- Check `fatalError !== null` before inspecting `candidates` or `findings`.
- Check `coverage.complete === true` before treating an empty error list as proof that no chain is broken.
- Do not infer shell execution precedence from `candidates[0]`; `whichfile` reports discovery origins rather than simulating PowerShell/CMD resolution order. See [discovery-and-identity.md](discovery-and-identity.md) and [SECURITY.md](../SECURITY.md).
