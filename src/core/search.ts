import { computeSubwordCosineScores, fuseReciprocalRanks } from "./hybrid-rank.js";
import type { PalaceConfig, PalaceState, SearchHit, UsageMemory } from "./types.js";

/**
 * Built-in bilingual domain synonym clusters so queries in Chinese or English
 * seamlessly match cross-lingual Skill and MCP metadata without external APIs.
 */
export const DEFAULT_SYNONYM_GROUPS: string[][] = [
  ["博途", "西门子", "tia", "siemens", "s7", "s7-1500", "s7-1200", "openness", "simatic"],
  ["200smart", "smart200", "s7-200"],
  ["三菱", "mitsubishi", "fx", "fx3u", "fx5u", "gxworks", "gx3"],
  ["昆仑通态", "mcgs", "mcgspro", "mcgsstu", "触摸屏", "hmi"],
  ["上位机", "scada", "组态", "中控"],
  ["原理图", "图纸", "审图", "cad", "autocad", "eplan", "schematic", "dwg"],
  ["强电", "选型", "计算", "电机", "空开", "线径", "压降", "elec", "calc"],
  ["变频器", "伺服", "vfd", "servo", "pid", "调参"],
  ["调试", "排故", "查线", "抓包", "commissioning", "plctap", "modbus", "opcua", "pcap"],
  ["梯形图", "lad", "scl", "plc"],
  ["股票", "a股", "炒股", "stock", "astock", "akshare", "tushare", "ashare"],
  ["基金", "公募", "etf", "持仓", "排雷", "fund", "portfolio", "minesweeper"],
  ["财经", "新闻", "舆情", "finance", "news", "sentiment", "alphaear"],
  ["剪辑", "口播", "视频", "字幕", "分镜", "成片", "video", "chengfeng", "remotion", "hyperframes", "subtitle"],
  ["小程序", "微信", "wechat", "miniprogram", "skyline", "wxss", "worklet"],
  ["前端", "界面", "页面", "ui", "ux", "react", "nextjs", "frontend", "design"],
  ["数仓", "大数据", "bigquery", "gcp", "spark", "dbt", "dataform", "sql"],
  ["逆向", "反编译", "固件", "reverse", "rea", "craft-anything", "jadx"],
  ["漏洞", "挖洞", "补天", "白帽", "安全", "src", "butian", "security"],
  ["浏览器", "网页", "browser", "ego-browser", "playwright", "orca"],
  ["审查", "代码评审", "review", "code-review", "tdd", "测试", "debug", "排错"]
];

export function buildSynonymMap(customSynonyms?: Record<string, string[]>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();

  const addGroup = (terms: string[]) => {
    const clean = terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
    for (const term of clean) {
      let set = map.get(term);
      if (!set) {
        set = new Set<string>();
        map.set(term, set);
      }
      for (const peer of clean) {
        if (peer !== term) set.add(peer);
      }
    }
  };

  for (const group of DEFAULT_SYNONYM_GROUPS) addGroup(group);
  if (customSynonyms) {
    for (const [k, peers] of Object.entries(customSynonyms)) {
      addGroup([k, ...(peers || [])]);
    }
  }
  return map;
}

const CJK_RE = /[\u4e00-\u9fa5]/;

const STOP_WORDS = new Set([
  // Common Chinese conversational filler bigrams/trigrams that pollute BM25 & reflex
  "帮我", "帮忙", "看看", "看下", "一下", "行不行", "行吗", "可以", "可以吗", "好了", "好吗",
  "这个", "那个", "这些", "那些", "怎么", "怎么样", "什么", "为什么", "现在", "已经", "没有",
  "知道", "觉得", "应该", "需要", "想要", "我想", "你帮", "我放", "放在", "里面", "文件夹",
  "东西", "问题", "一下吧", "给我", "告诉", "请问", "能不能", "是不是", "有没有", "然后",
  "但是", "如果", "因为", "所以", "就是", "还是", "或者", "以及", "一个", "一些", "这种",
  // Common English filler words
  "the", "and", "for", "with", "this", "that", "from", "have", "please", "help", "check", "look"
]);

/**
 * Bilingual tokenizer:
 * - Splits English/ASCII identifiers on non-alphanumeric boundaries (keeping hyphen compounds too)
 * - Splits CJK runs into overlapping bigrams + trigrams while filtering conversational stop words
 */
