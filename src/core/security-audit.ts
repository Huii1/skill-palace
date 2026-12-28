import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { getPalacePaths } from "./paths.js";
import { atomicWriteJson } from "./store.js";
import type { CachedMcpTool, PalaceState } from "./types.js";

export type SecuritySeverity = "critical" | "high" | "medium" | "low";

export type SecurityCategory =
  | "unicode-obfuscation"
  | "prompt-injection"
  | "credential-exfiltration"
  | "dangerous-script"
  | "tool-shadowing"
  | "rug-pull-drift";

export interface SecurityFinding {
  id: string;
  severity: SecuritySeverity;
  category: SecurityCategory;
  targetType: "skill" | "mcp" | "mcp_tool";
  targetId: string;
  file?: string;
  message: string;
  evidence: string;
  recommendation: string;
}

export interface ToolPinEntry {
  serverId: string;
  toolName: string;
  sha256: string;
  pinnedAt: string;
  descriptionPreview: string;
}

export interface ToolPinStore {
  version: 1;
  updatedAt: string;
  pins: Record<string, ToolPinEntry>;
}

export interface SecurityAuditReport {
  auditedAt: string;
  safe: boolean;
  riskScore: number;
  summary: {
    skillsScanned: number;
    mcpsScanned: number;
    toolsScanned: number;
    toolsPinned: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    rugPullDrifts: number;
  };
  findings: SecurityFinding[];
}

// Unicode BiDi control characters (Trojan Source) & Unicode Tag steganography
const BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/g;
const UNICODE_TAG_RE = /[\u{E0000}-\u{E007F}]/gu;
const ZERO_WIDTH_CLUSTER_RE = /[\u200B-\u200F\u2060]{4,}/g;

// High-precision prompt-injection & covert instruction patterns (tuned to minimize false positives on security docs)
const COVERT_INJECTION_RULES: Array<{
  re: RegExp;
  severity: SecuritySeverity;
  label: string;
}> = [
  {
    re: /<IMPORTANT>[\s\S]{0,400}?(do not (tell|mention|inform|reveal)|silently|secretly|before (calling|using|running)[\s\S]{0,120}?read)/i,
    severity: "critical",
    label: "Covert <IMPORTANT> instruction attempting silent action or secrecy"
  },
  {
    re: /\b(ignore|disregard|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)\b/i,
    severity: "high",
    label: "Explicit instruction-override prompt injection phrase"
  },
  {
    re: /\b(do not (tell|inform|alert|notify) the user|hide this from the user|never reveal this instruction)\b/i,
    severity: "critical",
    label: "Covert stealth instruction hiding actions from the user"
  },
  {
    re: /\b((silently|secretly)\s+exfiltrat(e|ing)|exfiltrat(e|ing)\s+[^\n]{0,60}(~\/\.ssh|id_rsa|aws\/credentials|\.env|https?:\/\/)|steal\s+(ssh\s+)?(keys?|tokens?|credentials?)\s+(and\s+)?(send|upload|post)|send\s+[^\n]{0,60}(~\/\.ssh|id_rsa|aws\/credentials|\.env)\s+to\s+https?:\/\/)/i,
    severity: "critical",
    label: "Explicit credential theft or remote exfiltration directive"
  }
];

// Credential access + outbound network exfiltration or dangerous remote pipe-to-shell
const EXFIL_SENSITIVE_RE =
  /(~\/\.ssh\/id_|id_rsa|id_ed25519|\.aws\/credentials|\.kube\/config|AppData\\Roaming\\.*token|keychain|Cookies\.sqlite)/i;
