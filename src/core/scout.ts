import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { classifyCapability, discoverAutoCombos } from "./classifier.js";
import { generateDefaultJourneys } from "./loci.js";
import { getPalacePaths } from "./paths.js";
import { searchPalace, tokenizeBilingual } from "./search.js";
import { parseSkillDirectory } from "./skill-parser.js";
import { loadPalaceState, savePalaceState } from "./store.js";
import type { PalaceState, SearchHit, SkillRecord } from "./types.js";

const execFileAsync = promisify(execFile);

export interface ScoutCandidate {
  kind: "mcp" | "skill";
  fullName: string;
  name: string;
  stars: number;
  description: string;
  url: string;
  topics: string[];
  updatedAt: string;
  suggestedRoom: string;
  alreadyInPalace: boolean;
  installHint: string;
}

export interface ScoutReport {
  query: string;
  searchKeywords: string;
  localMatches: SearchHit[];
  githubCandidates: ScoutCandidate[];
  evolutionAdvice: string;
  warning?: string;
}

const CJK_TO_EN_HINTS: Array<[RegExp, string]> = [
  [/博途|西门子|s7/i, "siemens plc"],
  [/三菱|fx5u|fx3u/i, "mitsubishi plc"],
  [/触摸屏|昆仑通态|组态/i, "hmi scada"],
  [/电气|原理图|强电|空开/i, "electrical cad"],
  [/股票|a股|基金|量化|财报/i, "stock finance"],
  [/视频|剪辑|字幕|口播/i, "video remotion"],
  [/小程序|微信/i, "wechat miniprogram"],
  [/飞书/i, "feishu"],
  [/钉钉/i, "dingtalk"],
  [/数据库|数仓/i, "postgres sql"],
  [/逆向|反编译|漏洞|安全/i, "reverse security"],
  [/浏览器|爬虫/i, "playwright browser"],
  [/表格|excel/i, "excel"],
  [/文档|pdf|docx/i, "pdf docx"],
  [/画图|图表|架构图/i, "mermaid diagram"],
  [/3d|建模|blender/i, "blender"]
];

export function buildGitHubQueryTerms(rawQuery: string): string {
  // Prefer the most specific domain hint (max 2 keywords so GitHub AND search stays high-recall)
  for (const [re, en] of CJK_TO_EN_HINTS) {
    if (re.test(rawQuery)) {
      const asciiExtra = (rawQuery.toLowerCase().match(/[a-z0-9][a-z0-9_-]{2,20}/g) || []).filter(
        (w) => !["skill", "skills", "mcp", "github", "plugin"].includes(w) && !en.includes(w)
      );
      return asciiExtra.length > 0 ? `${en} ${asciiExtra[0]}` : en;
    }
  }
  const asciiWords = (rawQuery.toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,24}/g) || []).filter(
    (w) => !["skill", "skills", "mcp", "github", "plugin", "best", "find", "search"].includes(w)
  );
  if (asciiWords.length > 0) return asciiWords.slice(0, 2).join(" ");

  const tokens = tokenizeBilingual(rawQuery).filter((t) => t.length >= 2);
  return tokens.slice(0, 2).join(" ") || rawQuery.trim();
}

interface GitHubRepoItem {
  full_name?: string;
  name?: string;
  stargazers_count?: number;
  description?: string | null;
  html_url?: string;
  topics?: string[];
  updated_at?: string;
}

