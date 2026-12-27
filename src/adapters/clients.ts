import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parse as parseToml } from "smol-toml";
import YAML from "yaml";
import { getUserHome } from "../core/paths.js";
import type { ClientId, McpTransportConfig } from "../core/types.js";
import {
  injectRuleBlock,
  type ClientAdapter,
  type ClientApplyOptions,
  type ClientApplyPreview,
  type DiscoveredMcp,
  type DiscoveredSkill
} from "./types.js";

const PALACE_SERVER_KEY = "skill-palace";
const DSH_PALACE_PLUGIN_ID = "skill-palace-mcp";

function isPalaceSelfId(id: string): boolean {
  return /^(skill[-_]?palace(-mcp)?|memory[-_]?palace)$/i.test(id.trim());
}

async function scanSkillDirectories(
  client: ClientId,
  dirs: string[]
): Promise<DiscoveredSkill[]> {
  const found: DiscoveredSkill[] = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const ent of entries) {
      if (ent.name.startsWith(".")) continue;
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
      const skillDir = join(dir, ent.name);
      if (ent.isSymbolicLink()) {
        const st = await stat(skillDir).catch(() => null);
        if (!st || !st.isDirectory()) continue;
      }
      if (existsSync(join(skillDir, "SKILL.md"))) {
        found.push({
          id: ent.name,
          client,
          dirPath: skillDir
        });
      }
    }
  }
  return found;
}

/**
 * Unwrap DSH AGY sanitize wrapper (`DSH_AGY_MCP_TARGET`) when present so the
 * downstream MCP server can be launched cleanly by SkillPalace on any client.
 */
function parseJsonMcpTransport(entry: Record<string, unknown>): McpTransportConfig | null {
  const envObj =
    entry.env && typeof entry.env === "object" ? (entry.env as Record<string, string>) : undefined;

  if (envObj && typeof envObj.DSH_AGY_MCP_TARGET === "string") {
    try {
      const inner = JSON.parse(envObj.DSH_AGY_MCP_TARGET) as Record<string, unknown>;
      if (typeof inner.command === "string") {
        return {
          type: "stdio",
          command: inner.command,
          args: Array.isArray(inner.args) ? inner.args.map(String) : [],
          env:
            inner.env && typeof inner.env === "object"
              ? (inner.env as Record<string, string>)
              : undefined,
          cwd: typeof inner.cwd === "string" ? inner.cwd : undefined
        };
      }
    } catch {
      // fall through to direct entry parsing
    }
  }

  if (typeof entry.url === "string" && entry.url.trim()) {
    const t = entry.type === "streamable-http" || entry.type === "http" ? "streamable-http" : "sse";
    return {
      type: t,
      url: entry.url.trim(),
      headers:
        entry.headers && typeof entry.headers === "object"
          ? (entry.headers as Record<string, string>)
          : undefined
    };
  }

  if (typeof entry.command === "string" && entry.command.trim()) {
    return {
      type: "stdio",
      command: entry.command.trim(),
      args: Array.isArray(entry.args) ? entry.args.map(String) : [],
      env: envObj,
      cwd: typeof entry.cwd === "string" ? entry.cwd : undefined
    };
  }

  return null;
}

