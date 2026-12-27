// Bounded filesystem inspection, symlink/wrapper chain tracing, and contract v2 assembly.
import fs from "node:fs";
import path from "node:path";

import { DISCOVERY_LIMITS, discoverCandidates } from "./discover.mjs";
import {
  describeDynamicNpmLauncher,
  isSupportedWrapperExtension,
  normalizeDispatchExtension,
  parseWrapperBytes,
} from "./wrappers.mjs";

export const INSPECTION_LIMITS = Object.freeze({
  MAX_WRAPPER_BYTES: 64 * 1024,
  MAX_TOTAL_WRAPPER_BYTES: 4 * 1024 * 1024,
  MAX_CHAIN_HOPS: 16,
  ...DISCOVERY_LIMITS,
});

const NATIVE_TERMINAL_EXTENSIONS = new Set([".exe", ".com"]);

function mapFsErrorCode(err) {
  const code = err && err.code;
  if (code === "ENOENT") return "path-not-found";
  if (code === "ENOTDIR") return "not-a-file";
  if (code === "ELOOP") return "cycle-detected";
  if (code === "EACCES" || code === "EPERM") return "access-denied";
  return "read-failed";
}

function isNonZeroFileId(val) {
  if (val === null || val === undefined) return false;
  try {
    return BigInt(val) !== 0n;
  } catch {
    return false;
  }
}

function toBigIntDecimal(val) {
  return BigInt(val).toString(10);
}

export function createRealInspectionFs() {
  return {
    lstat(targetPath) {
      try {
        const st = fs.lstatSync(targetPath, { bigint: true });
        let kind = "other";
        if (st.isSymbolicLink()) kind = "symlink";
        else if (st.isFile()) kind = "file";
        else if (st.isDirectory()) kind = "directory";
        return {
          ok: true,
          kind,
          size: Number(st.size),
          dev: st.dev,
          ino: st.ino,
          mtimeNs: st.mtimeNs,
        };
      } catch (err) {
        return { ok: false, reasonCode: mapFsErrorCode(err) };
      }
    },

    readlink(linkPath) {
      try {
        const rawTarget = fs.readlinkSync(linkPath, "utf8");
        return { ok: true, target: rawTarget };
      } catch (err) {
        const mapped = mapFsErrorCode(err);
        return {
          ok: false,
          reasonCode: mapped === "path-not-found" ? "filesystem-changed" : mapped,
        };
      }
    },

    realpath(targetPath) {
      try {
        return { ok: true, realPath: fs.realpathSync.native(targetPath) };
      } catch (err) {
        return { ok: false, reasonCode: mapFsErrorCode(err) };
      }
    },

    readBoundedFile(filePath, maxFileBytes, remainingTotalBytes, expectedStat) {
      let fd;
      let total = 0;
      try {
        fd = fs.openSync(filePath, "r");
      } catch (err) {
        const mapped = mapFsErrorCode(err);
        return {
          ok: false,
          reasonCode: mapped === "path-not-found" ? "filesystem-changed" : mapped,
          bytesConsumed: 0,
        };
      }

      try {
        const stBefore = fs.fstatSync(fd, { bigint: true });
        if (!stBefore.isFile()) {
          return {
            ok: false,
            reasonCode: "filesystem-changed",
            bytesConsumed: 0,
          };
        }
        const beforeSize = Number(stBefore.size);
        if (
          expectedStat &&
          ((isNonZeroFileId(expectedStat.ino) &&
            isNonZeroFileId(stBefore.ino) &&
            (BigInt(expectedStat.ino) !== stBefore.ino ||
              BigInt(expectedStat.dev) !== stBefore.dev)) ||
            expectedStat.size !== beforeSize ||
            (expectedStat.mtimeNs !== undefined &&
              expectedStat.mtimeNs !== stBefore.mtimeNs))
        ) {
          return {
            ok: false,
            reasonCode: "filesystem-changed",
            bytesConsumed: 0,
          };
        }

        if (beforeSize > maxFileBytes || beforeSize > remainingTotalBytes) {
          return {
            ok: false,
            reasonCode: "inspection-limit",
            bytesConsumed: 0,
          };
        }

        const cap = Math.min(maxFileBytes, remainingTotalBytes) + 1;
        const chunks = [];

        while (total < cap) {
          const toRead = Math.min(16384, cap - total);
          const buf = Buffer.allocUnsafe(toRead);
          const n = fs.readSync(fd, buf, 0, toRead, null);
          if (n === 0) break;
          chunks.push(n === toRead ? buf : buf.subarray(0, n));
          total += n;
        }

        if (total > maxFileBytes || total > remainingTotalBytes) {
          return {
            ok: false,
            reasonCode: "inspection-limit",
            bytesConsumed: Math.min(total, remainingTotalBytes),
          };
        }

        const stAfter = fs.fstatSync(fd, { bigint: true });
        if (
          !stAfter.isFile() ||
          Number(stAfter.size) !== total ||
          stAfter.mtimeNs !== stBefore.mtimeNs
        ) {
          return {
            ok: false,
            reasonCode: "filesystem-changed",
            bytesConsumed: total,
          };
        }

        return {
          ok: true,
          bytes: chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total),
          bytesConsumed: total,
        };
      } catch (err) {
        return {
          ok: false,
          reasonCode: mapFsErrorCode(err),
          bytesConsumed: total,
        };
      } finally {
        try {
          fs.closeSync(fd);
        } catch {
          // Ignore close errors after read completion.
        }
      }
    },
  };
}

