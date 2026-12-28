import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, lstat, mkdir, readdir, readFile, rm, rmdir, stat, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAllClientAdapters } from "../adapters/clients.js";
import {
  buildAntiAmnesiaRuleBlock,
  removeRuleBlock,
  type ClientApplyPreview,
  type PalaceServerLaunchSpec
} from "../adapters/types.js";
import {
  classifyCapability,
  DEFAULT_ROOMS,
  discoverAutoCombos
} from "../core/classifier.js";
import { ensureRoomMnemonics, generateDefaultJourneys } from "../core/loci.js";
import { getPalacePaths, normalizePathKey } from "../core/paths.js";
import { parseSkillDirectory } from "../core/skill-parser.js";
import {
  atomicWriteJson,
  ensurePalaceDirs,
  loadPalaceConfig,
  loadPalaceState,
  savePalaceState
} from "../core/store.js";
import {
  computeTokenAudit,
  CONSERVATIVE_UNSCANNED_MCP_TOKENS,
  estimateServerSchemaTokens
} from "../core/token-audit.js";
import type {
  ClientId,
  McpServerRecord,
  McpTransportConfig,
  PalaceState,
  SkillRecord,
  TokenAuditSummary
} from "../core/types.js";
import { BackupRecorder } from "./backup.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

export function resolvePalaceLaunchSpec(): PalaceServerLaunchSpec {
  const cliJsPath = resolve(__dirname, "..", "cli.js");
  return {
    command: process.execPath,
    args: [cliJsPath, "serve"]
  };
}

async function removeSkillLocationSafely(targetPath: string): Promise<void> {
  const lst = await lstat(targetPath).catch(() => null);
  if (!lst) return;
  if (lst.isSymbolicLink()) {
    // Unlink / rmdir removes ONLY the symlink/junction itself, never touching the source target directory!
    try {
      await unlink(targetPath);
    } catch {
      await rmdir(targetPath);
    }
    return;
  }
  await rm(targetPath, { recursive: true, force: true });
}

export interface ScanResult {
  state: PalaceState;
  detectedClients: ClientId[];
  audit: TokenAuditSummary;
  newlyDiscoveredSkills: string[];
  newlyDiscoveredMcps: string[];
}

/**
 * Scan all installed AI clients and merge discovered Skills & MCP servers into PalaceState.
 * Preserves existing user room assignments, pinned flags, and cached tool schemas.
 */