export function tokenizeBilingual(text: string): string[] {
  const lower = (text || "").toLowerCase();
  const tokens = new Set<string>();

  // 1. ASCII / alphanumeric tokens (including compound words like s7-1500, fa_elec_calc)
  const asciiMatches = lower.match(/[a-z0-9][a-z0-9_-]{0,40}/g) || [];
  for (const m of asciiMatches) {
    if (!STOP_WORDS.has(m)) tokens.add(m);
    if (m.includes("-") || m.includes("_")) {
      for (const part of m.split(/[-_]+/)) {
        if (part.length >= 2 && !STOP_WORDS.has(part)) tokens.add(part);
      }
    }
  }

  // 2. CJK contiguous runs -> whole run (if <=4) + bigrams + trigrams
  const cjkRuns = lower.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const run of cjkRuns) {
    if (run.length <= 4 && !STOP_WORDS.has(run)) tokens.add(run);
    for (let i = 0; i < run.length - 1; i += 1) {
      const bi = run.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) tokens.add(bi);
      if (i + 3 <= run.length) {
        const tri = run.slice(i, i + 3);
        if (!STOP_WORDS.has(tri)) tokens.add(tri);
      }
    }
    if (run.length === 1 && !STOP_WORDS.has(run)) tokens.add(run);
  }

  return Array.from(tokens);
}

interface SearchDoc {
  itemType: SearchHit["itemType"];
  id: string;
  name: string;
  room: string;
  description: string;
  pinned?: boolean;
  serverId?: string;
  titleTokens: Set<string>;
  tagTokens: Set<string>;
  bodyTokens: Set<string>;
  rawText: string;
}

export interface SearchOptions {
  room?: string;
  kind?: "all" | "skill" | "mcp" | "combo";
  limit?: number;
  includePinned?: boolean;
  config?: PalaceConfig;
  usage?: UsageMemory;
  preferredRoom?: string;
}

/**
 * Hybrid BM25-inspired bilingual search with synonym expansion & neural usage-memory boost.
 */
