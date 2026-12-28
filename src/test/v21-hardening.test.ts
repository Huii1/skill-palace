import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { RULE_START_MARKER } from "../adapters/types.js";
import { loadAllMemories, saveMemory } from "../core/memory-store.js";
import { importLegacyMemories } from "../core/memory-sync.js";
import { runReflexHook, runStopCaptureHook, sanitizePromptForReflex } from "../core/reflex.js";
import { applyPalace } from "../sync/engine.js";

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const cliJsPath = resolve(__dirname, "..", "cli.js");

async function withSandbox<T>(fn: (ctx: {
  sandbox: string;
  fakeHome: string;
  palaceHome: string;
  memoryDir: string;
}) => Promise<T>): Promise<T> {
  const prevHome = process.env.SKILL_PALACE_HOME;
  const prevUserHome = process.env.SKILL_PALACE_USER_HOME;
  const prevMemDir = process.env.SKILL_PALACE_MEMORY_DIR;

  const sandbox = await mkdtemp(join(tmpdir(), "sp-v21-hard-"));
  const fakeHome = join(sandbox, "home");
  const palaceHome = join(sandbox, "palace");
  const memoryDir = join(palaceHome, "memory");

  process.env.SKILL_PALACE_HOME = palaceHome;
  process.env.SKILL_PALACE_USER_HOME = fakeHome;
  process.env.SKILL_PALACE_MEMORY_DIR = memoryDir;

  try {
    return await fn({ sandbox, fakeHome, palaceHome, memoryDir });
  } finally {
    if (prevHome === undefined) delete process.env.SKILL_PALACE_HOME;
    else process.env.SKILL_PALACE_HOME = prevHome;
    if (prevUserHome === undefined) delete process.env.SKILL_PALACE_USER_HOME;
    else process.env.SKILL_PALACE_USER_HOME = prevUserHome;
    if (prevMemDir === undefined) delete process.env.SKILL_PALACE_MEMORY_DIR;
    else process.env.SKILL_PALACE_MEMORY_DIR = prevMemDir;
    await rm(sandbox, { recursive: true, force: true });
  }
}

test("v2.1 Regression #1: episodic auto-capture from Project A NEVER leaks into Project B & slash commands stripped", async () => {
  await withSandbox(async ({ sandbox }) => {
    const projQuant = join(sandbox, "OpenQuant");
    const projPlc = join(sandbox, "PlcScada");
    await mkdir(join(projQuant, ".git"), { recursive: true });
    await mkdir(join(projPlc, ".git"), { recursive: true });

    // Seed an episodic auto-capture bound to OpenQuant
    await saveMemory({
      title: "[自动留底] OpenQuant (2026-12-28 17h)",
      content: "自动留底来源 antigravity，最近任务意图：/compact /goal 优化量化回测引擎",
      tier: "episodic",
      kind: "fact",
      cwd: projQuant,
      sourceAgent: "antigravity-hook",
      tags: ["auto-capture", "stop"]
    });

    // Verify slash-command stripping
    assert.equal(sanitizePromptForReflex("/goal /compact /plan 你好"), "你好");
    assert.equal(sanitizePromptForReflex("/plan/grill-me 帮我优化系统"), "帮我优化系统");
    assert.equal(sanitizePromptForReflex("/compact"), "");

    // User sends `/goal /compact /plan` inside PlcScada -> MUST NOT leak OpenQuant!
    const out = await runReflexHook(
      "antigravity",
      JSON.stringify({
        conversationId: "conv-no-leak",
        invocationNum: 0,
        cwd: projPlc,
        lastUserInput: "/goal /compact /plan 我觉得目前还不够完善 请自我迭代测试一下"
      })
    );
    assert.ok(!out.includes("OpenQuant"), `Cross-project episodic leak detected: ${out}`);
  });
});

test("v2.1 Regression #2: Resume/progress question recalls current project handover on ANY turn", async () => {
  await withSandbox(async ({ sandbox }) => {
    const projA = join(sandbox, "PlcLineA");
    await mkdir(join(projA, ".git"), { recursive: true });

    await saveMemory({
      title: "PLC600 联调最新交接单",
      content: "已完成 S7.Net 驱动切换与 DB100 联调，下一步验证急停保护。",
      tier: "project",
      kind: "handover",
      cwd: projA,
      sourceAgent: "antigravity"
    });

    // Turn 1 bootstraps the session
    const turn1 = await runReflexHook(
      "claude",
      JSON.stringify({
        session_id: "sess-multi-turn",
        cwd: projA,
        prompt: "先帮我检查一下目录结构"
      })
    );
    assert.ok(turn1.includes("PLC600"));

    // Turn 2 explicitly asks about progress without any PLC keywords -> MUST STILL recall handover!
    const turn2 = await runReflexHook(
      "claude",
      JSON.stringify({
        session_id: "sess-multi-turn",
        cwd: projA,
        prompt: "跟我描述一下我刚才做了什么，上次进展到哪了？"
      })
    );
    assert.ok(turn2.includes("PLC600"), `Expected turn-2 progress recall to include handover, got: ${turn2}`);
  });
});