export async function scanAllClients(options: {
  clients?: ClientId[];
  save?: boolean;
} = {}): Promise<ScanResult> {
  const [state, config] = await Promise.all([loadPalaceState(), loadPalaceConfig()]);
  const adapters = getAllClientAdapters().filter((a) =>
    options.clients && options.clients.length > 0 ? options.clients.includes(a.id) : true
  );

  // Merge custom rooms from config
  const roomMap = new Map(DEFAULT_ROOMS.map((r) => [r.id, r]));
  for (const r of state.rooms) roomMap.set(r.id, r);
  for (const r of config.customRooms) roomMap.set(r.id, r);
  state.rooms = ensureRoomMnemonics(Array.from(roomMap.values()));

  const detectedClients: ClientId[] = [];
  const newlyDiscoveredSkills: string[] = [];
  const newlyDiscoveredMcps: string[] = [];

  for (const adapter of adapters) {
    if (!adapter.isInstalled()) continue;
    detectedClients.push(adapter.id);

    const [discoveredSkills, discoveredMcps] = await Promise.all([
      adapter.scanSkills(),
      adapter.scanMcps()
    ]);

    for (const ds of discoveredSkills) {
      const parsed = await parseSkillDirectory(ds.dirPath);
      if (!parsed) continue;
      const skillId = ds.id;
      const existing = state.skills[skillId];

      if (existing) {
        if (!existing.sourceClients.includes(ds.client)) {
          existing.sourceClients.push(ds.client);
        }
        const normNew = normalizePathKey(ds.dirPath);
        if (!existing.originalPaths.some((p) => normalizePathKey(p) === normNew)) {
          existing.originalPaths.push(ds.dirPath);
        }
        // Update metadata if content changed
        if (existing.hash !== parsed.hash) {
          existing.name = parsed.name;
          existing.description = parsed.description;
          existing.hash = parsed.hash;
          existing.metadataTokens = parsed.metadataTokens;
          existing.fullTokens = parsed.fullTokens;
          existing.hasScripts = parsed.hasScripts;
          existing.hasReferences = parsed.hasReferences;
          existing.sections = parsed.sections;
          existing.updatedAt = new Date().toISOString();
        }
        if (!existing.vaulted || !existing.vaultPath || !existsSync(existing.vaultPath)) {
          existing.activePath = ds.dirPath;
        }
        // Auto-promote previously inboxed items when classifier rules improve
        if (existing.room === "inbox") {
          const reCls = classifyCapability(
            {
              id: skillId,
              name: parsed.name,
              description: parsed.description,
              extraText: parsed.sections.join(" "),
              dirPath: ds.dirPath,
              kind: "skill"
            },
            state.rooms
          );
          if (reCls.room !== "inbox" && reCls.confidence >= 0.5) {
            existing.room = reCls.room;
            existing.tags = reCls.tags;
          }
        }
      } else {
        const cls = classifyCapability(
          {
            id: skillId,
            name: parsed.name,
            description: parsed.description,
            extraText: parsed.sections.join(" "),
            dirPath: ds.dirPath,
            kind: "skill"
          },
          state.rooms
        );
        const pinned = cls.isSystemBase || state.pinnedIds.includes(skillId);
        state.skills[skillId] = {
          id: skillId,
          name: parsed.name,
          description: parsed.description,
          room: cls.room,
          tags: cls.tags,
          sourceClients: [ds.client],
          originalPaths: [ds.dirPath],
          activePath: ds.dirPath,
          pinned,
          isSystemBase: cls.isSystemBase,
          vaulted: false,
          hash: parsed.hash,
          metadataTokens: parsed.metadataTokens,
          fullTokens: parsed.fullTokens,
          hasScripts: parsed.hasScripts,
          hasReferences: parsed.hasReferences,
          sections: parsed.sections,
          updatedAt: new Date().toISOString()
        };
        if (pinned && !state.pinnedIds.includes(skillId)) {
          state.pinnedIds.push(skillId);
        }
        newlyDiscoveredSkills.push(skillId);
      }
    }

    for (const dm of discoveredMcps) {
      const mcpId = dm.id;
      const existing = state.mcpServers[mcpId];
      if (existing) {
        if (!existing.sourceClients.includes(dm.client)) {
          existing.sourceClients.push(dm.client);
        }
        existing.originalIdsByClient[dm.client] = dm.originalId;
        existing.transport = dm.transport;
        existing.disabled = dm.disabled;
      } else {
        const extra =
          dm.transport.type === "stdio"
            ? `${dm.transport.command} ${dm.transport.args.join(" ")}`
            : dm.transport.url;
        const cls = classifyCapability(
          {
            id: mcpId,
            name: mcpId,
            description: "",
            extraText: extra,
            kind: "mcp"
          },
          state.rooms
        );
        const pinned = cls.isSystemBase || state.pinnedIds.includes(mcpId);
        state.mcpServers[mcpId] = {
          id: mcpId,
          name: mcpId,
          description: "",
          room: cls.room,
          tags: cls.tags,
          transport: dm.transport,
          sourceClients: [dm.client],
          originalIdsByClient: { [dm.client]: dm.originalId },
          pinned,
          isSystemBase: cls.isSystemBase,
          disabled: dm.disabled,
          tools: [],
          estimatedSchemaTokens: CONSERVATIVE_UNSCANNED_MCP_TOKENS,
          updatedAt: new Date().toISOString()
        };
        if (pinned && !state.pinnedIds.includes(mcpId)) {
          state.pinnedIds.push(mcpId);
        }
        newlyDiscoveredMcps.push(mcpId);
      }
    }
  }

  // Also scan existing Vault directories so vaulted skills remain intact
  const vaultSkillsDir = getPalacePaths().vaultSkillsDir;
  if (existsSync(vaultSkillsDir)) {
    const roomEntries = await readdir(vaultSkillsDir, { withFileTypes: true }).catch(() => []);
    for (const roomEnt of roomEntries) {
      if (!roomEnt.isDirectory()) continue;
      const roomDir = join(vaultSkillsDir, roomEnt.name);
      const skillEntries = await readdir(roomDir, { withFileTypes: true }).catch(() => []);
      for (const sEnt of skillEntries) {
        if (!sEnt.isDirectory()) continue;
        const sDir = join(roomDir, sEnt.name);
        if (!existsSync(join(sDir, "SKILL.md"))) continue;
        const existing = state.skills[sEnt.name];
        if (existing) {
          existing.vaultPath = sDir;
          if (!existing.pinned) {
            existing.activePath = sDir;
            existing.vaulted = true;
          }
        }
      }
    }
  }

  state.combos = discoverAutoCombos(state.skills, state.mcpServers, state.combos);
  state.journeys = generateDefaultJourneys(state.skills, state.mcpServers, state.journeys);
  const audit = computeTokenAudit(state, detectedClients);

  if (options.save !== false) {
    await savePalaceState(state);
  }

  return {
    state,
    detectedClients,
    audit,
    newlyDiscoveredSkills,
    newlyDiscoveredMcps
  };
}

