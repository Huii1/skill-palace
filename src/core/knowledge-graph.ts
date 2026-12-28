import { computeMemoryStrength } from "./memory-search.js";
import type { MemoryRecord, PalaceState } from "./types.js";

export type GraphNodeType = "room" | "skill" | "mcp" | "combo" | "memory";

export type GraphEdgeType = "belongs" | "tunnel" | "wikilink" | "supersedes" | "combo";

export interface PalaceGraphNode {
  id: string;
  rawId: string;
  label: string;
  type: GraphNodeType;
  room?: string;
  pinned?: boolean;
  tier?: string;
  kind?: string;
  status?: string;
  strength?: number;
  projectKey?: string;
  degree: number;
}

export interface PalaceGraphEdge {
  source: string;
  target: string;
  type: GraphEdgeType;
  weight: number;
}

export interface PalaceGraphData {
  generatedAt: string;
  nodes: PalaceGraphNode[];
  edges: PalaceGraphEdge[];
  stats: {
    totalNodes: number;
    totalEdges: number;
    byType: Record<GraphNodeType, number>;
    wikilinkEdges: number;
    supersedeEdges: number;
    tunnelEdges: number;
  };
}

/**
 * Build a unified Knowledge Graph connecting Rooms, Skills, MCP Servers, Combos, and Shared Memories
 * via room membership, associative tunnels, Obsidian [[wikilinks]], and Supersede evolution chains.
 */
