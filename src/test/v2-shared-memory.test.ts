import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Script } from "node:vm";
import { computeMemoryStrength, searchMemories } from "../core/memory-search.js";
import {
  computeMemoryStats,
  loadAllMemories,
  manageMemoryRecord,
  resolveProjectIdentity,
  saveMemory,
  touchRecalledMemories
} from "../core/memory-store.js";
import { importLegacyMemories, syncMemoryRepo } from "../core/memory-sync.js";
import { runReflexHook, runStopCaptureHook } from "../core/reflex.js";
import { startPalaceUiServer } from "../ui/server.js";

async function withIsolatedPalace<T>(fn: (ctx: {
  sandbox: string;
  fakeHome: string;
  palaceHome: string;
  memoryDir: string;
}) => Promise<T>): Promise<T> {
  const prevHome = process.env.SKILL_PALACE_HOME;
  const prevUserHome = process.env.SKILL_PALACE_USER_HOME;
  const prevMemDir = process.env.SKILL_PALACE_MEMORY_DIR;

  const sandbox = await mkdtemp(join(tmpdir(), "sp-v2-mem-"));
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

test("v2.0 Obsidian Markdown round-trip, [[wikilinks]] preservation & external edit hot-reload", async () => {
  await withIsolatedPalace(async ({ memoryDir }) => {
    const saved = await saveMemory({
      title: "西门子博途外部源编码规范",
      content: "所有 S7-1500 外部源必须使用 UTF-8 BOM + CRLF。参考 [[tia-scl-style]]。",
      tier: "room",
      kind: "pitfall",
      room: "industrial-automation",
      sourceAgent: "antigravity",
      tags: ["博途", "utf8-bom"],
      importance: 5
    });

    assert.ok(existsSync(saved.memory.filePath));
    const rawOnDisk = await readFile(saved.memory.filePath, "utf8");
    assert.ok(rawOnDisk.startsWith("---\n"));
    assert.ok(rawOnDisk.includes("[[tia-scl-style]]"));

    // Simulate user editing the Markdown file directly inside Obsidian
    await new Promise((r) => setTimeout(r, 20));
    await writeFile(
      saved.memory.filePath,
      `${rawOnDisk}\n补充一条 Obsidian 手动笔记：Modbus 轮询超时设为 1500ms #modbus\n`,
      "utf8"
    );

    // Also simulate user creating a brand-new plain Markdown note directly in Obsidian without frontmatter
    const manualPath = join(memoryDir, "evergreen", "user-style.md");
    await writeFile(
      manualPath,
      "# 全局中文回复偏好\n\n所有解释和思考保持简体中文，代码标识符保持英文原样。\n",
      "utf8"
    );

    const reloaded = await loadAllMemories(memoryDir);
    assert.equal(reloaded.length, 2);

    const edited = reloaded.find((m) => m.id === saved.memory.id);
    assert.ok(edited);
    assert.ok(edited.content.includes("1500ms"));
    assert.ok(edited.tags.includes("modbus"));
    assert.ok(edited.links.includes("tia-scl-style"));

    const manual = reloaded.find((m) => m.title === "全局中文回复偏好");
    assert.ok(manual);
    assert.equal(manual.tier, "evergreen");
    assert.equal(manual.sourceAgent, "obsidian");
  });
});

test("v2.0 Biological anti-forgetting decay, spaced reinforcement & Supersede conflict governance", async () => {
  await withIsolatedPalace(async ({ memoryDir }) => {
    const now = Date.now();
    const sixtyDaysAgo = new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString();

    const { memory: ev } = await saveMemory({
      title: "永不衰减铁律",
      content: "严禁心算强电电机电流。",
      tier: "evergreen",
      kind: "rule",
      sourceAgent: "human"
    });
    const { memory: ep } = await saveMemory({
      title: "临时排错笔记",
      content: "调试串口超时参数。",
      tier: "episodic",
      kind: "fact",
      sourceAgent: "codex"
    });

    const evergreenStrength = computeMemoryStrength({ ...ev, updatedAt: sixtyDaysAgo }, now);
    assert.equal(evergreenStrength, 1.0, "Evergreen memories must never decay");

    const episodicCold = computeMemoryStrength({ ...ep, updatedAt: sixtyDaysAgo, recallCount: 0 }, now);
    const episodicWarm = computeMemoryStrength({ ...ep, updatedAt: sixtyDaysAgo, recallCount: 8 }, now);
    assert.ok(episodicCold < 0.35, `Expected aged episodic memory to decay, got ${episodicCold}`);
    assert.ok(episodicWarm > episodicCold, "Spaced recall reinforcement must raise memory strength");

    // Supersede chain test: old decision gets replaced without deletion
    const { memory: oldDec } = await saveMemory({
      title: "前端状态管理方案",
      content: "本项目统一使用 Redux Toolkit 管理全局状态。",
      tier: "room",
      kind: "decision",
      room: "frontend-miniapp",
      sourceAgent: "antigravity"
    });

    const gov = await manageMemoryRecord({
      action: "supersede",
      id: oldDec.id,
      replacementTitle: "前端状态管理方案（已改用 Zustand）",
      replacementContent: "已放弃 Redux Toolkit，本项目统一改用轻量 Zustand。",
      sourceAgent: "claude"
    });

    assert.equal(gov.related?.status, "superseded");
    assert.equal(gov.related?.supersededBy, gov.memory.id);

    const all = await loadAllMemories(memoryDir);
    const activeHits = searchMemories(all, { query: "状态管理", isolateOtherProjects: false });
    assert.equal(activeHits.length, 1);
    assert.equal(activeHits[0].memory.id, gov.memory.id);
    assert.ok(activeHits[0].memory.content.includes("Zustand"));

    // History view still preserves the superseded record
    const historyHits = searchMemories(all, {
      query: "状态管理",
      includeHistory: true,
      isolateOtherProjects: false
    });
    assert.equal(historyHits.length, 2);

    // Promote episodic -> evergreen & verify touch reinforcement
    await touchRecalledMemories([ep.id, ep.id, ep.id], memoryDir);
    const promoted = await manageMemoryRecord({
      action: "promote",
      id: ep.id,
      targetTier: "evergreen"
    });
    assert.equal(promoted.memory.tier, "evergreen");
    assert.ok(promoted.memory.relPath.startsWith("evergreen/"));
  });
});

test("v2.0 Cross-Agent same-folder handover (Antigravity -> Claude Code -> DSH) & strict project isolation", async () => {
  await withIsolatedPalace(async ({ sandbox, memoryDir }) => {
    const projectA = join(sandbox, "proj-plc-line");
    const projectASub = join(projectA, "src", "fb");
    const projectB = join(sandbox, "proj-finance-app");
    await mkdir(join(projectA, ".git"), { recursive: true });
    await mkdir(projectASub, { recursive: true });
    await mkdir(join(projectB, ".git"), { recursive: true });

    // 1. Project root resolution from subdirectory must match root identically
    const idRoot = resolveProjectIdentity(projectA);
    const idSub = resolveProjectIdentity(projectASub);
    assert.ok(idRoot && idSub);
    assert.equal(idRoot.projectKey, idSub.projectKey);

    // 2. Antigravity writes a handover for Project A
    await saveMemory({
      title: "输送线控制块联调交接单",
      content: "已完成 FB100 急停联锁与手动模式，下一步请在 Claude Code 中补齐自动步序超时报警。",
      tier: "project",
      kind: "handover",
      cwd: projectA,
      sourceAgent: "antigravity"
    });

    // 3. User switches to Claude Code in a subdirectory of Project A and continues asking
    const claudeHookOut = await runReflexHook(
      "claude",
      JSON.stringify({
        session_id: "claude-sess-1",
        cwd: projectASub,
        prompt: "接着刚才的进度，帮我补齐自动步序超时报警"
      })
    );
    assert.ok(claudeHookOut.includes("跨端记忆接力"), `Expected handover injection, got: ${claudeHookOut}`);
    assert.ok(claudeHookOut.includes("FB100"));
    assert.ok(claudeHookOut.includes("antigravity"));

    // 4. DSH / Codex recalls via searchMemories(cwd=projectA) -> gets handover;
    //    Project B recalls via searchMemories(cwd=projectB) -> strictly isolated (0 leak!)
    const all = await loadAllMemories(memoryDir);
    const hitsA = searchMemories(all, { cwd: projectASub, isolateOtherProjects: true });
    assert.equal(hitsA.length, 1);
    assert.equal(hitsA[0].memory.kind, "handover");

    const hitsB = searchMemories(all, { cwd: projectB, isolateOtherProjects: true });
    assert.equal(hitsB.length, 0, "Project A handover must NEVER leak into Project B!");
  });
});

test("v2.0 Antigravity background wakeup dedup + Stop hook zero-cost capture", async () => {
  await withIsolatedPalace(async ({ sandbox, memoryDir }) => {
    const projectDir = join(sandbox, "demo-repo");
    await mkdir(projectDir, { recursive: true });

    await saveMemory({
      title: "交付前必须跑单测",
      content: "每次改完 TypeScript 代码必须运行 npm test 全绿后才能宣称完成。",
      tier: "evergreen",
      kind: "rule",
      sourceAgent: "human"
    });

    const payloadSame = JSON.stringify({
      conversationId: "conv-dedup-001",
      invocationNum: 0,
      cwd: projectDir,
      lastUserInput: "帮我优化 TypeScript 单测脚本"
    });

    // First invocation fires with memory recall
    const first = await runReflexHook("antigravity", payloadSame);
    assert.ok(first.includes("跨端记忆接力"), `Expected first invocation to fire, got: ${first}`);

    // Second invocation with SAME lastUserInput (simulating background task wakeup) MUST return {}
    const second = await runReflexHook("antigravity", payloadSame);
    assert.equal(second, "{}", "Duplicate background-task wakeup with unchanged lastUserInput must stay silent");

    // Third invocation with a NEW user prompt MUST fire immediately
    const third = await runReflexHook(
      "antigravity",
      JSON.stringify({
        conversationId: "conv-dedup-001",
        invocationNum: 0,
        cwd: projectDir,
        lastUserInput: "再帮我检查一下 TypeScript 测试覆盖率"
      })
    );
    assert.ok(third.includes("跨端记忆接力"), "New prompt in same conversation must trigger again");

    // Stop hook captures episodic trace without paid API calls & merges within the same hour
    const stopPayload = JSON.stringify({
      cwd: projectDir,
      lastUserInput: "C:\\Users\\alice\\secret\\code.ts 帮我重构 TypeScript 模块"
    });
    await runStopCaptureHook("antigravity", stopPayload, "stop");
    await runStopCaptureHook("antigravity", stopPayload, "stop");

    const all = await loadAllMemories(memoryDir);
    const episodic = all.filter((m) => m.tier === "episodic");
    assert.equal(episodic.length, 1, "Repeated stop hooks in the same hour must merge into 1 episodic note");
    assert.ok(!episodic[0].content.includes("alice"), "Sensitive Windows path must be sanitized before saving");
  });
});

test("v2.0 Legacy memory import, Git sync & Web UI /api/memories endpoints", async () => {
  await withIsolatedPalace(async ({ sandbox, fakeHome, memoryDir }) => {
    // Seed a mock Claude Code legacy memory + workspace PROJECT_STATE.md
    const claudeMemDir = join(fakeHome, ".claude", "projects", "demo-proj", "memory");
    await mkdir(claudeMemDir, { recursive: true });
    await writeFile(
      join(claudeMemDir, "db-notes.md"),
      "# Postgres 连接池规范\n\n生产环境最大连接数设为 20，空闲超时 30s。\n",
      "utf8"
    );
    const wsDir = join(sandbox, "ws-import");
    await mkdir(wsDir, { recursive: true });
    await writeFile(
      join(wsDir, "PROJECT_STATE.md"),
      "# 当前项目状态\n\n已完成前端登录页面，待联调后端 OAuth 接口。\n",
      "utf8"
    );

    const imp1 = await importLegacyMemories({ includeClaude: true, cwd: wsDir, memoryDir });
    assert.equal(imp1.imported.length, 2);

    // Second run must be 100% idempotent (0 new imports, 2 duplicates skipped)
    const imp2 = await importLegacyMemories({ includeClaude: true, cwd: wsDir, memoryDir });
    assert.equal(imp2.imported.length, 0);
    assert.equal(imp2.skippedDuplicates, 2);

    // Git sync initializes repo, writes .gitignore, and creates commit
    const gitRep = await syncMemoryRepo({ memoryDir });
    assert.equal(gitRep.initializedNow, true);
    assert.equal(gitRep.committed, true);
    assert.ok(existsSync(join(memoryDir, ".gitignore")));

    const stats = await computeMemoryStats(memoryDir);
    assert.equal(stats.gitInitialized, true);
    assert.equal(stats.active, 2);

    // Web UI /api/memories endpoints smoke test
    const port = 4910 + Math.floor(Math.random() * 80);
    const srv = await startPalaceUiServer(port);
    try {
      const listRes = await fetch(`${srv.url}/api/memories`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as { memories: Array<{ id: string }> };
      assert.equal(listJson.memories.length, 2);

      const postRes = await fetch(`${srv.url}/api/memories`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "UI 新建跨端记忆",
          content: "通过 Web UI 写入，所有 Agent 立刻共享。",
          tier: "evergreen",
          kind: "rule"
        })
      });
      assert.equal(postRes.status, 200);
      const created = (await postRes.json()) as { memory: { id: string } };
      assert.ok(created.memory.id);

      const actRes = await fetch(`${srv.url}/api/memories/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: created.memory.id, action: "archive" })
      });
      assert.equal(actRes.status, 200);

      const htmlRes = await fetch(`${srv.url}/`);
      const html = await htmlRes.text();
      assert.ok(html.includes("renderMemoryTab"));
      assert.ok(html.includes("跨 Agent 共享记忆中枢"));
      const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
      assert.ok(scriptMatch, "Web UI must contain inline script");
      new Script(scriptMatch[1]); // Fails immediately on any JS syntax/duplicate-let error!
    } finally {
      await srv.close();
    }
  });
});