export interface ApplyOptions {
  clients?: ClientId[];
  dryRun?: boolean;
  archiveSkills?: boolean;
  pruneMcps?: boolean;
  preserveHeadlessMcpCompat?: boolean;
  reason?: string;
}

export interface ApplyReport {
  dryRun: boolean;
  backupId?: string;
  skillsToVault: Array<{ id: string; room: string; fromPaths: string[]; vaultPath: string }>;
  skillsKeptPinned: string[];
  clientPreviews: ClientApplyPreview[];
  audit: TokenAuditSummary;
}

/**
 * Apply SkillPalace governance across selected AI clients with mandatory full-snapshot backup.
 */
export async function applyPalace(options: ApplyOptions = {}): Promise<ApplyReport> {
  const dryRun = Boolean(options.dryRun);
  const archiveSkills = options.archiveSkills !== false;
  const pruneMcps = options.pruneMcps !== false;

  const scan = await scanAllClients({ clients: options.clients, save: !dryRun });
  const { state, detectedClients } = scan;
  const config = await loadPalaceConfig();
  const preserveCompat =
    options.preserveHeadlessMcpCompat ?? config.preserveHeadlessMcpCompat;

  const targetAdapters = getAllClientAdapters().filter(
    (a) =>
      a.isInstalled() &&
      (!options.clients || options.clients.length === 0 || options.clients.includes(a.id))
  );
  if (targetAdapters.length === 0) {
    throw new Error(
      `No installed clients matched filter [${(options.clients || []).join(", ")}]. Run \`palace scan\` to inspect detected clients.`
    );
  }
  const targetClientIds = targetAdapters.map((a) => a.id);

  const recorder = dryRun
    ? null
    : new BackupRecorder(options.reason || "palace-apply", targetClientIds);

  const paths = getPalacePaths();
  const skillsToVault: ApplyReport["skillsToVault"] = [];
  const skillsKeptPinned: string[] = [];

  // 1. Archive non-pinned Skills into Vault and remove duplicate copies from auto-scan dirs
  const targetSkillDirPrefixes = targetAdapters.flatMap((a) =>
    a.getSkillDirs().map((d) => normalizePathKey(d))
  );

  for (const skill of Object.values(state.skills)) {
    if (skill.pinned) {
      skillsKeptPinned.push(skill.id);
      continue;
    }
    if (!archiveSkills) continue;

    const liveOrigPaths = skill.originalPaths.filter((p) => {
      if (!existsSync(p)) return false;
      const norm = normalizePathKey(p);
      return targetSkillDirPrefixes.some((prefix) => norm.startsWith(`${prefix}/`));
    });

    if (liveOrigPaths.length === 0) continue;

    const vaultPath = join(paths.vaultSkillsDir, skill.room, skill.id);
    skillsToVault.push({
      id: skill.id,
      room: skill.room,
      fromPaths: liveOrigPaths,
      vaultPath
    });

    if (!dryRun) {
      await mkdir(dirname(vaultPath), { recursive: true });
      // Copy dereferenced real content into Vault first
      const srcPath = liveOrigPaths[0];
      await cp(srcPath, vaultPath, { recursive: true, dereference: true, force: true });

      // Backup every live original path then safely remove from auto-scan dir (never harms junction targets!)
      for (const orig of liveOrigPaths) {
        await recorder!.backupSkillDir("shared", orig, vaultPath);
        await removeSkillLocationSafely(orig);
      }

      skill.vaultPath = vaultPath;
      skill.activePath = vaultPath;
      skill.vaulted = true;
    }
  }

  // 2. Update MCP configs and inject cross-window anti-amnesia rule block
  const pinnedMcpIds = new Set(
    Object.values(state.mcpServers)
      .filter((m) => m.pinned)
      .flatMap((m) => [m.id, ...Object.values(m.originalIdsByClient).filter(Boolean) as string[]])
  );

  const launchSpec = resolvePalaceLaunchSpec();
  const ruleMarkdown = buildAntiAmnesiaRuleBlock(state);
  const clientPreviews: ClientApplyPreview[] = [];

  const hasAntigravityTarget = targetAdapters.some((a) => a.id === "antigravity");

  for (const adapter of targetAdapters) {
    if (!dryRun) {
      await recorder!.backupFile(adapter.id, adapter.getMcpConfigPath());
      await recorder!.backupFile(adapter.id, adapter.getRuleFilePath());
    }

    // If preserveCompat is enabled, keep existing Codex/DSH MCP entries intact for headless scripts
    const shouldPruneThisClient =
      pruneMcps &&
      !(preserveCompat && (adapter.id === "codex" || adapter.id === "dsh"));

    // Antigravity loads BOTH ~/.gemini/config/GEMINI.md and ~/.gemini/GEMINI.md.
    // When antigravity is managed, avoid injecting a duplicate rule block into gemini-cli's ~/.gemini/GEMINI.md!
    const skipDuplicateGeminiRule = adapter.id === "gemini-cli" && hasAntigravityTarget;

    const preview = await adapter.applyMcpAndRule({
      dryRun,
      pruneNonPinnedMcps: shouldPruneThisClient,
      pinnedMcpIds,
      launchSpec,
      ruleMarkdown: skipDuplicateGeminiRule ? "" : ruleMarkdown
    });

    if (skipDuplicateGeminiRule) {
      preview.ruleUpdated = false;
      if (!dryRun) {
        await removeRuleBlock(adapter.getRuleFilePath()).catch(() => {});
      }
    }
    clientPreviews.push(preview);
  }

  let backupId: string | undefined;
  if (!dryRun) {
    const manifest = await recorder!.finalize();
    backupId = manifest.id;
    state.managedClients = Array.from(new Set([...state.managedClients, ...targetClientIds]));
    await savePalaceState(state);
    await saveIngestFingerprint(targetClientIds);
  }

  const audit = computeTokenAudit(state, detectedClients);
  return {
    dryRun,
    backupId,
    skillsToVault,
    skillsKeptPinned,
    clientPreviews,
    audit
  };
}

