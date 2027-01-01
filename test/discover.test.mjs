import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { classifyWindowsPathToken, discoverCandidates } from "../src/discover.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCENARIOS_PATH = path.join(
  TEST_DIR,
  "fixtures",
  "scenarios",
  "discovery-cases.json"
);

function buildSyntheticDiscoveryFs(model = {}) {
  const dirStatuses = model.directories || {};
  const defaultDirStatus = model.defaultDirectoryStatus || "ENOENT";
  const candidateFiles = new Set(model.candidateFiles || []);
  let networkProbed = false;

  function mapDirCode(code) {
    if (code === "directory") {
      return { status: "directory", identityKey: null, entries: null };
    }
    if (code === "ENOENT" || code === "ENOTDIR") {
      return {
        status: code === "ENOENT" ? "missing" : "not-directory",
        identityKey: null,
        entries: null,
      };
    }
    if (code === "EACCES" || code === "EPERM") {
      return { status: "access-denied", identityKey: null, entries: null };
    }
    return { status: "read-failed", identityKey: null, entries: null };
  }

  return {
    get networkProbed() {
      return networkProbed;
    },
    probeDirectory(dirPath) {
      if (dirPath.startsWith("\\\\")) {
        // Record synthetic probe only; never touches real OS network.
        networkProbed = false;
      }
      const code = Object.prototype.hasOwnProperty.call(dirStatuses, dirPath)
        ? dirStatuses[dirPath]
        : defaultDirStatus;
      if (code && typeof code === "object") {
        return {
          status: code.status || "directory",
          identityKey: code.identityKey ?? null,
          entries: code.entries ?? null,
        };
      }
      return mapDirCode(code);
    },
    probeCandidateInDirectory(dirRecord, fileName) {
      const fullPath = path.win32.join(dirRecord.path, fileName);
      if (candidateFiles.has(fullPath)) {
        return { exists: true, candidatePath: fullPath };
      }
      return { exists: false };
    },
  };
}

