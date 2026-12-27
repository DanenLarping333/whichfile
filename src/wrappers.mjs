// Pure wrapper decoding and template grammar matching for whichfile (output contract v2).
// No filesystem, process, environment, or shell access is permitted in this module.
//
// Pinned npm shim templates are derived from npm/cmd-shim v9.0.2
// (commit 7667c245e7d9259b5f88b77fb71b497ffcc26976), ISC License,
// Copyright (c) npm, Inc. and Contributors. See ../THIRD_PARTY_NOTICES.md; fixture copy: test/fixtures/LICENSE.

export const TEMPLATE_IDS = Object.freeze({
  NPM_CMD: "npm-cmd-shim-9.0.2-node-cmd",
  NPM_PS1: "npm-cmd-shim-9.0.2-node-ps1",
  BATCH_CALL: "batch-literal-call",
  BATCH_DIRECT: "batch-literal-direct",
});

const SUPPORTED_EXTENSIONS = new Set([".cmd", ".bat", ".ps1"]);
const RESERVED_WINDOWS_DEVICE_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const ALLOWED_SEGMENT_CHARS_RE = /^[A-Za-z0-9_.\-@+ ]+$/;
const LITERAL_TARGET_EXT_RE = /^.+\.(?:cmd|bat|exe|com)$/i;

const GOLDEN_SLOT_CMD = "node_modules\\example\\bin\\cli.js";
export const PINNED_NPM_CMD_TEMPLATE = [
  "@ECHO off",
  "GOTO start",
  ":find_dp0",
  "SET dp0=%~dp0",
  "EXIT /b",
  ":start",
  "SETLOCAL",
  "CALL :find_dp0",
  "",
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ") ELSE (",
  '  SET "_prog=node"',
  ")",
  "",
  `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & "%_prog%"  "%dp0%\\${GOLDEN_SLOT_CMD}" %*`,
  "",
].join("\n");

const GOLDEN_SLOT_PS1 = "node_modules/example/bin/cli.js";
export const PINNED_NPM_PS1_TEMPLATE = [
  "#!/usr/bin/env pwsh",
  "$basedir=Split-Path $MyInvocation.MyCommand.Definition -Parent",
  "",
  '$exe=""',
  'if ($PSVersionTable.PSVersion -lt "6.0" -or $IsWindows) {',
  "  # Fix case when both the Windows and Linux builds of Node",
  "  # are installed in the same directory",
  '  $exe=".exe"',
  "}",
  "$ret=0",
  'if (Test-Path "$basedir/node$exe") {',
  "  # Support pipeline input",
  "  if ($MyInvocation.ExpectingInput) {",
  `    $input | & "$basedir/node$exe"  "$basedir/${GOLDEN_SLOT_PS1}" $args`,
  "  } else {",
  `    & "$basedir/node$exe"  "$basedir/${GOLDEN_SLOT_PS1}" $args`,
  "  }",
  "  $ret=$LASTEXITCODE",
  "} else {",
  "  # Support pipeline input",
  "  if ($MyInvocation.ExpectingInput) {",
  `    $input | & "node$exe"  "$basedir/${GOLDEN_SLOT_PS1}" $args`,
  "  } else {",
  `    & "node$exe"  "$basedir/${GOLDEN_SLOT_PS1}" $args`,
  "  }",
  "  $ret=$LASTEXITCODE",
  "}",
  "exit $ret",
  "",
].join("\n");

const [CMD_PREFIX, CMD_SUFFIX] = PINNED_NPM_CMD_TEMPLATE.split(GOLDEN_SLOT_CMD);
const PS1_FIXED_PARTS = Object.freeze(PINNED_NPM_PS1_TEMPLATE.split(GOLDEN_SLOT_PS1));

const UTF8_FATAL_DECODER = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true,
});

export function normalizeDispatchExtension(extensionOrFilename) {
  if (typeof extensionOrFilename !== "string" || extensionOrFilename.length === 0) {
    return "";
  }
  if (extensionOrFilename.startsWith(".")) {
    if (extensionOrFilename.indexOf(".", 1) !== -1) {
      const lastDot = extensionOrFilename.lastIndexOf(".");
      return extensionOrFilename.slice(lastDot).toLowerCase();
    }
    return extensionOrFilename.toLowerCase();
  }
  const slashIdx = Math.max(
    extensionOrFilename.lastIndexOf("\\"),
    extensionOrFilename.lastIndexOf("/")
  );
  const base = slashIdx >= 0 ? extensionOrFilename.slice(slashIdx + 1) : extensionOrFilename;
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0) {
    return "";
  }
  return base.slice(dotIdx).toLowerCase();
}