export function buildPalaceKnowledgeGraph(
  state: PalaceState,
  memories: MemoryRecord[],
  options: {
    room?: string;
    includeSkills?: boolean;
    includeMcps?: boolean;
    includeMemories?: boolean;
    includeSuperseded?: boolean;
    maxCapabilityNodes?: number;
  } = {}
): PalaceGraphData {
  const includeSkills = options.includeSkills !== false;
  const includeMcps = options.includeMcps !== false;
  const includeMemories = options.includeMemories !== false;
  const includeSuperseded = options.includeSuperseded !== false;
  const maxCap = Math.max(20, options.maxCapabilityNodes ?? 120);

  const nodeMap = new Map<string, PalaceGraphNode>();
  const edgeKeys = new Set<string>();
  const edges: PalaceGraphEdge[] = [];

  const addNode = (node: Omit<PalaceGraphNode, "degree">) => {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, { ...node, degree: 0 });
    }
  };

  const addEdge = (source: string, target: string, type: GraphEdgeType, weight = 1) => {
    if (source === target) return;
    if (!nodeMap.has(source) || !nodeMap.has(target)) return;
    const key = type === "supersedes" ? `${source}->${target}:${type}` : [source, target].sort().join("--") + `:${type}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ source, target, type, weight });
    nodeMap.get(source)!.degree += 1;
    nodeMap.get(target)!.degree += 1;
  };

  // 1. Rooms
  for (const r of state.rooms) {
    if (options.room && r.id !== options.room) continue;
    addNode({
      id: `room:${r.id}`,
      rawId: r.id,
      label: `${r.icon} ${r.nameZh || r.name}`,
      type: "room",
      room: r.id
    });
  }

  // 2. Skills & MCPs (prioritize pinned, linked, or room-filtered items so dense vaults remain crisp)
  const capCandidates: Array<{ kind: "skill" | "mcp"; id: string; priority: number }> = [];
  if (includeSkills) {
    for (const s of Object.values(state.skills)) {
      if (options.room && s.room !== options.room) continue;
      const prio = (s.pinned ? 10 : 0) + (s.links?.length || 0) * 3 + (s.mnemonic ? 2 : 0);
      capCandidates.push({ kind: "skill", id: s.id, priority: prio });
    }
  }
  if (includeMcps) {
    for (const m of Object.values(state.mcpServers)) {
      if (options.room && m.room !== options.room) continue;
      const prio = (m.pinned ? 10 : 0) + (m.links?.length || 0) * 3 + (m.tools.length > 0 ? 2 : 0);
      capCandidates.push({ kind: "mcp", id: m.id, priority: prio });
    }
  }
  capCandidates.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const selectedCaps = capCandidates.slice(0, maxCap);

  for (const item of selectedCaps) {
    if (item.kind === "skill") {
      const s = state.skills[item.id];
      addNode({
        id: `skill:${s.id}`,
        rawId: s.id,
        label: s.name,
        type: "skill",
        room: s.room,
        pinned: s.pinned
      });
      addEdge(`skill:${s.id}`, `room:${s.room}`, "belongs", 1);
    } else {
      const m = state.mcpServers[item.id];
      addNode({
        id: `mcp:${m.id}`,
        rawId: m.id,
        label: m.name,
        type: "mcp",
        room: m.room,
        pinned: m.pinned
      });
      addEdge(`mcp:${m.id}`, `room:${m.room}`, "belongs", 1);
    }
  }

  // Associative tunnels between skills and MCPs
  for (const item of selectedCaps) {
    const rec = item.kind === "skill" ? state.skills[item.id] : state.mcpServers[item.id];
    const srcId = `${item.kind}:${rec.id}`;
    for (const link of rec.links || []) {
      const targetId = link.includes(":")
        ? link
        : nodeMap.has(`skill:${link}`)
          ? `skill:${link}`
          : nodeMap.has(`mcp:${link}`)
            ? `mcp:${link}`
            : "";
      if (targetId) addEdge(srcId, targetId, "tunnel", 2);
    }
  }

  // 3. Combos
  for (const c of state.combos) {
    if (options.room && c.room !== options.room) continue;
    const cid = `combo:${c.id}`;
    addNode({
      id: cid,
      rawId: c.id,
      label: c.title,
      type: "combo",
      room: c.room
    });
    addEdge(cid, `room:${c.room}`, "belongs", 1.5);
    for (const sid of c.skills) addEdge(cid, `skill:${sid}`, "combo", 1.5);
    for (const mid of c.mcpServers) addEdge(cid, `mcp:${mid}`, "combo", 1.5);
  }

  // 4. Shared Memories + [[wikilinks]] + Supersede evolution chains
  if (includeMemories) {
    const memById = new Map<string, MemoryRecord>();
    const memByTitleLower = new Map<string, MemoryRecord>();
    const filteredMems = memories.filter((m) => {
      if (!includeSuperseded && m.status !== "active") return false;
      if (options.room && m.room && m.room !== options.room) return false;
      return true;
    });

    for (const m of filteredMems) {
      memById.set(m.id, m);
      memByTitleLower.set(m.title.toLowerCase(), m);
      addNode({
        id: `memory:${m.id}`,
        rawId: m.id,
        label: m.title,
        type: "memory",
        room: m.room,
        tier: m.tier,
        kind: m.kind,
        status: m.status,
        strength: computeMemoryStrength(m),
        projectKey: m.projectKey
      });
      if (m.room) addEdge(`memory:${m.id}`, `room:${m.room}`, "belongs", 1.2);
    }

    for (const m of filteredMems) {
      const srcId = `memory:${m.id}`;
      if (m.supersedes && memById.has(m.supersedes)) {
        addEdge(srcId, `memory:${m.supersedes}`, "supersedes", 2.5);
      }
      for (const link of m.links || []) {
        const clean = link.trim();
        if (!clean) continue;
        if (memById.has(clean)) {
          addEdge(srcId, `memory:${clean}`, "wikilink", 2);
        } else if (memByTitleLower.has(clean.toLowerCase())) {
          addEdge(srcId, `memory:${memByTitleLower.get(clean.toLowerCase())!.id}`, "wikilink", 2);
        } else if (nodeMap.has(`skill:${clean}`)) {
          addEdge(srcId, `skill:${clean}`, "wikilink", 1.8);
        } else if (nodeMap.has(`mcp:${clean}`)) {
          addEdge(srcId, `mcp:${clean}`, "wikilink", 1.8);
        } else if (nodeMap.has(`room:${clean}`)) {
          addEdge(srcId, `room:${clean}`, "wikilink", 1.5);
        }
      }
    }
  }

  const nodes = Array.from(nodeMap.values());
  const byType: Record<GraphNodeType, number> = { room: 0, skill: 0, mcp: 0, combo: 0, memory: 0 };
  for (const n of nodes) byType[n.type] += 1;

  return {
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      byType,
      wikilinkEdges: edges.filter((e) => e.type === "wikilink").length,
      supersedeEdges: edges.filter((e) => e.type === "supersedes").length,
      tunnelEdges: edges.filter((e) => e.type === "tunnel").length
    }
  };
}

/**
 * Auto-WikiLink Entity Weaver:
 * Automatically discovers links to existing memories or palace skills/MCPs mentioned inside a new memory's title/content.
 */
export function discoverAutoWikiLinks(params: {
  title: string;
  content: string;
  selfId?: string;
  existingMemories: MemoryRecord[];
  capabilityIds?: string[];
  maxLinks?: number;
}): string[] {
  const hay = `${params.title}\n${params.content}`.toLowerCase();
  const found = new Set<string>();
  const maxLinks = params.maxLinks ?? 6;

  // 1. Match existing active memory IDs or distinctive titles (>= 4 chars)
  for (const m of params.existingMemories) {
    if (m.id === params.selfId || m.status !== "active") continue;
    if (hay.includes(m.id.toLowerCase())) {
      found.add(m.id);
    } else if (m.title.trim().length >= 4 && hay.includes(m.title.trim().toLowerCase())) {
      found.add(m.id);
    }
    if (found.size >= maxLinks) return Array.from(found);
  }

  // 2. Match distinctive capability IDs (length >= 4 to avoid generic short collisions)
  for (const capId of params.capabilityIds || []) {
    const clean = capId.trim();
    if (clean.length < 4) continue;
    const lower = clean.toLowerCase();
    // Require word-like boundary for ASCII ids
    const escaped = lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[^a-z0-9_-])${escaped}($|[^a-z0-9_-])`, "i");
    if (re.test(hay)) {
      found.add(clean);
      if (found.size >= maxLinks) return Array.from(found);
    }
  }

  return Array.from(found);
}