/**
 * Compute a lightweight mtime+entry fingerprint for all managed client directories & MCP configs.
 */
async function computeWatchFingerprint(clients?: ClientId[]): Promise<string> {
  const adapters = getAllClientAdapters().filter(
    (a) => a.isInstalled() && (!clients || clients.length === 0 || clients.includes(a.id))
  );
  const parts: string[] = [];

  for (const a of adapters) {
    const cfg = a.getMcpConfigPath();
    if (existsSync(cfg)) {
      const st = await stat(cfg).catch(() => null);
      parts.push(`f:${cfg}:${st?.mtimeMs || 0}:${st?.size || 0}`);
    }
    for (const sDir of a.getSkillDirs()) {
      if (!existsSync(sDir)) continue;
      const st = await stat(sDir).catch(() => null);
      const children = await readdir(sDir).catch(() => []);
      parts.push(`d:${sDir}:${st?.mtimeMs || 0}:${children.sort().join(",")}`);
    }
  }

  return createHash("sha1").update(parts.join("|")).digest("hex");
}

async function saveIngestFingerprint(clients?: ClientId[]): Promise<void> {
  await ensurePalaceDirs();
  const fp = await computeWatchFingerprint(clients);
  await atomicWriteJson(getPalacePaths().ingestStateJson, {
    fingerprint: fp,
    updatedAt: new Date().toISOString()
  });
}

/**
 * Zero-daemon auto-ingest check. Runs in ~2ms when nothing changed; when a newly
 * installed Skill or MCP appears, classifies and ingests it automatically.
 */