test("v2.1 Regression #3: Stop hook rejects /compact + stale dirty files, captures fresh edits cleanly", async () => {
  await withSandbox(async ({ sandbox, memoryDir }) => {
    const repo = join(sandbox, "FreshRepo");
    await mkdir(repo, { recursive: true });
    await execFileAsync("git", ["init"], { cwd: repo, windowsHide: true });

    // Create a stale untracked file dated 2 days ago
    const oldFile = join(repo, "stale-old.txt");
    await writeFile(oldFile, "old content\n", "utf8");
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await utimes(oldFile, twoDaysAgo, twoDaysAgo);

    // Pure `/compact` with only stale dirty files MUST NOT write garbage memory
    await runStopCaptureHook(
      "antigravity",
      JSON.stringify({ cwd: repo, lastUserInput: "/compact /goal" }),
      "stop"
    );
    assert.equal((await loadAllMemories(memoryDir)).length, 0, "Stale dirty files + /compact must not create memory");

    // Now create a fresh file edited right now + real actionable prompt with leading slash commands
    const freshFile = join(repo, "app.ts");
    await writeFile(freshFile, "export const ok = true;\n", "utf8");
    await runStopCaptureHook(
      "antigravity",
      JSON.stringify({
        cwd: repo,
        lastUserInput: "/plan 帮我重构 TypeScript 模块",
        summary: "已重构核心模块并补齐类型定义"
      }),
      "stop"
    );

    const mems = await loadAllMemories(memoryDir);
    assert.equal(mems.length, 1);
    assert.ok(!mems[0].content.includes("/plan"), "Leading slash commands must be stripped");
    assert.ok(mems[0].content.includes("app.ts"), "Freshly edited file must be captured");
    assert.ok(!mems[0].content.includes("stale-old.txt"), "Stale 2-day-old file must be excluded");
    assert.ok(mems[0].content.includes("已重构核心模块"));
  });
});

test("v2.1 Live Stdio MCP Protocol E2E: palace_remember -> palace_recall (isolated) -> palace_memory_manage (full lifecycle)", async () => {
  await withSandbox(async ({ sandbox, fakeHome, palaceHome, memoryDir }) => {
    const projA = join(sandbox, "ProjectAlpha");
    const projB = join(sandbox, "ProjectBeta");
    await mkdir(join(projA, ".git"), { recursive: true });
    await mkdir(join(projB, ".git"), { recursive: true });
    await mkdir(palaceHome, { recursive: true });
    await writeFile(
      join(palaceHome, "config.json"),
      JSON.stringify({ version: 1, autoIngest: false, idleTimeoutMs: 60000 }),
      "utf8"
    );

    const client = new Client({ name: "v21-mcp-verifier", version: "2.1.0" }, { capabilities: {} });
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (typeof v === "string") env[k] = v;
    }
    env.SKILL_PALACE_HOME = palaceHome;
    env.SKILL_PALACE_USER_HOME = fakeHome;
    env.SKILL_PALACE_MEMORY_DIR = memoryDir;

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliJsPath, "serve"],
      env
    });

    try {
      await client.connect(transport);

      // 1. Write Project A handover, Project B handover, and an Evergreen rule via real MCP tool
      const rA = await client.callTool({
        name: "palace_remember",
        arguments: {
          title: "Alpha 接口联调交接",
          content: "Alpha 已完成登录鉴权，下一步做支付回调。",
          tier: "project",
          kind: "handover",
          cwd: projA,
          source_agent: "antigravity"
        }
      });
      const rAText = JSON.stringify(rA);
      assert.ok(!rAText.includes("\"isError\":true"));
      const idMatch = rAText.match(/mem_[0-9]{8}_[0-9a-f]{6}/);
      assert.ok(idMatch, `Expected memory id in response: ${rAText}`);
      const alphaId = idMatch[0];

      await client.callTool({
        name: "palace_remember",
        arguments: {
          title: "Beta 机密交接",
          content: "Beta 专有内部密钥轮换方案。",
          tier: "project",
          kind: "handover",
          cwd: projB,
          source_agent: "claude"
        }
      });

      await client.callTool({
        name: "palace_remember",
        arguments: {
          title: "全局编码铁律",
          content: "所有脚本改动前必须先备份。",
          tier: "evergreen",
          kind: "rule",
          source_agent: "human"
        }
      });

      // 2. Recall in Project A -> MUST include Alpha + Evergreen, NEVER Beta!
      const recallA = JSON.stringify(
        await client.callTool({
          name: "palace_recall",
          arguments: { cwd: projA, limit: 10 }
        })
      );
      assert.ok(recallA.includes("Alpha 接口联调交接"));
      assert.ok(recallA.includes("全局编码铁律"));
      assert.ok(!recallA.includes("Beta 机密交接"), "Project B memory leaked into Project A MCP recall!");

      // 3. Governance lifecycle: supersede -> timeline -> stats -> delete
      const supRes = JSON.stringify(
        await client.callTool({
          name: "palace_memory_manage",
          arguments: {
            action: "supersede",
            id: alphaId,
            replacement_title: "Alpha 接口联调交接 v2",
            replacement_content: "Alpha 支付回调也已完成，等待上线。",
            source_agent: "codex"
          }
        })
      );
      assert.ok(!supRes.includes("\"isError\":true"));
      const newIdMatch = supRes.match(/mem_[0-9]{8}_[0-9a-f]{6}/);
      assert.ok(newIdMatch);

      const timelineRes = JSON.stringify(
        await client.callTool({
          name: "palace_memory_manage",
          arguments: { action: "timeline", cwd: projA }
        })
      );
      assert.ok(timelineRes.includes("superseded"));

      const delRes = JSON.stringify(
        await client.callTool({
          name: "palace_memory_manage",
          arguments: { action: "delete", id: alphaId }
        })
      );
      assert.ok(delRes.includes("Permanently deleted"));
    } finally {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
    }
  });
});