function resolveSymlinkTargetWindows(linkPath, rawLinkTarget) {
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

function computePhysicalFileIdKey(statInfo) {
  if (
    statInfo &&
    isNonZeroFileId(statInfo.dev) &&
    isNonZeroFileId(statInfo.ino)
  ) {
    return `fid:${toBigIntDecimal(statInfo.dev)}:${toBigIntDecimal(statInfo.ino)}`;
  }
  return null;
}

function computeTraceStatus(hasLimit, hasCycle, hasUnreadable, hasUnresolved, hasUnusable, hasMissing) {
  if (hasLimit) return "limited";
  if (hasCycle) return "cycle";
  if (hasUnreadable) return "unreadable";
  if (hasUnresolved) return "unresolved";
  if (hasUnusable) return "unusable";
  if (hasMissing) return "missing";
  return "resolved";
}

function describeReasonMessage(reasonCode, contextLabel) {
  switch (reasonCode) {
    case "launcher-missing":
      return "The requested launcher file does not exist.";
    case "target-missing":
      return `The referenced ${contextLabel || "target"} file does not exist.`;
    case "not-a-file":
      return `The referenced ${contextLabel || "path"} exists but is not a regular file.`;
    case "access-denied":
      return `Permission denied while inspecting ${contextLabel || "path"}.`;
    case "read-failed":
      return `I/O error while reading ${contextLabel || "path"}.`;
    case "filesystem-changed":
      return `Filesystem entry changed during inspection of ${contextLabel || "path"}.`;
    case "invalid-encoding":
      return "Wrapper bytes contain invalid UTF-8 or malformed UTF-16LE sequences.";
    case "unsupported-encoding":
      return "Wrapper uses an unsupported text encoding BOM (such as UTF-16BE or UTF-32).";
    case "unsupported-file-type":
      return "Launcher extension does not have a supported static wrapper grammar.";
    case "unsupported-line-endings":
      return "Wrapper mixes LF and CRLF line endings or uses bare CR.";
    case "template-mismatch":
      return "Wrapper does not match a supported static template.";
    case "invalid-target":
      return "Wrapper target slot falls outside the conservative relative path grammar.";
    case "inconsistent-targets":
      return "PowerShell shim target slots do not all reference the exact same path.";
    case "runtime-external":
      return "Local node.exe is absent; the bare Node fallback is recorded as external and not resolved in scope.";
    case "runtime-unresolved":
      return "Local Node runtime condition could not be determined.";
    case "cycle-detected":
      return "Launcher or symlink trace encountered a cycle.";
    case "inspection-limit":
      return "Inspection reached an operational size, hop, or entry budget.";
    case "identity-unresolved":
      return "Script target identity could not be confirmed for target grouping.";
    default:
      return `Inspection noted ${reasonCode}.`;
  }
}

export function buildFatalReport({ reasonCode, stage, message, query = null }) {
  return {
    schemaVersion: 2,
    query,
    coverage: {
      complete: false,
      reasons: [reasonCode],
    },
    nodes: [],
    candidates: [],
    targetGroups: [],
    findings: [],
    fatalError: {
      reasonCode,
      stage,
      message,
    },
    exitCode: 3,
  };
}

export function analyzeQuery({
  query,
  workingDirectory,
  env = process.env,
  discoveryFs,
  inspectionFs = createRealInspectionFs(),
  limits = INSPECTION_LIMITS,
}) {
  const maxWrapperBytes = limits.MAX_WRAPPER_BYTES ?? INSPECTION_LIMITS.MAX_WRAPPER_BYTES;
  const maxTotalBytes =
    limits.MAX_TOTAL_WRAPPER_BYTES ?? INSPECTION_LIMITS.MAX_TOTAL_WRAPPER_BYTES;
  const maxChainHops = limits.MAX_CHAIN_HOPS ?? INSPECTION_LIMITS.MAX_CHAIN_HOPS;

  const queryEnvelope = {
    mode: query.mode,
    value: query.value,
    workingDirectory,
  };

  const disc = discoverCandidates({
    query,
    workingDirectory,
    env,
    fsAdapter: discoveryFs,
    limits,
  });

  if (disc.fatalError) {
    return buildFatalReport({
      ...disc.fatalError,
      query: queryEnvelope,
    });
  }

  const nodes = [];
  const nodeShareMap = new Map();
  let totalBytesRead = 0;

  // Finding accumulator deduplicated by (stage, level, reasonCode, keyPathOrNode)
  const rawFindings = [];
  const findingKeyMap = new Map();

  function addFinding({ reasonCode, level, stage, message, candidateId = null, nodeIds = [], path: fPath = null, dedupeKey = null }) {
    const key = dedupeKey ?? `${stage}|${level}|${reasonCode}|${fPath ?? ""}|${nodeIds.join(",")}`;
    if (findingKeyMap.has(key)) {
      const existing = findingKeyMap.get(key);
      if (candidateId && !existing.candidateIds.includes(candidateId)) {
        existing.candidateIds.push(candidateId);
      }
      for (const nid of nodeIds) {
        if (nid && !existing.nodeIds.includes(nid)) {
          existing.nodeIds.push(nid);
        }
      }
      return existing;
    }
    const item = {
      reasonCode,
      level,
      stage,
      message,
      candidateIds: candidateId ? [candidateId] : [],
      nodeIds: nodeIds.filter(Boolean),
      path: fPath,
    };
    findingKeyMap.set(key, item);
    rawFindings.push(item);
    return item;
  }

  for (const df of disc.findings) {
    addFinding({
      reasonCode: df.reasonCode,
      level: df.level,
      stage: df.stage,
      message: df.message,
      path: df.path ?? null,
      dedupeKey: `discovery|${df.level}|${df.reasonCode}|${df.path ?? ""}`,
    });
  }

  function createNode(fields) {
    const node = {
      id: `n${nodes.length + 1}`,
      path: fields.path,
      invocationPath: fields.invocationPath,
      dispatchExtension: fields.dispatchExtension,
      realPath: fields.realPath,
      role: fields.role,
      kind: fields.kind,
      status: fields.status,
      templateId: fields.templateId,
      reasonCode: fields.reasonCode,
      targetNodeId: fields.targetNodeId ?? null,
    };
    nodes.push(node);
    return node;
  }

  // Follow symlinks for a script or runtime target (no wrapper parsing).
  function traceNonLauncherTarget(initialPath, role, hopCounter, candidateId) {
    const chainNodes = [];
    const activeKeys = new Map();
    let currentPath = initialPath;

    while (true) {
      const visitKey = `${role}|${currentPath}`;
      if (activeKeys.has(visitKey)) {
        const priorNode = activeKeys.get(visitKey);
        if (chainNodes.length > 0) {
          chainNodes[chainNodes.length - 1].targetNodeId = priorNode.id;
        }
        return {
          initialNode: chainNodes[0],
          terminalNode: priorNode,
          chainNodes,
          closedCycleEdge: true,
          outcome: "cycle",
          reasonCode: "cycle-detected",
          identityKey: null,
        };
      }

      const shareKey = `nonlauncher|${role}|${currentPath}`;
      const lst = inspectionFs.lstat(currentPath);

      if (!lst.ok) {
        if (lst.reasonCode === "path-not-found") {
          let node = nodeShareMap.get(`${shareKey}|missing`);
          if (!node) {
            node = createNode({
              path: currentPath,
              invocationPath: null,
              dispatchExtension: null,
              realPath: null,
              role,
              kind: role,
              status: "missing",
              templateId: null,
              reasonCode: "path-not-found",
            });
            nodeShareMap.set(`${shareKey}|missing`, node);
          }
          if (chainNodes.length > 0) {
            chainNodes[chainNodes.length - 1].targetNodeId = node.id;
          }
          chainNodes.push(node);
          return {
            initialNode: chainNodes[0],
            terminalNode: node,
            chainNodes,
            outcome: "missing",
            reasonCode: "path-not-found",
            identityKey: null,
          };
        }

        if (lst.reasonCode === "not-a-file") {
          const node = createNode({
            path: currentPath,
            invocationPath: null,
            dispatchExtension: null,
            realPath: null,
            role,
            kind: role,
            status: "not-a-file",
            templateId: null,
            reasonCode: "not-a-file",
          });
          if (chainNodes.length > 0) {
            chainNodes[chainNodes.length - 1].targetNodeId = node.id;
          }
          chainNodes.push(node);
          return {
            initialNode: chainNodes[0],
            terminalNode: node,
            chainNodes,
            outcome: "not-a-file",
            reasonCode: "not-a-file",
            identityKey: null,
          };
        }

        if (lst.reasonCode === "cycle-detected") {
          const node = createNode({
            path: currentPath,
            invocationPath: null,
            dispatchExtension: null,
            realPath: null,
            role,
            kind: role,
            status: "cycle",
            templateId: null,
            reasonCode: "cycle-detected",
          });
          if (chainNodes.length > 0) {
            chainNodes[chainNodes.length - 1].targetNodeId = node.id;
          }
          chainNodes.push(node);
          return {
            initialNode: chainNodes[0],
            terminalNode: node,
            chainNodes,
            outcome: "cycle",
            reasonCode: "cycle-detected",
            identityKey: null,
          };
        }

        const node = createNode({
          path: currentPath,
          invocationPath: null,
          dispatchExtension: null,
          realPath: null,
          role,
          kind: role,
          status: "unreadable",
          templateId: null,
          reasonCode: lst.reasonCode,
        });
        if (chainNodes.length > 0) {
          chainNodes[chainNodes.length - 1].targetNodeId = node.id;
        }
        chainNodes.push(node);
        return {
          initialNode: chainNodes[0],
          terminalNode: node,
          chainNodes,
          outcome: "unreadable",
          reasonCode: lst.reasonCode,
          identityKey: null,
        };
      }

      if (lst.kind === "symlink") {
        if (hopCounter.hops >= maxChainHops) {
          const limNode = createNode({
            path: currentPath,
            invocationPath: null,
            dispatchExtension: null,
            realPath: null,
            role,
            kind: "symlink",
            status: "limited",
            templateId: null,
            reasonCode: "inspection-limit",
          });
          if (chainNodes.length > 0) {
            chainNodes[chainNodes.length - 1].targetNodeId = limNode.id;
          }
          chainNodes.push(limNode);
          return {
            initialNode: chainNodes[0],
            terminalNode: limNode,
            chainNodes,
            outcome: "limited",
            reasonCode: "inspection-limit",
            identityKey: null,
          };
        }

        const rl = inspectionFs.readlink(currentPath);
        if (!rl.ok) {
          const errNode = createNode({
            path: currentPath,
            invocationPath: null,
            dispatchExtension: null,
            realPath: null,
            role,
            kind: "symlink",
            status: rl.reasonCode === "cycle-detected" ? "cycle" : "unreadable",
            templateId: null,
            reasonCode: rl.reasonCode,
          });
          if (chainNodes.length > 0) {
            chainNodes[chainNodes.length - 1].targetNodeId = errNode.id;
          }
          chainNodes.push(errNode);
          return {
            initialNode: chainNodes[0],
            terminalNode: errNode,
            chainNodes,
            outcome: rl.reasonCode === "cycle-detected" ? "cycle" : "unreadable",
            reasonCode: rl.reasonCode,
            identityKey: null,
          };
        }

        const symNode = createNode({
          path: currentPath,
          invocationPath: null,
          dispatchExtension: null,
          realPath: null,
          role,
          kind: "symlink",
          status: "present",
          templateId: null,
          reasonCode: null,
        });
        if (chainNodes.length > 0) {
          chainNodes[chainNodes.length - 1].targetNodeId = symNode.id;
        }
        chainNodes.push(symNode);
        activeKeys.set(visitKey, symNode);
        hopCounter.hops += 1;
        currentPath = resolveSymlinkTargetWindows(currentPath, rl.target);
        continue;
      }

      if (lst.kind !== "file") {
        const nfNode = createNode({
          path: currentPath,
          invocationPath: null,
          dispatchExtension: null,
          realPath: null,
          role,
          kind: role,
          status: "not-a-file",
          templateId: null,
          reasonCode: "not-a-file",
        });
        if (chainNodes.length > 0) {
          chainNodes[chainNodes.length - 1].targetNodeId = nfNode.id;
        }
        chainNodes.push(nfNode);
        return {
          initialNode: chainNodes[0],
          terminalNode: nfNode,
          chainNodes,
          outcome: "not-a-file",
          reasonCode: "not-a-file",
          identityKey: null,
        };
      }

      // Regular file: prefer exact 64-bit (dev, ino) file ID for physical identity;
      // equal realPath can prove alias equivalence, but unequal realPaths alone cannot prove distinct files.
      const rp = inspectionFs.realpath(currentPath);
      const realPath = rp.ok ? rp.realPath : null;
      const fileIdKey = computePhysicalFileIdKey(lst);
      const nodeCacheId = fileIdKey ?? (realPath ? `real:${realPath}` : null);
      const presentShareKey = nodeCacheId
        ? `${shareKey}|present|${nodeCacheId}`
        : null;

      let fileNode = presentShareKey ? nodeShareMap.get(presentShareKey) : null;
      if (!fileNode) {
        fileNode = createNode({
          path: currentPath,
          invocationPath: null,
          dispatchExtension: null,
          realPath,
          role,
          kind: role,
          status: "present",
          templateId: null,
          reasonCode: null,
        });
        if (presentShareKey) {
          nodeShareMap.set(presentShareKey, fileNode);
        }
      }

      if (chainNodes.length > 0) {
        chainNodes[chainNodes.length - 1].targetNodeId = fileNode.id;
      }
      chainNodes.push(fileNode);
      return {
        initialNode: chainNodes[0],
        terminalNode: fileNode,
        chainNodes,
        outcome: "present",
        reasonCode: null,
        fileIdKey,
        realPath,
      };
    }
  }

  const candidates = [];
  const candidateGroupingMeta = [];

  for (let cIdx = 0; cIdx < disc.candidates.length; cIdx += 1) {
    const discCand = disc.candidates[cIdx];
    const cid = `c${cIdx + 1}`;
    const traceNodeIds = [];
    const candIncompleteReasons = new Set();

    let hasLimit = false;
    let hasCycle = false;
    let hasUnreadable = false;
    let hasUnresolved = false;
    let hasUnusable = false;
    let hasMissing = false;

    let scriptTarget = {
      status: "not-applicable",
      rawReference: null,
      path: null,
      nodeId: null,
      reasonCode: null,
    };

    let runtime = {
      status: "not-applicable",
      selectedAlternative: null,
      alternatives: [],
      reasonCode: null,
    };

    let terminalScriptNodeForGrouping = null;
    let terminalScriptFileIdKey = null;
    let terminalScriptRealPath = null;

    const hopCounter = { hops: 0 };
    const activeLauncherVisits = new Map();

    let currentPhysicalPath = discCand.path;
    let currentInvocationPath = discCand.path;
    let currentDispatchExt = normalizeDispatchExtension(currentInvocationPath);
    let isInitialEntry = true;
    let prevLauncherNode = null;

    while (true) {
      const activeKey = `${currentPhysicalPath}|${currentInvocationPath}|${currentDispatchExt}`;
      if (activeLauncherVisits.has(activeKey)) {
        const cycleTargetNode = activeLauncherVisits.get(activeKey);
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = cycleTargetNode.id;
        }
        traceNodeIds.push(cycleTargetNode.id);
        hasCycle = true;
        candIncompleteReasons.add("cycle-detected");
        scriptTarget = {
          status: "unknown",
          rawReference: null,
          path: null,
          nodeId: null,
          reasonCode: "cycle-detected",
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: "cycle-detected",
        };
        addFinding({
          reasonCode: "cycle-detected",
          level: "incomplete",
          stage: "inspect",
          message: describeReasonMessage("cycle-detected"),
          candidateId: cid,
          nodeIds: [cycleTargetNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      const lst = inspectionFs.lstat(currentPhysicalPath);

      if (!lst.ok) {
        if (lst.reasonCode === "path-not-found") {
          const missNode = createNode({
            path: currentPhysicalPath,
            invocationPath: currentInvocationPath,
            dispatchExtension: currentDispatchExt,
            realPath: null,
            role: "launcher",
            kind: "unknown",
            status: "missing",
            templateId: null,
            reasonCode: "path-not-found",
          });
          if (prevLauncherNode) {
            prevLauncherNode.targetNodeId = missNode.id;
          }
          traceNodeIds.push(missNode.id);

          if (isInitialEntry && query.mode === "path") {
            // Unreachable: query.mode is "name" or "file"
          }

          if (isInitialEntry && query.mode === "name") {
            // Entry existed during discovery and disappeared before inspect!
            missNode.status = "unreadable";
            missNode.reasonCode = "filesystem-changed";
            hasUnreadable = true;
            candIncompleteReasons.add("filesystem-changed");
            scriptTarget = {
              status: "unknown",
              rawReference: null,
              path: null,
              nodeId: null,
              reasonCode: "filesystem-changed",
            };
            runtime = {
              status: "unresolved",
              selectedAlternative: null,
              alternatives: [],
              reasonCode: "filesystem-changed",
            };
            addFinding({
              reasonCode: "filesystem-changed",
              level: "incomplete",
              stage: "inspect",
              message: describeReasonMessage("filesystem-changed", "discovered launcher"),
              candidateId: cid,
              nodeIds: [missNode.id],
              path: currentPhysicalPath,
            });
            break;
          }

          hasMissing = true;
          const findingReason = isInitialEntry ? "launcher-missing" : "target-missing";
          addFinding({
            reasonCode: findingReason,
            level: "error",
            stage: "inspect",
            message: describeReasonMessage(
              findingReason,
              isInitialEntry ? "launcher" : "wrapper target"
            ),
            candidateId: cid,
            nodeIds: [missNode.id],
            path: currentPhysicalPath,
          });
          break;
        }

        if (lst.reasonCode === "not-a-file") {
          const nfNode = createNode({
            path: currentPhysicalPath,
            invocationPath: currentInvocationPath,
            dispatchExtension: currentDispatchExt,
            realPath: null,
            role: "launcher",
            kind: "unknown",
            status: "not-a-file",
            templateId: null,
            reasonCode: "not-a-file",
          });
          if (prevLauncherNode) {
            prevLauncherNode.targetNodeId = nfNode.id;
          }
          traceNodeIds.push(nfNode.id);
          hasUnusable = true;
          addFinding({
            reasonCode: "not-a-file",
            level: "error",
            stage: "inspect",
            message: describeReasonMessage("not-a-file", "launcher"),
            candidateId: cid,
            nodeIds: [nfNode.id],
            path: currentPhysicalPath,
          });
          break;
        }

        const isLoop = lst.reasonCode === "cycle-detected";
        const failNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath: null,
          role: "launcher",
          kind: "unknown",
          status: isLoop ? "cycle" : "unreadable",
          templateId: null,
          reasonCode: lst.reasonCode,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = failNode.id;
        }
        traceNodeIds.push(failNode.id);
        if (isLoop) hasCycle = true;
        else hasUnreadable = true;
        candIncompleteReasons.add(lst.reasonCode);
        scriptTarget = {
          status: "unknown",
          rawReference: null,
          path: null,
          nodeId: null,
          reasonCode: lst.reasonCode,
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: lst.reasonCode,
        };
        addFinding({
          reasonCode: lst.reasonCode,
          level: "incomplete",
          stage: "inspect",
          message: describeReasonMessage(lst.reasonCode, "launcher"),
          candidateId: cid,
          nodeIds: [failNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      if (lst.kind === "symlink") {
        if (hopCounter.hops >= maxChainHops) {
          const limNode = createNode({
            path: currentPhysicalPath,
            invocationPath: currentInvocationPath,
            dispatchExtension: currentDispatchExt,
            realPath: null,
            role: "launcher",
            kind: "symlink",
            status: "limited",
            templateId: null,
            reasonCode: "inspection-limit",
          });
          if (prevLauncherNode) {
            prevLauncherNode.targetNodeId = limNode.id;
          }
          traceNodeIds.push(limNode.id);
          hasLimit = true;
          candIncompleteReasons.add("inspection-limit");
          scriptTarget = {
            status: "unknown",
            rawReference: null,
            path: null,
            nodeId: null,
            reasonCode: "inspection-limit",
          };
          runtime = {
            status: "unresolved",
            selectedAlternative: null,
            alternatives: [],
            reasonCode: "inspection-limit",
          };
          addFinding({
            reasonCode: "inspection-limit",
            level: "incomplete",
            stage: "inspect",
            message: describeReasonMessage("inspection-limit"),
            candidateId: cid,
            nodeIds: [limNode.id],
            path: currentPhysicalPath,
          });
          break;
        }

        const rl = inspectionFs.readlink(currentPhysicalPath);
        if (!rl.ok) {
          const isLoop = rl.reasonCode === "cycle-detected";
          const errNode = createNode({
            path: currentPhysicalPath,
            invocationPath: currentInvocationPath,
            dispatchExtension: currentDispatchExt,
            realPath: null,
            role: "launcher",
            kind: "symlink",
            status: isLoop ? "cycle" : "unreadable",
            templateId: null,
            reasonCode: rl.reasonCode,
          });
          if (prevLauncherNode) {
            prevLauncherNode.targetNodeId = errNode.id;
          }
          traceNodeIds.push(errNode.id);
          if (isLoop) hasCycle = true;
          else hasUnreadable = true;
          candIncompleteReasons.add(rl.reasonCode);
          scriptTarget = {
            status: "unknown",
            rawReference: null,
            path: null,
            nodeId: null,
            reasonCode: rl.reasonCode,
          };
          runtime = {
            status: "unresolved",
            selectedAlternative: null,
            alternatives: [],
            reasonCode: rl.reasonCode,
          };
          addFinding({
            reasonCode: rl.reasonCode,
            level: "incomplete",
            stage: "inspect",
            message: describeReasonMessage(rl.reasonCode, "symlink"),
            candidateId: cid,
            nodeIds: [errNode.id],
            path: currentPhysicalPath,
          });
          break;
        }

        const symNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath: null,
          role: "launcher",
          kind: "symlink",
          status: "present",
          templateId: null,
          reasonCode: null,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = symNode.id;
        }
        traceNodeIds.push(symNode.id);
        activeLauncherVisits.set(activeKey, symNode);
        prevLauncherNode = symNode;
        hopCounter.hops += 1;

        // Resolve link target against the link's own directory, while preserving invocationPath and dispatchExtension!
        currentPhysicalPath = resolveSymlinkTargetWindows(currentPhysicalPath, rl.target);
        isInitialEntry = false;
        continue;
      }

      if (lst.kind !== "file") {
        const nfNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath: null,
          role: "launcher",
          kind: "unknown",
          status: "not-a-file",
          templateId: null,
          reasonCode: "not-a-file",
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = nfNode.id;
        }
        traceNodeIds.push(nfNode.id);
        hasUnusable = true;
        addFinding({
          reasonCode: "not-a-file",
          level: "error",
          stage: "inspect",
          message: describeReasonMessage("not-a-file", "launcher"),
          candidateId: cid,
          nodeIds: [nfNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      // Regular file launcher
      const rpRes = inspectionFs.realpath(currentPhysicalPath);
      const realPath = rpRes.ok ? rpRes.realPath : null;

      // Native terminal (.exe / .com by dispatchExtension): never read as text.
      if (NATIVE_TERMINAL_EXTENSIONS.has(currentDispatchExt)) {
        const natNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath,
          role: "launcher",
          kind: "native",
          status: "present",
          templateId: null,
          reasonCode: null,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = natNode.id;
        }
        traceNodeIds.push(natNode.id);
        break;
      }

      // Unsupported dispatch extension (.txt, extensionless, .mjs, etc.): reject without reading bytes.
      if (!isSupportedWrapperExtension(currentDispatchExt)) {
        const unsupNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath,
          role: "launcher",
          kind: "unknown",
          status: "unsupported",
          templateId: null,
          reasonCode: "unsupported-file-type",
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = unsupNode.id;
        }
        traceNodeIds.push(unsupNode.id);
        hasUnresolved = true;
        candIncompleteReasons.add("unsupported-file-type");
        scriptTarget = {
          status: "unknown",
          rawReference: null,
          path: null,
          nodeId: null,
          reasonCode: "unsupported-file-type",
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: "unsupported-file-type",
        };
        addFinding({
          reasonCode: "unsupported-file-type",
          level: "incomplete",
          stage: "parser",
          message: describeReasonMessage("unsupported-file-type"),
          candidateId: cid,
          nodeIds: [unsupNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      // Supported wrapper extension (.cmd, .bat, .ps1): bounded read!
      const remainingBudget = maxTotalBytes - totalBytesRead;
      const readRes = inspectionFs.readBoundedFile(
        currentPhysicalPath,
        maxWrapperBytes,
        remainingBudget,
        lst
      );
      totalBytesRead += readRes.bytesConsumed;

      if (!readRes.ok) {
        const isLim = readRes.reasonCode === "inspection-limit";
        const isLoop = readRes.reasonCode === "cycle-detected";
        const nodeStatus = isLim ? "limited" : isLoop ? "cycle" : "unreadable";
        const errNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath,
          role: "launcher",
          kind: "unknown",
          status: nodeStatus,
          templateId: null,
          reasonCode: readRes.reasonCode,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = errNode.id;
        }
        traceNodeIds.push(errNode.id);

        if (isLim) hasLimit = true;
        else if (isLoop) hasCycle = true;
        else hasUnreadable = true;

        candIncompleteReasons.add(readRes.reasonCode);
        scriptTarget = {
          status: "unknown",
          rawReference: null,
          path: null,
          nodeId: null,
          reasonCode: readRes.reasonCode,
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: readRes.reasonCode,
        };
        addFinding({
          reasonCode: readRes.reasonCode,
          level: "incomplete",
          stage: isLim ? "inspect" : "read-decode",
          message: describeReasonMessage(readRes.reasonCode, "wrapper"),
          candidateId: cid,
          nodeIds: [errNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      const parsed = parseWrapperBytes(readRes.bytes, currentDispatchExt);

      if (parsed.status === "unreadable") {
        const decNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath,
          role: "launcher",
          kind: "unknown",
          status: "unreadable",
          templateId: null,
          reasonCode: parsed.reasonCode,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = decNode.id;
        }
        traceNodeIds.push(decNode.id);
        hasUnreadable = true;
        candIncompleteReasons.add(parsed.reasonCode);
        scriptTarget = {
          status: "unknown",
          rawReference: null,
          path: null,
          nodeId: null,
          reasonCode: parsed.reasonCode,
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: parsed.reasonCode,
        };
        addFinding({
          reasonCode: parsed.reasonCode,
          level: "incomplete",
          stage: "read-decode",
          message: describeReasonMessage(parsed.reasonCode),
          candidateId: cid,
          nodeIds: [decNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      if (parsed.status === "unsupported") {
        const rejNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath,
          role: "launcher",
          kind: "unknown",
          status: "unsupported",
          templateId: null,
          reasonCode: parsed.reasonCode,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = rejNode.id;
        }
        traceNodeIds.push(rejNode.id);
        hasUnresolved = true;
        candIncompleteReasons.add(parsed.reasonCode);
        scriptTarget = {
          status: "unknown",
          rawReference: null,
          path: null,
          nodeId: null,
          reasonCode: parsed.reasonCode,
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: parsed.reasonCode,
        };
        addFinding({
          reasonCode: parsed.reasonCode,
          level: "incomplete",
          stage: "parser",
          message: (parsed.reasonCode === "template-mismatch"
            ? describeDynamicNpmLauncher(readRes.bytes, currentDispatchExt)
            : null) || describeReasonMessage(parsed.reasonCode),
          candidateId: cid,
          nodeIds: [rejNode.id],
          path: currentPhysicalPath,
        });
        break;
      }

      // Recognized wrapper! Base directory is ALWAYS dirname(currentInvocationPath).
      const wrapperBaseDir = path.win32.dirname(currentInvocationPath);

      if (parsed.targetReference.role === "launcher") {
        // Literal batch forwarder: creates a new invocationPath hop.
        const batchNode = createNode({
          path: currentPhysicalPath,
          invocationPath: currentInvocationPath,
          dispatchExtension: currentDispatchExt,
          realPath,
          role: "launcher",
          kind: "batch-wrapper",
          status: "present",
          templateId: parsed.templateId,
          reasonCode: null,
        });
        if (prevLauncherNode) {
          prevLauncherNode.targetNodeId = batchNode.id;
        }
        traceNodeIds.push(batchNode.id);

        if (hopCounter.hops >= maxChainHops) {
          hasLimit = true;
          candIncompleteReasons.add("inspection-limit");
          scriptTarget = {
            status: "unknown",
            rawReference: null,
            path: null,
            nodeId: null,
            reasonCode: "inspection-limit",
          };
          runtime = {
            status: "unresolved",
            selectedAlternative: null,
            alternatives: [],
            reasonCode: "inspection-limit",
          };
          addFinding({
            reasonCode: "inspection-limit",
            level: "incomplete",
            stage: "inspect",
            message: describeReasonMessage("inspection-limit"),
            candidateId: cid,
            nodeIds: [batchNode.id],
            path: currentPhysicalPath,
          });
          break;
        }

        activeLauncherVisits.set(activeKey, batchNode);
        prevLauncherNode = batchNode;
        hopCounter.hops += 1;

        const nextTargetAbs = path.win32.resolve(
          wrapperBaseDir,
          parsed.targetReference.rawReference
        );
        currentPhysicalPath = nextTargetAbs;
        currentInvocationPath = nextTargetAbs;
        currentDispatchExt = normalizeDispatchExtension(nextTargetAbs);
        isInitialEntry = false;
        continue;
      }

      // Recognized npm shim (targetReference.role === "script")!
      const shimNode = createNode({
        path: currentPhysicalPath,
        invocationPath: currentInvocationPath,
        dispatchExtension: currentDispatchExt,
        realPath,
        role: "launcher",
        kind: "npm-shim",
        status: "present",
        templateId: parsed.templateId,
        reasonCode: null,
      });
      if (prevLauncherNode) {
        prevLauncherNode.targetNodeId = shimNode.id;
      }
      traceNodeIds.push(shimNode.id);

      const rawScriptRef = parsed.targetReference.rawReference;
      const winScriptRel = rawScriptRef.replace(/\//g, "\\");
      const resolvedScriptPath = path.win32.resolve(wrapperBaseDir, winScriptRel);

      if (hopCounter.hops >= maxChainHops) {
        hasLimit = true;
        candIncompleteReasons.add("inspection-limit");
        scriptTarget = {
          status: "unknown",
          rawReference: rawScriptRef,
          path: resolvedScriptPath,
          nodeId: null,
          reasonCode: "inspection-limit",
        };
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [],
          reasonCode: "inspection-limit",
        };
        addFinding({
          reasonCode: "inspection-limit",
          level: "incomplete",
          stage: "inspect",
          message: describeReasonMessage("inspection-limit"),
          candidateId: cid,
          nodeIds: [shimNode.id],
          path: resolvedScriptPath,
        });
        break;
      }

      hopCounter.hops += 1;
      const scriptTrace = traceNonLauncherTarget(
        resolvedScriptPath,
        "script",
        hopCounter,
        cid
      );
      shimNode.targetNodeId = scriptTrace.initialNode.id;
      for (const sn of scriptTrace.chainNodes) {
        traceNodeIds.push(sn.id);
      }
      if (scriptTrace.closedCycleEdge && scriptTrace.terminalNode) {
        traceNodeIds.push(scriptTrace.terminalNode.id);
      }

      if (scriptTrace.outcome === "present") {
        scriptTarget = {
          status: "present",
          rawReference: rawScriptRef,
          path: resolvedScriptPath,
          nodeId: scriptTrace.initialNode.id,
          reasonCode: null,
        };
        terminalScriptNodeForGrouping = scriptTrace.terminalNode;
        terminalScriptFileIdKey = scriptTrace.fileIdKey ?? null;
        terminalScriptRealPath = scriptTrace.realPath ?? null;
      } else if (scriptTrace.outcome === "missing") {
        hasMissing = true;
        scriptTarget = {
          status: "missing",
          rawReference: rawScriptRef,
          path: resolvedScriptPath,
          nodeId: scriptTrace.initialNode.id,
          reasonCode: "target-missing",
        };
        addFinding({
          reasonCode: "target-missing",
          level: "error",
          stage: "inspect",
          message: describeReasonMessage("target-missing", "npm script target"),
          candidateId: cid,
          nodeIds: [shimNode.id, scriptTrace.terminalNode.id],
          path: scriptTrace.terminalNode.path,
        });
      } else if (scriptTrace.outcome === "not-a-file") {
        hasUnusable = true;
        scriptTarget = {
          status: "unusable",
          rawReference: rawScriptRef,
          path: resolvedScriptPath,
          nodeId: scriptTrace.initialNode.id,
          reasonCode: "not-a-file",
        };
        addFinding({
          reasonCode: "not-a-file",
          level: "error",
          stage: "inspect",
          message: describeReasonMessage("not-a-file", "npm script target"),
          candidateId: cid,
          nodeIds: [shimNode.id, scriptTrace.terminalNode.id],
          path: scriptTrace.terminalNode.path,
        });
      } else {
        if (scriptTrace.outcome === "limited") hasLimit = true;
        else if (scriptTrace.outcome === "cycle") hasCycle = true;
        else hasUnreadable = true;

        candIncompleteReasons.add(scriptTrace.reasonCode);
        scriptTarget = {
          status: "unknown",
          rawReference: rawScriptRef,
          path: resolvedScriptPath,
          nodeId: scriptTrace.initialNode.id,
          reasonCode: scriptTrace.reasonCode,
        };
        addFinding({
          reasonCode: scriptTrace.reasonCode,
          level: "incomplete",
          stage: "inspect",
          message: describeReasonMessage(scriptTrace.reasonCode, "npm script target"),
          candidateId: cid,
          nodeIds: [shimNode.id, scriptTrace.terminalNode.id],
          path: scriptTrace.terminalNode.path,
        });
      }

      // Inspect local runtime (node.exe in wrapperBaseDir) and model Option A bare fallback.
      const [localRefSpec, bareRefSpec] = parsed.runtimeReferences;
      const localRtPath = path.win32.resolve(wrapperBaseDir, localRefSpec.reference);
      const rtHopCounter = { hops: hopCounter.hops };
      const rtTrace = traceNonLauncherTarget(localRtPath, "runtime", rtHopCounter, cid);
      hopCounter.hops = rtHopCounter.hops;

      if (rtTrace.outcome === "present") {
        runtime = {
          status: "present",
          selectedAlternative: 0,
          alternatives: [
            {
              kind: "relative-file",
              reference: localRefSpec.reference,
              path: localRtPath,
              nodeId: rtTrace.initialNode.id,
              status: "present",
              reasonCode: null,
            },
            {
              kind: "bare-command",
              reference: bareRefSpec.reference,
              path: null,
              nodeId: null,
              status: "not-checked",
              reasonCode: null,
            },
          ],
          reasonCode: null,
        };
      } else if (rtTrace.outcome === "missing") {
        // Option A: statically selected bare fallback is external information, NOT incomplete!
        runtime = {
          status: "external",
          selectedAlternative: 1,
          alternatives: [
            {
              kind: "relative-file",
              reference: localRefSpec.reference,
              path: localRtPath,
              nodeId: rtTrace.initialNode.id,
              status: "missing",
              reasonCode: "path-not-found",
            },
            {
              kind: "bare-command",
              reference: bareRefSpec.reference,
              path: null,
              nodeId: null,
              status: "external",
              reasonCode: "runtime-external",
            },
          ],
          reasonCode: "runtime-external",
        };
        addFinding({
          reasonCode: "runtime-external",
          level: "info",
          stage: "runtime",
          message: describeReasonMessage("runtime-external"),
          candidateId: cid,
          nodeIds: [shimNode.id, rtTrace.terminalNode.id],
          path: null,
        });
      } else if (rtTrace.outcome === "not-a-file") {
        hasUnusable = true;
        runtime = {
          status: "unusable",
          selectedAlternative: 0,
          alternatives: [
            {
              kind: "relative-file",
              reference: localRefSpec.reference,
              path: localRtPath,
              nodeId: rtTrace.initialNode.id,
              status: "unusable",
              reasonCode: "not-a-file",
            },
            {
              kind: "bare-command",
              reference: bareRefSpec.reference,
              path: null,
              nodeId: null,
              status: "not-checked",
              reasonCode: null,
            },
          ],
          reasonCode: "not-a-file",
        };
        addFinding({
          reasonCode: "not-a-file",
          level: "error",
          stage: "runtime",
          message: describeReasonMessage("not-a-file", "local Node runtime"),
          candidateId: cid,
          nodeIds: [shimNode.id, rtTrace.terminalNode.id],
          path: rtTrace.terminalNode.path,
        });
      } else {
        if (rtTrace.outcome === "limited") hasLimit = true;
        else if (rtTrace.outcome === "cycle") hasCycle = true;
        else hasUnreadable = true;

        candIncompleteReasons.add(rtTrace.reasonCode);
        const altStatus =
          rtTrace.outcome === "limited" || rtTrace.outcome === "cycle"
            ? "unresolved"
            : "unreadable";
        runtime = {
          status: "unresolved",
          selectedAlternative: null,
          alternatives: [
            {
              kind: "relative-file",
              reference: localRefSpec.reference,
              path: localRtPath,
              nodeId: rtTrace.initialNode.id,
              status: altStatus,
              reasonCode: rtTrace.reasonCode,
            },
            {
              kind: "bare-command",
              reference: bareRefSpec.reference,
              path: null,
              nodeId: null,
              status: "not-checked",
              reasonCode: null,
            },
          ],
          reasonCode: rtTrace.reasonCode,
        };
        addFinding({
          reasonCode: rtTrace.reasonCode,
          level: "incomplete",
          stage: "runtime",
          message: describeReasonMessage(rtTrace.reasonCode, "local Node runtime"),
          candidateId: cid,
          nodeIds: [shimNode.id, rtTrace.terminalNode.id],
          path: rtTrace.terminalNode.path,
        });
      }

      break;
    }

    const traceStatus = computeTraceStatus(
      hasLimit,
      hasCycle,
      hasUnreadable,
      hasUnresolved,
      hasUnusable,
      hasMissing
    );

    candidates.push({
      id: cid,
      path: discCand.path,
      origins: discCand.origins,
      traceNodeIds,
      traceStatus,
      scriptTarget,
      runtime,
      coverage: {
        complete: candIncompleteReasons.size === 0,
        reasons: Array.from(candIncompleteReasons).sort(),
      },
      targetGroupId: null,
    });

    candidateGroupingMeta.push({
      candidateIndex: cIdx,
      terminalScriptNode: terminalScriptNodeForGrouping,
      fileIdKey: terminalScriptFileIdKey,
      realPath: terminalScriptRealPath,
    });
  }

  // Target grouping for present script targets with confirmed physical identity:
  // - Exact 64-bit (dev, ino) fileIdKey establishes both same-file equivalence (including hard links)
  //   and distinct-file separation.
  // - When fileIdKey is unavailable, equal canonical realPath establishes alias equivalence,
  //   but unequal realPaths alone cannot rule out hard links -> report identity-unresolved.
  const targetGroups = [];
  const presentMetas = candidateGroupingMeta.filter(
    (m) => m.terminalScriptNode !== null
  );

  function markIdentityUnresolved(meta) {
    const cand = candidates[meta.candidateIndex];
    if (!cand.coverage.reasons.includes("identity-unresolved")) {
      cand.coverage.reasons.push("identity-unresolved");
      cand.coverage.reasons.sort();
      cand.coverage.complete = false;
    }
    addFinding({
      reasonCode: "identity-unresolved",
      level: "incomplete",
      stage: "grouping",
      message: describeReasonMessage("identity-unresolved"),
      candidateId: cand.id,
      nodeIds: [meta.terminalScriptNode.id],
      path: meta.terminalScriptNode.path,
    });
  }

  const resolvableMetas = [];
  for (const meta of presentMetas) {
    if (!meta.fileIdKey && !meta.realPath) {
      markIdentityUnresolved(meta);
    } else {
      resolvableMetas.push(meta);
    }
  }

  // A canonical alias with a missing file ID can inherit an identity already
  // confirmed at that same canonical path. Unequal paths never establish identity.
  const fileIdsByRealPath = new Map();
  for (const meta of resolvableMetas) {
    if (meta.fileIdKey && meta.realPath) {
      let ids = fileIdsByRealPath.get(meta.realPath);
      if (!ids) {
        ids = new Set();
        fileIdsByRealPath.set(meta.realPath, ids);
      }
      ids.add(meta.fileIdKey);
    }
  }
  for (const meta of resolvableMetas) {
    if (!meta.fileIdKey && meta.realPath) {
      const ids = fileIdsByRealPath.get(meta.realPath);
      if (ids?.size === 1) meta.fileIdKey = ids.values().next().value;
    }
  }

  if (resolvableMetas.length > 0) {
    const allHaveFileId = resolvableMetas.every((m) => m.fileIdKey !== null);
    const distinctRealPaths = new Set(
      resolvableMetas.map((m) => m.realPath).filter((p) => p !== null)
    );
    const allShareSameNonNullRealPath =
      resolvableMetas.every((m) => m.realPath !== null) &&
      distinctRealPaths.size === 1;

    if (allHaveFileId || allShareSameNonNullRealPath) {
      const groupByKey = new Map();
      for (const meta of resolvableMetas) {
        const cand = candidates[meta.candidateIndex];
        const key = allHaveFileId ? meta.fileIdKey : `real:${meta.realPath}`;
        let group = groupByKey.get(key);
        if (!group) {
          group = {
            id: `g${targetGroups.length + 1}`,
            targetNodeId: meta.terminalScriptNode.id,
            candidateIds: [],
          };
          groupByKey.set(key, group);
          targetGroups.push(group);
        }
        group.candidateIds.push(cand.id);
        cand.targetGroupId = group.id;
      }
    } else {
      // Multiple distinct realPaths exist while at least one candidate lacks a reliable (dev, ino) file ID:
      // cannot prove whether unequal realPaths are hard-linked aliases or distinct physical files.
      for (const meta of resolvableMetas) {
        markIdentityUnresolved(meta);
      }
    }
  }

  if (candidates.length > 1) {
    addFinding({
      reasonCode: "multiple-candidates",
      level: "info",
      stage: "discovery",
      message: `Found ${candidates.length} launcher candidates.`,
      path: null,
      dedupeKey: "discovery|info|multiple-candidates",
    });
    const mc = findingKeyMap.get("discovery|info|multiple-candidates");
    mc.candidateIds = candidates.map((c) => c.id);
  }

  if (targetGroups.length > 1) {
    addFinding({
      reasonCode: "multiple-targets",
      level: "info",
      stage: "grouping",
      message: `Candidates point to ${targetGroups.length} distinct script targets.`,
      path: null,
      dedupeKey: "grouping|info|multiple-targets",
    });
    const mt = findingKeyMap.get("grouping|info|multiple-targets");
    mt.candidateIds = targetGroups.flatMap((g) => g.candidateIds);
    mt.nodeIds = targetGroups.map((g) => g.targetNodeId);
  }

  // Compute global coverage union
  const globalReasonsSet = new Set(disc.discoveryCoverage.reasons);
  for (const cand of candidates) {
    for (const r of cand.coverage.reasons) {
      globalReasonsSet.add(r);
    }
  }
  const globalReasons = Array.from(globalReasonsSet).sort();
  const globalCoverageComplete = globalReasons.length === 0;

  // Empty candidates in name mode when discovery is complete -> definite no-candidates error
  if (query.mode === "name" && candidates.length === 0 && globalCoverageComplete) {
    addFinding({
      reasonCode: "no-candidates",
      level: "error",
      stage: "discovery",
      message: `No launcher candidates found for '${query.value}' in PATH.`,
      path: null,
      dedupeKey: "discovery|error|no-candidates",
    });
  }

  const findings = rawFindings.map((f, idx) => ({
    id: `f${idx + 1}`,
    reasonCode: f.reasonCode,
    level: f.level,
    stage: f.stage,
    message: f.message,
    candidateIds: f.candidateIds,
    nodeIds: f.nodeIds,
    path: f.path,
  }));

  const ERROR_EXIT_REASONS = new Set([
    "no-candidates",
    "launcher-missing",
    "target-missing",
    "not-a-file",
  ]);
  const hasDefiniteError = findings.some(
    (f) => f.level === "error" && ERROR_EXIT_REASONS.has(f.reasonCode)
  );

  let exitCode = 0;
  if (!globalCoverageComplete) {
    exitCode = 2;
  } else if (hasDefiniteError) {
    exitCode = 1;
  }

  return {
    schemaVersion: 2,
    query: queryEnvelope,
    coverage: {
      complete: globalCoverageComplete,
      reasons: globalReasons,
    },
    nodes,
    candidates,
    targetGroups,
    findings,
    fatalError: null,
    exitCode,
  };
}
