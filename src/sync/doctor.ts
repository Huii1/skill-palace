import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import YAML from "yaml";
import { getAllClientAdapters } from "../adapters/clients.js";
import { removeRuleBlock, RULE_START_MARKER } from "../adapters/types.js";
import { computeMemoryStats, ensureMemoryVaultDirs } from "../core/memory-store.js";
import { loadPalaceState, savePalaceState } from "../core/store.js";
import type { ClientId } from "../core/types.js";
import { BackupRecorder, listBackups } from "./backup.js";

export interface DoctorIssue {
  severity: "error" | "warn" | "info";
  category: "mcp" | "skill" | "client-config" | "backup" | "memory";
  target: string;
  message: string;
  suggestion: string;
}

export interface DoctorReport {
  checkedAt: string;
  healthy: boolean;
  summary: {
    skillsChecked: number;
    skillsBroken: number;
    mcpsChecked: number;
    mcpsBroken: number;
    clientsChecked: number;
    clientsValid: number;
    backupsAvailable: number;
    memoriesActive: number;
  };
  issues: DoctorIssue[];
}

function looksAbsolutePath(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/");
}

/**
 * Comprehensive health check across all Skills, MCP executable paths, client configs, and backups.
 */
export async function runPalaceDoctor(clients?: ClientId[]): Promise<DoctorReport> {
  const state = await loadPalaceState();
  const issues: DoctorIssue[] = [];

  // 1. Skills physical integrity
  const skills = Object.values(state.skills);
  let skillsBroken = 0;
  for (const s of skills) {
    const md = join(s.activePath, "SKILL.md");
    if (!existsSync(md)) {
      skillsBroken += 1;
      issues.push({
        severity: "error",
        category: "skill",
        target: s.id,
        message: `SKILL.md not found at ${md}`,
        suggestion: "Run `palace scan` or `palace restore` to reconcile missing skill files."
      });
    }
  }

  // 2. MCP executable & script path integrity
  const mcps = Object.values(state.mcpServers);
  let mcpsBroken = 0;
  for (const m of mcps) {
    if (m.disabled) continue;
    if (m.transport.type === "stdio") {
      const cmd = m.transport.command;
      let broken = false;
      if (looksAbsolutePath(cmd) && !existsSync(cmd)) {
        broken = true;
        issues.push({
          severity: "warn",
          category: "mcp",
          target: m.id,
          message: `Executable path does not exist: ${cmd} (from ${m.sourceClients.join(", ") || "manual"})`,
          suggestion: `Reinstall the tool backing "${m.id}" or remove this stale entry from its source client config.`
        });
      }
      for (const arg of m.transport.args || []) {
        if (!looksAbsolutePath(arg)) continue;
        // Skip compound shell command strings (e.g. "C:\...\node.exe C:\...\script.mjs") where tokens individually exist
        if (existsSync(arg)) continue;
        const firstToken = arg.split(/\s+/)[0];
        if (arg.includes(" ") && looksAbsolutePath(firstToken) && existsSync(firstToken)) {
          continue;
        }
        broken = true;
        issues.push({
          severity: "warn",
          category: "mcp",
          target: m.id,
          message: `Referenced script/file path does not exist: ${arg}`,
          suggestion: `Verify the script path for MCP "${m.id}" before invoking.`
        });
        break;
      }
      if (broken) mcpsBroken += 1;
    } else if (!/^https?:\/\//i.test(m.transport.url)) {
      mcpsBroken += 1;
      issues.push({
        severity: "error",
        category: "mcp",
        target: m.id,
        message: `Invalid HTTP/SSE URL: ${m.transport.url}`,
        suggestion: "Fix the MCP server URL."
      });
    }
  }

  // 3. Installed client configuration syntax & registration audit
  const adapters = getAllClientAdapters().filter(
    (a) => a.isInstalled() && (!clients || clients.length === 0 || clients.includes(a.id))
  );
  let clientsValid = 0;

  for (const a of adapters) {
    const cfgPath = a.getMcpConfigPath();
    const rulePath = a.getRuleFilePath();
    let ok = true;

    if (existsSync(cfgPath)) {
      try {
        const raw = await readFile(cfgPath, "utf8");
        if (cfgPath.endsWith(".json")) {
          JSON.parse(raw);
        } else if (cfgPath.endsWith(".toml")) {
          parseToml(raw);
        } else if (cfgPath.endsWith(".yml") || cfgPath.endsWith(".yaml")) {
          YAML.parse(raw);
        }

        if (state.managedClients.includes(a.id) && !raw.includes("skill-palace")) {
          ok = false;
          issues.push({
            severity: "error",
            category: "client-config",
            target: a.id,
            message: `Managed client config ${cfgPath} is missing skill-palace MCP entry.`,
            suggestion: `Run \`palace apply --clients ${a.id}\` to re-register.`
          });
        }
      } catch (err) {
        ok = false;
        issues.push({
          severity: "error",
          category: "client-config",
          target: a.id,
          message: `Syntax error in ${cfgPath}: ${err instanceof Error ? err.message : String(err)}`,
          suggestion: "Run `palace restore` immediately to restore the last known-good snapshot."
        });
      }
    }

    if (state.managedClients.includes(a.id)) {
      const skipDedupGemini =
        a.id === "gemini-cli" && state.managedClients.includes("antigravity");
      if (skipDedupGemini) {
        if (existsSync(rulePath) && (await readFile(rulePath, "utf8")).includes(RULE_START_MARKER)) {
          issues.push({
            severity: "info",
            category: "client-config",
            target: a.id,
            message: `Duplicate SkillPalace rule block detected in ${rulePath} (already covered by ~/.gemini/config/GEMINI.md).`,
            suggestion: "Run `palace apply` to deduplicate and save ~250 tokens/turn."
          });
        }
      } else if (!existsSync(rulePath) || !(await readFile(rulePath, "utf8")).includes(RULE_START_MARKER)) {
        issues.push({
          severity: "warn",
          category: "client-config",
          target: a.id,
          message: `Cross-window anti-amnesia rule block missing in ${rulePath}.`,
          suggestion: `Run \`palace apply --clients ${a.id}\` to re-inject.`
        });
      }
    }

    if (ok) clientsValid += 1;
  }

  // 4. Backup snapshots check
  const backups = await listBackups();
  if (state.managedClients.length > 0 && backups.length === 0) {
    issues.push({
      severity: "warn",
      category: "backup",
      target: "backups",
      message: "Managed clients exist but no rollback snapshots found.",
      suggestion: "Always apply via `palace apply` so automatic snapshots are recorded."
    });
  }

  // 5. Shared Memory Vault check
  const memStats = await computeMemoryStats().catch(() => null);
  const memoriesActive = memStats?.active ?? 0;

  const hasFatal = issues.some((i) => i.severity === "error");

  return {
    checkedAt: new Date().toISOString(),
    healthy: !hasFatal,
    summary: {
      skillsChecked: skills.length,
      skillsBroken,
      mcpsChecked: mcps.length,
      mcpsBroken,
      clientsChecked: adapters.length,
      clientsValid,
      backupsAvailable: backups.length,
      memoriesActive
    },
    issues
  };
}