export function isSupportedWrapperExtension(dispatchExtension) {
  return SUPPORTED_EXTENSIONS.has(
    typeof dispatchExtension === "string" ? dispatchExtension.toLowerCase() : ""
  );
}

export function decodeWrapperBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError("Expected Uint8Array for wrapper bytes");
  }

  // Check 4-byte UTF-32 BOMs first so FF FE 00 00 is never misread as UTF-16LE.
  if (bytes.length >= 4) {
    if (
      bytes[0] === 0xff &&
      bytes[1] === 0xfe &&
      bytes[2] === 0x00 &&
      bytes[3] === 0x00
    ) {
      return {
        ok: false,
        stage: "read-decode",
        status: "unreadable",
        reasonCode: "unsupported-encoding",
        encoding: "utf-32le-bom",
      };
    }
    if (
      bytes[0] === 0x00 &&
      bytes[1] === 0x00 &&
      bytes[2] === 0xfe &&
      bytes[3] === 0xff
    ) {
      return {
        ok: false,
        stage: "read-decode",
        status: "unreadable",
        reasonCode: "unsupported-encoding",
        encoding: "utf-32be-bom",
      };
    }
  }

  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      ok: false,
      stage: "read-decode",
      status: "unreadable",
      reasonCode: "unsupported-encoding",
      encoding: "utf-16be-bom",
    };
  }

  // UTF-16LE BOM (consume at most one leading BOM)
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const payload = bytes.subarray(2);
    if (payload.length % 2 !== 0) {
      return {
        ok: false,
        stage: "read-decode",
        status: "unreadable",
        reasonCode: "invalid-encoding",
        encoding: "utf-16le-bom",
      };
    }

    const chunks = [];
    let current = "";
    for (let i = 0; i < payload.length; i += 2) {
      const unit = payload[i] | (payload[i + 1] << 8);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        if (i + 2 >= payload.length) {
          return {
            ok: false,
            stage: "read-decode",
            status: "unreadable",
            reasonCode: "invalid-encoding",
            encoding: "utf-16le-bom",
          };
        }
        const low = payload[i + 2] | (payload[i + 3] << 8);
        if (low < 0xdc00 || low > 0xdfff) {
          return {
            ok: false,
            stage: "read-decode",
            status: "unreadable",
            reasonCode: "invalid-encoding",
            encoding: "utf-16le-bom",
          };
        }
        current += String.fromCharCode(unit, low);
        i += 2;
      } else if (unit >= 0xdc00 && unit <= 0xdfff) {
        return {
          ok: false,
          stage: "read-decode",
          status: "unreadable",
          reasonCode: "invalid-encoding",
          encoding: "utf-16le-bom",
        };
      } else {
        current += String.fromCharCode(unit);
      }

      if (current.length >= 4096) {
        chunks.push(current);
        current = "";
      }
    }
    if (current.length > 0) {
      chunks.push(current);
    }

    return {
      ok: true,
      text: chunks.join(""),
      encoding: "utf-16le-bom",
    };
  }

  // UTF-8 with at most one leading BOM stripped
  const hasUtf8Bom =
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf;
  const payload = hasUtf8Bom ? bytes.subarray(3) : bytes;

  try {
    const text = UTF8_FATAL_DECODER.decode(payload);
    return {
      ok: true,
      text,
      encoding: hasUtf8Bom ? "utf-8-bom" : "utf-8",
    };
  } catch {
    return {
      ok: false,
      stage: "read-decode",
      status: "unreadable",
      reasonCode: "invalid-encoding",
      encoding: hasUtf8Bom ? "utf-8-bom" : "utf-8",
    };
  }
}

export function normalizeWrapperNewlines(text) {
  let hasCRLF = false;
  let hasBareLF = false;
  let hasLoneCR = false;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0x0d) {
      if (text.charCodeAt(i + 1) === 0x0a) {
        hasCRLF = true;
        i += 1;
      } else {
        hasLoneCR = true;
      }
    } else if (code === 0x0a) {
      hasBareLF = true;
    }
  }

  if (hasLoneCR || (hasCRLF && hasBareLF)) {
    return {
      ok: false,
      reasonCode: "unsupported-line-endings",
    };
  }

  return {
    ok: true,
    text: hasCRLF ? text.replace(/\r\n/g, "\n") : text,
    lineEnding: hasCRLF ? "crlf" : hasBareLF ? "lf" : "none",
  };
}

