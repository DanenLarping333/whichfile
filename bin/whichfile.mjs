#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { analyzeQuery, buildFatalReport } from "../src/inspect.mjs";
import { formatJsonReport, formatTextReport } from "../src/report.mjs";

export const VERSION = "0.1.0";

const HELP_TEXT = `Usage:
  whichfile <name> [--json]
  whichfile --file <path> [--json]
  whichfile --json -- <name>
  whichfile --json --file -- <path>
  whichfile --help
  whichfile --version

Inspect Windows command launchers and trace supported wrappers without running them.

Modes:
  <name>          Discover launcher candidates across PATH directories
  --file <path>   Inspect a single launcher path directly

Options:
  --              End option parsing (use --file -- <path> for leading-dash paths)
  --json          Emit a single Contract v2 JSON report object on stdout
  --help          Show this help text and exit 0
  --version       Show version and exit 0

Exit codes:
  0  Complete within static scope, no missing or non-file required targets
  1  Complete within static scope, no candidates found or required target missing/unusable
  2  Partial coverage (unsupported wrapper, unreadable entry, cycle, or operational limit)
  3  Invalid CLI arguments, unsupported platform, or internal failure
`;

export function parseCliArguments(argv) {
  let jsonMode = false;
  let helpFlag = false;
  let versionFlag = false;
  let fileFlagCount = 0;
  let fileValue = null;
  const positionals = [];
  const unknownFlags = [];
  let afterDoubleDash = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (afterDoubleDash) {
      positionals.push(arg);
    } else if (arg === "--") {
      afterDoubleDash = true;
    } else if (arg === "--json") {
      jsonMode = true;
    } else if (arg === "--help") {
      helpFlag = true;
    } else if (arg === "--version") {
      versionFlag = true;
    } else if (arg === "--file") {
      fileFlagCount += 1;
      if (argv[i + 1] === "--") {
        afterDoubleDash = true;
        i += 1;
        if (i + 1 < argv.length) {
          fileValue = argv[i + 1];
          i += 1;
        }
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("-")) {
        fileValue = argv[i + 1];
        i += 1;
      }
    } else if (arg.startsWith("-")) {
      unknownFlags.push(arg);
    } else {
      positionals.push(arg);
    }
  }

  if (unknownFlags.length > 0) {
    if (fileFlagCount === 1 && fileValue === null) {
      return {
        kind: "fatal",
        jsonMode,
        reasonCode: "invalid-arguments",
        message: "--file requires a file path; use '--file -- <path>' for paths starting with '-'.",
      };
    }
    return {
      kind: "fatal",
      jsonMode,
      reasonCode: "invalid-arguments",
      message: "Unrecognized CLI option. Run 'whichfile --help' for usage.",
    };
  }

  if (helpFlag || versionFlag) {
    if (
      (helpFlag && versionFlag) ||
      jsonMode ||
      fileFlagCount > 0 ||
      positionals.length > 0 ||
      afterDoubleDash
    ) {
      return {
        kind: "fatal",
        jsonMode,
        reasonCode: "invalid-arguments",
        message: "--help and --version cannot be combined with query arguments or --json.",
      };
    }
    return {
      kind: helpFlag ? "help" : "version",
      jsonMode: false,
    };
  }

  if (fileFlagCount > 1) {
    return {
      kind: "fatal",
      jsonMode,
      reasonCode: "invalid-arguments",
      message: "Specify --file at most once.",
    };
  }

  if (fileFlagCount === 1) {
    if (positionals.length > 0) {
      return {
        kind: "fatal",
        jsonMode,
        reasonCode: "invalid-arguments",
        message: "Cannot combine --file <path> with a positional command name.",
      };
    }
    if (fileValue === null || fileValue.length === 0 || fileValue.includes("\0")) {
      return {
        kind: "fatal",
        jsonMode,
        reasonCode: "invalid-arguments",
        message: "--file requires a non-empty file path.",
      };
    }
    return {
      kind: "query",
      jsonMode,
      query: {
        mode: "file",
        value: fileValue,
      },
    };
  }

  if (positionals.length === 0) {
    return {
      kind: "fatal",
      jsonMode,
      reasonCode: "invalid-arguments",
      message: "Missing command name or --file <path>. Run 'whichfile --help' for usage.",
    };
  }

  if (positionals.length > 1) {
    return {
      kind: "fatal",
      jsonMode,
      reasonCode: "invalid-arguments",
      message: "Specify only one command name per invocation.",
    };
  }

  const name = positionals[0];
  if (name.includes("\\") || name.includes("/")) {
    return {
      kind: "fatal",
      jsonMode,
      reasonCode: "invalid-arguments",
      message:
        "Command name must not contain path separators; use --file <path> to inspect a specific file.",
    };
  }

  if (
    name.length === 0 ||
    name === "." ||
    name === ".." ||
    name.includes(":") ||
    name.includes("\0")
  ) {
    return {
      kind: "fatal",
      jsonMode,
      reasonCode: "invalid-arguments",
      message: "Command name must be a valid single basename.",
    };
  }

  return {
    kind: "query",
    jsonMode,
    query: {
      mode: "name",
      value: name,
    },
  };
}

