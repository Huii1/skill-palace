import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getUserHome } from "../core/paths.js";
import type { ClientId } from "../core/types.js";
import { BackupRecorder } from "./backup.js";
import { resolvePalaceLaunchSpec } from "./engine.js";

const AGY_HOOK_NAME = "skill-palace-reflex";

export interface HookInstallReport {
  action: "install" | "remove";
  backupId?: string;
  updatedClients: Array<{ client: "antigravity" | "claude"; filePath: string; changed: boolean }>;
}

function isPalaceClaudeHookEntry(entry: Record<string, unknown>): boolean {
  const inner = Array.isArray(entry.hooks) ? (entry.hooks as Array<Record<string, unknown>>) : [];
  return inner.some(
    (h) =>
      (typeof h.command === "string" && h.command.includes("skill-palace")) ||
      (Array.isArray(h.args) &&
        h.args.some((a) => String(a).includes("skill-palace") && String(a).includes("cli.js")))
  );
}

/**
 * Safely install or remove the SkillPalace Neural Reflex & Auto-Capture Hooks in
 * Antigravity (`~/.gemini/config/hooks.json`: PreInvocation + Stop) and
 * Claude Code (`~/.claude/settings.json`: UserPromptSubmit + Stop + PreCompact),
 * always taking a rollback backup snapshot first.
 */
export async function manageReflexHooks(
  action: "install" | "remove",
  options: { clients?: ClientId[]; dryRun?: boolean } = {}
): Promise<HookInstallReport> {
  const home = getUserHome();
  const wantAgy = !options.clients || options.clients.includes("antigravity");
  const wantClaude = !options.clients || options.clients.includes("claude");

  const agyHooksPath = join(home, ".gemini", "config", "hooks.json");
  const claudeSettingsPath = join(home, ".claude", "settings.json");

  const targets: ClientId[] = [];
  if (wantAgy && existsSync(dirname(agyHooksPath))) targets.push("antigravity");
  if (wantClaude && existsSync(dirname(claudeSettingsPath))) targets.push("claude");

  const recorder = options.dryRun ? null : new BackupRecorder(`palace-hooks-${action}`, targets);
  const launch = resolvePalaceLaunchSpec();
  const updatedClients: HookInstallReport["updatedClients"] = [];

  // 1. Antigravity PreInvocation (recall & skill reflex) + Stop (zero-cost auto capture)
  if (targets.includes("antigravity")) {
    if (recorder) await recorder.backupFile("antigravity", agyHooksPath);
    let hooksObj: Record<string, unknown> = {};
    if (existsSync(agyHooksPath)) {
      try {
        hooksObj = JSON.parse(await readFile(agyHooksPath, "utf8")) as Record<string, unknown>;
      } catch {
        hooksObj = {};
      }
    }

    let changed = false;
    if (action === "install") {
      const promptCmd = `"${launch.command}" "${launch.args[0]}" reflex --client antigravity`;
      const stopCmd = `"${launch.command}" "${launch.args[0]}" reflex --client antigravity --event stop`;
      hooksObj[AGY_HOOK_NAME] = {
        enabled: true,
        PreInvocation: [
          {
            type: "command",
            command: promptCmd,
            timeout: 5
          }
        ],
        Stop: [
          {
            type: "command",
            command: stopCmd,
            timeout: 5
          }
        ]
      };
      changed = true;
    } else if (AGY_HOOK_NAME in hooksObj) {
      delete hooksObj[AGY_HOOK_NAME];
      changed = true;
    }

    if (changed && !options.dryRun) {
      await mkdir(dirname(agyHooksPath), { recursive: true });
      await writeFile(agyHooksPath, `${JSON.stringify(hooksObj, null, 2)}\n`, "utf8");
    }
    updatedClients.push({ client: "antigravity", filePath: agyHooksPath, changed });
  }

  // 2. Claude Code UserPromptSubmit + Stop + PreCompact hooks
  if (targets.includes("claude")) {
    if (recorder) await recorder.backupFile("claude", claudeSettingsPath);
    let settingsObj: Record<string, unknown> = {};
    if (existsSync(claudeSettingsPath)) {
      try {
        settingsObj = JSON.parse(await readFile(claudeSettingsPath, "utf8")) as Record<string, unknown>;
      } catch {
        settingsObj = {};
      }
    }

    const hooksSection =
      settingsObj.hooks && typeof settingsObj.hooks === "object"
        ? { ...(settingsObj.hooks as Record<string, unknown>) }
        : {};

    const eventSpecs: Array<{ key: string; eventArg?: string }> = [
      { key: "UserPromptSubmit" },
      { key: "Stop", eventArg: "stop" },
      { key: "PreCompact", eventArg: "precompact" }
    ];

    let changed = false;
    for (const spec of eventSpecs) {
      const existingList = Array.isArray(hooksSection[spec.key])
        ? [...(hooksSection[spec.key] as Array<Record<string, unknown>>)]
        : [];
      const filtered = existingList.filter((e) => !isPalaceClaudeHookEntry(e));

      if (action === "install") {
        const hookArgs = spec.eventArg
          ? [launch.args[0], "reflex", "--client", "claude", "--event", spec.eventArg]
          : [launch.args[0], "reflex", "--client", "claude"];
        filtered.push({
          hooks: [
            {
              type: "command",
              command: launch.command,
              args: hookArgs,
              timeout: 5
            }
          ]
        });
        hooksSection[spec.key] = filtered;
        changed = true;
      } else if (filtered.length !== existingList.length) {
        hooksSection[spec.key] = filtered;
        changed = true;
      }
    }

    if (changed) {
      settingsObj.hooks = hooksSection;
    }

    if (changed && !options.dryRun) {
      await mkdir(dirname(claudeSettingsPath), { recursive: true });
      await writeFile(claudeSettingsPath, `${JSON.stringify(settingsObj, null, 2)}\n`, "utf8");
    }
    updatedClients.push({ client: "claude", filePath: claudeSettingsPath, changed });
  }

  const manifest = recorder ? await recorder.finalize() : null;
  return {
    action,
    backupId: manifest?.id,
    updatedClients
  };
}