export function isValidRelativeTarget(raw, separator) {
  if (typeof raw !== "string" || raw.length === 0) {
    return false;
  }
  const oppositeSeparator = separator === "\\" ? "/" : "\\";
  if (raw.includes(oppositeSeparator)) {
    return false;
  }
  if (raw.startsWith(separator) || raw.endsWith(separator)) {
    return false;
  }

  const segments = raw.split(separator);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (seg.length === 0) {
      return false;
    }
    if (seg === "." || seg === "..") {
      if (i === segments.length - 1) {
        return false;
      }
      continue;
    }
    if (!ALLOWED_SEGMENT_CHARS_RE.test(seg)) {
      return false;
    }
    if (seg.startsWith(" ") || seg.endsWith(" ") || seg.endsWith(".")) {
      return false;
    }
    const dotIdx = seg.indexOf(".");
    const stem = dotIdx === -1 ? seg : seg.slice(0, dotIdx);
    if (RESERVED_WINDOWS_DEVICE_RE.test(stem)) {
      return false;
    }
  }

  return true;
}

function matchNpmCmdNormalized(normalizedText) {
  if (!normalizedText.startsWith(CMD_PREFIX)) {
    return { matched: false, reasonCode: "template-mismatch" };
  }
  // Do not recover past an interior quote: stop at the very next quote delimiter.
  const closingQuoteIdx = normalizedText.indexOf('"', CMD_PREFIX.length);
  if (closingQuoteIdx === -1) {
    return { matched: false, reasonCode: "template-mismatch" };
  }
  const slot = normalizedText.slice(CMD_PREFIX.length, closingQuoteIdx);
  if (slot.includes("\n") || slot.includes("\r")) {
    return { matched: false, reasonCode: "template-mismatch" };
  }
  // CMD_SUFFIX begins with the closing quote `" %*\n`.
  if (normalizedText.slice(closingQuoteIdx) !== CMD_SUFFIX) {
    return { matched: false, reasonCode: "template-mismatch" };
  }
  if (!isValidRelativeTarget(slot, "\\")) {
    return { matched: false, reasonCode: "invalid-target" };
  }

  return {
    matched: true,
    templateId: TEMPLATE_IDS.NPM_CMD,
    kind: "npm-shim",
    targetReference: {
      role: "script",
      rawReference: slot,
    },
    runtimeReferences: [
      { kind: "relative-file", reference: "node.exe" },
      { kind: "bare-command", reference: "node" },
    ],
  };
}

function matchNpmPs1Normalized(normalizedText) {
  if (!normalizedText.startsWith(PS1_FIXED_PARTS[0])) {
    return { matched: false, reasonCode: "template-mismatch" };
  }

  let cursor = PS1_FIXED_PARTS[0].length;
  const slots = [];

  for (let i = 1; i < PS1_FIXED_PARTS.length; i += 1) {
    const fixedAfterSlot = PS1_FIXED_PARTS[i]; // Begins with closing `"`
    const closingQuoteIdx = normalizedText.indexOf('"', cursor);
    if (closingQuoteIdx === -1) {
      return { matched: false, reasonCode: "template-mismatch" };
    }
    const slot = normalizedText.slice(cursor, closingQuoteIdx);
    if (slot.includes("\n") || slot.includes("\r")) {
      return { matched: false, reasonCode: "template-mismatch" };
    }
    if (!normalizedText.startsWith(fixedAfterSlot, closingQuoteIdx)) {
      return { matched: false, reasonCode: "template-mismatch" };
    }
    slots.push(slot);
    cursor = closingQuoteIdx + fixedAfterSlot.length;
  }

  if (cursor !== normalizedText.length) {
    return { matched: false, reasonCode: "template-mismatch" };
  }

  for (const slot of slots) {
    if (!isValidRelativeTarget(slot, "/")) {
      return { matched: false, reasonCode: "invalid-target" };
    }
  }

  const first = slots[0];
  for (let i = 1; i < slots.length; i += 1) {
    if (slots[i] !== first) {
      return { matched: false, reasonCode: "inconsistent-targets" };
    }
  }

  return {
    matched: true,
    templateId: TEMPLATE_IDS.NPM_PS1,
    kind: "npm-shim",
    targetReference: {
      role: "script",
      rawReference: first,
    },
    runtimeReferences: [
      { kind: "relative-file", reference: "node.exe" },
      { kind: "bare-command", reference: "node.exe" },
    ],
  };
}

