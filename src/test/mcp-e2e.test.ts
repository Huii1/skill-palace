import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cliJsPath = resolve(__dirname, "..", "cli.js");

test("MCP Gateway E2E: L0 lobby -> L1 enter/locate -> L2 draw/inspect -> L3 lazy downstream invoke", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "skill-palace-mcp-e2e-"));
  const fakeHome = join(sandbox, "home");
  const palaceHome = join(sandbox, "palace");
  const mockMcpScript = join(sandbox, "mock-downstream-mcp.mjs");

  // Build a tiny zero-dependency JSON-RPC stdio mock MCP server
  const mockServerCode = `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: msg.params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "mock-calc", version: "1.0.0" }
      }
    }) + "\\n");
  } else if (msg.method === "tools/list") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        tools: [{
          name: "calc_motor_amps",
          description: "Calculate 3-phase motor rated current",
          inputSchema: {
            type: "object",
            properties: { kw: { type: "number" } },
            required: ["kw"]
          }
        }]
      }
    }) + "\\n");
  } else if (msg.method === "tools/call") {
    const kw = Number(msg.params?.arguments?.kw || 0);
    const amps = Number((kw * 2).toFixed(1));
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        content: [{ type: "text", text: JSON.stringify({ kw, ratedAmps: amps }) }]
      }
    }) + "\\n");
  }
});
`;
  await writeFile(mockMcpScript, mockServerCode, "utf8");

  // Seed palace state directly in sandbox palaceHome
  const skillDir = join(palaceHome, "vault", "skills", "industrial-automation", "fa-electrical-calc");
  await mkdir(skillDir, { recursive: true });
  await writeFile(
    join(skillDir, "SKILL.md"),
    "---\nname: fa-electrical-calc\ndescription: Deterministic electrical calculations\n---\n# Electrical Calc\n## Safety Rule\nNever do mental math for motor currents.\n## Steps\nCall calc_motor_amps.\n",
    "utf8"
  );

  const palaceState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    rooms: [
      {
        id: "industrial-automation",
        name: "Industrial & PLC",
        nameZh: "工控殿堂",
        icon: "⚙️",
        description: "PLC and electrical engineering",
        descriptionZh: "工控与电气计算",
        keywords: ["plc", "elec"]
      }
    ],
    skills: {
      "fa-electrical-calc": {
        id: "fa-electrical-calc",
        name: "fa-electrical-calc",
        description: "Deterministic electrical calculations",
        room: "industrial-automation",
        tags: ["elec", "calc"],
        sourceClients: ["antigravity"],
        originalPaths: [],
        activePath: skillDir,
        vaultPath: skillDir,
        pinned: false,
        isSystemBase: false,
        vaulted: true,
        hash: "1234",
        metadataTokens: 60,
        fullTokens: 200,
        hasScripts: false,
        hasReferences: false,
        sections: ["Electrical Calc", "Safety Rule", "Steps"],
        updatedAt: new Date().toISOString()
      }
    },
    mcpServers: {
      fa_elec_calc: {
        id: "fa_elec_calc",
        name: "fa_elec_calc",
        description: "Electrical motor calc server",
        room: "industrial-automation",
        tags: ["elec", "motor"],
        transport: {
          type: "stdio",
          command: process.execPath,
          args: [mockMcpScript]
        },
        sourceClients: ["antigravity"],
        originalIdsByClient: { antigravity: "fa_elec_calc" },
        pinned: false,
        isSystemBase: false,
        tools: [],
        estimatedSchemaTokens: 1400,
        updatedAt: new Date().toISOString()
      }
    },
    combos: [],
    pinnedIds: [],
    managedClients: ["antigravity"]
  };
  await writeFile(join(palaceHome, "palace.json"), JSON.stringify(palaceState, null, 2), "utf8");
  await writeFile(
    join(palaceHome, "config.json"),
    JSON.stringify({ version: 1, autoIngest: false, idleTimeoutMs: 60000 }),
    "utf8"
  );

  const client = new Client({ name: "test-harness", version: "1.0.0" }, { capabilities: {} });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === "string") env[k] = v;
  }
  env.SKILL_PALACE_HOME = palaceHome;
  env.SKILL_PALACE_USER_HOME = fakeHome;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cliJsPath, "serve"],
    env
  });

  try {
    await client.connect(transport);

    // Check exposed meta-tools (strictly 12 compact Memory Palace tools: Skills + MCP + Shared Memory)
    const listed = await client.listTools();
    assert.equal(listed.tools.length, 12);
    const names = listed.tools.map((t) => t.name);
    assert.ok(names.includes("palace_scout"));
    assert.ok(names.includes("palace_evolve"));
    assert.ok(names.includes("palace_remember"));
    assert.ok(names.includes("palace_recall"));
    assert.ok(names.includes("palace_memory_manage"));
    const enterTool = listed.tools.find((t) => t.name === "palace_enter");
    assert.ok(enterTool?.description?.includes("industrial-automation"));

    // L0 Lobby
    const lobby = await client.callTool({ name: "palace_lobby", arguments: {} });
    const lobbyText = JSON.stringify(lobby);
    assert.ok(lobbyText.includes("industrial-automation"));

    // L1 Locate with Chinese query -> matches English skill/MCP via synonyms
    const located = await client.callTool({
      name: "palace_locate",
      arguments: { query: "强电计算电机电流" }
    });
    assert.ok(JSON.stringify(located).includes("fa-electrical-calc"));

    // L2 Draw Skill section
    const drawn = await client.callTool({
      name: "palace_draw_skill",
      arguments: { skill_id: "fa-electrical-calc", section: "Safety Rule" }
    });
    const drawnText = JSON.stringify(drawn);
    assert.ok(drawnText.includes("Never do mental math"));

    // L2 Lazy inspect downstream MCP server tools
    const inspected = await client.callTool({
      name: "palace_inspect_tool",
      arguments: { server_id: "fa_elec_calc", tool_name: "calc_motor_amps" }
    });
    assert.ok(JSON.stringify(inspected).includes("rated current"));

    // L3 Lazy invoke downstream MCP tool
    const invoked = await client.callTool({
      name: "palace_invoke_tool",
      arguments: {
        server_id: "fa_elec_calc",
        tool_name: "calc_motor_amps",
        arguments: { kw: 15 }
      }
    });
    assert.ok(JSON.stringify(invoked).includes("30"));
  } finally {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
    await rm(sandbox, { recursive: true, force: true });
  }
});