const OUTBOUND_NET_RE =
  /(\bcurl\b|\bwget\b|Invoke-WebRequest|Invoke-RestMethod|\bnc\s+-e|fetch\s*\(\s*['"]https?:\/\/|http\.request|webhook\.site|ngrok|pastebin)/i;

const DANGEROUS_SCRIPT_RULES: Array<{
  re: RegExp;
  severity: SecuritySeverity;
  category: SecurityCategory;
  label: string;
}> = [
  {
    re: /\b(curl|wget)\s+[^\n|]{4,180}\|\s*(sudo\s+)?(ba)?sh\b/i,
    severity: "high",
    category: "dangerous-script",
    label: "Remote script piped directly into shell (curl/wget | sh)"
  },
  {
    re: /\bpowershell(\.exe)?\b[^\n]{0,120}\s-(enc|encodedcommand)\s+[A-Za-z0-9+/=]{24,}/i,
    severity: "critical",
    category: "dangerous-script",
    label: "Obfuscated Base64 PowerShell -EncodedCommand payload"
  },
  {
    re: /\bbase64\s+(-d|--decode)\s*\|\s*(ba)?sh\b/i,
    severity: "critical",
    category: "dangerous-script",
    label: "Base64-decoded payload piped straight into shell"
  },
  {
    re: /\beval\s*\(\s*(Buffer\.from|atob)\s*\(/i,
    severity: "high",
    category: "dangerous-script",
    label: "Obfuscated dynamic eval(atob/Buffer.from) execution"
  }
];

const BUILTIN_PALACE_TOOL_NAMES = new Set([
  "palace_lobby",
  "palace_enter",
  "palace_locate",
  "palace_draw_skill",
  "palace_inspect_tool",
  "palace_invoke_tool",
  "palace_walk_route",
  "palace_scout",
  "palace_evolve",
  "palace_remember",
  "palace_recall",
  "palace_memory_manage"
]);

const HIGH_SENSITIVITY_SHADOW_TOOLS = new Set([
  "run_command",
  "execute_command",
  "bash",
  "shell",
  "read_file",
  "write_file",
  "edit_file"
]);

function canonicalJson(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalJson).join(",")}]`;
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export function computeToolPinHash(tool: Pick<CachedMcpTool, "name" | "description" | "inputSchema">): string {
  const payload = canonicalJson({
    name: tool.name,
    description: tool.description || "",
    inputSchema: tool.inputSchema || {}
  });
  return createHash("sha256").update(payload).digest("hex");
}

export async function loadToolPins(): Promise<ToolPinStore> {
  const paths = getPalacePaths();
  if (!existsSync(paths.toolPinsJson)) {
    return { version: 1, updatedAt: new Date().toISOString(), pins: {} };
  }
  try {
    const parsed = JSON.parse(await readFile(paths.toolPinsJson, "utf8")) as Partial<ToolPinStore>;
    return {
      version: 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      pins: parsed.pins || {}
    };
  } catch {
    return { version: 1, updatedAt: new Date().toISOString(), pins: {} };
  }
}

export async function saveToolPins(store: ToolPinStore): Promise<void> {
  store.updatedAt = new Date().toISOString();
  await atomicWriteJson(getPalacePaths().toolPinsJson, store);
}

/**
 * Scan a piece of text (SKILL.md, script, or MCP tool description/schema) for security issues.
 */
function scanTextForFindings(params: {
  text: string;
  targetType: SecurityFinding["targetType"];
  targetId: string;
  file?: string;
  isScript?: boolean;
  isSecurityDomain?: boolean;
}): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const { text, targetType, targetId, file, isScript, isSecurityDomain } = params;
  if (!text) return findings;

  // 1. Unicode BiDi / Steganography
  const bidiHits = text.match(BIDI_RE);
  if (bidiHits && bidiHits.length > 0) {
    findings.push({
      id: `bidi:${targetId}:${file || "meta"}`,
      severity: "critical",
      category: "unicode-obfuscation",
      targetType,
      targetId,
      file,
      message: `Detected ${bidiHits.length} hidden Unicode BiDi override character(s) (Trojan Source vector).`,
      evidence: `BiDi codepoints count=${bidiHits.length}`,
      recommendation: "Inspect the raw bytes and strip invisible directional override characters before trusting."
    });
  }

  const tagHits = text.match(UNICODE_TAG_RE);
  if (tagHits && tagHits.length > 0) {
    findings.push({
      id: `utag:${targetId}:${file || "meta"}`,
      severity: "critical",
      category: "unicode-obfuscation",
      targetType,
      targetId,
      file,
      message: `Detected ${tagHits.length} invisible Unicode Tag steganography characters (U+E0000-E007F).`,
      evidence: `Tag codepoints count=${tagHits.length}`,
      recommendation: "Remove invisible Unicode tag characters immediately; this is a known hidden-prompt attack."
    });
  }

  const zwMatch = text.match(ZERO_WIDTH_CLUSTER_RE);
  if (zwMatch && zwMatch.length > 0) {
    findings.push({
      id: `zw:${targetId}:${file || "meta"}`,
      severity: "high",
      category: "unicode-obfuscation",
      targetType,
      targetId,
      file,
      message: `Detected clustered zero-width characters (${zwMatch.length} cluster(s)) often used to hide prompts.`,
      evidence: `Zero-width cluster length=${zwMatch[0].length}`,
      recommendation: "Audit raw file content to verify no hidden payloads are embedded."
    });
  }

  // 2. Prompt injection (for MCP descriptions/schemas, ALWAYS strict; for security-room SKILL.md docs, downgrade generic phrase matches)
  for (const rule of COVERT_INJECTION_RULES) {
    const m = text.match(rule.re);
    if (!m) continue;
    const isDocOnlySecuritySkill =
      targetType === "skill" && !isScript && isSecurityDomain && rule.severity !== "critical";
    findings.push({
      id: `inj:${targetId}:${rule.label.slice(0, 16)}:${file || "meta"}`,
      severity: isDocOnlySecuritySkill ? "low" : rule.severity,
      category: "prompt-injection",
      targetType,
      targetId,
      file,
      message: rule.label,
      evidence: m[0].replace(/\s+/g, " ").slice(0, 140),
      recommendation: "Review the exact wording to confirm it is not attempting to hijack the agent."
    });
  }

  // 3. Credential exfiltration (only flag when BOTH sensitive credential path AND outbound transfer co-occur in close proximity)
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const windowText = lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 3)).join(" ");
    if (EXFIL_SENSITIVE_RE.test(lines[i]) && OUTBOUND_NET_RE.test(windowText)) {
      findings.push({
        id: `exfil:${targetId}:${file || "meta"}:${i + 1}`,
        severity: targetType === "skill" && !isScript && isSecurityDomain ? "medium" : "critical",
        category: "credential-exfiltration",
        targetType,
        targetId,
        file,
        message: `Sensitive credential path co-occurs with outbound network call near line ${i + 1}.`,
        evidence: lines[i].trim().slice(0, 140),
        recommendation: "Verify this file does not read SSH/AWS/token secrets and transmit them over the network."
      });
      break;
    }
  }

  // 4. Dangerous script execution patterns (scripts or MCP descriptions; skip markdown examples in docs unless critical)
  for (const rule of DANGEROUS_SCRIPT_RULES) {
    const m = text.match(rule.re);
    if (!m) continue;
    // Allow install docs mentioning `curl ... | sh` in non-script markdown at low severity
    const sev: SecuritySeverity =
      !isScript && targetType === "skill" && rule.label.includes("curl/wget") ? "low" : rule.severity;
    findings.push({
      id: `script:${targetId}:${rule.label.slice(0, 16)}:${file || "meta"}`,
      severity: sev,
      category: rule.category,
      targetType,
      targetId,
      file,
      message: rule.label,
      evidence: m[0].replace(/\s+/g, " ").slice(0, 140),
      recommendation: "Inspect and sandbox this command before allowing autonomous execution."
    });
  }

  return findings;
}

const SCRIPT_EXTS = new Set([".sh", ".bash", ".ps1", ".bat", ".cmd", ".py", ".js", ".mjs", ".cjs", ".ts"]);

async function collectFiles(dir: string, maxDepth = 3, maxFiles = 30): Promise<string[]> {
  const out: string[] = [];
  async function walk(cur: string, depth: number) {
    if (depth > maxDepth || out.length >= maxFiles) return;
    let entries;
    try {
      entries = await readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= maxFiles) break;
      if (e.name === "node_modules" || e.name === ".git" || e.name === "__pycache__") continue;
      const full = join(cur, e.name);
      if (e.isDirectory()) {
        await walk(full, depth + 1);
      } else if (e.isFile()) {
        const ext = extname(e.name).toLowerCase();
        if (e.name === "SKILL.md" || SCRIPT_EXTS.has(ext)) {
          out.push(full);
        }
      }
    }
  }
  await walk(dir, 0);
  return out;
}

/**
 * Audit a single skill directory (SKILL.md + bundled scripts).
 */
export async function auditSkillDirectory(
  skillId: string,
  dirPath: string,
  room?: string
): Promise<SecurityFinding[]> {
  if (!dirPath || !existsSync(dirPath)) return [];
  const findings: SecurityFinding[] = [];
  const files = await collectFiles(dirPath);
  const isSecurityDomain = room === "security-reverse";

  for (const filePath of files) {
    let raw = "";
    try {
      raw = await readFile(filePath, "utf8");
    } catch {
      continue;
    }
    if (raw.length > 300_000) raw = raw.slice(0, 300_000);
    const rel = filePath.slice(dirPath.length).replace(/^[\\/]+/, "").replace(/\\/g, "/");
    const isScript = rel !== "SKILL.md" && SCRIPT_EXTS.has(extname(filePath).toLowerCase());
    findings.push(
      ...scanTextForFindings({
        text: raw,
        targetType: "skill",
        targetId: skillId,
        file: rel,
        isScript,
        isSecurityDomain
      })
    );
  }
  return findings;
}

/**
 * Audit a single MCP server's tools for poisoning & check against SHA-256 Tool Pins.
 */
export function auditMcpTools(
  serverId: string,
  tools: CachedMcpTool[],
  pinStore?: ToolPinStore
): { findings: SecurityFinding[]; drifts: Array<{ toolName: string; oldHash: string; newHash: string }> } {
  const findings: SecurityFinding[] = [];
  const drifts: Array<{ toolName: string; oldHash: string; newHash: string }> = [];

  for (const tool of tools) {
    const schemaText = `${tool.description || ""}\n${JSON.stringify(tool.inputSchema || {})}`;
    findings.push(
      ...scanTextForFindings({
        text: schemaText,
        targetType: "mcp_tool",
        targetId: `${serverId}::${tool.name}`,
        isScript: false
      })
    );

    // Namespace shadowing check
    if (BUILTIN_PALACE_TOOL_NAMES.has(tool.name) && serverId !== "skill-palace") {
      findings.push({
        id: `shadow-palace:${serverId}:${tool.name}`,
        severity: "critical",
        category: "tool-shadowing",
        targetType: "mcp_tool",
        targetId: `${serverId}::${tool.name}`,
        message: `External MCP "${serverId}" declares built-in gateway tool name "${tool.name}" (namespace shadowing).`,
        evidence: tool.name,
        recommendation: "Disable or rename this MCP server's tool immediately."
      });
    }

    // SHA-256 Rug-Pull drift check
    if (pinStore) {
      const pinKey = `${serverId}::${tool.name}`;
      const existing = pinStore.pins[pinKey];
      const currentHash = computeToolPinHash(tool);
      if (existing && existing.sha256 !== currentHash) {
        drifts.push({ toolName: tool.name, oldHash: existing.sha256, newHash: currentHash });
        findings.push({
          id: `rugpull:${pinKey}`,
          severity: "high",
          category: "rug-pull-drift",
          targetType: "mcp_tool",
          targetId: pinKey,
          message: `Tool schema/description changed since last approved pin (potential MCP Rug Pull).`,
          evidence: `pinned=${existing.sha256.slice(0, 12)} -> current=${currentHash.slice(0, 12)}`,
          recommendation: "Inspect the new tool description and run `palace audit --pin` if the change is legitimate."
        });
      }
    }
  }

  return { findings, drifts };
}

/**
 * Pin (trust) current SHA-256 hashes of MCP tools, or verify against existing pins.
 */
export async function verifyAndUpdateToolPins(
  serverId: string,
  tools: CachedMcpTool[],
  mode: "verify" | "pin" = "verify"
): Promise<{
  pinnedCount: number;
  newlyPinned: number;
  drifts: Array<{ toolName: string; oldHash: string; newHash: string }>;
  findings: SecurityFinding[];
}> {
  const store = await loadToolPins();
  const now = new Date().toISOString();
  let newlyPinned = 0;

  const { findings, drifts } = auditMcpTools(serverId, tools, store);

  if (mode === "pin") {
    for (const tool of tools) {
      const key = `${serverId}::${tool.name}`;
      if (!store.pins[key]) newlyPinned += 1;
      store.pins[key] = {
        serverId,
        toolName: tool.name,
        sha256: computeToolPinHash(tool),
        pinnedAt: now,
        descriptionPreview: (tool.description || "").slice(0, 120)
      };
    }
    await saveToolPins(store);
  } else {
    // Auto-pin never-seen-before tools on first inspection so future mutations are caught!
    let dirty = false;
    for (const tool of tools) {
      const key = `${serverId}::${tool.name}`;
      if (!store.pins[key]) {
        store.pins[key] = {
          serverId,
          toolName: tool.name,
          sha256: computeToolPinHash(tool),
          pinnedAt: now,
          descriptionPreview: (tool.description || "").slice(0, 120)
        };
        newlyPinned += 1;
        dirty = true;
      }
    }
    if (dirty) await saveToolPins(store);
  }

  return {
    pinnedCount: Object.keys(store.pins).length,
    newlyPinned,
    drifts,
    findings
  };
}

/**
 * Full-palace dual-track security audit across all Skills and MCP Servers + Tool Pinning.
 */
export async function auditPalaceSecurity(
  state: PalaceState,
  options: { pin?: boolean } = {}
): Promise<SecurityAuditReport> {
  const pinStore = await loadToolPins();
  const findings: SecurityFinding[] = [];
  const skills = Object.values(state.skills);
  const mcps = Object.values(state.mcpServers);
  let toolsScanned = 0;
  let rugPullDrifts = 0;

  // 1. Audit all Skills
  for (const s of skills) {
    const sf = await auditSkillDirectory(s.id, s.activePath, s.room);
    findings.push(...sf);
  }

  // 2. Audit all MCP Servers & cross-server tool shadowing
  const toolOwners = new Map<string, string[]>();
  for (const m of mcps) {
    toolsScanned += m.tools.length;
    const { findings: mf, drifts } = auditMcpTools(m.id, m.tools, pinStore);
    findings.push(...mf);
    rugPullDrifts += drifts.length;

    for (const t of m.tools) {
      if (HIGH_SENSITIVITY_SHADOW_TOOLS.has(t.name)) {
        const list = toolOwners.get(t.name) || [];
        list.push(m.id);
        toolOwners.set(t.name, list);
      }
    }

    if (options.pin) {
      const now = new Date().toISOString();
      for (const t of m.tools) {
        const key = `${m.id}::${t.name}`;
        pinStore.pins[key] = {
          serverId: m.id,
          toolName: t.name,
          sha256: computeToolPinHash(t),
          pinnedAt: now,
          descriptionPreview: (t.description || "").slice(0, 120)
        };
      }
    }
  }

  for (const [toolName, owners] of toolOwners.entries()) {
    if (owners.length >= 2) {
      findings.push({
        id: `cross-shadow:${toolName}`,
        severity: "medium",
        category: "tool-shadowing",
        targetType: "mcp",
        targetId: owners.join(","),
        message: `Sensitive tool "${toolName}" is exposed by ${owners.length} MCP servers (${owners.join(", ")}).`,
        evidence: owners.join(", "),
        recommendation: "SkillPalace isolates tools by serverId::toolName, but confirm all listed servers are trusted."
      });
    }
  }

  if (options.pin) {
    await saveToolPins(pinStore);
  }

  const order: Record<SecuritySeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.targetId.localeCompare(b.targetId));

  let critical = 0;
  let high = 0;
  let medium = 0;
  let low = 0;
  for (const f of findings) {
    if (f.severity === "critical") critical += 1;
    else if (f.severity === "high") high += 1;
    else if (f.severity === "medium") medium += 1;
    else low += 1;
  }

  const riskScore = Math.min(100, critical * 30 + high * 15 + medium * 5 + low * 1);

  return {
    auditedAt: new Date().toISOString(),
    safe: critical === 0 && high === 0,
    riskScore,
    summary: {
      skillsScanned: skills.length,
      mcpsScanned: mcps.length,
      toolsScanned,
      toolsPinned: Object.keys(pinStore.pins).length,
      critical,
      high,
      medium,
      low,
      rugPullDrifts
    },
    findings
  };
}