function matchBatchLiteralNormalized(normalizedText) {
  if (!normalizedText.endsWith("\n")) {
    return { matched: false, reasonCode: "template-mismatch" };
  }

  const lines = normalizedText.slice(0, -1).split("\n");
  const nonEmptyLines = [];
  for (const line of lines) {
    if (line !== "") {
      nonEmptyLines.push(line);
    }
  }

  if (nonEmptyLines.length === 0 || nonEmptyLines.length > 2) {
    return { matched: false, reasonCode: "template-mismatch" };
  }

  let invocationLine;
  if (nonEmptyLines.length === 2) {
    if (nonEmptyLines[0].toLowerCase() !== "@echo off") {
      return { matched: false, reasonCode: "template-mismatch" };
    }
    invocationLine = nonEmptyLines[1];
  } else {
    invocationLine = nonEmptyLines[0];
  }

  let templateId = null;
  let slot = null;

  const callMatch = invocationLine.match(/^[Cc][Aa][Ll][Ll] "%~dp0([^"\r\n]*)" %\*$/);
  if (callMatch) {
    templateId = TEMPLATE_IDS.BATCH_CALL;
    slot = callMatch[1];
  } else {
    const directMatch = invocationLine.match(/^@"%~dp0([^"\r\n]*)" %\*$/);
    if (directMatch) {
      templateId = TEMPLATE_IDS.BATCH_DIRECT;
      slot = directMatch[1];
    } else {
      return { matched: false, reasonCode: "template-mismatch" };
    }
  }

  if (!isValidRelativeTarget(slot, "\\")) {
    return { matched: false, reasonCode: "invalid-target" };
  }

  const lastSep = slot.lastIndexOf("\\");
  const finalSegment = lastSep === -1 ? slot : slot.slice(lastSep + 1);
  if (!LITERAL_TARGET_EXT_RE.test(finalSegment)) {
    return { matched: false, reasonCode: "invalid-target" };
  }

  return {
    matched: true,
    templateId,
    kind: "batch-wrapper",
    targetReference: {
      role: "launcher",
      rawReference: slot,
    },
    runtimeReferences: [],
  };
}

const REJECTION_PRIORITY = Object.freeze({
  "invalid-target": 3,
  "inconsistent-targets": 2,
  "template-mismatch": 1,
});

export function parseDecodedWrapperText(decodedText, dispatchExtension) {
  const ext = typeof dispatchExtension === "string" ? dispatchExtension.toLowerCase() : "";
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    return {
      stage: "parser",
      status: "unsupported",
      reasonCode: "unsupported-file-type",
      templateId: null,
      kind: "unknown",
      targetReference: null,
      runtimeReferences: null,
      grammarMatchAttempted: false,
    };
  }

  const newlineResult = normalizeWrapperNewlines(decodedText);
  if (!newlineResult.ok) {
    return {
      stage: "parser",
      status: "unsupported",
      reasonCode: newlineResult.reasonCode,
      templateId: null,
      kind: "unknown",
      targetReference: null,
      runtimeReferences: null,
      grammarMatchAttempted: true,
    };
  }

  const norm = newlineResult.text;

  if (ext === ".ps1") {
    const res = matchNpmPs1Normalized(norm);
    if (res.matched) {
      return {
        stage: "parser",
        status: "recognized",
        reasonCode: null,
        templateId: res.templateId,
        kind: res.kind,
        targetReference: res.targetReference,
        runtimeReferences: res.runtimeReferences,
        grammarMatchAttempted: true,
      };
    }
    return {
      stage: "parser",
      status: "unsupported",
      reasonCode: res.reasonCode,
      templateId: null,
      kind: "unknown",
      targetReference: null,
      runtimeReferences: null,
      grammarMatchAttempted: true,
    };
  }

  if (ext === ".bat") {
    const res = matchBatchLiteralNormalized(norm);
    if (res.matched) {
      return {
        stage: "parser",
        status: "recognized",
        reasonCode: null,
        templateId: res.templateId,
        kind: res.kind,
        targetReference: res.targetReference,
        runtimeReferences: res.runtimeReferences,
        grammarMatchAttempted: true,
      };
    }
    return {
      stage: "parser",
      status: "unsupported",
      reasonCode: res.reasonCode,
      templateId: null,
      kind: "unknown",
      targetReference: null,
      runtimeReferences: null,
      grammarMatchAttempted: true,
    };
  }

  // ext === ".cmd": evaluate pinned npm template first, then literal batch grammar.
  const npmRes = matchNpmCmdNormalized(norm);
  if (npmRes.matched) {
    return {
      stage: "parser",
      status: "recognized",
      reasonCode: null,
      templateId: npmRes.templateId,
      kind: npmRes.kind,
      targetReference: npmRes.targetReference,
      runtimeReferences: npmRes.runtimeReferences,
      grammarMatchAttempted: true,
    };
  }

  const litRes = matchBatchLiteralNormalized(norm);
  if (litRes.matched) {
    return {
      stage: "parser",
      status: "recognized",
      reasonCode: null,
      templateId: litRes.templateId,
      kind: litRes.kind,
      targetReference: litRes.targetReference,
      runtimeReferences: litRes.runtimeReferences,
      grammarMatchAttempted: true,
    };
  }

  const chosenReason =
    REJECTION_PRIORITY[npmRes.reasonCode] >= REJECTION_PRIORITY[litRes.reasonCode]
      ? npmRes.reasonCode
      : litRes.reasonCode;

  return {
    stage: "parser",
    status: "unsupported",
    reasonCode: chosenReason,
    templateId: null,
    kind: "unknown",
    targetReference: null,
    runtimeReferences: null,
    grammarMatchAttempted: true,
  };
}