export async function autoIngestIfNeeded(): Promise<{
  addedSkills: string[];
  addedMcps: string[];
} | null> {
  const config = await loadPalaceConfig();
  if (!config.autoIngest) return null;

  const state = await loadPalaceState();
  const clients = state.managedClients.length > 0 ? state.managedClients : undefined;
  const currentFp = await computeWatchFingerprint(clients);

  const ingestFile = getPalacePaths().ingestStateJson;
  if (existsSync(ingestFile)) {
    try {
      const prev = JSON.parse(await readFile(ingestFile, "utf8")) as { fingerprint?: string };
      if (prev.fingerprint === currentFp) {
        return null;
      }
    } catch {
      // proceed to scan
    }
  }

  const scan = await scanAllClients({ clients, save: true });
  const addedSkills = scan.newlyDiscoveredSkills;
  const addedMcps = scan.newlyDiscoveredMcps;

  // Auto-archive newly discovered non-system-base skills if user has already applied palace
  if (
    config.autoArchiveNewSkills &&
    state.managedClients.length > 0 &&
    addedSkills.length > 0
  ) {
    const paths = getPalacePaths();
    const recorder = new BackupRecorder("auto-ingest", state.managedClients);
    let archivedAny = false;

    for (const sId of addedSkills) {
      const rec = scan.state.skills[sId];
      if (!rec || rec.pinned || rec.isSystemBase) continue;
      const liveOrigs = rec.originalPaths.filter((p) => existsSync(p));
      if (liveOrigs.length === 0) continue;

      const vaultPath = join(paths.vaultSkillsDir, rec.room, rec.id);
      await mkdir(dirname(vaultPath), { recursive: true });
      await cp(liveOrigs[0], vaultPath, { recursive: true, dereference: true, force: true });
      for (const orig of liveOrigs) {
        await recorder.backupSkillDir("shared", orig, vaultPath);
        await removeSkillLocationSafely(orig);
      }
      rec.vaultPath = vaultPath;
      rec.activePath = vaultPath;
      rec.vaulted = true;
      archivedAny = true;
    }

    if (archivedAny) {
      await recorder.finalize();
      await savePalaceState(scan.state);
    }
  }

  await saveIngestFingerprint(clients);
  if (addedSkills.length === 0 && addedMcps.length === 0) return null;
  return { addedSkills, addedMcps };
}

/**
 * Toggle Hot-Pocket pin status for a Skill or MCP server.
 */
export async function setPinStatus(
  itemId: string,
  pinned: boolean
): Promise<{ kind: "skill" | "mcp"; id: string; pinned: boolean }> {
  const state = await loadPalaceState();

  const skill: SkillRecord | undefined = state.skills[itemId];
  if (skill) {
    skill.pinned = pinned;
    if (pinned) {
      if (!state.pinnedIds.includes(itemId)) state.pinnedIds.push(itemId);
      // Restore a live copy into primary original path if vaulted
      if (skill.vaulted && skill.vaultPath && existsSync(skill.vaultPath) && skill.originalPaths[0]) {
        const dest = skill.originalPaths[0];
        await mkdir(dirname(dest), { recursive: true });
        await cp(skill.vaultPath, dest, { recursive: true, force: true });
        skill.activePath = dest;
        skill.vaulted = false;
      }
    } else {
      state.pinnedIds = state.pinnedIds.filter((x) => x !== itemId);
    }
    await savePalaceState(state);
    return { kind: "skill", id: itemId, pinned };
  }

  const mcp: McpServerRecord | undefined = state.mcpServers[itemId];
  if (mcp) {
    mcp.pinned = pinned;
    if (pinned) {
      if (!state.pinnedIds.includes(itemId)) state.pinnedIds.push(itemId);
    } else {
      state.pinnedIds = state.pinnedIds.filter((x) => x !== itemId);
    }
    await savePalaceState(state);
    return { kind: "mcp", id: itemId, pinned };
  }

  throw new Error(`Capability "${itemId}" not found in SkillPalace.`);
}

/**
 * Move a Skill or MCP server to another Memory Palace room.
 */
