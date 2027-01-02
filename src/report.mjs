// Plain-text and Contract v2 JSON report formatters with control/bidi character escaping.

const UNSAFE_JSON_CHARS_RE =
  /[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;

function toUnicodeEscape(ch) {
  return Array.from(
    { length: ch.length },
    (_, i) => `\\u${ch.charCodeAt(i).toString(16).padStart(4, "0")}`
  ).join("");
}

export function sanitizeForTerminalText(value) {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  let out = "";
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x2028 && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x061c ||
      code === 0xfeff
    ) {
      if (code <= 0xff) {
        out += `\\x${code.toString(16).padStart(2, "0")}`;
      } else {
        out += `\\u${code.toString(16).padStart(4, "0")}`;
      }
    } else if (code === 0xdb40 && str.charCodeAt(i + 1) >= 0xdc00 && str.charCodeAt(i + 1) <= 0xdc7f) {
      // Invisible Unicode tag characters U+E0000..U+E007F.
      out += toUnicodeEscape(str.slice(i, i + 2));
      i += 1;
    } else {
      out += str[i];
    }
  }
  return out;
}

export function formatJsonReport(report) {
  // JSON.stringify escapes U+0000..U+001F, quotes, and backslashes.
  // Escape C1 controls and Unicode bidi/zero-width format chars as \uXXXX so JSON round-trips identically.
  const rawJson = JSON.stringify(report);
  const safeJson = rawJson.replace(UNSAFE_JSON_CHARS_RE, toUnicodeEscape);
  return `${safeJson}\n`;
}

function describeOrigin(origin, candidatePath) {
  if (origin.source === "explicit") {
    return "explicit file";
  }
  const idxPart = `PATH[${origin.pathIndex}]`;
  if (origin.extensionSource === "pathext") {
    return `${idxPart}, PATHEXT[${origin.pathextIndex}] match`;
  }
  if (origin.extensionSource === "powershell-script") {
    return `${idxPart}, PowerShell script`;
  }
  const slashIdx = Math.max(candidatePath.lastIndexOf("\\"), candidatePath.lastIndexOf("/"));
  const base = slashIdx >= 0 ? candidatePath.slice(slashIdx + 1) : candidatePath;
  const hasExt = base.lastIndexOf(".") > 0;
  return hasExt ? `${idxPart}, exact name match` : `${idxPart}, extensionless file`;
}

const BROKEN_NODE_STATUSES = new Set(["missing", "not-a-file", "cycle"]);
const BROKEN_TRACE_STATUSES = new Set(["missing", "cycle"]);

function describeFirstBrokenChain(report, nodeById) {
  for (const candidate of report.candidates) {
    for (let hop = 0; hop < candidate.traceNodeIds.length; hop += 1) {
      const node = nodeById.get(candidate.traceNodeIds[hop]);
      if (node && BROKEN_NODE_STATUSES.has(node.status)) {
        return `[${candidate.id}] hop ${hop}: ${sanitizeForTerminalText(node.path)} (${sanitizeForTerminalText(node.reasonCode || node.status)})`;
      }
    }
    // Runtime targets have their own branch and are not part of traceNodeIds.
    // Unsupported/incomplete chains are reported via Coverage, not as broken chains.
    const finding = report.findings.find((f) =>
      f.level === "error" && f.path && f.candidateIds.includes(candidate.id)
    );
    if (finding) {
      return `[${candidate.id}] ${finding.stage}: ${sanitizeForTerminalText(finding.path)} (${sanitizeForTerminalText(finding.reasonCode)})`;
    }
    if (BROKEN_TRACE_STATUSES.has(candidate.traceStatus)) {
      return `[${candidate.id}] ${sanitizeForTerminalText(candidate.path)} (${sanitizeForTerminalText(candidate.traceStatus)})`;
    }
  }
  return "none detected.";
}

