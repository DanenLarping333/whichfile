# Contract v2 policy scenarios

These JSON files are authored input/fact models and partial expected results, not implementations or observed product reports. The original models were authored before implementation; later product test runs are recorded separately.

- discovery-cases.json: PATH/PATHEXT token and synthetic filesystem policy cases.
- contract-cases.json: Option A, reason/status mapping, coverage and exit-code projections.
- symlink-cases.json: invocation-context dispatch/base expectations; fixture contents are read as data only.
- ../evidence/windows-symlink-observations.json: actual harmless script probes on Windows, with limitations and blocked PowerShell 5.1 results.

Contract v2 records a statically selected bare runtime as external / runtime-external information, not incomplete. Empty/stale PATH entries are information; genuine unreadable or ambiguous inputs remain incomplete. Dispatch and wrapper-relative paths use invocation context, not the terminal symlink filename/directory.

The PATH fixture model defines defaultDirectoryStatus=directory for unspecified paths where applicable. A null environment field means unset. Expected discoveryCoverage concerns discovery only. No real network shares or modeled files are accessed. PATHEXT defaults are whichfile policy, not a claim to emulate all Windows shell behavior.

Checksums preserve these authored expectations. They do not demonstrate product conformance.

## Invocation-context correction

Discovery policy revision invocation-context-1 adds path-shared-storage-distinct-invocations (36 discovery cases total). Different resolved PATH strings must retain distinct invocation contexts even if their storage-directory identity matches. Only identical normalized strings merge their origin indices. This corrects PATH rule 9 from the archived v2 handoff without changing Contract v2 or the wrapper grammar. Golden launchers, upstream source, licenses, and 195 grammar/decode byte fixtures remain unchanged.
