// Candidate launcher discovery under explicit PATH/PATHEXT environment (contract v2).
import fs from "node:fs";
import path from "node:path";

export const DISCOVERY_LIMITS = Object.freeze({
  MAX_NONEMPTY_PATH_TOKENS: 512,
  MAX_NONEMPTY_PATHEXT_TOKENS: 32,
  MAX_RETAINED_CANDIDATES: 256,
});

export const DEFAULT_PATHEXT = Object.freeze([".COM", ".EXE", ".BAT", ".CMD"]);

const VALID_PATHEXT_TOKEN_RE = /^\.[A-Za-z0-9]+$/;
const UNEXPANDED_PERCENT_VAR_RE = /%[^%\r\n]+%/;
const DRIVE_ABSOLUTE_RE = /^[A-Za-z]:[\\/]/;
const DRIVE_RELATIVE_RE = /^[A-Za-z]:(?![\\/])/;
const ROOTED_NO_DRIVE_RE = /^[\\/](?![\\/])/;
const UNC_SHARE_ROOT_RE = /^\\\\[^\\/?*<>|]+\\[^\\/?*<>|]+/;
const DEVICE_NAMESPACE_RE = /^\\\\[?.]\\/;

function trimAsciiSpaceTab(str) {
  let start = 0;
  let end = str.length;
  while (start < end) {
    const c = str.charCodeAt(start);
    if (c !== 0x20 && c !== 0x09) break;
    start += 1;
  }
  while (end > start) {
    const c = str.charCodeAt(end - 1);
    if (c !== 0x20 && c !== 0x09) break;
    end -= 1;
  }
  return str.slice(start, end);
}

function getEnvValue(env, keyUpper) {
  if (!env || typeof env !== "object") {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(env, keyUpper)) {
    return env[keyUpper];
  }
  for (const k of Object.keys(env)) {
    if (k.toUpperCase() === keyUpper) {
      return env[k];
    }
  }
  return undefined;
}

const KNOWN_EXECUTABLE_EXTENSIONS = new Set([
  ".COM",
  ".EXE",
  ".BAT",
  ".CMD",
  ".PS1",
  ".VBS",
  ".VBE",
  ".JS",
  ".JSE",
  ".WSF",
  ".WSH",
  ".MSC",
]);

export function hasExplicitExtension(commandName) {
  const dotIdx = commandName.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx >= commandName.length - 1) {
    return false;
  }
  return KNOWN_EXECUTABLE_EXTENSIONS.has(commandName.slice(dotIdx).toUpperCase());
}

export function resolveSymlinkTargetWindows(linkPath, rawLinkTarget) {
  let cleaned = rawLinkTarget;
  if (cleaned.startsWith("\\\\?\\UNC\\")) {
    cleaned = "\\\\" + cleaned.slice(8);
  } else if (cleaned.startsWith("\\\\?\\")) {
    cleaned = cleaned.slice(4);
  }
  if (
    /^[A-Za-z]:[\\/]/.test(cleaned) ||
    cleaned.startsWith("\\\\")
  ) {
    return path.win32.normalize(cleaned);
  }
  if (/^[\\/](?![\\/])/.test(cleaned)) {
    const parsed = path.win32.parse(linkPath);
    return path.win32.normalize(parsed.root + cleaned.slice(1));
  }
  return path.win32.resolve(path.win32.dirname(linkPath), cleaned);
}

