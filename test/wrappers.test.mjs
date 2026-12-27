import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  PINNED_NPM_CMD_TEMPLATE,
  PINNED_NPM_PS1_TEMPLATE,
  TEMPLATE_IDS,
  decodeWrapperBytes,
  normalizeDispatchExtension,
  parseWrapperBytes,
  projectWrapperOutcomeToNode,
} from "../src/wrappers.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..");
const FIXTURES_DIR = path.join(TEST_DIR, "fixtures");
const VARIANTS_DIR = path.join(FIXTURES_DIR, "variants");

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function verifyManifestFile(manifestPath) {
  const baseDir = path.dirname(manifestPath);
  const content = fs.readFileSync(manifestPath, "utf8").replace(/\r\n/g, "\n").trim();
  const lines = content.split("\n");

  for (const line of lines) {
    const match = line.match(/^([0-9a-f]{64})  (.+)$/);
    assert.ok(match, `Invalid manifest entry in ${manifestPath}: ${line}`);
    const [, expectedHash, relPath] = match;
    const fullPath = path.join(baseDir, relPath);
    assert.ok(fs.existsSync(fullPath), `Missing file listed in manifest: ${fullPath}`);
    const actualHash = sha256Buffer(fs.readFileSync(fullPath));
    assert.equal(actualHash, expectedHash, `SHA-256 mismatch for ${relPath}`);
  }
  return lines.length;
}

test("pure wrapper module contains no filesystem, child_process, or vm imports", () => {
  const wrapperSource = fs.readFileSync(path.join(REPO_ROOT, "src", "wrappers.mjs"), "utf8");
  assert.doesNotMatch(wrapperSource, /node:fs|from\s+["']fs["']/);
  assert.doesNotMatch(wrapperSource, /child_process|node:vm|from\s+["']vm["']/);
  assert.doesNotMatch(wrapperSource, /\beval\s*\(|new\s+Function\s*\(/);
});

test("fixture SHA-256 manifests and pinned golden fixtures remain intact", () => {
  assert.equal(verifyManifestFile(path.join(FIXTURES_DIR, "SHA256SUMS")), 217);
  assert.equal(verifyManifestFile(path.join(VARIANTS_DIR, "SHA256SUMS")), 200);
  assert.equal(
    verifyManifestFile(path.join(FIXTURES_DIR, "scenarios", "SHA256SUMS")),
    4
  );

  const provenance = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, "provenance.json"), "utf8")
  );

  const goldenCmdBytes = fs.readFileSync(path.join(FIXTURES_DIR, "example.cmd"));
  const goldenPs1Bytes = fs.readFileSync(path.join(FIXTURES_DIR, "example.ps1"));

  assert.equal(goldenCmdBytes.length, 332);
  assert.equal(
    sha256Buffer(goldenCmdBytes),
    "83fe21a1f1abb8716d79e67da1ca4a48ee90c339eed6a5c1d89d453b821abc71"
  );
  assert.equal(goldenPs1Bytes.length, 837);
  assert.equal(
    sha256Buffer(goldenPs1Bytes),
    "3a3abcee3b9521f673f51d60fe56c6c1bc0b8c66f6c6d101543fcee240a9a4f9"
  );
  assert.equal(provenance.upstream.commit, "7667c245e7d9259b5f88b77fb71b497ffcc26976");

  assert.equal(
    goldenCmdBytes.toString("utf8").replace(/\r\n/g, "\n"),
    PINNED_NPM_CMD_TEMPLATE
  );
  assert.equal(goldenPs1Bytes.toString("utf8"), PINNED_NPM_PS1_TEMPLATE);
});

test("recognizes the two unmodified golden fixtures with expected target and runtime references", () => {
  const cmdBytes = fs.readFileSync(path.join(FIXTURES_DIR, "example.cmd"));
  const cmdOutcome = parseWrapperBytes(cmdBytes, ".cmd");
  assert.equal(cmdOutcome.status, "recognized");
  assert.equal(cmdOutcome.reasonCode, null);
  assert.equal(cmdOutcome.templateId, TEMPLATE_IDS.NPM_CMD);
  assert.deepEqual(cmdOutcome.targetReference, {
    role: "script",
    rawReference: "node_modules\\example\\bin\\cli.js",
  });
  assert.deepEqual(cmdOutcome.runtimeReferences, [
    { kind: "relative-file", reference: "node.exe" },
    { kind: "bare-command", reference: "node" },
  ]);

  const ps1Bytes = fs.readFileSync(path.join(FIXTURES_DIR, "example.ps1"));
  const ps1Outcome = parseWrapperBytes(ps1Bytes, ".ps1");
  assert.equal(ps1Outcome.status, "recognized");
  assert.equal(ps1Outcome.reasonCode, null);
  assert.equal(ps1Outcome.templateId, TEMPLATE_IDS.NPM_PS1);
  assert.deepEqual(ps1Outcome.targetReference, {
    role: "script",
    rawReference: "node_modules/example/bin/cli.js",
  });
  assert.deepEqual(ps1Outcome.runtimeReferences, [
    { kind: "relative-file", reference: "node.exe" },
    { kind: "bare-command", reference: "node.exe" },
  ]);
});

test("conforms to all 195 authored grammar/decode cases under outputContractVersion 2", () => {
  const casesDoc = JSON.parse(
    fs.readFileSync(path.join(VARIANTS_DIR, "cases.json"), "utf8")
  );
  assert.equal(casesDoc.schemaVersion, 2);
  assert.equal(casesDoc.outputContractVersion, 2);
  assert.equal(casesDoc.cases.length, 195);

  const observedCounts = { recognized: 0, unsupported: 0, unreadable: 0 };

  for (const entry of casesDoc.cases) {
    const fixturePath = path.join(VARIANTS_DIR, entry.path);
    const bytes = fs.readFileSync(fixturePath);
    assert.equal(bytes.length, entry.bytes, `${entry.id}: byte length mismatch`);
    assert.equal(sha256Buffer(bytes), entry.sha256, `${entry.id}: sha256 mismatch`);

    const dispatchExt = normalizeDispatchExtension(entry.path);
    const outcome = parseWrapperBytes(bytes, dispatchExt);
    observedCounts[outcome.status] += 1;

    assert.equal(outcome.stage, entry.expected.stage, `${entry.id}: stage mismatch`);
    assert.equal(outcome.status, entry.expected.status, `${entry.id}: status mismatch`);
    assert.equal(
      outcome.reasonCode,
      entry.expected.reasonCode,
      `${entry.id}: reasonCode mismatch`
    );
    assert.equal(
      outcome.templateId,
      entry.expected.templateId,
      `${entry.id}: templateId mismatch`
    );
    assert.deepEqual(
      outcome.targetReference,
      entry.expected.targetReference,
      `${entry.id}: targetReference mismatch`
    );

    if (entry.expected.parserMustNotRun) {
      assert.equal(
        outcome.grammarMatchAttempted,
        false,
        `${entry.id}: grammar matching must not run after dispatch/decode rejection`
      );
      if (entry.expected.reasonCode === "unsupported-file-type") {
        assert.equal(
          outcome.decodeAttempted,
          false,
          `${entry.id}: decoding must not run for unsupported extension`
        );
      }
    } else {
      assert.equal(
        outcome.grammarMatchAttempted,
        true,
        `${entry.id}: expected grammar stage to run`
      );
    }

    if (outcome.status !== "recognized") {
      assert.equal(
        outcome.targetReference,
        null,
        `${entry.id}: rejected wrapper must never leak a partial target`
      );
      assert.equal(
        outcome.runtimeReferences,
        null,
        `${entry.id}: rejected wrapper must not emit runtime references`
      );
    }

    const projection = projectWrapperOutcomeToNode(outcome);
    assert.deepEqual(
      projection,
      entry.expected.reportProjection,
      `${entry.id}: reportProjection mismatch`
    );
  }

  assert.deepEqual(observedCounts, {
    recognized: 39,
    unsupported: 144,
    unreadable: 12,
  });

  // Confirm synthetic execution-marker fixtures were only read as inert bytes.
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "WHICHFILE_FIXTURE_EXECUTED")),
    false
  );
  assert.equal(
    fs.existsSync(path.join(VARIANTS_DIR, "WHICHFILE_FIXTURE_EXECUTED")),
    false
  );
  assert.equal(
    fs.existsSync(path.join(VARIANTS_DIR, "negative", "WHICHFILE_FIXTURE_EXECUTED")),
    false
  );
});

