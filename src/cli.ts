#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { getAllClientAdapters } from "./adapters/clients.js";
import { computeMemoryStrength, searchMemories } from "./core/memory-search.js";
import {
  computeMemoryStats,
  loadAllMemories,
  manageMemoryRecord,
  saveMemory
} from "./core/memory-store.js";
import { importLegacyMemories, syncMemoryRepo } from "./core/memory-sync.js";
import { getPalacePaths } from "./core/paths.js";
import { runReflexHook, runStopCaptureHook } from "./core/reflex.js";
import { evolveFromGitHubRepo, scoutGitHubCapabilities } from "./core/scout.js";
import { searchPalace } from "./core/search.js";
import { auditPalaceSecurity } from "./core/security-audit.js";
import {
  loadPalaceConfig,
  loadPalaceState,
  loadUsageMemory,
  savePalaceConfig,
  savePalaceState
} from "./core/store.js";
import { computeAutoHotPocketRecommendations, loadTelemetry } from "./core/telemetry.js";
import { computeTokenAudit } from "./core/token-audit.js";
import type {
  ClientId,
  MemoryKind,
  MemoryTier,
  PalaceState,
  TokenAuditSummary
} from "./core/types.js";
import { startPalaceHttpGateway } from "./mcp/http-server.js";
import { startPalaceStdioServer } from "./mcp/server.js";
import { listBackups, restoreBackup } from "./sync/backup.js";
import { fixPalaceIssues, runPalaceDoctor } from "./sync/doctor.js";
import { manageReflexHooks } from "./sync/hooks.js";
import { runEcosystemUpdate } from "./sync/updater.js";
import {
  addLocalSkillToPalace,
  applyPalace,
  autoIngestIfNeeded,
  moveItemToRoom,
  resolvePalaceLaunchSpec,
  scanAllClients,
  setPinStatus
} from "./sync/engine.js";
import { runPalaceVerify } from "./sync/verify.js";
import { startPalaceWatcher } from "./sync/watcher.js";
import { startPalaceUiServer } from "./ui/server.js";

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  red: "\x1b[31m"
};

function parseArgs(argv: string[]) {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  const multiValueFlags = new Set(["clients"]);
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq > 0) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (!next || next.startsWith("--")) {
          flags[key] = true;
        } else if (multiValueFlags.has(key)) {
          // Absorb multiple space-separated tokens too (handles PowerShell unquoted comma array expansion)
          const vals: string[] = [];
          while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
            vals.push(argv[i + 1]);
            i += 1;
          }
          flags[key] = vals.join(",");
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { command: positional[0] || "help", args: positional.slice(1), flags };
}

function parseClientsFlag(raw: string | boolean | undefined): ClientId[] | undefined {
  if (typeof raw !== "string" || !raw.trim() || raw.trim() === "all") return undefined;
  const list = raw
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase() as ClientId)
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
}

function printAuditBanner(state: PalaceState, audit: TokenAuditSummary, detectedClients: ClientId[]) {
  console.log("");
  console.log(`${C.bold}${C.cyan}🏛️  SkillPalace — Memory Palace Token Audit${C.reset}`);
  console.log(`${C.dim}──────────────────────────────────────────────────────────────────${C.reset}`);
  console.log(
    `  Detected Clients : ${C.bold}${detectedClients.join(", ") || "(none)"}${C.reset}`
  );
  console.log(
    `  Total Discovered : ${C.bold}${audit.before.skillCount}${C.reset} Skills, ${C.bold}${audit.before.mcpServerCount}${C.reset} MCP Servers, ${C.bold}${state.combos.length}${C.reset} Combos`
  );
  console.log(
    `  Startup Tokens   : ${C.yellow}${audit.before.totalStartupTokens.toLocaleString()}${C.reset}  →  ${C.green}${C.bold}${audit.after.totalStartupTokens.toLocaleString()}${C.reset}  (${C.green}${C.bold}-${audit.savedPercent}%${C.reset}, saving ~${audit.savedTokens.toLocaleString()} tokens/turn)`
  );
  console.log(
    `  Hot Pocket (Pin) : ${audit.after.pinnedSkillCount} Skills, ${audit.after.pinnedMcpCount} MCPs`
  );
  console.log(`${C.dim}──────────────────────────────────────────────────────────────────${C.reset}`);

  const skills = Object.values(state.skills);
  const mcps = Object.values(state.mcpServers);
  console.log(`${C.bold}  Memory Palace Rooms:${C.reset}`);
  for (const room of state.rooms) {
    const sc = skills.filter((s) => s.room === room.id).length;
    const mc = mcps.filter((m) => m.room === room.id).length;
    if (sc === 0 && mc === 0) continue;
    const cc = state.combos.filter((c) => c.room === room.id).length;
    console.log(
      `    ${room.icon} ${room.id.padEnd(23)} ${room.nameZh.padEnd(10)} ${String(sc).padStart(3)} Skills | ${String(mc).padStart(2)} MCPs | ${cc} Combos`
    );
  }
  console.log("");
}

function openBrowser(url: string) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
}

