import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { loadPalaceState } from "../core/store.js";
import { resolvePalaceLaunchSpec } from "./engine.js";

export interface VerifyCheckItem {
  name: string;
  passed: boolean;
  elapsedMs: number;
  detail: string;
}

export interface VerifyReport {
  verifiedAt: string;
  allPassed: boolean;
  checks: VerifyCheckItem[];
}

export interface VerifyOptions {
  /** Optional MCP server ID to lazily introspect (and optionally invoke). */
  probeMcpId?: string;
  /** Optional safe read-only tool name on probeMcpId to actually invoke end-to-end. */
  probeToolName?: string;
  /** Arguments for probeToolName. */
  probeToolArgs?: Record<string, unknown>;
  /** Optional Skill ID to draw from the Vault and verify content. */
  probeSkillId?: string;
}

/**
 * Live end-to-end verification harness: spawns the real `skill-palace serve` stdio MCP gateway
 * and exercises L0 -> L1 -> L2 -> L3 against the real palace state and downstream MCP server.
 */
export async function runPalaceVerify(options: VerifyOptions = {}): Promise<VerifyReport> {
  const checks: VerifyCheckItem[] = [];
  const state = await loadPalaceState();
  const launch = resolvePalaceLaunchSpec();

  const client = new Client({ name: "skill-palace-verifier", version: "0.1.0" }, { capabilities: {} });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === "string") env[k] = v;
  }

  const transport = new StdioClientTransport({
    command: launch.command,
    args: launch.args,
    env
  });

  async function runCheck(name: string, fn: () => Promise<string>): Promise<void> {
    const t0 = performance.now();
    try {
      const detail = await fn();
      checks.push({ name, passed: true, elapsedMs: Math.round(performance.now() - t0), detail });
    } catch (err) {
      checks.push({
        name,
        passed: false,
        elapsedMs: Math.round(performance.now() - t0),
        detail: err instanceof Error ? err.message : String(err)
      });
    }
  }

  try {
    await runCheck("Gateway Stdio Handshake & 12 Meta-Tools", async () => {
      await client.connect(transport);
      const res = await client.listTools();
      if (res.tools.length !== 12) {
        throw new Error(`Expected 12 meta-tools, got ${res.tools.length}`);
      }
      const names = res.tools.map((t) => t.name);
      for (const req of ["palace_scout", "palace_evolve", "palace_remember", "palace_recall", "palace_memory_manage"]) {
        if (!names.includes(req)) {
          throw new Error(`Missing required meta-tool: ${req}`);
        }
      }
      const enterTool = res.tools.find((t) => t.name === "palace_enter");
      if (!enterTool?.description?.includes("Valid rooms:")) {
        throw new Error("palace_enter description missing dynamic room list");
      }
      return `Connected cleanly; 12 meta-tools exposed (${names.join(", ")})`;
    });

    await runCheck("L0 Palace Lobby Floorplan", async () => {
      const res = await client.callTool({ name: "palace_lobby", arguments: {} });
      const text = JSON.stringify(res);
      if (!text.includes("Rooms (Wings)")) throw new Error("Lobby missing Rooms section");
      return `Lobby rendered (${text.length} chars)`;
    });

    await runCheck("L1 Enter Room & Mnemonic Imagery", async () => {
      const firstRoom = state.rooms.find((r) =>
        Object.values(state.skills).some((s) => s.room === r.id)
      )?.id || "industrial-automation";
      const res = await client.callTool({ name: "palace_enter", arguments: { room: firstRoom } });
      const text = JSON.stringify(res);
      if (!text.includes(firstRoom)) throw new Error(`Failed entering room ${firstRoom}`);
      return `Entered room "${firstRoom}" with mnemonic anchor & shelves`;
    });

    await runCheck("L1 Bilingual Locate Search", async () => {
      const query = state.skills["tia-scl-style"] ? "西门子博途1500梯形图" : Object.keys(state.skills)[0] || "skill";
      const res = await client.callTool({ name: "palace_locate", arguments: { query, limit: 5 } });
      const text = JSON.stringify(res);
      if (!text.includes("Search Results")) throw new Error("Search returned unexpected format");
      return `Query "${query}" returned ranked hits`;
    });

    await runCheck("L1 Walk Memory Palace Route", async () => {
      const res = await client.callTool({ name: "palace_walk_route", arguments: {} });
      const text = JSON.stringify(res);
      if (!text.includes("Journey")) throw new Error("Walk route response invalid");
      return `Listed ${(state.journeys || []).length} Memory Palace journeys`;
    });

    await runCheck("Shared Memory Vault Stats & Recall Probe", async () => {
      const statsRes = await client.callTool({
        name: "palace_memory_manage",
        arguments: { action: "stats" }
      });
      const statsText = JSON.stringify(statsRes);
      if (statsText.includes("\"isError\":true") || !statsText.includes("memoryDir")) {
        throw new Error(`Memory stats probe failed: ${statsText.slice(0, 200)}`);
      }
      const recallRes = await client.callTool({
        name: "palace_recall",
        arguments: { limit: 3, brief_only: true }
      });
      if (JSON.stringify(recallRes).includes("\"isError\":true")) {
        throw new Error("palace_recall probe returned error");
      }
      return "Cross-Agent Shared Memory vault reachable via MCP";
    });

    const targetSkillId =
      options.probeSkillId ||
      Object.values(state.skills).find((s) => s.vaulted)?.id ||
      Object.keys(state.skills)[0];

    if (targetSkillId) {
      await runCheck(`L2 Draw Skill (${targetSkillId})`, async () => {
        const res = await client.callTool({
          name: "palace_draw_skill",
          arguments: { skill_id: targetSkillId }
        });
        const text = JSON.stringify(res);
        if (text.includes("isError\":true") || text.length < 80) {
          throw new Error(`Failed to draw skill ${targetSkillId}: ${text.slice(0, 200)}`);
        }
        return `Drew "${targetSkillId}" successfully (${text.length} chars)`;
      });
    }

    if (options.probeMcpId && state.mcpServers[options.probeMcpId]) {
      const mcpId = options.probeMcpId;
      await runCheck(`L2 Lazy Introspect Downstream MCP (${mcpId})`, async () => {
        const res = await client.callTool({
          name: "palace_inspect_tool",
          arguments: { server_id: mcpId, refresh: true }
        });
        const text = JSON.stringify(res);
        if (text.includes("isError\":true") || text.includes("Failed to lazily connect")) {
          throw new Error(`Downstream MCP ${mcpId} failed introspection: ${text.slice(0, 260)}`);
        }
        return `Lazily booted "${mcpId}" and introspected real tool schemas`;
      });

      if (options.probeToolName) {
        const toolName = options.probeToolName;
        await runCheck(`L3 Live Invoke (${mcpId}::${toolName})`, async () => {
          const res = await client.callTool({
            name: "palace_invoke_tool",
            arguments: {
              server_id: mcpId,
              tool_name: toolName,
              arguments: options.probeToolArgs || {}
            }
          });
          const text = JSON.stringify(res);
          if (text.includes("isError\":true") || text.includes("Error invoking")) {
            throw new Error(`Invocation failed: ${text.slice(0, 260)}`);
          }
          return `Live execution succeeded (${text.slice(0, 140)}...)`;
        });
      }
    }
  } finally {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  }

  return {
    verifiedAt: new Date().toISOString(),
    allPassed: checks.length > 0 && checks.every((c) => c.passed),
    checks
  };
}
