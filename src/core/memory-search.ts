import { computeSubwordCosineScores, fuseReciprocalRanks } from "./hybrid-rank.js";
import { buildSynonymMap, tokenizeBilingual } from "./search.js";
import { resolveProjectIdentity } from "./memory-store.js";
import type {
  MemoryKind,
  MemoryRecord,
  MemorySearchHit,
  MemoryTier,
  PalaceConfig
} from "./types.js";

/**
 * Biological forgetting curve + spaced-reinforcement strength model (0.15 .. 1.0):
 * - `evergreen` rules/preferences NEVER decay (1.0).
 * - `room` and `project` memories have a long 90-day base half-life extended by recalls and importance.
 * - `episodic` captures decay faster (14-day base half-life) unless repeatedly recalled,
 *   which strengthens them and flags them for promotion.
 */
export function computeMemoryStrength(mem: MemoryRecord, nowMs = Date.now()): number {
  if (mem.status !== "active") return 0.1;
  if (mem.tier === "evergreen") return 1.0;

  const anchorIso = mem.lastRecalledAt || mem.updatedAt || mem.createdAt;
  const anchorMs = Date.parse(anchorIso);
  const ageDays = Number.isFinite(anchorMs)
    ? Math.max(0, (nowMs - anchorMs) / (24 * 60 * 60 * 1000))
    : 0;

  const importanceFactor = 0.6 + 0.2 * Math.max(1, Math.min(5, mem.importance || 3));
  const reinforcementFactor = 1 + 0.55 * Math.log2(1 + Math.max(0, mem.recallCount || 0));

  if (mem.tier === "episodic") {
    const halfLifeDays = 14 * importanceFactor * reinforcementFactor;
    const raw = Math.pow(0.5, ageDays / halfLifeDays);
    return Number(Math.max(0.15, Math.min(1.0, raw)).toFixed(3));
  }

  // room or project tier
  const baseHalfLife = mem.kind === "handover" ? 30 : 90;
  const halfLifeDays = baseHalfLife * importanceFactor * reinforcementFactor;
  const raw = Math.pow(0.5, ageDays / halfLifeDays);
  const floor = mem.tier === "room" ? 0.4 : 0.35;
  return Number(Math.max(floor, Math.min(1.0, raw)).toFixed(3));
}

export interface MemorySearchOptions {
  query?: string;
  cwd?: string;
  projectKey?: string;
  room?: string;
  tier?: MemoryTier;
  kind?: MemoryKind;
  agent?: string;
  includeHistory?: boolean;
  /** Strictly prevent project-tier memories from OTHER projects from leaking into current project recall. */
  isolateOtherProjects?: boolean;
  limit?: number;
  config?: PalaceConfig;
  nowMs?: number;
}

/**
 * Bilingual hybrid memory search with project isolation, room affinity,
 * biological decay strength, and Supersede filtering.
 */
