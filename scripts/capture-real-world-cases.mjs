// Capture Windows command-resolution evidence without executing launchers or targets.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") throw new Error("This evidence capture requires Windows.");
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = path.join(repo, "test", "fixtures");
const cli = path.join(repo, "bin", "whichfile.mjs");
const system = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const where = path.join(system, "where.exe");
const powershell = path.join(system, "WindowsPowerShell", "v1.0", "powershell.exe");
const parent = fs.realpathSync(os.tmpdir());
const scratch = fs.mkdtempSync(path.join(parent, "whichfile-real-world-"));
const userHome = os.homedir();

function escapeRe(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeText(value) {
  if (typeof value !== "string") return value;
  let out = value.replace(/\r\n/g, "\n");
  const replacements = [
    [scratch, "<TEMP>\\whichfile-real-world"],
    [scratch.replace(/\\/g, "\\\\"), "<TEMP>\\\\whichfile-real-world"],
    [repo, "<REPO>"],
    [repo.replace(/\\/g, "\\\\"), "<REPO>"],
    [userHome, "<USER_HOME>"],
    [userHome.replace(/\\/g, "\\\\"), "<USER_HOME>"],
  ];
  for (const [needle, label] of replacements) {
    if (needle) out = out.replace(new RegExp(escapeRe(needle), "gi"), label);
  }
  out = out.replace(/(WindowsApps\\\\)[^\\"\s]+/gi, "$1<redacted-package>");
  out = out.replace(/(WindowsApps\\)[^\\"\s]+/gi, "$1<redacted-package>");
  return out;
}

function sanitizeValue(value) {
  if (typeof value === "string") return sanitizeText(value);
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitizeValue(v)]));
  }
  return value;
}

function run(file, args, env) {
  const result = spawnSync(file, args, {
    cwd: scratch, env, encoding: "utf8", timeout: 20000, maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr };
}

function materialize(directory, command, { script = true, ps1 = false } = {}) {
  fs.mkdirSync(directory, { recursive: true });
  fs.copyFileSync(path.join(fixtures, "example.cmd"), path.join(directory, `${command}.cmd`));
  if (ps1) fs.copyFileSync(path.join(fixtures, "example.ps1"), path.join(directory, `${command}.ps1`));
  if (script) {
    const target = path.join(directory, "node_modules", "example", "bin", "cli.js");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(fixtures, "synthetic-input", "cli.js"), target);
  }
}

function markers(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? markers(full) : entry.name === "WHICHFILE_FIXTURE_EXECUTED" ? [full] : [];
  });
}

