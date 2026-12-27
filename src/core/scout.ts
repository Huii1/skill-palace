import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { classifyCapability, discoverAutoCombos } from "./classifier.js";
import { generateDefaultJourneys } from "./loci.js";
import { getPalacePaths } from "./paths.js";
import { searchPalace, tokenizeBilingual } from "./search.js";
import { parseSkillDirectory } from "./skill-parser.js";
import { loadPalaceState, savePalaceState } from "./store.js";
import type { McpServerRecord, McpTransportStdio, PalaceState, SearchHit, SkillRecord } from "./types.js";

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
  authMode: "env-token" | "gh-cli" | "anonymous";
  cached?: boolean;
  localMatches: SearchHit[];
  githubCandidates: ScoutCandidate[];
  evolutionAdvice: string;
  warning?: string;
}

export interface ParsedMcpLaunch {
  id: string;
  command: string;
  args: string[];
  envKeys: string[];
  source: "mcp-json-block" | "npx-readme" | "uvx-readme" | "package-json";
}

export interface EvolveResult {
  repo: string;
  mode: "skill" | "mcp" | "both";
  importedSkills: Array<{ id: string; room: string; vaultPath: string }>;
  registeredMcp?: {
    id: string;
    room: string;
    command: string;
    args: string[];
    envKeys: string[];
    source: string;
  };
}

// Process-level cached GitHub token & short-TTL scout response cache
let cachedGhToken: { resolved: boolean; token: string | null; authMode: "env-token" | "gh-cli" | "anonymous" } = {
  resolved: false,
  token: null,
  authMode: "anonymous"
};

const SCOUT_CACHE = new Map<string, { expiresAt: number; items: GitHubRepoItem[]; warning?: string }>();
const SCOUT_CACHE_TTL_MS = 10 * 60 * 1000;

export async function resolveGitHubAuth(): Promise<{
  token: string | null;
  authMode: "env-token" | "gh-cli" | "anonymous";
}> {
  const envTok = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim();
  if (envTok) {
    return { token: envTok, authMode: "env-token" };
  }
  if (cachedGhToken.resolved) {
    return { token: cachedGhToken.token, authMode: cachedGhToken.authMode };
  }
  try {
    const { stdout } = await execFileAsync("gh", ["auth", "token"], {
      timeout: 2500,
      windowsHide: true
    });
    const tok = stdout.trim();
    if (tok && tok.length >= 10) {
      cachedGhToken = { resolved: true, token: tok, authMode: "gh-cli" };
      return { token: tok, authMode: "gh-cli" };
    }
  } catch {
    // gh CLI not installed or not signed in — gracefully fall back to anonymous
  }
  cachedGhToken = { resolved: true, token: null, authMode: "anonymous" };
  return { token: null, authMode: "anonymous" };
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
  [/3d|建模|blender/i, "blender"],
  [/语音|配音|音色|克隆|tts/i, "tts voice clone"]
];

