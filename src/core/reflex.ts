import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { buildCrossAgentRecallBundle } from "./memory-search.js";
import { loadAllMemories, resolveProjectIdentity, saveMemory } from "./memory-store.js";
import { getPalacePaths } from "./paths.js";
import { searchPalace } from "./search.js";
import { detectWorkspaceHint, loadPalaceConfig, loadPalaceState, loadUsageMemory } from "./store.js";
import type { MemoryRecord, PalaceConfig, PalaceState, SearchHit, UsageMemory } from "./types.js";

const execFileAsync = promisify(execFile);

export interface ReflexDecision {
  triggered: boolean;
  mode: "none" | "local-hit" | "scout-explicit" | "scout-gap";
  room?: string;
  topHits: SearchHit[];
  message: string;
  sanitizedPrompt?: string;
}

interface DedupEntry {
  lastPromptHash: string;
  bootstrappedProjects: string[];
  updatedAt: number;
}

interface DedupStore {
  sessions: Record<string, DedupEntry>;
}

const CHITCHAT_RE =
  /^(好的|好|行|嗯|收到|谢谢|感谢|明白|了解|继续|可以|没问题|ok|okay|yes|no|thanks|thx|hi|hello|你好|在吗|试试|看看|卡住了吗|卡了吗|好了吗|完成了吗|怎么样了|视频呢|看不到|去睡觉了|晚安|早安|不错|可以的|挺好的)[！!？?。.,，\s]*$/i;

const RECALL_INTENT_RE =
  /(刚才|之前|上次|前面|最新|进展|做到哪|做了什么|发生.{0,6}什么|干了什?么|交接|接着做|继续做|继续刚才|回忆|记忆|handover|resume|what did (i|we) do|where did we leave)/i;

const EXPLICIT_SCOUT_RE =
  /(找找?|搜一?搜|查一?查|推荐|有没有).{0,12}(更好的?|好用的?|现成的?|开源)?(插件|skill|mcp|工具|轮子)|(升级|迭代|扩充).{0,6}(宫殿|skill|mcp)|palace_scout/i;

const ACTIONABLE_TECH_RE =
  /(写|画|做|搭建|生成|开发|接入|集成|配置|调试|排查|分析|计算|选型|转换|爬取|剪辑|渲染|审图|排雷|逆向|测试|部署|自动化|设计|优化|重构|修复|升级|改造|实现|编写|迁移|build|create|generate|debug|integrate|automate|analyze|deploy|refactor|fix|implement|migrate)/i;

const DOMAIN_SIGNAL_RE =
  /(plc|博途|西门子|tia|s7|三菱|fx|codesys|mcgs|触摸屏|scada|上位机|原理图|强电|空开|变频|伺服|电机|modbus|opcua|股票|a股|基金|etf|持仓|排雷|财报|视频|口播|剪辑|字幕|remotion|hyperframes|小程序|微信小程序|skyline|react|next|前端|ui|bigquery|gcp|spark|dbt|dataform|sql|postgres|supabase|逆向|漏洞|src|waf|bindiff|ig5|飞书|钉钉|blender|docker|k8s|kubernetes|playwright|notion|obsidian|jira|slack|figma|linear|stripe|cloudflare|excel|pdf|ppt|cad|eplan|typescript|javascript|python|golang|rust|node|git|github|api|mcp|skill)/i;

const SPECIFIC_PLATFORM_CHECKS: Array<{ re: RegExp; matchWords: string[] }> = [
  { re: /飞书|feishu|lark/i, matchWords: ["feishu", "lark", "飞书"] },
  { re: /钉钉|dingtalk/i, matchWords: ["dingtalk", "钉钉"] },
  { re: /blender/i, matchWords: ["blender"] },
  { re: /kubernetes|k8s/i, matchWords: ["kubernetes", "k8s"] },
  { re: /notion/i, matchWords: ["notion"] },
  { re: /jira/i, matchWords: ["jira"] },
  { re: /slack/i, matchWords: ["slack"] },
  { re: /figma/i, matchWords: ["figma"] },
  { re: /obsidian/i, matchWords: ["obsidian"] },
  { re: /linear/i, matchWords: ["linear"] },
  { re: /stripe/i, matchWords: ["stripe"] },
  { re: /cloudflare/i, matchWords: ["cloudflare"] },
  { re: /playwright/i, matchWords: ["playwright"] },
  { re: /supabase/i, matchWords: ["supabase"] }
];

