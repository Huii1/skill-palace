import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ClientId, McpTransportConfig, PalaceState } from "../core/types.js";

export interface DiscoveredSkill {
  id: string;
  client: ClientId;
  dirPath: string;
}

export interface DiscoveredMcp {
  id: string;
  originalId: string;
  client: ClientId;
  transport: McpTransportConfig;
  disabled?: boolean;
}

export interface PalaceServerLaunchSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface ClientApplyOptions {
  dryRun?: boolean;
  pruneNonPinnedMcps?: boolean;
  pinnedMcpIds: Set<string>;
  launchSpec: PalaceServerLaunchSpec;
  ruleMarkdown: string;
}

export interface ClientApplyPreview {
  client: ClientId;
  detected: boolean;
  mcpConfigPath: string;
  ruleFilePath: string;
  skillDirs: string[];
  mcpsAdded: string[];
  mcpsPruned: string[];
  mcpsKeptPinned: string[];
  ruleUpdated: boolean;
}

export interface ClientAdapter {
  id: ClientId;
  displayName: string;
  isInstalled(): boolean;
  getMcpConfigPath(): string;
  getRuleFilePath(): string;
  getSkillDirs(): string[];
  scanSkills(): Promise<DiscoveredSkill[]>;
  scanMcps(): Promise<DiscoveredMcp[]>;
  applyMcpAndRule(options: ClientApplyOptions): Promise<ClientApplyPreview>;
}

export const RULE_START_MARKER = "<!-- SKILL-PALACE:START -->";
export const RULE_END_MARKER = "<!-- SKILL-PALACE:END -->";

/**
 * Generate a compact (~120 tokens) cross-window anti-amnesia rule block.
 */
export function buildAntiAmnesiaRuleBlock(state: PalaceState): string {
  const skills = Object.values(state.skills);
  const mcps = Object.values(state.mcpServers);
  const roomSummaries: string[] = [];

  for (const room of state.rooms) {
    const sCount = skills.filter((s) => s.room === room.id).length;
    const mCount = mcps.filter((m) => m.room === room.id).length;
    if (sCount > 0 || mCount > 0) {
      roomSummaries.push(`\`${room.id}\`(${room.nameZh}:${sCount}S/${mCount}M)`);
    }
  }

  return [
    RULE_START_MARKER,
    "## SkillPalace 记忆宫殿按需调用铁律（跨窗口永久生效）",
    "- 本机专业 Skill 与 MCP 已按「记忆宫殿法」统一归档至 `skill-palace` MCP 网关以极致节省上下文 Token；随身热装（如 `agy-fast` 等高频底座）保持原生直连。",
    `- 现有宫殿房间：${roomSummaries.join("、") || "运行 palace init 初始化"}。`,
    "- **硬规定**：遇到任何垂直领域任务（超出随身热装能力）时，**禁止凭空猜规则或跳过专业工具**，第一步必须调 `palace_locate(query)` 或 `palace_enter(room)` 定位并按需抽取 `palace_draw_skill` / `palace_inspect_tool` → `palace_invoke_tool`；若本地宫殿空缺该领域或用户希望寻找更优轮子，顺手调 `palace_scout(query)` 侦察 GitHub 优质开源 Skill/MCP，征得用户同意后可用 `palace_evolve(repo)` 一键收入冷库实现宫殿自我迭代。",
    RULE_END_MARKER
  ].join("\n");
}

export async function injectRuleBlock(
  ruleFilePath: string,
  block: string,
  dryRun = false
): Promise<boolean> {
  const existed = existsSync(ruleFilePath);
  const current = existed ? await readFile(ruleFilePath, "utf8") : "";

  const startIdx = current.indexOf(RULE_START_MARKER);
  const endIdx = current.indexOf(RULE_END_MARKER);

  let next: string;
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = current.slice(0, startIdx).trimEnd();
    const after = current.slice(endIdx + RULE_END_MARKER.length).trimStart();
    next = [before, block, after].filter(Boolean).join("\n\n") + "\n";
  } else {
    next = current.trim() ? `${current.trimEnd()}\n\n${block}\n` : `${block}\n`;
  }

  const changed = next !== current;
  if (changed && !dryRun) {
    await mkdir(dirname(ruleFilePath), { recursive: true });
    await writeFile(ruleFilePath, next, "utf8");
  }
  return changed;
}

export async function removeRuleBlock(ruleFilePath: string): Promise<boolean> {
  if (!existsSync(ruleFilePath)) return false;
  const current = await readFile(ruleFilePath, "utf8");
  const startIdx = current.indexOf(RULE_START_MARKER);
  const endIdx = current.indexOf(RULE_END_MARKER);
  if (startIdx < 0 || endIdx <= startIdx) return false;

  const before = current.slice(0, startIdx).trimEnd();
  const after = current.slice(endIdx + RULE_END_MARKER.length).trimStart();
  const next = [before, after].filter(Boolean).join("\n\n") + (before || after ? "\n" : "");
  await writeFile(ruleFilePath, next, "utf8");
  return true;
}
