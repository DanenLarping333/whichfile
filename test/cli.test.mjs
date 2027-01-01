import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { parseCliArguments, runCli } from "../bin/whichfile.mjs";
import { analyzeQuery, buildFatalReport } from "../src/inspect.mjs";
import { formatJsonReport, formatTextReport } from "../src/report.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "whichfile.mjs");
const FIXTURES_DIR = path.join(TEST_DIR, "fixtures");
const GOLDEN_CMD_BYTES = fs.readFileSync(path.join(FIXTURES_DIR, "example.cmd"));
const GOLDEN_PS1_BYTES = fs.readFileSync(path.join(FIXTURES_DIR, "example.ps1"));

const CLOSED_REASON_CODES = new Set([
  "invalid-arguments",
  "unsupported-platform",
  "internal-error",
  "no-candidates",
  "launcher-missing",
  "target-missing",
  "not-a-file",
  "path-not-found",
  "discovery-incomplete",
  "access-denied",
  "read-failed",
  "invalid-encoding",
  "unsupported-encoding",
  "unsupported-file-type",
  "unsupported-line-endings",
  "template-mismatch",
  "invalid-target",
  "inconsistent-targets",
  "runtime-unresolved",
  "runtime-external",
  "path-list-empty",
  "path-entry-ignored",
  "pathext-default-used",
  "pathext-entry-ignored",
  "cycle-detected",
  "inspection-limit",
  "filesystem-changed",
  "identity-unresolved",
  "multiple-candidates",
  "multiple-targets",
]);

const CLOSED_TEMPLATE_IDS = new Set([
  "npm-cmd-shim-9.0.2-node-cmd",
  "npm-cmd-shim-9.0.2-node-ps1",
  "batch-literal-call",
  "batch-literal-direct",
]);

export function assertValidContractV2Report(report) {
  assert.deepEqual(
    Object.keys(report).sort(),
    [
      "candidates",
      "coverage",
      "exitCode",
      "fatalError",
      "findings",
      "nodes",
      "query",
      "schemaVersion",
      "targetGroups",
    ]
  );
  assert.equal(report.schemaVersion, 2);
  assert.ok([0, 1, 2, 3].includes(report.exitCode));

  // Coverage invariant
  assert.equal(typeof report.coverage.complete, "boolean");
  assert.equal(report.coverage.complete, report.coverage.reasons.length === 0);
  const sortedCov = [...report.coverage.reasons].sort();
  assert.deepEqual(report.coverage.reasons, sortedCov);
  assert.equal(new Set(report.coverage.reasons).size, report.coverage.reasons.length);
  for (const r of report.coverage.reasons) {
    assert.ok(CLOSED_REASON_CODES.has(r), `unknown coverage reasonCode: ${r}`);
  }

  if (report.fatalError !== null) {
    assert.equal(report.exitCode, 3);
    assert.equal(report.nodes.length, 0);
    assert.equal(report.candidates.length, 0);
    assert.equal(report.targetGroups.length, 0);
    assert.equal(report.findings.length, 0);
    assert.equal(report.coverage.complete, false);
    assert.equal(report.coverage.reasons.length, 1);
    assert.ok(
      ["invalid-arguments", "unsupported-platform", "internal-error"].includes(
        report.fatalError.reasonCode
      )
    );
    return;
  }

  assert.ok(report.query !== null);
  assert.ok(["name", "file"].includes(report.query.mode));
  assert.equal(typeof report.query.value, "string");
  assert.ok(report.query.value.length > 0);
  assert.equal(typeof report.query.workingDirectory, "string");

  const nodeMap = new Map();
  for (const n of report.nodes) {
    assert.match(n.id, /^n[1-9][0-9]*$/);
    assert.ok(!nodeMap.has(n.id), `duplicate node id ${n.id}`);
    nodeMap.set(n.id, n);
    assert.deepEqual(
      Object.keys(n).sort(),
      [
        "dispatchExtension",
        "id",
        "invocationPath",
        "kind",
        "path",
        "realPath",
        "reasonCode",
        "role",
        "status",
        "targetNodeId",
        "templateId",
      ]
    );
    assert.ok(["launcher", "script", "runtime"].includes(n.role));
    assert.ok(
      [
        "native",
        "npm-shim",
        "batch-wrapper",
        "symlink",
        "script",
        "runtime",
        "unknown",
      ].includes(n.kind)
    );
    assert.ok(
      [
        "present",
        "missing",
        "not-a-file",
        "unreadable",
        "unsupported",
        "cycle",
        "limited",
      ].includes(n.status)
    );

    if (n.role === "launcher") {
      assert.equal(typeof n.invocationPath, "string");
      assert.equal(typeof n.dispatchExtension, "string");
    } else {
      assert.equal(n.invocationPath, null);
      assert.equal(n.dispatchExtension, null);
    }

    if (n.status === "present") assert.equal(n.reasonCode, null);
    if (n.status === "missing") assert.equal(n.reasonCode, "path-not-found");
    if (n.status === "not-a-file") assert.equal(n.reasonCode, "not-a-file");
    if (n.status === "cycle") assert.equal(n.reasonCode, "cycle-detected");
    if (n.status === "limited") assert.equal(n.reasonCode, "inspection-limit");
    if (n.reasonCode !== null) assert.ok(CLOSED_REASON_CODES.has(n.reasonCode));
    if (n.templateId !== null) assert.ok(CLOSED_TEMPLATE_IDS.has(n.templateId));
  }

  for (const n of report.nodes) {
    if (n.targetNodeId !== null) {
      assert.ok(nodeMap.has(n.targetNodeId), `dangling targetNodeId ${n.targetNodeId}`);
    }
  }

  const candMap = new Map();
  for (const c of report.candidates) {
    assert.match(c.id, /^c[1-9][0-9]*$/);
    assert.ok(!candMap.has(c.id));
    candMap.set(c.id, c);
    assert.ok(c.origins.length >= 1);
    assert.ok(c.traceNodeIds.length >= 1);
    for (const nid of c.traceNodeIds) {
      assert.ok(nodeMap.has(nid), `unknown traceNodeId ${nid}`);
    }
    assert.ok(
      [
        "resolved",
        "missing",
        "unusable",
        "unresolved",
        "unreadable",
        "cycle",
        "limited",
      ].includes(c.traceStatus)
    );
    assert.ok(
      ["present", "missing", "unusable", "unknown", "not-applicable"].includes(
        c.scriptTarget.status
      )
    );
    assert.ok(
      ["present", "external", "unusable", "unresolved", "not-applicable"].includes(
        c.runtime.status
      )
    );
  }

  const groupMap = new Map();
  for (const g of report.targetGroups) {
    assert.match(g.id, /^g[1-9][0-9]*$/);
    assert.ok(!groupMap.has(g.id));
    groupMap.set(g.id, g);
    assert.ok(nodeMap.has(g.targetNodeId));
    assert.ok(g.candidateIds.length >= 1);
    for (const cid of g.candidateIds) {
      assert.equal(candMap.get(cid).targetGroupId, g.id);
    }
  }

  for (const f of report.findings) {
    assert.match(f.id, /^f[1-9][0-9]*$/);
    assert.ok(CLOSED_REASON_CODES.has(f.reasonCode));
    assert.ok(["info", "error", "incomplete"].includes(f.level));
    assert.ok(
      ["discovery", "read-decode", "parser", "inspect", "runtime", "grouping"].includes(
        f.stage
      )
    );
    for (const cid of f.candidateIds) assert.ok(candMap.has(cid));
    for (const nid of f.nodeIds) assert.ok(nodeMap.has(nid));
  }
}