export interface DoctorFixAction {
  category: DoctorIssue["category"];
  target: string;
  action: string;
  applied: boolean;
}

export interface DoctorFixReport {
  fixedAt: string;
  dryRun: boolean;
  backupId?: string;
  actions: DoctorFixAction[];
  after: DoctorReport;
}

/**
 * Safe self-healing repair (`palace doctor --fix`):
 * Always creates a backup snapshot before modifying any file or palace state.
 */
export async function fixPalaceIssues(options: {
  clients?: ClientId[];
  dryRun?: boolean;
} = {}): Promise<DoctorFixReport> {
  const dryRun = Boolean(options.dryRun);
  const before = await runPalaceDoctor(options.clients);
  const state = await loadPalaceState();
  const actions: DoctorFixAction[] = [];
  const recorder = dryRun ? null : new BackupRecorder("palace-doctor-fix", state.managedClients);
  let stateChanged = false;

  // 1. Ensure shared memory vault folders exist
  if (!dryRun) {
    await ensureMemoryVaultDirs().catch(() => {});
  }

  // 2. Reconcile missing Skill directories (fallback to vaultPath/originalPath if intact, otherwise prune dead index entry)
  for (const issue of before.issues.filter((i) => i.category === "skill")) {
    const rec = state.skills[issue.target];
    if (!rec) continue;
    const alt = [rec.vaultPath, ...rec.originalPaths].find(
      (p) => p && existsSync(join(p, "SKILL.md"))
    );
    if (alt) {
      actions.push({
        category: "skill",
        target: rec.id,
        action: `Relinked activePath to valid directory ${alt}`,
        applied: !dryRun
      });
      if (!dryRun) {
        rec.activePath = alt;
        rec.updatedAt = new Date().toISOString();
        stateChanged = true;
      }
    } else {
      actions.push({
        category: "skill",
        target: rec.id,
        action: `Removed dangling index entry for deleted skill "${rec.id}"`,
        applied: !dryRun
      });
      if (!dryRun) {
        delete state.skills[rec.id];
        stateChanged = true;
      }
    }
  }

  // 3. Soft-disable broken non-system MCP entries (never destroys external client config files)
  for (const issue of before.issues.filter((i) => i.category === "mcp")) {
    const rec = state.mcpServers[issue.target];
    if (!rec || rec.isSystemBase || rec.disabled) continue;
    actions.push({
      category: "mcp",
      target: rec.id,
      action: `Marked broken MCP "${rec.id}" as disabled in Palace index (${issue.message})`,
      applied: !dryRun
    });
    if (!dryRun) {
      rec.disabled = true;
      rec.updatedAt = new Date().toISOString();
      stateChanged = true;
    }
  }

  // 4. Deduplicate Gemini CLI rule block when Antigravity already manages ~/.gemini/config/GEMINI.md
  for (const issue of before.issues.filter(
    (i) => i.category === "client-config" && i.severity === "info" && i.message.includes("Duplicate SkillPalace rule block")
  )) {
    const adapter = getAllClientAdapters().find((a) => a.id === issue.target);
    if (!adapter) continue;
    const rulePath = adapter.getRuleFilePath();
    actions.push({
      category: "client-config",
      target: adapter.id,
      action: `Removed duplicate SkillPalace rule block from ${rulePath}`,
      applied: !dryRun
    });
    if (!dryRun) {
      if (recorder) await recorder.backupFile(adapter.id, rulePath);
      await removeRuleBlock(rulePath).catch(() => {});
    }
  }

  if (stateChanged && !dryRun) {
    await savePalaceState(state);
  }
  const manifest = recorder ? await recorder.finalize() : null;
  const after = dryRun ? before : await runPalaceDoctor(options.clients);

  return {
    fixedAt: new Date().toISOString(),
    dryRun,
    backupId: manifest?.id,
    actions,
    after
  };
}