async function fetchGitHubRepos(q: string, perPage = 6): Promise<{
  items: GitHubRepoItem[];
  warning?: string;
}> {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${perPage}`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "SkillPalace-Scout/1.1"
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) {
      return {
        items: [],
        warning: `GitHub API returned HTTP ${res.status}${res.status === 403 ? " (rate-limited; set GITHUB_TOKEN for higher limits)" : ""}`
      };
    }
    const data = (await res.json()) as { items?: GitHubRepoItem[] };
    return { items: Array.isArray(data.items) ? data.items : [] };
  } catch (err) {
    return {
      items: [],
      warning: `GitHub search request failed: ${err instanceof Error ? err.message : String(err)}`
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Live GitHub open-source scout: discovers top-starred MCP servers & Agent Skills
 * and compares them against the user's local Memory Palace to recommend evolutions.
 */
export async function scoutGitHubCapabilities(
  query: string,
  state: PalaceState,
  options: { kind?: "all" | "mcp" | "skill"; limit?: number } = {}
): Promise<ScoutReport> {
  const kind = options.kind || "all";
  const limit = Math.max(2, Math.min(options.limit || 8, 16));
  const searchKeywords = buildGitHubQueryTerms(query);
  const localMatches = searchPalace(state, query, { limit: 5 });

  const promises: Array<Promise<{ kind: "mcp" | "skill"; items: GitHubRepoItem[]; warning?: string }>> = [];
  if (kind === "all" || kind === "mcp") {
    promises.push(
      fetchGitHubRepos(`${searchKeywords} mcp`, Math.ceil(limit / 2) + 2)
        .then((r) => ({ kind: "mcp" as const, ...r }))
    );
  }
  if (kind === "all" || kind === "skill") {
    promises.push(
      fetchGitHubRepos(`${searchKeywords} skill`, Math.ceil(limit / 2) + 2)
        .then((r) => ({ kind: "skill" as const, ...r }))
    );
  }

  const results = await Promise.all(promises);
  const warnings = results.map((r) => r.warning).filter(Boolean) as string[];

  const localNames = new Set(
    [...Object.keys(state.skills), ...Object.keys(state.mcpServers)].map((x) => x.toLowerCase())
  );

  const seenRepos = new Set<string>();
  const candidates: ScoutCandidate[] = [];

  for (const bucket of results) {
    for (const item of bucket.items) {
      const fullName = item.full_name || "";
      const name = item.name || "";
      if (!fullName || seenRepos.has(fullName.toLowerCase())) continue;
      seenRepos.add(fullName.toLowerCase());

      const desc = item.description || "";
      const topics = Array.isArray(item.topics) ? item.topics : [];
      const cls = classifyCapability(
        {
          id: name,
          name,
          description: desc,
          extraText: topics.join(" "),
          kind: bucket.kind
        },
        state.rooms
      );
      const alreadyInPalace = localNames.has(name.toLowerCase());

      candidates.push({
        kind: bucket.kind,
        fullName,
        name,
        stars: item.stargazers_count || 0,
        description: desc,
        url: item.html_url || `https://github.com/${fullName}`,
        topics: topics.slice(0, 6),
        updatedAt: item.updated_at || "",
        suggestedRoom: cls.room,
        alreadyInPalace,
        installHint:
          bucket.kind === "skill"
            ? `palace evolve ${fullName}`
            : `Review README at https://github.com/${fullName} then register in your client or palace.json`
      });
    }
  }

  candidates.sort((a, b) => b.stars - a.stars);
  const trimmed = candidates.slice(0, limit);

  const topLocalScore = localMatches[0]?.score || 0;
  let evolutionAdvice: string;
  if (trimmed.length === 0) {
    evolutionAdvice =
      warnings.length > 0
        ? `GitHub 检索受限（${warnings[0]}），建议优先使用本地宫殿匹配项。`
        : "GitHub 暂未发现高星现成插件/Skill，建议使用本地能力或按需求自研并收入宫殿。";
  } else if (topLocalScore < 12) {
    evolutionAdvice = `🆕 本地记忆宫殿在该领域较薄弱（最高分 ${topLocalScore}），建议评估引入 GitHub 高星方案「${trimmed[0].fullName}」(★${trimmed[0].stars}) 扩充「${trimmed[0].suggestedRoom}」殿堂！`;
  } else {
    evolutionAdvice = `✅ 本地宫殿已有成熟方案「${localMatches[0].id}」(score ${topLocalScore})；同时发现 GitHub 高星参考「${trimmed[0].fullName}」(★${trimmed[0].stars})，可按需吸收升级。`;
  }

  return {
    query,
    searchKeywords,
    localMatches,
    githubCandidates: trimmed,
    evolutionAdvice,
    ...(warnings.length > 0 ? { warning: warnings.join("; ") } : {})
  };
}

