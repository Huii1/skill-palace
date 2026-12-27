import { existsSync, watch, type FSWatcher } from "node:fs";
import { dirname } from "node:path";
import { getAllClientAdapters } from "../adapters/clients.js";
import { loadPalaceConfig } from "../core/store.js";
import { autoIngestIfNeeded } from "./engine.js";

export interface WatcherHandle {
  close: () => void;
  watchedPaths: string[];
}

/**
 * Real-time debounced filesystem watcher for auto-ingesting newly installed Skills and MCPs.
 */
export async function startPalaceWatcher(
  onLog: (msg: string) => void = (m) => console.log(m)
): Promise<WatcherHandle> {
  const config = await loadPalaceConfig();
  const debounceMs = config.watchDebounceMs || 3000;
  const adapters = getAllClientAdapters().filter((a) => a.isInstalled());

  const targets = new Set<string>();
  for (const a of adapters) {
    for (const sDir of a.getSkillDirs()) {
      if (existsSync(sDir)) targets.add(sDir);
    }
    const mcpDir = dirname(a.getMcpConfigPath());
    if (existsSync(mcpDir)) targets.add(mcpDir);
  }

  let timer: NodeJS.Timeout | null = null;
  let running = false;

  const scheduleCheck = (triggerPath: string) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (running) return;
      running = true;
      try {
        const res = await autoIngestIfNeeded();
        if (res && (res.addedSkills.length > 0 || res.addedMcps.length > 0)) {
          onLog(
            `[SkillPalace Watch] Auto-ingested from ${triggerPath}: ` +
              `${res.addedSkills.length} skill(s) [${res.addedSkills.join(", ")}], ` +
              `${res.addedMcps.length} MCP(s) [${res.addedMcps.join(", ")}]`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        onLog(`[SkillPalace Watch] Ingest check error: ${msg}`);
      } finally {
        running = false;
      }
    }, debounceMs);
  };

  const watchers: FSWatcher[] = [];
  for (const target of targets) {
    try {
      const w = watch(target, { persistent: true }, () => scheduleCheck(target));
      watchers.push(w);
    } catch {
      // Ignore directories that cannot be watched on this OS
    }
  }

  onLog(`[SkillPalace Watch] Monitoring ${watchers.length} client path(s) (debounce ${debounceMs}ms)...`);

  return {
    watchedPaths: Array.from(targets),
    close: () => {
      if (timer) clearTimeout(timer);
      for (const w of watchers) w.close();
    }
  };
}
