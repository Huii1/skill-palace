import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, parse, resolve } from "node:path";
import { DEFAULT_ROOMS } from "./classifier.js";
import { ensureRoomMnemonics } from "./loci.js";
import { getPalacePaths } from "./paths.js";
import type {
  PalaceConfig,
  PalaceState,
  ReviewItemState,
  UsageMemory,
  UsageTrace,
  WorkspacePalaceHint
} from "./types.js";

export function createDefaultConfig(): PalaceConfig {
  return {
    version: 1,
    autoIngest: true,
    autoArchiveNewSkills: true,
    idleTimeoutMs: 10 * 60 * 1000,
    callTimeoutMs: 60_000,
    preserveHeadlessMcpCompat: false,
    memoryAutoStopCapture: true,
    securityStrictMode: false,
    customSynonyms: {},
    customRooms: [],
    watchDebounceMs: 3000
  };
}

export function createDefaultState(): PalaceState {
  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    architecture: "florentine",
    rooms: ensureRoomMnemonics(structuredClone(DEFAULT_ROOMS)),
    skills: {},
    mcpServers: {},
    combos: [],
    journeys: [],
    pinnedIds: [],
    managedClients: []
  };
}

export function createDefaultUsage(): UsageMemory {
  return {
    version: 2,
    queryHits: {},
    itemCounts: {},
    roomCounts: {},
    reviewStates: {},
    recentTraces: []
  };
}

export async function ensurePalaceDirs(): Promise<void> {
  const paths = getPalacePaths();
  await Promise.all([
    mkdir(paths.root, { recursive: true }),
    mkdir(paths.vaultSkillsDir, { recursive: true }),
    mkdir(paths.memoryDir, { recursive: true }),
    mkdir(paths.backupsDir, { recursive: true }),
    mkdir(paths.logsDir, { recursive: true })
  ]);
}

export async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await rename(tmpPath, filePath);
      return;
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && attempt < 3) {
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
}

export async function loadPalaceConfig(): Promise<PalaceConfig> {
  const paths = getPalacePaths();
  if (!existsSync(paths.configJson)) {
    return createDefaultConfig();
  }
  try {
    const parsed = JSON.parse(await readFile(paths.configJson, "utf8")) as Partial<PalaceConfig>;
    return {
      ...createDefaultConfig(),
      ...parsed,
      customSynonyms: { ...(parsed.customSynonyms || {}) },
      customRooms: Array.isArray(parsed.customRooms) ? parsed.customRooms : []
    };
  } catch {
    return createDefaultConfig();
  }
}

export async function savePalaceConfig(config: PalaceConfig): Promise<void> {
  await ensurePalaceDirs();
  await atomicWriteJson(getPalacePaths().configJson, config);
}

export async function loadPalaceState(): Promise<PalaceState> {
  const paths = getPalacePaths();
  if (!existsSync(paths.palaceJson)) {
    return createDefaultState();
  }
  try {
    const parsed = JSON.parse(await readFile(paths.palaceJson, "utf8")) as Partial<PalaceState>;
    const defaults = createDefaultState();
    const existingRoomIds = new Set((parsed.rooms || []).map((r) => r.id));
    const mergedRooms = [
      ...(parsed.rooms || []),
      ...defaults.rooms.filter((r) => !existingRoomIds.has(r.id))
    ];
    return {
      ...defaults,
      ...parsed,
      architecture: parsed.architecture || "florentine",
      rooms: ensureRoomMnemonics(mergedRooms),
      skills: parsed.skills || {},
      mcpServers: parsed.mcpServers || {},
      combos: Array.isArray(parsed.combos) ? parsed.combos : [],
      journeys: Array.isArray(parsed.journeys) ? parsed.journeys : [],
      pinnedIds: Array.isArray(parsed.pinnedIds) ? parsed.pinnedIds : [],
      managedClients: Array.isArray(parsed.managedClients) ? parsed.managedClients : []
    };
  } catch {
    return createDefaultState();
  }
}

export async function savePalaceState(state: PalaceState): Promise<void> {
  await ensurePalaceDirs();
  state.updatedAt = new Date().toISOString();
  await atomicWriteJson(getPalacePaths().palaceJson, state);
}