export function parseWrapperBytes(bytes, dispatchExtension) {
  const ext = typeof dispatchExtension === "string" ? dispatchExtension.toLowerCase() : "";
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    return {
      stage: "parser",
      status: "unsupported",
      reasonCode: "unsupported-file-type",
      templateId: null,
      kind: "unknown",
      targetReference: null,
      runtimeReferences: null,
      decodeAttempted: false,
      grammarMatchAttempted: false,
    };
  }

  const decoded = decodeWrapperBytes(bytes);
  if (!decoded.ok) {
    return {
      stage: "read-decode",
      status: "unreadable",
      reasonCode: decoded.reasonCode,
      templateId: null,
      kind: "unknown",
      targetReference: null,
      runtimeReferences: null,
      decodeAttempted: true,
      grammarMatchAttempted: false,
    };
  }

  const parsed = parseDecodedWrapperText(decoded.text, ext);
  return {
    ...parsed,
    decodeAttempted: true,
  };
}

export function projectWrapperOutcomeToNode(outcome) {
  if (outcome.status === "recognized") {
    return {
      node: {
        role: "launcher",
        kind: outcome.kind,
        status: "present",
        templateId: outcome.templateId,
        reasonCode: null,
      },
      coverage: null,
    };
  }
  return {
    node: {
      role: "launcher",
      kind: "unknown",
      status: outcome.status,
      templateId: null,
      reasonCode: outcome.reasonCode,
    },
    coverage: {
      complete: false,
      reasons: [outcome.reasonCode],
    },
  };
}


// Diagnostic only. Matching these structural hints never recognizes a template
// or supplies a target, runtime, template ID, or new Contract v2 reason code.
export function describeDynamicNpmLauncher(bytes, dispatchExtension) {
  if (dispatchExtension !== ".cmd" && dispatchExtension !== ".ps1") return null;
  const decoded = decodeWrapperBytes(bytes);
  if (!decoded.ok) return null;
  const normalized = normalizeWrapperNewlines(decoded.text);
  if (!normalized.ok) return null;
  const text = normalized.text;
  if (dispatchExtension === ".cmd") {
    const prefix = /^SET "NPM_PREFIX_JS=[^\r\n"]*[\\/]npm-prefix\.js"$/im;
    const lookup = /^FOR \/F "delims=" %%F IN \('CALL "%NODE_EXE%" "%NPM_PREFIX_JS%"'\) DO \($/im;
    const dispatch = /^"%NODE_EXE%" "%(?:NPM|NPX)_CLI_JS%" %\*$/im;
    if (!prefix.test(text) || !lookup.test(text) || !dispatch.test(text)) return null;
  } else {
    const prefix = /^\$NPM_PREFIX_JS="[^\r\n"]*[\\/]npm-prefix\.js"$/im;
    const lookup = /^\$NPM_PREFIX=\(& \$NODE_EXE \$NPM_PREFIX_JS\)$/im;
    const dispatch = /^(?:[ \t]*\$input\s*\|\s*|[ \t]*)& \$NODE_EXE \$(?:NPM|NPX)_CLI_JS \$args$/im;
    if (!prefix.test(text) || !lookup.test(text) || !dispatch.test(text)) return null;
  }
  return "Matches dynamic npm/npx launcher pattern (npm-prefix.js runtime prefix lookup). Static inspection does not run this lookup, so the selected script and runtime are not inferred.";
}
