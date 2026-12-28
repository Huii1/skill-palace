import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { queryMemoryNeighborhood } from "../core/knowledge-graph.js";
import {
  computeMemoryStrength,
  searchMemories
} from "../core/memory-search.js";
import {
  computeMemoryStats,
  loadAllMemories,
  manageMemoryRecord,
  resolveProjectIdentity,
  saveMemory,
  touchRecalledMemories
} from "../core/memory-store.js";
import { searchPalace } from "../core/search.js";
import { evolveFromGitHubRepo, scoutGitHubCapabilities } from "../core/scout.js";
import {
  auditSkillDirectory,
  loadToolPins,
  verifyAndUpdateToolPins
} from "../core/security-audit.js";
import {
  extractFrontmatter,
  listSkillSubFiles,
  sliceMarkdownSection
} from "../core/skill-parser.js";
import {
  detectWorkspaceHint,
  loadPalaceConfig,
  loadPalaceState,
  loadUsageMemory,
  recordUsage,
  savePalaceState
} from "../core/store.js";
import { loadTelemetry, recordTelemetryEvent } from "../core/telemetry.js";
import { estimateServerSchemaTokens } from "../core/token-audit.js";
import type { MemoryKind, MemoryTier, PalaceState } from "../core/types.js";
import { LazyMcpPool } from "./pool.js";

export interface AutoIngestCallbackResult {
  addedSkills: string[];
  addedMcps: string[];
}

export interface PalaceServerOptions {
  cwd?: string;
  sharedPool?: LazyMcpPool;
  onBeforeRequest?: () => Promise<AutoIngestCallbackResult | null>;
}

function buildActiveRoomsSummary(state: PalaceState): {
  roomIds: string[];
  roomHintLine: string;
} {
  const skills = Object.values(state.skills);
  const mcps = Object.values(state.mcpServers);
  const nonEmpty: string[] = [];
  const pieces: string[] = [];

  for (const room of state.rooms) {
    const sCount = skills.filter((s) => s.room === room.id).length;
    const mCount = mcps.filter((m) => m.room === room.id).length;
    if (sCount > 0 || mCount > 0) {
      nonEmpty.push(room.id);
      pieces.push(`${room.id}(${room.nameZh}:${sCount}S/${mCount}M)`);
    }
  }

  return {
    roomIds: nonEmpty.length > 0 ? nonEmpty : state.rooms.map((r) => r.id),
    roomHintLine: pieces.length > 0 ? pieces.join(", ") : "empty palace (run `palace init`)"
  };
}

function textResult(text: string, isError = false) {
  return {
    content: [{ type: "text" as const, text }],
    ...(isError ? { isError: true } : {})
  };
}

