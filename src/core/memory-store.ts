import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, parse, relative, resolve } from "node:path";
import YAML from "yaml";
import { discoverAutoWikiLinks } from "./knowledge-graph.js";
import { getPalacePaths, normalizePathKey } from "./paths.js";
import { loadPalaceConfig } from "./store.js";
import type { MemoryKind, MemoryRecord, MemoryStatus, MemoryStats, MemoryTier } from "./types.js";

export interface ProjectIdentity {
  projectKey: string;
  projectName: string;
  projectRoot: string;
}

interface MemoryIndexCache {
  version: number;
  entries: Record<string, { mtimeMs: number; size: number; record: MemoryRecord }>;
}

const VALID_TIERS = new Set<MemoryTier>(["evergreen", "room", "project", "episodic"]);
const VALID_KINDS = new Set<MemoryKind>(["rule", "decision", "pitfall", "handover", "preference", "fact"]);
const VALID_STATUSES = new Set<MemoryStatus>(["active", "superseded", "archived"]);

/**
 * Resolve the effective shared memory vault directory.
 * Priority: SKILL_PALACE_MEMORY_DIR env > config.memoryDir > ~/.skill-palace/memory
 */
export async function resolveMemoryDir(): Promise<string> {
  const envOverride = process.env.SKILL_PALACE_MEMORY_DIR?.trim();
  if (envOverride) return resolve(envOverride);
  const cfg = await loadPalaceConfig();
  if (cfg.memoryDir && cfg.memoryDir.trim()) {
    return resolve(cfg.memoryDir.trim());
  }
  return getPalacePaths().memoryDir;
}

export async function ensureMemoryVaultDirs(memoryDir?: string): Promise<string> {
  const root = memoryDir || (await resolveMemoryDir());
  await Promise.all([
    mkdir(root, { recursive: true }),
    mkdir(join(root, "evergreen"), { recursive: true }),
    mkdir(join(root, "rooms"), { recursive: true }),
    mkdir(join(root, "projects"), { recursive: true }),
    mkdir(join(root, "episodic"), { recursive: true })
  ]);
  return root;
}

/**
 * Walk upward from `cwd` to locate `.git` or `.palace.json` root so any agent
 * working in any subdirectory of the same project resolves the exact same projectKey.
 */
export function resolveProjectIdentity(cwd?: string): ProjectIdentity | null {
  if (!cwd || !cwd.trim()) return null;
  const start = resolve(cwd.trim());
  const rootDir = parse(start).root;
  let current = start;
  let foundRoot = start;

  for (let depth = 0; depth < 14; depth += 1) {
    if (existsSync(join(current, ".git")) || existsSync(join(current, ".palace.json"))) {
      foundRoot = current;
      break;
    }
    if (current === rootDir) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  const normalized = normalizePathKey(foundRoot);
  const hash6 = createHash("sha1").update(normalized).digest("hex").slice(0, 6);
  const rawName = basename(foundRoot) || "workspace";
  const safeBase =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "project";

  return {
    projectKey: `${safeBase}-${hash6}`,
    projectName: rawName,
    projectRoot: foundRoot
  };
}

function slugifyTitle(title: string): string {
  const s = (title || "memory")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return s || "memory";
}

function generateMemoryId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rnd = randomBytes(3).toString("hex");
  return `mem_${y}${m}${d}_${rnd}`;
}

export function extractWikilinks(text: string): string[] {
  const links = new Set<string>();
  const re = /\[\[([^\]]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const inner = m[1].split("|")[0].trim();
    if (inner) links.add(inner);
  }
  return Array.from(links);
}

function normalizeLinks(links?: string[], content = ""): string[] {
  const out = new Set<string>();
  for (const l of links || []) {
    const clean = l.replace(/^\[\[|\]\]$/g, "").trim();
    if (clean) out.add(clean);
  }
  for (const l of extractWikilinks(content)) {
    out.add(l);
  }
  return Array.from(out);
}

function clampImportance(val: unknown, fallback = 3): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(5, Math.round(n)));
}