export function searchMemories(
  memories: MemoryRecord[],
  options: MemorySearchOptions = {}
): MemorySearchHit[] {
  const nowMs = options.nowMs ?? Date.now();
  const limit = Math.max(1, Math.min(options.limit ?? 8, 50));
  const resolvedProj =
    options.projectKey || (options.cwd ? resolveProjectIdentity(options.cwd)?.projectKey : undefined);
  const isolate = options.isolateOtherProjects !== false;

  const candidates = memories.filter((m) => {
    if (!options.includeHistory && m.status !== "active") return false;
    if (options.tier && m.tier !== options.tier) return false;
    if (options.kind && m.kind !== options.kind) return false;
    if (options.room && m.room !== options.room) return false;
    if (options.agent && m.sourceAgent.toLowerCase() !== options.agent.toLowerCase()) return false;
    // Strict project isolation: NEVER leak another project's project-tier OR episodic auto-capture memories!
    if (
      isolate &&
      resolvedProj &&
      (m.tier === "project" || m.tier === "episodic") &&
      m.projectKey &&
      m.projectKey !== resolvedProj
    ) {
      return false;
    }
    return true;
  });

  const query = (options.query || "").trim();
  const queryLower = query.toLowerCase();
  const rawTerms = query ? tokenizeBilingual(query) : [];
  const synMap = buildSynonymMap(options.config?.customSynonyms);
  const expandedTerms = new Set<string>(rawTerms);
  for (const t of rawTerms) {
    const peers = synMap.get(t);
    if (peers) {
      for (const p of peers) expandedTerms.add(p);
    }
  }

  const subwordScores = query
    ? computeSubwordCosineScores(
        query,
        candidates.map((m) => ({
          id: m.id,
          text: `${m.title} ${m.tags.join(" ")} ${m.room || ""} ${m.content}`
        }))
      )
    : new Map<string, number>();

  const hits: MemorySearchHit[] = [];

  for (const mem of candidates) {
    const strength = computeMemoryStrength(mem, nowMs);
    const promoteSuggested = mem.tier === "episodic" && mem.status === "active" && mem.recallCount >= 3;
    const matchedTerms = new Set<string>();

    let score = 0;

    if (!query) {
      // Context-only recall (e.g., entering a project folder with cwd): rank by handover/project relevance + tier + strength
      if (resolvedProj && mem.projectKey === resolvedProj) {
        score += mem.kind === "handover" ? 60 : 38;
      } else if (mem.tier === "evergreen") {
        score += 32;
      } else if (options.room && mem.room === options.room) {
        score += 28;
      } else {
        score += 14;
      }
      score += mem.importance * 3;
      score *= 0.45 + 0.55 * strength;
      // Small recency tiebreaker
      const ageHours = Math.max(0, (nowMs - Date.parse(mem.updatedAt || mem.createdAt)) / 3_600_000);
      if (Number.isFinite(ageHours) && ageHours < 72) {
        score += Math.max(0, (72 - ageHours) / 12);
      }
    } else {
      const titleTokens = new Set(tokenizeBilingual(mem.title));
      const tagTokens = new Set(tokenizeBilingual([...mem.tags, mem.room || "", mem.kind].join(" ")));
      const bodyTokens = new Set(tokenizeBilingual(mem.content));
      const hayLower = `${mem.title} ${mem.tags.join(" ")} ${mem.content}`.toLowerCase();

      if (queryLower.length >= 2 && hayLower.includes(queryLower)) {
        score += 22;
        matchedTerms.add(queryLower);
      }

      for (const term of expandedTerms) {
        const isExact = rawTerms.includes(term);
        const w = isExact ? 1.0 : 0.65;
        if (titleTokens.has(term)) {
          score += 11 * w;
          matchedTerms.add(term);
        }
        if (tagTokens.has(term)) {
          score += 8 * w;
          matchedTerms.add(term);
        }
        if (bodyTokens.has(term)) {
          score += 4.5 * w;
          matchedTerms.add(term);
        }
      }

      const semCos = subwordScores.get(mem.id) || 0;
      if (score <= 0 && semCos < 0.16) continue;
      if (semCos >= 0.16) {
        score += semCos * 18;
        if (matchedTerms.size === 0) matchedTerms.add(`~semantic(${Math.round(semCos * 100)}%)`);
      }

      // Contextual relevance bonuses
      if (resolvedProj && mem.projectKey === resolvedProj) {
        score += mem.kind === "handover" ? 18 : 12;
      }
      if (options.room && mem.room === options.room) {
        score += 8;
      }
      if (mem.tier === "evergreen") {
        score += 5;
      }

      score += mem.importance * 1.6;
      // Demote noisy auto-capture episodic logs slightly so explicit handovers & rules rank above them
      if (mem.tier === "episodic" && mem.tags.includes("auto-capture")) {
        score *= 0.65;
      }
      score *= 0.45 + 0.55 * strength;
    }

    if (mem.status !== "active") {
      score *= 0.4;
    }

    hits.push({
      memory: mem,
      score: Number(score.toFixed(2)),
      strength,
      matchedTerms: Array.from(matchedTerms).slice(0, 8),
      promoteSuggested
    });
  }

  // Apply gentle RRF consensus boost between lexical+contextual score and subword semantic ranking
  if (query && hits.length > 1) {
    const lexRanked = [...hits].sort((a, b) => b.score - a.score).map((h) => h.memory.id);
    const semRanked = Array.from(subwordScores.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
    const rrf = fuseReciprocalRanks(
      [
        { ids: lexRanked, weight: 1.0 },
        { ids: semRanked, weight: 0.45 }
      ],
      60
    );
    for (const h of hits) {
      const bonus = (rrf.get(h.memory.id) || 0) * 180;
      h.score = Number((h.score + bonus).toFixed(2));
    }
  }

  hits.sort((a, b) => b.score - a.score || b.memory.updatedAt.localeCompare(a.memory.updatedAt));
  return hits.slice(0, limit);
}

/**
 * Fast <5ms bootstrap helper for reflex hooks: fetches the active handover for the
 * current project (if any) plus top matching memories for the current prompt.
 */
export function buildCrossAgentRecallBundle(
  memories: MemoryRecord[],
  opts: {
    prompt: string;
    cwd?: string;
    room?: string;
    includeBootstrapHandover?: boolean;
    forceResumeHandover?: boolean;
    config?: PalaceConfig;
  }
): {
  projectKey?: string;
  projectName?: string;
  handover?: MemoryRecord;
  relevant: MemorySearchHit[];
} {
  const proj = opts.cwd ? resolveProjectIdentity(opts.cwd) : null;
  let handover: MemoryRecord | undefined;

  if (proj && (opts.includeBootstrapHandover || opts.forceResumeHandover)) {
    handover = memories.find(
      (m) => m.status === "active" && m.kind === "handover" && m.projectKey === proj.projectKey
    );
  }

  const hits = searchMemories(memories, {
    query: opts.forceResumeHandover ? "" : opts.prompt,
    cwd: opts.cwd,
    room: opts.room,
    limit: 5,
    config: opts.config,
    isolateOtherProjects: true
  }).filter((h) => {
    if (h.memory.id === handover?.id) return false;
    if (opts.forceResumeHandover) {
      // In explicit resume/progress recall mode, surface current-project notes or evergreen rules
      return (proj && h.memory.projectKey === proj.projectKey) || h.memory.tier === "evergreen";
    }
    const minScore = h.memory.tier === "episodic" && h.memory.tags.includes("auto-capture") ? 24 : 16;
    return h.score >= minScore;
  });

  return {
    projectKey: proj?.projectKey,
    projectName: proj?.projectName,
    handover,
    relevant: hits.slice(0, 2)
  };
}
