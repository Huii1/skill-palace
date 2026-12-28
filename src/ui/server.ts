import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { getAllClientAdapters } from "../adapters/clients.js";
import { buildPalaceKnowledgeGraph } from "../core/knowledge-graph.js";
import {
  buildAssociativeLinks,
  computeMemoryHealth,
  generateDefaultJourneys,
  PALACE_ARCHITECTURES
} from "../core/loci.js";
import { computeMemoryStrength, searchMemories } from "../core/memory-search.js";
import {
  computeMemoryStats,
  ensureMemoryVaultDirs,
  loadAllMemories,
  manageMemoryRecord,
  saveMemory
} from "../core/memory-store.js";
import { importLegacyMemories, syncMemoryRepo } from "../core/memory-sync.js";
import { evolveFromGitHubRepo, scoutGitHubCapabilities } from "../core/scout.js";
import { searchPalace } from "../core/search.js";
import { auditPalaceSecurity } from "../core/security-audit.js";
import {
  loadPalaceConfig,
  loadPalaceState,
  loadUsageMemory,
  recordRecallReview,
  savePalaceState
} from "../core/store.js";
import { computeAutoHotPocketRecommendations, loadTelemetry } from "../core/telemetry.js";
import { computeTokenAudit } from "../core/token-audit.js";
import type { MemoryKind, MemoryTier, PalaceArchitectureId, PalaceJourney } from "../core/types.js";
import { listBackups, restoreBackup } from "../sync/backup.js";
import { fixPalaceIssues, runPalaceDoctor } from "../sync/doctor.js";
import {
  applyPalace,
  moveItemToRoom,
  resolvePalaceLaunchSpec,
  scanAllClients,
  setPinStatus
} from "../sync/engine.js";
import { runEcosystemUpdate } from "../sync/updater.js";
import { renderPalaceUiHtml } from "./html.js";

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