/**
 * Strip non-intent noise (Windows/POSIX file paths, URLs, system XML blocks,
 * fenced code blocks, hex hashes, wxid tokens) before semantic matching so
 * pasting a path like `C:\Users\me\xwechat_files\...` never misfires a WeChat room!
 */
export function sanitizePromptForReflex(raw: string): string {
  if (!raw) return "";
  let text = raw;
  // Remove injected system blocks or XML wrappers
  text = text.replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, " ");
  text = text.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, " ");
  // Strip leading slash commands like `/goal /compact /plan` or `/grill-me` (even chained `/plan/grill-me`)
  text = text.replace(/^\s*(?:\/[a-z0-9_-]+(?:\s*|(?=\/)))+/i, " ");
  // Remove fenced code blocks (often stack traces or pasted logs)
  text = text.replace(/```[\s\S]*?```/g, " ");
  // Remove file:/// URIs and http(s) URLs
  text = text.replace(/\b(?:file|https?):\/\/[^\s"'<>]+/gi, " ");
  // Remove Windows drive paths: C:\Users\...\foo.m4a or C:/Users/.../foo
  text = text.replace(/[A-Za-z]:[\\/][^\s"'<>|?*\u4e00-\u9fa5]*(?:[\\/][^\s"'<>|?*]+)*/g, " ");
  // Also catch Windows paths containing CJK folder names up to whitespace or punctuation
  text = text.replace(/[A-Za-z]:\\[^\s,，。！？;；"']+/g, " ");
  // Remove POSIX absolute paths like /Users/foo/bar or /home/foo/bar
  text = text.replace(/(?:^|\s)\/(?:Users|home|var|tmp|opt|etc|mnt)\/[^\s"'<>]+/g, " ");
  // Remove wxid / long random hex/base64 identifiers
  text = text.replace(/\bwxid_[a-z0-9_]+\b/gi, " ");
  text = text.replace(/\b[0-9a-f]{16,}\b/gi, " ");
  // Collapse whitespace
  text = text.replace(/\s+/g, " ").trim();
  return text;
}

function hasMissingSpecificPlatform(prompt: string, hits: SearchHit[]): string | null {
  for (const check of SPECIFIC_PLATFORM_CHECKS) {
    if (!check.re.test(prompt)) continue;
    const hitCoversIt = hits.slice(0, 3).some((h) => {
      const hay = `${h.id} ${h.name} ${h.description}`.toLowerCase();
      return check.matchWords.some((w) => hay.includes(w));
    });
    if (!hitCoversIt) {
      return check.matchWords[0];
    }
  }
  return null;
}

/**
 * Evaluate a user prompt in <15ms to decide whether SkillPalace should fire
 * a neural reflex reminder (local palace hit or GitHub self-evolution scout).
 */
export function evaluateReflex(
  prompt: string,
  state: PalaceState,
  config: PalaceConfig,
  usage: UsageMemory,
  preferredRoom?: string
): ReflexDecision {
  const rawTrim = (prompt || "").trim();
  if (!rawTrim || rawTrim.startsWith("/")) {
    return { triggered: false, mode: "none", topHits: [], message: "", sanitizedPrompt: "" };
  }

  const clean = sanitizePromptForReflex(rawTrim);
  if (!clean || clean.length < 4 || CHITCHAT_RE.test(clean)) {
    return { triggered: false, mode: "none", topHits: [], message: "", sanitizedPrompt: clean };
  }

  // Require at least some real natural-language letters/CJK (avoid pure timestamps/numbers/symbols)
  const meaningfulChars = clean.replace(/[^a-zA-Z\u4e00-\u9fa5]/g, "");
  if (meaningfulChars.length < 3) {
    return { triggered: false, mode: "none", topHits: [], message: "", sanitizedPrompt: clean };
  }

  const hits = searchPalace(state, clean, {
    limit: 5,
    config,
    usage,
    preferredRoom
  });

  const top = hits[0];
  const topScore = top?.score || 0;

  // Mode 1: User explicitly asked to look for better plugins/skills/MCPs online
  if (EXPLICIT_SCOUT_RE.test(clean)) {
    const localSummary =
      hits.length > 0
        ? `本地已有参考：${hits.slice(0, 3).map((h) => h.id).join(", ")}。`
        : "本地宫殿暂未命中相关项。";
    return {
      triggered: true,
      mode: "scout-explicit",
      room: top?.room,
      topHits: hits.slice(0, 4),
      sanitizedPrompt: clean,
      message:
        `[SkillPalace 进化侦察触发] 用户希望查找外部/GitHub 更优插件或 Skill。${localSummary}` +
        `请第一步调用 \`palace_scout(query)\` 检索 GitHub 高星开源 Skill/MCP 并对比本地宫殿；若发现优质方案，可询问用户是否调用 \`palace_evolve(repo)\` 一键收入宫殿自我迭代。`
    };
  }

  // Mode 1.5: Specific external platform/product mentioned that local palace genuinely lacks
  const missingPlatform = hasMissingSpecificPlatform(clean, hits);
  if (missingPlatform) {
    return {
      triggered: true,
      mode: "scout-gap",
      topHits: hits.slice(0, 2),
      sanitizedPrompt: clean,
      message:
        `[SkillPalace 进化雷达] 检测到你提到了「${missingPlatform}」，但本地记忆宫殿暂缺对应专属 Skill/MCP！` +
        `请第一步调用 \`palace_scout("${clean.slice(0, 36)}")\` 侦察 GitHub 高星开源插件/Skill，若有现成好方案可推荐给用户并通过 \`palace_evolve\` 一键收入宫殿自我迭代！`
    };
  }

  // Mode 2: Strong match in local Memory Palace (prevent model from winging it!)
  // Require high precision (42+) when prompt has no clear actionable tech/domain signal so casual chat never misfires
  const hasTechIntent = ACTIONABLE_TECH_RE.test(clean) || DOMAIN_SIGNAL_RE.test(clean);
  const hitThreshold = hasTechIntent ? 14 : 42;

  if (top && topScore >= hitThreshold) {
    const roomObj = state.rooms.find((r) => r.id === top.room);
    const roomLabel = roomObj ? `${roomObj.id}(${roomObj.nameZh})` : top.room;
    const picks = hits
      .slice(0, 4)
      .map((h) => `${h.itemType === "mcp" || h.itemType === "mcp_tool" ? "MCP:" : ""}${h.id}`)
      .join(", ");

    return {
      triggered: true,
      mode: "local-hit",
      room: top.room,
      topHits: hits.slice(0, 4),
      sanitizedPrompt: clean,
      message:
        `[SkillPalace 神经反射] 命中「${roomLabel}」| 高匹配抽屉：${picks}。` +
        `硬规则：严禁跳过宫殿凭空手写！第一步必须优先调 \`palace_draw_skill\` / \`palace_inspect_tool\` / \`palace_walk_route\` 抽取现成规范与工具提速；如发现本地工具仍有不足，可顺手调 \`palace_scout\` 查找 GitHub 更优升级方案。`
    };
  }

  // Mode 3: Actionable domain task but local palace has a gap -> trigger Self-Evolution Scout radar
  if (ACTIONABLE_TECH_RE.test(clean) && DOMAIN_SIGNAL_RE.test(clean) && topScore < 10) {
    return {
      triggered: true,
      mode: "scout-gap",
      topHits: hits.slice(0, 2),
      sanitizedPrompt: clean,
      message:
        `[SkillPalace 进化雷达] 检测到专业领域任务，但本地记忆宫殿暂缺高匹配 Skill/MCP！` +
        `请先调 \`palace_scout("${clean.slice(0, 40)}")\` 顺便侦察 GitHub 是否有成熟高星开源插件或 Skill 可用，若有好方案可先推荐给用户并支持通过 \`palace_evolve\` 一键收入宫殿迭代升级。`
    };
  }

  return { triggered: false, mode: "none", topHits: hits.slice(0, 2), message: "", sanitizedPrompt: clean };
}

async function loadDedupStore(): Promise<DedupStore> {
  const p = getPalacePaths().reflexDedupJson;
  if (!existsSync(p)) return { sessions: {} };
  try {
    const parsed = JSON.parse(await readFile(p, "utf8")) as DedupStore;
    if (parsed && parsed.sessions && typeof parsed.sessions === "object") return parsed;
  } catch {
    // ignore corrupt dedup cache
  }
  return { sessions: {} };
}

async function saveDedupStore(store: DedupStore): Promise<void> {
  const entries = Object.entries(store.sessions)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .slice(0, 64);
  const trimmed: DedupStore = { sessions: Object.fromEntries(entries) };
  const p = getPalacePaths().reflexDedupJson;
  await mkdir(dirname(p), { recursive: true });
  const payload = JSON.stringify(trimmed);
  const backoffs = [20, 50];
  for (let i = 0; i <= backoffs.length; i += 1) {
    const tmp = `${p}.${process.pid}.${randomBytes(2).toString("hex")}.tmp`;
    try {
      await writeFile(tmp, payload, "utf8");
      await rename(tmp, p);
      return;
    } catch {
      await unlink(tmp).catch(() => {});
      if (i < backoffs.length) {
        await new Promise((r) => setTimeout(r, backoffs[i]));
      } else {
        await writeFile(p, payload, "utf8").catch(() => {});
      }
    }
  }
}

function resolveSessionKey(client: string, payload: Record<string, unknown>, cwd: string): string {
  const raw =
    payload.conversationId ||
    payload.conversation_id ||
    payload.sessionId ||
    payload.session_id ||
    payload.threadId ||
    payload.thread_id;
  if (typeof raw === "string" && raw.trim()) {
    return `${client}:${raw.trim().slice(0, 64)}`;
  }
  return `${client}:cwd:${createHash("sha1").update(cwd).digest("hex").slice(0, 10)}`;
}

function formatMemoryDigestLine(mem: MemoryRecord, maxChars = 110): string {
  const flat = mem.content.replace(/\s+/g, " ").trim();
  const snippet = flat.length > maxChars ? `${flat.slice(0, maxChars - 1)}…` : flat;
  return `「${mem.title}」(${mem.tier}/${mem.sourceAgent}, id:${mem.id}): ${snippet}`;
}

/**
 * Runtime entrypoint invoked by Antigravity `PreInvocation` or Claude Code `UserPromptSubmit` hook.
 * Reads stdin JSON, deduplicates background-task wakeups, evaluates both Skill/MCP reflex AND
 * cross-agent shared memory handover/recall in <15ms, and writes client-specific JSON to stdout.
 */
export async function runReflexHook(client: "antigravity" | "claude", stdinText: string): Promise<string> {
  let payload: Record<string, unknown> = {};
  try {
    if (stdinText.trim()) {
      payload = JSON.parse(stdinText) as Record<string, unknown>;
    }
  } catch {
    return "{}";
  }

  if (client === "antigravity") {
    // Antigravity PreInvocation fires before EVERY model call in a turn.
    // Gate on invocationNum === 0 first.
    const invNum = typeof payload.invocationNum === "number" ? payload.invocationNum : 0;
    if (invNum !== 0) {
      return "{}";
    }
  }

  const prompt =
    client === "antigravity"
      ? String(payload.lastUserInput || payload.prompt || "")
      : String(payload.prompt || payload.lastUserInput || "");

  if (!prompt.trim()) return "{}";

  const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd();
  const sessionKey = resolveSessionKey(client, payload, cwd);
  const promptHash = createHash("sha1").update(prompt.trim()).digest("hex").slice(0, 16);

  // Deduplicate background-task wakeups where Antigravity resets invocationNum=0 with the SAME old lastUserInput
  const dedup = await loadDedupStore();
  const prevSession = dedup.sessions[sessionKey];
  if (client === "antigravity" && prevSession && prevSession.lastPromptHash === promptHash) {
    return "{}";
  }

  const projIdentity = resolveProjectIdentity(cwd);
  const projKey = projIdentity?.projectKey || "";
  const isFirstVisitToProjectInSession =
    Boolean(projKey) && !(prevSession?.bootstrappedProjects || []).includes(projKey);

  const [state, config, usage, hint, memories] = await Promise.all([
    loadPalaceState(),
    loadPalaceConfig(),
    loadUsageMemory(),
    detectWorkspaceHint(cwd),
    loadAllMemories().catch(() => [] as MemoryRecord[])
  ]);

  const decision = evaluateReflex(prompt, state, config, usage, hint?.defaultRoom);

  const cleanPrompt = sanitizePromptForReflex(prompt.trim());
  const isChitchat = !cleanPrompt || CHITCHAT_RE.test(cleanPrompt);
  const isResumeRecallIntent = Boolean(cleanPrompt) && RECALL_INTENT_RE.test(cleanPrompt);

  let memoryNotice = "";
  if (memories.length > 0 && (!isChitchat || isFirstVisitToProjectInSession || isResumeRecallIntent)) {
    const bundle = buildCrossAgentRecallBundle(memories, {
      prompt: isChitchat ? "" : cleanPrompt,
      cwd,
      room: decision.room || hint?.defaultRoom,
      includeBootstrapHandover: isFirstVisitToProjectInSession,
      forceResumeHandover: isResumeRecallIntent,
      config
    });

    const memParts: string[] = [];
    if (bundle.handover) {
      memParts.push(`最新交接(${bundle.handover.sourceAgent}): ${formatMemoryDigestLine(bundle.handover, 130)}`);
    }
    for (const h of bundle.relevant) {
      memParts.push(formatMemoryDigestLine(h.memory, 95));
    }

    if (memParts.length > 0) {
      memoryNotice =
        `[SkillPalace 跨端记忆接力] ${memParts.join(" | ")}。` +
        `如需完整细节可调 \`palace_recall(cwd)\`；完成阶段任务或换工具前请调 \`palace_remember(kind="handover")\` 留下交接单。`;
    }
  }

  // Update session dedup state
  const nextProjects = Array.from(
    new Set([...(prevSession?.bootstrappedProjects || []), ...(projKey ? [projKey] : [])])
  ).slice(-8);
  dedup.sessions[sessionKey] = {
    lastPromptHash: promptHash,
    bootstrappedProjects: nextProjects,
    updatedAt: Date.now()
  };
  await saveDedupStore(dedup);

  const combinedParts = [decision.triggered ? decision.message : "", memoryNotice].filter(Boolean);
  if (combinedParts.length === 0) {
    return "{}";
  }

  const finalMessage = combinedParts.join("\n");

  if (client === "antigravity") {
    // Strict protojson PreInvocationHookResult contract
    return JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: finalMessage
          }
        }
      ],
      terminationBehavior: ""
    });
  }

  // Claude Code UserPromptSubmit hook contract
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "UserPromptSubmit",
      additionalContext: finalMessage
    }
  });
}