function createCliVirtualFs({ dirs = {}, entries = {} }) {
  const discoveryFs = {
    probeDirectory(dirPath) {
      const st = Object.prototype.hasOwnProperty.call(dirs, dirPath)
        ? dirs[dirPath]
        : "directory";
      if (st === "directory") return { status: "directory", identityKey: dirPath, entries: null };
      if (st === "ENOENT") return { status: "missing", identityKey: null, entries: null };
      if (st === "ENOTDIR") return { status: "not-directory", identityKey: null, entries: null };
      if (st === "EACCES" || st === "EPERM") return { status: "access-denied", identityKey: null, entries: null };
      return { status: "read-failed", identityKey: null, entries: null };
    },
    probeCandidateInDirectory(dirRecord, fileName) {
      const exactPath = path.win32.join(dirRecord.path, fileName);
      let matchedPath = Object.prototype.hasOwnProperty.call(entries, exactPath)
        ? exactPath
        : null;
      if (!matchedPath) {
        const lower = exactPath.toLowerCase();
        for (const k of Object.keys(entries)) {
          if (k.toLowerCase() === lower) {
            matchedPath = k;
            break;
          }
        }
      }
      if (!matchedPath) return { exists: false };
      const item = entries[matchedPath];
      if (!item || item.kind === "directory" || item.error === "ENOENT") {
        return { exists: false };
      }
      return { exists: true, candidatePath: matchedPath };
    },
  };

  const inspectionFs = {
    lstat(targetPath) {
      const item = entries[targetPath];
      if (!item || item.error === "ENOENT") return { ok: false, reasonCode: "path-not-found" };
      if (item.error === "ENOTDIR") return { ok: false, reasonCode: "not-a-file" };
      if (item.error === "EACCES" || item.error === "EPERM") return { ok: false, reasonCode: "access-denied" };
      if (item.error === "ELOOP") return { ok: false, reasonCode: "cycle-detected" };
      const bytes = item.bytes ? Buffer.from(item.bytes) : Buffer.alloc(0);
      return {
        ok: true,
        kind: item.kind || "file",
        size: bytes.length,
        dev: item.dev ?? 1n,
        ino: item.ino ?? 0n,
        mtimeNs: 1000n,
      };
    },
    readlink(linkPath) {
      const item = entries[linkPath];
      if (!item || item.kind !== "symlink") return { ok: false, reasonCode: "read-failed" };
      return { ok: true, target: item.target };
    },
    realpath(targetPath) {
      const item = entries[targetPath];
      if (!item) return { ok: false, reasonCode: "path-not-found" };
      if (item.realpathError) return { ok: false, reasonCode: item.realpathError };
      return { ok: true, realPath: item.realPath === undefined ? targetPath : item.realPath };
    },
    readBoundedFile(filePath, maxFileBytes, remainingTotalBytes) {
      const item = entries[filePath];
      if (!item) return { ok: false, reasonCode: "filesystem-changed", bytesConsumed: 0 };
      const buf = Buffer.from(item.bytes || "");
      if (buf.length > maxFileBytes || buf.length > remainingTotalBytes) {
        return {
          ok: false,
          reasonCode: "inspection-limit",
          bytesConsumed: Math.min(buf.length, Math.max(0, remainingTotalBytes)),
        };
      }
      return { ok: true, bytes: buf, bytesConsumed: buf.length };
    },
  };

  return { discoveryFs, inspectionFs };
}