test("conforms to all 36 authored PATH/PATHEXT discovery policy scenarios", () => {
  const doc = JSON.parse(fs.readFileSync(SCENARIOS_PATH, "utf8"));
  assert.equal(doc.outputContractVersion, 2);
  assert.equal(doc.cases.length, 36);

  for (const scenario of doc.cases) {
    const fsModel = buildSyntheticDiscoveryFs(scenario.input.filesystemModel);
    const res = discoverCandidates({
      query: scenario.input.query,
      workingDirectory: scenario.input.workingDirectory,
      env: {
        PATH: scenario.input.PATH,
        PATHEXT: scenario.input.PATHEXT,
      },
      fsAdapter: fsModel,
    });

    assert.equal(res.fatalError, null, `${scenario.id}: unexpected fatalError`);
    assert.deepEqual(
      res.discoveryCoverage,
      scenario.expected.discoveryCoverage,
      `${scenario.id}: discoveryCoverage mismatch`
    );

    const exp = scenario.expected;

    if (exp.directories !== undefined) {
      assert.deepEqual(
        res.diagnostics.directories,
        exp.directories,
        `${scenario.id}: directories mismatch`
      );
    }

    if (exp.directoryReferences !== undefined) {
      assert.deepEqual(
        res.diagnostics.directories,
        exp.directoryReferences,
        `${scenario.id}: directoryReferences mismatch`
      );
    }

    if (exp.directoryOrigins !== undefined) {
      assert.deepEqual(
        res.diagnostics.directoryOrigins,
        exp.directoryOrigins,
        `${scenario.id}: directoryOrigins mismatch`
      );
    }

    if (exp.ignoredIndices !== undefined) {
      assert.deepEqual(
        res.diagnostics.ignoredIndices,
        exp.ignoredIndices,
        `${scenario.id}: ignoredIndices mismatch`
      );
    }

    if (exp.skippedIndices !== undefined) {
      assert.deepEqual(
        res.diagnostics.skippedIndices,
        exp.skippedIndices,
        `${scenario.id}: skippedIndices mismatch`
      );
    }

    if (exp.infoCodes !== undefined) {
      const actualInfoCodes = res.findings
        .filter((f) => f.level === "info")
        .map((f) => f.reasonCode);
      for (const code of exp.infoCodes) {
        assert.ok(
          actualInfoCodes.includes(code),
          `${scenario.id}: expected info code ${code}, got ${actualInfoCodes.join(",")}`
        );
      }
    }

    if (exp.inspectedNonemptyEntries !== undefined) {
      assert.equal(
        res.diagnostics.inspectedNonemptyEntries,
        exp.inspectedNonemptyEntries,
        `${scenario.id}: inspectedNonemptyEntries mismatch`
      );
    }

    if (exp.budgetedNonemptyEntries !== undefined) {
      assert.equal(
        res.diagnostics.inspectedNonemptyEntries,
        exp.budgetedNonemptyEntries,
        `${scenario.id}: budgetedNonemptyEntries mismatch`
      );
    }

    if (exp.firstUninspectedRawIndex !== undefined) {
      const actualFirst =
        scenario.aspect === "PATHEXT"
          ? res.diagnostics.pathext.firstUninspectedRawIndex
          : res.diagnostics.firstUninspectedPathRawIndex;
      assert.equal(
        actualFirst,
        exp.firstUninspectedRawIndex,
        `${scenario.id}: firstUninspectedRawIndex mismatch`
      );
    }

    if (exp.candidateProjection !== undefined) {
      assert.deepEqual(
        res.candidates.map((c) => ({ path: c.path, pathIndices: c.origins.map((o) => o.pathIndex) })),
        exp.candidateProjection,
        `${scenario.id}: invocation contexts or origins changed`
      );
    }

    if (exp.retainedCandidates !== undefined) {
      assert.equal(
        res.candidates.length,
        exp.retainedCandidates,
        `${scenario.id}: retainedCandidates mismatch`
      );
    }

    if (exp.omittedCandidateCountAtLeast !== undefined) {
      assert.ok(
        res.diagnostics.omittedCandidateCount >= exp.omittedCandidateCountAtLeast,
        `${scenario.id}: omittedCandidateCount too small`
      );
    }

    if (exp.pathextConsulted !== undefined) {
      assert.equal(
        res.diagnostics.pathextConsulted,
        exp.pathextConsulted,
        `${scenario.id}: pathextConsulted mismatch`
      );
    }

    if (exp.extensions !== undefined) {
      assert.deepEqual(
        res.diagnostics.pathext.extensions,
        exp.extensions,
        `${scenario.id}: extensions mismatch`
      );
    }

    if (exp.sourceIndices !== undefined) {
      assert.deepEqual(
        res.diagnostics.pathext.sourceIndices,
        exp.sourceIndices,
        `${scenario.id}: sourceIndices mismatch`
      );
    }

    if (exp.defaultUsed !== undefined) {
      assert.equal(
        res.diagnostics.pathext.defaultUsed,
        exp.defaultUsed,
        `${scenario.id}: defaultUsed mismatch`
      );
    }

    if (exp.powerShellSupplement !== undefined) {
      assert.equal(
        res.diagnostics.pathext.powerShellSupplement,
        exp.powerShellSupplement,
        `${scenario.id}: powerShellSupplement mismatch`
      );
    }

    if (exp.consideredNonemptyTokens !== undefined) {
      assert.equal(
        res.diagnostics.pathext.consideredNonemptyTokens,
        exp.consideredNonemptyTokens,
        `${scenario.id}: consideredNonemptyTokens mismatch`
      );
    }
  }
});

test("dotted command names like python3.12 still probe PATHEXT to find python3.12.exe", () => {
  const fsModel = buildSyntheticDiscoveryFs({
    directories: { "C:\\bin": "directory" },
    candidateFiles: ["C:\\bin\\python3.12.EXE"],
  });
  const res = discoverCandidates({
    query: { mode: "name", value: "python3.12" },
    workingDirectory: "C:\\work",
    env: { PATH: "C:\\bin", PATHEXT: ".COM;.EXE;.BAT;.CMD" },
    fsAdapter: fsModel,
  });
  assert.equal(res.fatalError, null);
  assert.equal(res.diagnostics.pathextConsulted, true);
  assert.deepEqual(
    res.candidates.map((c) => c.path),
    ["C:\\bin\\python3.12.EXE"]
  );
});

