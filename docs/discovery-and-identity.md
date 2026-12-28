# Discovery and physical identity

This clarification supersedes PATH rule 9 in the archived v2 handoff. JSON output remains Contract v2; wrapper grammar remains revision 2.

## PATH invocation contexts

Deduplicate only identical resolved, normalized PATH strings, retaining every original PATH index. Do not merge different strings because directory realpaths or filesystem identities match. Directory junctions and symbolic links can share storage while giving wrappers different invocation bases. Lowercasing is not proof of identity.

For example, a/bin and b/bin can point at the same storage/bin. A supported wrapper referencing ..\cli.js must be inspected in each invocation context. If only a/cli.js exists, retain two candidates, report the second target missing, and exit 1 with complete coverage.

## Separator normalization and unsupported namespaces

Normalize forward slashes to backslashes before lexical Windows path classification. Device namespaces such as //?/C:/path and //./NUL, including mixed separators, are rejected before filesystem adapters are called. An unsupported namespace in PATH makes discovery partial; an explicit --file namespace is invalid arguments. This does not introduce a new JSON field or reason code.

Ordinary forward-slash UNC share paths remain supported absolute paths. They are not device namespaces, and this tool does not claim to prevent network access when the user explicitly supplies a UNC share.

## Script target groups

Keep launcher invocation context separate from terminal script identity. Use exact filesystem device/file identifiers when available; preserve 64-bit integer precision. Hard links with matching identifiers form one TargetGroup even when their canonical paths differ. Separate files with equal bytes remain separate groups.

Equal canonical paths can establish alias equivalence when file identifiers are unavailable. A missing identifier can inherit the uniquely confirmed identifier at the same canonical path, even when other distinct script groups exist. Unequal canonical paths alone cannot prove distinct physical files. When required equivalence or separation cannot be established, report identity-unresolved and partial coverage instead of inventing multiple-targets. Never infer identity from lowercase paths or file contents.

## Evidence and test scope

The authored discovery dataset contains 36 cases, including path-shared-storage-distinct-invocations. These models are expectations, not execution records. Real Windows junction/hard-link tests and portable BigInt tests verify the implementation separately. Windows disk tests are explicitly skipped on other hosts; portable tests retain parsing, policy, contract, and unsupported-platform coverage. A source-text guard test is not evidence that Ubuntu CI ran.