test("portable Contract v2 validation of all 17 scenarios in Section 7.9 exit-code decision table", () => {
  const cwd = "C:\\work";
  const parentShimBytes = Buffer.from(
    GOLDEN_CMD_BYTES.toString("utf8").replace(
      "node_modules\\example\\bin\\cli.js",
      "..\\shared\\cli.js"
    ),
    "utf8"
  );

  const vfs = createCliVirtualFs({
    dirs: {
      "C:\\work\\stale-nonexistent": "ENOENT",
    },
    entries: {
      "C:\\work\\native.exe": { kind: "file", bytes: "MZ", ino: 1n },
      "C:\\work\\d2\\node_modules\\example\\bin\\cli.js": { kind: "file", bytes: "//ok\n", ino: 201n },
      "C:\\work\\d2\\node.exe": { kind: "file", bytes: "MZ", ino: 202n },
      "C:\\work\\d2\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 203n },
      "C:\\work\\d2\\example.ps1": { kind: "file", bytes: GOLDEN_PS1_BYTES, ino: 204n },

      "C:\\work\\d3\\node_modules\\example\\bin\\cli.js": { kind: "file", bytes: "//other\n", ino: 301n },
      "C:\\work\\d3\\node.exe": { kind: "file", bytes: "MZ", ino: 302n },
      "C:\\work\\d3\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 303n },

      "C:\\work\\d4\\shared\\cli.js": { kind: "file", bytes: "//shared\n", ino: 401n },
      "C:\\work\\d4\\a\\node.exe": { kind: "file", bytes: "MZ1", ino: 402n },
      "C:\\work\\d4\\b\\node.exe": { kind: "file", bytes: "MZ2", ino: 403n },
      "C:\\work\\d4\\a\\sharedtool.cmd": { kind: "file", bytes: parentShimBytes, ino: 404n },
      "C:\\work\\d4\\b\\sharedtool.cmd": { kind: "file", bytes: parentShimBytes, ino: 405n },

      "C:\\work\\d7\\node.exe": { kind: "file", bytes: "MZ", ino: 701n },
      "C:\\work\\d7\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 702n },

      "C:\\work\\d8\\node_modules\\example\\bin\\cli.js": { kind: "directory" },
      "C:\\work\\d8\\node.exe": { kind: "file", bytes: "MZ", ino: 801n },
      "C:\\work\\d8\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 802n },

      "C:\\work\\d9\\node_modules\\example\\bin\\cli.js": { kind: "file", bytes: "//ok\n", ino: 901n },
      "C:\\work\\d9\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 902n },

      "C:\\work\\d10\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 1001n },

      "C:\\work\\bad.cmd": { kind: "file", bytes: "@echo off\r\necho custom\r\n", ino: 1401n },
      "C:\\work\\loop.cmd": { kind: "file", bytes: 'call "%~dp0loop.cmd" %*\r\n', ino: 1601n },
    },
  });

  // 1. Native file available -> complete, 0
  const r1 = analyzeQuery({ query: { mode: "file", value: "C:\\work\\native.exe" }, workingDirectory: cwd, ...vfs });
  assertValidContractV2Report(r1);
  assert.equal(r1.coverage.complete, true);
  assert.equal(r1.exitCode, 0);

  // 2. Two npm launchers (.cmd + .ps1) to same script, local runtime present -> complete, 0
  const r2 = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: cwd,
    env: { PATH: "C:\\work\\d2", PATHEXT: ".CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r2);
  assert.equal(r2.coverage.complete, true);
  assert.equal(r2.exitCode, 0);
  assert.equal(r2.targetGroups.length, 1);

  // 3. Two distinct script targets, local runtime present -> complete, 0 (multiple-targets info)
  const r3 = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: cwd,
    env: { PATH: "C:\\work\\d2;C:\\work\\d3", PATHEXT: ".CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r3);
  assert.equal(r3.coverage.complete, true);
  assert.equal(r3.exitCode, 0);
  assert.equal(r3.targetGroups.length, 2);
  assert.ok(r3.findings.some((f) => f.reasonCode === "multiple-targets" && f.level === "info"));

  // 4. Same script target via parent traversal (`..\shared\cli.js`), two distinct local runtimes -> complete, 0
  const r4 = analyzeQuery({
    query: { mode: "name", value: "sharedtool" },
    workingDirectory: cwd,
    env: { PATH: "C:\\work\\d4\\a;C:\\work\\d4\\b", PATHEXT: ".CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r4);
  assert.equal(r4.coverage.complete, true);
  assert.equal(r4.exitCode, 0);
  assert.equal(r4.targetGroups.length, 1);

  // 5. Name not found after complete discovery -> complete, 1
  const r5 = analyzeQuery({
    query: { mode: "name", value: "nonexistentcmd" },
    workingDirectory: cwd,
    env: { PATH: "C:\\work\\d2", PATHEXT: ".EXE;.CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r5);
  assert.equal(r5.coverage.complete, true);
  assert.equal(r5.exitCode, 1);

  // 6. Explicit --file missing -> complete, 1
  const r6 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\absent.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r6);
  assert.equal(r6.coverage.complete, true);
  assert.equal(r6.exitCode, 1);

  // 7. Script target missing, local runtime present -> complete, 1
  const r7 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\d7\\example.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r7);
  assert.equal(r7.coverage.complete, true);
  assert.equal(r7.exitCode, 1);

  // 8. Script target is a directory, local runtime present -> complete, 1
  const r8 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\d8\\example.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r8);
  assert.equal(r8.coverage.complete, true);
  assert.equal(r8.exitCode, 1);

  // 9. Option A: script present, local node.exe absent, bare fallback external -> complete, 0
  const r9 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\d9\\example.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r9);
  assert.equal(r9.coverage.complete, true);
  assert.equal(r9.exitCode, 0);
  assert.equal(r9.candidates[0].runtime.status, "external");

  // 10. Option A: script missing, local node.exe absent, bare fallback external -> complete, 1
  const r10 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\d10\\example.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r10);
  assert.equal(r10.coverage.complete, true);
  assert.equal(r10.exitCode, 1);

  // 11. Target missing together with genuine discovery gap (%UNEXPANDED% in PATH) -> partial, 2
  const r11 = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: cwd,
    env: { PATH: "%UNEXPANDED%\\bin;C:\\work\\d10", PATHEXT: ".CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r11);
  assert.equal(r11.coverage.complete, false);
  assert.equal(r11.exitCode, 2);
  assert.ok(r11.findings.some((f) => f.reasonCode === "target-missing" && f.level === "error"));

  // 12. PATH trailing empty + stale directory, healthy candidate -> complete, 0
  const r12 = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: cwd,
    env: { PATH: "C:\\work\\stale-nonexistent;C:\\work\\d9;", PATHEXT: ".CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r12);
  assert.equal(r12.coverage.complete, true);
  assert.equal(r12.exitCode, 0);

  // 13. PATHEXT unset/empty using product default, healthy candidate -> complete, 0
  const r13 = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: cwd,
    env: { PATH: "C:\\work\\d9", PATHEXT: "" },
    ...vfs,
  });
  assertValidContractV2Report(r13);
  assert.equal(r13.coverage.complete, true);
  assert.equal(r13.exitCode, 0);

  // 14. Wrapper rejected by grammar -> partial, 2
  const r14 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\bad.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r14);
  assert.equal(r14.coverage.complete, false);
  assert.equal(r14.exitCode, 2);

  // 15. Ambiguous PATH entry even when healthy candidate exists -> partial, 2
  const r15 = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: cwd,
    env: { PATH: '"C:\\unbalanced;C:\\work\\d9', PATHEXT: ".CMD" },
    ...vfs,
  });
  assertValidContractV2Report(r15);
  assert.equal(r15.coverage.complete, false);
  assert.equal(r15.exitCode, 2);

  // 16. Cycle / budget limit -> partial, 2
  const r16 = analyzeQuery({
    query: { mode: "file", value: "C:\\work\\loop.cmd" },
    workingDirectory: cwd,
    ...vfs,
  });
  assertValidContractV2Report(r16);
  assert.equal(r16.coverage.complete, false);
  assert.equal(r16.exitCode, 2);

  // 17. FatalError -> fatal, 3
  const r17 = buildFatalReport({
    reasonCode: "invalid-arguments",
    stage: "arguments",
    message: "Bad CLI input.",
    query: null,
  });
  assertValidContractV2Report(r17);
  assert.equal(r17.exitCode, 3);
});