export function runCli({
  argv = process.argv.slice(2),
  platform = process.platform,
  cwdFn = () => process.cwd(),
  env = process.env,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const parsed = parseCliArguments(argv);

  if (parsed.kind === "help") {
    stdout.write(HELP_TEXT);
    return 0;
  }

  if (parsed.kind === "version") {
    stdout.write(`${VERSION}\n`);
    return 0;
  }

  let workingDirectory = null;
  try {
    workingDirectory = cwdFn();
  } catch {
    workingDirectory = null;
  }

  if (parsed.kind === "fatal") {
    const fatalReport = buildFatalReport({
      reasonCode: parsed.reasonCode,
      stage: "arguments",
      message: parsed.message,
      query: null,
    });
    if (parsed.jsonMode) {
      stdout.write(formatJsonReport(fatalReport));
    } else {
      stderr.write(formatTextReport(fatalReport));
    }
    return 3;
  }

  const queryWithCwd = {
    mode: parsed.query.mode,
    value: parsed.query.value,
    workingDirectory,
  };

  if (platform !== "win32") {
    const platReport = buildFatalReport({
      reasonCode: "unsupported-platform",
      stage: "platform",
      message: "whichfile currently targets Windows (win32) only.",
      query: queryWithCwd,
    });
    if (parsed.jsonMode) {
      stdout.write(formatJsonReport(platReport));
    } else {
      stderr.write(formatTextReport(platReport));
    }
    return 3;
  }

  if (!workingDirectory) {
    const cwdReport = buildFatalReport({
      reasonCode: "internal-error",
      stage: "internal",
      message: "Could not determine the current working directory.",
      query: null,
    });
    if (parsed.jsonMode) {
      stdout.write(formatJsonReport(cwdReport));
    } else {
      stderr.write(formatTextReport(cwdReport));
    }
    return 3;
  }

  try {
    const report = analyzeQuery({
      query: parsed.query,
      workingDirectory,
      env,
    });

    if (parsed.jsonMode) {
      stdout.write(formatJsonReport(report));
    } else if (report.fatalError) {
      stderr.write(formatTextReport(report));
    } else {
      stdout.write(formatTextReport(report));
    }
    return report.exitCode;
  } catch {
    const internalReport = buildFatalReport({
      reasonCode: "internal-error",
      stage: "internal",
      message: "Internal failure during launcher inspection.",
      query: queryWithCwd,
    });
    if (parsed.jsonMode) {
      stdout.write(formatJsonReport(internalReport));
    } else {
      stderr.write(formatTextReport(internalReport));
    }
    return 3;
  }
}

function isSameExecutablePath(a, b) {
  let ra;
  let rb;
  try {
    ra = fs.realpathSync(a);
  } catch {
    ra = path.resolve(a);
  }
  try {
    rb = fs.realpathSync(b);
  } catch {
    rb = path.resolve(b);
  }
  return process.platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

// Reliable direct-execution guard across symlinks, junctions, Windows drive paths, and POSIX paths
if (
  process.argv[1] &&
  isSameExecutablePath(process.argv[1], fileURLToPath(import.meta.url))
) {
  let streamFailed = false;
  const onStreamError = () => {
    streamFailed = true;
    process.exitCode = 3;
  };
  process.stdout.on("error", onStreamError);
  process.stderr.on("error", onStreamError);
  try {
    const code = runCli();
    if (!streamFailed) {
      process.exitCode = code;
    }
  } catch {
    process.exitCode = 3;
  }
}
