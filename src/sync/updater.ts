import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { getUserHome } from "../core/paths.js";
import { parseSkillDirectory } from "../core/skill-parser.js";
import { loadPalaceState, savePalaceState } from "../core/store.js";
import { BackupRecorder } from "./backup.js";

const execFileAsync = promisify(execFile);

export type UpdateItemKind = "skill" | "git-mcp" | "npm-mcp";

export type UpdateItemStatus =
  | "up-to-date"
  | "update-available"
  | "updated"
  | "protected-dirty"
  | "skipped"
  | "error";

export interface UpdateItemResult {
  id: string;
  kind: UpdateItemKind;
  name: string;
  source: string;
  targetPath?: string;
  currentVersion?: string;
  latestVersion?: string;
  status: UpdateItemStatus;
  message: string;
}

export interface EcosystemUpdateReport {
  checkedAt: string;
  mode: "check" | "apply";
  backupId?: string;
  summary: {
    totalChecked: number;
    upToDate: number;
    updateAvailable: number;
    updated: number;
    protectedDirty: number;
    errors: number;
  };
  items: UpdateItemResult[];
}

export interface UpdateOptions {
  apply?: boolean;
  includeSkills?: boolean;
  includeGitMcps?: boolean;
  includeNpmMcps?: boolean;
  filterIds?: string[];
  timeoutMs?: number;
}

interface SkillLockEntry {
  source?: string;
  sourceType?: string;
  sourceUrl?: string;
  skillPath?: string;
  skillFolderHash?: string;
  installedAt?: string;
  updatedAt?: string;
}

interface SkillLockFile {
  version?: number;
  skills?: Record<string, SkillLockEntry>;
}

async function runCmd(
  cmd: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {}
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const mergedEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_LFS_SKIP_SMUDGE: "1",
      ...(opts.env || {})
    };
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: opts.cwd,
      timeout: opts.timeoutMs ?? 20_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
      env: mergedEnv
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: (e.stdout || "").trim(),
      stderr: (e.stderr || e.message || String(err)).trim()
    };
  }
}