test("escapes control characters, ANSI sequences, and Unicode bidi overrides in text and JSON output", () => {
  const dangerous = "C:\\evil\\\u001b[31mred\u001b[0m\\\u202egnp.exe";
  const fatal = buildFatalReport({
    reasonCode: "unsupported-platform",
    stage: "platform",
    message: `Rejected on host (${dangerous})`,
    query: {
      mode: "file",
      value: dangerous,
      workingDirectory: "C:\\work",
    },
  });

  const textOut = formatTextReport(fatal);
  assert.ok(!textOut.includes("\u001b"), "ANSI ESC must be escaped in plain text");
  assert.ok(!textOut.includes("\u202e"), "Bidi override must be escaped in plain text");
  assert.match(textOut, /\\x1b/);
  assert.match(textOut, /\\u202e/);

  const jsonOut = formatJsonReport(fatal);
  assert.ok(jsonOut.endsWith("\n"));
  assert.equal(jsonOut.trim().split("\n").length, 1, "JSON output must be single-line object + LF");
  assert.ok(!jsonOut.includes("\u001b"), "Raw ESC must not appear in serialized JSON");
  assert.ok(!jsonOut.includes("\u202e"), "Raw bidi override must not appear in serialized JSON");
  assert.match(jsonOut, /\\u202e/);

  // JSON round-trips back to exact original strings
  const parsed = JSON.parse(jsonOut);
  assert.equal(parsed.query.value, dangerous);
});