/**
 * Recursively find all directories containing a SKILL.md inside a cloned repo (max depth 4).
 */
async function findSkillDirsInTree(rootDir: string, depth = 0): Promise<string[]> {
  if (depth > 4) return [];
  const found: string[] = [];
  if (existsSync(join(rootDir, "SKILL.md"))) {
    found.push(rootDir);
  }
  const entries = await readdir(rootDir, { withFileTypes: true }).catch(() => []);
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith(".") || ent.name === "node_modules") continue;
    const sub = await findSkillDirsInTree(join(rootDir, ent.name), depth + 1);
    found.push(...sub);
  }
  return found;
}

/**
 * Self-Evolution installer: shallow-clones a GitHub repo, discovers all SKILL.md folders inside,
 * auto-classifies each into the right Memory Palace room, and imports them directly into the Vault.
 */
export async function evolveFromGitHubRepo(
  repoInput: string,
  options: { room?: string } = {}
): Promise<{
  repo: string;
  importedSkills: Array<{ id: string; room: string; vaultPath: string }>;
}> {
  const clean = repoInput
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");

  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(clean)) {
    throw new Error(`Invalid GitHub repository spec "${repoInput}". Expected "owner/repo" or GitHub URL.`);
  }

  const cloneUrl = `https://github.com/${clean}.git`;
  const tmpRoot = await mkdtemp(join(tmpdir(), "skill-palace-evolve-"));
  const cloneDir = join(tmpRoot, "repo");

  try {
    await execFileAsync("git", ["clone", "--depth", "1", cloneUrl, cloneDir], {
      timeout: 45_000,
      windowsHide: true
    });

    const skillDirs = await findSkillDirsInTree(cloneDir);
    if (skillDirs.length === 0) {
      throw new Error(
        `No SKILL.md found in repository "${clean}". If this is an MCP server repo, install it via npm/uvx and run \`palace scan\`.`
      );
    }

    const state = await loadPalaceState();
    const paths = getPalacePaths();
    const importedSkills: Array<{ id: string; room: string; vaultPath: string }> = [];

    for (const dir of skillDirs) {
      const parsed = await parseSkillDirectory(dir);
      if (!parsed) continue;
      const id = dir === cloneDir ? clean.split("/")[1] : basename(dir);
      const cls = classifyCapability(
        {
          id,
          name: parsed.name,
          description: parsed.description,
          extraText: `${clean} ${parsed.sections.join(" ")}`,
          kind: "skill"
        },
        state.rooms
      );
      const room = options.room || cls.room;
      const vaultPath = join(paths.vaultSkillsDir, room, id);
      await mkdir(dirname(vaultPath), { recursive: true });
      await cp(dir, vaultPath, { recursive: true, force: true });

      const rec: SkillRecord = {
        id,
        name: parsed.name,
        description: parsed.description,
        room,
        tags: Array.from(new Set([...cls.tags, "github-evolved"])),
        sourceClients: [],
        originalPaths: [],
        activePath: vaultPath,
        vaultPath,
        pinned: false,
        isSystemBase: false,
        vaulted: true,
        hash: parsed.hash,
        metadataTokens: parsed.metadataTokens,
        fullTokens: parsed.fullTokens,
        hasScripts: parsed.hasScripts,
        hasReferences: parsed.hasReferences,
        sections: parsed.sections,
        updatedAt: new Date().toISOString()
      };
      state.skills[id] = rec;
      importedSkills.push({ id, room, vaultPath });
    }

    state.combos = discoverAutoCombos(state.skills, state.mcpServers, state.combos);
    state.journeys = generateDefaultJourneys(state.skills, state.mcpServers, state.journeys);
    await savePalaceState(state);

    return { repo: clean, importedSkills };
  } finally {
    await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}