export async function startPalaceUiServer(port = 4789): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const html = renderPalaceUiHtml();

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      const pathname = url.pathname;

      if (req.method === "GET" && pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      if (req.method === "GET" && pathname === "/favicon.ico") {
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#182235"/><rect x="4" y="4" width="56" height="56" rx="11" fill="none" stroke="#D8AE63" stroke-width="3"/><text x="32" y="43" font-size="30" text-anchor="middle" fill="#F3D28B" font-family="Georgia,serif" font-weight="700">宫</text></svg>';
        res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
        res.end(svg);
        return;
      }

      if (req.method === "GET" && pathname === "/api/state") {
        const [state, usage, rawMemories, sharedMemoryStats] = await Promise.all([
          loadPalaceState(),
          loadUsageMemory(),
          loadAllMemories().catch(() => []),
          computeMemoryStats().catch(() => null)
        ]);
        if (!state.journeys || state.journeys.length === 0) {
          state.journeys = generateDefaultJourneys(state.skills, state.mcpServers, []);
        }
        const detectedClients = getAllClientAdapters()
          .filter((a) => a.isInstalled())
          .map((a) => a.id);
        const audit = computeTokenAudit(state, detectedClients);
        const memoryHealth = computeMemoryHealth(state, usage);
        const links = buildAssociativeLinks(state);
        const sharedMemories = rawMemories.map((m) => ({
          ...m,
          strength: computeMemoryStrength(m),
          promoteSuggested: m.tier === "episodic" && m.status === "active" && m.recallCount >= 3
        }));

        sendJson(res, 200, {
          state,
          audit,
          detectedClients,
          architectures: PALACE_ARCHITECTURES,
          memoryHealth,
          links,
          usageCounts: usage.itemCounts,
          sharedMemories,
          sharedMemoryStats
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/memories") {
        const q = url.searchParams.get("q") || "";
        const tier = (url.searchParams.get("tier") || undefined) as MemoryTier | undefined;
        const room = url.searchParams.get("room") || undefined;
        const agent = url.searchParams.get("agent") || undefined;
        const includeHistory = url.searchParams.get("includeHistory") === "true";
        const [all, stats, config] = await Promise.all([
          loadAllMemories(),
          computeMemoryStats(),
          loadPalaceConfig()
        ]);
        const hits = searchMemories(all, {
          query: q,
          tier,
          room,
          agent,
          includeHistory,
          isolateOtherProjects: false,
          limit: 50,
          config
        });
        sendJson(res, 200, {
          stats,
          memories: hits.map((h) => ({
            ...h.memory,
            strength: h.strength,
            score: h.score,
            promoteSuggested: h.promoteSuggested
          }))
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/memories") {
        const body = await readJsonBody(req);
        const title = String(body.title || "").trim();
        const content = String(body.content || "").trim();
        if (!title || !content) {
          sendJson(res, 400, { error: "Title and content are required" });
          return;
        }
        const saved = await saveMemory({
          id: typeof body.id === "string" && body.id.trim() ? body.id.trim() : undefined,
          title,
          content,
          tier: typeof body.tier === "string" ? (body.tier as MemoryTier) : undefined,
          kind: typeof body.kind === "string" ? (body.kind as MemoryKind) : undefined,
          room: typeof body.room === "string" && body.room.trim() ? body.room.trim() : undefined,
          cwd: typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : undefined,
          sourceAgent:
            typeof body.sourceAgent === "string" && body.sourceAgent.trim()
              ? body.sourceAgent.trim()
              : "human-ui",
          supersedes:
            typeof body.supersedes === "string" && body.supersedes.trim()
              ? body.supersedes.trim()
              : undefined,
          tags: Array.isArray(body.tags)
            ? body.tags.map(String)
            : typeof body.tags === "string"
              ? body.tags.split(/[,;\s]+/).filter(Boolean)
              : undefined,
          importance: typeof body.importance === "number" ? body.importance : undefined
        });
        sendJson(res, 200, saved);
        return;
      }

      if (req.method === "POST" && pathname === "/api/memories/action") {
        const body = await readJsonBody(req);
        const resObj = await manageMemoryRecord({
          action: String(body.action || "") as "promote" | "supersede" | "archive" | "restore" | "link" | "delete",
          id: String(body.id || ""),
          targetTier: typeof body.targetTier === "string" ? (body.targetTier as MemoryTier) : undefined,
          room: typeof body.room === "string" ? body.room : undefined,
          linkTo: typeof body.linkTo === "string" ? body.linkTo : undefined,
          replacementTitle:
            typeof body.replacementTitle === "string" ? body.replacementTitle : undefined,
          replacementContent:
            typeof body.replacementContent === "string" ? body.replacementContent : undefined,
          sourceAgent: "human-ui"
        });
        sendJson(res, 200, resObj);
        return;
      }

      if (req.method === "POST" && pathname === "/api/memories/import") {
        const body = await readJsonBody(req);
        const report = await importLegacyMemories({
          includeClaude: true,
          cwd: typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : process.cwd()
        });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/memories/sync") {
        const body = await readJsonBody(req);
        const report = await syncMemoryRepo({
          remote: typeof body.remote === "string" && body.remote.trim() ? body.remote.trim() : undefined,
          message: typeof body.message === "string" && body.message.trim() ? body.message.trim() : undefined
        });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/memories/open-dir") {
        const dir = await ensureMemoryVaultDirs();
        if (process.platform === "win32") {
          spawn("explorer", [dir], { detached: true, stdio: "ignore" }).unref();
        } else if (process.platform === "darwin") {
          spawn("open", [dir], { detached: true, stdio: "ignore" }).unref();
        } else {
          spawn("xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
        }
        sendJson(res, 200, { opened: dir });
        return;
      }

      if (req.method === "GET" && pathname === "/api/search") {
        const q = url.searchParams.get("q") || "";
        const room = url.searchParams.get("room") || undefined;
        const [state, config, usage] = await Promise.all([
          loadPalaceState(),
          loadPalaceConfig(),
          loadUsageMemory()
        ]);
        const hits = searchPalace(state, q, { room, limit: 16, config, usage });
        sendJson(res, 200, { query: q, hits });
        return;
      }

      if (req.method === "GET" && pathname === "/api/skill") {
        const id = url.searchParams.get("id") || "";
        const state = await loadPalaceState();
        const skill = state.skills[id];
        if (!skill) {
          sendJson(res, 404, { error: `Skill "${id}" not found` });
          return;
        }
        const mdPath = join(skill.activePath, "SKILL.md");
        const content = existsSync(mdPath) ? await readFile(mdPath, "utf8") : "(SKILL.md not found)";
        sendJson(res, 200, {
          id: skill.id,
          name: skill.name,
          room: skill.room,
          mnemonic: skill.mnemonic || "",
          links: skill.links || [],
          content
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/backups") {
        const backups = await listBackups();
        sendJson(res, 200, { backups });
        return;
      }

      if (req.method === "GET" && pathname === "/api/doctor") {
        const report = await runPalaceDoctor();
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/doctor/fix") {
        const body = await readJsonBody(req);
        const report = await fixPalaceIssues({ dryRun: body.dryRun === true });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "GET" && pathname === "/api/audit") {
        const state = await loadPalaceState();
        const report = await auditPalaceSecurity(state, { pin: false });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/audit/pin") {
        const state = await loadPalaceState();
        const report = await auditPalaceSecurity(state, { pin: true });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "GET" && pathname === "/api/updates") {
        const report = await runEcosystemUpdate({ apply: false });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/updates/apply") {
        const body = await readJsonBody(req);
        const filterIds = Array.isArray(body.ids) ? body.ids.map(String) : undefined;
        const report = await runEcosystemUpdate({ apply: true, filterIds });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "GET" && pathname === "/api/graph") {
        const [state, memories] = await Promise.all([loadPalaceState(), loadAllMemories()]);
        const room = url.searchParams.get("room") || undefined;
        const graph = buildPalaceKnowledgeGraph(state, memories, {
          room: room && room !== "all" ? room : undefined,
          includeSuperseded: url.searchParams.get("history") !== "false"
        });
        sendJson(res, 200, graph);
        return;
      }

      if (req.method === "GET" && pathname === "/api/telemetry") {
        const [state, usage, telemetry] = await Promise.all([
          loadPalaceState(),
          loadUsageMemory(),
          loadTelemetry()
        ]);
        const recommendations = computeAutoHotPocketRecommendations(state, usage);
        sendJson(res, 200, { telemetry, recommendations });
        return;
      }

      if (req.method === "GET" && pathname === "/api/scout") {
        const q = url.searchParams.get("q") || "";
        const kind = (url.searchParams.get("kind") || "all") as "all" | "mcp" | "skill";
        if (!q.trim()) {
          sendJson(res, 400, { error: "Missing query parameter q" });
          return;
        }
        const state = await loadPalaceState();
        const report = await scoutGitHubCapabilities(q, state, { kind, limit: 8 });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "GET" && pathname === "/api/mcp-snippet") {
        const spec = resolvePalaceLaunchSpec();
        sendJson(res, 200, {
          mcpServers: {
            "skill-palace": {
              command: spec.command,
              args: spec.args
            }
          }
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/evolve") {
        const body = await readJsonBody(req);
        const repo = String(body.repo || "").trim();
        const room = typeof body.room === "string" && body.room.trim() ? body.room.trim() : undefined;
        const mode = (body.mode === "mcp" || body.mode === "skill" ? body.mode : "auto") as "auto" | "skill" | "mcp";
        const resObj = await evolveFromGitHubRepo(repo, { room, mode });
        sendJson(res, 200, resObj);
        return;
      }

      if (req.method === "POST" && pathname === "/api/scan") {
        const result = await scanAllClients({ save: true });
        sendJson(res, 200, {
          detectedClients: result.detectedClients,
          newlyDiscoveredSkills: result.newlyDiscoveredSkills,
          newlyDiscoveredMcps: result.newlyDiscoveredMcps,
          audit: result.audit
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/move") {
        const body = await readJsonBody(req);
        const result = await moveItemToRoom(String(body.id || ""), String(body.room || ""));
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/pin") {
        const body = await readJsonBody(req);
        const result = await setPinStatus(String(body.id || ""), Boolean(body.pinned));
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/architecture") {
        const body = await readJsonBody(req);
        const arch = String(body.architecture || "florentine") as PalaceArchitectureId;
        const valid = PALACE_ARCHITECTURES.some((a) => a.id === arch);
        if (!valid) {
          sendJson(res, 400, { error: `Unknown architecture: ${arch}` });
          return;
        }
        const state = await loadPalaceState();
        state.architecture = arch;
        await savePalaceState(state);
        sendJson(res, 200, { architecture: arch });
        return;
      }

      if (req.method === "POST" && pathname === "/api/mnemonic") {
        const body = await readJsonBody(req);
        const targetType = String(body.targetType || "room");
        const id = String(body.id || "");
        const mnemonic = String(body.mnemonic || "").trim();
        const state = await loadPalaceState();

        if (targetType === "room") {
          const room = state.rooms.find((r) => r.id === id);
          if (!room) {
            sendJson(res, 404, { error: `Room "${id}" not found` });
            return;
          }
          room.mnemonic = mnemonic;
        } else if (state.skills[id]) {
          state.skills[id].mnemonic = mnemonic;
        } else if (state.mcpServers[id]) {
          state.mcpServers[id].mnemonic = mnemonic;
        } else {
          sendJson(res, 404, { error: `Target "${id}" not found` });
          return;
        }
        await savePalaceState(state);
        sendJson(res, 200, { targetType, id, mnemonic });
        return;
      }

      if (req.method === "POST" && pathname === "/api/link") {
        const body = await readJsonBody(req);
        const fromId = String(body.from || "").trim();
        const toId = String(body.to || "").trim();
        const remove = body.remove === true;
        if (!fromId || !toId || fromId === toId) {
          sendJson(res, 400, { error: "Invalid link endpoints" });
          return;
        }
        const state = await loadPalaceState();
        const toggleLink = (id: string, peer: string) => {
          const item = state.skills[id] || state.mcpServers[id];
          if (!item) return;
          const set = new Set(item.links || []);
          if (remove) set.delete(peer);
          else set.add(peer);
          item.links = Array.from(set);
        };
        toggleLink(fromId, toId);
        toggleLink(toId, fromId);
        await savePalaceState(state);
        sendJson(res, 200, { from: fromId, to: toId, removed: remove });
        return;
      }

      if (req.method === "POST" && pathname === "/api/journey") {
        const body = await readJsonBody(req);
        const state = await loadPalaceState();
        if (body.deleteId) {
          state.journeys = (state.journeys || []).filter((j) => j.id !== String(body.deleteId));
          await savePalaceState(state);
          sendJson(res, 200, { deleted: body.deleteId });
          return;
        }

        const title = String(body.title || "").trim();
        const stationsRaw = Array.isArray(body.stations) ? body.stations : [];
        if (!title || stationsRaw.length === 0) {
          sendJson(res, 400, { error: "Journey requires title and at least 1 station" });
          return;
        }
        const newJourney: PalaceJourney = {
          id: `journey-custom-${Date.now().toString(36)}`,
          title,
          description: String(body.description || "用户自定义记忆宫殿漫游路线"),
          mnemonicStory: String(body.mnemonicStory || "沿着选定站点依次推门取宝！"),
          stations: stationsRaw.map((st, idx) => {
            const s = st as Record<string, unknown>;
            return {
              step: idx + 1,
              title: String(s.title || `第 ${idx + 1} 站`),
              room: String(s.room || "inbox"),
              skills: Array.isArray(s.skills) ? s.skills.map(String) : [],
              mcpServers: Array.isArray(s.mcpServers) ? s.mcpServers.map(String) : [],
              mnemonicCue: String(s.mnemonicCue || "")
            };
          }),
          autoGenerated: false
        };
        state.journeys = [newJourney, ...(state.journeys || [])];
        await savePalaceState(state);
        sendJson(res, 200, { journey: newJourney });
        return;
      }

      if (req.method === "POST" && pathname === "/api/review") {
        const body = await readJsonBody(req);
        const itemType = body.itemType === "mcp" ? "mcp" : "skill";
        const itemId = String(body.itemId || "");
        const prompt = String(body.prompt || "").trim();
        const manualSuccess = typeof body.success === "boolean" ? body.success : undefined;

        const [state, config, usage] = await Promise.all([
          loadPalaceState(),
          loadPalaceConfig(),
          loadUsageMemory()
        ]);

        let hits = prompt ? searchPalace(state, prompt, { limit: 5, config, usage }) : [];
        const aiHitRank = hits.findIndex(
          (h) => h.id === itemId || h.serverId === itemId
        );
        const aiMatched = aiHitRank >= 0 && aiHitRank < 3;
        const success = manualSuccess !== undefined ? manualSuccess : aiMatched;

        const reviewState = await recordRecallReview(itemType, itemId, success);
        sendJson(res, 200, {
          itemId,
          aiMatched,
          aiHitRank: aiHitRank >= 0 ? aiHitRank + 1 : null,
          topHits: hits.slice(0, 3),
          reviewState
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/apply-preview") {
        const report = await applyPalace({ dryRun: true });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/apply") {
        const body = await readJsonBody(req);
        const preserveCompat = body.preserveHeadlessMcpCompat === true ? true : undefined;
        const report = await applyPalace({
          dryRun: false,
          preserveHeadlessMcpCompat: preserveCompat,
          reason: "ui-apply"
        });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && pathname === "/api/restore") {
        const body = await readJsonBody(req);
        const backupId = typeof body.backupId === "string" && body.backupId.trim() ? body.backupId.trim() : undefined;
        const restored = await restoreBackup(backupId);
        const state = await loadPalaceState();
        state.managedClients = [];
        for (const s of Object.values(state.skills)) {
          s.vaulted = false;
          if (s.originalPaths[0]) s.activePath = s.originalPaths[0];
        }
        await savePalaceState(state);
        sendJson(res, 200, {
          backupId: restored.manifest.id,
          restoredFiles: restored.restoredFiles,
          restoredSkills: restored.restoredSkills
        });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: msg });
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, "127.0.0.1", () => resolveListen());
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}`;
  return {
    url,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      })
  };
}
