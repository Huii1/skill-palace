import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface PalacePaths {
  userHome: string;
  root: string;
  palaceJson: string;
  configJson: string;
  usageJson: string;
  toolSchemaCacheJson: string;
  ingestStateJson: string;
  vaultDir: string;
  vaultSkillsDir: string;
  memoryDir: string;
  memoryIndexCacheJson: string;
  reflexDedupJson: string;
  uiPidFile: string;
  toolPinsJson: string;
  telemetryJson: string;
  embedCacheJson: string;
  backupsDir: string;
  logsDir: string;
}

/**
 * Resolve user home directory. Honors SKILL_PALACE_USER_HOME for sandboxed tests.
 */
export function getUserHome(): string {
  const override = process.env.SKILL_PALACE_USER_HOME?.trim();
  return override ? resolve(override) : homedir();
}

/**
 * Resolve SkillPalace data home (~/.skill-palace by default).
 * Honors SKILL_PALACE_HOME for isolated runs and tests.
 */
export function getPalacePaths(): PalacePaths {
  const userHome = getUserHome();
  const rootOverride = process.env.SKILL_PALACE_HOME?.trim();
  const root = rootOverride ? resolve(rootOverride) : join(userHome, ".skill-palace");
  const vaultDir = join(root, "vault");
  const memoryOverride = process.env.SKILL_PALACE_MEMORY_DIR?.trim();
  const memoryDir = memoryOverride ? resolve(memoryOverride) : join(root, "memory");

  return {
    userHome,
    root,
    palaceJson: join(root, "palace.json"),
    configJson: join(root, "config.json"),
    usageJson: join(root, "usage-memory.json"),
    toolSchemaCacheJson: join(root, "tool-schemas.cache.json"),
    ingestStateJson: join(root, "ingest-state.json"),
    vaultDir,
    vaultSkillsDir: join(vaultDir, "skills"),
    memoryDir,
    memoryIndexCacheJson: join(memoryDir, ".index-cache.json"),
    reflexDedupJson: join(root, "reflex-dedup.json"),
    uiPidFile: join(root, "ui.pid"),
    toolPinsJson: join(root, "tool-pins.json"),
    telemetryJson: join(root, "telemetry.json"),
    embedCacheJson: join(root, "embed-cache.json"),
    backupsDir: join(root, "backups"),
    logsDir: join(root, "logs")
  };
}

/**
 * Normalize a path for cross-platform stable key comparison.
 */
export function normalizePathKey(p: string): string {
  const resolved = resolve(p).replace(/\\/g, "/");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