test("portable CLI process execution: flags, argument errors, POSIX path rejection, and non-win32 unsupported-platform", () => {
  // 1. --help and --version work cross-platform
  const helpRun = spawnSync(process.execPath, [CLI_PATH, "--help"], { encoding: "utf8" });
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /Usage:/);

  const verRun = spawnSync(process.execPath, [CLI_PATH, "--version"], { encoding: "utf8" });
  assert.equal(verRun.status, 0);
  assert.equal(verRun.stdout.trim(), "0.1.0");

  // 2. --help combined with --json -> exit 3 with clean fatal JSON envelope on stdout
  const ambigRun = spawnSync(process.execPath, [CLI_PATH, "--help", "--json"], {
    encoding: "utf8",
  });
  assert.equal(ambigRun.status, 3);
  assert.equal(ambigRun.stderr, "");
  const ambigObj = JSON.parse(ambigRun.stdout);
  assertValidContractV2Report(ambigObj);
  assert.equal(ambigObj.fatalError.reasonCode, "invalid-arguments");

  // 3. Name containing path separator -> exit 3 suggesting --file, without echoing raw argv
  const sepRun = spawnSync(
    process.execPath,
    [CLI_PATH, "secret_folder\\mytool.cmd", "--json"],
    { encoding: "utf8" }
  );
  assert.equal(sepRun.status, 3);
  const sepObj = JSON.parse(sepRun.stdout);
  assertValidContractV2Report(sepObj);
  assert.match(sepObj.fatalError.message, /--file/);
  assert.ok(
    !sepObj.fatalError.message.includes("secret_folder"),
    "Fatal argument message must not echo raw argv"
  );

  // 4. Non-Windows platform simulation via runCli unit harness -> exit 3 unsupported-platform
  let outBuf = "";
  const simCode = runCli({
    argv: ["tool", "--json"],
    platform: "linux",
    cwdFn: () => "/tmp",
    stdout: { write: (s) => { outBuf += s; } },
    stderr: { write: () => {} },
  });
  assert.equal(simCode, 3);
  const simObj = JSON.parse(outBuf);
  assertValidContractV2Report(simObj);
  assert.equal(simObj.fatalError.reasonCode, "unsupported-platform");

  // 5. On non-Windows hosts (e.g. Ubuntu CI), verify live spawned CLI process exits 3 with unsupported-platform
  if (process.platform !== "win32") {
    const posixRun = spawnSync(process.execPath, [CLI_PATH, "tool", "--json"], {
      encoding: "utf8",
    });
    assert.equal(posixRun.status, 3);
    const posixObj = JSON.parse(posixRun.stdout);
    assertValidContractV2Report(posixObj);
    assert.equal(posixObj.fatalError.reasonCode, "unsupported-platform");
  }
});

