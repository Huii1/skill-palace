import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { getPalacePaths } from "./paths.js";
import { atomicWriteJson } from "./store.js";
import type { PalaceState, UsageMemory } from "./types.js";

export interface TelemetryEvent {
  timestamp: string;
  tool: string;
  targetId?: string;
  room?: string;
  durationMs: number;
  ok: boolean;
  tokensSavedDelta?: number;
}

export interface TelemetryStore {
  version: 1;
  updatedAt: string;
  totalCalls: number;
  totalSuccess: number;
  totalFailures: number;
  totalDurationMs: number;
  cumulativeTokensSaved: number;
  byGatewayTool: Record<string, { calls: number; failures: number; totalDurationMs: number }>;
  recentEvents: TelemetryEvent[];
}

export interface HotPocketRecommendation {
  action: "promote" | "demote";
  itemType: "skill" | "mcp";
  id: string;
  name: string;
  room: string;
  reason: string;
  estimatedTokenDelta: number;
  recentUses: number;
}

function createDefaultTelemetry(): TelemetryStore {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    totalCalls: 0,
    totalSuccess: 0,
    totalFailures: 0,
    totalDurationMs: 0,
    cumulativeTokensSaved: 0,
    byGatewayTool: {},
    recentEvents: []
  };
}

export async function loadTelemetry(): Promise<TelemetryStore> {
  const paths = getPalacePaths();
  if (!existsSync(paths.telemetryJson)) return createDefaultTelemetry();
  try {
    const parsed = JSON.parse(await readFile(paths.telemetryJson, "utf8")) as Partial<TelemetryStore>;
    return {
      ...createDefaultTelemetry(),
      ...parsed,
      byGatewayTool: parsed.byGatewayTool || {},
      recentEvents: Array.isArray(parsed.recentEvents) ? parsed.recentEvents : []
    };
  } catch {
    return createDefaultTelemetry();
  }
}

export async function recordTelemetryEvent(event: Omit<TelemetryEvent, "timestamp">): Promise<void> {
  const store = await loadTelemetry();
  const now = new Date().toISOString();
  store.updatedAt = now;
  store.totalCalls += 1;
  if (event.ok) store.totalSuccess += 1;
  else store.totalFailures += 1;
  store.totalDurationMs += Math.max(0, Math.round(event.durationMs));
  if (event.tokensSavedDelta && event.tokensSavedDelta > 0) {
    store.cumulativeTokensSaved += Math.round(event.tokensSavedDelta);
  }

  const bucket = store.byGatewayTool[event.tool] || { calls: 0, failures: 0, totalDurationMs: 0 };
  bucket.calls += 1;
  if (!event.ok) bucket.failures += 1;
  bucket.totalDurationMs += Math.max(0, Math.round(event.durationMs));
  store.byGatewayTool[event.tool] = bucket;

  store.recentEvents.unshift({ ...event, timestamp: now });
  if (store.recentEvents.length > 100) {
    store.recentEvents = store.recentEvents.slice(0, 100);
  }

  await atomicWriteJson(getPalacePaths().telemetryJson, store);
}

/**
 * Auto-HotPocket Advisor:
 * - Recommends promoting frequently used, lightweight cold-vault items to Hot Pocket (pinned).
 * - Recommends demoting non-system-base pinned items that sit idle while burning startup tokens every turn.
 */
export function computeAutoHotPocketRecommendations(
  state: PalaceState,
  usage: UsageMemory,
  nowMs = Date.now()
): HotPocketRecommendation[] {
  const recs: HotPocketRecommendation[] = [];
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const recentCounts = new Map<string, number>();
  const lastSeenMs = new Map<string, number>();
  for (const t of usage.recentTraces || []) {
    const key = `${t.itemType}:${t.itemId}`;
    const ts = Date.parse(t.timestamp);
    if (!Number.isFinite(ts)) continue;
    if (!lastSeenMs.has(key) || ts > (lastSeenMs.get(key) || 0)) {
      lastSeenMs.set(key, ts);
    }
    if (nowMs - ts <= fourteenDaysMs) {
      recentCounts.set(key, (recentCounts.get(key) || 0) + 1);
    }
  }

  // Skills
  for (const s of Object.values(state.skills)) {
    const key = `skill:${s.id}`;
    const totalUses = usage.itemCounts[key] || 0;
    const recent14 = recentCounts.get(key) || 0;
    const lastUsed = lastSeenMs.get(key) || 0;

    if (!s.pinned && (recent14 >= 5 || totalUses >= 8) && s.metadataTokens <= 260) {
      recs.push({
        action: "promote",
        itemType: "skill",
        id: s.id,
        name: s.name,
        room: s.room,
        reason: `高频使用（近14天 ${recent14} 次 / 累计 ${totalUses} 次），且元数据仅 ${s.metadataTokens} tokens，适合热装随身`,
        estimatedTokenDelta: s.metadataTokens,
        recentUses: Math.max(recent14, totalUses)
      });
    } else if (
      s.pinned &&
      !s.isSystemBase &&
      s.metadataTokens >= 60 &&
      recent14 === 0 &&
      (lastUsed === 0 || nowMs - lastUsed > thirtyDaysMs)
    ) {
      recs.push({
        action: "demote",
        itemType: "skill",
        id: s.id,
        name: s.name,
        room: s.room,
        reason: `已热装但连续 30 天未使用，归档冷库每轮可省 ~${s.metadataTokens} startup tokens`,
        estimatedTokenDelta: -s.metadataTokens,
        recentUses: 0
      });
    }
  }

  // MCP Servers
  for (const m of Object.values(state.mcpServers)) {
    const key = `mcp:${m.id}`;
    const totalUses = usage.itemCounts[key] || 0;
    const recent14 = recentCounts.get(key) || 0;
    const lastUsed = lastSeenMs.get(key) || 0;

    if (!m.pinned && !m.disabled && (recent14 >= 6 || totalUses >= 10) && m.estimatedSchemaTokens <= 1200) {
      recs.push({
        action: "promote",
        itemType: "mcp",
        id: m.id,
        name: m.name,
        room: m.room,
        reason: `高频 MCP（近14天 ${recent14} 次 / 累计 ${totalUses} 次），Schema 较轻量 (${m.estimatedSchemaTokens} tokens)，可考虑热装直连`,
        estimatedTokenDelta: m.estimatedSchemaTokens,
        recentUses: Math.max(recent14, totalUses)
      });
    } else if (
      m.pinned &&
      !m.isSystemBase &&
      m.estimatedSchemaTokens >= 300 &&
      recent14 === 0 &&
      (lastUsed === 0 || nowMs - lastUsed > thirtyDaysMs)
    ) {
      recs.push({
        action: "demote",
        itemType: "mcp",
        id: m.id,
        name: m.name,
        room: m.room,
        reason: `热装 MCP 连续 30 天未调用，归档冷库每次启动立省 ~${m.estimatedSchemaTokens} tokens`,
        estimatedTokenDelta: -m.estimatedSchemaTokens,
        recentUses: 0
      });
    }
  }

  recs.sort((a, b) => Math.abs(b.estimatedTokenDelta) - Math.abs(a.estimatedTokenDelta));
  return recs.slice(0, 12);
}
