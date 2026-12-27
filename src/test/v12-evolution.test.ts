import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getAllClientAdapters } from "../adapters/clients.js";
import { DEFAULT_ROOMS } from "../core/classifier.js";
import { evaluateReflex, sanitizePromptForReflex } from "../core/reflex.js";
import { extractMcpLaunchFromRepoContent } from "../core/scout.js";
import { createDefaultConfig, createDefaultState, createDefaultUsage } from "../core/store.js";
import type { PalaceState } from "../core/types.js";
import { createPalaceMcpServer } from "../mcp/server.js";

function buildMockState(): PalaceState {
  const state = createDefaultState();
  state.rooms = DEFAULT_ROOMS;
  state.skills["wechat-miniprogram-skill"] = {
    id: "wechat-miniprogram-skill",
    name: "WeChat MiniProgram Skill",
    description: "Build and debug WeChat miniprogram pages, skyline wxss and wechat APIs",
    room: "frontend-miniapp",
    tags: ["wechat", "miniprogram", "小程序", "微信"],
    sourceClients: ["antigravity"],
    originalPaths: ["/tmp/wechat"],
    activePath: "/tmp/wechat",
    pinned: false,
    isSystemBase: false,
    vaulted: true,
    hash: "abc",
    metadataTokens: 60,
    fullTokens: 400,
    hasScripts: false,
    hasReferences: false,
    sections: [],
    updatedAt: new Date().toISOString()
  };
  state.skills["tia-scl-style"] = {
    id: "tia-scl-style",
    name: "Siemens TIA Portal SCL & LAD Style",
    description: "Siemens S7-1500 TIA Portal 博途电气程序与梯形图规范",
    room: "industrial-automation",
    tags: ["siemens", "tia", "博途", "plc", "电气"],
    sourceClients: ["antigravity"],
    originalPaths: ["/tmp/tia"],
    activePath: "/tmp/tia",
    pinned: false,
    isSystemBase: false,
    vaulted: true,
    hash: "def",
    metadataTokens: 60,
    fullTokens: 500,
    hasScripts: false,
    hasReferences: false,
    sections: [],
    updatedAt: new Date().toISOString()
  };
  return state;
}

test("v1.2 Reflex Engine: strips Windows/POSIX paths and prevents xwechat_files false-positives", () => {
  const state = buildMockState();
  const config = createDefaultConfig();
  const usage = createDefaultUsage();

  // Regression test for real-world bug: pasting a WeChat file path must NOT trigger frontend-miniapp!
  const pathPrompt =
    "C:\\Users\\alice\\xwechat_files\\wxid_example12345\\msg\\file\\2026-12 好了 我放在这个文件夹内 你帮我看看行不行";
  const cleaned = sanitizePromptForReflex(pathPrompt);
  assert.ok(!cleaned.includes("xwechat"), `Expected path stripped, got: ${cleaned}`);
  assert.ok(!cleaned.includes("wxid_"), `Expected wxid stripped, got: ${cleaned}`);

  const dec1 = evaluateReflex(pathPrompt, state, config, usage);
  assert.equal(dec1.triggered, false, `Path paste should not misfire reflex, got: ${dec1.message}`);

  // Chitchat / status follow-ups must stay silent
  for (const chat of ["卡住了吗", "视频呢", "好的谢谢", "晚安", "https://example.com/wechat/abc"]) {
    const d = evaluateReflex(chat, state, config, usage);
    assert.equal(d.triggered, false, `Expected silent reflex for "${chat}", got mode=${d.mode}`);
  }

  // Real domain task MUST still fire immediately
  const plcDecision = evaluateReflex("帮我画一个博途 S7-1500 电气程序", state, config, usage);
  assert.equal(plcDecision.triggered, true);
  assert.equal(plcDecision.mode, "local-hit");
  assert.equal(plcDecision.room, "industrial-automation");

  // Missing external platform MUST fire scout-gap
  const feishuDecision = evaluateReflex("帮我接入飞书多维表格同步数据", state, config, usage);
  assert.equal(feishuDecision.triggered, true);
  assert.equal(feishuDecision.mode, "scout-gap");
});

test("v1.2 Scout MCP Parser: extracts npx, uvx, and JSON mcpServers configs from README", () => {
  const jsonReadme = `
# Playwright MCP
\`\`\`json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest"],
      "env": { "PW_HEADLESS": "1" }
    }
  }
}
\`\`\`
`;
  const parsed1 = extractMcpLaunchFromRepoContent("playwright-mcp", jsonReadme);
  assert.ok(parsed1);
  assert.equal(parsed1.id, "playwright");
  assert.equal(parsed1.command, "npx");
  assert.deepEqual(parsed1.args, ["@playwright/mcp@latest"]);
  assert.deepEqual(parsed1.envKeys, ["PW_HEADLESS"]);
  assert.equal(parsed1.source, "mcp-json-block");

  const uvxReadme = `Run directly via \`uvx mcp-server-sqlite --db-path test.db\``;
  const parsed2 = extractMcpLaunchFromRepoContent("sqlite-mcp", uvxReadme);
  assert.ok(parsed2);
  assert.equal(parsed2.command, "uvx");
  assert.equal(parsed2.args[0], "mcp-server-sqlite");
  assert.equal(parsed2.source, "uvx-readme");

  const pkgFallback = extractMcpLaunchFromRepoContent(
    "my-mcp",
    "# No code snippet",
    JSON.stringify({ name: "@acme/my-mcp", bin: { "my-mcp": "./dist/cli.js" } })
  );
  assert.ok(pkgFallback);
  assert.equal(pkgFallback.command, "npx");
  assert.deepEqual(pkgFallback.args, ["-y", "@acme/my-mcp"]);
  assert.equal(pkgFallback.source, "package-json");
});