test(
  "Windows CLI disk execution: clean JSON stdout and marker-fixture non-execution",
  { skip: process.platform !== "win32" ? "Windows CLI disk execution requires win32 host" : false },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-cli-"));
    try {
      const markerCmdFixture = path.join(
        FIXTURES_DIR,
        "variants",
        "negative",
        "cmd-execution-marker.cmd"
      );
      const markerPs1Fixture = path.join(
        FIXTURES_DIR,
        "variants",
        "negative",
        "ps1-execution-marker.ps1"
      );

      for (const fixtureFile of [markerCmdFixture, markerPs1Fixture]) {
        const res = spawnSync(
          process.execPath,
          [CLI_PATH, "--file", fixtureFile, "--json"],
          { cwd: tmp, encoding: "utf8" }
        );
        assert.equal(res.status, 2);
        assert.equal(res.stderr, "");
        const parsed = JSON.parse(res.stdout);
        assertValidContractV2Report(parsed);
        assert.equal(parsed.candidates[0].traceStatus, "unresolved");
        assert.equal(
          fs.existsSync(path.join(tmp, "WHICHFILE_FIXTURE_EXECUTED")),
          false,
          "Marker file must never be created when inspecting hostile wrapper fixture"
        );
      }

      // Healthy shim via CLI -> exit 0 (Option A external runtime)
      const healthyDir = path.join(tmp, "healthy");
      fs.mkdirSync(path.join(healthyDir, "node_modules", "example", "bin"), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(healthyDir, "node_modules", "example", "bin", "cli.js"),
        "//ok\n"
      );
      fs.writeFileSync(path.join(healthyDir, "example.cmd"), GOLDEN_CMD_BYTES);

      const okRun = spawnSync(process.execPath, [CLI_PATH, "example", "--json"], {
        cwd: tmp,
        env: { PATH: healthyDir, PATHEXT: ".EXE;.CMD" },
        encoding: "utf8",
      });
      assert.equal(okRun.status, 0);
      assert.equal(okRun.stderr, "");
      const okObj = JSON.parse(okRun.stdout);
      assertValidContractV2Report(okObj);
      assert.equal(okObj.candidates[0].traceStatus, "resolved");

      // Plain-text report smoke check
      const txtRun = spawnSync(process.execPath, [CLI_PATH, "example"], {
        cwd: tmp,
        env: { PATH: healthyDir, PATHEXT: ".EXE;.CMD" },
        encoding: "utf8",
      });
      assert.equal(txtRun.status, 0);
      assert.match(txtRun.stdout, /Command: example/);
      assert.match(txtRun.stdout, /Trace status: resolved/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);

test("test scripts use an explicit allowlist and never discover fixture JavaScript", () => {
  const command = "node --test test/wrappers.test.mjs test/discover.test.mjs test/inspect.test.mjs test/cli.test.mjs";
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts.test, command);
  const workflow = fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");
  assert.ok(workflow.includes(`run: ${command}`));
});

test("CLI ends option parsing with -- and accepts literal leading-dash file paths", () => {
  assert.deepEqual(parseCliArguments(["--json", "--", "--help"]), {
    kind: "query", jsonMode: true, query: { mode: "name", value: "--help" },
  });
  const literalPath = "-tool name & [literal] %!#++.cmd";
  assert.deepEqual(parseCliArguments(["--json", "--file", "--", literalPath]), {
    kind: "query", jsonMode: true, query: { mode: "file", value: literalPath },
  });
  assert.deepEqual(parseCliArguments(["--", "--json"]), {
    kind: "query", jsonMode: false, query: { mode: "name", value: "--json" },
  });
  for (const argv of [["--file", "--"], ["--json", "--file", "--", literalPath, "extra"], ["--file", "--json"], ["--", "tool", "extra"], ["--help", "--"], ["--version", "--"]]) {
    assert.equal(parseCliArguments(argv).kind, "fatal");
  }
  const leadingDashWithoutSeparator = parseCliArguments(["--file", "--foo.cmd"]);
  assert.equal(leadingDashWithoutSeparator.kind, "fatal");
  assert.match(leadingDashWithoutSeparator.message, /--file -- <path>/);
});

test("CLI drains a large delayed JSON stdout pipe before setting its exit code", () => {
  const launcher = `
    import { pathToFileURL } from 'node:url';
    const cli = process.argv[1];
    process.argv = [process.execPath, cli, '--json', '--file', 'C:\\\\__whichfile_pipe_probe__\\\\' + 'x'.repeat(256 * 1024) + '.cmd'];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = (...args) => { setTimeout(() => write(...args), 20); return true; };
    await import(pathToFileURL(cli).href);
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", launcher, CLI_PATH], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 20000,
  });
  assert.ifError(result.error);
  assert.equal(result.stderr, "");
  assert.ok(Buffer.byteLength(result.stdout) > 256 * 1024);
  assert.ok(result.stdout.endsWith("\n"));
  assert.equal(result.stdout.trimEnd().split("\n").length, 1);
  const report = JSON.parse(result.stdout);
  assertValidContractV2Report(report);
  assert.equal(report.exitCode, result.status);
  assert.ok(report.query.value.endsWith("x".repeat(256 * 1024) + ".cmd"));
});

test("Windows --file preserves spaces and shell metacharacters without executing the launcher", {
  skip: process.platform !== "win32" ? "Windows explicit file paths require win32 host" : false,
}, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-literal-path-"));
  try {
    const name = "-tool name & [literal] %!#++.cmd";
    fs.writeFileSync(path.join(tmp, name), fs.readFileSync(path.join(FIXTURES_DIR, "variants", "negative", "cmd-execution-marker.cmd")));
    for (const args of [["--json", "--file", "--", name], ["--file", path.join(tmp, name), "--json"]]) {
      const result = spawnSync(process.execPath, [CLI_PATH, ...args], { cwd: tmp, encoding: "utf8" });
      assert.equal(result.status, 2);
      assert.equal(result.stderr, "");
      const report = JSON.parse(result.stdout);
      assertValidContractV2Report(report);
      assert.equal(report.query.value, args.includes("--") ? name : path.join(tmp, name));
      assert.equal(report.candidates[0].path, path.join(tmp, name));
      assert.equal(fs.existsSync(path.join(tmp, "WHICHFILE_FIXTURE_EXECUTED")), false);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("text diagnosis counts candidates and script target groups and locates the first broken hop", () => {
  const cwd = "C:\\work";
  const entries = {
    "C:\\work\\one\\tool.cmd": { bytes: GOLDEN_CMD_BYTES, ino: 1n },
    "C:\\work\\one\\tool.ps1": { bytes: GOLDEN_PS1_BYTES, ino: 2n },
    "C:\\work\\one\\node_modules\\example\\bin\\cli.js": { bytes: "// inert\n", ino: 3n },
    "C:\\work\\two\\tool.cmd": { bytes: GOLDEN_CMD_BYTES, ino: 4n },
    "C:\\work\\two\\node_modules\\example\\bin\\cli.js": { bytes: "// inert\n", ino: 5n },
    "C:\\work\\broken.cmd": { bytes: 'call "%~dp0missing.cmd" %*\r\n', ino: 6n },
    "C:\\work\\runtime\\tool.cmd": { bytes: GOLDEN_CMD_BYTES, ino: 7n },
    "C:\\work\\runtime\\node_modules\\example\\bin\\cli.js": { bytes: "// inert\n", ino: 8n },
    "C:\\work\\runtime\\node.exe": { kind: "directory" },
    "C:\\work\\masked\\tool": { bytes: "#!/bin/sh\necho hi\n", ino: 9n },
    "C:\\work\\masked\\tool.cmd": { bytes: GOLDEN_CMD_BYTES, ino: 10n },
  };
  const cases = [
    { query: { mode: "name", value: "tool" }, env: { PATH: "C:\\work\\one", PATHEXT: ".CMD" }, count: /Diagnosis: 2 launcher candidates; 1 distinct script target group\./, broken: /First broken chain: none detected\./, cov: /Coverage: complete \(within static scope\)/, code: 0 },
    { query: { mode: "name", value: "tool" }, env: { PATH: "C:\\work\\one;C:\\work\\two", PATHEXT: ".CMD" }, count: /Diagnosis: 3 launcher candidates; 2 distinct script target groups\./, broken: /First broken chain: none detected\./, cov: /Coverage: complete \(within static scope\)/, code: 0 },
    { query: { mode: "file", value: "broken.cmd" }, count: /Diagnosis: 1 launcher candidate; 0 distinct script target groups\./, broken: /First broken chain: \[c1\] hop 1: C:\\work\\missing\.cmd \(path-not-found\)/, cov: /Coverage: complete \(within static scope\)/, code: 1 },
    { query: { mode: "file", value: "runtime\\tool.cmd" }, count: /Diagnosis: 1 launcher candidate; 1 distinct script target group\./, broken: /First broken chain: \[c1\] runtime: C:\\work\\runtime\\node\.exe \(not-a-file\)/, cov: /Coverage: complete \(within static scope\)/, code: 1 },
    { query: { mode: "name", value: "absent" }, env: { PATH: "C:\\work\\one", PATHEXT: ".CMD" }, count: /Diagnosis: 0 launcher candidates; 0 distinct script target groups\./, broken: /First broken chain: none detected\./, cov: /Coverage: complete \(within static scope\)/, code: 1 },
    { query: { mode: "name", value: "tool" }, env: { PATH: "C:\\work\\masked", PATHEXT: ".CMD" }, count: /Diagnosis: 2 launcher candidates; 0 distinct script target groups\./, broken: /First broken chain: \[c2\] hop 1: C:\\work\\masked\\node_modules\\example\\bin\\cli\.js \(path-not-found\)/, cov: /Coverage: partial \(unsupported-file-type\)/, code: 2 },
  ];
  for (const c of cases) {
    const report = analyzeQuery({ query: c.query, workingDirectory: cwd, env: c.env, ...createCliVirtualFs({ entries }) });
    const jsonBefore = formatJsonReport(report);
    const text = formatTextReport(report);
    assert.match(text, c.count);
    assert.match(text, c.broken);
    assert.match(text, c.cov);
    assert.equal(report.exitCode, c.code);
    assert.equal(formatJsonReport(report), jsonBefore, "Text formatting must not mutate Contract v2 data");
    assertValidContractV2Report(report);
  }
});

test("dynamic npm and npx launchers explain npm-prefix.js lookup without inferring targets", () => {
  for (const command of ["npm", "npx"]) {
    const cliVar = command.toUpperCase() + "_CLI_JS";
    const bytes = Buffer.from([
      "@ECHO OFF",
      'SET "NPM_PREFIX_JS=%~dp0\\node_modules\\npm\\bin\\npm-prefix.js"',
      'FOR /F "delims=" %%F IN (\'CALL "%NODE_EXE%" "%NPM_PREFIX_JS%"\') DO (',
      `  SET "${cliVar}=%%F\\node_modules\\npm\\bin\\${command}-cli.js"`,
      ")",
      `"%NODE_EXE%" "%${cliVar}%" %*`,
      "",
    ].join("\r\n"));
    const launcher = `C:\\work\\${command}.cmd`;
    const report = analyzeQuery({ query: { mode: "file", value: launcher }, workingDirectory: "C:\\work", ...createCliVirtualFs({ entries: { [launcher]: { bytes } } }) });
    assertValidContractV2Report(report);
    assert.equal(report.exitCode, 2);
    assert.deepEqual(report.coverage.reasons, ["template-mismatch"]);
    assert.equal(report.candidates[0].scriptTarget.path, null);
    assert.equal(report.candidates[0].runtime.status, "unresolved");
    assert.equal(report.nodes[0].templateId, null);
    const text = formatTextReport(report);
    assert.match(text, /Matches dynamic npm\/npx launcher pattern/);
    assert.match(text, /npm-prefix\.js runtime prefix lookup/);
    assert.match(text, /selected script and runtime are not inferred/);
    assert.match(text, /Coverage: partial \(template-mismatch\)/);
    assert.match(text, /First broken chain: none detected\./);
  }
  const pathOnly = "C:\\work\\npm.cmd";
  const unrelated = analyzeQuery({ query: { mode: "file", value: pathOnly }, workingDirectory: "C:\\work", ...createCliVirtualFs({ entries: { [pathOnly]: { bytes: "@echo off\r\nREM npm-prefix.js\r\necho custom\r\n" } } }) });
  assert.doesNotMatch(formatTextReport(unrelated), /Matches dynamic npm\/npx launcher pattern/);

  for (const command of ["npm", "npx"]) {
    const cliVar = command.toUpperCase() + "_CLI_JS";
    const ps1Bytes = Buffer.from([
      "#!/usr/bin/env pwsh",
      '$NODE_EXE="$PSScriptRoot/node.exe"',
      '$NPM_PREFIX_JS="$PSScriptRoot/node_modules/npm/bin/npm-prefix.js"',
      `$${cliVar}="$PSScriptRoot/node_modules/npm/bin/${command}-cli.js"`,
      "$NPM_PREFIX=(& $NODE_EXE $NPM_PREFIX_JS)",
      `  & $NODE_EXE $${cliVar} $args`,
      "",
    ].join("\r\n"));
    const launcher = `C:\\work\\${command}.ps1`;
    const report = analyzeQuery({ query: { mode: "file", value: launcher }, workingDirectory: "C:\\work", ...createCliVirtualFs({ entries: { [launcher]: { bytes: ps1Bytes } } }) });
    assertValidContractV2Report(report);
    assert.equal(report.exitCode, 2);
    assert.deepEqual(report.coverage.reasons, ["template-mismatch"]);
    assert.equal(report.candidates[0].scriptTarget.path, null);
    assert.equal(report.candidates[0].runtime.status, "unresolved");
    assert.equal(report.nodes[0].templateId, null);
    const text = formatTextReport(report);
    assert.match(text, /Matches dynamic npm\/npx launcher pattern/);
    assert.match(text, /npm-prefix\.js runtime prefix lookup/);
    assert.match(text, /First broken chain: none detected\./);
  }
  const ps1CommentOnly = "C:\\work\\npm.ps1";
  const unrelatedPs1 = analyzeQuery({ query: { mode: "file", value: ps1CommentOnly }, workingDirectory: "C:\\work", ...createCliVirtualFs({ entries: { [ps1CommentOnly]: { bytes: '# $NPM_PREFIX_JS="$PSScriptRoot/npm-prefix.js"\r\n# $NPM_PREFIX=(& $NODE_EXE $NPM_PREFIX_JS)\r\n# & $NODE_EXE $NPM_CLI_JS $args\r\nWrite-Host "custom"\r\n' } } }) });
  assert.doesNotMatch(formatTextReport(unrelatedPs1), /Matches dynamic npm\/npx launcher pattern/);
});

test("CLI drains a real OS stdout pipe >256 KiB under reader backpressure", async () => {
  const launcher = `
    import { pathToFileURL } from 'node:url';
    const cli = process.argv[1];
    process.argv = [process.execPath, cli, '--json', '--file', 'C:\\\\__whichfile_real_pipe__\\\\' + 'p'.repeat(260 * 1024) + '.cmd'];
    await import(pathToFileURL(cli).href);
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", launcher, CLI_PATH], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pause();
  const stdoutChunks = [];
  const stderrChunks = [];
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk));
  await new Promise((resolve) => setTimeout(resolve, 40));
  child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
  child.stdout.resume();
  const [exitCode, signal] = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, sig) => resolve([code, sig]));
  });
  assert.equal(signal, null);
  assert.equal(Buffer.concat(stderrChunks).toString("utf8"), "");
  const stdout = Buffer.concat(stdoutChunks).toString("utf8");
  assert.ok(Buffer.byteLength(stdout) > 256 * 1024);
  assert.ok(stdout.endsWith("\n"));
  assert.equal(stdout.trimEnd().split("\n").length, 1);
  const report = JSON.parse(stdout);
  assertValidContractV2Report(report);
  assert.equal(report.exitCode, exitCode);
});