export function searchPalace(
  state: PalaceState,
  query: string,
  options: SearchOptions = {}
): SearchHit[] {
  const limit = Math.max(1, Math.min(options.limit ?? 12, 50));
  const kind = options.kind ?? "all";
  const includePinned = options.includePinned ?? true;
  const roomFilter = options.room?.trim().toLowerCase();

  const synonymMap = buildSynonymMap(options.config?.customSynonyms);
  const rawQuery = query.trim().toLowerCase();
  const baseQueryTokens = tokenizeBilingual(rawQuery);

  // Build weighted query terms (original terms = 1.0, synonym expansions = 0.65)
  const queryTerms = new Map<string, number>();
  for (const t of baseQueryTokens) {
    queryTerms.set(t, Math.max(queryTerms.get(t) || 0, 1.0));
    const syns = synonymMap.get(t);
    if (syns) {
      for (const s of syns) {
        if (!queryTerms.has(s)) queryTerms.set(s, 0.65);
      }
    }
  }
  // Also check full raw substrings against synonym keys (e.g., "博途" inside "西门子博途程序")
  for (const [key, peers] of synonymMap.entries()) {
    if (key.length >= 2 && rawQuery.includes(key)) {
      queryTerms.set(key, Math.max(queryTerms.get(key) || 0, 1.0));
      for (const peer of peers) {
        if (!queryTerms.has(peer)) queryTerms.set(peer, 0.65);
      }
    }
  }

  // Assemble candidate corpus
  const docs: SearchDoc[] = [];

  if (kind === "all" || kind === "skill") {
    for (const s of Object.values(state.skills)) {
      if (!includePinned && s.pinned) continue;
      if (roomFilter && s.room.toLowerCase() !== roomFilter) continue;
      docs.push({
        itemType: "skill",
        id: s.id,
        name: s.name,
        room: s.room,
        description: s.description,
        pinned: s.pinned,
        titleTokens: new Set(tokenizeBilingual(`${s.id} ${s.name}`)),
        tagTokens: new Set(tokenizeBilingual(`${s.room} ${s.tags.join(" ")} ${s.mnemonic || ""}`)),
        bodyTokens: new Set(tokenizeBilingual(`${s.description} ${s.sections.join(" ")} ${s.mnemonic || ""}`)),
        rawText: `${s.id} ${s.name} ${s.room} ${s.tags.join(" ")} ${s.description} ${s.mnemonic || ""}`.toLowerCase()
      });
    }
  }

  if (kind === "all" || kind === "mcp") {
    for (const m of Object.values(state.mcpServers)) {
      if (!includePinned && m.pinned) continue;
      if (roomFilter && m.room.toLowerCase() !== roomFilter) continue;
      const toolSummary = m.tools.map((t) => `${t.name} ${t.description}`).join(" ");
      docs.push({
        itemType: "mcp",
        id: m.id,
        name: m.name,
        room: m.room,
        description:
          m.description ||
          (m.tools.length > 0
            ? `MCP server (${m.tools.length} tools: ${m.tools.slice(0, 5).map((t) => t.name).join(", ")})`
            : `MCP server (${m.transport.type})`),
        pinned: m.pinned,
        titleTokens: new Set(tokenizeBilingual(`${m.id} ${m.name}`)),
        tagTokens: new Set(tokenizeBilingual(`${m.room} ${m.tags.join(" ")} ${m.mnemonic || ""}`)),
        bodyTokens: new Set(tokenizeBilingual(`${m.description} ${toolSummary} ${m.mnemonic || ""}`)),
        rawText: `${m.id} ${m.name} ${m.room} ${m.tags.join(" ")} ${m.description} ${toolSummary} ${m.mnemonic || ""}`.toLowerCase()
      });

      // Index individual cached MCP tools for pinpoint L1->L2 discovery
      for (const tool of m.tools) {
        docs.push({
          itemType: "mcp_tool",
          id: `${m.id}::${tool.name}`,
          name: tool.name,
          serverId: m.id,
          room: m.room,
          description: tool.description || `Tool ${tool.name} on MCP server ${m.id}`,
          pinned: m.pinned,
          titleTokens: new Set(tokenizeBilingual(`${tool.name} ${m.id}`)),
          tagTokens: new Set(tokenizeBilingual(`${m.room} ${m.tags.join(" ")}`)),
          bodyTokens: new Set(tokenizeBilingual(tool.description || "")),
          rawText: `${m.id} ${tool.name} ${tool.description} ${m.tags.join(" ")}`.toLowerCase()
        });
      }
    }
  }

  if (kind === "all" || kind === "combo") {
    for (const c of state.combos) {
      if (roomFilter && c.room.toLowerCase() !== roomFilter) continue;
      docs.push({
        itemType: "combo",
        id: c.id,
        name: c.title,
        room: c.room,
        description: `${c.description} [Skills: ${c.skills.join(", ")} | MCP: ${c.mcpServers.join(", ")}]`,
        titleTokens: new Set(tokenizeBilingual(`${c.id} ${c.title}`)),
        tagTokens: new Set(tokenizeBilingual(`${c.room} ${c.triggerKeywords.join(" ")}`)),
        bodyTokens: new Set(tokenizeBilingual(`${c.description} ${c.skills.join(" ")} ${c.mcpServers.join(" ")}`)),
        rawText: `${c.id} ${c.title} ${c.description} ${c.triggerKeywords.join(" ")} ${c.skills.join(" ")} ${c.mcpServers.join(" ")}`.toLowerCase()
      });
    }
  }

  if (docs.length === 0) return [];

  // Document frequency for IDF weighting
  const df = new Map<string, number>();
  for (const term of queryTerms.keys()) {
    let count = 0;
    for (const doc of docs) {
      if (doc.titleTokens.has(term) || doc.tagTokens.has(term) || doc.bodyTokens.has(term)) {
        count += 1;
      }
    }
    df.set(term, count);
  }

  const N = docs.length;
  const usage = options.usage;
  const bm25Scores = new Map<string, { doc: SearchDoc; score: number; matchedTerms: string[] }>();

  // 1. Subword char-trigram sparse semantic cosine similarity (typo & variant tolerant)
  const subwordScores = computeSubwordCosineScores(
    rawQuery,
    docs.map((d) => ({ id: `${d.itemType}:${d.id}`, text: `${d.name} ${d.room} ${d.description} ${d.rawText}` }))
  );

  for (const doc of docs) {
    let score = 0;
    const matchedTerms: string[] = [];

    // Direct exact substring boost
    if (rawQuery.length >= 2) {
      if (doc.id.toLowerCase() === rawQuery || doc.name.toLowerCase() === rawQuery) {
        score += 14;
        matchedTerms.push(rawQuery);
      } else if (doc.id.toLowerCase().includes(rawQuery) || doc.name.toLowerCase().includes(rawQuery)) {
        score += 7;
        matchedTerms.push(rawQuery);
      } else if (CJK_RE.test(rawQuery) && doc.rawText.includes(rawQuery)) {
        score += 5;
        matchedTerms.push(rawQuery);
      }
    }

    for (const [term, qWeight] of queryTerms.entries()) {
      const termDf = df.get(term) || 0;
      const idf = Math.log(1 + (N - termDf + 0.5) / (termDf + 0.5)) + 0.5;
      let fieldHit = 0;

      if (doc.titleTokens.has(term)) fieldHit += 3.2;
      if (doc.tagTokens.has(term)) fieldHit += 2.2;
      if (doc.bodyTokens.has(term)) fieldHit += 1.2;

      if (fieldHit > 0) {
        score += fieldHit * idf * qWeight;
        if (!matchedTerms.includes(term)) matchedTerms.push(term);
      }
    }

    const docKey = `${doc.itemType}:${doc.id}`;
    const semCos = subwordScores.get(docKey) || 0;
    if (score <= 0 && semCos < 0.16) continue;
    if (score <= 0 && semCos >= 0.16) {
      matchedTerms.push(`~semantic(${Math.round(semCos * 100)}%)`);
    }

    // Workspace preferred room gentle boost
    if (options.preferredRoom && doc.room === options.preferredRoom) {
      score = score > 0 ? score * 1.18 : score;
    }

    // Neural usage-memory boost (rewards frequently successful pathways)
    if (usage && score > 0) {
      const key = `${doc.itemType === "mcp_tool" ? "mcp" : doc.itemType}:${doc.serverId || doc.id}`;
      const hits = usage.itemCounts[key] || 0;
      if (hits > 0) {
        score *= 1 + Math.min(0.35, Math.log10(1 + hits) * 0.15);
      }
      const queryMem = usage.queryHits[rawQuery]?.[key] || 0;
      if (queryMem > 0) {
        score += Math.min(4, queryMem * 1.2);
      }
    }

    bm25Scores.set(docKey, { doc, score, matchedTerms });
  }

  // 2. Reciprocal Rank Fusion (RRF) blending BM25 lexical + Subword sparse semantic cosine
  const bm25Ranked = Array.from(bm25Scores.entries())
    .filter(([, v]) => v.score > 0)
    .sort((a, b) => b[1].score - a[1].score)
    .map(([k]) => k);
  const subwordRanked = Array.from(subwordScores.entries())
    .filter(([k]) => bm25Scores.has(k))
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
  const rrfMap = fuseReciprocalRanks(
    [
      { ids: bm25Ranked, weight: 1.0 },
      { ids: subwordRanked, weight: 0.45 }
    ],
    60
  );

  const results: SearchHit[] = [];
  for (const [docKey, entry] of bm25Scores.entries()) {
    const semCos = subwordScores.get(docKey) || 0;
    const rrfBonus = (rrfMap.get(docKey) || 0) * 140;
    // Preserve BM25 score magnitude (so reflex thresholds remain calibrated) while rewarding RRF + subword consensus
    let finalScore = entry.score > 0 ? entry.score + rrfBonus + semCos * 4.5 : semCos * 14 + rrfBonus;
    if (options.preferredRoom && entry.doc.room === options.preferredRoom && entry.score <= 0) {
      finalScore *= 1.15;
    }

    results.push({
      itemType: entry.doc.itemType,
      id: entry.doc.id,
      name: entry.doc.name,
      room: entry.doc.room,
      description: entry.doc.description,
      score: Number(finalScore.toFixed(2)),
      pinned: entry.doc.pinned,
      serverId: entry.doc.serverId,
      matchedTerms: entry.matchedTerms.slice(0, 6)
    });
  }

  results.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return results.slice(0, limit);
}