export function formatTextReport(report) {
  if (report.fatalError) {
    const code = sanitizeForTerminalText(report.fatalError.reasonCode);
    const msg = sanitizeForTerminalText(report.fatalError.message);
    return `Error (${code}): ${msg}\n`;
  }

  const lines = [];
  if (report.query) {
    const qLabel = report.query.mode === "file" ? "File" : "Command";
    lines.push(
      `${qLabel}: ${sanitizeForTerminalText(report.query.value)} (mode: ${report.query.mode})`
    );
    if (report.query.workingDirectory) {
      lines.push(
        `Working directory: ${sanitizeForTerminalText(report.query.workingDirectory)}`
      );
    }
  }

  const covText = report.coverage.complete
    ? "complete (within static scope)"
    : `partial (${report.coverage.reasons.map(sanitizeForTerminalText).join(", ")})`;
  const nodeById = new Map(report.nodes.map((n) => [n.id, n]));
  const groupById = new Map(report.targetGroups.map((g) => [g.id, g]));
  const count = report.candidates.length;
  const groups = report.targetGroups.length;
  lines.push(`Diagnosis: ${count} launcher candidate${count === 1 ? "" : "s"}; ${groups} distinct script target group${groups === 1 ? "" : "s"}.`);
  lines.push(`First broken chain: ${describeFirstBrokenChain(report, nodeById)}`);
  lines.push(`Coverage: ${covText}`);

  for (const cand of report.candidates) {
    lines.push("");
    lines.push(`[${cand.id}] ${sanitizeForTerminalText(cand.path)}`);
    lines.push(
      `  Discovery: ${cand.origins
        .map((o) => describeOrigin(o, cand.path))
        .join("; ")}`
    );
    lines.push(`  Trace status: ${sanitizeForTerminalText(cand.traceStatus)}`);

    for (let i = 0; i < cand.traceNodeIds.length; i += 1) {
      const nid = cand.traceNodeIds[i];
      const node = nodeById.get(nid);
      if (!node) continue;
      const parts = [
        `hop ${i}: (${node.id}) ${node.role}/${node.kind}`,
        `status=${node.status}`,
      ];
      if (node.templateId) {
        parts.push(`template=${node.templateId}`);
      }
      if (node.reasonCode) {
        parts.push(`reason=${node.reasonCode}`);
      }
      parts.push(`path=${sanitizeForTerminalText(node.path)}`);
      if (node.invocationPath && node.invocationPath !== node.path) {
        parts.push(`invocation=${sanitizeForTerminalText(node.invocationPath)}`);
      }
      lines.push(`    ${parts.join(" ")}`);
    }

    if (cand.scriptTarget.status !== "not-applicable") {
      const st = cand.scriptTarget;
      const targetDetail = st.path
        ? sanitizeForTerminalText(st.path)
        : "(unknown)";
      const reasonPart = st.reasonCode ? ` (${st.reasonCode})` : "";
      lines.push(`  Script target: ${st.status}${reasonPart} -> ${targetDetail}`);
    }

    if (cand.runtime.status !== "not-applicable") {
      const rt = cand.runtime;
      const sel =
        rt.selectedAlternative !== null && rt.alternatives[rt.selectedAlternative]
          ? rt.alternatives[rt.selectedAlternative]
          : null;
      const selDesc = sel
        ? ` [${sel.kind}: ${sanitizeForTerminalText(sel.reference)}]`
        : "";
      const reasonPart = rt.reasonCode ? ` (${rt.reasonCode})` : "";
      lines.push(`  Runtime: ${rt.status}${reasonPart}${selDesc}`);
    }

    if (cand.targetGroupId) {
      const grp = groupById.get(cand.targetGroupId);
      const sharedLabel =
        grp && grp.candidateIds.length > 1
          ? ` (same script target across ${grp.candidateIds.join(", ")})`
          : "";
      lines.push(`  Target group: ${cand.targetGroupId}${sharedLabel}`);
    }
  }

  if (report.targetGroups.length > 0) {
    lines.push("");
    lines.push("Target groups:");
    for (const grp of report.targetGroups) {
      const tNode = nodeById.get(grp.targetNodeId);
      const tPath = tNode ? sanitizeForTerminalText(tNode.realPath || tNode.path) : grp.targetNodeId;
      lines.push(
        `  ${grp.id}: ${tPath} (candidates: ${grp.candidateIds.join(", ")})`
      );
    }
  }

  if (report.findings.length > 0) {
    lines.push("");
    lines.push("Findings:");
    for (const f of report.findings) {
      const refs = [...f.candidateIds, ...f.nodeIds];
      const refPrefix = refs.length > 0 ? ` [${refs.join(", ")}] ` : " ";
      lines.push(
        `  - [${f.level}] ${f.reasonCode}:${refPrefix}${sanitizeForTerminalText(f.message)}`
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