// A link found in an untrusted directory must not steer probes to a device
// namespace or to a network share other than the one the link already lives on.
export function isBlockedLinkTarget(linkPath, rawLinkTarget) {
  let target = rawLinkTarget.replace(/\//g, "\\");
  if (/^\\\\\?\\UNC\\/i.test(target)) {
    target = "\\\\" + target.slice(8);
  } else if (/^(\\\\\?|\\\?\?)\\/.test(target)) {
    target = target.slice(4);
    if (!/^[A-Za-z]:\\/.test(target)) return true;
  }
  if (DEVICE_NAMESPACE_RE.test(target)) return true;
  if (!target.startsWith("\\\\")) return false;
  const share = (value) => value.replace(/\//g, "\\").toLowerCase().split("\\").slice(0, 4).join("\\");
  return share(target) !== share(linkPath);
}

// Detects links to directories without letting the OS follow a blocked target.
function linkPointsToDirectory(linkPath) {
  let current = linkPath;
  for (let hop = 0; hop < 16; hop += 1) {
    const st = fs.lstatSync(current);
    if (!st.isSymbolicLink()) return st.isDirectory();
    const raw = fs.readlinkSync(current, "utf8");
    if (isBlockedLinkTarget(current, raw)) return false;
    current = resolveSymlinkTargetWindows(current, raw);
  }
  return false;
}

export function classifyWindowsPathToken(unquotedToken, workingDirectory) {
  // Normalize separators before lexical checks so mixed spellings cannot hide
  // device namespaces or misclassify an absolute UNC path as relative.
  const token = unquotedToken.replace(/\//g, "\\");
  if (DEVICE_NAMESPACE_RE.test(token)) {
    return { ok: false, reasonCode: "discovery-incomplete" };
  }
  if (token.startsWith("\\\\")) {
    if (!UNC_SHARE_ROOT_RE.test(token)) {
      return { ok: false, reasonCode: "discovery-incomplete" };
    }
    return {
      ok: true,
      resolvedPath: path.win32.normalize(token),
      isRelative: false,
    };
  }
  if (DRIVE_ABSOLUTE_RE.test(token)) {
    return {
      ok: true,
      resolvedPath: path.win32.normalize(token),
      isRelative: false,
    };
  }
  if (DRIVE_RELATIVE_RE.test(token)) {
    return { ok: false, reasonCode: "discovery-incomplete" };
  }
  if (ROOTED_NO_DRIVE_RE.test(token)) {
    return { ok: false, reasonCode: "discovery-incomplete" };
  }
  return {
    ok: true,
    resolvedPath: path.win32.resolve(workingDirectory, token),
    isRelative: true,
  };
}

export function parsePathextPolicy(rawPathext, maxNonemptyTokens = DISCOVERY_LIMITS.MAX_NONEMPTY_PATHEXT_TOKENS) {
  const incompleteReasons = new Set();
  const infoEvents = [];

  if (rawPathext === null || rawPathext === undefined || rawPathext === "") {
    infoEvents.push({
      reasonCode: "pathext-default-used",
      message: "PATHEXT is unset or empty; using product default (.COM, .EXE, .BAT, .CMD).",
    });
    return {
      extensions: DEFAULT_PATHEXT.map((ext, idx) => ({
        ext,
        pathextIndex: idx,
      })),
      defaultUsed: true,
      powerShellSupplement: true,
      consideredNonemptyTokens: 0,
      firstUninspectedRawIndex: null,
      incompleteReasons,
      infoEvents,
    };
  }

  const rawTokens = String(rawPathext).split(";");
  const trimmedTokens = rawTokens.map((t) => trimAsciiSpaceTab(t));
  const hasAnyNonempty = trimmedTokens.some((t) => t.length > 0);

  if (!hasAnyNonempty) {
    infoEvents.push({
      reasonCode: "pathext-default-used",
      message: "PATHEXT contains only separators or whitespace; using product default (.COM, .EXE, .BAT, .CMD).",
    });
    return {
      extensions: DEFAULT_PATHEXT.map((ext, idx) => ({
        ext,
        pathextIndex: idx,
      })),
      defaultUsed: true,
      powerShellSupplement: true,
      consideredNonemptyTokens: 0,
      firstUninspectedRawIndex: null,
      incompleteReasons,
      infoEvents,
    };
  }

  const extensions = [];
  const seenUpper = new Set();
  let consideredNonemptyTokens = 0;
  let firstUninspectedRawIndex = null;
  const ignoredIndices = [];

  for (let rawIdx = 0; rawIdx < trimmedTokens.length; rawIdx += 1) {
    const token = trimmedTokens[rawIdx];
    if (token.length === 0) {
      ignoredIndices.push(rawIdx);
      continue;
    }

    if (consideredNonemptyTokens >= maxNonemptyTokens) {
      incompleteReasons.add("inspection-limit");
      firstUninspectedRawIndex = rawIdx;
      break;
    }

    consideredNonemptyTokens += 1;

    if (!VALID_PATHEXT_TOKEN_RE.test(token)) {
      incompleteReasons.add("discovery-incomplete");
      continue;
    }

    const upper = token.toUpperCase();
    if (seenUpper.has(upper)) {
      ignoredIndices.push(rawIdx);
      continue;
    }

    seenUpper.add(upper);
    extensions.push({
      ext: upper,
      pathextIndex: rawIdx,
    });
  }

  if (ignoredIndices.length > 0) {
    infoEvents.push({
      reasonCode: "pathext-entry-ignored",
      indices: ignoredIndices,
      message: `Ignored ${ignoredIndices.length} empty or duplicate PATHEXT token(s).`,
    });
  }

  return {
    extensions,
    defaultUsed: false,
    powerShellSupplement: !seenUpper.has(".PS1"),
    consideredNonemptyTokens,
    firstUninspectedRawIndex,
    incompleteReasons,
    infoEvents,
  };
}

export function createRealDiscoveryFs() {
  return {
    probeDirectory(dirPath) {
      let stat;
      try {
        stat = fs.statSync(dirPath);
      } catch (err) {
        if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
          return { status: "missing", identityKey: null, entries: null };
        }
        if (err && (err.code === "EACCES" || err.code === "EPERM")) {
          return { status: "access-denied", identityKey: null, entries: null };
        }
        return { status: "read-failed", identityKey: null, entries: null };
      }

      if (!stat.isDirectory()) {
        return { status: "not-directory", identityKey: null, entries: null };
      }

      let entries;
      try {
        entries = fs.readdirSync(dirPath);
      } catch (err) {
        if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
          return { status: "filesystem-changed", identityKey: null, entries: null };
        }
        if (err && (err.code === "EACCES" || err.code === "EPERM")) {
          return { status: "access-denied", identityKey: null, entries: null };
        }
        return { status: "read-failed", identityKey: null, entries: null };
      }

      let identityKey = null;
      try {
        identityKey = fs.realpathSync.native(dirPath);
      } catch {
        identityKey = null;
      }

      return {
        status: "directory",
        identityKey,
        entries,
      };
    },

    probeCandidateInDirectory(dirRecord, fileName) {
      // Match against directory listing to preserve actual on-disk casing on Windows.
      let matchedName = null;
      if (Array.isArray(dirRecord.entries)) {
        if (dirRecord.entries.includes(fileName)) {
          matchedName = fileName;
        } else if (process.platform === "win32") {
          const targetLower = fileName.toLowerCase();
          for (const entry of dirRecord.entries) {
            if (entry.toLowerCase() === targetLower) {
              matchedName = entry;
              break;
            }
          }
        }
        if (matchedName === null) {
          return { exists: false };
        }
      } else {
        matchedName = fileName;
      }

      const fullPath = path.win32.join(dirRecord.path, matchedName);
      let lstat;
      try {
        lstat = fs.lstatSync(fullPath);
      } catch (err) {
        if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
          return { exists: false };
        }
        if (err && (err.code === "EACCES" || err.code === "EPERM")) {
          return { exists: false, errorReason: "access-denied", errorPath: fullPath };
        }
        return { exists: false, errorReason: "read-failed", errorPath: fullPath };
      }

      if (lstat.isDirectory()) {
        return { exists: false };
      }

      // Directory symlinks/junctions are not launcher files.
      if (lstat.isSymbolicLink()) {
        try {
          if (linkPointsToDirectory(fullPath)) {
            return { exists: false };
          }
        } catch {
          // Broken symlink or unreadable symlink target: retain as candidate so inspect reports it accurately.
        }
      } else if (!lstat.isFile()) {
        return { exists: false };
      }

      return {
        exists: true,
        candidatePath: fullPath,
      };
    },
  };
}

