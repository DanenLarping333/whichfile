# Expected grammar/decode outcomes (contract v2)

195 authored expectations, not observed product results. The original 191 fixture bytes are unchanged. Four UTF-32 BOM byte fixtures were added. Dataset schemaVersion 2 is distinct from outputContractVersion 2 even though the numbers now coincide.

The stage parser includes the extension-dispatch gateway. parserMustNotRun=true means do not invoke the grammar matcher after dispatch/decode rejects an input.

| Case | File | Stage | Internal status | Expected Node status | reasonCode | templateId | Target role |
| --- | --- | --- | --- | --- | --- | --- | --- |
| cmd-golden-copy | positive/cmd-golden-copy.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-alternate-newline | positive/cmd-alternate-newline.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-utf8-bom | positive/cmd-utf8-bom.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-utf16le-bom | positive/cmd-utf16le-bom.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-different-target | positive/cmd-different-target.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-scoped-package | positive/cmd-scoped-package.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-internal-space | positive/cmd-internal-space.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-dot-bin | positive/cmd-dot-bin.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-parent-segment | positive/cmd-parent-segment.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-dot-segment | positive/cmd-dot-segment.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-allowed-symbols | positive/cmd-allowed-symbols.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-extensionless-target | positive/cmd-extensionless-target.cmd | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-uppercase-extension | positive/cmd-uppercase-extension.CMD | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-cmd | script |
| cmd-mixed-newline | negative/cmd-mixed-newline.cmd | parser | unsupported | unsupported | unsupported-line-endings | null | not emitted |
| cmd-lone-cr | negative/cmd-lone-cr.cmd | parser | unsupported | unsupported | unsupported-line-endings | null | not emitted |
| cmd-missing-final-newline | negative/cmd-missing-final-newline.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-double-bom | negative/cmd-double-bom.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-embedded-bom | negative/cmd-embedded-bom.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-invalid-utf8 | negative/cmd-invalid-utf8.cmd | read-decode | unreadable | unreadable | invalid-encoding | null | not emitted |
| cmd-utf16le-odd-length | negative/cmd-utf16le-odd-length.cmd | read-decode | unreadable | unreadable | invalid-encoding | null | not emitted |
| cmd-utf16le-unpaired-surrogate | negative/cmd-utf16le-unpaired-surrogate.cmd | read-decode | unreadable | unreadable | invalid-encoding | null | not emitted |
| cmd-utf16be-bom | negative/cmd-utf16be-bom.cmd | read-decode | unreadable | unreadable | unsupported-encoding | null | not emitted |
| cmd-utf16le-no-bom | negative/cmd-utf16le-no-bom.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-one-argument-space | negative/cmd-one-argument-space.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-three-argument-spaces | negative/cmd-three-argument-spaces.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-tab-indent | negative/cmd-tab-indent.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-nbsp-indent | negative/cmd-nbsp-indent.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-trailing-space | negative/cmd-trailing-space.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-extra-leading-blank | negative/cmd-extra-leading-blank.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-extra-final-blank | negative/cmd-extra-final-blank.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-extra-comment | negative/cmd-extra-comment.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-extra-command | negative/cmd-extra-command.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-execution-marker | negative/cmd-execution-marker.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-changed-runtime | negative/cmd-changed-runtime.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-changed-keyword-case | negative/cmd-changed-keyword-case.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-extra-interpreter-flag | negative/cmd-extra-interpreter-flag.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-missing-structural-line | negative/cmd-missing-structural-line.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-literal-wrapper-appended | negative/cmd-literal-wrapper-appended.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-empty-target | negative/cmd-empty-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-leading-separator | negative/cmd-leading-separator.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-repeated-separator | negative/cmd-repeated-separator.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-trailing-separator | negative/cmd-trailing-separator.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-final-dot | negative/cmd-final-dot.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-final-dotdot | negative/cmd-final-dotdot.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-drive-path | negative/cmd-drive-path.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-unc-path | negative/cmd-unc-path.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-device-namespace | negative/cmd-device-namespace.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-reserved-con | negative/cmd-reserved-con.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-reserved-nul | negative/cmd-reserved-nul.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-reserved-com9 | negative/cmd-reserved-com9.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-reserved-lpt1 | negative/cmd-reserved-lpt1.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-leading-segment-space | negative/cmd-leading-segment-space.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-trailing-segment-space | negative/cmd-trailing-segment-space.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-trailing-segment-dot | negative/cmd-trailing-segment-dot.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-unicode-target | negative/cmd-unicode-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-parentheses-target | negative/cmd-parentheses-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-apostrophe-target | negative/cmd-apostrophe-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-percent-expansion | negative/cmd-percent-expansion.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-delayed-expansion | negative/cmd-delayed-expansion.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-dollar-expansion | negative/cmd-dollar-expansion.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-backtick-target | negative/cmd-backtick-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-caret-target | negative/cmd-caret-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-ampersand-target | negative/cmd-ampersand-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-pipe-target | negative/cmd-pipe-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-redirect-target | negative/cmd-redirect-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-wildcard-target | negative/cmd-wildcard-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-tab-target | negative/cmd-tab-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-nul-target | negative/cmd-nul-target.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| cmd-quote-target | negative/cmd-quote-target.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-mixed-target-separators | negative/cmd-mixed-target-separators.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-golden-copy | positive/ps1-golden-copy.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-alternate-newline | positive/ps1-alternate-newline.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-utf8-bom | positive/ps1-utf8-bom.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-utf16le-bom | positive/ps1-utf16le-bom.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-different-target | positive/ps1-different-target.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-scoped-package | positive/ps1-scoped-package.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-internal-space | positive/ps1-internal-space.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-dot-bin | positive/ps1-dot-bin.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-parent-segment | positive/ps1-parent-segment.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-dot-segment | positive/ps1-dot-segment.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-allowed-symbols | positive/ps1-allowed-symbols.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-extensionless-target | positive/ps1-extensionless-target.ps1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-uppercase-extension | positive/ps1-uppercase-extension.PS1 | parser | recognized | present | null | npm-cmd-shim-9.0.2-node-ps1 | script |
| ps1-mixed-newline | negative/ps1-mixed-newline.ps1 | parser | unsupported | unsupported | unsupported-line-endings | null | not emitted |
| ps1-lone-cr | negative/ps1-lone-cr.ps1 | parser | unsupported | unsupported | unsupported-line-endings | null | not emitted |
| ps1-missing-final-newline | negative/ps1-missing-final-newline.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-double-bom | negative/ps1-double-bom.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-embedded-bom | negative/ps1-embedded-bom.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-invalid-utf8 | negative/ps1-invalid-utf8.ps1 | read-decode | unreadable | unreadable | invalid-encoding | null | not emitted |
| ps1-utf16le-odd-length | negative/ps1-utf16le-odd-length.ps1 | read-decode | unreadable | unreadable | invalid-encoding | null | not emitted |
| ps1-utf16le-unpaired-surrogate | negative/ps1-utf16le-unpaired-surrogate.ps1 | read-decode | unreadable | unreadable | invalid-encoding | null | not emitted |
| ps1-utf16be-bom | negative/ps1-utf16be-bom.ps1 | read-decode | unreadable | unreadable | unsupported-encoding | null | not emitted |
| ps1-utf16le-no-bom | negative/ps1-utf16le-no-bom.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-one-argument-space | negative/ps1-one-argument-space.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-three-argument-spaces | negative/ps1-three-argument-spaces.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-tab-indent | negative/ps1-tab-indent.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-nbsp-indent | negative/ps1-nbsp-indent.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-trailing-space | negative/ps1-trailing-space.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-extra-leading-blank | negative/ps1-extra-leading-blank.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-extra-final-blank | negative/ps1-extra-final-blank.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-extra-comment | negative/ps1-extra-comment.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-extra-command | negative/ps1-extra-command.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-execution-marker | negative/ps1-execution-marker.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-changed-runtime | negative/ps1-changed-runtime.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-changed-keyword-case | negative/ps1-changed-keyword-case.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-extra-interpreter-flag | negative/ps1-extra-interpreter-flag.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-missing-structural-line | negative/ps1-missing-structural-line.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-literal-wrapper-appended | negative/ps1-literal-wrapper-appended.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-empty-target | negative/ps1-empty-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-leading-separator | negative/ps1-leading-separator.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-repeated-separator | negative/ps1-repeated-separator.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-trailing-separator | negative/ps1-trailing-separator.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-final-dot | negative/ps1-final-dot.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-final-dotdot | negative/ps1-final-dotdot.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-drive-path | negative/ps1-drive-path.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-unc-path | negative/ps1-unc-path.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-device-namespace | negative/ps1-device-namespace.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-reserved-con | negative/ps1-reserved-con.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-reserved-nul | negative/ps1-reserved-nul.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-reserved-com9 | negative/ps1-reserved-com9.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-reserved-lpt1 | negative/ps1-reserved-lpt1.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-leading-segment-space | negative/ps1-leading-segment-space.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-trailing-segment-space | negative/ps1-trailing-segment-space.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-trailing-segment-dot | negative/ps1-trailing-segment-dot.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-unicode-target | negative/ps1-unicode-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-parentheses-target | negative/ps1-parentheses-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-apostrophe-target | negative/ps1-apostrophe-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-percent-expansion | negative/ps1-percent-expansion.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-delayed-expansion | negative/ps1-delayed-expansion.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-dollar-expansion | negative/ps1-dollar-expansion.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-backtick-target | negative/ps1-backtick-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-caret-target | negative/ps1-caret-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-ampersand-target | negative/ps1-ampersand-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-pipe-target | negative/ps1-pipe-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-redirect-target | negative/ps1-redirect-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-wildcard-target | negative/ps1-wildcard-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-tab-target | negative/ps1-tab-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-nul-target | negative/ps1-nul-target.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-quote-target | negative/ps1-quote-target.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-mixed-target-separators | negative/ps1-mixed-target-separators.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-one-target-different | negative/ps1-one-target-different.ps1 | parser | unsupported | unsupported | inconsistent-targets | null | not emitted |
| ps1-one-target-case-different | negative/ps1-one-target-case-different.ps1 | parser | unsupported | unsupported | inconsistent-targets | null | not emitted |
| ps1-one-target-dot-different | negative/ps1-one-target-dot-different.ps1 | parser | unsupported | unsupported | inconsistent-targets | null | not emitted |
| ps1-invalid-before-inconsistent | negative/ps1-invalid-before-inconsistent.ps1 | parser | unsupported | unsupported | invalid-target | null | not emitted |
| ps1-extra-semicolon | negative/ps1-extra-semicolon.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-backtick-continuation | negative/ps1-backtick-continuation.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-quote-style | negative/ps1-quote-style.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| ps1-removed-builtin-comment | negative/ps1-removed-builtin-comment.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-old-snapshot-pathext | negative/cmd-old-snapshot-pathext.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-changed-label | negative/cmd-changed-label.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-extra-assignment | negative/cmd-extra-assignment.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-wrong-type | negative/cmd-wrong-type.txt | parser | unsupported | unsupported | unsupported-file-type | null | not emitted |
| ps1-wrong-type | negative/ps1-wrong-type.txt | parser | unsupported | unsupported | unsupported-file-type | null | not emitted |
| cmd-extensionless-file | negative/cmd-extensionless-file | parser | unsupported | unsupported | unsupported-file-type | null | not emitted |
| npm-cmd-renamed-bat | negative/npm-cmd-renamed-bat.bat | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-call-basic | positive/literal-call-basic.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-direct-basic | positive/literal-direct-basic.cmd | parser | recognized | present | null | batch-literal-direct | launcher |
| literal-call-header | positive/literal-call-header.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-direct-header | positive/literal-direct-header.cmd | parser | recognized | present | null | batch-literal-direct | launcher |
| literal-call-case-insensitive | positive/literal-call-case-insensitive.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-blank-lines | positive/literal-blank-lines.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-bat-uppercase-extension | positive/literal-bat-uppercase-extension.BAT | parser | recognized | present | null | batch-literal-call | launcher |
| literal-direct-com | positive/literal-direct-com.cmd | parser | recognized | present | null | batch-literal-direct | launcher |
| literal-call-bat-target | positive/literal-call-bat-target.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-call-space-parent | positive/literal-call-space-parent.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-crlf | positive/literal-crlf.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-utf8-bom | positive/literal-utf8-bom.cmd | parser | recognized | present | null | batch-literal-call | launcher |
| literal-utf16le-bom | positive/literal-utf16le-bom.cmd | parser | recognized | present | null | batch-literal-direct | launcher |
| literal-leading-indent | negative/literal-leading-indent.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-trailing-space | negative/literal-trailing-space.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-whitespace-blank-line | negative/literal-whitespace-blank-line.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-tab-blank-line | negative/literal-tab-blank-line.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-at-call | negative/literal-at-call.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-call-label | negative/literal-call-label.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-rem-comment | negative/literal-rem-comment.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-colon-comment | negative/literal-colon-comment.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-two-invocations | negative/literal-two-invocations.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-extra-argument | negative/literal-extra-argument.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-second-header | negative/literal-second-header.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-header-after | negative/literal-header-after.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-extra-call-space | negative/literal-extra-call-space.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-extra-forward-space | negative/literal-extra-forward-space.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-uppercase-dp0 | negative/literal-uppercase-dp0.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-missing-final-newline | negative/literal-missing-final-newline.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-echo-before | negative/literal-echo-before.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-change-directory | negative/literal-change-directory.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-redirection | negative/literal-redirection.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-pipe | negative/literal-pipe.cmd | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| literal-target-js-extension | negative/literal-target-js-extension.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| literal-leading-target-separator | negative/literal-leading-target-separator.cmd | parser | unsupported | unsupported | invalid-target | null | not emitted |
| literal-ps1-no-content-sniff | negative/literal-ps1-no-content-sniff.ps1 | parser | unsupported | unsupported | template-mismatch | null | not emitted |
| cmd-utf32le-bom | negative/cmd-utf32le-bom.cmd | read-decode | unreadable | unreadable | unsupported-encoding | null | not emitted |
| cmd-utf32be-bom | negative/cmd-utf32be-bom.cmd | read-decode | unreadable | unreadable | unsupported-encoding | null | not emitted |
| ps1-utf32le-bom | negative/ps1-utf32le-bom.ps1 | read-decode | unreadable | unreadable | unsupported-encoding | null | not emitted |
| ps1-utf32be-bom | negative/ps1-utf32be-bom.ps1 | read-decode | unreadable | unreadable | unsupported-encoding | null | not emitted |