export async function moveItemToRoom(
  itemId: string,
  targetRoomId: string
): Promise<{ kind: "skill" | "mcp"; id: string; room: string }> {
  const state = await loadPalaceState();
  const room = state.rooms.find((r) => r.id === targetRoomId);
  if (!room) {
    throw new Error(
      `Room "${targetRoomId}" does not exist. Valid rooms: ${state.rooms.map((r) => r.id).join(", ")}`
    );
  }

  if (state.skills[itemId]) {
    const skill = state.skills[itemId];
    skill.room = targetRoomId;
    if (skill.vaulted && skill.vaultPath && existsSync(skill.vaultPath)) {
      const nextVaultPath = join(getPalacePaths().vaultSkillsDir, targetRoomId, skill.id);
      if (normalizePathKey(nextVaultPath) !== normalizePathKey(skill.vaultPath)) {
        await mkdir(dirname(nextVaultPath), { recursive: true });
        await cp(skill.vaultPath, nextVaultPath, { recursive: true, force: true });
        await rm(skill.vaultPath, { recursive: true, force: true });
        skill.vaultPath = nextVaultPath;
        skill.activePath = nextVaultPath;
      }
    }
    await savePalaceState(state);
    return { kind: "skill", id: itemId, room: targetRoomId };
  }

  if (state.mcpServers[itemId]) {
    state.mcpServers[itemId].room = targetRoomId;
    await savePalaceState(state);
    return { kind: "mcp", id: itemId, room: targetRoomId };
  }

  throw new Error(`Capability "${itemId}" not found in SkillPalace.`);
}

/**
 * Directly add a local Skill directory or MCP server definition into SkillPalace.
 */
export async function addLocalSkillToPalace(
  sourceDir: string,
  options: { room?: string; copyToVault?: boolean } = {}
): Promise<SkillRecord> {
  const absDir = resolve(sourceDir);
  const parsed = await parseSkillDirectory(absDir);
  if (!parsed) {
    throw new Error(`No valid SKILL.md found inside ${absDir}`);
  }

  const state = await loadPalaceState();
  const id = basename(absDir);
  const cls = classifyCapability(
    {
      id,
      name: parsed.name,
      description: parsed.description,
      extraText: parsed.sections.join(" "),
      dirPath: absDir,
      kind: "skill"
    },
    state.rooms
  );

  const room = options.room || cls.room;
  let activePath = absDir;
  let vaultPath: string | undefined;
  let vaulted = false;

  if (options.copyToVault !== false) {
    vaultPath = join(getPalacePaths().vaultSkillsDir, room, id);
    await mkdir(dirname(vaultPath), { recursive: true });
    await cp(absDir, vaultPath, { recursive: true, force: true });
    activePath = vaultPath;
    vaulted = true;
  }

  const record: SkillRecord = {
    id,
    name: parsed.name,
    description: parsed.description,
    room,
    tags: cls.tags,
    sourceClients: [],
    originalPaths: [absDir],
    activePath,
    vaultPath,
    pinned: cls.isSystemBase,
    isSystemBase: cls.isSystemBase,
    vaulted,
    hash: parsed.hash,
    metadataTokens: parsed.metadataTokens,
    fullTokens: parsed.fullTokens,
    hasScripts: parsed.hasScripts,
    hasReferences: parsed.hasReferences,
    sections: parsed.sections,
    updatedAt: new Date().toISOString()
  };

  state.skills[id] = record;
  state.combos = discoverAutoCombos(state.skills, state.mcpServers, state.combos);
  await savePalaceState(state);
  return record;
}

export async function addMcpServerToPalace(spec: {
  id: string;
  transport: McpTransportConfig;
  description?: string;
  room?: string;
}): Promise<McpServerRecord> {
  const state = await loadPalaceState();
  const cls = classifyCapability(
    {
      id: spec.id,
      name: spec.id,
      description: spec.description || "",
      kind: "mcp"
    },
    state.rooms
  );

  const rec: McpServerRecord = {
    id: spec.id,
    name: spec.id,
    description: spec.description || "",
    room: spec.room || cls.room,
    tags: cls.tags,
    transport: spec.transport,
    sourceClients: [],
    originalIdsByClient: {},
    pinned: cls.isSystemBase,
    isSystemBase: cls.isSystemBase,
    tools: [],
    estimatedSchemaTokens: estimateServerSchemaTokens([]),
    updatedAt: new Date().toISOString()
  };

  state.mcpServers[spec.id] = rec;
  state.combos = discoverAutoCombos(state.skills, state.mcpServers, state.combos);
  await savePalaceState(state);
  return rec;
}
