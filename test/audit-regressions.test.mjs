import test from "node:test";
import assert from "node:assert/strict";

import { analyzeQuery } from "../src/inspect.mjs";
import { formatJsonReport, sanitizeForTerminalText } from "../src/report.mjs";

function inspectLink(target) {
  const link = "C:\\probe\\tool.cmd";
  const touched = [];
  const report = analyzeQuery({
    query: { mode: "file", value: link },
    workingDirectory: "C:\\probe",
    discoveryFs: {
      probeDirectory: () => ({ status: "directory", identityKey: "d", entries: null }),
      probeCandidateInDirectory: () => ({ exists: false }),
    },
    inspectionFs: {
      lstat(p) {
        touched.push(p);
        const kind = p === link ? "symlink" : "file";
        return { ok: true, kind, size: 0, dev: 1, ino: 0, mtimeMs: 1 };
      },
      readlink: () => ({ ok: true, target }),
      realpath: (p) => ({ ok: true, realPath: p }),
      readBoundedFile: () => ({ ok: true, bytes: Buffer.alloc(0), bytesConsumed: 0 }),
    },
  });
  return { report, touched, link };
}

for (const target of ["\\\\evil\\share\\x.cmd", "//evil/share/x.cmd", "\\\\.\\pipe\\x",
  "\\\\?\\UNC\\evil\\share\\x.cmd", "\\??\\GLOBALROOT\\x", "\\\\?\\Volume{0}\\x.cmd"]) {
  test(`symlink target is not probed: ${target}`, () => {
    const { report, touched, link } = inspectLink(target);
    assert.deepEqual(touched.filter((p) => p !== link), []);
    assert.match(JSON.stringify(report), /discovery-incomplete/);
    assert.equal(report.exitCode, 2);
  });
}

test("ordinary drive targets are still followed", () => {
  for (const target of ["C:\\bin\\x.cmd", "\\\\?\\C:\\bin\\x.cmd", "x.cmd"]) {
    const { touched, link } = inspectLink(target);
    assert.ok(touched.some((p) => p !== link), target);
  }
});

test("Arabic letter mark and tag characters are escaped in text and JSON", () => {
  const raw = "a\u061cb\u{e0001}c\u{e0041}";
  assert.equal(sanitizeForTerminalText(raw), "a\\u061cb\\udb40\\udc01c\\udb40\\udc41");
  const json = formatJsonReport({ raw });
  assert.doesNotMatch(json, /\u061c|[\u{e0000}-\u{e007f}]/u);
  assert.equal(JSON.parse(json).raw, raw);
});