function printHelp() {
  console.log(`
${C.bold}${C.cyan}🏛️  SkillPalace (v3.0.0 Citadel)${C.reset} — Memory Palace for AI Skills, MCPs, Security Shield & Cross-Agent Shared Memory

${C.bold}Usage:${C.reset}
  palace <command> [options]

${C.bold}Core Commands:${C.reset}
  init [--yes] [--clients a,b]         One-step onboarding: scan, preview (or apply + install reflex hooks with --yes)
  scan [--json]                        Scan 10 clients (AGY/Claude/Codex/Cursor/Trae/Cline/Roo/Windsurf/DSH/Gemini)
  status [--json]                      Show Memory Palace rooms, Hot-Pocket items, and Before/After Token audit
  apply [--dry-run] [--clients a,b]    Backup & activate SkillPalace across clients (vault non-pinned skills + MCP gateway)
        [--preserve-headless-compat]   Keep Codex/DSH native MCP entries intact for headless bot scripts
        [--no-archive-skills]          Only configure MCP gateway & rules without moving Skill directories
        [--no-prune-mcps]              Keep existing MCP servers alongside skill-palace
  restore [backup-id]                  100% lossless restore from a timestamped backup snapshot
  backups                              List all available rollback snapshots
  doctor [--fix] [--dry-run] [--json]  Audit & safely auto-heal broken Skills, ghost MCPs, duplicate rules & memory vault
  audit [--pin] [--strict] [--json]    Zero-cloud Security Shield: scan Skills & MCPs for poisoning/BiDi/exfil + Rug-Pull SHA-256 Pin
  update [--check|--apply] [--json]    Ecosystem Updater: LFS-safe sparse skills.sh sync + dirty-protected Git MCPs + NPM MCPs
         [--skills-only|--git-only|--npm-only]
  stats [--json]                       Show cumulative tokens saved, telemetry & Auto-HotPocket promote/demote recommendations
  verify [--probe-mcp <id>]            Run live end-to-end MCP gateway verification (L0->L1->L2->L3)
  export-mcp                           Print universal mcpServers JSON snippet for Cherry Studio / Zed / any MCP client

${C.bold}Palace Management:${C.reset}
  search <query> [--room <id>]         Test Hybrid RRF v3 (BM25 + subword semantic + synonym) search across all rooms
  pin <id> / unpin <id>                Promote to Hot Pocket (native) or return to Memory Palace vault
  move <id> <room-id>                  Move a Skill or MCP server into another room
  add <local-skill-dir> [--room <id>]  Import a local Skill folder directly into the Palace Vault
  scout <query> [--kind all|mcp|skill] Scout GitHub for top-starred Skills & MCPs (auto-uses gh CLI / GITHUB_TOKEN)
  evolve <owner/repo> [--as-mcp]       Import GitHub Skill pack OR register dormant MCP server (auto security-audited)
  hooks <install|remove> [--clients]   Install/remove Neural Reflex + Stop auto-capture hooks (Antigravity & Claude)
  reflex --client <agy|claude> [--event prompt|stop|precompact]  Internal <15ms hook runner
  memory <list|search|add|handover|import|sync|stats>            Cross-Agent Shared Memory (Obsidian MD + Git)
  watch                                Real-time auto-ingest watcher for newly installed Skills & MCPs

${C.bold}Runtime & UI:${C.reset}
  serve [--http] [--port 4790]         Run MCP server (default stdio; --http starts shared Streamable HTTP local gateway)
  ui [--port 4789] [--daemon|--stop|--status] [--no-open]        Launch Memory Palace & Knowledge Graph Web UI
`);
}