test("rejects synthetic Node dynamic npm-prefix launcher and zero-payload UTF-32 BOMs", () => {
  const dynamicNpmCmd = Buffer.from(
    [
      "@ECHO OFF",
      "SETLOCAL",
      'SET "NODE_EXE=%~dp0\\node.exe"',
      'FOR /F "delims=" %%F IN (\'CALL "%NODE_EXE%" "%~dp0\\node_modules\\npm\\bin\\npm-prefix.js"\') DO (',
      '  SET "NPM_PREFIX_NPM_CLI_JS=%%F\\node_modules\\npm\\bin\\npm-cli.js"',
      ")",
      '"%NODE_EXE%" "%NPM_PREFIX_NPM_CLI_JS%" %*',
      "",
    ].join("\r\n"),
    "utf8"
  );

  const dynOutcome = parseWrapperBytes(dynamicNpmCmd, ".cmd");
  assert.equal(dynOutcome.status, "unsupported");
  assert.equal(dynOutcome.reasonCode, "template-mismatch");
  assert.equal(dynOutcome.targetReference, null);

  const bareUtf32Le = decodeWrapperBytes(Uint8Array.from([0xff, 0xfe, 0x00, 0x00]));
  assert.equal(bareUtf32Le.ok, false);
  assert.equal(bareUtf32Le.reasonCode, "unsupported-encoding");

  const bareUtf32Be = decodeWrapperBytes(Uint8Array.from([0x00, 0x00, 0xfe, 0xff]));
  assert.equal(bareUtf32Be.ok, false);
  assert.equal(bareUtf32Be.reasonCode, "unsupported-encoding");
});