export function buildGitHubQueryTerms(rawQuery: string): string {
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

async function fetchGitHubRepos(
  q: string,
  perPage = 6,
  token: string | null = null
): Promise<{
  items: GitHubRepoItem[];
  warning?: string;
  cached?: boolean;
}> {
  const cacheKey = `${q}::${perPage}::${token ? "auth" : "anon"}`;
  const hit = SCOUT_CACHE.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { items: hit.items, warning: hit.warning, cached: true };
  }

  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${perPage}`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "SkillPalace-Scout/1.2"
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) {
      const hint =
        res.status === 403
          ? " (GitHub 匿名限流：建议运行 `gh auth login` 或配置 GITHUB_TOKEN 即可提升至 5000次/时)"
          : "";
      return {
        items: [],
        warning: `GitHub API returned HTTP ${res.status}${hint}`
      };
    }
    const data = (await res.json()) as { items?: GitHubRepoItem[] };
    const items = Array.isArray(data.items) ? data.items : [];
    SCOUT_CACHE.set(cacheKey, { expiresAt: Date.now() + SCOUT_CACHE_TTL_MS, items });
    return { items };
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
 * using authenticated `gh` / GITHUB_TOKEN when available, and compares against the local Palace.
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
  const auth = await resolveGitHubAuth();

  const promises: Array<
    Promise<{ kind: "mcp" | "skill"; items: GitHubRepoItem[]; warning?: string; cached?: boolean }>
  > = [];
  if (kind === "all" || kind === "mcp") {
    promises.push(
      fetchGitHubRepos(`${searchKeywords} mcp`, Math.ceil(limit / 2) + 2, auth.token).then((r) => ({
        kind: "mcp" as const,
        ...r
      }))
    );
  }
  if (kind === "all" || kind === "skill") {
    promises.push(
      fetchGitHubRepos(`${searchKeywords} skill`, Math.ceil(limit / 2) + 2, auth.token).then((r) => ({
        kind: "skill" as const,
        ...r
      }))
    );
  }

  const results = await Promise.all(promises);
  const warnings = results.map((r) => r.warning).filter(Boolean) as string[];
  const allCached = results.length > 0 && results.every((r) => r.cached === true);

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
            : `palace evolve ${fullName} --as-mcp`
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
    authMode: auth.authMode,
    ...(allCached ? { cached: true } : {}),
    localMatches,
    githubCandidates: trimmed,
    evolutionAdvice,
    ...(warnings.length > 0 ? { warning: warnings.join("; ") } : {})
  };
}

/**
 * Parse a repository's README.md and/or package.json to extract a clean stdio MCP launch command
 * (`npx -y ...`, `uvx ...`, or JSON `mcpServers` snippet). Zero arbitrary code execution!
 */
export function extractMcpLaunchFromRepoContent(
  repoName: string,
  readmeText: string,
  packageJsonText?: string
): ParsedMcpLaunch | null {
  const safeId = repoName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  // 1. Try extracting from a JSON `mcpServers` code block in README
  const jsonBlocks = readmeText.match(/```(?:json|jsonc)?\s*\r?\n([\s\S]*?)```/gi) || [];
  for (const block of jsonBlocks) {
    const inner = block.replace(/^```(?:json|jsonc)?\s*\r?\n/i, "").replace(/```$/, "").trim();
    if (!inner.includes("command")) continue;
    // Strip single-line comments gently for jsonc blocks
    const cleaned = inner.replace(/^\s*\/\/.*$/gm, "").replace(/,\s*([}\]])/g, "$1");
    try {
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      const serversObj =
        (parsed.mcpServers && typeof parsed.mcpServers === "object"
          ? (parsed.mcpServers as Record<string, unknown>)
          : parsed.servers && typeof parsed.servers === "object"
            ? (parsed.servers as Record<string, unknown>)
            : null);
      if (serversObj) {
        for (const [k, v] of Object.entries(serversObj)) {
          if (!v || typeof v !== "object") continue;
          const entry = v as Record<string, unknown>;
          if (typeof entry.command === "string" && entry.command.trim()) {
            const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
            const envKeys =
              entry.env && typeof entry.env === "object"
                ? Object.keys(entry.env as Record<string, unknown>)
                : [];
            return {
              id: k.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || safeId,
              command: entry.command.trim(),
              args,
              envKeys,
              source: "mcp-json-block"
            };
          }
        }
      }
    } catch {
      // Ignore unparseable JSON examples
    }
  }

  // 2. Try extracting `npx -y <pkg>` or `npx <@scope/pkg>` from README
  const npxMatch = readmeText.match(/\bnpx\s+(?:-y\s+)?((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+(?:@[a-z0-9._-]+)?)/i);
  if (npxMatch && npxMatch[1]) {
    const pkg = npxMatch[1];
    return {
      id: safeId,
      command: "npx",
      args: ["-y", pkg],
      envKeys: [],
      source: "npx-readme"
    };
  }

  // 3. Try extracting `uvx <pkg>` from README
  const uvxMatch = readmeText.match(/\buvx\s+([a-z0-9._-]+(?:\s+--[a-z0-9._-]+)?)/i);
  if (uvxMatch && uvxMatch[1]) {
    const parts = uvxMatch[1].trim().split(/\s+/);
    return {
      id: safeId,
      command: "uvx",
      args: parts,
      envKeys: [],
      source: "uvx-readme"
    };
  }

  // 4. Fallback: package.json with a `bin` field
  if (packageJsonText) {
    try {
      const pkg = JSON.parse(packageJsonText) as { name?: string; bin?: unknown };
      if (pkg.name && pkg.bin) {
        return {
          id: safeId,
          command: "npx",
          args: ["-y", pkg.name],
          envKeys: [],
          source: "package-json"
        };
      }
    } catch {
      // ignore
    }
  }

  return null;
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
 * Self-Evolution installer (v1.2 Dual-Mode):
 * - Discovers all SKILL.md folders inside a GitHub repo and vaults them into the right room;
 * - AND/OR extracts an MCP server's stdio launch command from README/package.json and registers it
 *   directly into SkillPalace's dormant lazy-load MCP cabinet (0 startup tokens!).
 */
export async function evolveFromGitHubRepo(
  repoInput: string,
  options: { room?: string; mode?: "auto" | "skill" | "mcp" } = {}
): Promise<EvolveResult> {
  const clean = repoInput
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");

  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(clean)) {
    throw new Error(`Invalid GitHub repository spec "${repoInput}". Expected "owner/repo" or GitHub URL.`);
  }

  const repoShortName = clean.split("/")[1];
  const reqMode = options.mode || "auto";
  const cloneUrl = `https://github.com/${clean}.git`;
  const tmpRoot = await mkdtemp(join(tmpdir(), "skill-palace-evolve-"));
  const cloneDir = join(tmpRoot, "repo");

  try {
    await execFileAsync("git", ["clone", "--depth", "1", cloneUrl, cloneDir], {
      timeout: 45_000,
      windowsHide: true
    });

    const state = await loadPalaceState();
    const paths = getPalacePaths();
    const importedSkills: Array<{ id: string; room: string; vaultPath: string }> = [];

    const skillDirs = reqMode === "mcp" ? [] : await findSkillDirsInTree(cloneDir);

    if (skillDirs.length > 0) {
      for (const dir of skillDirs) {
        const parsed = await parseSkillDirectory(dir);
        if (!parsed) continue;
        const id = dir === cloneDir ? repoShortName : basename(dir);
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
    }

    let registeredMcp: EvolveResult["registeredMcp"];
    if (reqMode === "mcp" || (reqMode === "auto" && importedSkills.length === 0)) {
      const readmeCandidates = ["README.md", "readme.md", "README.MD"];
      let readmeText = "";
      for (const f of readmeCandidates) {
        const p = join(cloneDir, f);
        if (existsSync(p)) {
          readmeText = await readFile(p, "utf8");
          break;
        }
      }
      const pkgPath = join(cloneDir, "package.json");
      const pkgText = existsSync(pkgPath) ? await readFile(pkgPath, "utf8") : undefined;

      const parsedMcp = extractMcpLaunchFromRepoContent(repoShortName, readmeText, pkgText);
      if (parsedMcp) {
        const cls = classifyCapability(
          {
            id: parsedMcp.id,
            name: parsedMcp.id,
            description: `MCP Server evolved from github.com/${clean}`,
            extraText: `${clean} ${readmeText.slice(0, 600)}`,
            kind: "mcp"
          },
          state.rooms
        );
        const room = options.room || cls.room;
        const transport: McpTransportStdio = {
          type: "stdio",
          command: parsedMcp.command,
          args: parsedMcp.args
        };
        const mcpRec: McpServerRecord = {
          id: parsedMcp.id,
          name: parsedMcp.id,
          description: `GitHub evolved MCP (${clean}): ${parsedMcp.command} ${parsedMcp.args.join(" ")}`,
          room,
          tags: Array.from(new Set([...cls.tags, "github-evolved"])),
          transport,
          sourceClients: [],
          originalIdsByClient: {},
          pinned: false,
          isSystemBase: false,
          tools: [],
          estimatedSchemaTokens: 2500,
          updatedAt: new Date().toISOString()
        };
        state.mcpServers[parsedMcp.id] = mcpRec;
        registeredMcp = {
          id: parsedMcp.id,
          room,
          command: parsedMcp.command,
          args: parsedMcp.args,
          envKeys: parsedMcp.envKeys,
          source: parsedMcp.source
        };
      }
    }

    if (importedSkills.length === 0 && !registeredMcp) {
      throw new Error(
        `No SKILL.md or standard npx/uvx MCP launch config detected in "${clean}". Please inspect https://github.com/${clean} manually.`
      );
    }

    state.combos = discoverAutoCombos(state.skills, state.mcpServers, state.combos);
    state.journeys = generateDefaultJourneys(state.skills, state.mcpServers, state.journeys);
    await savePalaceState(state);

    const finalMode: EvolveResult["mode"] =
      importedSkills.length > 0 && registeredMcp
        ? "both"
        : registeredMcp
          ? "mcp"
          : "skill";

    return { repo: clean, mode: finalMode, importedSkills, registeredMcp };
  } finally {
    await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}