async function main() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));

  if (command === "help" || flags.help || flags.h) {
    printHelp();
    return;
  }

  if (command === "reflex") {
    const client = flags.client === "claude" ? "claude" : "antigravity";
    const event = typeof flags.event === "string" ? flags.event.toLowerCase() : "prompt";
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const stdinText = Buffer.concat(chunks).toString("utf8");
    const output =
      event === "stop" || event === "precompact"
        ? await runStopCaptureHook(client, stdinText, event === "precompact" ? "precompact" : "stop")
        : await runReflexHook(client, stdinText);
    process.stdout.write(output);
    return;
  }

  if (command === "memory") {
    const sub = (args[0] || "list").toLowerCase();
    const rest = args.slice(1);

    if (sub === "stats") {
      const stats = await computeMemoryStats();
      if (flags.json) {
        console.log(JSON.stringify(stats, null, 2));
        return;
      }
      console.log(`\n${C.bold}${C.cyan}🧠 SkillPalace Shared Memory Vault${C.reset}`);
      console.log(`  Directory : ${stats.memoryDir} (Obsidian-compatible Markdown)`);
      console.log(
        `  Counts    : ${C.green}${stats.active}${C.reset} active | ${stats.superseded} superseded | ${stats.archived} archived`
      );
      console.log(
        `  Tiers     : evergreen=${stats.byTier.evergreen} | room=${stats.byTier.room} | project=${stats.byTier.project} (handovers=${stats.activeHandovers}) | episodic=${stats.byTier.episodic}`
      );
      console.log(
        `  Agents    : ${Object.entries(stats.byAgent).map(([k, v]) => `${k}(${v})`).join(", ") || "(none)"}`
      );
      console.log(
        `  Git Sync  : ${stats.gitInitialized ? (stats.gitRemote ? `ready (${stats.gitRemote})` : "local git initialized") : "not initialized (run `palace memory sync`)"}\n`
      );
      return;
    }

    if (sub === "add" || sub === "handover") {
      const isHandover = sub === "handover";
      const title = isHandover
        ? typeof flags.title === "string" && flags.title.trim()
          ? flags.title.trim()
          : `Project Handover (${new Date().toISOString().slice(0, 16).replace("T", " ")})`
        : rest[0] || (typeof flags.title === "string" ? flags.title : "");
      const content = isHandover
        ? rest.join(" ").trim() || (typeof flags.content === "string" ? flags.content : "")
        : (typeof flags.content === "string" ? flags.content : rest.slice(1).join(" ")).trim();
      if (!title || !content) {
        console.error(
          isHandover
            ? "Usage: palace memory handover <summary text> [--cwd <dir>] [--agent <name>]"
            : "Usage: palace memory add <title> --content <text> [--tier evergreen|room|project|episodic] [--room <id>]"
        );
        process.exitCode = 1;
        return;
      }
      const res = await saveMemory({
        title,
        content,
        tier: isHandover
          ? "project"
          : typeof flags.tier === "string"
            ? (flags.tier as MemoryTier)
            : undefined,
        kind: isHandover
          ? "handover"
          : typeof flags.kind === "string"
            ? (flags.kind as MemoryKind)
            : undefined,
        room: typeof flags.room === "string" ? flags.room : undefined,
        cwd: typeof flags.cwd === "string" ? flags.cwd : process.cwd(),
        sourceAgent: typeof flags.agent === "string" ? flags.agent : "cli",
        supersedes: typeof flags.supersedes === "string" ? flags.supersedes : undefined,
        tags: typeof flags.tags === "string" ? flags.tags.split(/[,;\s]+/).filter(Boolean) : undefined,
        importance: typeof flags.importance === "string" ? Number(flags.importance) : undefined
      });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(
        `${C.green}✓${C.reset} Saved memory ${C.bold}${res.memory.id}${C.reset} [${res.memory.tier}/${res.memory.kind}] → ${res.memory.filePath}`
      );
      if (res.supersededIds.length > 0) {
        console.log(`  Superseded previous: ${res.supersededIds.join(", ")}`);
      }
      return;
    }

    if (sub === "import") {
      const report = await importLegacyMemories({
        includeClaude: flags["no-claude"] !== true,
        cwd: typeof flags.cwd === "string" ? flags.cwd : process.cwd(),
        dryRun: Boolean(flags["dry-run"])
      });
      if (flags.json) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }
      console.log(
        `${C.green}✓${C.reset} Legacy Memory Import${flags["dry-run"] ? " (DRY-RUN)" : ""}: scanned ${report.scannedFiles} file(s), ${flags["dry-run"] ? "would import" : "imported"} ${C.bold}${report.imported.length}${C.reset}, skipped ${report.skippedDuplicates} duplicate(s).`
      );
      for (const item of report.imported) {
        console.log(`  - [${item.tier}] ${C.cyan}${item.memoryId}${C.reset} "${item.title}" ← ${item.source}`);
      }
      return;
    }

    if (sub === "sync") {
      const report = await syncMemoryRepo({
        remote: typeof flags.remote === "string" ? flags.remote : undefined,
        message: typeof flags.message === "string" ? flags.message : undefined
      });
      if (flags.json) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }
      console.log(`${C.green}✓${C.reset} ${report.summary}`);
      return;
    }

    if (sub === "promote" || sub === "archive" || sub === "restore" || sub === "delete") {
      const id = rest[0];
      if (!id) {
        console.error(`Usage: palace memory ${sub} <memory-id>`);
        process.exitCode = 1;
        return;
      }
      const res = await manageMemoryRecord({
        action: sub as "promote" | "archive" | "restore" | "delete",
        id,
        targetTier: typeof flags.tier === "string" ? (flags.tier as MemoryTier) : undefined,
        room: typeof flags.room === "string" ? flags.room : undefined
      });
      console.log(
        res.deleted
          ? `${C.green}✓${C.reset} Permanently deleted memory ${res.memory.id}`
          : `${C.green}✓${C.reset} Memory ${res.memory.id}: tier=${res.memory.tier}, status=${res.memory.status}`
      );
      return;
    }

    // list or search
    const all = await loadAllMemories();
    const query = sub === "search" ? rest.join(" ").trim() : "";
    const hits = searchMemories(all, {
      query,
      cwd: flags.project ? (typeof flags.cwd === "string" ? flags.cwd : process.cwd()) : undefined,
      room: typeof flags.room === "string" ? flags.room : undefined,
      tier: typeof flags.tier === "string" ? (flags.tier as MemoryTier) : undefined,
      kind: typeof flags.kind === "string" ? (flags.kind as MemoryKind) : undefined,
      includeHistory: Boolean(flags.all),
      isolateOtherProjects: Boolean(flags.project),
      limit: typeof flags.limit === "string" ? Number(flags.limit) : 20
    });
    if (flags.json) {
      console.log(JSON.stringify(hits, null, 2));
      return;
    }
    console.log(
      `\n${C.bold}${C.cyan}🧠 Shared Memories (${hits.length}${query ? ` matching "${query}"` : ""})${C.reset}`
    );
    for (const h of hits) {
      const m = h.memory;
      const pct = Math.round(computeMemoryStrength(m) * 100);
      console.log(
        `  [${m.tier.toUpperCase().padEnd(9)}] ${C.bold}${m.id}${C.reset} (${m.kind} | ${m.sourceAgent} | ${pct}%) — ${m.title}`
      );
    }
    console.log("");
    return;
  }

  if (command === "scout") {
    const query = args.join(" ").trim();
    if (!query) {
      console.error("Usage: palace scout <query> [--kind all|mcp|skill]");
      process.exitCode = 1;
      return;
    }
    const state = await loadPalaceState();
    const report = await scoutGitHubCapabilities(query, state, {
      kind: (typeof flags.kind === "string" ? flags.kind : "all") as "all" | "mcp" | "skill",
      limit: typeof flags.limit === "string" ? Number(flags.limit) : 8
    });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(`\n${C.bold}${C.cyan}🧬 SkillPalace GitHub Evolution Scout: "${report.query}"${C.reset}`);
    console.log(`  Search terms : ${report.searchKeywords}`);
    console.log(`  Advice       : ${C.green}${report.evolutionAdvice}${C.reset}\n`);
    for (const c of report.githubCandidates) {
      const badge = c.alreadyInPalace ? `${C.dim}[IN PALACE]${C.reset}` : `${C.yellow}[NEW]${C.reset}`;
      console.log(
        `  [${c.kind.toUpperCase().padEnd(5)}] ${C.bold}${c.fullName}${C.reset} (★${c.stars}) ${badge} → ${c.suggestedRoom}`
      );
      if (c.description) console.log(`          ${c.description.slice(0, 110)}`);
      console.log(`          ${C.dim}${c.url}  |  ${c.installHint}${C.reset}`);
    }
    console.log("");
    return;
  }

  if (command === "export-mcp") {
    const spec = resolvePalaceLaunchSpec();
    const snippet = {
      mcpServers: {
        "skill-palace": {
          command: spec.command,
          args: spec.args
        }
      }
    };
    console.log(JSON.stringify(snippet, null, 2));
    return;
  }

  if (command === "evolve") {
    const repo = args[0];
    if (!repo) {
      console.error("Usage: palace evolve <owner/repo-or-github-url> [--room <room-id>] [--as-mcp|--as-skill]");
      process.exitCode = 1;
      return;
    }
    const mode = flags["as-mcp"] ? "mcp" : flags["as-skill"] ? "skill" : "auto";
    const res = await evolveFromGitHubRepo(repo, {
      room: typeof flags.room === "string" ? flags.room : undefined,
      mode
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(
      `${C.green}✓${C.reset} Evolved Palace from ${C.bold}${res.repo}${C.reset} (mode=${res.mode}):`
    );
    for (const s of res.importedSkills) {
      console.log(`  - [SKILL] ${C.cyan}${s.id}${C.reset} → room "${s.room}" (${s.vaultPath})`);
    }
    if (res.registeredMcp) {
      const m = res.registeredMcp;
      console.log(
        `  - [MCP]   ${C.cyan}${m.id}${C.reset} → room "${m.room}" (cmd: ${m.command} ${m.args.join(" ")})`
      );
      if (m.envKeys.length > 0) {
        console.log(`            ${C.yellow}Env vars referenced:${C.reset} ${m.envKeys.join(", ")}`);
      }
    }
    return;
  }

  if (command === "hooks") {
    const action = args[0] === "remove" ? "remove" : "install";
    const clients = parseClientsFlag(flags.clients);
    const report = await manageReflexHooks(action, {
      clients,
      dryRun: Boolean(flags["dry-run"])
    });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(
      `${C.green}✓${C.reset} Reflex Hooks ${action.toUpperCase()}` +
        (report.backupId ? ` (backup snapshot: ${report.backupId})` : "")
    );
    for (const u of report.updatedClients) {
      console.log(`  - ${C.cyan}${u.client}${C.reset}: ${u.filePath} (changed=${u.changed})`);
    }
    return;
  }

  if (command === "serve") {
    if (flags.http) {
      const port = typeof flags.port === "string" ? Number(flags.port) : 4790;
      const gw = await startPalaceHttpGateway({
        port,
        onBeforeRequest: () => autoIngestIfNeeded()
      });
      console.log(
        `${C.green}🌐 SkillPalace Shared Streamable HTTP Gateway:${C.reset} ${C.bold}${gw.url}${C.reset} (health: http://127.0.0.1:${gw.port}/health)`
      );
      process.once("SIGINT", async () => {
        await gw.close();
        process.exit(0);
      });
      process.once("SIGTERM", async () => {
        await gw.close();
        process.exit(0);
      });
      return;
    }
    await startPalaceStdioServer({
      onBeforeRequest: () => autoIngestIfNeeded()
    });
    return;
  }

  if (command === "audit") {
    const state = await loadPalaceState();
    const report = await auditPalaceSecurity(state, { pin: Boolean(flags.pin) });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      if (flags.strict && !report.safe) process.exitCode = 1;
      return;
    }
    console.log("");
    console.log(
      `${C.bold}${report.safe ? C.green : C.red}🛡️  SkillPalace Citadel Security Shield — ${report.safe ? "SAFE" : "RISKS DETECTED"} (Risk Score: ${report.riskScore}/100)${C.reset}`
    );
    console.log(
      `  Scanned : ${report.summary.skillsScanned} Skills | ${report.summary.mcpsScanned} MCPs (${report.summary.toolsScanned} tools) | Tool Pins: ${report.summary.toolsPinned}`
    );
    console.log(
      `  Alerts  : ${C.red}critical=${report.summary.critical}${C.reset} | ${C.yellow}high=${report.summary.high}${C.reset} | medium=${report.summary.medium} | low=${report.summary.low} | rug-pull drifts=${report.summary.rugPullDrifts}`
    );
    if (flags.pin) {
      console.log(`  ${C.green}✓${C.reset} Updated SHA-256 Tool Pin lockfile (${report.summary.toolsPinned} pinned tools).`);
    }
    if (report.findings.length > 0) {
      console.log("");
      for (const f of report.findings.slice(0, 25)) {
        const badge =
          f.severity === "critical" || f.severity === "high"
            ? `${C.red}[${f.severity.toUpperCase()}]${C.reset}`
            : f.severity === "medium"
              ? `${C.yellow}[MED]${C.reset}`
              : `${C.dim}[LOW]${C.reset}`;
        console.log(`  ${badge} (${f.category}) ${C.bold}${f.targetId}${C.reset}${f.file ? ` (${f.file})` : ""}: ${f.message}`);
        console.log(`         ${C.dim}Evidence: ${f.evidence}${C.reset}`);
      }
      if (report.findings.length > 25) {
        console.log(`  ${C.dim}... and ${report.findings.length - 25} more finding(s). Use --json for full report.${C.reset}`);
      }
    }
    console.log("");
    if (flags.strict && !report.safe) process.exitCode = 1;
    return;
  }

  if (command === "update") {
    const apply = Boolean(flags.apply);
    const skillsOnly = Boolean(flags["skills-only"]);
    const gitOnly = Boolean(flags["git-only"]);
    const npmOnly = Boolean(flags["npm-only"]);
    const anyOnly = skillsOnly || gitOnly || npmOnly;
    const report = await runEcosystemUpdate({
      apply,
      includeSkills: !anyOnly || skillsOnly,
      includeGitMcps: !anyOnly || gitOnly,
      includeNpmMcps: !anyOnly || npmOnly,
      filterIds: args.length > 0 ? args : undefined
    });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log("");
    console.log(
      `${C.bold}${C.cyan}🔄 SkillPalace Ecosystem Updater (${apply ? "APPLY" : "CHECK"})${C.reset}` +
        (report.backupId ? ` | Backup: ${report.backupId}` : "")
    );
    console.log(
      `  Checked=${report.summary.totalChecked} | Up-to-date=${C.green}${report.summary.upToDate}${C.reset} | Available=${C.yellow}${report.summary.updateAvailable}${C.reset} | Updated=${C.green}${report.summary.updated}${C.reset} | Protected(Dirty)=${C.magenta}${report.summary.protectedDirty}${C.reset} | Errors=${C.red}${report.summary.errors}${C.reset}`
    );
    const interesting = report.items.filter((i) => i.status !== "up-to-date");
    if (interesting.length > 0) {
      console.log("");
      for (const item of interesting) {
        const color =
          item.status === "updated"
            ? C.green
            : item.status === "update-available"
              ? C.yellow
              : item.status === "protected-dirty"
                ? C.magenta
                : C.red;
        console.log(`  ${color}[${item.status.toUpperCase()}]${C.reset} (${item.kind}) ${C.bold}${item.name}${C.reset}: ${item.message}`);
      }
    } else {
      console.log(`  ${C.green}✓ Everything checked is already up to date!${C.reset}`);
    }
    if (!apply && report.summary.updateAvailable > 0) {
      console.log(`\n  ${C.dim}Run \`palace update --apply\` to safely upgrade with automatic rollback snapshot.${C.reset}`);
    }
    console.log("");
    return;
  }

  if (command === "stats") {
    const [state, usage, telemetry] = await Promise.all([
      loadPalaceState(),
      loadUsageMemory(),
      loadTelemetry()
    ]);
    const recs = computeAutoHotPocketRecommendations(state, usage);
    const avgMs = telemetry.totalCalls > 0 ? Math.round(telemetry.totalDurationMs / telemetry.totalCalls) : 0;
    const successRate =
      telemetry.totalCalls > 0 ? Math.round((telemetry.totalSuccess / telemetry.totalCalls) * 100) : 100;
    if (flags.json) {
      console.log(JSON.stringify({ telemetry, avgMs, successRate, recommendations: recs }, null, 2));
      return;
    }
    console.log("");
    console.log(`${C.bold}${C.cyan}📊 SkillPalace Citadel Telemetry & Auto-HotPocket${C.reset}`);
    console.log(
      `  Gateway Calls   : ${telemetry.totalCalls} (success=${successRate}%, avg=${avgMs}ms)`
    );
    console.log(
      `  Cumulative Saved: ${C.green}${C.bold}~${telemetry.cumulativeTokensSaved.toLocaleString()} tokens${C.reset}`
    );
    if (recs.length > 0) {
      console.log(`\n${C.bold}  Auto-HotPocket Recommendations (${recs.length}):${C.reset}`);
      for (const r of recs) {
        const badge = r.action === "promote" ? `${C.yellow}[PROMOTE 🔥]${C.reset}` : `${C.green}[DEMOTE 📦]${C.reset}`;
        console.log(`    ${badge} ${C.bold}${r.id}${C.reset} (${r.itemType}/${r.room}) — ${r.reason}`);
      }
    } else {
      console.log(`  ${C.dim}Auto-HotPocket: Current Hot Pocket allocation is well-balanced.${C.reset}`);
    }
    console.log("");
    return;
  }

  if (command === "scan") {
    const clients = parseClientsFlag(flags.clients);
    const res = await scanAllClients({ clients, save: flags["no-save"] !== true });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    printAuditBanner(res.state, res.audit, res.detectedClients);
    console.log(
      `${C.green}✓${C.reset} Scan complete. Newly indexed: ${res.newlyDiscoveredSkills.length} skill(s), ${res.newlyDiscoveredMcps.length} MCP server(s).`
    );
    console.log(
      `${C.dim}Tip: Run \`palace apply --dry-run\` to inspect exact changes before modifying any client config.${C.reset}`
    );
    return;
  }

  if (command === "status") {
    const state = await loadPalaceState();
    const detected = getAllClientAdapters()
      .filter((a) => a.isInstalled())
      .map((a) => a.id);
    const audit = computeTokenAudit(state, detected);
    if (flags.json) {
      console.log(JSON.stringify({ detectedClients: detected, audit, state }, null, 2));
      return;
    }
    printAuditBanner(state, audit, detected);
    return;
  }

  if (command === "init" || command === "apply") {
    const clients = parseClientsFlag(flags.clients);
    const dryRun = Boolean(flags["dry-run"]) || (command === "init" && flags.yes !== true && flags.y !== true);
    const preserveCompat = Boolean(flags["preserve-headless-compat"]);

    if (preserveCompat && !dryRun) {
      const cfg = await loadPalaceConfig();
      cfg.preserveHeadlessMcpCompat = true;
      await savePalaceConfig(cfg);
    }

    const report = await applyPalace({
      clients,
      dryRun,
      archiveSkills: flags["no-archive-skills"] !== true,
      pruneMcps: flags["no-prune-mcps"] !== true,
      preserveHeadlessMcpCompat: preserveCompat || undefined,
      reason: command === "init" ? "palace-init" : "palace-apply"
    });

    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    const state = await loadPalaceState();
    const detected = report.clientPreviews.filter((p) => p.detected).map((p) => p.client);
    printAuditBanner(state, report.audit, detected);

    console.log(
      dryRun
        ? `${C.yellow}${C.bold}[DRY-RUN PREVIEW]${C.reset} No files were modified.`
        : `${C.green}${C.bold}[APPLIED]${C.reset} Backup snapshot ID: ${C.bold}${report.backupId}${C.reset}`
    );
    console.log(
      `  Skills to Vault  : ${report.skillsToVault.length} (Kept Pinned in Hot Pocket: ${report.skillsKeptPinned.length})`
    );
    for (const p of report.clientPreviews) {
      console.log(
        `  Client ${C.cyan}${p.client.padEnd(11)}${C.reset}: +MCP[${p.mcpsAdded.join(",") || "existing"}] pruned[${p.mcpsPruned.length}] keptPinned[${p.mcpsKeptPinned.length}] ruleUpdated=${p.ruleUpdated}`
      );
    }
    if (dryRun) {
      console.log(
        `\n${C.bold}Ready to activate?${C.reset} Run: ${C.green}palace init --yes${C.reset} (activates + installs <15ms Reflex Hooks) or ${C.green}palace apply${C.reset}.`
      );
    } else {
      if (command === "init" && flags["no-hooks"] !== true) {
        try {
          const hookRes = await manageReflexHooks("install", { clients });
          const installedCount = hookRes.updatedClients.filter((u) => u.changed).length;
          if (hookRes.updatedClients.length > 0) {
            console.log(
              `  ${C.green}⚡ Reflex Hooks${C.reset}  : synced for ${hookRes.updatedClients.map((u) => u.client).join(", ")} (changed=${installedCount})`
            );
          }
        } catch {
          // Non-fatal if reflex hooks client is not installed
        }
      }
      console.log(
        `\n${C.dim}Rollback anytime with: palace restore ${report.backupId}${C.reset}`
      );
    }
    return;
  }

  if (command === "doctor") {
    const clients = parseClientsFlag(flags.clients);
    if (flags.fix) {
      const fixReport = await fixPalaceIssues({ clients, dryRun: Boolean(flags["dry-run"]) });
      if (flags.json) {
        console.log(JSON.stringify(fixReport, null, 2));
        return;
      }
      console.log("");
      console.log(
        `${C.bold}${C.green}🩺 SkillPalace Doctor --fix${fixReport.dryRun ? " [DRY-RUN]" : ""}${C.reset}` +
          (fixReport.backupId ? ` (backup: ${fixReport.backupId})` : "")
      );
      if (fixReport.actions.length === 0) {
        console.log("  No auto-fixable issues found.");
      } else {
        for (const a of fixReport.actions) {
          console.log(`  ${C.green}✓${C.reset} (${a.category}) ${C.bold}${a.target}${C.reset}: ${a.action}`);
        }
      }
      console.log(
        `  Post-fix status: ${fixReport.after.healthy ? `${C.green}HEALTHY${C.reset}` : `${C.yellow}${fixReport.after.issues.length} issue(s) remaining${C.reset}`}\n`
      );
      return;
    }
    const report = await runPalaceDoctor(clients);
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log("");
    console.log(
      `${C.bold}${report.healthy ? C.green : C.red}🩺 SkillPalace Doctor — ${report.healthy ? "HEALTHY" : "ISSUES FOUND"}${C.reset}`
    );
    console.log(
      `  Skills  : ${report.summary.skillsChecked} checked (${report.summary.skillsBroken} broken)`
    );
    console.log(
      `  MCPs    : ${report.summary.mcpsChecked} checked (${report.summary.mcpsBroken} missing path / invalid)`
    );
    console.log(
      `  Clients : ${report.summary.clientsValid}/${report.summary.clientsChecked} configs valid | Memories: ${report.summary.memoriesActive} active | Backups: ${report.summary.backupsAvailable}`
    );
    if (report.issues.length > 0) {
      console.log("");
      for (const issue of report.issues) {
        const badge =
          issue.severity === "error"
            ? `${C.red}[ERROR]${C.reset}`
            : issue.severity === "warn"
              ? `${C.yellow}[WARN]${C.reset}`
              : `${C.cyan}[INFO]${C.reset}`;
        console.log(`  ${badge} (${issue.category}) ${C.bold}${issue.target}${C.reset}: ${issue.message}`);
        console.log(`         ${C.dim}Fix: ${issue.suggestion}${C.reset}`);
      }
    }
    console.log("");
    if (!report.healthy) process.exitCode = 1;
    return;
  }

  if (command === "verify") {
    const probeToolArgs =
      typeof flags["probe-args"] === "string"
        ? (JSON.parse(flags["probe-args"]) as Record<string, unknown>)
        : undefined;
    const report = await runPalaceVerify({
      probeMcpId: typeof flags["probe-mcp"] === "string" ? flags["probe-mcp"] : undefined,
      probeToolName: typeof flags["probe-tool"] === "string" ? flags["probe-tool"] : undefined,
      probeToolArgs,
      probeSkillId: typeof flags["probe-skill"] === "string" ? flags["probe-skill"] : undefined
    });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log("");
    console.log(
      `${C.bold}${report.allPassed ? C.green : C.red}🧪 SkillPalace Live E2E Verification — ${report.allPassed ? "ALL PASSED" : "FAILED"}${C.reset}`
    );
    for (const c of report.checks) {
      const icon = c.passed ? `${C.green}✔${C.reset}` : `${C.red}✖${C.reset}`;
      console.log(`  ${icon} ${C.bold}${c.name}${C.reset} ${C.dim}(${c.elapsedMs}ms)${C.reset}`);
      console.log(`      ${c.detail}`);
    }
    console.log("");
    if (!report.allPassed) process.exitCode = 1;
    return;
  }

  if (command === "backups") {
    const backups = await listBackups();
    if (backups.length === 0) {
      console.log("No backups found.");
      return;
    }
    for (const b of backups) {
      console.log(
        `${C.cyan}${b.id}${C.reset}  ${b.createdAt}  reason=${b.reason}  entries=${b.entries.length}  clients=[${b.clients.join(",")}]`
      );
    }
    return;
  }

  if (command === "restore") {
    const res = await restoreBackup(args[0]);
    const state = await loadPalaceState();
    state.managedClients = [];
    for (const s of Object.values(state.skills)) {
      s.vaulted = false;
      if (s.originalPaths[0]) s.activePath = s.originalPaths[0];
    }
    await savePalaceState(state);
    console.log(
      `${C.green}✓${C.reset} Restored snapshot ${C.bold}${res.manifest.id}${C.reset}: ${res.restoredFiles} config file(s), ${res.restoredSkills} skill directory(ies).`
    );
    return;
  }

  if (command === "search") {
    const query = args.join(" ").trim();
    if (!query) {
      console.error("Usage: palace search <query>");
      process.exitCode = 1;
      return;
    }
    const [state, config, usage] = await Promise.all([
      loadPalaceState(),
      loadPalaceConfig(),
      loadUsageMemory()
    ]);
    const hits = searchPalace(state, query, {
      room: typeof flags.room === "string" ? flags.room : undefined,
      limit: typeof flags.limit === "string" ? Number(flags.limit) : 10,
      config,
      usage
    });
    if (flags.json) {
      console.log(JSON.stringify(hits, null, 2));
      return;
    }
    console.log(`${C.cyan}🔍 Search: "${query}" (${hits.length} hits)${C.reset}`);
    for (const h of hits) {
      console.log(
        `  [${h.itemType.toUpperCase().padEnd(8)}] ${C.bold}${h.id}${C.reset} (${h.room}) score=${h.score} — ${h.description.slice(0, 90)}`
      );
    }
    return;
  }

  if (command === "pin" || command === "unpin") {
    const id = args[0];
    if (!id) {
      console.error(`Usage: palace ${command} <skill-or-mcp-id>`);
      process.exitCode = 1;
      return;
    }
    const res = await setPinStatus(id, command === "pin");
    console.log(
      `${C.green}✓${C.reset} ${res.kind.toUpperCase()} "${res.id}" pinned=${res.pinned}`
    );
    return;
  }

  if (command === "move") {
    const [id, room] = args;
    if (!id || !room) {
      console.error("Usage: palace move <skill-or-mcp-id> <room-id>");
      process.exitCode = 1;
      return;
    }
    const res = await moveItemToRoom(id, room);
    console.log(`${C.green}✓${C.reset} Moved ${res.kind} "${res.id}" → room "${res.room}"`);
    return;
  }

  if (command === "add") {
    const src = args[0];
    if (!src) {
      console.error("Usage: palace add <local-skill-dir> [--room <room-id>]");
      process.exitCode = 1;
      return;
    }
    const rec = await addLocalSkillToPalace(src, {
      room: typeof flags.room === "string" ? flags.room : undefined
    });
    console.log(
      `${C.green}✓${C.reset} Added skill "${rec.id}" → room "${rec.room}" (vault: ${rec.activePath})`
    );
    return;
  }

  if (command === "watch") {
    const handle = await startPalaceWatcher();
    process.once("SIGINT", () => {
      handle.close();
      process.exit(0);
    });
    process.once("SIGTERM", () => {
      handle.close();
      process.exit(0);
    });
    return;
  }

  if (command === "ui") {
    const port = typeof flags.port === "string" ? Number(flags.port) : 4789;
    const pidFile = getPalacePaths().uiPidFile;

    if (flags.stop) {
      if (!existsSync(pidFile)) {
        console.log("No SkillPalace UI daemon PID file found.");
        return;
      }
      try {
        const info = JSON.parse(await readFile(pidFile, "utf8")) as { pid?: number; port?: number };
        if (info.pid) {
          process.kill(info.pid);
          console.log(`${C.green}✓${C.reset} Stopped SkillPalace UI daemon (PID ${info.pid}).`);
        }
      } catch (err) {
        console.log(
          `${C.yellow}Note:${C.reset} Daemon process already exited (${err instanceof Error ? err.message : String(err)}).`
        );
      }
      await unlink(pidFile).catch(() => {});
      return;
    }

    if (flags.status) {
      const url = `http://127.0.0.1:${port}/api/state`;
      try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (resp.ok) {
          console.log(`${C.green}✓${C.reset} SkillPalace Web UI is running at http://127.0.0.1:${port}`);
          return;
        }
      } catch {
        // fall through
      }
      console.log(`${C.yellow}○${C.reset} SkillPalace Web UI is not running on port ${port}. Start with: palace ui --daemon`);
      return;
    }

    if (flags.daemon) {
      // Check if already alive first
      const healthUrl = `http://127.0.0.1:${port}/api/state`;
      const alreadyUp = await fetch(healthUrl, { signal: AbortSignal.timeout(800) })
        .then((r) => r.ok)
        .catch(() => false);
      if (alreadyUp) {
        console.log(`${C.green}🏛️  SkillPalace Web UI already running at:${C.reset} http://127.0.0.1:${port}`);
        if (!flags["no-open"]) openBrowser(`http://127.0.0.1:${port}`);
        return;
      }

      let daemonPid: number | undefined;
      if (process.platform === "win32") {
        // Use WMI Win32_Process.Create on Windows so the daemon escapes IDE/shell Job Objects
        const execFileAsync = promisify(execFile);
        const cmdLine = `"${process.execPath}" "${process.argv[1]}" ui --port ${port} --no-open`;
        const escaped = cmdLine.replace(/'/g, "''");
        const psScript = `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${escaped}' }; Write-Output $r.ProcessId`;
        const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", psScript], {
          timeout: 8000,
          windowsHide: true
        });
        const parsedPid = Number(String(stdout || "").trim().split(/\s+/).pop());
        if (Number.isFinite(parsedPid) && parsedPid > 0) daemonPid = parsedPid;
      } else {
        const child = spawn(
          process.execPath,
          [process.argv[1], "ui", "--port", String(port), "--no-open"],
          { detached: true, stdio: "ignore", windowsHide: true }
        );
        child.unref();
        daemonPid = child.pid;
      }

      let ready = false;
      for (let attempt = 0; attempt < 25; attempt += 1) {
        await new Promise((r) => setTimeout(r, 150));
        ready = await fetch(healthUrl, { signal: AbortSignal.timeout(500) })
          .then((r) => r.ok)
          .catch(() => false);
        if (ready) break;
      }

      if (!ready) {
        console.error(`${C.red}Failed to verify SkillPalace UI daemon on port ${port}.${C.reset}`);
        process.exitCode = 1;
        return;
      }

      await writeFile(
        pidFile,
        JSON.stringify({ pid: daemonPid, port, startedAt: new Date().toISOString() }, null, 2),
        "utf8"
      ).catch(() => {});
      console.log(
        `${C.green}🏛️  SkillPalace Web UI daemon started (PID ${daemonPid ?? "?"}):${C.reset} ${C.bold}http://127.0.0.1:${port}${C.reset}`
      );
      if (!flags["no-open"]) {
        openBrowser(`http://127.0.0.1:${port}`);
      }
      return;
    }

    // Ensure fresh scan if palace has not been scanned yet
    const st = await loadPalaceState();
    if (Object.keys(st.skills).length === 0 && Object.keys(st.mcpServers).length === 0) {
      await scanAllClients({ save: true });
    }
    const srv = await startPalaceUiServer(port);
    console.log(`${C.green}🏛️  SkillPalace Web UI running at:${C.reset} ${C.bold}${srv.url}${C.reset}`);
    if (!flags["no-open"]) {
      openBrowser(srv.url);
    }
    process.once("SIGINT", async () => {
      await srv.close();
      process.exit(0);
    });
    return;
  }

  console.error(`${C.red}Unknown command: ${command}${C.reset}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(`${C.red}SkillPalace Error:${C.reset}`, err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