/**
 * Zero-cost Stop / PreCompact hook: captures lightweight episodic work traces
 * (sanitized intent + recent git dirty files) into the shared memory vault so
 * switching agents mid-task never starts from a blank slate — without calling any paid LLM API.
 */
export async function runStopCaptureHook(
  client: "antigravity" | "claude",
  stdinText: string,
  event: "stop" | "precompact" = "stop"
): Promise<string> {
  let payload: Record<string, unknown> = {};
  try {
    if (stdinText.trim()) {
      payload = JSON.parse(stdinText) as Record<string, unknown>;
    }
  } catch {
    return "{}";
  }

  const config = await loadPalaceConfig();
  if (config.memoryAutoStopCapture === false) {
    return "{}";
  }

  const cwd = typeof payload.cwd === "string" && payload.cwd.trim() ? payload.cwd.trim() : process.cwd();
  const rawPrompt = String(
    payload.lastUserInput || payload.prompt || ""
  ).trim();
  const assistantSummary = sanitizePromptForReflex(
    String(payload.summary || payload.lastAssistantMessage || payload.response || "").trim()
  ).slice(0, 260);
  const cleanPrompt = sanitizePromptForReflex(rawPrompt);

  // Skip pure slash commands (e.g. `/compact`, `/goal`) or chitchat when there are no fresh repo edits
  const hasTechSignal =
    Boolean(cleanPrompt) &&
    cleanPrompt.length >= 6 &&
    !CHITCHAT_RE.test(cleanPrompt) &&
    (ACTIONABLE_TECH_RE.test(cleanPrompt) && DOMAIN_SIGNAL_RE.test(cleanPrompt));

  let recentChangedFiles: string[] = [];
  const proj = resolveProjectIdentity(cwd);
  if (proj && existsSync(join(proj.projectRoot, ".git"))) {
    try {
      const { stdout } = await execFileAsync("git", ["status", "--porcelain"], {
        cwd: proj.projectRoot,
        timeout: 800,
        windowsHide: true
      });
      const cutoffMs = Date.now() - 15 * 60 * 1000; // Only files genuinely touched in the last 15 minutes
      const candidates = String(stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .slice(0, 30);

      for (const line of candidates) {
        const statusCode = line.slice(0, 2).trim();
        const rel = line.slice(3).trim().replace(/^"|"$/g, "");
        if (!rel) continue;
        const abs = join(proj.projectRoot, rel);
        const st = await stat(abs).catch(() => null);
        if (st && st.mtimeMs >= cutoffMs) {
          recentChangedFiles.push(`${statusCode} ${rel}`);
          if (recentChangedFiles.length >= 10) break;
        }
      }
    } catch {
      recentChangedFiles = [];
    }
  }

  if (!hasTechSignal && recentChangedFiles.length === 0 && !assistantSummary) {
    return "{}";
  }

  const hourBucket = new Date().toISOString().slice(0, 13); // YYYY-MM-DDTHH
  const projKey = proj?.projectKey || "workspace";
  const projName = proj?.projectName || "Workspace";
  const fingerprint = `auto-${event}:${projKey}:${hourBucket}`;

  const lines: string[] = [
    `自动留底来源：\`${client}\` (${event} hook, 0 额外 API 费用)`,
    `项目：\`${projName}\` (\`${projKey}\`)`
  ];
  if (cleanPrompt) {
    lines.push(`任务意图：${cleanPrompt.slice(0, 200)}`);
  }
  if (assistantSummary) {
    lines.push(`阶段结论：${assistantSummary}`);
  }
  if (recentChangedFiles.length > 0) {
    lines.push("", "近 15 分钟真实改动文件：", ...recentChangedFiles.map((f) => `- \`${f}\``));
  }

  await saveMemory({
    title: `[自动留底] ${projName} (${hourBucket.replace("T", " ")}h)`,
    content: lines.join("\n"),
    tier: "episodic",
    kind: "fact",
    cwd,
    sourceAgent: `${client}-hook`,
    tags: ["auto-capture", event, client],
    importance: recentChangedFiles.length > 0 ? 3 : 2,
    originFingerprint: fingerprint
  }).catch(() => {});

  return "{}";
}