try {
  const healthy = path.join(scratch, "healthy");
  const broken = path.join(scratch, "broken");
  const first = path.join(scratch, "install-one");
  const second = path.join(scratch, "install-two");
  materialize(healthy, "wf-healthy", { ps1: true });
  materialize(broken, "wf-broken", { script: false });
  materialize(first, "wf-conflict");
  materialize(second, "wf-conflict");
  const cases = [
    { name: "wf-healthy", title: "Healthy npm shim pair", kind: "controlled on-disk reproduction", path: healthy, expected: [0, 2, 1] },
    { name: "wf-broken", title: "npm shim with missing script target", kind: "controlled on-disk reproduction", path: broken, expected: [1, 1, 0] },
    { name: "wf-conflict", title: "Two installations in PATH", kind: "controlled on-disk reproduction", path: `${first};${second}`, expected: [0, 2, 2] },
    { name: "node", title: "Installed Node executable", kind: "actual installed command" },
    { name: "npm", title: "Installed dynamic npm launcher", kind: "actual installed command" },
    { name: "npx", title: "Installed dynamic npx launcher", kind: "actual installed command" },
  ];
  const evidence = {
    capturedAt: new Date().toISOString(), nodeVersion: process.version,
    platform: process.platform, os: `${os.type()} ${os.release()} ${os.arch()}`,
    repositoryBase: "23128ab", sourceState: "local repository working tree",
    sourceSha256: Object.fromEntries(["package.json", "bin/whichfile.mjs", "src/discover.mjs", "src/inspect.mjs", "src/report.mjs", "src/wrappers.mjs"].map((name) => [
      name, createHash("sha256").update(fs.readFileSync(path.join(repo, name))).digest("hex"),
    ])),
    workingDirectory: scratch,
    wrappersExecuted: false, cases: [],
  };
  for (const c of cases) {
    assert.match(c.name, /^[a-z0-9-]+$/);
    const env = c.path ? { ...process.env, PATH: c.path, PATHEXT: ".EXE;.CMD" } : { ...process.env };
    // Only trusted discovery tools and the inspector are executed, never c.name.
    const whereResult = run(where, [c.name], env);
    const psScript = `$ErrorActionPreference='Stop'; $items=@(Get-Command -Name '${c.name}' -All | Select-Object Name,@{Name='CommandType';Expression={$_.CommandType.ToString()}},Path); ConvertTo-Json -InputObject $items -Compress`;
    const getCommand = run(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", psScript], env);
    const text = run(process.execPath, [cli, c.name], env);
    const json = run(process.execPath, [cli, c.name, "--json"], env);
    const report = JSON.parse(json.stdout);
    assert.equal(report.schemaVersion, 2);
    assert.equal(text.exitCode, json.exitCode);
    assert.equal(report.exitCode, json.exitCode);
    assert.equal(whereResult.exitCode, 0);
    assert.equal(getCommand.exitCode, 0);
    if (c.expected) assert.deepEqual([report.exitCode, report.candidates.length, report.targetGroups.length], c.expected);
    const markerFiles = markers(scratch);
    assert.deepEqual(markerFiles, []);
    evidence.cases.push({
      command: c.name, title: c.title, kind: c.kind,
      pathOverride: c.path || null, pathextOverride: c.path ? ".EXE;.CMD" : null,
      whereCommand: { executable: where, args: [c.name], ...whereResult },
      getCommand: { executable: powershell, script: psScript, ...getCommand },
      whichfile: { executable: process.execPath, args: [cli, c.name], text, json, report },
      executionMarkers: markerFiles,
    });
  }
  assert.deepEqual(markers(scratch), []);
  const evidenceDir = path.join(repo, "docs", "evidence");
  fs.mkdirSync(evidenceDir, { recursive: true });
  const sanitizedEvidence = sanitizeValue(evidence);
  fs.writeFileSync(path.join(evidenceDir, "real-world-cases.json"), JSON.stringify(sanitizedEvidence, null, 2) + "\n");
  const lines = [
    "# Real Windows command-resolution cases", "",
    `Captured: ${sanitizedEvidence.capturedAt}. Host: ${sanitizedEvidence.os}. Node: ${sanitizedEvidence.nodeVersion}.`, "",
    "These are measured outputs, not illustrative transcripts. The first three cases are disposable on-disk reproductions using byte-identical copies of the pinned npm/cmd-shim fixtures. They do not describe broken or conflicting installations on the host. The final three commands are the host's actual installed node, npm, and npx commands.", "",
    "Only node running whichfile, the system where.exe, and Windows PowerShell running Get-Command metadata queries were executed. No inspected launcher or target was executed, imported, or dot-sourced. PowerShell profiles were disabled. Controlled PATH/PATHEXT overrides applied only to child processes.", "",
    `The disposable working directory was sanitized as ${sanitizedEvidence.workingDirectory} and removed after capture. Local user/repo paths and WindowsApps package identifiers are redacted. Re-run with node scripts/capture-real-world-cases.mjs on Windows to regenerate local raw JSON evidence at docs/evidence/real-world-cases.json (gitignored); paths, PATH contents, and installed versions may differ.`, "",
    "The whichfile blocks below are verbatim sanitized excerpts of the three diagnosis lines from actual text output.", "",
  ];
  for (const c of sanitizedEvidence.cases) {
    const report = c.whichfile.report;
    const diagnosis = c.whichfile.text.stdout.split(/\r?\n/).filter((line) => /^(Diagnosis:|First broken chain:|Coverage:)/.test(line)).join("\n");
    lines.push(`## ${c.title}: ${c.command}`, "", `Source: ${c.kind}.`, "");
    if (c.pathOverride) lines.push(`Child PATH: ${c.pathOverride}. Child PATHEXT: ${c.pathextOverride}.`, "");
    lines.push(`where.exe ${c.command} (exit ${c.whereCommand.exitCode}):`, "", "```text", c.whereCommand.stdout.trimEnd(), "```", "");
    lines.push(`Get-Command -All ${c.command}, selected Name/CommandType/Path as JSON (exit ${c.getCommand.exitCode}):`, "", "```json", c.getCommand.stdout.trimEnd(), "```", "");
    lines.push(`node bin/whichfile.mjs ${c.command} (exit ${report.exitCode}):`, "", "```text", diagnosis, "```", "");
    if (c.command === "wf-healthy") lines.push("Both discovery tools locate launchers. whichfile additionally confirms that two launchers share one existing script target. Missing local node.exe is reported as runtime external under Option A, without resolving the bare fallback.", "");
    if (c.command === "wf-broken") lines.push("Both discovery tools still succeed because the launcher exists. whichfile reports the missing script target, identifies the first broken hop, and exits 1.", "");
    if (c.command === "wf-conflict") lines.push("The discovery tools list both launcher locations. whichfile additionally confirms two physically distinct script target groups. Multiple targets are informational, so this complete inspection exits 0.", "");
    if (["npm", "npx"].includes(c.command)) {
      const messages = report.findings.filter((f) => f.message.startsWith("Matches dynamic npm/npx launcher pattern")).map((f) => f.message);
      if (messages.length) lines.push("Measured dynamic-launcher explanation:", "", "```text", [...new Set(messages)].join("\n"), "```", "");
      lines.push("The installed launcher is not a pinned static cmd-shim template. Target and runtime selection remain unknown, coverage is partial, and no runtime prefix lookup is executed.", "");
    }
  }
  lines.push("## Interpretation limits", "", "Target-group counts describe confirmed script groups only, not all executables or unknown targets. The first broken chain is selected in candidate order and then hop order, with a runtime-branch fallback; it is not a claim about a shell's preferred command. Complete coverage means complete within the documented static scope, not proof of launchability or safety.", "", "No execution marker was found in any disposable case directory before cleanup. The capture does not replace the explicit unit-test suite or the immutable fixture checksums.", "");
  fs.writeFileSync(path.join(repo, "docs", "real-world-cases.md"), lines.join("\n"));
  console.log(JSON.stringify({ cases: evidence.cases.length, executionMarkers: [], evidence: "docs/evidence/real-world-cases.json", document: "docs/real-world-cases.md" }));
} finally {
  const resolved = fs.realpathSync(scratch);
  assert.equal(path.dirname(resolved).toLowerCase(), parent.toLowerCase());
  assert.ok(path.basename(resolved).startsWith("whichfile-real-world-"));
  fs.rmSync(resolved, { recursive: true, force: true });
}