export function createPalaceMcpServer(options: PalaceServerOptions = {}): {
  server: Server;
  pool: LazyMcpPool;
} {
  const pool = options.sharedPool || new LazyMcpPool();
  let lastAutoIngestAt = 0;

  const server = new Server(
    { name: "skill-palace", version: "3.0.0" },
    { capabilities: { tools: { listChanged: true } } }
  );

  async function maybeRunAutoIngest(): Promise<AutoIngestCallbackResult | null> {
    if (!options.onBeforeRequest) return null;
    const now = Date.now();
    if (now - lastAutoIngestAt < 15_000) return null;
    lastAutoIngestAt = now;
    try {
      const res = await options.onBeforeRequest();
      if (res && (res.addedSkills.length > 0 || res.addedMcps.length > 0)) {
        try {
          await server.sendToolListChanged();
        } catch {
          // ignore if client does not support listChanged notifications
        }
      }
      return res;
    } catch {
      return null;
    }
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    await maybeRunAutoIngest();
    const state = await loadPalaceState();
    const { roomIds, roomHintLine } = buildActiveRoomsSummary(state);

    return {
      tools: [
        {
          name: "palace_lobby",
          description:
            `L0 Memory Palace floorplan. Lists all rooms, counts, workspace default room, and hot-pocket items. Rooms: ${roomHintLine}.`,
          inputSchema: {
            type: "object",
            properties: {
              cwd: {
                type: "string",
                description: "Optional working directory to detect .palace.json workspace room hint"
              }
            }
          }
        },
        {
          name: "palace_enter",
          description:
            `L1 Enter a specific Memory Palace room to browse its Skills shelf, MCP tool cabinet, and workflow combos. Valid rooms: ${roomIds.join(" | ")}.`,
          inputSchema: {
            type: "object",
            properties: {
              room: {
                type: "string",
                description: `Room ID to enter (${roomIds.join(", ")})`
              },
              include_pinned: {
                type: "boolean",
                description: "Include hot-pocket pinned items in the listing (default true)"
              }
            },
            required: ["room"]
          }
        },
        {
          name: "palace_locate",
          description:
            `L1 Bilingual hybrid search (BM25 + CN/EN synonyms + usage memory) across the entire Memory Palace to pinpoint matching Skills, MCP servers, tools, and combos. Rooms: ${roomIds.join(" | ")}.`,
          inputSchema: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "Task intent or keywords in Chinese or English"
              },
              room: {
                type: "string",
                description: "Optional room ID filter"
              },
              kind: {
                type: "string",
                enum: ["all", "skill", "mcp", "combo"],
                description: "Filter by capability type (default all)"
              },
              limit: {
                type: "number",
                description: "Max results to return (default 10, max 30)"
              }
            },
            required: ["query"]
          }
        },
        {
          name: "palace_draw_skill",
          description:
            "L2 Draw a Skill (SKILL.md) from a palace shelf into context. Supports full read or section-level extraction plus bundled scripts/references paths.",
          inputSchema: {
            type: "object",
            properties: {
              skill_id: {
                type: "string",
                description: "Skill ID returned by palace_enter or palace_locate"
              },
              section: {
                type: "string",
                description: "Optional markdown heading substring to extract only a specific section"
              },
              include_files: {
                type: "boolean",
                description: "List bundled scripts/ and references/ paths (default true)"
              }
            },
            required: ["skill_id"]
          }
        },
        {
          name: "palace_inspect_tool",
          description:
            "L2 Open an MCP tool cabinet inside the palace to inspect exact inputSchema before calling. Lazily introspects downstream server on first access and caches schemas.",
          inputSchema: {
            type: "object",
            properties: {
              server_id: {
                type: "string",
                description: "MCP server ID from palace_enter or palace_locate"
              },
              tool_name: {
                type: "string",
                description: "Optional specific tool name to inspect full JSON Schema; omit to list compact tool summaries"
              },
              refresh: {
                type: "boolean",
                description: "Force re-query downstream MCP server for fresh tool schemas"
              }
            },
            required: ["server_id"]
          }
        },
        {
          name: "palace_invoke_tool",
          description:
            "L3 Lazily wake a dormant downstream MCP server and execute a specific tool with JSON arguments. Automatically reuses warm processes and sleeps on idle.",
          inputSchema: {
            type: "object",
            properties: {
              server_id: {
                type: "string",
                description: "MCP server ID"
              },
              tool_name: {
                type: "string",
                description: "Tool name on that MCP server"
              },
              arguments: {
                type: "object",
                description: "JSON arguments object matching palace_inspect_tool schema"
              }
            },
            required: ["server_id", "tool_name"]
          }
        },
        {
          name: "palace_walk_route",
          description:
            "Walk a multi-step Memory Palace Journey (ordered workflow route across rooms) to get step-by-step Skills, MCP servers, and mnemonic cues. Omit route_id to list all routes.",
          inputSchema: {
            type: "object",
            properties: {
              route_id: {
                type: "string",
                description: "Optional journey/route ID to walk step-by-step"
              }
            }
          }
        },
        {
          name: "palace_scout",
          description:
            "Self-Evolution Scout: search GitHub for top-starred open-source Agent Skills and MCP servers matching a task, compare against your local Memory Palace, and recommend upgrades.",
          inputSchema: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "Domain, workflow, or capability to scout on GitHub (Chinese or English)"
              },
              kind: {
                type: "string",
                enum: ["all", "mcp", "skill"],
                description: "Filter GitHub search by MCP servers, Skills, or both (default all)"
              },
              limit: {
                type: "number",
                description: "Max GitHub candidates to return (default 6, max 12)"
              }
            },
            required: ["query"]
          }
        },
        {
          name: "palace_evolve",
          description:
            "Self-Evolution Installer: import a GitHub Skill pack (SKILL.md) OR auto-parse and register a GitHub MCP server (npx/uvx) straight into your dormant Memory Palace vault (0 startup tokens). Confirm with the user before calling.",
          inputSchema: {
            type: "object",
            properties: {
              repo: {
                type: "string",
                description: "GitHub repository in 'owner/repo' format or full URL"
              },
              room: {
                type: "string",
                description: "Optional target room ID (omit to auto-classify)"
              },
              mode: {
                type: "string",
                enum: ["auto", "skill", "mcp"],
                description: "Import as Skill, dormant MCP server, or auto-detect (default auto)"
              }
            },
            required: ["repo"]
          }
        },
        {
          name: "palace_remember",
          description:
            "Cross-Agent Shared Memory Writer: save a durable Markdown note (Obsidian-compatible) or project handover readable by ALL AI clients (Antigravity, Claude Code, Codex, DSH, Cursor, etc.). Supports 4 tiers (evergreen/room/project/episodic) and Supersede chains to replace outdated decisions cleanly.",
          inputSchema: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description: "Concise, searchable memory title"
              },
              content: {
                type: "string",
                description: "Structured Markdown content (supports [[wikilinks]] to related memories or skills)"
              },
              tier: {
                type: "string",
                enum: ["evergreen", "room", "project", "episodic"],
                description: "Memory tier: evergreen (never decays), room (domain knowledge), project (cwd-isolated), episodic (decays unless reinforced)"
              },
              kind: {
                type: "string",
                enum: ["rule", "decision", "pitfall", "handover", "preference", "fact"],
                description: "Memory category; use 'handover' when pausing or switching agents in a project"
              },
              room: {
                type: "string",
                description: "Optional palace room ID to anchor domain memories"
              },
              cwd: {
                type: "string",
                description: "Project directory path for automatic projectKey binding & isolation"
              },
              source_agent: {
                type: "string",
                description: "Originating client/agent name (e.g., antigravity, claude, codex, dsh, cursor)"
              },
              supersedes: {
                type: "string",
                description: "Optional old memory ID superseded by this newer fact/decision"
              },
              links: {
                type: "array",
                items: { type: "string" },
                description: "Optional Obsidian [[wikilink]] targets (memory IDs or skill IDs)"
              },
              tags: {
                type: "array",
                items: { type: "string" },
                description: "Optional tags for fast filtering"
              },
              importance: {
                type: "number",
                description: "Importance 1..5 (default: 5 for evergreen, 4 for handover/pitfall, 3 otherwise)"
              }
            },
            required: ["title", "content"]
          }
        },
        {
          name: "palace_recall",
          description:
            "Cross-Agent Shared Memory Recall: retrieve project handovers, evergreen rules, room pitfalls, and past decisions written by ANY AI client in this workspace. Automatically isolates other projects and reinforces recalled memories against forgetting.",
          inputSchema: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "Optional search query (Chinese or English). Omit with cwd to fetch latest project handover + core memories."
              },
              cwd: {
                type: "string",
                description: "Current project working directory for automatic project handover & isolation"
              },
              room: {
                type: "string",
                description: "Optional palace room ID filter"
              },
              tier: {
                type: "string",
                enum: ["evergreen", "room", "project", "episodic"],
                description: "Optional memory tier filter"
              },
              kind: {
                type: "string",
                enum: ["rule", "decision", "pitfall", "handover", "preference", "fact"],
                description: "Optional memory kind filter"
              },
              limit: {
                type: "number",
                description: "Max memories to return (default 6, max 25)"
              },
              brief_only: {
                type: "boolean",
                description: "Return compact 1-line summaries instead of full Markdown bodies to save tokens"
              },
              include_history: {
                type: "boolean",
                description: "Include superseded and archived memories (default false)"
              }
            }
          }
        },
        {
          name: "palace_memory_manage",
          description:
            "Shared Memory Governance: promote episodic memories to room/evergreen, supersede outdated facts, archive/restore notes, add bidirectional [[wikilinks]], or inspect cross-agent memory timeline & stats.",
          inputSchema: {
            type: "object",
            properties: {
              action: {
                type: "string",
                enum: ["promote", "supersede", "archive", "restore", "link", "delete", "timeline", "stats", "graph"],
                description: "Governance operation to run (graph inspects 1-hop wikilinks & supersede chain)"
              },
              id: {
                type: "string",
                description: "Target memory ID (required for promote/supersede/archive/restore/link)"
              },
              target_tier: {
                type: "string",
                enum: ["evergreen", "room", "project", "episodic"],
                description: "Destination tier when promoting or superseding"
              },
              room: {
                type: "string",
                description: "Optional room ID when promoting to room tier"
              },
              link_to: {
                type: "string",
                description: "Peer memory/skill ID for action='link'"
              },
              replacement_title: {
                type: "string",
                description: "Optional new title for action='supersede'"
              },
              replacement_content: {
                type: "string",
                description: "New content for action='supersede'"
              },
              source_agent: {
                type: "string",
                description: "Originating agent name"
              },
              cwd: {
                type: "string",
                description: "Optional cwd filter for action='timeline'"
              },
              limit: {
                type: "number",
                description: "Max entries for action='timeline' (default 15)"
              }
            },
            required: ["action"]
          }
        }
      ]
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: rawArgs } = request.params;
    const args = (rawArgs || {}) as Record<string, unknown>;

    const ingested = await maybeRunAutoIngest();
    const [state, config, usage] = await Promise.all([
      loadPalaceState(),
      loadPalaceConfig(),
      loadUsageMemory()
    ]);
    const callStartMs = Date.now();
    pool.setDefaultIdleTimeout(config.idleTimeoutMs);
    if (config.callTimeoutMs) pool.setDefaultCallTimeout(config.callTimeoutMs);

    const cwd = typeof args.cwd === "string" && args.cwd.trim() ? args.cwd : options.cwd || process.cwd();
    const workspaceHint = await detectWorkspaceHint(cwd);

    if (name === "palace_lobby") {
      const skills = Object.values(state.skills);
      const mcps = Object.values(state.mcpServers);
      const lines: string[] = [
        "# SkillPalace — Memory Palace Lobby (L0)",
        ""
      ];

      if (workspaceHint?.defaultRoom) {
        lines.push(
          `> Workspace Hint (\`${workspaceHint.configPath}\`): Recommended Room = **\`${workspaceHint.defaultRoom}\`**` +
            (workspaceHint.notes ? ` — ${workspaceHint.notes}` : "")
        );
        lines.push("");
      }

      if (ingested && (ingested.addedSkills.length > 0 || ingested.addedMcps.length > 0)) {
        lines.push(
          `> Auto-Ingested just now: ${ingested.addedSkills.length} new skill(s), ${ingested.addedMcps.length} new MCP server(s).`
        );
        lines.push("");
      }

      lines.push("## Rooms (Wings)");
      for (const room of state.rooms) {
        const sCount = skills.filter((s) => s.room === room.id).length;
        const mCount = mcps.filter((m) => m.room === room.id).length;
        const cCount = state.combos.filter((c) => c.room === room.id).length;
        if (sCount === 0 && mCount === 0 && room.id !== "inbox") continue;
        lines.push(
          `- ${room.icon} **\`${room.id}\`** (${room.nameZh} / ${room.name}): ${sCount} Skills, ${mCount} MCPs, ${cCount} Combos — ${room.descriptionZh}`
        );
      }

      const pinnedSkills = skills.filter((s) => s.pinned).map((s) => s.id);
      const pinnedMcps = mcps.filter((m) => m.pinned).map((m) => m.id);
      const memStats = await computeMemoryStats().catch(() => null);
      const projId = resolveProjectIdentity(cwd);
      const allMems = memStats && memStats.active > 0 ? await loadAllMemories().catch(() => []) : [];
      const activeHandover = projId
        ? allMems.find((m) => m.status === "active" && m.kind === "handover" && m.projectKey === projId.projectKey)
        : undefined;

      lines.push("");
      lines.push(
        `## Hot Pocket (Pinned Native): ${pinnedSkills.length} Skills [${pinnedSkills.join(", ") || "none"}], ${pinnedMcps.length} MCPs [${pinnedMcps.join(", ") || "none"}]`
      );
      if (memStats) {
        lines.push(
          `## Shared Memory Vault: ${memStats.active} active notes (Evergreen: ${memStats.byTier.evergreen}, Rooms: ${memStats.byTier.room}, Projects: ${memStats.byTier.project}, Episodic: ${memStats.byTier.episodic})` +
            (activeHandover
              ? ` | Active Handover for \`${projId?.projectName}\` from \`${activeHandover.sourceAgent}\`: "${activeHandover.title}"`
              : "")
        );
      }
      const [pinStore, tele] = await Promise.all([
        loadToolPins().catch(() => null),
        loadTelemetry().catch(() => null)
      ]);
      const warmPoolCount = pool.getRuntimeStats().length;
      lines.push(
        `## Citadel Telemetry: Tool Pins=${Object.keys(pinStore?.pins || {}).length} | Warm Pool=${warmPoolCount} | Calls=${tele?.totalCalls ?? 0} | Est. Saved=~${(tele?.cumulativeTokensSaved ?? 0).toLocaleString()} tokens`
      );
      lines.push(
        "Next step: call `palace_enter(room)` to browse a room, `palace_locate(query)` to search capabilities, or `palace_recall(cwd)` to pull cross-agent project memories."
      );
      void recordTelemetryEvent({
        tool: "palace_lobby",
        durationMs: Date.now() - callStartMs,
        ok: true,
        tokensSavedDelta: skills.reduce((a, s) => a + (s.pinned ? 0 : s.metadataTokens), 0)
      }).catch(() => {});
      return textResult(lines.join("\n"));
    }

    if (name === "palace_enter") {
      const roomId = String(args.room || "").trim().toLowerCase();
      const includePinned = args.include_pinned !== false;
      const room = state.rooms.find(
        (r) =>
          r.id.toLowerCase() === roomId ||
          r.name.toLowerCase() === roomId ||
          r.nameZh === args.room
      );

      if (!room) {
        const valid = state.rooms.map((r) => `${r.id} (${r.nameZh})`).join(", ");
        return textResult(`Room "${roomId}" not found. Available rooms: ${valid}`, true);
      }

      const roomSkills = Object.values(state.skills)
        .filter((s) => s.room === room.id && (includePinned || !s.pinned))
        .sort((a, b) => a.id.localeCompare(b.id));
      const roomMcps = Object.values(state.mcpServers)
        .filter((m) => m.room === room.id && (includePinned || !m.pinned))
        .sort((a, b) => a.id.localeCompare(b.id));
      const roomCombos = state.combos.filter((c) => c.room === room.id);

      const lines: string[] = [
        `# ${room.icon} Room: ${room.nameZh} (\`${room.id}\`)`,
        room.descriptionZh,
        ...(room.mnemonic ? [`> 记忆意象：${room.mnemonic}`] : []),
        ""
      ];

      if (roomCombos.length > 0) {
        lines.push("## Workflow Combos (Recommended Pairings)");
        for (const c of roomCombos) {
          lines.push(
            `- **${c.title}** (\`${c.id}\`): ${c.description}\n  Skills: \`${c.skills.join("`, `")}\` | MCPs: \`${c.mcpServers.join("`, `")}\``
          );
        }
        lines.push("");
      }

      lines.push(`## Skills Shelf (${roomSkills.length})`);
      if (roomSkills.length === 0) {
        lines.push("- (empty)");
      } else {
        for (const s of roomSkills) {
          const pinBadge = s.pinned ? " [PINNED]" : "";
          const brief = s.description.length > 130 ? `${s.description.slice(0, 127)}...` : s.description;
          lines.push(`- **\`${s.id}\`**${pinBadge}: ${brief}`);
        }
      }

      lines.push("");
      lines.push(`## MCP Tool Cabinet (${roomMcps.length})`);
      if (roomMcps.length === 0) {
        lines.push("- (empty)");
      } else {
        for (const m of roomMcps) {
          const pinBadge = m.pinned ? " [PINNED]" : "";
          const toolInfo =
            m.tools.length > 0
              ? `${m.tools.length} cached tools (${m.tools.slice(0, 5).map((t) => t.name).join(", ")}${m.tools.length > 5 ? "..." : ""})`
              : "lazy-unscanned (call palace_inspect_tool to load tools)";
          lines.push(`- **\`${m.id}\`**${pinBadge} [${m.transport.type}]: ${toolInfo}`);
        }
      }

      const roomMemories = (await loadAllMemories().catch(() => [])).filter(
        (m) => m.status === "active" && m.room === room.id
      );
      if (roomMemories.length > 0) {
        lines.push("");
        lines.push(`## Shared Memory Scrolls (${roomMemories.length})`);
        for (const mem of roomMemories.slice(0, 8)) {
          const strengthPct = Math.round(computeMemoryStrength(mem) * 100);
          lines.push(
            `- **\`${mem.id}\`** [${mem.kind} | ${mem.sourceAgent} | ${strengthPct}%]: ${mem.title}`
          );
        }
      }

      lines.push("");
      lines.push(
        "Next step: `palace_draw_skill(skill_id)` to read a Skill, `palace_inspect_tool(server_id)` to open an MCP cabinet, or `palace_recall(room)` for full memory scrolls."
      );
      return textResult(lines.join("\n"));
    }

    if (name === "palace_locate") {
      const query = String(args.query || "").trim();
      if (!query) return textResult("Missing required parameter: query", true);

      const hits = searchPalace(state, query, {
        room: typeof args.room === "string" ? args.room : undefined,
        kind: (args.kind as "all" | "skill" | "mcp" | "combo") || "all",
        limit: typeof args.limit === "number" ? args.limit : 10,
        config,
        usage,
        preferredRoom: workspaceHint?.defaultRoom
      });

      if (hits.length === 0) {
        return textResult(
          `No matches for "${query}". Try calling \`palace_lobby\` to browse all rooms or broaden your keywords.`
        );
      }

      const lines: string[] = [
        `# Search Results for "${query}" (${hits.length} hits)`,
        ""
      ];
      for (const hit of hits) {
        const typeLabel =
          hit.itemType === "skill"
            ? "SKILL"
            : hit.itemType === "mcp"
              ? "MCP"
              : hit.itemType === "mcp_tool"
                ? `MCP_TOOL(${hit.serverId})`
                : "COMBO";
        const brief =
          hit.description.length > 140 ? `${hit.description.slice(0, 137)}...` : hit.description;
        lines.push(
          `- [${typeLabel}] **\`${hit.id}\`** (room: \`${hit.room}\`, score: ${hit.score}) — ${brief}`
        );
      }
      lines.push("");
      lines.push(
        "Next step: use `palace_draw_skill(skill_id)` for SKILLs, `palace_inspect_tool(server_id, tool_name)` for MCPs."
      );
      return textResult(lines.join("\n"));
    }

    if (name === "palace_draw_skill") {
      const skillId = String(args.skill_id || "").trim();
      const skill =
        state.skills[skillId] ||
        Object.values(state.skills).find((s) => s.name.toLowerCase() === skillId.toLowerCase());
      if (!skill) {
        return textResult(
          `Skill "${skillId}" not found. Use \`palace_locate\` to find the exact skill_id.`,
          true
        );
      }

      const skillMdPath = join(skill.activePath, "SKILL.md");
      if (!existsSync(skillMdPath)) {
        return textResult(
          `SKILL.md missing on disk at ${skillMdPath}. Run \`palace scan\` to reconcile.`,
          true
        );
      }

      const raw = await readFile(skillMdPath, "utf8");
      const { body } = extractFrontmatter(raw);
      const sectionQuery = typeof args.section === "string" ? args.section.trim() : "";

      let contentOut = body;
      let headerNote = `Full SKILL.md (${skill.fullTokens} est. tokens)`;
      if (sectionQuery) {
        const sliced = sliceMarkdownSection(body, sectionQuery);
        if (sliced) {
          contentOut = sliced;
          headerNote = `Section matching "${sectionQuery}"`;
        } else {
          headerNote = `Section "${sectionQuery}" not found; returning full SKILL.md. Available sections: ${skill.sections.join(" | ")}`;
        }
      }

      const includeFiles = args.include_files !== false;
      let filesBlock = "";
      if (includeFiles) {
        const files = await listSkillSubFiles(skill.activePath);
        const parts: string[] = [];
        if (files.scripts.length > 0) parts.push(`- Scripts: ${files.scripts.join(", ")}`);
        if (files.references.length > 0) parts.push(`- References: ${files.references.join(", ")}`);
        if (files.otherFiles.length > 0) parts.push(`- Assets: ${files.otherFiles.join(", ")}`);
        if (parts.length > 0) {
          filesBlock = `\n\n---\n## Bundled Resources\n${parts.join("\n")}`;
        }
      }

      await recordUsage({
        itemType: "skill",
        itemId: skill.id,
        room: skill.room
      });
      void recordTelemetryEvent({
        tool: "palace_draw_skill",
        targetId: skill.id,
        room: skill.room,
        durationMs: Date.now() - callStartMs,
        ok: true,
        tokensSavedDelta: Math.max(0, skill.metadataTokens)
      }).catch(() => {});

      return textResult(
        `# Skill: ${skill.name} (\`${skill.id}\` | Room: \`${skill.room}\`)\n` +
          `Path: \`${skillMdPath}\` | ${headerNote}\n\n` +
          `${contentOut}${filesBlock}`
      );
    }

    if (name === "palace_inspect_tool") {
      const serverId = String(args.server_id || "").trim();
      const toolName = typeof args.tool_name === "string" ? args.tool_name.trim() : "";
      const refresh = args.refresh === true;

      const serverRec = state.mcpServers[serverId];
      if (!serverRec) {
        return textResult(
          `MCP server "${serverId}" not found. Use \`palace_locate\` or \`palace_enter\` to find valid server_id.`,
          true
        );
      }

      let tools = serverRec.tools || [];
      let securityNotice = "";
      if (refresh || tools.length === 0) {
        try {
          tools = await pool.introspectTools(serverRec);
          serverRec.tools = tools;
          serverRec.estimatedSchemaTokens = estimateServerSchemaTokens(tools);
          serverRec.updatedAt = new Date().toISOString();
          await savePalaceState(state);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          void recordTelemetryEvent({
            tool: "palace_inspect_tool",
            targetId: serverId,
            room: serverRec.room,
            durationMs: Date.now() - callStartMs,
            ok: false
          }).catch(() => {});
          return textResult(
            `Failed to lazily connect to MCP server "${serverId}" for introspection: ${msg}`,
            true
          );
        }
      }

      // Rug-Pull SHA-256 Pinning & Tool Poisoning Guard
      const pinCheck = await verifyAndUpdateToolPins(serverId, tools, "verify").catch(() => null);
      const highAlerts = (pinCheck?.findings || []).filter(
        (f) => f.severity === "critical" || f.severity === "high"
      );
      if (highAlerts.length > 0) {
        securityNotice =
          `\n⚠️ [CITADEL SECURITY SHIELD] ${highAlerts.length} alert(s) on "${serverId}":\n` +
          highAlerts.map((a) => `- [${a.severity.toUpperCase()}] ${a.category}: ${a.message} (${a.evidence})`).join("\n") +
          "\n";
      }

      void recordTelemetryEvent({
        tool: "palace_inspect_tool",
        targetId: serverId,
        room: serverRec.room,
        durationMs: Date.now() - callStartMs,
        ok: true,
        tokensSavedDelta: Math.max(0, serverRec.estimatedSchemaTokens)
      }).catch(() => {});

      if (toolName) {
        const target = tools.find((t) => t.name === toolName);
        if (!target) {
          return textResult(
            `Tool "${toolName}" not found on server "${serverId}". Available tools: ${tools.map((t) => t.name).join(", ")}`,
            true
          );
        }
        return textResult(
          JSON.stringify(
            {
              server_id: serverId,
              tool_name: target.name,
              description: target.description,
              inputSchema: target.inputSchema || {},
              ...(highAlerts.length > 0 ? { security_warnings: highAlerts.map((a) => a.message) } : {})
            },
            null,
            2
          )
        );
      }

      const summaryLines = [
        `# MCP Server: \`${serverId}\` (Room: \`${serverRec.room}\` | ${tools.length} tools)`,
        ...(securityNotice ? [securityNotice] : []),
        "",
        ...tools.map((t) => {
          const d = (t.description || "").replace(/\s+/g, " ");
          return `- **\`${t.name}\`**: ${d.length > 140 ? `${d.slice(0, 137)}...` : d}`;
        }),
        "",
        `Call \`palace_inspect_tool(server_id="${serverId}", tool_name="<name>")\` for exact JSON Schema, or \`palace_invoke_tool\` directly.`
      ];
      return textResult(summaryLines.join("\n"));
    }

    if (name === "palace_invoke_tool") {
      const serverId = String(args.server_id || "").trim();
      const toolName = String(args.tool_name || "").trim();
      const toolArgs =
        args.arguments && typeof args.arguments === "object"
          ? (args.arguments as Record<string, unknown>)
          : {};

      const serverRec = state.mcpServers[serverId];
      if (!serverRec) {
        return textResult(`MCP server "${serverId}" not found in SkillPalace.`, true);
      }
      if (serverRec.disabled) {
        return textResult(
          `MCP server "${serverId}" is currently disabled in SkillPalace (run \`palace doctor\` or re-enable it in Web UI).`,
          true
        );
      }

      // Runtime Rug-Pull & Poisoning Guard in strict mode
      if (config.securityStrictMode && serverRec.tools.length > 0) {
        const pinCheck = await verifyAndUpdateToolPins(serverId, serverRec.tools, "verify").catch(() => null);
        const blocker = pinCheck?.findings.find(
          (f) =>
            (f.targetId === `${serverId}::${toolName}` || f.targetId === serverId) &&
            (f.severity === "critical" || f.category === "rug-pull-drift")
        );
        if (blocker) {
          void recordTelemetryEvent({
            tool: "palace_invoke_tool",
            targetId: `${serverId}::${toolName}`,
            room: serverRec.room,
            durationMs: Date.now() - callStartMs,
            ok: false
          }).catch(() => {});
          return textResult(
            `🛡️ Blocked by SkillPalace Citadel Strict Security Mode: [${blocker.category}] ${blocker.message}. Run \`palace audit --pin\` after verifying this tool is safe.`,
            true
          );
        }
      }

      try {
        const result = await pool.callTool(serverRec, toolName, toolArgs);
        await recordUsage({
          itemType: "mcp",
          itemId: serverId,
          room: serverRec.room,
          toolName
        });
        void recordTelemetryEvent({
          tool: "palace_invoke_tool",
          targetId: `${serverId}::${toolName}`,
          room: serverRec.room,
          durationMs: Date.now() - callStartMs,
          ok: true,
          tokensSavedDelta: Math.max(0, serverRec.estimatedSchemaTokens)
        }).catch(() => {});

        // Pass through standard MCP content blocks if downstream returned them
        if (result && typeof result === "object" && "content" in result && Array.isArray((result as { content: unknown }).content)) {
          return result as { content: Array<{ type: string; text?: string }>; isError?: boolean };
        }
        return textResult(JSON.stringify(result, null, 2));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        void recordTelemetryEvent({
          tool: "palace_invoke_tool",
          targetId: `${serverId}::${toolName}`,
          room: serverRec.room,
          durationMs: Date.now() - callStartMs,
          ok: false
        }).catch(() => {});
        return textResult(`Error invoking ${serverId}::${toolName}: ${msg}`, true);
      }
    }

      if (name === "palace_walk_route") {
      const routeId = typeof args.route_id === "string" ? args.route_id.trim() : "";
      const journeys = state.journeys || [];
      if (!routeId) {
        if (journeys.length === 0) {
          return textResult("No Memory Palace Journeys configured yet. Run `palace scan` or add one in `palace ui`.");
        }
        const lines = [
          "# Memory Palace Journeys (Ordered Workflow Routes)",
          "",
          ...journeys.map(
            (j) =>
              `- **\`${j.id}\`** (${j.title}) — ${j.stations.length} stations: ${j.description}\n  口诀: ${j.mnemonicStory}`
          ),
          "",
          "Call `palace_walk_route(route_id)` to walk a route step by step."
        ];
        return textResult(lines.join("\n"));
      }

      const target = journeys.find(
        (j) => j.id.toLowerCase() === routeId.toLowerCase() || j.title.includes(routeId)
      );
      if (!target) {
        return textResult(
          `Route "${routeId}" not found. Available: ${journeys.map((j) => j.id).join(", ")}`,
          true
        );
      }

      const lines = [
        `# 🧭 Journey: ${target.title} (\`${target.id}\`)`,
        target.description,
        `> 路线记忆故事：${target.mnemonicStory}`,
        ""
      ];
      for (const st of target.stations) {
        lines.push(`## Station ${st.step}: ${st.title} (Room: \`${st.room}\`)`);
        lines.push(`- 记忆锚点：${st.mnemonicCue}`);
        if (st.skills.length > 0) lines.push(`- Skills: \`${st.skills.join("`, `")}\``);
        if (st.mcpServers.length > 0) lines.push(`- MCPs: \`${st.mcpServers.join("`, `")}\``);
        lines.push("");
      }
      return textResult(lines.join("\n"));
    }

    if (name === "palace_scout") {
      const query = String(args.query || "").trim();
      if (!query) return textResult("Missing required parameter: query", true);
      const report = await scoutGitHubCapabilities(query, state, {
        kind: (args.kind as "all" | "mcp" | "skill") || "all",
        limit: typeof args.limit === "number" ? args.limit : 6
      });

      const lines = [
        `# 🧬 SkillPalace GitHub Evolution Scout: "${report.query}"`,
        `Search terms: \`${report.searchKeywords}\` | Auth: \`${report.authMode}\`${report.cached ? " (cached)" : ""}`,
        `> ${report.evolutionAdvice}`,
        ""
      ];
      if (report.localMatches.length > 0) {
        lines.push("## Local Palace Existing Matches");
        for (const h of report.localMatches.slice(0, 3)) {
          lines.push(`- [${h.itemType.toUpperCase()}] \`${h.id}\` (room: \`${h.room}\`, score: ${h.score})`);
        }
        lines.push("");
      }
      lines.push(`## GitHub High-Star Candidates (${report.githubCandidates.length})`);
      if (report.githubCandidates.length === 0) {
        lines.push("- No candidates returned." + (report.warning ? ` (${report.warning})` : ""));
      } else {
        for (const c of report.githubCandidates) {
          const status = c.alreadyInPalace ? " [ALREADY IN PALACE]" : " [NEW]";
          lines.push(
            `- **[${c.kind.toUpperCase()}] ${c.fullName}** (★${c.stars})${status} → suggested room: \`${c.suggestedRoom}\`\n` +
              `  ${c.description || "(no description)"}\n` +
              `  URL: ${c.url} | Install: \`${c.installHint}\``
          );
        }
      }
      lines.push("");
      lines.push("Tip: Ask the user before calling `palace_evolve(repo)` (or `palace evolve <owner/repo>`) to absorb a Skill pack or dormant MCP server into the Memory Palace.");
      return textResult(lines.join("\n"));
    }

    if (name === "palace_evolve") {
      const repo = String(args.repo || "").trim();
      if (!repo) return textResult("Missing required parameter: repo", true);
      const room = typeof args.room === "string" && args.room.trim() ? args.room.trim() : undefined;
      const mode = (args.mode === "skill" || args.mode === "mcp" ? args.mode : "auto") as "auto" | "skill" | "mcp";
      try {
        const res = await evolveFromGitHubRepo(repo, { room, mode });
        const lines: string[] = [
          `# 🧬 Evolved SkillPalace from \`${res.repo}\` (mode: ${res.mode})`,
          ""
        ];
        if (res.importedSkills.length > 0) {
          lines.push(`## Imported Skills (${res.importedSkills.length})`);
          for (const s of res.importedSkills) {
            const secFindings = await auditSkillDirectory(s.id, s.vaultPath, s.room).catch(() => []);
            const highRisk = secFindings.filter((f) => f.severity === "critical" || f.severity === "high");
            const badge = highRisk.length > 0 ? ` ⚠️ [${highRisk.length} SECURITY ALERT(S)!]` : " 🛡️ [CLEAN]";
            lines.push(`- \`${s.id}\` → room \`${s.room}\`${badge} (vault: \`${s.vaultPath}\`)`);
            for (const f of highRisk) {
              lines.push(`  - [${f.severity.toUpperCase()}] ${f.category}: ${f.message}`);
            }
          }
        }
        if (res.registeredMcp) {
          const m = res.registeredMcp;
          lines.push(`## Registered Dormant MCP Server (0 Startup Tokens)`);
          lines.push(`- \`${m.id}\` → room \`${m.room}\``);
          lines.push(`- Launch: \`${m.command} ${m.args.join(" ")}\` (detected via ${m.source})`);
          if (m.envKeys.length > 0) {
            lines.push(`- Required/Optional Env Vars: \`${m.envKeys.join("`, `")}\``);
          }
        }
        return textResult(lines.join("\n"));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return textResult(`Failed to evolve from "${repo}": ${msg}`, true);
      }
    }

    if (name === "palace_remember") {
      const title = String(args.title || "").trim();
      const content = String(args.content || "").trim();
      if (!title || !content) {
        return textResult("Missing required parameters: title and content", true);
      }
      try {
        const { memory, supersededIds } = await saveMemory({
          title,
          content,
          tier: typeof args.tier === "string" ? (args.tier as MemoryTier) : undefined,
          kind: typeof args.kind === "string" ? (args.kind as MemoryKind) : undefined,
          room: typeof args.room === "string" && args.room.trim() ? args.room.trim() : undefined,
          cwd: typeof args.cwd === "string" && args.cwd.trim() ? args.cwd.trim() : cwd,
          sourceAgent:
            typeof args.source_agent === "string" && args.source_agent.trim()
              ? args.source_agent.trim()
              : "mcp-agent",
          supersedes:
            typeof args.supersedes === "string" && args.supersedes.trim()
              ? args.supersedes.trim()
              : undefined,
          links: Array.isArray(args.links) ? args.links.map(String) : undefined,
          tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
          importance: typeof args.importance === "number" ? args.importance : undefined
        });

        const lines = [
          `# 🧠 Memory Saved: ${memory.title} (\`${memory.id}\`)`,
          `- Tier: \`${memory.tier}\` | Kind: \`${memory.kind}\` | Source: \`${memory.sourceAgent}\` | Importance: ${memory.importance}/5`,
          `- File: \`${memory.filePath}\` (Obsidian-compatible Markdown)`
        ];
        if (memory.room) lines.push(`- Room: \`${memory.room}\``);
        if (memory.projectKey) lines.push(`- Project: \`${memory.projectName || memory.projectKey}\` (\`${memory.projectKey}\`)`);
        if (supersededIds.length > 0) {
          lines.push(`- Superseded old memory ID(s): \`${supersededIds.join("`, `")}\` (preserved in history, excluded from active recall)`);
        }
        return textResult(lines.join("\n"));
      } catch (err) {
        return textResult(
          `Failed to save memory: ${err instanceof Error ? err.message : String(err)}`,
          true
        );
      }
    }

    if (name === "palace_recall") {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      const recallCwd = typeof args.cwd === "string" && args.cwd.trim() ? args.cwd.trim() : cwd;
      const roomFilter = typeof args.room === "string" && args.room.trim() ? args.room.trim() : undefined;
      const tierFilter = typeof args.tier === "string" ? (args.tier as MemoryTier) : undefined;
      const kindFilter = typeof args.kind === "string" ? (args.kind as MemoryKind) : undefined;
      const limit = typeof args.limit === "number" ? Math.max(1, Math.min(args.limit, 25)) : 6;
      const briefOnly = args.brief_only === true;
      const includeHistory = args.include_history === true;

      const all = await loadAllMemories();
      const hits = searchMemories(all, {
        query,
        cwd: recallCwd,
        room: roomFilter,
        tier: tierFilter,
        kind: kindFilter,
        limit,
        includeHistory,
        isolateOtherProjects: true,
        config
      });

      if (hits.length === 0) {
        const proj = resolveProjectIdentity(recallCwd);
        return textResult(
          `No matching shared memories found${query ? ` for "${query}"` : ""}${proj ? ` in project "${proj.projectName}"` : ""}. ` +
            "Use `palace_remember` to record key decisions, pitfalls, or project handovers for cross-agent recall."
        );
      }

      // Spaced reinforcement: strengthen active recalled memories against forgetting
      const activeIds = hits.filter((h) => h.memory.status === "active").map((h) => h.memory.id);
      await touchRecalledMemories(activeIds).catch(() => {});

      const proj = resolveProjectIdentity(recallCwd);
      const lines: string[] = [
        `# 🧠 Cross-Agent Memory Recall (${hits.length} hit${hits.length > 1 ? "s" : ""})`,
        ...(proj ? [`Workspace Project: \`${proj.projectName}\` (\`${proj.projectKey}\`)`] : []),
        ""
      ];

      for (const hit of hits) {
        const m = hit.memory;
        const strengthPct = Math.round(hit.strength * 100);
        const badges = [
          m.tier.toUpperCase(),
          m.kind,
          `by:${m.sourceAgent}`,
          `strength:${strengthPct}%`,
          ...(m.status !== "active" ? [`status:${m.status}`] : []),
          ...(hit.promoteSuggested ? ["SUGGEST_PROMOTE"] : [])
        ].join(" | ");

        if (briefOnly) {
          const flat = m.content.replace(/\s+/g, " ").trim();
          const clip = flat.length > 140 ? `${flat.slice(0, 137)}...` : flat;
          lines.push(`- **\`${m.id}\`** [${badges}] **${m.title}** — ${clip}`);
        } else {
          lines.push(`## ${m.title} (\`${m.id}\`)`);
          lines.push(`> ${badges} | Updated: ${m.updatedAt.slice(0, 16).replace("T", " ")} | Recalls: ${m.recallCount + 1}`);
          if (m.room) lines.push(`> Room: \`${m.room}\``);
          if (m.links.length > 0) lines.push(`> Links: ${m.links.map((l) => `[[${l}]]`).join(", ")}`);
          if (m.supersededBy) lines.push(`> Superseded By: \`${m.supersededBy}\``);
          lines.push("");
          lines.push(m.content);
          lines.push("");
        }
      }

      return textResult(lines.join("\n"));
    }

    if (name === "palace_memory_manage") {
      const action = String(args.action || "").trim();
      try {
        if (action === "stats") {
          const stats = await computeMemoryStats();
          return textResult(JSON.stringify(stats, null, 2));
        }

        if (action === "graph") {
          const id = String(args.id || "").trim();
          const all = await loadAllMemories();
          if (!id) {
            return textResult(
              `Missing required parameter "id" for action="graph". Available active IDs: ${all
                .filter((m) => m.status === "active")
                .slice(0, 10)
                .map((m) => m.id)
                .join(", ")}`,
              true
            );
          }
          const hood = queryMemoryNeighborhood(all, id);
          if (!hood.center) {
            return textResult(`Memory "${id}" not found.`, true);
          }
          const lines = [
            `# 🌌 Memory Knowledge Graph Neighborhood: ${hood.center.title} (\`${hood.center.id}\`)`,
            `- Tier: \`${hood.center.tier}\` | Kind: \`${hood.center.kind}\` | Status: \`${hood.center.status}\``
          ];
          if (hood.supersedesChain.length > 0) {
            lines.push("## Evolution / Supersede Chain");
            for (const s of hood.supersedesChain) {
              lines.push(`- [${s.direction.toUpperCase()}] \`${s.id}\` (${s.status}) — ${s.title}`);
            }
          }
          if (hood.linkedMemories.length > 0) {
            lines.push("## Connected Memories ([[wikilinks]])");
            for (const l of hood.linkedMemories) {
              lines.push(`- \`${l.id}\` [${l.tier}/${l.status}] — ${l.title}`);
            }
          }
          if (hood.externalLinks.length > 0) {
            lines.push(`## Linked Capabilities / Entities: ${hood.externalLinks.map((x) => `\`${x}\``).join(", ")}`);
          }
          return textResult(lines.join("\n"));
        }

        if (action === "timeline") {
          const all = await loadAllMemories();
          const limit = typeof args.limit === "number" ? Math.max(1, Math.min(args.limit, 40)) : 15;
          const proj =
            typeof args.cwd === "string" && args.cwd.trim()
              ? resolveProjectIdentity(args.cwd.trim())
              : null;
          const filtered = proj
            ? all.filter((m) => m.projectKey === proj.projectKey || m.tier === "evergreen")
            : all;
          const lines = [
            `# 🕰️ Cross-Agent Memory Timeline (${Math.min(limit, filtered.length)}/${filtered.length})`,
            ""
          ];
          for (const m of filtered.slice(0, limit)) {
            const pct = Math.round(computeMemoryStrength(m) * 100);
            lines.push(
              `- ${m.updatedAt.slice(0, 16).replace("T", " ")} | \`${m.id}\` [${m.tier}/${m.kind}/${m.status}] by \`${m.sourceAgent}\` (${pct}%) — **${m.title}**` +
                (m.supersededBy ? ` → superseded by \`${m.supersededBy}\`` : "")
            );
          }
          return textResult(lines.join("\n"));
        }

        const id = String(args.id || "").trim();
        if (!id) return textResult(`Missing required parameter "id" for action="${action}".`, true);

        const res = await manageMemoryRecord({
          action: action as "promote" | "supersede" | "archive" | "restore" | "link" | "delete",
          id,
          targetTier: typeof args.target_tier === "string" ? (args.target_tier as MemoryTier) : undefined,
          room: typeof args.room === "string" ? args.room : undefined,
          linkTo: typeof args.link_to === "string" ? args.link_to : undefined,
          replacementTitle:
            typeof args.replacement_title === "string" ? args.replacement_title : undefined,
          replacementContent:
            typeof args.replacement_content === "string" ? args.replacement_content : undefined,
          sourceAgent: typeof args.source_agent === "string" ? args.source_agent : "mcp-agent"
        });

        if (res.deleted) {
          return textResult(`✓ Permanently deleted memory \`${res.memory.id}\` ("${res.memory.title}").`);
        }

        return textResult(
          `✓ Memory governance "${action}" applied on \`${res.memory.id}\` (tier=\`${res.memory.tier}\`, status=\`${res.memory.status}\`, file=\`${res.memory.filePath}\`).` +
            (res.related ? ` Related updated: \`${res.related.id}\` (status=\`${res.related.status}\`).` : "")
        );
      } catch (err) {
        return textResult(
          `Memory governance failed: ${err instanceof Error ? err.message : String(err)}`,
          true
        );
      }
    }

    return textResult(`Unknown SkillPalace tool: ${name}`, true);
  });

  return { server, pool };
}

export async function startPalaceStdioServer(options: PalaceServerOptions = {}): Promise<void> {
  const { server, pool } = createPalaceMcpServer(options);
  const transport = new StdioServerTransport();

  const cleanup = async () => {
    await pool.shutdownAll();
    process.exit(0);
  };
  process.once("SIGINT", () => void cleanup());
  process.once("SIGTERM", () => void cleanup());

  await server.connect(transport);
}