export async function loadUsageMemory(): Promise<UsageMemory> {
  const paths = getPalacePaths();
  if (!existsSync(paths.usageJson)) {
    return createDefaultUsage();
  }
  try {
    const parsed = JSON.parse(await readFile(paths.usageJson, "utf8")) as Partial<UsageMemory>;
    return {
      ...createDefaultUsage(),
      ...parsed,
      queryHits: parsed.queryHits || {},
      itemCounts: parsed.itemCounts || {},
      roomCounts: parsed.roomCounts || {},
      reviewStates: parsed.reviewStates || {},
      recentTraces: Array.isArray(parsed.recentTraces) ? parsed.recentTraces : []
    };
  } catch {
    return createDefaultUsage();
  }
}

/**
 * Record a Spaced-Repetition recall drill outcome (SM-2 inspired interval growth).
 */
export async function recordRecallReview(
  itemType: "skill" | "mcp",
  itemId: string,
  success: boolean
): Promise<ReviewItemState> {
  const memory = await loadUsageMemory();
  if (!memory.reviewStates) memory.reviewStates = {};
  const key = `${itemType}:${itemId}`;
  const prev = memory.reviewStates[key];
  const now = new Date();

  const nextStreak = success ? (prev?.streak || 0) + 1 : 0;
  const intervalSchedule = [1, 3, 7, 14, 30, 60];
  const intervalDays = success
    ? intervalSchedule[Math.min(nextStreak - 1, intervalSchedule.length - 1)]
    : 1;
  const nextReviewAt = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  const updated: ReviewItemState = {
    intervalDays,
    streak: nextStreak,
    lastReviewedAt: now.toISOString(),
    nextReviewAt,
    lastRecallHit: success
  };
  memory.reviewStates[key] = updated;
  if (success) {
    memory.itemCounts[key] = (memory.itemCounts[key] || 0) + 1;
  }
  await atomicWriteJson(getPalacePaths().usageJson, memory);
  return updated;
}

export async function recordUsage(trace: Omit<UsageTrace, "timestamp">): Promise<void> {
  const memory = await loadUsageMemory();
  const fullTrace: UsageTrace = {
    ...trace,
    timestamp: new Date().toISOString()
  };

  const itemKey = `${trace.itemType}:${trace.itemId}`;
  memory.itemCounts[itemKey] = (memory.itemCounts[itemKey] || 0) + 1;
  if (trace.room) {
    memory.roomCounts[trace.room] = (memory.roomCounts[trace.room] || 0) + 1;
  }
  if (trace.query) {
    const normalizedQuery = trace.query.trim().toLowerCase().slice(0, 80);
    if (normalizedQuery) {
      if (!memory.queryHits[normalizedQuery]) memory.queryHits[normalizedQuery] = {};
      memory.queryHits[normalizedQuery][itemKey] =
        (memory.queryHits[normalizedQuery][itemKey] || 0) + 1;
    }
  }

  memory.recentTraces.unshift(fullTrace);
  if (memory.recentTraces.length > 200) {
    memory.recentTraces = memory.recentTraces.slice(0, 200);
  }

  await atomicWriteJson(getPalacePaths().usageJson, memory);
}

/**
 * Walk upward from cwd to locate a workspace-level `.palace.json` hint.
 */
export async function detectWorkspaceHint(cwd: string = process.cwd()): Promise<WorkspacePalaceHint | null> {
  let current = resolve(cwd);
  const rootDir = parse(current).root;

  for (let depth = 0; depth < 12; depth += 1) {
    const candidate = join(current, ".palace.json");
    if (existsSync(candidate)) {
      try {
        const raw = JSON.parse(await readFile(candidate, "utf8")) as Partial<WorkspacePalaceHint>;
        return {
          defaultRoom: raw.defaultRoom,
          additionalRooms: Array.isArray(raw.additionalRooms) ? raw.additionalRooms : undefined,
          pinnedSkills: Array.isArray(raw.pinnedSkills) ? raw.pinnedSkills : undefined,
          pinnedMcps: Array.isArray(raw.pinnedMcps) ? raw.pinnedMcps : undefined,
          notes: raw.notes,
          configPath: candidate
        };
      } catch {
        return null;
      }
    }
    if (current === rootDir) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return null;
}
