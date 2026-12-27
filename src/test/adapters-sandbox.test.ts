import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { RULE_START_MARKER } from "../adapters/types.js";
import { restoreBackup } from "../sync/backup.js";
import { applyPalace, autoIngestIfNeeded, scanAllClients } from "../sync/engine.js";

test("multi-client sandbox: scan -> apply -> auto-ingest -> lossless restore", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "skill-palace-sandbox-"));
  const fakeHome = join(sandbox, "home");
  const palaceHome = join(sandbox, "palace-data");

  const prevUserHome = process.env.SKILL_PALACE_USER_HOME;
  const prevPalaceHome = process.env.SKILL_PALACE_HOME;
  process.env.SKILL_PALACE_USER_HOME = fakeHome;
  process.env.SKILL_PALACE_HOME = palaceHome;

  try {
    // Seed 4 mock clients: Antigravity, Codex, Claude, DSH
    const agySkillDir = join(fakeHome, ".agents", "skills", "tia-scl-style");
    const agyPinnedDir = join(fakeHome, ".agents", "skills", "agy-fast");
    const codexSkillDir = join(fakeHome, ".codex", "skills", "tia-scl-style");
    const dshSkillDir = join(fakeHome, ".dsh", "skills", "fund-deep-research");
    const claudeSkillDir = join(fakeHome, ".claude", "skills", "remotion-render");

    await Promise.all([
      mkdir(agySkillDir, { recursive: true }),
      mkdir(agyPinnedDir, { recursive: true }),
      mkdir(codexSkillDir, { recursive: true }),
      mkdir(dshSkillDir, { recursive: true }),
      mkdir(claudeSkillDir, { recursive: true }),
      mkdir(join(fakeHome, ".gemini", "config"), { recursive: true })
    ]);

    await writeFile(
      join(agySkillDir, "SKILL.md"),
      "---\nname: tia-scl-style\ndescription: Siemens TIA Portal SCL style guide\n---\n# TIA SCL\nDetails here.\n",
      "utf8"
    );
    await writeFile(
      join(codexSkillDir, "SKILL.md"),
      "---\nname: tia-scl-style\ndescription: Siemens TIA Portal SCL style guide\n---\n# TIA SCL\nDetails here.\n",
      "utf8"
    );
    await writeFile(
      join(agyPinnedDir, "SKILL.md"),
      "---\nname: agy-fast\ndescription: Core fast tool\n---\n# Fast\n",
      "utf8"
    );
    await writeFile(join(agyPinnedDir, "hooks.json"), "{}\n", "utf8");
    await writeFile(
      join(dshSkillDir, "SKILL.md"),
      "---\nname: fund-deep-research\ndescription: 基金深度尽调分析\n---\n# Fund\n",
      "utf8"
    );
    await writeFile(
      join(claudeSkillDir, "SKILL.md"),
      "---\nname: remotion-render\ndescription: Render Remotion video\n---\n# Remotion\n",
      "utf8"
    );

    // Seed original MCP configs & rules
    const agyMcpPath = join(fakeHome, ".gemini", "config", "mcp_config.json");
    const agyMcpOrig = JSON.stringify(
      {
        mcpServers: {
          fa_elec_calc: { command: "python", args: ["calc.py"], type: "stdio" }
        }
      },
      null,
      2
    );
    await writeFile(agyMcpPath, agyMcpOrig, "utf8");
    const agyRulePath = join(fakeHome, ".gemini", "config", "GEMINI.md");
    const agyRuleOrig = "# My Existing Global Rules\nKeep Chinese.\n";
    await writeFile(agyRulePath, agyRuleOrig, "utf8");

    const codexCfgPath = join(fakeHome, ".codex", "config.toml");
    const codexOrig = [
      'model = "o3"',
      "",
      "[mcp_servers.fa_tia_portal]",
      'command = "node"',
      'args = ["tia.mjs"]',
      ""
    ].join("\n");
    await writeFile(codexCfgPath, codexOrig, "utf8");

    const claudeCfgPath = join(fakeHome, ".claude.json");
    const claudeOrig = JSON.stringify(
      { mcpServers: { "ask-gemini": { command: "node", args: ["ask.mjs"] } } },
      null,
      2
    );
    await writeFile(claudeCfgPath, claudeOrig, "utf8");

    const dshCfgPath = join(fakeHome, ".dsh", "cordis.patch.yml");
    const dshOrig = [
      "- insert:",
      "    - id: fa-tia-portal-mcp",
      '      name: "@deepseek-ai/dsh-mcp-client"',
      "      config:",
      "        serverName: fa_tia_portal",
      "        transport: stdio",
      '        command: "node"',
      '        args: ["tia.mjs"]',
      ""
    ].join("\n");
    await writeFile(dshCfgPath, dshOrig, "utf8");

    // 1. Scan
    const scan = await scanAllClients({ save: true });
    assert.deepEqual(scan.detectedClients.sort(), ["antigravity", "claude", "codex", "dsh"]);
    assert.equal(Object.keys(scan.state.skills).length, 4); // tia-scl-style deduplicated across AGY & Codex
    assert.equal(scan.state.skills["agy-fast"].pinned, true);
    assert.equal(scan.state.skills["tia-scl-style"].pinned, false);

    // 2. Apply
    const report = await applyPalace({ dryRun: false });
    assert.ok(report.backupId, "Backup ID must be recorded");
    assert.equal(existsSync(agyPinnedDir), true, "Pinned system-base skill must remain native");
    assert.equal(existsSync(agySkillDir), false, "Non-pinned skill must be vaulted out of AGY");
    assert.equal(existsSync(codexSkillDir), false, "Duplicate copy in Codex must also be vaulted");
    assert.equal(
      existsSync(join(palaceHome, "vault", "skills", "industrial-automation", "tia-scl-style", "SKILL.md")),
      true
    );

    // Verify all 4 clients now contain skill-palace MCP + anti-amnesia rule
    const agyAfter = JSON.parse(await readFile(agyMcpPath, "utf8"));
    assert.ok(agyAfter.mcpServers["skill-palace"]);
    assert.equal(agyAfter.mcpServers["fa_elec_calc"], undefined);
    assert.ok((await readFile(agyRulePath, "utf8")).includes(RULE_START_MARKER));

    const codexAfter = await readFile(codexCfgPath, "utf8");
    assert.ok(codexAfter.includes('model = "o3"'));
    assert.ok(codexAfter.includes('[mcp_servers."skill-palace"]'));

    const dshAfter = await readFile(dshCfgPath, "utf8");
    assert.ok(dshAfter.includes("skill-palace-mcp"));

    // 3. Auto-Ingest newly installed Skill without user intervention
    const newSkillDir = join(fakeHome, ".agents", "skills", "skyline-route");
    await mkdir(newSkillDir, { recursive: true });
    await writeFile(
      join(newSkillDir, "SKILL.md"),
      "---\nname: skyline-route\ndescription: WeChat MiniProgram Skyline custom route\n---\n# Skyline\n",
      "utf8"
    );

    const ingested = await autoIngestIfNeeded();
    assert.ok(ingested);
    assert.deepEqual(ingested.addedSkills, ["skyline-route"]);
    assert.equal(
      existsSync(join(palaceHome, "vault", "skills", "frontend-miniapp", "skyline-route", "SKILL.md")),
      true,
      "Newly added skill must be auto-classified and vaulted"
    );

    // 4. Lossless Restore
    const restored = await restoreBackup(report.backupId);
    assert.ok(restored.restoredFiles >= 4);
    assert.ok(restored.restoredSkills >= 3);
    assert.equal(await readFile(agyMcpPath, "utf8"), agyMcpOrig);
    assert.equal(await readFile(agyRulePath, "utf8"), agyRuleOrig);
    assert.equal(await readFile(codexCfgPath, "utf8"), codexOrig);
    assert.equal(await readFile(claudeCfgPath, "utf8"), claudeOrig);
    assert.equal(await readFile(dshCfgPath, "utf8"), dshOrig);
    assert.equal(existsSync(join(agySkillDir, "SKILL.md")), true);
    assert.equal(existsSync(join(codexSkillDir, "SKILL.md")), true);
  } finally {
    if (prevUserHome === undefined) delete process.env.SKILL_PALACE_USER_HOME;
    else process.env.SKILL_PALACE_USER_HOME = prevUserHome;
    if (prevPalaceHome === undefined) delete process.env.SKILL_PALACE_HOME;
    else process.env.SKILL_PALACE_HOME = prevPalaceHome;
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("symlink/junction skill dirs are dereferenced into Vault without harming target source dirs", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "skill-palace-junction-"));
  const fakeHome = join(sandbox, "home");
  const palaceHome = join(sandbox, "palace");
  const externalSource = join(sandbox, "external-repo", "mcgspro-hmi");
  const agySkillsRoot = join(fakeHome, ".agents", "skills");
  const linkedSkillPath = join(agySkillsRoot, "mcgspro-hmi");

  const prevUserHome = process.env.SKILL_PALACE_USER_HOME;
  const prevPalaceHome = process.env.SKILL_PALACE_HOME;
  process.env.SKILL_PALACE_USER_HOME = fakeHome;
  process.env.SKILL_PALACE_HOME = palaceHome;

  try {
    await mkdir(externalSource, { recursive: true });
    await mkdir(agySkillsRoot, { recursive: true });
    await mkdir(join(fakeHome, ".gemini", "config"), { recursive: true });
    await writeFile(
      join(externalSource, "SKILL.md"),
      "---\nname: mcgspro-hmi\ndescription: McgsPro HMI project sync\n---\n# MCGS\nSource intact!\n",
      "utf8"
    );
    await symlink(
      externalSource,
      linkedSkillPath,
      process.platform === "win32" ? "junction" : "dir"
    );

    const report = await applyPalace({ clients: ["antigravity"], dryRun: false });
    assert.ok(report.backupId);
    assert.equal(existsSync(linkedSkillPath), false, "Junction link should be removed from auto-scan dir");
    assert.equal(
      existsSync(join(externalSource, "SKILL.md")),
      true,
      "External junction target source directory MUST remain 100% intact"
    );
    assert.equal(
      existsSync(join(palaceHome, "vault", "skills", "industrial-automation", "mcgspro-hmi", "SKILL.md")),
      true,
      "Dereferenced copy must exist in Palace Vault"
    );

    await restoreBackup(report.backupId);
    assert.equal(existsSync(join(linkedSkillPath, "SKILL.md")), true, "Restore must recreate junction link");
  } finally {
    if (prevUserHome === undefined) delete process.env.SKILL_PALACE_USER_HOME;
    else process.env.SKILL_PALACE_USER_HOME = prevUserHome;
    if (prevPalaceHome === undefined) delete process.env.SKILL_PALACE_HOME;
    else process.env.SKILL_PALACE_HOME = prevPalaceHome;
    await rm(sandbox, { recursive: true, force: true });
  }
});