test("portable discovery ignores directories named like commands and orders repeated identical PATH origins", () => {
  const fsModel = buildSyntheticDiscoveryFs({
    directories: {
      "C:\\dirA": "directory",
      "C:\\dirB": "directory",
    },
    candidateFiles: [
      "C:\\dirB\\demo",
      "C:\\dirB\\demo.CMD",
      "C:\\dirB\\demo.PS1",
    ],
  });

  const res = discoverCandidates({
    query: { mode: "name", value: "demo" },
    workingDirectory: "C:\\work",
    env: {
      PATH: "C:\\dirA;C:\\dirB;C:\\dirB",
      PATHEXT: ".EXE;.CMD",
    },
    fsAdapter: fsModel,
  });

  assert.equal(res.discoveryCoverage.complete, true);
  assert.equal(res.candidates.length, 3);
  assert.equal(res.candidates[0].path, "C:\\dirB\\demo");
  assert.equal(res.candidates[1].path, "C:\\dirB\\demo.CMD");
  assert.equal(res.candidates[2].path, "C:\\dirB\\demo.PS1");
  assert.deepEqual(res.candidates[1].origins, [
    { source: "path", pathIndex: 1, extensionSource: "pathext", pathextIndex: 1 },
    { source: "path", pathIndex: 2, extensionSource: "pathext", pathextIndex: 1 },
  ]);
});

