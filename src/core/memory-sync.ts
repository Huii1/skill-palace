import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { getUserHome, normalizePathKey } from "./paths.js";
import {
  ensureMemoryVaultDirs,
  loadAllMemories,
  resolveMemoryDir,
  resolveProjectIdentity,
  saveMemory
} from "./memory-store.js";
import type { MemoryKind, MemoryTier } from "./types.js";

const execFileAsync = promisify(execFile);

export interface LegacyImportItem {
  source: string;
  memoryId: string;
  title: string;
  tier: MemoryTier;
  skipped?: boolean;
}

export interface LegacyImportReport {
  memoryDir: string;
  imported: LegacyImportItem[];
  skippedDuplicates: number;
  scannedFiles: number;
}

function makeFingerprint(sourcePath: string, content: string): string {
  return createHash("sha1")
    .update(`${normalizePathKey(sourcePath)}::${content.trim()}`)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Safely read and import existing fragmented memory Markdown files from:
 * 1. Claude Code (`~/.claude/projects/<slug>/memory/*.md`)
 * 2. Current workspace / specified `cwd` (`PROJECT_STATE.md`, `MEMORY.md`, `.palace-memory.md`)
 * Strictly read-only on source files and idempotent via content fingerprints.
 */
export async function importLegacyMemories(options: {
  includeClaude?: boolean;
  cwd?: string;
  dryRun?: boolean;
  memoryDir?: string;
} = {}): Promise<LegacyImportReport> {
  const memoryDir = options.dryRun
    ? (options.memoryDir || (await resolveMemoryDir()))
    : await ensureMemoryVaultDirs(options.memoryDir);
  const existing = await loadAllMemories(memoryDir);
  const existingFingerprints = new Set(
    existing.map((m) => m.originFingerprint).filter(Boolean) as string[]
  );

  const imported: LegacyImportItem[] = [];
  let skippedDuplicates = 0;
  let scannedFiles = 0;

  const tryImportFile = async (
    filePath: string,
    meta: {
      tier: MemoryTier;
      kind: MemoryKind;
      sourceAgent: string;
      projectKey?: string;
      projectName?: string;
      projectPath?: string;
      tags?: string[];
    }
  ) => {
    if (!existsSync(filePath)) return;
    scannedFiles += 1;
    const raw = (await readFile(filePath, "utf8").catch(() => "")).trim();
    if (!raw || raw.length < 20) return;

    const fp = makeFingerprint(filePath, raw);
    if (existingFingerprints.has(fp)) {
      skippedDuplicates += 1;
      return;
    }

    const h1 = raw.match(/^#\s+(.+)$/m);
    const title = h1 ? h1[1].trim() : basename(filePath, ".md");
    const clipped = raw.length > 6000 ? `${raw.slice(0, 6000)}\n\n...(imported & truncated)` : raw;

    if (options.dryRun) {
      existingFingerprints.add(fp);
      imported.push({
        source: filePath,
        memoryId: "(dry-run)",
        title,
        tier: meta.tier
      });
      return;
    }

    const { memory } = await saveMemory({
      title,
      content: clipped,
      tier: meta.tier,
      kind: meta.kind,
      projectKey: meta.projectKey,
      projectName: meta.projectName,
      projectPath: meta.projectPath,
      sourceAgent: meta.sourceAgent,
      tags: ["imported", ...(meta.tags || [])],
      originFingerprint: fp,
      autoSupersedeHandover: false,
      memoryDir
    });
    existingFingerprints.add(fp);
    imported.push({
      source: filePath,
      memoryId: memory.id,
      title: memory.title,
      tier: memory.tier
    });
  };

  // 1. Claude Code native project memories: ~/.claude/projects/*/memory/*.md (skip scratch sandboxes)
  if (options.includeClaude !== false) {
    const claudeProjectsDir = join(getUserHome(), ".claude", "projects");
    if (existsSync(claudeProjectsDir)) {
      const projDirs = await readdir(claudeProjectsDir, { withFileTypes: true }).catch(() => []);
      for (const ent of projDirs) {
        if (!ent.isDirectory()) continue;
        if (/scratch-workspaces|temp|tmp/i.test(ent.name)) continue;
        const memSubDir = join(claudeProjectsDir, ent.name, "memory");
        if (!existsSync(memSubDir)) continue;
        const files = await readdir(memSubDir, { withFileTypes: true }).catch(() => []);
        for (const f of files) {
          if (!f.isFile() || !f.name.toLowerCase().endsWith(".md")) continue;
          const isIndex = f.name.toLowerCase() === "memory.md";
          await tryImportFile(join(memSubDir, f.name), {
            tier: isIndex ? "evergreen" : "project",
            kind: isIndex ? "fact" : "decision",
            sourceAgent: "claude",
            projectKey: `claude-${ent.name.slice(-28).replace(/[^a-z0-9_-]/gi, "-")}`,
            projectName: ent.name,
            tags: ["claude-legacy"]
          });
        }
      }
    }
  }

  // 2. Workspace state/memory files in cwd (or parent project root)
  if (options.cwd) {
    const proj = resolveProjectIdentity(options.cwd);
    const searchDirs = Array.from(
      new Set([resolve(options.cwd), ...(proj ? [proj.projectRoot] : [])])
    );
    const candidateNames = ["PROJECT_STATE.md", "MEMORY.md", ".palace-memory.md"];
    for (const dir of searchDirs) {
      for (const name of candidateNames) {
        const full = join(dir, name);
        if (!existsSync(full)) continue;
        await tryImportFile(full, {
          tier: "project",
          kind: name === "PROJECT_STATE.md" ? "handover" : "fact",
          sourceAgent: "workspace-import",
          projectKey: proj?.projectKey,
          projectName: proj?.projectName || basename(dirname(full)),
          projectPath: proj?.projectRoot,
          tags: [name.toLowerCase().replace(/\.md$/, "")]
        });
      }
    }
  }

  return {
    memoryDir,
    imported,
    skippedDuplicates,
    scannedFiles
  };
}

export interface GitSyncReport {
  memoryDir: string;
  initializedNow: boolean;
  committed: boolean;
  commitMessage?: string;
  pushed: boolean;
  pulled: boolean;
  remoteUrl?: string;
  summary: string;
}

async function runGit(cwd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync("git", args, {
    cwd,
    timeout: 20_000,
    windowsHide: true
  });
  return {
    stdout: String(res.stdout || "").trim(),
    stderr: String(res.stderr || "").trim()
  };
}

/**
 * Initialize Git (if needed), write a clean `.gitignore` (ignoring `.index-cache.json`),
 * commit new/updated Markdown memories, and optionally pull/push with a configured remote.
 */
export async function syncMemoryRepo(options: {
  remote?: string;
  message?: string;
  memoryDir?: string;
} = {}): Promise<GitSyncReport> {
  const memoryDir = await ensureMemoryVaultDirs(options.memoryDir);
  let initializedNow = false;

  if (!existsSync(join(memoryDir, ".git"))) {
    await runGit(memoryDir, ["init"]);
    initializedNow = true;
  }

  // Ensure derived cache & temp files are never committed
  const gitignorePath = join(memoryDir, ".gitignore");
  const requiredIgnores = [".index-cache.json", "*.tmp", ".DS_Store", "Thumbs.db"];
  const curIgnore = existsSync(gitignorePath) ? await readFile(gitignorePath, "utf8") : "";
  const missingIgnores = requiredIgnores.filter((line) => !curIgnore.includes(line));
  if (missingIgnores.length > 0) {
    const nextIgnore = `${curIgnore.trimEnd()}\n${missingIgnores.join("\n")}\n`.trimStart();
    await writeFile(gitignorePath, nextIgnore, "utf8");
  }

  // Ensure local repo has commit identity fallback so `git commit` works on fresh machines
  const hasName = await runGit(memoryDir, ["config", "user.name"]).then((r) => Boolean(r.stdout)).catch(() => false);
  const hasEmail = await runGit(memoryDir, ["config", "user.email"]).then((r) => Boolean(r.stdout)).catch(() => false);
  if (!hasName) await runGit(memoryDir, ["config", "user.name", "SkillPalace"]).catch(() => {});
  if (!hasEmail) await runGit(memoryDir, ["config", "user.email", "skill-palace@local"]).catch(() => {});

  // Optionally set or update remote origin
  let remoteUrl = options.remote?.trim();
  if (remoteUrl) {
    const existingRemote = await runGit(memoryDir, ["remote", "get-url", "origin"])
      .then((r) => r.stdout)
      .catch(() => "");
    if (existingRemote) {
      await runGit(memoryDir, ["remote", "set-url", "origin", remoteUrl]);
    } else {
      await runGit(memoryDir, ["remote", "add", "origin", remoteUrl]);
    }
  } else {
    remoteUrl = await runGit(memoryDir, ["remote", "get-url", "origin"])
      .then((r) => r.stdout)
      .catch(() => "");
  }

  await runGit(memoryDir, ["add", "-A"]);
  const status = await runGit(memoryDir, ["status", "--porcelain"]);
  let committed = false;
  let commitMessage: string | undefined;

  if (status.stdout) {
    const changedCount = status.stdout.split(/\r?\n/).filter(Boolean).length;
    commitMessage =
      options.message?.trim() ||
      `memory: sync ${changedCount} note(s) (${new Date().toISOString().slice(0, 16).replace("T", " ")})`;
    await runGit(memoryDir, ["commit", "-m", commitMessage]);
    committed = true;
  }

  let pulled = false;
  let pushed = false;
  let remoteNote = "";

  if (remoteUrl) {
    try {
      await runGit(memoryDir, ["pull", "--rebase", "--autostash", "origin", "HEAD"]);
      pulled = true;
    } catch {
      // First push to empty remote repo will fail pull; proceed to push
    }
    try {
      await runGit(memoryDir, ["push", "-u", "origin", "HEAD"]);
      pushed = true;
    } catch (err) {
      remoteNote = ` (remote push skipped: ${err instanceof Error ? err.message.split("\n")[0] : "auth/network"})`;
    }
  }

  const summary = committed
    ? `Committed "${commitMessage}"${pushed ? " & pushed to origin" : remoteUrl ? remoteNote : " (local Git snapshot ready; pass --remote <url> to sync across machines)"}`
    : pushed
      ? "Memory vault already clean & synced with origin."
      : "Memory vault clean — no new changes to commit.";

  return {
    memoryDir,
    initializedNow,
    committed,
    commitMessage,
    pushed,
    pulled,
    remoteUrl: remoteUrl || undefined,
    summary
  };
}
