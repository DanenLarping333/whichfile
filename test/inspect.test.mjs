import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeQuery, createRealInspectionFs } from "../src/inspect.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(TEST_DIR, "fixtures");
const CONTRACT_CASES_PATH = path.join(FIXTURES_DIR, "scenarios", "contract-cases.json");
const SYMLINK_CASES_PATH = path.join(FIXTURES_DIR, "scenarios", "symlink-cases.json");

const GOLDEN_CMD_BYTES = fs.readFileSync(path.join(FIXTURES_DIR, "example.cmd"));
const GOLDEN_PS1_BYTES = fs.readFileSync(path.join(FIXTURES_DIR, "example.ps1"));

function createVirtualFs({ dirs = {}, entries = {} }) {
  const discoveryFs = {
    probeDirectory(dirPath) {
      const st = dirs[dirPath] || "directory";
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
      if (!item || item.error === "ENOENT") {
        return { ok: false, reasonCode: "path-not-found" };
      }
      if (item.error === "ENOTDIR") return { ok: false, reasonCode: "not-a-file" };
      if (item.error === "EACCES" || item.error === "EPERM") {
        return { ok: false, reasonCode: "access-denied" };
      }
      if (item.error === "ELOOP") return { ok: false, reasonCode: "cycle-detected" };
      if (item.error) return { ok: false, reasonCode: "read-failed" };

      const bytes = item.bytes ? Buffer.from(item.bytes) : Buffer.alloc(0);
      return {
        ok: true,
        kind: item.kind || "file",
        size: item.reportedSize ?? bytes.length,
        dev: 1,
        ino: item.ino ?? 0,
        mtimeMs: 1000,
      };
    },
    readlink(linkPath) {
      const item = entries[linkPath];
      if (!item || item.kind !== "symlink") {
        return { ok: false, reasonCode: "read-failed" };
      }
      if (item.readlinkError) {
        return { ok: false, reasonCode: item.readlinkError };
      }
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
      if (item.readError) {
        return { ok: false, reasonCode: item.readError, bytesConsumed: 0 };
      }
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

test("conforms to all 16 authored contract v2 scenarios (Option A, pre-parser defaults, exit precedence)", () => {
  const doc = JSON.parse(fs.readFileSync(CONTRACT_CASES_PATH, "utf8"));
  assert.equal(doc.outputContractVersion, 2);
  assert.equal(doc.cases.length, 16);

  for (const sc of doc.cases) {
    let report;

    if (sc.id === "healthy-script-external-runtime") {
      const vfs = createVirtualFs({
        entries: {
          "C:\\bin\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES },
          "C:\\bin\\node_modules\\example\\bin\\cli.js": { kind: "file", bytes: "// ok\n" },
        },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\example.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "missing-script-external-runtime") {
      const vfs = createVirtualFs({
        entries: {
          "C:\\bin\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES },
        },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\example.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "directory-script-external-runtime") {
      const vfs = createVirtualFs({
        entries: {
          "C:\\bin\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES },
          "C:\\bin\\node_modules\\example\\bin\\cli.js": { kind: "directory" },
        },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\example.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "local-runtime-directory") {
      const vfs = createVirtualFs({
        entries: {
          "C:\\bin\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES },
          "C:\\bin\\node_modules\\example\\bin\\cli.js": { kind: "file", bytes: "// ok\n" },
          "C:\\bin\\node.exe": { kind: "directory" },
        },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\example.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "local-runtime-access-denied") {
      const vfs = createVirtualFs({
        entries: {
          "C:\\bin\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES },
          "C:\\bin\\node_modules\\example\\bin\\cli.js": { kind: "file", bytes: "// ok\n" },
          "C:\\bin\\node.exe": { error: "EACCES" },
        },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\example.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id.startsWith("before-parser-")) {
      const failure = sc.facts.failure;
      let entrySpec;
      if (failure === "invalid-encoding") {
        entrySpec = { kind: "file", bytes: Buffer.from([0x80, 0x81, 0x82]) };
      } else if (failure === "unsupported-encoding") {
        entrySpec = { kind: "file", bytes: Buffer.from([0xff, 0xfe, 0x00, 0x00]) };
      } else if (failure === "access-denied") {
        entrySpec = { error: "EACCES" };
      } else if (failure === "read-failed") {
        entrySpec = { kind: "file", readError: "read-failed" };
      } else if (failure === "cycle-detected") {
        entrySpec = { kind: "symlink", target: "C:\\bin\\example.cmd" };
      } else if (failure === "inspection-limit") {
        entrySpec = { kind: "file", bytes: Buffer.alloc(70000, 0x41) };
      } else if (failure === "filesystem-changed") {
        entrySpec = { kind: "file", readError: "filesystem-changed" };
      }
      const vfs = createVirtualFs({
        entries: { "C:\\bin\\example.cmd": entrySpec },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\example.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "explicit-launcher-missing") {
      const vfs = createVirtualFs({ entries: {} });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\missing.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "literal-next-launcher-missing") {
      const vfs = createVirtualFs({
        entries: {
          "C:\\bin\\outer.cmd": {
            kind: "file",
            bytes: Buffer.from('call "%~dp0tools\\next.cmd" %*\r\n', "utf8"),
          },
        },
      });
      report = analyzeQuery({
        query: { mode: "file", value: "C:\\bin\\outer.cmd" },
        workingDirectory: "C:\\bin",
        ...vfs,
      });
    } else if (sc.id === "empty-path-entry-is-not-partial") {
      const vfs = createVirtualFs({
        dirs: { "C:\\bin": "directory" },
        entries: { "C:\\bin\\tool.EXE": { kind: "file", bytes: "MZ" } },
      });
      report = analyzeQuery({
        query: { mode: "name", value: "tool" },
        workingDirectory: "C:\\bin",
        env: { PATH: "C:\\bin;", PATHEXT: ".EXE;.CMD" },
        ...vfs,
      });
    } else if (sc.id === "missing-target-and-real-discovery-gap") {
      const vfs = createVirtualFs({
        dirs: { "C:\\blocked": "EACCES", "C:\\bin": "directory" },
        entries: { "C:\\bin\\example.CMD": { kind: "file", bytes: GOLDEN_CMD_BYTES } },
      });
      report = analyzeQuery({
        query: { mode: "name", value: "example" },
        workingDirectory: "C:\\bin",
        env: { PATH: "C:\\blocked;C:\\bin", PATHEXT: ".EXE;.CMD" },
        ...vfs,
      });
    }

    assert.ok(report, `${sc.id}: missing report`);
    assert.equal(report.schemaVersion, 2);
    assert.equal(report.exitCode, sc.expected.exitCode, `${sc.id}: exitCode mismatch`);
    assert.deepEqual(
      report.coverage,
      sc.expected.coverage,
      `${sc.id}: coverage mismatch`
    );

    const cand = report.candidates[0];
    if (sc.expected.traceStatus) {
      assert.equal(cand.traceStatus, sc.expected.traceStatus, `${sc.id}: traceStatus mismatch`);
    }
    if (sc.expected.scriptTarget) {
      for (const [k, v] of Object.entries(sc.expected.scriptTarget)) {
        assert.equal(cand.scriptTarget[k], v, `${sc.id}: scriptTarget.${k} mismatch`);
      }
    }
    if (sc.expected.runtime) {
      assert.equal(cand.runtime.status, sc.expected.runtime.status, `${sc.id}: runtime.status`);
      assert.equal(
        cand.runtime.reasonCode,
        sc.expected.runtime.reasonCode,
        `${sc.id}: runtime.reasonCode`
      );
      assert.equal(
        cand.runtime.selectedAlternative,
        sc.expected.runtime.selectedAlternative,
        `${sc.id}: runtime.selectedAlternative`
      );
      if (sc.expected.runtime.alternatives) {
        assert.equal(
          cand.runtime.alternatives.length,
          sc.expected.runtime.alternatives.length,
          `${sc.id}: runtime.alternatives.length`
        );
      }
    }
    if (sc.expected.scriptNode) {
      const sn = report.nodes.find((n) => n.role === "script");
      assert.equal(sn.status, sc.expected.scriptNode.status);
      assert.equal(sn.reasonCode, sc.expected.scriptNode.reasonCode);
    }
    if (sc.expected.missingNode) {
      const mn = report.nodes.find((n) => n.status === "missing");
      assert.equal(mn.reasonCode, "path-not-found", `${sc.id}: missing Node must use path-not-found`);
    }
    if (sc.expected.finding) {
      assert.ok(
        report.findings.some(
          (f) =>
            f.reasonCode === sc.expected.finding.reasonCode &&
            f.level === sc.expected.finding.level
        ),
        `${sc.id}: expected finding ${sc.expected.finding.reasonCode}`
      );
    }
    if (sc.expected.requiredErrorFinding) {
      assert.ok(
        report.findings.some(
          (f) => f.reasonCode === sc.expected.requiredErrorFinding && f.level === "error"
        ),
        `${sc.id}: expected preserved error finding ${sc.expected.requiredErrorFinding}`
      );
    }
  }
});

test("conforms to all 7 authored symlink invocation-context scenarios", () => {
  const doc = JSON.parse(fs.readFileSync(SYMLINK_CASES_PATH, "utf8"));
  assert.equal(doc.outputContractVersion, 2);
  assert.equal(doc.cases.length, 7);

  for (const sc of doc.cases) {
    const contentBytes = fs.readFileSync(
      path.resolve(FIXTURES_DIR, "scenarios", sc.input.contentFixture)
    );

    if (sc.id === "same-storage-different-invocation-bases") {
      const [invA, invB] = sc.input.invocationPaths;
      const vfs = createVirtualFs({
        dirs: { "C:\\a": "directory", "C:\\b": "directory" },
        entries: {
          [invA]: { kind: "symlink", target: sc.input.terminalPath },
          [invB]: { kind: "symlink", target: sc.input.terminalPath },
          [sc.input.terminalPath]: { kind: "file", bytes: contentBytes },
          [sc.expected.scriptTargetPaths[0]]: { kind: "file", bytes: "// a\n" },
          [sc.expected.scriptTargetPaths[1]]: { kind: "file", bytes: "// b\n" },
        },
      });
      const report = analyzeQuery({
        query: { mode: "name", value: "tool" },
        workingDirectory: "C:\\",
        env: { PATH: "C:\\a;C:\\b", PATHEXT: ".CMD" },
        ...vfs,
      });

      assert.equal(report.candidates.length, 2);
      assert.equal(
        report.candidates[0].scriptTarget.path,
        sc.expected.scriptTargetPaths[0]
      );
      assert.equal(
        report.candidates[1].scriptTarget.path,
        sc.expected.scriptTargetPaths[1]
      );

      const shimNodes = report.nodes.filter((n) => n.kind === "npm-shim");
      assert.equal(
        shimNodes.length,
        2,
        "Launcher nodes with different invocationPaths must not merge on storage identity alone"
      );
      continue;
    }

    const vfs = createVirtualFs({
      entries: {
        [sc.input.invocationPath]: {
          kind: "symlink",
          target: sc.input.terminalPath,
        },
        [sc.input.terminalPath]: {
          kind: "file",
          bytes: contentBytes,
        },
      },
    });

    const report = analyzeQuery({
      query: { mode: "file", value: sc.input.invocationPath },
      workingDirectory: "C:\\probe",
      ...vfs,
    });

    const terminalLauncher = report.nodes.find(
      (n) => n.role === "launcher" && n.kind !== "symlink"
    );
    assert.ok(terminalLauncher, `${sc.id}: missing terminal launcher node`);
    assert.equal(
      terminalLauncher.invocationPath,
      sc.input.invocationPath,
      `${sc.id}: invocationPath must be preserved`
    );
    assert.equal(
      terminalLauncher.dispatchExtension,
      sc.expected.dispatchExtension,
      `${sc.id}: dispatchExtension mismatch`
    );

    if (sc.expected.expectedTemplateId) {
      assert.equal(terminalLauncher.templateId, sc.expected.expectedTemplateId);
      assert.equal(
        report.candidates[0].scriptTarget.path,
        sc.expected.scriptTargetPath,
        `${sc.id}: relative scriptTarget must resolve against invocation base directory`
      );
    } else if (sc.expected.reasonCode) {
      assert.equal(terminalLauncher.status, "unsupported");
      assert.equal(terminalLauncher.reasonCode, sc.expected.reasonCode);
    }
  }
});

test("portable virtual-fs enforces 64 KiB file limit, 4 MiB cumulative budget, 16-hop limit, and cycle closure", () => {
  // 1. >64 KiB single wrapper
  const vfsBig = createVirtualFs({
    entries: {
      "C:\\bin\\big.cmd": { kind: "file", bytes: Buffer.alloc(65537, 0x41) },
    },
  });
  const bigReport = analyzeQuery({
    query: { mode: "file", value: "C:\\bin\\big.cmd" },
    workingDirectory: "C:\\bin",
    ...vfsBig,
  });
  assert.equal(bigReport.exitCode, 2);
  assert.equal(bigReport.candidates[0].traceStatus, "limited");
  assert.deepEqual(bigReport.coverage.reasons, ["inspection-limit"]);

  // 2. >4 MiB cumulative read budget across 65 wrappers of 64 KiB each
  const manyDirs = {};
  const manyEntries = {};
  const pathList = [];
  const nearMaxPayload = Buffer.alloc(65536, 0x41);
  for (let i = 0; i < 66; i += 1) {
    const d = `C:\\b${i}`;
    manyDirs[d] = "directory";
    pathList.push(d);
    manyEntries[`${d}\\bulk.CMD`] = { kind: "file", bytes: nearMaxPayload };
  }
  const vfsTotal = createVirtualFs({ dirs: manyDirs, entries: manyEntries });
  const totalReport = analyzeQuery({
    query: { mode: "name", value: "bulk" },
    workingDirectory: "C:\\",
    env: { PATH: pathList.join(";"), PATHEXT: ".CMD" },
    ...vfsTotal,
  });
  assert.equal(totalReport.exitCode, 2);
  assert.ok(totalReport.coverage.reasons.includes("inspection-limit"));

  // 3. 17-hop chain stops at hop 16
  const hopEntries = {};
  for (let i = 0; i <= 17; i += 1) {
    const next = i < 17 ? `h${i + 1}.cmd` : "end.exe";
    hopEntries[`C:\\hops\\h${i}.cmd`] = {
      kind: "file",
      bytes: Buffer.from(`call "%~dp0${next}" %*\r\n`, "utf8"),
    };
  }
  hopEntries["C:\\hops\\end.exe"] = { kind: "file", bytes: "MZ" };
  const hopReport = analyzeQuery({
    query: { mode: "file", value: "C:\\hops\\h0.cmd" },
    workingDirectory: "C:\\hops",
    ...createVirtualFs({ entries: hopEntries }),
  });
  assert.equal(hopReport.exitCode, 2);
  assert.equal(hopReport.candidates[0].traceStatus, "limited");

  // 4. Literal batch cycle closes onto initial node ID
  const cycReport = analyzeQuery({
    query: { mode: "file", value: "C:\\cyc\\a.cmd" },
    workingDirectory: "C:\\cyc",
    ...createVirtualFs({
      entries: {
        "C:\\cyc\\a.cmd": { kind: "file", bytes: Buffer.from('call "%~dp0b.cmd" %*\r\n') },
        "C:\\cyc\\b.cmd": { kind: "file", bytes: Buffer.from('call "%~dp0a.cmd" %*\r\n') },
      },
    }),
  });
  assert.equal(cycReport.exitCode, 2);
  assert.equal(cycReport.candidates[0].traceStatus, "cycle");
  const ids = cycReport.candidates[0].traceNodeIds;
  assert.equal(ids[0], ids[ids.length - 1]);
});

test(
  "enforces bounded reads (64 KiB file, 4 MiB total), 16-hop chain limit, and target grouping on real Windows disposable trees",
  { skip: process.platform !== "win32" ? "Windows disk inspection test requires win32 host" : false },
  () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-insp-"));
  try {
    // 1. Same script target from .cmd + .ps1 produces 1 TargetGroup (no conflict)
    const dirSame = path.join(tmp, "same");
    const targetJs = path.join(dirSame, "node_modules", "example", "bin", "cli.js");
    fs.mkdirSync(path.dirname(targetJs), { recursive: true });
    fs.writeFileSync(targetJs, "//inert\n");
    fs.writeFileSync(path.join(dirSame, "example.cmd"), GOLDEN_CMD_BYTES);
    fs.writeFileSync(path.join(dirSame, "example.ps1"), GOLDEN_PS1_BYTES);

    const sameReport = analyzeQuery({
      query: { mode: "name", value: "example" },
      workingDirectory: tmp,
      env: { PATH: dirSame, PATHEXT: ".CMD" },
    });
    assert.equal(sameReport.exitCode, 0);
    assert.equal(sameReport.coverage.complete, true);
    assert.equal(sameReport.candidates.length, 2);
    assert.equal(sameReport.targetGroups.length, 1);
    assert.equal(sameReport.candidates[0].targetGroupId, "g1");
    assert.equal(sameReport.candidates[1].targetGroupId, "g1");
    assert.equal(
      sameReport.findings.some((f) => f.reasonCode === "multiple-targets"),
      false
    );

    // 2. Oversized >64 KiB wrapper rejected before full read without throwing
    const bigFile = path.join(tmp, "big.cmd");
    fs.writeFileSync(bigFile, Buffer.alloc(65537, 0x41));
    const bigReport = analyzeQuery({
      query: { mode: "file", value: bigFile },
      workingDirectory: tmp,
    });
    assert.equal(bigReport.exitCode, 2);
    assert.equal(bigReport.candidates[0].traceStatus, "limited");
    assert.deepEqual(bigReport.coverage.reasons, ["inspection-limit"]);

    // 3. 17-hop literal batch chain stops at hop 16 with inspection-limit
    const hopDir = path.join(tmp, "hops");
    fs.mkdirSync(hopDir, { recursive: true });
    for (let i = 0; i <= 17; i += 1) {
      const next = i < 17 ? `h${i + 1}.cmd` : "end.exe";
      fs.writeFileSync(
        path.join(hopDir, `h${i}.cmd`),
        `call "%~dp0${next}" %*\r\n`
      );
    }
    fs.writeFileSync(path.join(hopDir, "end.exe"), "MZ");

    const hopReport = analyzeQuery({
      query: { mode: "file", value: path.join(hopDir, "h0.cmd") },
      workingDirectory: tmp,
    });
    assert.equal(hopReport.exitCode, 2);
    assert.equal(hopReport.candidates[0].traceStatus, "limited");
    assert.deepEqual(hopReport.coverage.reasons, ["inspection-limit"]);

    // 4. Literal batch cycle a.cmd -> b.cmd -> a.cmd detected cleanly
    const cycDir = path.join(tmp, "cycle");
    fs.mkdirSync(cycDir, { recursive: true });
    fs.writeFileSync(path.join(cycDir, "a.cmd"), 'call "%~dp0b.cmd" %*\r\n');
    fs.writeFileSync(path.join(cycDir, "b.cmd"), 'call "%~dp0a.cmd" %*\r\n');

    const cycReport = analyzeQuery({
      query: { mode: "file", value: path.join(cycDir, "a.cmd") },
      workingDirectory: tmp,
    });
    assert.equal(cycReport.exitCode, 2);
    assert.equal(cycReport.candidates[0].traceStatus, "cycle");
    assert.deepEqual(cycReport.coverage.reasons, ["cycle-detected"]);
    const traceIds = cycReport.candidates[0].traceNodeIds;
    assert.equal(traceIds[0], traceIds[traceIds.length - 1], "cycle closes onto initial node ID");

    // 5. Windows NTFS directory junction: two separate launcher dirs whose node_modules are junctioned to the same target file -> grouped into 1 TargetGroup!
    if (process.platform === "win32") {
      const dirLeft = path.join(tmp, "left-bin");
      const dirRight = path.join(tmp, "right-bin");
      const sharedPkg = path.join(tmp, "shared-pkg");
      fs.mkdirSync(path.join(sharedPkg, "example", "bin"), { recursive: true });
      fs.writeFileSync(path.join(sharedPkg, "example", "bin", "cli.js"), "//shared\n");
      fs.mkdirSync(dirLeft, { recursive: true });
      fs.mkdirSync(dirRight, { recursive: true });
      fs.writeFileSync(path.join(dirLeft, "example.cmd"), GOLDEN_CMD_BYTES);
      fs.writeFileSync(path.join(dirRight, "example.cmd"), GOLDEN_CMD_BYTES);
      fs.symlinkSync(sharedPkg, path.join(dirLeft, "node_modules"), "junction");
      fs.symlinkSync(sharedPkg, path.join(dirRight, "node_modules"), "junction");

      const sharedGroupReport = analyzeQuery({
        query: { mode: "name", value: "example" },
        workingDirectory: tmp,
        env: { PATH: `${dirLeft};${dirRight}`, PATHEXT: ".CMD" },
      });
      assert.equal(sharedGroupReport.exitCode, 0);
      assert.equal(sharedGroupReport.candidates.length, 2);
      assert.equal(
        sharedGroupReport.targetGroups.length,
        1,
        "Junctioned script targets with identical physical file identity must share one TargetGroup"
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test(
  "regression P1 (Windows NTFS junction): distinct PATH junctions to shared storage retain two candidates and detect missing parent-relative target",
  { skip: process.platform !== "win32" ? "Windows NTFS junction test requires win32 host" : false },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-p1-junc-"));
    try {
      const storageBin = path.join(tmp, "storage", "bin");
      const aRoot = path.join(tmp, "a");
      const bRoot = path.join(tmp, "b");
      const aBin = path.join(aRoot, "bin");
      const bBin = path.join(bRoot, "bin");
      fs.mkdirSync(storageBin, { recursive: true });
      fs.mkdirSync(aRoot, { recursive: true });
      fs.mkdirSync(bRoot, { recursive: true });

      const parentRelShim = Buffer.from(
        GOLDEN_CMD_BYTES.toString("utf8").replace(
          "node_modules\\example\\bin\\cli.js",
          "..\\cli.js"
        ),
        "utf8"
      );
      fs.writeFileSync(path.join(storageBin, "example.cmd"), parentRelShim);
      fs.writeFileSync(path.join(aRoot, "cli.js"), "// only in a\n");

      fs.symlinkSync(storageBin, aBin, "junction");
      fs.symlinkSync(storageBin, bBin, "junction");

      const report = analyzeQuery({
        query: { mode: "name", value: "example" },
        workingDirectory: tmp,
        env: { PATH: `${aBin};${bBin}`, PATHEXT: ".CMD" },
      });

      assert.equal(report.candidates.length, 2);
      assert.equal(report.candidates[0].path, path.join(aBin, "example.cmd"));
      assert.equal(report.candidates[0].traceStatus, "resolved");
      assert.equal(report.candidates[1].path, path.join(bBin, "example.cmd"));
      assert.equal(report.candidates[1].traceStatus, "missing");
      assert.equal(report.candidates[1].scriptTarget.status, "missing");
      assert.equal(report.candidates[1].scriptTarget.reasonCode, "target-missing");
      assert.equal(report.coverage.complete, true);
      assert.equal(report.exitCode, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);

test(
  "regression P2 (Windows NTFS hard link): hard-linked script targets form one TargetGroup while separate identical-byte files form two",
  { skip: process.platform !== "win32" ? "Windows NTFS hard-link test requires win32 host" : false },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-p2-hl-"));
    try {
      const hlA = path.join(tmp, "a");
      const hlB = path.join(tmp, "b");
      const cliA = path.join(hlA, "node_modules", "example", "bin", "cli.js");
      const cliB = path.join(hlB, "node_modules", "example", "bin", "cli.js");
      fs.mkdirSync(path.dirname(cliA), { recursive: true });
      fs.mkdirSync(path.dirname(cliB), { recursive: true });
      fs.writeFileSync(cliA, "// hardlinked script\n");
      fs.linkSync(cliA, cliB);
      fs.writeFileSync(path.join(hlA, "example.cmd"), GOLDEN_CMD_BYTES);
      fs.writeFileSync(path.join(hlB, "example.cmd"), GOLDEN_CMD_BYTES);

      const hlReport = analyzeQuery({
        query: { mode: "name", value: "example" },
        workingDirectory: tmp,
        env: { PATH: `${hlA};${hlB}`, PATHEXT: ".CMD" },
      });

      assert.equal(hlReport.exitCode, 0);
      assert.equal(hlReport.candidates.length, 2);
      assert.equal(hlReport.targetGroups.length, 1);
      assert.deepEqual(hlReport.targetGroups[0].candidateIds, ["c1", "c2"]);
      assert.equal(
        hlReport.findings.some((f) => f.reasonCode === "multiple-targets"),
        false
      );

      // Two separate files with identical bytes must remain 2 distinct TargetGroups
      const sepA = path.join(tmp, "sep-a");
      const sepB = path.join(tmp, "sep-b");
      const sepCliA = path.join(sepA, "node_modules", "example", "bin", "cli.js");
      const sepCliB = path.join(sepB, "node_modules", "example", "bin", "cli.js");
      fs.mkdirSync(path.dirname(sepCliA), { recursive: true });
      fs.mkdirSync(path.dirname(sepCliB), { recursive: true });
      fs.writeFileSync(sepCliA, "// hardlinked script\n");
      fs.writeFileSync(sepCliB, "// hardlinked script\n");
      fs.writeFileSync(path.join(sepA, "example.cmd"), GOLDEN_CMD_BYTES);
      fs.writeFileSync(path.join(sepB, "example.cmd"), GOLDEN_CMD_BYTES);

      const sepReport = analyzeQuery({
        query: { mode: "name", value: "example" },
        workingDirectory: tmp,
        env: { PATH: `${sepA};${sepB}`, PATHEXT: ".CMD" },
      });
      assert.equal(sepReport.exitCode, 0);
      assert.equal(sepReport.targetGroups.length, 2);
      assert.equal(
        sepReport.findings.some((f) => f.reasonCode === "multiple-targets"),
        true
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);

test("regression P2 (portable 64-bit BigInt file identity and identity-unresolved fallback)", () => {
  // 1. Two hard-linked files with identical BigInt (dev, ino) > 2^53 and different realPaths -> 1 TargetGroup
  const bigIno1 = 9007199254740993n; // 2^53 + 1
  const bigIno2 = 9007199254740992n; // 2^53 (collides with 2^53 + 1 if coerced to Number!)

  const vfsHardlink = createVirtualFs({
    dirs: { "C:\\a": "directory", "C:\\b": "directory" },
    entries: {
      "C:\\a\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 10n },
      "C:\\b\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 11n },
      "C:\\a\\node_modules\\example\\bin\\cli.js": {
        kind: "file",
        bytes: "//x\n",
        ino: bigIno1,
        realPath: "C:\\a\\node_modules\\example\\bin\\cli.js",
      },
      "C:\\b\\node_modules\\example\\bin\\cli.js": {
        kind: "file",
        bytes: "//x\n",
        ino: bigIno1,
        realPath: "C:\\b\\node_modules\\example\\bin\\cli.js",
      },
    },
  });
  const hlRep = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: "C:\\",
    env: { PATH: "C:\\a;C:\\b", PATHEXT: ".CMD" },
    ...vfsHardlink,
  });
  assert.equal(hlRep.exitCode, 0);
  assert.equal(hlRep.targetGroups.length, 1);

  // 2. Adjacent 64-bit BigInt inodes (2^53 vs 2^53 + 1) must NOT collide into one group!
  const vfsBigDistinct = createVirtualFs({
    dirs: { "C:\\a": "directory", "C:\\b": "directory" },
    entries: {
      "C:\\a\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 10n },
      "C:\\b\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 11n },
      "C:\\a\\node_modules\\example\\bin\\cli.js": {
        kind: "file",
        bytes: "//x\n",
        ino: bigIno1,
      },
      "C:\\b\\node_modules\\example\\bin\\cli.js": {
        kind: "file",
        bytes: "//x\n",
        ino: bigIno2,
      },
    },
  });
  const distRep = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: "C:\\",
    env: { PATH: "C:\\a;C:\\b", PATHEXT: ".CMD" },
    ...vfsBigDistinct,
  });
  assert.equal(distRep.exitCode, 0);
  assert.equal(distRep.targetGroups.length, 2);

  // 3. Unequal realPaths WITHOUT valid file IDs (ino = 0) cannot prove distinct physical files -> identity-unresolved (exit 2)
  const vfsUnknownId = createVirtualFs({
    dirs: { "C:\\a": "directory", "C:\\b": "directory" },
    entries: {
      "C:\\a\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 0 },
      "C:\\b\\example.cmd": { kind: "file", bytes: GOLDEN_CMD_BYTES, ino: 0 },
      "C:\\a\\node_modules\\example\\bin\\cli.js": {
        kind: "file",
        bytes: "//x\n",
        ino: 0,
        realPath: "C:\\a\\node_modules\\example\\bin\\cli.js",
      },
      "C:\\b\\node_modules\\example\\bin\\cli.js": {
        kind: "file",
        bytes: "//x\n",
        ino: 0,
        realPath: "C:\\b\\node_modules\\example\\bin\\cli.js",
      },
    },
  });
  const unkRep = analyzeQuery({
    query: { mode: "name", value: "example" },
    workingDirectory: "C:\\",
    env: { PATH: "C:\\a;C:\\b", PATHEXT: ".CMD" },
    ...vfsUnknownId,
  });
  assert.equal(unkRep.exitCode, 2);
  assert.equal(unkRep.coverage.complete, false);
  assert.ok(unkRep.coverage.reasons.includes("identity-unresolved"));
  assert.equal(
    unkRep.findings.some((f) => f.reasonCode === "multiple-targets"),
    false
  );
});

test("regression P3: every host-disk temp test block across test/*.test.mjs is explicitly guarded for win32", () => {
  const testFiles = ["wrappers.test.mjs", "discover.test.mjs", "inspect.test.mjs", "cli.test.mjs"];
  const needle = "os." + "tmpdir()";
  const unguarded = [];

  const portableDiskTestTitles = new Set([
    "CLI executes normally when invoked through a symlink or directory junction",
  ]);
  for (const fileName of testFiles) {
    const src = fs.readFileSync(path.join(TEST_DIR, fileName), "utf8");
    const blocks = src.split(/\ntest\s*\(/).slice(1);
    for (const block of blocks) {
      const titleMatch = block.match(/^\s*["'`]([^"'`]+)["'`]/);
      const title = titleMatch ? titleMatch[1] : "<unnamed>";
      if (portableDiskTestTitles.has(title)) {
        continue;
      }
      if (block.includes(needle)) {
        const tmpIdx = block.indexOf(needle);
        const preTmp = block.slice(0, tmpIdx);
        const hasWin32Skip =
          preTmp.includes('process.platform !== "win32"') ||
          preTmp.includes("process.platform !== 'win32'");
        if (!hasWin32Skip) {
          unguarded.push(`${fileName}: ${title}`);
        }
      }
    }
  }

  assert.deepEqual(
    unguarded,
    [],
    `Found unguarded host-disk tests that would fail on Ubuntu CI: ${unguarded.join("; ")}`
  );
});

test(
  "real file symlink integration on disk (capability-checked without elevating or changing OS settings)",
  { skip: process.platform !== "win32" ? "Windows file symlink disk test requires win32 host" : false },
  (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-fzymlink-"));
  try {
    const entriesDir = path.join(tmp, "entries");
    const storageDir = path.join(tmp, "storage");
    fs.mkdirSync(entriesDir, { recursive: true });
    fs.mkdirSync(storageDir, { recursive: true });

    const storageTxt = path.join(storageDir, "body.txt");
    fs.writeFileSync(storageTxt, GOLDEN_CMD_BYTES);

    const expectedTarget = path.join(
      entriesDir,
      "node_modules",
      "example",
      "bin",
      "cli.js"
    );
    fs.mkdirSync(path.dirname(expectedTarget), { recursive: true });
    fs.writeFileSync(expectedTarget, "//inert\n");

    const linkCmd = path.join(entriesDir, "example.cmd");
    try {
      fs.symlinkSync(storageTxt, linkCmd, "file");
    } catch (err) {
      if (err && (err.code === "EPERM" || err.code === "EACCES")) {
        t.skip(
          `Unprivileged file symlink creation returned ${err.code} on this Windows session; covered by virtual-fs symlink tests without altering OS privileges.`
        );
        return;
      }
      throw err;
    }

    const report = analyzeQuery({
      query: { mode: "file", value: linkCmd },
      workingDirectory: tmp,
    });
    assert.equal(report.exitCode, 0);
    assert.equal(report.candidates[0].traceStatus, "resolved");
    assert.equal(report.candidates[0].scriptTarget.path, expectedTarget);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test("mixed file-ID availability inherits confirmed identity through equal canonical script paths", () => {
  const entries = {};
  for (const [dir, ino, realPath] of [
    ["a", 101n, "C:\\physical\\first.js"],
    ["b", 202n, "C:\\physical\\second.js"],
    ["c", 0n, "C:\\physical\\first.js"],
  ]) {
    entries[`C:\\${dir}\\example.cmd`] = { kind: "file", bytes: GOLDEN_CMD_BYTES };
    entries[`C:\\${dir}\\node_modules\\example\\bin\\cli.js`] = {
      kind: "file", bytes: "// inert\n", ino, realPath,
    };
  }
  const vfs = createVirtualFs({ entries });
  const report = analyzeQuery({
    query: { mode: "name", value: "example" }, workingDirectory: "C:\\",
    env: { PATH: "C:\\a;C:\\b;C:\\c", PATHEXT: ".CMD" }, ...vfs,
  });
  assert.equal(report.exitCode, 0);
  assert.equal(report.coverage.complete, true);
  assert.equal(report.targetGroups.length, 2);
  assert.equal(report.candidates[0].targetGroupId, report.candidates[2].targetGroupId);
  assert.notEqual(report.candidates[0].targetGroupId, report.candidates[1].targetGroupId);
  assert.ok(report.findings.some((f) => f.reasonCode === "multiple-targets"));

  // Without equal canonical-path evidence, keep the unknown identity unresolved.
  entries["C:\\c\\node_modules\\example\\bin\\cli.js"].realPath = "C:\\physical\\unknown.js";
  const uncertain = analyzeQuery({
    query: { mode: "name", value: "example" }, workingDirectory: "C:\\",
    env: { PATH: "C:\\a;C:\\b;C:\\c", PATHEXT: ".CMD" },
    ...createVirtualFs({ entries }),
  });
  assert.equal(uncertain.exitCode, 2);
  assert.ok(uncertain.coverage.reasons.includes("identity-unresolved"));
});

test(
  "Windows descriptor read detects same-size wrapper changes after lstat and before open",
  { skip: process.platform !== "win32" ? "Windows disk inspection regression requires win32 host" : false },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-stale-stat-"));
    try {
      const file = path.join(tmp, "example.cmd");
      fs.writeFileSync(file, GOLDEN_CMD_BYTES);
      const adapter = createRealInspectionFs();
      const expected = adapter.lstat(file);
      assert.equal(expected.ok, true);
      fs.writeFileSync(file, Buffer.alloc(GOLDEN_CMD_BYTES.length, 0x20));
      const changedTime = new Date(Number(expected.mtimeNs / 1000000n) + 5000);
      fs.utimesSync(file, changedTime, changedTime);
      const result = adapter.readBoundedFile(file, 65536, 4194304, expected);
      assert.equal(result.ok, false);
      assert.equal(result.reasonCode, "filesystem-changed");
      assert.equal(result.bytesConsumed, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);


test(
  "Windows descriptor read accounts for bytes consumed before an I/O error",
  { skip: process.platform !== "win32" ? "Windows disk inspection regression requires win32 host" : false },
  (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-read-error-"));
    try {
      const file = path.join(tmp, "large.cmd");
      fs.writeFileSync(file, Buffer.alloc(20000, 0x20));
      const adapter = createRealInspectionFs();
      const expected = adapter.lstat(file);
      const originalRead = fs.readSync;
      let calls = 0;
      const mocked = t.mock.method(fs, "readSync", (...args) => {
        if (calls++ > 0) throw Object.assign(new Error("synthetic read error"), { code: "EIO" });
        return originalRead(...args);
      });
      const result = adapter.readBoundedFile(file, 65536, 4194304, expected);
      mocked.mock.restore();
      assert.equal(result.ok, false);
      assert.equal(result.reasonCode, "read-failed");
      assert.equal(result.bytesConsumed, 16384);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);