test(
  "real Windows filesystem discovery ignores directories named like commands and orders origins deterministically",
  { skip: process.platform !== "win32" ? "Windows disk discovery integration requires win32 host" : false },
  () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "whichfile-disc-"));
  try {
    const dirA = path.join(tmp, "dirA");
    const dirB = path.join(tmp, "dirB");
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });

    // Create a directory named `demo.exe` and `demo` in dirA: neither may be treated as a launcher.
    fs.mkdirSync(path.join(dirA, "demo"));
    fs.mkdirSync(path.join(dirA, "demo.exe"));

    // Create extensionless, .cmd, and .ps1 files in dirB.
    fs.writeFileSync(path.join(dirB, "demo"), "plain");
    fs.writeFileSync(path.join(dirB, "demo.cmd"), "@echo off\r\n");
    fs.writeFileSync(path.join(dirB, "demo.ps1"), "exit 0\n");

    const pathStr = `${dirA};${dirB};${dirB}`;
    const res = discoverCandidates({
      query: { mode: "name", value: "demo" },
      workingDirectory: tmp,
      env: {
        PATH: pathStr,
        PATHEXT: ".EXE;.CMD",
      },
    });

    assert.equal(res.discoveryCoverage.complete, true);
    assert.equal(res.candidates.length, 3);
    assert.ok(res.candidates[0].path.endsWith("demo"));
    assert.ok(res.candidates[1].path.endsWith("demo.cmd"));
    assert.ok(res.candidates[2].path.endsWith("demo.ps1"));

    // Repeated PATH entry dirB (indices 1 and 2) records both origins without duplicating candidate!
    assert.deepEqual(res.candidates[1].origins, [
      { source: "path", pathIndex: 1, extensionSource: "pathext", pathextIndex: 1 },
      { source: "path", pathIndex: 2, extensionSource: "pathext", pathextIndex: 1 },
    ]);
    assert.deepEqual(res.candidates[2].origins, [
      { source: "path", pathIndex: 1, extensionSource: "powershell-script", pathextIndex: null },
      { source: "path", pathIndex: 2, extensionSource: "powershell-script", pathextIndex: null },
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("regression P1: distinct PATH entries sharing physical directory identity preserve distinct invocation directories", () => {
  const fsModel = buildSyntheticDiscoveryFs({
    directories: {
      "C:\\a\\bin": { status: "directory", identityKey: "C:\\storage\\bin" },
      "C:\\b\\bin": { status: "directory", identityKey: "C:\\storage\\bin" },
    },
    candidateFiles: [
      "C:\\a\\bin\\example.CMD",
      "C:\\b\\bin\\example.CMD",
    ],
  });

  const res = discoverCandidates({
    query: { mode: "name", value: "example" },
    workingDirectory: "C:\\work",
    env: {
      PATH: "C:\\a\\bin;C:\\b\\bin;C:\\a\\bin\\.",
      PATHEXT: ".CMD",
    },
    fsAdapter: fsModel,
  });

  assert.equal(res.discoveryCoverage.complete, true);
  assert.deepEqual(res.diagnostics.directories, ["C:\\a\\bin", "C:\\b\\bin"]);
  assert.deepEqual(res.diagnostics.directoryOrigins, [[0, 2], [1]]);
  assert.equal(res.candidates.length, 2);
  assert.equal(res.candidates[0].path, "C:\\a\\bin\\example.CMD");
  assert.deepEqual(res.candidates[0].origins, [
    { source: "path", pathIndex: 0, extensionSource: "pathext", pathextIndex: 0 },
    { source: "path", pathIndex: 2, extensionSource: "pathext", pathextIndex: 0 },
  ]);
  assert.equal(res.candidates[1].path, "C:\\b\\bin\\example.CMD");
  assert.deepEqual(res.candidates[1].origins, [
    { source: "path", pathIndex: 1, extensionSource: "pathext", pathextIndex: 0 },
  ]);
});

test("device namespace spellings with forward or mixed separators never reach filesystem probes", () => {
  for (const value of [
    "\\\\.\\NUL", "//./NUL", "\\\\?\\C:\\Windows", "//?/C:/Windows",
    "\\\\?/C:/Windows", "//?\\C:\\Windows", "\\/./NUL", "/\\?\\C:/Windows",
  ]) {
    let probes = 0;
    const fsAdapter = {
      probeDirectory() { probes += 1; throw new Error("Namespace reached directory probe"); },
      probeCandidateInDirectory() { probes += 1; throw new Error("Namespace reached candidate probe"); },
    };
    const nameResult = discoverCandidates({
      query: { mode: "name", value: "tool" },
      workingDirectory: "C:\\review",
      env: { PATH: value, PATHEXT: ".CMD" }, fsAdapter,
    });
    assert.equal(probes, 0, value);
    assert.equal(nameResult.discoveryCoverage.complete, false, value);
    assert.ok(nameResult.discoveryCoverage.reasons.includes("discovery-incomplete"), value);
    const explicit = discoverCandidates({
      query: { mode: "file", value }, workingDirectory: "C:\\review", env: {}, fsAdapter,
    });
    assert.equal(explicit.fatalError?.reasonCode, "invalid-arguments", value);
    assert.equal(probes, 0, value);
  }
});

test("forward-slash UNC paths preserve absolute classification and ordinary paths still work", () => {
  const seen = [];
  const unc = classifyWindowsPathToken("//server/share", "C:\\review");
  assert.equal(unc.ok, true);
  assert.equal(unc.isRelative, false);
  assert.equal(classifyWindowsPathToken("relative/bin", "C:\\review").isRelative, true);
  const result = discoverCandidates({
    query: { mode: "name", value: "tool" }, workingDirectory: "C:\\review",
    env: { PATH: "//server/share;C:/tools;relative/bin", PATHEXT: ".CMD" },
    fsAdapter: {
      probeDirectory(value) {
        seen.push(value);
        return { status: "directory", identityKey: null, entries: [] };
      },
      probeCandidateInDirectory() { return { exists: false }; },
    },
  });
  assert.equal(result.discoveryCoverage.complete, true);
  assert.deepEqual(seen, ["\\\\server\\share\\", "C:\\tools", "C:\\review\\relative\\bin"]);
});
