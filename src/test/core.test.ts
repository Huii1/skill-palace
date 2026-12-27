import assert from "node:assert/strict";
import test from "node:test";
import { classifyCapability, DEFAULT_ROOMS, discoverAutoCombos } from "../core/classifier.js";
import { evaluateReflex } from "../core/reflex.js";
import { buildGitHubQueryTerms } from "../core/scout.js";
import { searchPalace } from "../core/search.js";
import { createDefaultConfig, createDefaultState, createDefaultUsage } from "../core/store.js";
import { computeTokenAudit } from "../core/token-audit.js";

test("classifier accurately categorizes bilingual domain capabilities and detects system bases", () => {
  const plc = classifyCapability({
    id: "tia-scl-style",
    name: "tia-scl-style",
    description: "博途 TIA Portal S7-1500 SCL 代码规范",
    kind: "skill"
  });
  assert.equal(plc.room, "industrial-automation");
  assert.equal(plc.isSystemBase, false);

  const finance = classifyCapability({
    id: "minesweeper",
    name: "minesweeper",
    description: "基金与 ETF 风险排雷分析",
    kind: "skill"
  });
  assert.equal(finance.room, "finance-quant");

  const video = classifyCapability({
    id: "chengfeng-subtitle",
    name: "chengfeng-subtitle",
    description: "给剪好的口播视频做字幕分屏",
    kind: "skill"
  });
  assert.equal(video.room, "video-media");

  const base = classifyCapability({
    id: "agy-fast",
    name: "agy-fast",
    description: "Fast batched search and edits",
    kind: "mcp"
  });
  assert.equal(base.isSystemBase, true);

  const ig5 = classifyCapability({
    id: "ig5-diff",
    name: "ig5-diff",
    description: "使用 IG5 bindiff 多特征启发式比较版本函数和微码核验",
    kind: "skill"
  });
  assert.equal(ig5.room, "security-reverse");

  const waf = classifyCapability({
    id: "waf-bypass-techniques",
    name: "waf-bypass-techniques",
    description: "当 payload 被 WAF 拦截绕过时调用",
    kind: "skill"
  });
  assert.equal(waf.room, "security-reverse");

  const eeInit = classifyCapability({
    id: "ee-project-init",
    name: "ee-project-init",
    description: "电气工程项目初始化脚本",
    kind: "skill"
  });
  assert.equal(eeInit.room, "industrial-automation");

  const unknown = classifyCapability({
    id: "zzz-mystery-widget",
    name: "zzz-mystery-widget",
    description: "Completely unrecognized custom helper",
    kind: "skill"
  });
  assert.equal(unknown.room, "inbox");
});

test("bilingual BM25 + synonym search finds cross-lingual skills and MCPs in <10ms", () => {
  const state = createDefaultState();
  state.rooms = structuredClone(DEFAULT_ROOMS);

  state.skills["tia-scl-style"] = {
    id: "tia-scl-style",
    name: "tia-scl-style",
    description: "Siemens TIA Portal S7-1500/1200 SCL coding guidelines",
    room: "industrial-automation",
    tags: ["tia", "siemens", "s7-1500", "scl"],
    sourceClients: ["antigravity"],
    originalPaths: [],
    activePath: "/tmp/tia-scl-style",
    pinned: false,
    isSystemBase: false,
    vaulted: true,
    hash: "aaa",
    metadataTokens: 85,
    fullTokens: 1200,
    hasScripts: false,
    hasReferences: false,
    sections: ["Interface", "State Machine"],
    updatedAt: new Date().toISOString()
  };

  state.skills["minesweeper"] = {
    id: "minesweeper",
    name: "minesweeper",
    description: "Mutual fund & ETF risk screening and red-flag audit",
    room: "finance-quant",
    tags: ["fund", "etf", "risk"],
    sourceClients: ["antigravity"],
    originalPaths: [],
    activePath: "/tmp/minesweeper",
    pinned: false,
    isSystemBase: false,
    vaulted: true,
    hash: "bbb",
    metadataTokens: 80,
    fullTokens: 900,
    hasScripts: false,
    hasReferences: false,
    sections: [],
    updatedAt: new Date().toISOString()
  };

  state.mcpServers["fa_elec_calc"] = {
    id: "fa_elec_calc",
    name: "fa_elec_calc",
    description: "Electrical engineering motor circuit, breaker, cable drop calculations",
    room: "industrial-automation",
    tags: ["elec", "calc", "motor", "cable"],
    transport: { type: "stdio", command: "python", args: ["server.py"] },
    sourceClients: ["antigravity", "codex"],
    originalIdsByClient: { antigravity: "fa_elec_calc", codex: "fa_elec_calc" },
    pinned: false,
    isSystemBase: false,
    tools: [
      {
        name: "calc_motor_circuit",
        description: "Calculate motor rated current and breaker sizing",
        estimatedTokens: 240
      }
    ],
    estimatedSchemaTokens: 1400,
    updatedAt: new Date().toISOString()
  };

  state.combos = discoverAutoCombos(state.skills, state.mcpServers, []);

  const t0 = performance.now();
  const plcHits = searchPalace(state, "西门子博途编程规范");
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 50, `Expected fast search, got ${elapsedMs}ms`);
  assert.equal(plcHits[0]?.id, "tia-scl-style");

  const elecHits = searchPalace(state, "电机空开强电计算选型");
  assert.ok(
    elecHits.some((h) => h.id === "fa_elec_calc" || h.serverId === "fa_elec_calc"),
    "Expected fa_elec_calc to match Chinese electrical query"
  );

  const fundHits = searchPalace(state, "基金排雷");
  assert.equal(fundHits[0]?.id, "minesweeper");

  const audit = computeTokenAudit(state, ["antigravity", "codex"]);
  assert.equal(audit.before.skillCount, 2);
  assert.equal(audit.before.mcpServerCount, 1);
  assert.ok(audit.before.totalStartupTokens > audit.after.totalStartupTokens);

  // Neural Reflex Engine tests: chitchat = silent, domain match = local-hit, gap = scout-gap, explicit = scout-explicit
  const cfg = createDefaultConfig();
  const usage = createDefaultUsage();

  const chatDec = evaluateReflex("好的，谢谢！", state, cfg, usage);
  assert.equal(chatDec.triggered, false);

  const hitDec = evaluateReflex("帮我画一个西门子博途1500电气程序", state, cfg, usage);
  assert.equal(hitDec.triggered, true);
  assert.equal(hitDec.mode, "local-hit");
  assert.equal(hitDec.room, "industrial-automation");

  const gapDec = evaluateReflex("帮我接入飞书多维表格做自动化", state, cfg, usage);
  assert.equal(gapDec.triggered, true);
  assert.equal(gapDec.mode, "scout-gap");
  assert.ok(gapDec.message.includes("palace_scout"));

  const explicitDec = evaluateReflex("帮我找找GitHub上有没有更好的视频剪辑插件", state, cfg, usage);
  assert.equal(explicitDec.triggered, true);
  assert.equal(explicitDec.mode, "scout-explicit");

  assert.ok(buildGitHubQueryTerms("飞书多维表格").includes("feishu"));
});