function inferTierFromRelPath(relPath: string): { tier: MemoryTier; room?: string; projectKey?: string } {
  const norm = relPath.replace(/\\/g, "/");
  const parts = norm.split("/");
  if (parts[0] === "evergreen") return { tier: "evergreen" };
  if (parts[0] === "rooms" && parts.length >= 3) return { tier: "room", room: parts[1] };
  if (parts[0] === "projects" && parts.length >= 3) return { tier: "project", projectKey: parts[1] };
  if (parts[0] === "episodic") return { tier: "episodic" };
  return { tier: "evergreen" };
}

function buildTargetRelPath(rec: {
  id: string;
  title: string;
  tier: MemoryTier;
  kind: MemoryKind;
  room?: string;
  projectKey?: string;
  createdAt: string;
}): string {
  const shortId = rec.id.replace(/^mem_/, "");
  const slug = slugifyTitle(rec.title);
  if (rec.tier === "evergreen") {
    return `evergreen/${slug}-${shortId}.md`;
  }
  if (rec.tier === "room") {
    const safeRoom = (rec.room || "inbox").replace(/[^a-z0-9_-]/gi, "-");
    return `rooms/${safeRoom}/${slug}-${shortId}.md`;
  }
  if (rec.tier === "project") {
    const safeProj = (rec.projectKey || "default-project").replace(/[^a-z0-9\u4e00-\u9fa5_-]/gi, "-");
    const prefix = rec.kind === "handover" ? "handover" : slug;
    return `projects/${safeProj}/${prefix}-${shortId}.md`;
  }
  const ym = (rec.createdAt || new Date().toISOString()).slice(0, 7);
  return `episodic/${ym}/${slug}-${shortId}.md`;
}

/**
 * Serialize a MemoryRecord to human-readable, Obsidian-compatible Markdown with YAML frontmatter.
 */
export function serializeMemoryMarkdown(rec: MemoryRecord): string {
  const frontmatter: Record<string, unknown> = {
    id: rec.id,
    title: rec.title,
    tier: rec.tier,
    kind: rec.kind,
    status: rec.status,
    sourceAgent: rec.sourceAgent,
    importance: rec.importance,
    recallCount: rec.recallCount,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt
  };
  if (rec.room) frontmatter.room = rec.room;
  if (rec.projectKey) frontmatter.projectKey = rec.projectKey;
  if (rec.projectName) frontmatter.projectName = rec.projectName;
  if (rec.projectPath) frontmatter.projectPath = rec.projectPath;
  if (rec.supersedes) frontmatter.supersedes = rec.supersedes;
  if (rec.supersededBy) frontmatter.supersededBy = rec.supersededBy;
  if (rec.lastRecalledAt) frontmatter.lastRecalledAt = rec.lastRecalledAt;
  if (rec.originFingerprint) frontmatter.originFingerprint = rec.originFingerprint;
  if (rec.tags.length > 0) frontmatter.tags = rec.tags;
  if (rec.links.length > 0) frontmatter.links = rec.links.map((l) => `[[${l}]]`);

  const yamlStr = YAML.stringify(frontmatter, { lineWidth: 0 }).trimEnd();
  const body = (rec.content || "").trim();
  const hasHeading = /^#\s+/m.test(body);
  const fullBody = hasHeading ? body : `# ${rec.title}\n\n${body}`;
  return `---\n${yamlStr}\n---\n\n${fullBody}\n`;
}

/**
 * Parse any Markdown file (SkillPalace generated OR manually created in Obsidian)
 * into a structured MemoryRecord.
 */