/**
 * Build a compact 1-hop neighborhood summary for a memory ID (used by `palace_memory_manage(action="graph")`).
 */
export function queryMemoryNeighborhood(
  memories: MemoryRecord[],
  targetId: string
): {
  center?: MemoryRecord;
  supersedesChain: Array<{ id: string; title: string; status: string; direction: "older" | "newer" }>;
  linkedMemories: Array<{ id: string; title: string; tier: string; status: string }>;
  externalLinks: string[];
} {
  const byId = new Map(memories.map((m) => [m.id, m]));
  const center = byId.get(targetId);
  if (!center) {
    return { supersedesChain: [], linkedMemories: [], externalLinks: [] };
  }

  const supersedesChain: Array<{ id: string; title: string; status: string; direction: "older" | "newer" }> = [];
  // Walk older
  let cur: MemoryRecord | undefined = center;
  const seen = new Set<string>([center.id]);
  while (cur?.supersedes && !seen.has(cur.supersedes)) {
    const older = byId.get(cur.supersedes);
    if (!older) break;
    seen.add(older.id);
    supersedesChain.push({ id: older.id, title: older.title, status: older.status, direction: "older" });
    cur = older;
  }
  // Walk newer
  cur = center;
  while (cur?.supersededBy && !seen.has(cur.supersededBy)) {
    const newer = byId.get(cur.supersededBy);
    if (!newer) break;
    seen.add(newer.id);
    supersedesChain.push({ id: newer.id, title: newer.title, status: newer.status, direction: "newer" });
    cur = newer;
  }

  const linkedIds = new Set<string>();
  const externalLinks: string[] = [];
  for (const link of center.links || []) {
    if (byId.has(link)) linkedIds.add(link);
    else externalLinks.push(link);
  }
  // Inbound backlinks
  for (const m of memories) {
    if (m.id !== center.id && (m.links || []).includes(center.id)) {
      linkedIds.add(m.id);
    }
  }

  const linkedMemories = Array.from(linkedIds)
    .map((id) => byId.get(id)!)
    .filter(Boolean)
    .map((m) => ({ id: m.id, title: m.title, tier: m.tier, status: m.status }));

  return { center, supersedesChain, linkedMemories, externalLinks };
}