function createJsonMcpAdapter(spec: {
  id: ClientId;
  displayName: string;
  detectPaths: () => string[];
  mcpConfigPath: () => string;
  ruleFilePath: () => string;
  skillDirs: () => string[];
  mcpRootKey?: string;
}): ClientAdapter {
  const rootKey = spec.mcpRootKey || "mcpServers";

  return {
    id: spec.id,
    displayName: spec.displayName,
    isInstalled(): boolean {
      return spec.detectPaths().some((p) => existsSync(p));
    },
    getMcpConfigPath(): string {
      return spec.mcpConfigPath();
    },
    getRuleFilePath(): string {
      return spec.ruleFilePath();
    },
    getSkillDirs(): string[] {
      return spec.skillDirs();
    },
    async scanSkills(): Promise<DiscoveredSkill[]> {
      return scanSkillDirectories(spec.id, spec.skillDirs());
    },
    async scanMcps(): Promise<DiscoveredMcp[]> {
      const cfgPath = spec.mcpConfigPath();
      if (!existsSync(cfgPath)) return [];
      try {
        const raw = JSON.parse(await readFile(cfgPath, "utf8")) as Record<string, unknown>;
        const servers = raw[rootKey];
        if (!servers || typeof servers !== "object") return [];
        const out: DiscoveredMcp[] = [];
        for (const [key, val] of Object.entries(servers as Record<string, unknown>)) {
          if (isPalaceSelfId(key) || !val || typeof val !== "object") continue;
          const entry = val as Record<string, unknown>;
          const transport = parseJsonMcpTransport(entry);
          if (!transport) continue;
          out.push({
            id: key,
            originalId: key,
            client: spec.id,
            transport,
            disabled: entry.disabled === true
          });
        }
        return out;
      } catch {
        return [];
      }
    },
    async applyMcpAndRule(options: ClientApplyOptions): Promise<ClientApplyPreview> {
      const cfgPath = spec.mcpConfigPath();
      const rulePath = spec.ruleFilePath();
      const detected = this.isInstalled();
      const preview: ClientApplyPreview = {
        client: spec.id,
        detected,
        mcpConfigPath: cfgPath,
        ruleFilePath: rulePath,
        skillDirs: spec.skillDirs(),
        mcpsAdded: [],
        mcpsPruned: [],
        mcpsKeptPinned: [],
        ruleUpdated: false
      };

      if (!detected) return preview;

      let raw: Record<string, unknown> = {};
      if (existsSync(cfgPath)) {
        try {
          raw = JSON.parse(await readFile(cfgPath, "utf8")) as Record<string, unknown>;
        } catch {
          raw = {};
        }
      }

      const servers =
        raw[rootKey] && typeof raw[rootKey] === "object"
          ? { ...(raw[rootKey] as Record<string, unknown>) }
          : {};

      if (options.pruneNonPinnedMcps) {
        for (const key of Object.keys(servers)) {
          if (isPalaceSelfId(key)) continue;
          if (options.pinnedMcpIds.has(key)) {
            preview.mcpsKeptPinned.push(key);
          } else {
            delete servers[key];
            preview.mcpsPruned.push(key);
          }
        }
      } else {
        for (const key of Object.keys(servers)) {
          if (!isPalaceSelfId(key)) preview.mcpsKeptPinned.push(key);
        }
      }

      if (!servers[PALACE_SERVER_KEY]) {
        preview.mcpsAdded.push(PALACE_SERVER_KEY);
      }
      servers[PALACE_SERVER_KEY] = {
        command: options.launchSpec.command,
        args: options.launchSpec.args,
        ...(options.launchSpec.env ? { env: options.launchSpec.env } : {}),
        type: "stdio",
        disabled: false
      };

      raw[rootKey] = servers;
      if (!options.dryRun) {
        await mkdir(dirname(cfgPath), { recursive: true });
        await writeFile(cfgPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
      }

      preview.ruleUpdated = await injectRuleBlock(rulePath, options.ruleMarkdown, options.dryRun);
      return preview;
    }
  };
}

/**
 * Safely strip or update `[mcp_servers.<key>]` blocks in a TOML file while
 * preserving all unrelated settings and comments.
 */
function editCodexTomlMcpSections(
  rawToml: string,
  opts: {
    pruneNonPinned: boolean;
    pinnedIds: Set<string>;
    palaceBlock: string;
  }
): {
  nextToml: string;
  added: string[];
  pruned: string[];
  kept: string[];
} {
  const lines = rawToml.replace(/\r\n/g, "\n").split("\n");
  const outLines: string[] = [];
  const pruned = new Set<string>();
  const kept = new Set<string>();
  let hadPalace = false;

  let currentSectionServer: string | null = null;
  let skipping = false;

  for (const line of lines) {
    const headerMatch = line.match(/^\s*\[([^\]]+)\]\s*(#.*)?$/);
    if (headerMatch) {
      const section = headerMatch[1].trim();
      const mcpMatch = section.match(/^mcp_servers\.([^.\s]+)(?:\..+)?$/);
      if (mcpMatch) {
        const serverKey = mcpMatch[1].replace(/^["']|["']$/g, "");
        currentSectionServer = serverKey;
        if (isPalaceSelfId(serverKey)) {
          hadPalace = true;
          skipping = true;
          continue;
        }
        if (opts.pruneNonPinned && !opts.pinnedIds.has(serverKey)) {
          pruned.add(serverKey);
          skipping = true;
          continue;
        }
        kept.add(serverKey);
        skipping = false;
      } else {
        currentSectionServer = null;
        skipping = false;
      }
    }

    if (!skipping) {
      outLines.push(line);
    }
  }

  // Collapse trailing empty lines and append fresh SkillPalace block
  while (outLines.length > 0 && outLines[outLines.length - 1].trim() === "") {
    outLines.pop();
  }
  outLines.push("", opts.palaceBlock, "");

  return {
    nextToml: outLines.join("\n"),
    added: hadPalace ? [] : [PALACE_SERVER_KEY],
    pruned: Array.from(pruned),
    kept: Array.from(kept)
  };
}

function escapeTomlString(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildCodexPalaceTomlBlock(launchSpec: ClientApplyOptions["launchSpec"]): string {
  const argsToml = launchSpec.args.map((a) => `"${escapeTomlString(a)}"`).join(", ");
  const lines = [
    `[mcp_servers."${PALACE_SERVER_KEY}"]`,
    `command = "${escapeTomlString(launchSpec.command)}"`,
    `args = [${argsToml}]`
  ];
  if (launchSpec.env && Object.keys(launchSpec.env).length > 0) {
    lines.push(`[mcp_servers."${PALACE_SERVER_KEY}".env]`);
    for (const [k, v] of Object.entries(launchSpec.env)) {
      lines.push(`${k} = "${escapeTomlString(v)}"`);
    }
  }
  return lines.join("\n");
}

function createCodexAdapter(): ClientAdapter {
  const dir = () => join(getUserHome(), ".codex");
  const cfgPath = () => join(dir(), "config.toml");
  const rulePath = () => join(dir(), "AGENTS.md");
  const skillsDir = () => join(dir(), "skills");

  return {
    id: "codex",
    displayName: "Codex CLI",
    isInstalled(): boolean {
      return existsSync(dir()) || existsSync(cfgPath());
    },
    getMcpConfigPath: cfgPath,
    getRuleFilePath: rulePath,
    getSkillDirs: () => [skillsDir()],
    async scanSkills(): Promise<DiscoveredSkill[]> {
      return scanSkillDirectories("codex", [skillsDir()]);
    },
    async scanMcps(): Promise<DiscoveredMcp[]> {
      const p = cfgPath();
      if (!existsSync(p)) return [];
      try {
        const parsed = parseToml(await readFile(p, "utf8")) as Record<string, unknown>;
        const servers = parsed.mcp_servers;
        if (!servers || typeof servers !== "object") return [];
        const out: DiscoveredMcp[] = [];
        for (const [key, val] of Object.entries(servers as Record<string, unknown>)) {
          if (isPalaceSelfId(key) || !val || typeof val !== "object") continue;
          const entry = val as Record<string, unknown>;
          const transport = parseJsonMcpTransport(entry);
          if (!transport) continue;
          out.push({
            id: key,
            originalId: key,
            client: "codex",
            transport,
            disabled: entry.enabled === false || entry.disabled === true
          });
        }
        return out;
      } catch {
        return [];
      }
    },
    async applyMcpAndRule(options: ClientApplyOptions): Promise<ClientApplyPreview> {
      const p = cfgPath();
      const rp = rulePath();
      const detected = this.isInstalled();
      const preview: ClientApplyPreview = {
        client: "codex",
        detected,
        mcpConfigPath: p,
        ruleFilePath: rp,
        skillDirs: [skillsDir()],
        mcpsAdded: [],
        mcpsPruned: [],
        mcpsKeptPinned: [],
        ruleUpdated: false
      };
      if (!detected) return preview;

      const raw = existsSync(p) ? await readFile(p, "utf8") : "";
      const palaceBlock = buildCodexPalaceTomlBlock(options.launchSpec);
      const edited = editCodexTomlMcpSections(raw, {
        pruneNonPinned: Boolean(options.pruneNonPinnedMcps),
        pinnedIds: options.pinnedMcpIds,
        palaceBlock
      });

      preview.mcpsAdded = edited.added;
      preview.mcpsPruned = edited.pruned;
      preview.mcpsKeptPinned = edited.kept;

      if (!options.dryRun) {
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, edited.nextToml, "utf8");
      }

      preview.ruleUpdated = await injectRuleBlock(rp, options.ruleMarkdown, options.dryRun);
      return preview;
    }
  };
}

function extractDshMcpEntries(parsed: unknown): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (Array.isArray(parsed)) {
    for (const op of parsed) {
      if (op && typeof op === "object" && Array.isArray((op as Record<string, unknown>).insert)) {
        for (const item of (op as Record<string, unknown>).insert as unknown[]) {
          if (item && typeof item === "object") out.push(item as Record<string, unknown>);
        }
      }
    }
  } else if (parsed && typeof parsed === "object") {
    const plugins = (parsed as Record<string, unknown>).plugins;
    if (Array.isArray(plugins)) {
      for (const item of plugins) {
        if (item && typeof item === "object") out.push(item as Record<string, unknown>);
      }
    }
  }
  return out;
}

function createDshAdapter(): ClientAdapter {
  const dir = () => join(getUserHome(), ".dsh");
  const cfgPath = () => join(dir(), "cordis.patch.yml");
  const rulePath = () => join(dir(), "AGENTS.md");
  const skillsDir = () => join(dir(), "skills");

  return {
    id: "dsh",
    displayName: "DeepSeek Harness (DSH)",
    isInstalled(): boolean {
      return existsSync(dir()) || existsSync(cfgPath());
    },
    getMcpConfigPath: cfgPath,
    getRuleFilePath: rulePath,
    getSkillDirs: () => [skillsDir()],
    async scanSkills(): Promise<DiscoveredSkill[]> {
      return scanSkillDirectories("dsh", [skillsDir()]);
    },
    async scanMcps(): Promise<DiscoveredMcp[]> {
      const p = cfgPath();
      if (!existsSync(p)) return [];
      try {
        const parsed = YAML.parse(await readFile(p, "utf8"));
        const entries = extractDshMcpEntries(parsed);
        const out: DiscoveredMcp[] = [];
        for (const obj of entries) {
          if (obj.name !== "@deepseek-ai/dsh-mcp-client") continue;
          const config =
            obj.config && typeof obj.config === "object"
              ? (obj.config as Record<string, unknown>)
              : {};
          const serverName =
            typeof config.serverName === "string" && config.serverName.trim()
              ? config.serverName.trim()
              : typeof obj.id === "string"
                ? obj.id.replace(/-mcp$/, "")
                : "";
          if (!serverName || isPalaceSelfId(serverName)) continue;

          const transport = parseJsonMcpTransport(config);
          if (!transport) continue;

          out.push({
            id: serverName,
            originalId: typeof obj.id === "string" ? obj.id : serverName,
            client: "dsh",
            transport,
            disabled: obj.disabled === true
          });
        }
        return out;
      } catch {
        return [];
      }
    },
    async applyMcpAndRule(options: ClientApplyOptions): Promise<ClientApplyPreview> {
      const p = cfgPath();
      const rp = rulePath();
      const detected = this.isInstalled();
      const preview: ClientApplyPreview = {
        client: "dsh",
        detected,
        mcpConfigPath: p,
        ruleFilePath: rp,
        skillDirs: [skillsDir()],
        mcpsAdded: [],
        mcpsPruned: [],
        mcpsKeptPinned: [],
        ruleUpdated: false
      };
      if (!detected) return preview;

      const raw = existsSync(p) ? await readFile(p, "utf8") : "- insert: []\n";
      const parsed = YAML.parse(raw);

      const palaceEntry = {
        id: DSH_PALACE_PLUGIN_ID,
        name: "@deepseek-ai/dsh-mcp-client",
        config: {
          serverName: PALACE_SERVER_KEY,
          transport: "stdio",
          command: options.launchSpec.command,
          args: options.launchSpec.args,
          ...(options.launchSpec.env ? { env: options.launchSpec.env } : {})
        }
      };

      let hadPalace = false;
      const filterPluginList = (list: unknown[]): unknown[] => {
        const next: unknown[] = [];
        for (const item of list) {
          if (!item || typeof item !== "object") {
            next.push(item);
            continue;
          }
          const obj = item as Record<string, unknown>;
          if (obj.name !== "@deepseek-ai/dsh-mcp-client") {
            next.push(item);
            continue;
          }
          const config =
            obj.config && typeof obj.config === "object"
              ? (obj.config as Record<string, unknown>)
              : {};
          const serverName =
            typeof config.serverName === "string" ? config.serverName : String(obj.id || "");
          if (isPalaceSelfId(serverName) || obj.id === DSH_PALACE_PLUGIN_ID) {
            hadPalace = true;
            continue;
          }
          if (
            options.pruneNonPinnedMcps &&
            !options.pinnedMcpIds.has(serverName) &&
            !options.pinnedMcpIds.has(String(obj.id || ""))
          ) {
            preview.mcpsPruned.push(serverName);
            continue;
          }
          preview.mcpsKeptPinned.push(serverName);
          next.push(item);
        }
        return next;
      };

      let nextYamlText: string;
      if (Array.isArray(parsed)) {
        // Real Cordis Patch array format: `- insert: [...]`
        let inserted = false;
        const nextOps = parsed.map((op) => {
          if (op && typeof op === "object" && Array.isArray((op as Record<string, unknown>).insert)) {
            const filtered = filterPluginList((op as Record<string, unknown>).insert as unknown[]);
            if (!inserted) {
              filtered.push(palaceEntry);
              inserted = true;
            }
            return { ...(op as Record<string, unknown>), insert: filtered };
          }
          return op;
        });
        if (!inserted) {
          nextOps.push({ insert: [palaceEntry] });
        }
        nextYamlText = YAML.stringify(nextOps, { lineWidth: 0 });
      } else {
        const obj = parsed && typeof parsed === "object" ? { ...(parsed as Record<string, unknown>) } : {};
        const plugins = Array.isArray(obj.plugins) ? filterPluginList(obj.plugins) : [];
        plugins.push(palaceEntry);
        obj.plugins = plugins;
        nextYamlText = YAML.stringify(obj, { lineWidth: 0 });
      }

      if (!hadPalace) preview.mcpsAdded.push(PALACE_SERVER_KEY);

      if (!options.dryRun) {
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, nextYamlText, "utf8");
      }

      preview.ruleUpdated = await injectRuleBlock(rp, options.ruleMarkdown, options.dryRun);
      return preview;
    }
  };
}

export function getAllClientAdapters(): ClientAdapter[] {
  const home = () => getUserHome();

  return [
    createJsonMcpAdapter({
      id: "antigravity",
      displayName: "Google Antigravity",
      detectPaths: () => [
        join(home(), ".gemini", "config"),
        join(home(), ".agents", "skills")
      ],
      mcpConfigPath: () => join(home(), ".gemini", "config", "mcp_config.json"),
      ruleFilePath: () => join(home(), ".gemini", "config", "GEMINI.md"),
      skillDirs: () => [
        join(home(), ".agents", "skills"),
        join(home(), ".gemini", "config", "skills")
      ]
    }),
    createCodexAdapter(),
    createJsonMcpAdapter({
      id: "claude",
      displayName: "Claude Code",
      detectPaths: () => [join(home(), ".claude"), join(home(), ".claude.json")],
      mcpConfigPath: () => join(home(), ".claude.json"),
      ruleFilePath: () => join(home(), ".claude", "CLAUDE.md"),
      skillDirs: () => [join(home(), ".claude", "skills")]
    }),
    createDshAdapter(),
    createJsonMcpAdapter({
      id: "cursor",
      displayName: "Cursor",
      detectPaths: () => [join(home(), ".cursor")],
      mcpConfigPath: () => join(home(), ".cursor", "mcp.json"),
      ruleFilePath: () => join(home(), ".cursor", "rules", "skill-palace.md"),
      skillDirs: () => [join(home(), ".cursor", "skills")]
    }),
    createJsonMcpAdapter({
      id: "windsurf",
      displayName: "Windsurf",
      detectPaths: () => [join(home(), ".codeium", "windsurf")],
      mcpConfigPath: () => join(home(), ".codeium", "windsurf", "mcp_config.json"),
      ruleFilePath: () => join(home(), ".codeium", "windsurf", "memories", "global_rules.md"),
      skillDirs: () => [join(home(), ".codeium", "windsurf", "skills")]
    }),
    createJsonMcpAdapter({
      id: "gemini-cli",
      displayName: "Gemini CLI",
      detectPaths: () => [join(home(), ".gemini", "settings.json")],
      mcpConfigPath: () => join(home(), ".gemini", "settings.json"),
      ruleFilePath: () => join(home(), ".gemini", "GEMINI.md"),
      skillDirs: () => [join(home(), ".gemini", "skills")]
    }),
    createJsonMcpAdapter({
      id: "trae",
      displayName: "Trae IDE",
      detectPaths: () => [join(home(), ".trae")],
      mcpConfigPath: () => join(home(), ".trae", "mcp.json"),
      ruleFilePath: () => join(home(), ".trae", "rules", "skill-palace.md"),
      skillDirs: () => [join(home(), ".trae", "skills")]
    }),
    createJsonMcpAdapter({
      id: "cline",
      displayName: "Cline",
      detectPaths: () => [join(home(), ".cline")],
      mcpConfigPath: () => join(home(), ".cline", "mcp_settings.json"),
      ruleFilePath: () => join(home(), ".cline", "rules", "skill-palace.md"),
      skillDirs: () => [join(home(), ".cline", "skills")]
    }),
    createJsonMcpAdapter({
      id: "roo-code",
      displayName: "Roo Code",
      detectPaths: () => [join(home(), ".roo")],
      mcpConfigPath: () => join(home(), ".roo", "mcp.json"),
      ruleFilePath: () => join(home(), ".roo", "rules", "skill-palace.md"),
      skillDirs: () => [join(home(), ".roo", "skills")]
    })
  ];
}

export function getClientAdapterById(id: ClientId): ClientAdapter | undefined {
  return getAllClientAdapters().find((a) => a.id === id);
}