export function discoverCandidates({
  query,
  workingDirectory,
  env = process.env,
  fsAdapter = createRealDiscoveryFs(),
  limits = DISCOVERY_LIMITS,
}) {
  const maxPathTokens =
    limits.MAX_NONEMPTY_PATH_TOKENS ?? DISCOVERY_LIMITS.MAX_NONEMPTY_PATH_TOKENS;
  const maxPathextTokens =
    limits.MAX_NONEMPTY_PATHEXT_TOKENS ?? DISCOVERY_LIMITS.MAX_NONEMPTY_PATHEXT_TOKENS;
  const maxCandidates =
    limits.MAX_RETAINED_CANDIDATES ?? DISCOVERY_LIMITS.MAX_RETAINED_CANDIDATES;

  if (query.mode === "file") {
    const cls = classifyWindowsPathToken(query.value, workingDirectory);
    if (!cls.ok) {
      return {
        fatalError: {
          reasonCode: "invalid-arguments",
          stage: "arguments",
          message: "Unsupported drive-relative or root-without-drive file path.",
        },
      };
    }
    return {
      fatalError: null,
      candidates: [
        {
          path: cls.resolvedPath,
          origins: [
            {
              source: "explicit",
              pathIndex: null,
              extensionSource: "exact",
              pathextIndex: null,
            },
          ],
        },
      ],
      discoveryCoverage: {
        complete: true,
        reasons: [],
      },
      findings: [],
      diagnostics: {
        pathextConsulted: false,
      },
    };
  }

  // query.mode === "name"
  const commandName = query.value;
  const explicitExt = hasExplicitExtension(commandName);
  const incompleteReasons = new Set();
  const findings = [];

  let pathextInfo = null;
  if (!explicitExt) {
    const rawPathext = getEnvValue(env, "PATHEXT");
    pathextInfo = parsePathextPolicy(rawPathext, maxPathextTokens);
    for (const r of pathextInfo.incompleteReasons) {
      incompleteReasons.add(r);
    }
    if (pathextInfo.incompleteReasons.has("discovery-incomplete")) {
      findings.push({
        reasonCode: "discovery-incomplete",
        level: "incomplete",
        stage: "discovery",
        message: "One or more PATHEXT tokens are malformed and were skipped.",
        path: null,
      });
    }
    if (pathextInfo.incompleteReasons.has("inspection-limit")) {
      findings.push({
        reasonCode: "inspection-limit",
        level: "incomplete",
        stage: "discovery",
        message: `PATHEXT exceeded the ${maxPathextTokens} non-empty token limit.`,
        path: null,
      });
    }
    for (const info of pathextInfo.infoEvents) {
      findings.push({
        reasonCode: info.reasonCode,
        level: "info",
        stage: "discovery",
        message: info.message,
        path: null,
      });
    }
  }

  const rawPath = getEnvValue(env, "PATH");
  const directories = [];
  const dirByText = new Map();
  const entriesCacheByIdentity = new Map();
  const ignoredIndices = [];
  const skippedIndices = [];
  let inspectedNonemptyEntries = 0;
  let firstUninspectedPathRawIndex = null;

  if (rawPath === null || rawPath === undefined || rawPath === "") {
    findings.push({
      reasonCode: "path-list-empty",
      level: "info",
      stage: "discovery",
      message: "PATH is unset or empty.",
      path: null,
    });
  } else {
    const rawTokens = String(rawPath).split(";");
    let sawIncompletePathSyntax = false;
    let sawPathLimit = false;
    const dirErrorFindings = [];

    for (let rawIdx = 0; rawIdx < rawTokens.length; rawIdx += 1) {
      const trimmed = trimAsciiSpaceTab(rawTokens[rawIdx]);
      if (trimmed.length === 0) {
        ignoredIndices.push(rawIdx);
        continue;
      }

      if (inspectedNonemptyEntries >= maxPathTokens) {
        incompleteReasons.add("inspection-limit");
        firstUninspectedPathRawIndex = rawIdx;
        sawPathLimit = true;
        break;
      }

      inspectedNonemptyEntries += 1;

      let unquoted = trimmed;
      if (
        unquoted.length >= 2 &&
        unquoted.startsWith('"') &&
        unquoted.endsWith('"') &&
        !unquoted.slice(1, -1).includes('"')
      ) {
        unquoted = unquoted.slice(1, -1);
      }

      if (unquoted.length === 0) {
        ignoredIndices.push(rawIdx);
        continue;
      }

      if (unquoted.includes('"') || UNEXPANDED_PERCENT_VAR_RE.test(unquoted)) {
        incompleteReasons.add("discovery-incomplete");
        skippedIndices.push(rawIdx);
        sawIncompletePathSyntax = true;
        continue;
      }

      const classified = classifyWindowsPathToken(unquoted, workingDirectory);
      if (!classified.ok) {
        incompleteReasons.add(classified.reasonCode);
        skippedIndices.push(rawIdx);
        sawIncompletePathSyntax = true;
        continue;
      }

      const resolvedDir = classified.resolvedPath;
      if (dirByText.has(resolvedDir)) {
        dirByText.get(resolvedDir).origins.push(rawIdx);
        ignoredIndices.push(rawIdx);
        continue;
      }

      const probe = fsAdapter.probeDirectory(resolvedDir);
      if (probe.status === "missing" || probe.status === "not-directory") {
        ignoredIndices.push(rawIdx);
        continue;
      }
      if (
        probe.status === "access-denied" ||
        probe.status === "read-failed" ||
        probe.status === "filesystem-changed"
      ) {
        incompleteReasons.add(probe.status);
        dirErrorFindings.push({
          reasonCode: probe.status,
          level: "incomplete",
          stage: "discovery",
          message: `Could not inspect PATH directory at index ${rawIdx} (${probe.status}).`,
          path: resolvedDir,
        });
        continue;
      }

      // Do not merge distinct resolved PATH strings by storage identity:
      // junctions or directory symlinks (e.g. a\bin and b\bin -> storage\bin)
      // carry distinct launcher invocation bases (%~dp0 / $basedir).
      let cachedEntries = probe.entries ?? null;
      if (probe.identityKey !== null) {
        if (cachedEntries === null && entriesCacheByIdentity.has(probe.identityKey)) {
          cachedEntries = entriesCacheByIdentity.get(probe.identityKey);
        } else if (cachedEntries !== null) {
          entriesCacheByIdentity.set(probe.identityKey, cachedEntries);
        }
      }

      const record = {
        path: resolvedDir,
        identityKey: probe.identityKey ?? null,
        entries: cachedEntries,
        origins: [rawIdx],
        isRelative: classified.isRelative,
      };
      directories.push(record);
      dirByText.set(resolvedDir, record);
    }

    if (ignoredIndices.length > 0) {
      findings.push({
        reasonCode: "path-entry-ignored",
        level: "info",
        stage: "discovery",
        message: `Ignored ${ignoredIndices.length} empty, missing, non-directory, or duplicate PATH entry(s).`,
        path: null,
      });
    }
    if (sawIncompletePathSyntax) {
      findings.push({
        reasonCode: "discovery-incomplete",
        level: "incomplete",
        stage: "discovery",
        message: "Skipped one or more ambiguous or unsupported PATH entries.",
        path: null,
      });
    }
    if (sawPathLimit) {
      findings.push({
        reasonCode: "inspection-limit",
        level: "incomplete",
        stage: "discovery",
        message: `PATH exceeded the ${maxPathTokens} non-empty entry limit.`,
        path: null,
      });
    }
    findings.push(...dirErrorFindings);
  }

  // Build probe suffix list
  const suffixes = [{ suffix: "", extensionSource: "exact", pathextIndex: null }];
  if (!explicitExt && pathextInfo) {
    for (const extItem of pathextInfo.extensions) {
      suffixes.push({
        suffix: extItem.ext,
        extensionSource: "pathext",
        pathextIndex: extItem.pathextIndex,
      });
    }
    if (pathextInfo.powerShellSupplement) {
      suffixes.push({
        suffix: ".PS1",
        extensionSource: "powershell-script",
        pathextIndex: null,
      });
    }
  }

  const candidates = [];
  const candidateByPath = new Map();
  let omittedCandidateCount = 0;
  let hitCandidateLimit = false;

  outerLoop: for (const dirRecord of directories) {
    for (const probeSpec of suffixes) {
      const probeName = commandName + probeSpec.suffix;
      const probeRes = fsAdapter.probeCandidateInDirectory(dirRecord, probeName);

      if (probeRes.errorReason) {
        incompleteReasons.add(probeRes.errorReason);
        findings.push({
          reasonCode: probeRes.errorReason,
          level: "incomplete",
          stage: "discovery",
          message: `Failed to stat candidate in PATH directory (${probeRes.errorReason}).`,
          path: probeRes.errorPath ?? dirRecord.path,
        });
        continue;
      }

      if (!probeRes.exists) {
        continue;
      }

      const candPath = probeRes.candidatePath;
      const newOrigins = dirRecord.origins.map((pIdx) => ({
        source: "path",
        pathIndex: pIdx,
        extensionSource: probeSpec.extensionSource,
        pathextIndex: probeSpec.pathextIndex,
      }));

      if (candidateByPath.has(candPath)) {
        const existingCand = candidateByPath.get(candPath);
        for (const no of newOrigins) {
          const dupOrigin = existingCand.origins.some(
            (o) =>
              o.source === no.source &&
              o.pathIndex === no.pathIndex &&
              o.extensionSource === no.extensionSource &&
              o.pathextIndex === no.pathextIndex
          );
          if (!dupOrigin) {
            existingCand.origins.push(no);
          }
        }
        continue;
      }

      if (candidates.length >= maxCandidates) {
        omittedCandidateCount += 1;
        hitCandidateLimit = true;
        incompleteReasons.add("inspection-limit");
        break outerLoop;
      }

      const candidateRecord = {
        path: candPath,
        origins: newOrigins,
      };
      candidates.push(candidateRecord);
      candidateByPath.set(candPath, candidateRecord);
    }
  }

  if (hitCandidateLimit) {
    findings.push({
      reasonCode: "inspection-limit",
      level: "incomplete",
      stage: "discovery",
      message: `Candidate count exceeded the ${maxCandidates} unique candidate limit.`,
      path: null,
    });
  }

  const sortedReasons = Array.from(incompleteReasons).sort();

  return {
    fatalError: null,
    candidates,
    discoveryCoverage: {
      complete: sortedReasons.length === 0,
      reasons: sortedReasons,
    },
    findings,
    diagnostics: {
      directories: directories.map((d) => d.path),
      directoryOrigins: directories.map((d) => d.origins),
      ignoredIndices,
      skippedIndices,
      inspectedNonemptyEntries,
      firstUninspectedPathRawIndex,
      pathextConsulted: !explicitExt,
      pathext: pathextInfo
        ? {
            extensions: pathextInfo.extensions.map((e) => e.ext),
            sourceIndices: pathextInfo.extensions.map((e) => e.pathextIndex),
            defaultUsed: pathextInfo.defaultUsed,
            powerShellSupplement: pathextInfo.powerShellSupplement,
            consideredNonemptyTokens: pathextInfo.consideredNonemptyTokens,
            firstUninspectedRawIndex: pathextInfo.firstUninspectedRawIndex,
          }
        : null,
      retainedCandidates: candidates.length,
      omittedCandidateCount,
    },
  };
}