export function parseMemoryMarkdown(
  raw: string,
  filePath: string,
  memoryDir: string,
  fileMtimeIso: string
): MemoryRecord {
  const relPath = relative(memoryDir, filePath).replace(/\\/g, "/");
  const inferred = inferTierFromRelPath(relPath);
  const normalizedRaw = raw.replace(/\r\n/g, "\n");

  let fm: Record<string, unknown> = {};
  let body = normalizedRaw.trim();

  const fmMatch = normalizedRaw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (fmMatch) {
    try {
      const parsed = YAML.parse(fmMatch[1]);
      if (parsed && typeof parsed === "object") {
        fm = parsed as Record<string, unknown>;
      }
    } catch {
      // Fallback gracefully if user hand-edited malformed YAML in Obsidian
    }
    body = (fmMatch[2] || "").trim();
  }

  const h1Match = body.match(/^#\s+(.+)$/m);
  const fileStem = basename(filePath, ".md");
  const stableFallbackId = `mem_md_${createHash("sha1").update(relPath).digest("hex").slice(0, 8)}`;

  const id = typeof fm.id === "string" && fm.id.trim() ? fm.id.trim() : stableFallbackId;
  const title =
    typeof fm.title === "string" && fm.title.trim()
      ? fm.title.trim()
      : h1Match
        ? h1Match[1].trim()
        : fileStem;

  const tierRaw = typeof fm.tier === "string" ? fm.tier.trim().toLowerCase() : "";
  const tier: MemoryTier = VALID_TIERS.has(tierRaw as MemoryTier)
    ? (tierRaw as MemoryTier)
    : inferred.tier;

  const kindRaw = typeof fm.kind === "string" ? fm.kind.trim().toLowerCase() : "";
  const kind: MemoryKind = VALID_KINDS.has(kindRaw as MemoryKind)
    ? (kindRaw as MemoryKind)
    : fileStem.startsWith("handover")
      ? "handover"
      : tier === "evergreen"
        ? "rule"
        : "fact";

  const statusRaw = typeof fm.status === "string" ? fm.status.trim().toLowerCase() : "";
  const status: MemoryStatus = VALID_STATUSES.has(statusRaw as MemoryStatus)
    ? (statusRaw as MemoryStatus)
    : "active";

  const rawTags = Array.isArray(fm.tags) ? fm.tags.map((t) => String(t).trim()).filter(Boolean) : [];
  // Also extract inline #tags from Obsidian notes (ignoring markdown headings)
  const inlineTags = new Set<string>(rawTags);
  for (const m of body.matchAll(/(?:^|\s)#([a-zA-Z0-9\u4e00-\u9fa5_-]{2,30})/g)) {
    inlineTags.add(m[1]);
  }

  const fmLinks = Array.isArray(fm.links) ? fm.links.map((l) => String(l)) : [];
  const links = normalizeLinks(fmLinks, body);

  // Strip duplicate leading `# title` when storing canonical content body
  let cleanContent = body;
  if (h1Match && body.startsWith(h1Match[0]) && h1Match[1].trim() === title) {
    cleanContent = body.slice(h1Match[0].length).trim();
  }

  return {
    id,
    title,
    content: cleanContent,
    tier,
    kind,
    room: typeof fm.room === "string" && fm.room.trim() ? fm.room.trim() : inferred.room,
    projectKey:
      typeof fm.projectKey === "string" && fm.projectKey.trim()
        ? fm.projectKey.trim()
        : inferred.projectKey,
    projectName:
      typeof fm.projectName === "string" && fm.projectName.trim() ? fm.projectName.trim() : undefined,
    projectPath:
      typeof fm.projectPath === "string" && fm.projectPath.trim() ? fm.projectPath.trim() : undefined,
    sourceAgent:
      typeof fm.sourceAgent === "string" && fm.sourceAgent.trim()
        ? fm.sourceAgent.trim()
        : "obsidian",
    status,
    supersedes:
      typeof fm.supersedes === "string" && fm.supersedes.trim() ? fm.supersedes.trim() : undefined,
    supersededBy:
      typeof fm.supersededBy === "string" && fm.supersededBy.trim()
        ? fm.supersededBy.trim()
        : undefined,
    links,
    tags: Array.from(inlineTags),
    importance: clampImportance(fm.importance, tier === "evergreen" ? 5 : 3),
    recallCount: Math.max(0, Number(fm.recallCount) || 0),
    createdAt:
      typeof fm.createdAt === "string" && fm.createdAt.trim() ? fm.createdAt.trim() : fileMtimeIso,
    updatedAt:
      typeof fm.updatedAt === "string" && fm.updatedAt.trim() ? fm.updatedAt.trim() : fileMtimeIso,
    lastRecalledAt:
      typeof fm.lastRecalledAt === "string" && fm.lastRecalledAt.trim()
        ? fm.lastRecalledAt.trim()
        : undefined,
    originFingerprint:
      typeof fm.originFingerprint === "string" && fm.originFingerprint.trim()
        ? fm.originFingerprint.trim()
        : undefined,
    relPath,
    filePath
  };
}

async function walkMarkdownFiles(dir: string, out: string[] = []): Promise<string[]> {
  if (!existsSync(dir)) return out;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      await walkMarkdownFiles(full, out);
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

async function atomicWriteText(filePath: string, text: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const backoffs = [25, 60, 120];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= backoffs.length; attempt += 1) {
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${randomBytes(2).toString("hex")}.tmp`;
    try {
      await writeFile(tmpPath, text, "utf8");
      await rename(tmpPath, filePath);
      return;
    } catch (err) {
      lastErr = err;
      const { unlink } = await import("node:fs/promises");
      await unlink(tmpPath).catch(() => {});
      const code = (err as NodeJS.ErrnoException)?.code;
      if (attempt < backoffs.length && (code === "EPERM" || code === "EBUSY" || code === "EACCES")) {
        await new Promise((r) => setTimeout(r, backoffs[attempt]));
        continue;
      }
      // Final safe fallback on Windows AV/file-lock contention: direct write in place
      if (code === "EPERM" || code === "EBUSY") {
        await writeFile(filePath, text, "utf8");
        return;
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * Load all memories from the Obsidian-compatible Markdown vault using an
 * mtime-validated derived index cache so external manual edits hot-reload automatically.
 */
export async function loadAllMemories(memoryDirOverride?: string): Promise<MemoryRecord[]> {
  const memoryDir = memoryDirOverride || (await resolveMemoryDir());
  if (!existsSync(memoryDir)) return [];

  const cachePath = join(memoryDir, ".index-cache.json");
  let cache: MemoryIndexCache = { version: 1, entries: {} };
  if (existsSync(cachePath)) {
    try {
      const parsed = JSON.parse(await readFile(cachePath, "utf8")) as MemoryIndexCache;
      if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === "object") {
        cache = parsed;
      }
    } catch {
      cache = { version: 1, entries: {} };
    }
  }

  const mdFiles = await walkMarkdownFiles(memoryDir);
  const nextEntries: MemoryIndexCache["entries"] = {};
  const records: MemoryRecord[] = [];
  let cacheDirty = Object.keys(cache.entries).length !== mdFiles.length;

  for (const filePath of mdFiles) {
    const st = await stat(filePath).catch(() => null);
    if (!st) continue;
    const relPath = relative(memoryDir, filePath).replace(/\\/g, "/");
    const cached = cache.entries[relPath];
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      const rec = { ...cached.record, filePath, relPath };
      nextEntries[relPath] = { mtimeMs: st.mtimeMs, size: st.size, record: rec };
      records.push(rec);
    } else {
      const raw = await readFile(filePath, "utf8").catch(() => "");
      const rec = parseMemoryMarkdown(raw, filePath, memoryDir, st.mtime.toISOString());
      nextEntries[relPath] = { mtimeMs: st.mtimeMs, size: st.size, record: rec };
      records.push(rec);
      cacheDirty = true;
    }
  }

  if (cacheDirty) {
    await atomicWriteText(
      cachePath,
      `${JSON.stringify({ version: 1, entries: nextEntries }, null, 2)}\n`
    ).catch(() => {});
  }

  records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return records;
}

export async function writeMemoryFile(rec: MemoryRecord, memoryDirOverride?: string): Promise<MemoryRecord> {
  const memoryDir = await ensureMemoryVaultDirs(memoryDirOverride);
  const targetRel = rec.relPath || buildTargetRelPath(rec);
  const targetAbs = join(memoryDir, targetRel);
  const next: MemoryRecord = {
    ...rec,
    relPath: targetRel.replace(/\\/g, "/"),
    filePath: targetAbs,
    updatedAt: new Date().toISOString()
  };
  await atomicWriteText(targetAbs, serializeMemoryMarkdown(next));
  // Refresh index cache entry opportunistically
  await loadAllMemories(memoryDir).catch(() => {});
  return next;
}

export interface SaveMemoryInput {
  id?: string;
  title: string;
  content: string;
  tier?: MemoryTier;
  kind?: MemoryKind;
  room?: string;
  cwd?: string;
  projectKey?: string;
  projectName?: string;
  projectPath?: string;
  sourceAgent?: string;
  supersedes?: string;
  links?: string[];
  tags?: string[];
  importance?: number;
  originFingerprint?: string;
  /** When writing a project handover, automatically supersede the previous active handover for that project (default true). */
  autoSupersedeHandover?: boolean;
  memoryDir?: string;
}

/**
 * Create or update a shared memory note in Markdown, automatically resolving
 * project identity and maintaining Supersede chains so old facts never pollute recall.
 */
export async function saveMemory(input: SaveMemoryInput): Promise<{
  memory: MemoryRecord;
  supersededIds: string[];
}> {
  const memoryDir = await ensureMemoryVaultDirs(input.memoryDir);
  const existing = await loadAllMemories(memoryDir);
  const now = new Date().toISOString();

  const kind: MemoryKind = input.kind && VALID_KINDS.has(input.kind) ? input.kind : "fact";
  let tier: MemoryTier =
    input.tier && VALID_TIERS.has(input.tier)
      ? input.tier
      : kind === "handover"
        ? "project"
        : kind === "rule" || kind === "preference"
          ? "evergreen"
          : input.room
            ? "room"
            : input.cwd
              ? "project"
              : "episodic";

  let projectKey = input.projectKey?.trim() || undefined;
  let projectName = input.projectName?.trim() || undefined;
  let projectPath = input.projectPath?.trim() || undefined;
  if ((tier === "project" || tier === "episodic" || kind === "handover") && input.cwd && !projectKey) {
    const proj = resolveProjectIdentity(input.cwd);
    if (proj) {
      projectKey = proj.projectKey;
      projectName = proj.projectName;
      projectPath = proj.projectRoot;
    }
  }
  if (tier === "project" && !projectKey) {
    // Fallback cleanly if caller asked for project tier without cwd
    projectKey = "general-workspace";
    projectName = projectName || "Workspace";
  }

  // Update existing record in place if matching ID or originFingerprint
  const existingTarget =
    (input.id ? existing.find((m) => m.id === input.id) : undefined) ||
    (input.originFingerprint
      ? existing.find((m) => m.originFingerprint === input.originFingerprint && m.status === "active")
      : undefined);

  const id = existingTarget?.id || input.id || generateMemoryId();
  const supersededIds: string[] = [];

  // Identify records to supersede
  const toSupersede: MemoryRecord[] = [];
  if (input.supersedes) {
    const prev = existing.find((m) => m.id === input.supersedes);
    if (prev && prev.id !== id) toSupersede.push(prev);
  }
  if (
    kind === "handover" &&
    projectKey &&
    input.autoSupersedeHandover !== false &&
    !existingTarget
  ) {
    for (const m of existing) {
      if (
        m.id !== id &&
        m.status === "active" &&
        m.kind === "handover" &&
        m.projectKey === projectKey
      ) {
        toSupersede.push(m);
      }
    }
  }

  const autoLinks = discoverAutoWikiLinks({
    title: input.title,
    content: input.content,
    selfId: id,
    existingMemories: existing,
    maxLinks: 5
  });

  const baseLinks = normalizeLinks(
    [
      ...(existingTarget?.links || []),
      ...(input.links || []),
      ...toSupersede.map((m) => m.id),
      ...autoLinks
    ],
    input.content
  );

  const tags = Array.from(
    new Set(
      [...(existingTarget?.tags || []), ...(input.tags || [])]
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );

  const createdAt = existingTarget?.createdAt || now;
  const relPath =
    existingTarget?.relPath ||
    buildTargetRelPath({
      id,
      title: input.title,
      tier,
      kind,
      room: input.room?.trim() || undefined,
      projectKey,
      createdAt
    });

  const nextRec: MemoryRecord = {
    id,
    title: input.title.trim(),
    content: input.content.trim(),
    tier,
    kind,
    room: input.room?.trim() || existingTarget?.room,
    projectKey,
    projectName,
    projectPath,
    sourceAgent: input.sourceAgent?.trim() || existingTarget?.sourceAgent || "agent",
    status: "active",
    supersedes: input.supersedes || toSupersede[0]?.id || existingTarget?.supersedes,
    supersededBy: undefined,
    links: baseLinks,
    tags,
    importance: clampImportance(
      input.importance ?? existingTarget?.importance,
      tier === "evergreen" ? 5 : kind === "handover" || kind === "pitfall" ? 4 : 3
    ),
    recallCount: existingTarget?.recallCount || 0,
    createdAt,
    updatedAt: now,
    lastRecalledAt: existingTarget?.lastRecalledAt,
    originFingerprint: input.originFingerprint || existingTarget?.originFingerprint,
    relPath,
    filePath: join(memoryDir, relPath)
  };

  const saved = await writeMemoryFile(nextRec, memoryDir);

  // Mark old memories superseded without deleting them (full history + bidirectional wikilink)
  for (const oldRec of toSupersede) {
    const updatedOld: MemoryRecord = {
      ...oldRec,
      status: "superseded",
      supersededBy: saved.id,
      links: normalizeLinks([...oldRec.links, saved.id], oldRec.content)
    };
    await writeMemoryFile(updatedOld, memoryDir);
    supersededIds.push(oldRec.id);
  }

  return { memory: saved, supersededIds };
}

export interface ManageMemoryInput {
  action: "promote" | "supersede" | "archive" | "restore" | "link" | "delete";
  id: string;
  targetTier?: MemoryTier;
  room?: string;
  linkTo?: string;
  replacementTitle?: string;
  replacementContent?: string;
  sourceAgent?: string;
  memoryDir?: string;
}

/**
 * Governance actions on memories: promote episodic -> room/evergreen, supersede with a newer fact,
 * archive/restore, delete permanently, or wire bidirectional Obsidian [[wikilinks]].
 */
export async function manageMemoryRecord(input: ManageMemoryInput): Promise<{
  memory: MemoryRecord;
  related?: MemoryRecord;
  deleted?: boolean;
}> {
  const memoryDir = await ensureMemoryVaultDirs(input.memoryDir);
  const all = await loadAllMemories(memoryDir);
  const target = all.find((m) => m.id === input.id);
  if (!target) {
    throw new Error(`Memory "${input.id}" not found.`);
  }

  if (input.action === "delete") {
    if (existsSync(target.filePath)) {
      const { unlink } = await import("node:fs/promises");
      await unlink(target.filePath);
    }
    await loadAllMemories(memoryDir).catch(() => {});
    return { memory: target, deleted: true };
  }

  if (input.action === "archive") {
    const updated = await writeMemoryFile({ ...target, status: "archived" }, memoryDir);
    return { memory: updated };
  }

  if (input.action === "restore") {
    const updated = await writeMemoryFile(
      { ...target, status: "active", supersededBy: undefined },
      memoryDir
    );
    return { memory: updated };
  }

  if (input.action === "promote") {
    const nextTier: MemoryTier =
      input.targetTier || (target.tier === "episodic" ? (target.room ? "room" : "evergreen") : "evergreen");
    const nextRoom = input.room || target.room;
    const nextRel = buildTargetRelPath({
      id: target.id,
      title: target.title,
      tier: nextTier,
      kind: nextTier === "evergreen" ? "rule" : target.kind,
      room: nextRoom,
      projectKey: target.projectKey,
      createdAt: target.createdAt
    });
    const oldAbs = target.filePath;
    const promoted = await writeMemoryFile(
      {
        ...target,
        tier: nextTier,
        room: nextRoom,
        status: "active",
        importance: Math.max(target.importance, nextTier === "evergreen" ? 5 : 4),
        relPath: nextRel,
        filePath: join(memoryDir, nextRel)
      },
      memoryDir
    );
    if (normalizePathKey(oldAbs) !== normalizePathKey(promoted.filePath) && existsSync(oldAbs)) {
      const { unlink } = await import("node:fs/promises");
      await unlink(oldAbs).catch(() => {});
      await loadAllMemories(memoryDir).catch(() => {});
    }
    return { memory: promoted };
  }

  if (input.action === "link") {
    const peerId = (input.linkTo || "").replace(/^\[\[|\]\]$/g, "").trim();
    if (!peerId) throw new Error("Missing linkTo target ID.");
    const updated = await writeMemoryFile(
      { ...target, links: normalizeLinks([...target.links, peerId], target.content) },
      memoryDir
    );
    const peer = all.find((m) => m.id === peerId);
    let updatedPeer: MemoryRecord | undefined;
    if (peer) {
      updatedPeer = await writeMemoryFile(
        { ...peer, links: normalizeLinks([...peer.links, target.id], peer.content) },
        memoryDir
      );
    }
    return { memory: updated, related: updatedPeer };
  }

  if (input.action === "supersede") {
    const replacementContent = input.replacementContent?.trim();
    if (!replacementContent) {
      throw new Error("replacementContent is required for supersede action.");
    }
    const { memory: newer } = await saveMemory({
      title: input.replacementTitle?.trim() || target.title,
      content: replacementContent,
      tier: input.targetTier || target.tier,
      kind: target.kind,
      room: input.room || target.room,
      projectKey: target.projectKey,
      projectName: target.projectName,
      projectPath: target.projectPath,
      sourceAgent: input.sourceAgent || "agent",
      supersedes: target.id,
      tags: target.tags,
      importance: target.importance,
      memoryDir
    });
    const refreshedOld = (await loadAllMemories(memoryDir)).find((m) => m.id === target.id);
    return { memory: newer, related: refreshedOld };
  }

  throw new Error(`Unsupported memory action: ${String(input.action)}`);
}

/**
 * Increment recallCount & lastRecalledAt on recalled memories (spaced reinforcement).
 */
export async function touchRecalledMemories(
  ids: string[],
  memoryDirOverride?: string
): Promise<void> {
  if (ids.length === 0) return;
  const memoryDir = memoryDirOverride || (await resolveMemoryDir());
  const all = await loadAllMemories(memoryDir);
  const idSet = new Set(ids);
  const now = new Date().toISOString();

  for (const m of all) {
    if (!idSet.has(m.id)) continue;
    const updated: MemoryRecord = {
      ...m,
      recallCount: (m.recallCount || 0) + 1,
      lastRecalledAt: now
    };
    await atomicWriteText(m.filePath, serializeMemoryMarkdown(updated)).catch(() => {});
  }
  await loadAllMemories(memoryDir).catch(() => {});
}

export async function computeMemoryStats(memoryDirOverride?: string): Promise<MemoryStats> {
  const memoryDir = memoryDirOverride || (await resolveMemoryDir());
  const all = await loadAllMemories(memoryDir);

  const byTier: Record<MemoryTier, number> = {
    evergreen: 0,
    room: 0,
    project: 0,
    episodic: 0
  };
  const byAgent: Record<string, number> = {};
  const byRoom: Record<string, number> = {};

  let active = 0;
  let superseded = 0;
  let archived = 0;
  let activeHandovers = 0;
  let promoteCandidates = 0;

  for (const m of all) {
    if (m.status === "active") {
      active += 1;
      byTier[m.tier] = (byTier[m.tier] || 0) + 1;
      byAgent[m.sourceAgent] = (byAgent[m.sourceAgent] || 0) + 1;
      if (m.room) byRoom[m.room] = (byRoom[m.room] || 0) + 1;
      if (m.kind === "handover") activeHandovers += 1;
      if (m.tier === "episodic" && m.recallCount >= 3) promoteCandidates += 1;
    } else if (m.status === "superseded") {
      superseded += 1;
    } else {
      archived += 1;
    }
  }

  let gitRemote: string | undefined;
  const gitConfig = join(memoryDir, ".git", "config");
  const gitInitialized = existsSync(join(memoryDir, ".git"));
  if (gitInitialized && existsSync(gitConfig)) {
    const rawCfg = await readFile(gitConfig, "utf8").catch(() => "");
    const m = rawCfg.match(/\[remote "origin"\][\s\S]*?url\s*=\s*(.+)/);
    if (m) gitRemote = m[1].trim();
  }

  return {
    memoryDir,
    total: all.length,
    active,
    superseded,
    archived,
    byTier,
    byAgent,
    byRoom,
    activeHandovers,
    promoteCandidates,
    gitInitialized,
    gitRemote
  };
}