function findGitRoot(startPath: string): string | null {
  let cur = resolve(startPath);
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(join(cur, ".git"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function parseGithubOwnerRepo(source?: string, sourceUrl?: string): string | null {
  if (source && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(source.trim())) {
    return source.trim();
  }
  if (sourceUrl) {
    const m = sourceUrl.match(/github\.com[/:]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?(?:\/|$)/i);
    if (m) return m[1];
  }
  return null;
}

/**
 * Fetch remote folder tree SHA via GitHub API (zero clone needed during `--check`).
 */
async function fetchGithubFolderHash(
  ownerRepo: string,
  skillPath?: string,
  token?: string
): Promise<{ hash?: string; branch?: string; error?: string }> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "SkillPalace-Updater/3.0"
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const relDir = (skillPath || "")
    .replace(/\\/g, "/")
    .replace(/(?:^|\/)SKILL\.md$/i, "")
    .replace(/^\/+|\/+$/g, "");

  for (const branch of ["main", "master"]) {
    const url = `https://api.github.com/repos/${ownerRepo}/git/trees/${branch}?recursive=1`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    timer.unref?.();
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 404) continue;
      if (!res.ok) return { error: `GitHub API HTTP ${res.status}` };
      const data = (await res.json()) as { sha?: string; tree?: Array<{ path: string; sha: string; type: string }> };
      if (!relDir) {
        return { hash: data.sha, branch };
      }
      const match = (data.tree || []).find((e) => e.path === relDir && e.type === "tree");
      if (match) return { hash: match.sha, branch };
      const fileMatch = (data.tree || []).find((e) => e.path === `${relDir}/SKILL.md`);
      if (fileMatch) return { hash: fileMatch.sha, branch };
      return { error: `Path "${relDir}" not found on branch ${branch}` };
    } catch (err) {
      clearTimeout(timer);
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return { error: "Could not resolve main/master branch on GitHub" };
}

/**
 * Safe, non-destructive Ecosystem Update Engine (`palace update [--check|--apply]`):
 * 1. Skills.sh lockfile skills (maps directly to vault/skills/<room>/<name> + hot-pocket mirrors,
 *    using GIT_LFS_SKIP_SMUDGE=1 + sparse-checkout to defeat LFS & huge repo failures).
 * 2. Local Git MCP repositories (auto-detects dirty local modifications and protects them untouched!).
 * 3. NPM-backed MCP packages (compares installed version vs npm registry latest).
 */
export async function runEcosystemUpdate(options: UpdateOptions = {}): Promise<EcosystemUpdateReport> {
  const apply = Boolean(options.apply);
  const includeSkills = options.includeSkills !== false;
  const includeGitMcps = options.includeGitMcps !== false;
  const includeNpmMcps = options.includeNpmMcps !== false;
  const filterSet = options.filterIds?.length ? new Set(options.filterIds.map((s) => s.toLowerCase())) : null;
  const timeoutMs = options.timeoutMs ?? 25_000;

  const state = await loadPalaceState();
  const home = getUserHome();
  const items: UpdateItemResult[] = [];
  const recorder = apply ? new BackupRecorder("palace-ecosystem-update", state.managedClients) : null;
  let stateDirty = false;

  // Optional GitHub token from env or `gh auth token` for generous API rate limits
  let ghToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
  if (!ghToken && includeSkills) {
    const ghRes = await runCmd("gh", ["auth", "token"], { timeoutMs: 4000 });
    if (ghRes.ok && ghRes.stdout) ghToken = ghRes.stdout;
  }

  // ── 1. Skills.sh Lockfile Channel ──
  const lockPath = join(home, ".agents", ".skill-lock.json");
  if (includeSkills && existsSync(lockPath)) {
    let lockData: SkillLockFile = {};
    try {
      lockData = JSON.parse(await readFile(lockPath, "utf8")) as SkillLockFile;
    } catch {
      lockData = {};
    }

    const entries = Object.entries(lockData.skills || {}).filter(([name]) =>
      !filterSet || filterSet.has(name.toLowerCase()) || filterSet.has(`skill:${name.toLowerCase()}`)
    );

    // Group by GitHub repo to minimize API calls and enable shared sparse clone
    const repoCache = new Map<string, { tree?: Array<{ path: string; sha: string; type: string }>; rootSha?: string; branch?: string; error?: string }>();
    const pendingSkillUpdates: Array<{
      name: string;
      ownerRepo: string;
      branch: string;
      relDir: string;
      latestHash: string;
      entry: SkillLockEntry;
      targets: string[];
    }> = [];

    // Prefetch unique GitHub repo trees concurrently (6 workers) for blazing-fast check speed
    const uniqueRepos = Array.from(
      new Set(
        entries
          .map(([, entry]) => parseGithubOwnerRepo(entry.source, entry.sourceUrl))
          .filter((r): r is string => Boolean(r))
      )
    );
    const concurrency = 6;
    let repoCursor = 0;
    const fetchOneRepo = async (ownerRepo: string) => {
      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": "SkillPalace-Updater/3.0"
      };
      if (ghToken) headers.Authorization = `Bearer ${ghToken}`;
      for (const branch of ["main", "master"]) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        timer.unref?.();
        try {
          const treeRes = await fetch(
            `https://api.github.com/repos/${ownerRepo}/git/trees/${branch}?recursive=1`,
            { headers, signal: controller.signal }
          );
          clearTimeout(timer);
          if (treeRes.status === 404) continue;
          if (!treeRes.ok) {
            repoCache.set(ownerRepo, { error: `GitHub API HTTP ${treeRes.status}` });
            return;
          }
          const treeJson = (await treeRes.json()) as {
            sha?: string;
            tree?: Array<{ path: string; sha: string; type: string }>;
          };
          repoCache.set(ownerRepo, { tree: treeJson.tree || [], rootSha: treeJson.sha, branch });
          return;
        } catch (e) {
          clearTimeout(timer);
          repoCache.set(ownerRepo, { error: e instanceof Error ? e.message : String(e) });
          return;
        }
      }
      repoCache.set(ownerRepo, { error: "Could not resolve main/master branch on GitHub" });
    };
    await Promise.all(
      Array.from({ length: Math.min(concurrency, uniqueRepos.length) }, async () => {
        while (repoCursor < uniqueRepos.length) {
          const idx = repoCursor++;
          await fetchOneRepo(uniqueRepos[idx]);
        }
      })
    );

    for (const [skillName, entry] of entries) {
      const ownerRepo = parseGithubOwnerRepo(entry.source, entry.sourceUrl);
      if (!ownerRepo) {
        items.push({
          id: `skill:${skillName}`,
          kind: "skill",
          name: skillName,
          source: entry.source || "unknown",
          status: "skipped",
          message: "Non-GitHub source in .skill-lock.json"
        });
        continue;
      }

      const cached = repoCache.get(ownerRepo) || { error: "Missing repo metadata" };
      if (cached.error) {
        items.push({
          id: `skill:${skillName}`,
          kind: "skill",
          name: skillName,
          source: ownerRepo,
          status: "error",
          message: cached.error
        });
        continue;
      }

      const relDir = (entry.skillPath || "")
        .replace(/\\/g, "/")
        .replace(/(?:^|\/)SKILL\.md$/i, "")
        .replace(/^\/+|\/+$/g, "");
      const treeMatch = relDir
        ? (cached.tree || []).find((t) => t.path === relDir && t.type === "tree") ||
          (cached.tree || []).find((t) => t.path === `${relDir}/SKILL.md`)
        : { sha: cached.rootSha || "" };

      const latestHash = treeMatch?.sha || "";
      const currentHash = entry.skillFolderHash || "";

      const palaceSkill = state.skills[skillName];
      const targets = Array.from(
        new Set(
          [
            palaceSkill?.activePath,
            palaceSkill?.vaultPath,
            join(home, ".agents", "skills", skillName)
          ].filter((p): p is string => Boolean(p && existsSync(p)))
        )
      );

      if (!latestHash) {
        items.push({
          id: `skill:${skillName}`,
          kind: "skill",
          name: skillName,
          source: ownerRepo,
          status: "error",
          message: `Skill path "${relDir}" not found in ${ownerRepo}@${cached.branch}`
        });
        continue;
      }

      if (currentHash && latestHash === currentHash) {
        items.push({
          id: `skill:${skillName}`,
          kind: "skill",
          name: skillName,
          source: ownerRepo,
          targetPath: targets[0],
          currentVersion: currentHash.slice(0, 10),
          latestVersion: latestHash.slice(0, 10),
          status: "up-to-date",
          message: "Up to date"
        });
      } else if (!apply) {
        items.push({
          id: `skill:${skillName}`,
          kind: "skill",
          name: skillName,
          source: ownerRepo,
          targetPath: targets[0],
          currentVersion: currentHash ? currentHash.slice(0, 10) : "unknown",
          latestVersion: latestHash.slice(0, 10),
          status: "update-available",
          message: `Upstream update available (${ownerRepo})`
        });
      } else {
        pendingSkillUpdates.push({
          name: skillName,
          ownerRepo,
          branch: cached.branch || "main",
          relDir,
          latestHash,
          entry,
          targets
        });
      }
    }

    // Apply skill updates grouped by repo using sparse-checkout + GIT_LFS_SKIP_SMUDGE=1
    if (apply && pendingSkillUpdates.length > 0) {
      if (recorder) await recorder.backupFile("shared", lockPath);
      const byRepo = new Map<string, typeof pendingSkillUpdates>();
      for (const u of pendingSkillUpdates) {
        const list = byRepo.get(u.ownerRepo) || [];
        list.push(u);
        byRepo.set(u.ownerRepo, list);
      }

      let lockChanged = false;
      for (const [ownerRepo, list] of byRepo.entries()) {
        const stageDir = await mkdtemp(join(tmpdir(), "skill-palace-upd-"));
        try {
          const cloneRes = await runCmd(
            "git",
            [
              "clone",
              "--depth",
              "1",
              "--filter=blob:none",
              "--sparse",
              "--branch",
              list[0].branch,
              `https://github.com/${ownerRepo}.git`,
              stageDir
            ],
            { timeoutMs: Math.max(timeoutMs, 45_000) }
          );
          if (!cloneRes.ok) {
            for (const u of list) {
              items.push({
                id: `skill:${u.name}`,
                kind: "skill",
                name: u.name,
                source: ownerRepo,
                status: "error",
                message: `Sparse clone failed: ${cloneRes.stderr.slice(0, 160)}`
              });
            }
            continue;
          }

          const sparseDirs = Array.from(new Set(list.map((u) => u.relDir).filter(Boolean)));
          if (sparseDirs.length > 0) {
            await runCmd("git", ["-C", stageDir, "sparse-checkout", "set", ...sparseDirs], {
              timeoutMs: Math.max(timeoutMs, 30_000)
            });
          }

          for (const u of list) {
            const srcDir = u.relDir ? join(stageDir, u.relDir) : stageDir;
            if (!existsSync(join(srcDir, "SKILL.md"))) {
              items.push({
                id: `skill:${u.name}`,
                kind: "skill",
                name: u.name,
                source: ownerRepo,
                status: "error",
                message: `SKILL.md missing after sparse checkout in ${u.relDir || "/"}`
              });
              continue;
            }
            if (u.targets.length === 0) {
              items.push({
                id: `skill:${u.name}`,
                kind: "skill",
                name: u.name,
                source: ownerRepo,
                status: "skipped",
                message: "No local target directory found on disk"
              });
              continue;
            }

            for (const target of u.targets) {
              await mkdir(target, { recursive: true });
              await cp(srcDir, target, { recursive: true, force: true });
            }

            // Refresh palace.json parsed hash & metadata
            const palaceRec = state.skills[u.name];
            if (palaceRec) {
              const parsed = await parseSkillDirectory(palaceRec.activePath);
              if (parsed) {
                palaceRec.hash = parsed.hash;
                palaceRec.description = parsed.description || palaceRec.description;
                palaceRec.metadataTokens = parsed.metadataTokens;
                palaceRec.fullTokens = parsed.fullTokens;
                palaceRec.updatedAt = new Date().toISOString();
                stateDirty = true;
              }
            }

            if (lockData.skills && lockData.skills[u.name]) {
              lockData.skills[u.name].skillFolderHash = u.latestHash;
              lockData.skills[u.name].updatedAt = new Date().toISOString();
              lockChanged = true;
            }

            items.push({
              id: `skill:${u.name}`,
              kind: "skill",
              name: u.name,
              source: ownerRepo,
              targetPath: u.targets[0],
              currentVersion: (u.entry.skillFolderHash || "").slice(0, 10),
              latestVersion: u.latestHash.slice(0, 10),
              status: "updated",
              message: `Updated ${u.targets.length} path(s) cleanly (LFS-safe sparse sync)`
            });
          }
        } finally {
          await rm(stageDir, { recursive: true, force: true }).catch(() => {});
        }
      }

      if (lockChanged) {
        await writeFile(lockPath, `${JSON.stringify(lockData, null, 2)}\n`, "utf8");
      }
    }
  }

  // ── 2. Local Git MCP Repositories Channel (Dirty-Protected!) ──
  if (includeGitMcps) {
    const repoToMcp = new Map<string, string[]>();
    for (const m of Object.values(state.mcpServers)) {
      if (m.transport.type !== "stdio") continue;
      const candidates = [m.transport.cwd, m.transport.command, ...(m.transport.args || [])].filter(
        (p): p is string => Boolean(p && (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/")) && existsSync(p))
      );
      for (const c of candidates) {
        const root = findGitRoot(c);
        if (root) {
          const list = repoToMcp.get(root) || [];
          if (!list.includes(m.id)) list.push(m.id);
          repoToMcp.set(root, list);
          break;
        }
      }
    }

    for (const [repoDir, mcpIds] of repoToMcp.entries()) {
      const label = mcpIds.join(",");
      if (filterSet && !mcpIds.some((id) => filterSet.has(id.toLowerCase()) || filterSet.has(`git-mcp:${id.toLowerCase()}`))) {
        continue;
      }

      const statusRes = await runCmd("git", ["-C", repoDir, "status", "--porcelain"], { timeoutMs: 8000 });
      const headRes = await runCmd("git", ["-C", repoDir, "rev-parse", "--short", "HEAD"], { timeoutMs: 5000 });
      const currentSha = headRes.ok ? headRes.stdout : "unknown";

      if (statusRes.ok && statusRes.stdout.length > 0) {
        const changedLines = statusRes.stdout.split(/\r?\n/).length;
        items.push({
          id: `git-mcp:${mcpIds[0]}`,
          kind: "git-mcp",
          name: label,
          source: repoDir,
          targetPath: repoDir,
          currentVersion: currentSha,
          status: "protected-dirty",
          message: `Protected: ${changedLines} uncommitted local modification(s) detected — skipped to preserve custom changes`
        });
        continue;
      }

      const remoteRes = await runCmd("git", ["-C", repoDir, "remote", "get-url", "origin"], { timeoutMs: 5000 });
      if (!remoteRes.ok || !remoteRes.stdout) {
        items.push({
          id: `git-mcp:${mcpIds[0]}`,
          kind: "git-mcp",
          name: label,
          source: repoDir,
          targetPath: repoDir,
          currentVersion: currentSha,
          status: "skipped",
          message: "No git origin remote configured"
        });
        continue;
      }

      const lsRemote = await runCmd("git", ["ls-remote", remoteRes.stdout, "HEAD"], { timeoutMs: 12_000 });
      const remoteFull = lsRemote.ok ? lsRemote.stdout.split(/\s+/)[0] : "";
      const headFull = (await runCmd("git", ["-C", repoDir, "rev-parse", "HEAD"], { timeoutMs: 5000 })).stdout;

      if (!remoteFull) {
        items.push({
          id: `git-mcp:${mcpIds[0]}`,
          kind: "git-mcp",
          name: label,
          source: remoteRes.stdout,
          targetPath: repoDir,
          currentVersion: currentSha,
          status: "error",
          message: `Could not reach origin: ${lsRemote.stderr.slice(0, 120)}`
        });
        continue;
      }

      if (remoteFull === headFull) {
        items.push({
          id: `git-mcp:${mcpIds[0]}`,
          kind: "git-mcp",
          name: label,
          source: remoteRes.stdout,
          targetPath: repoDir,
          currentVersion: currentSha,
          latestVersion: remoteFull.slice(0, 7),
          status: "up-to-date",
          message: "Up to date"
        });
      } else if (!apply) {
        items.push({
          id: `git-mcp:${mcpIds[0]}`,
          kind: "git-mcp",
          name: label,
          source: remoteRes.stdout,
          targetPath: repoDir,
          currentVersion: currentSha,
          latestVersion: remoteFull.slice(0, 7),
          status: "update-available",
          message: `New upstream commit ${remoteFull.slice(0, 7)} available`
        });
      } else {
        const pullRes = await runCmd("git", ["-C", repoDir, "pull", "--ff-only"], { timeoutMs });
        if (pullRes.ok) {
          items.push({
            id: `git-mcp:${mcpIds[0]}`,
            kind: "git-mcp",
            name: label,
            source: remoteRes.stdout,
            targetPath: repoDir,
            currentVersion: currentSha,
            latestVersion: remoteFull.slice(0, 7),
            status: "updated",
            message: `Fast-forwarded ${currentSha} -> ${remoteFull.slice(0, 7)}`
          });
        } else {
          items.push({
            id: `git-mcp:${mcpIds[0]}`,
            kind: "git-mcp",
            name: label,
            source: remoteRes.stdout,
            targetPath: repoDir,
            currentVersion: currentSha,
            latestVersion: remoteFull.slice(0, 7),
            status: "error",
            message: `Non-FF or detached HEAD (${pullRes.stderr.slice(0, 120)}) — review manually`
          });
        }
      }
    }
  }

  // ── 3. NPM Package MCP Channel ──
  if (includeNpmMcps) {
    const npmPkgs = new Map<string, string>();
    for (const m of Object.values(state.mcpServers)) {
      if (m.transport.type !== "stdio") continue;
      const cmdLower = m.transport.command.toLowerCase();
      if (cmdLower.endsWith("npx") || cmdLower.endsWith("npx.cmd")) {
        const pkgArg = (m.transport.args || []).find((a) => !a.startsWith("-") && a.length > 1);
        if (pkgArg) {
          const cleanPkg = pkgArg.replace(/@(latest|\d[^@]*)$/, "");
          if (cleanPkg && !cleanPkg.startsWith(".") && !cleanPkg.includes("\\")) {
            npmPkgs.set(cleanPkg, m.id);
          }
        }
      }
    }

    const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
    for (const [pkg, mcpId] of npmPkgs.entries()) {
      if (filterSet && !filterSet.has(pkg.toLowerCase()) && !filterSet.has(mcpId.toLowerCase()) && !filterSet.has(`npm-mcp:${mcpId.toLowerCase()}`)) {
        continue;
      }
      const viewRes = await runCmd(npmCmd, ["view", pkg, "version"], { timeoutMs: 10_000 });
      if (!viewRes.ok || !viewRes.stdout) continue;
      items.push({
        id: `npm-mcp:${mcpId}`,
        kind: "npm-mcp",
        name: `${mcpId} (${pkg})`,
        source: `npm:${pkg}`,
        latestVersion: viewRes.stdout.split(/\r?\n/).pop()?.trim(),
        status: "up-to-date",
        message: `Latest npm version: ${viewRes.stdout.split(/\r?\n/).pop()?.trim()} (npx fetches latest on demand)`
      });
    }
  }

  if (stateDirty) {
    await savePalaceState(state);
  }
  const manifest = recorder ? await recorder.finalize() : null;

  return {
    checkedAt: new Date().toISOString(),
    mode: apply ? "apply" : "check",
    backupId: manifest?.id,
    summary: {
      totalChecked: items.length,
      upToDate: items.filter((i) => i.status === "up-to-date").length,
      updateAvailable: items.filter((i) => i.status === "update-available").length,
      updated: items.filter((i) => i.status === "updated").length,
      protectedDirty: items.filter((i) => i.status === "protected-dirty").length,
      errors: items.filter((i) => i.status === "error").length
    },
    items
  };
}
