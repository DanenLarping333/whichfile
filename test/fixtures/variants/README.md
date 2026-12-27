# Grammar variation fixtures

195 authored cases: 39 recognized, 144 unsupported, 12 unreadable expected outcomes. Output contract v2 adopts Option A for external runtimes and four-byte BOM precedence; dataset metadata format remains schemaVersion 2. No product parser or CLI is implemented or run.

The original 191 fixture bytes, IDs and paths are unchanged. Four UTF-32LE/BE BOM cases cover both cmd and ps1. Check four-byte UTF-32 BOM signatures before the overlapping two-byte UTF-16LE signature; these cases expect unsupported-encoding.

Metadata includes exact reasonCode, adopted templateId, role-aware targetReference and partial expected Node/coverage projections. Npm targets have role script; literal batch targets have role launcher. Recognized data does not prove script/runtime existence. Rejecting at the dispatch gateway uses stage parser with parserMustNotRun=true to prohibit subsequent grammar matching.

Read cases.json and EXPECTATIONS.md for all cases. Separate scenarios/ data records PATH/PATHEXT policy, contract decisions and symlink context. Those are authored expectations, not execution results of product functions. evidence/windows-symlink-observations.json contains actual trusted synthetic Windows probes; none of these fixture files were executed.

Preserve the parent .gitattributes, LICENSE and upstream provenance. SHA256SUMS covers every local file except itself; the parent manifest covers the whole package. Negative fixtures can contain invalid encodings and marker-file commands: read them only as bytes/data.