test("v2.1 Concurrency Stress Test: 10 simultaneous saves, reads & reflex hooks on Windows without EPERM", async () => {
  await withSandbox(async ({ sandbox, memoryDir }) => {
    const proj = join(sandbox, "ConcurrentProj");
    await mkdir(join(proj, ".git"), { recursive: true });

    const ops = Array.from({ length: 10 }, (_, idx) =>
      Promise.all([
        saveMemory({
          title: `并发记忆条目 ${idx}`,
          content: `来自并发 Agent-${idx} 的实测记录，包含关键词 concurrency-${idx}。`,
          tier: "project",
          kind: "fact",
          cwd: proj,
          sourceAgent: `agent-${idx}`
        }),
        runReflexHook(
          "antigravity",
          JSON.stringify({
            conversationId: `conv-stress-${idx}`,
            invocationNum: 0,
            cwd: proj,
            lastUserInput: `帮我检查并发记忆条目 ${idx} 的 TypeScript 状态`
          })
        )
      ])
    );

    await Promise.all(ops);
    const all = await loadAllMemories(memoryDir);
    assert.equal(all.length, 10, `Expected all 10 concurrent memories persisted safely, got ${all.length}`);
  });
});

test("v2.1 Dedup GEMINI.md rule across antigravity+gemini-cli & filter Claude scratch sandboxes on import", async () => {
  await withSandbox(async ({ fakeHome, memoryDir }) => {
    // Set up both antigravity and gemini-cli
    await mkdir(join(fakeHome, ".gemini", "config"), { recursive: true });
    await writeFile(join(fakeHome, ".gemini", "config", "mcp_config.json"), JSON.stringify({ mcpServers: {} }), "utf8");
    await writeFile(join(fakeHome, ".gemini", "settings.json"), JSON.stringify({ mcpServers: {} }), "utf8");
    // Pre-seed duplicate block in ~/.gemini/GEMINI.md to ensure applyPalace cleans it up
    await writeFile(
      join(fakeHome, ".gemini", "GEMINI.md"),
      "<!-- SKILL-PALACE:START -->\nold dup\n<!-- SKILL-PALACE:END -->\n",
      "utf8"
    );

    await applyPalace({
      clients: ["antigravity", "gemini-cli"],
      dryRun: false,
      archiveSkills: false,
      pruneMcps: false
    });

    const agyRule = await readFile(join(fakeHome, ".gemini", "config", "GEMINI.md"), "utf8");
    const cliRule = await readFile(join(fakeHome, ".gemini", "GEMINI.md"), "utf8");
    assert.ok(agyRule.includes(RULE_START_MARKER), "Antigravity GEMINI.md must contain rule block");
    assert.ok(!cliRule.includes(RULE_START_MARKER), "gemini-cli ~/.gemini/GEMINI.md must NOT duplicate rule block when antigravity is managed");

    // Legacy import scratch-workspace filtering + dryRun test
    const scratchMem = join(fakeHome, ".claude", "projects", "C--Users-test-AppData-Local-Claude-3p-scratch-workspaces-abc", "memory");
    const realMem = join(fakeHome, ".claude", "projects", "C--Users-test-my-real-project", "memory");
    await mkdir(scratchMem, { recursive: true });
    await mkdir(realMem, { recursive: true });
    await writeFile(join(scratchMem, "temp.md"), "# Scratch Junk\nTemporary scratch notes that should be skipped.\n", "utf8");
    await writeFile(join(realMem, "arch.md"), "# Real Project Architecture\nPostgreSQL primary with Redis cache.\n", "utf8");

    const preview = await importLegacyMemories({ includeClaude: true, dryRun: true, memoryDir });
    assert.equal(preview.imported.length, 1);
    assert.equal(preview.imported[0].title, "Real Project Architecture");
    assert.equal(existsSync(join(memoryDir, "projects")), false, "dryRun must not write files");

    const actual = await importLegacyMemories({ includeClaude: true, dryRun: false, memoryDir });
    assert.equal(actual.imported.length, 1);
  });
});