test("v1.2 Adapters: Trae, Cline, and Roo Code sandbox detection & MCP injection", async () => {
  const prevHome = process.env.SKILL_PALACE_HOME;
  const prevUserHome = process.env.SKILL_PALACE_USER_HOME;
  const sandbox = await mkdtemp(join(tmpdir(), "sp-v12-clients-"));
  const fakeHome = join(sandbox, "home");
  const fakePalace = join(sandbox, "palace");

  try {
    process.env.SKILL_PALACE_HOME = fakePalace;
    process.env.SKILL_PALACE_USER_HOME = fakeHome;

    await mkdir(join(fakeHome, ".trae"), { recursive: true });
    await mkdir(join(fakeHome, ".cline"), { recursive: true });
    await mkdir(join(fakeHome, ".roo"), { recursive: true });
    await writeFile(join(fakeHome, ".trae", "mcp.json"), JSON.stringify({ mcpServers: {} }), "utf8");
    await writeFile(join(fakeHome, ".cline", "mcp_settings.json"), JSON.stringify({ mcpServers: {} }), "utf8");
    await writeFile(join(fakeHome, ".roo", "mcp.json"), JSON.stringify({ mcpServers: {} }), "utf8");

    const adapters = getAllClientAdapters();
    const ids = adapters.map((a) => a.id);
    assert.ok(ids.includes("trae"));
    assert.ok(ids.includes("cline"));
    assert.ok(ids.includes("roo-code"));
    assert.equal(adapters.length, 10);

    for (const id of ["trae", "cline", "roo-code"] as const) {
      const adapter = adapters.find((a) => a.id === id)!;
      assert.equal(adapter.isInstalled(), true, `Expected ${id} detected`);
      const preview = await adapter.applyMcpAndRule({
        dryRun: false,
        launchSpec: { command: "node", args: ["cli.js", "serve"] },
        pinnedMcpIds: new Set(),
        pruneNonPinnedMcps: true,
        ruleMarkdown: "<!-- SKILL-PALACE:START -->\ntest\n<!-- SKILL-PALACE:END -->"
      });
      assert.ok(preview.mcpsAdded.includes("skill-palace"));
      assert.equal(preview.ruleUpdated, true);
    }
  } finally {
    if (prevHome === undefined) delete process.env.SKILL_PALACE_HOME;
    else process.env.SKILL_PALACE_HOME = prevHome;
    if (prevUserHome === undefined) delete process.env.SKILL_PALACE_USER_HOME;
    else process.env.SKILL_PALACE_USER_HOME = prevUserHome;
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("v1.2 Web UI HTTP APIs: /, /api/state, /api/mcp-snippet, /api/doctor, /api/backups", async () => {
  const { startPalaceUiServer } = await import("../ui/server.js");
  const prevHome = process.env.SKILL_PALACE_HOME;
  const prevUserHome = process.env.SKILL_PALACE_USER_HOME;
  const sandbox = await mkdtemp(join(tmpdir(), "sp-v12-ui-"));
  const port = 4870 + Math.floor(Math.random() * 100);

  try {
    process.env.SKILL_PALACE_HOME = join(sandbox, "palace");
    process.env.SKILL_PALACE_USER_HOME = join(sandbox, "home");

    const srv = await startPalaceUiServer(port);
    try {
      const htmlRes = await fetch(`${srv.url}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes("SkillPalace"));
      assert.ok(html.includes("showMcpSnippet"));
      assert.ok(html.includes("confirmAndApply"));

      const snipRes = await fetch(`${srv.url}/api/mcp-snippet`);
      assert.equal(snipRes.status, 200);
      const snip = (await snipRes.json()) as { mcpServers?: Record<string, unknown> };
      assert.ok(snip.mcpServers && "skill-palace" in snip.mcpServers);

      const stateRes = await fetch(`${srv.url}/api/state`);
      assert.equal(stateRes.status, 200);

      const docRes = await fetch(`${srv.url}/api/doctor`);
      assert.equal(docRes.status, 200);

      const bakRes = await fetch(`${srv.url}/api/backups`);
      assert.equal(bakRes.status, 200);
    } finally {
      await srv.close();
    }
  } finally {
    if (prevHome === undefined) delete process.env.SKILL_PALACE_HOME;
    else process.env.SKILL_PALACE_HOME = prevHome;
    if (prevUserHome === undefined) delete process.env.SKILL_PALACE_USER_HOME;
    else process.env.SKILL_PALACE_USER_HOME = prevUserHome;
    await rm(sandbox, { recursive: true, force: true });
  }
});