test("CLI handles a broken stdout pipe (EPIPE) without raw traceback or exit 1", async () => {
  const launcher = `
    import { pathToFileURL } from 'node:url';
    const cli = process.argv[1];
    process.argv = [process.execPath, cli, '--json', '--file', 'C:\\\\__whichfile_epipe__\\\\' + 'e'.repeat(512 * 1024) + '.cmd'];
    await import(pathToFileURL(cli).href);
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", launcher, CLI_PATH], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stderrChunks = [];
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk));
  child.stdout.destroy();
  const [exitCode, signal] = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, sig) => resolve([code, sig]));
  });
  assert.equal(signal, null);
  const stderr = Buffer.concat(stderrChunks).toString("utf8");
  assert.doesNotMatch(stderr, /Error:\s*EPIPE|Unhandled 'error' event|at\s+Socket\._write|at\s+WriteWrap/i);
  assert.equal(exitCode, 3, `Expected exit 3 on broken stdout pipe, got ${exitCode} (stderr=${stderr})`);
});

test("CLI executes normally when invoked through a symlink or directory junction", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-link-"));
  try {
    const binDir = path.dirname(CLI_PATH);
    const linkDir = path.join(tmp, "linked-bin");
    if (process.platform === "win32") {
      fs.symlinkSync(binDir, linkDir, "junction");
    } else {
      fs.symlinkSync(binDir, linkDir, "dir");
    }
    const viaLink = path.join(linkDir, "whichfile.mjs");
    const res = spawnSync(process.execPath, [viaLink, "--version"], { encoding: "utf8" });
    assert.equal(res.status, 0);
    assert.match(res.stdout, /^\d+\.\d+\.\d+\r?\n$/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("text-mode fatalError returned by analyzeQuery is written to stderr, not stdout", () => {
  const out = [];
  const err = [];
  const code = runCli({
    argv: ["--file", "\\\\?\\C:\\tool.cmd"],
    platform: "win32",
    cwdFn: () => "C:\\work",
    stdout: { write(chunk) { out.push(chunk); } },
    stderr: { write(chunk) { err.push(chunk); } },
  });
  assert.equal(code, 3);
  assert.equal(out.join(""), "");
  assert.match(err.join(""), /invalid-arguments/i);
});
