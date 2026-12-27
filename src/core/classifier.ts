import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ComboRecord, McpServerRecord, RoomDefinition, SkillRecord } from "./types.js";

export const DEFAULT_ROOMS: RoomDefinition[] = [
  {
    id: "industrial-automation",
    name: "Industrial & PLC",
    nameZh: "工控殿堂",
    icon: "⚙️",
    description: "PLC, HMI, SCADA, CAD schematics, electrical calculations, VFD/servo, field bus protocols",
    descriptionZh: "PLC、触摸屏 HMI、SCADA、电气原理图 CAD、强电计算、变频伺服与工业通讯调试",
    keywords: [
      "plc", "tia", "siemens", "s7", "s7-1200", "s7-1500", "200smart", "smart200",
      "mitsubishi", "fx3u", "fx5u", "gxworks", "gx3", "gxw2", "melsec", "iqr", "gt-designer", "codesys", "twincat",
      "mcgs", "mcgspro", "ebpro", "hmi", "scada", "wincc", "openprimo",
      "modbus", "opcua", "profinet", "mqtt", "sparkplug", "pcap", "serial", "plctap",
      "eplan", "autocad", "cad", "schematic", "elec", "electrical", "vfd", "servo",
      "pid", "gurun", "fa-", "fa_", "ee-", "ee_", "commissioning", "工控", "电气", "博途", "西门子",
      "三菱", "昆仑通态", "触摸屏", "上位机", "原理图", "梯形图", "强电", "变频器", "伺服", "调试"
    ],
    builtin: true
  },
  {
    id: "finance-quant",
    name: "Finance & Quant",
    nameZh: "金融投研室",
    icon: "📈",
    description: "Equities, mutual funds, ETFs, financial news, portfolio diagnostics, quant backtesting",
    descriptionZh: "A股行情、公募基金与 ETF 筛选、财报分析、组合诊断、风险排雷与财经快讯",
    keywords: [
      "stock", "astock", "ashare", "fund", "etf", "akshare", "tushare", "finance",
      "portfolio", "alphaear", "sentiment", "signal", "minesweeper", "invest",
      "taxue", "sector", "valuation", "quant", "trading", "earnings",
      "股票", "a股", "基金", "持仓", "排雷", "财报", "估值", "量化", "财经", "投研", "券商"
    ],
    builtin: true
  },
  {
    id: "video-media",
    name: "Video & Media Studio",
    nameZh: "影音工坊",
    icon: "🎬",
    description: "Video editing, Remotion, HyperFrames, subtitles, storyboards, voiceover, AI video",
    descriptionZh: "口播剪辑、字幕制作、分镜动画、Remotion、HyperFrames、AI 视频与音画后期",
    keywords: [
      "video", "remotion", "hyperframes", "chengfeng", "subtitle", "caption", "create-image",
      "media", "audio", "voiceover", "heygen", "seedance", "shotcraft", "storyboard",
      "moneyprinter", "ffmpeg", "render", "cut", "videocut", "animation",
      "视频", "剪辑", "口播", "字幕", "分镜", "渲染", "成片", "配音", "影音"
    ],
    builtin: true
  },
  {
    id: "frontend-miniapp",
    name: "Frontend & MiniApp",
    nameZh: "前端与小程序厅",
    icon: "🎨",
    description: "React, Next.js, UI/UX design systems, CSS, WeChat Mini Program & Skyline engine",
    descriptionZh: "React/Next.js、UI/UX 设计规范、微信小程序原生与 Skyline 渲染引擎",
    keywords: [
      "frontend", "react", "next", "nextjs", "vercel", "ui", "ux", "design",
      "web", "css", "wxss", "html", "tailwind", "component", "accessibility",
      "skyline", "wechat", "miniprogram", "worklet", "wxml", "figma", "canva",
      "前端", "界面", "视觉", "小程序", "微信", "交互", "排版", "样式"
    ],
    builtin: true
  },
  {
    id: "cloud-data",
    name: "Cloud, Data & ML",
    nameZh: "云数实验室",
    icon: "☁️",
    description: "GCP, BigQuery, Spark, Dataform, dbt, Dataflow, SQL, Postgres, notebooks, ML pipelines",
    descriptionZh: "GCP 云平台、BigQuery、Spark、dbt/Dataform 数据管道、数据库与机器学习",
    keywords: [
      "gcp", "bigquery", "spark", "dataproc", "dataform", "dbt", "dataflow",
      "composer", "sql", "postgres", "supabase", "database", "etl", "elt",
      "schema", "ml", "machine-learning", "notebook", "visualization", "data-agent",
      "cloud", "gcloud", "bq", "pipeline", "autocleaning", "数据", "数仓", "机器学习"
    ],
    builtin: true
  },
  {
    id: "security-reverse",
    name: "Security & Reverse Eng",
    nameZh: "安全逆向室",
    icon: "🛡️",
    description: "Vulnerability hunting, SRC reporting, binary/JS reverse engineering, security audits",
    descriptionZh: "授权漏洞挖掘、SRC 报告、逆向工程（REA/Craft-Anything）与代码安全审计",
    keywords: [
      "security", "src", "butian", "vuln", "pentest", "reverse", "decompile",
      "rea", "craft-anything", "jadx", "binary", "firmware", "audit", "owasp",
      "ig5", "bindiff", "waf", "bypass", "payload", "business-logic", "race", "triage",
      "安全", "漏洞", "补天", "白帽", "逆向", "反编译", "固件", "微码", "绕过"
    ],
    builtin: true
  },
  {
    id: "dev-workflow",
    name: "Dev Engineering",
    nameZh: "研发工程室",
    icon: "🛠️",
    description: "TDD, code review, bug diagnosis, browser automation, git, Python/Node tooling, orchestration",
    descriptionZh: "TDD 测试驱动、代码审查、Bug 诊断、浏览器自动化、编排调度与通用研发工具",
    keywords: [
      "tdd", "code-review", "review", "diagnos", "debug", "bug", "test", "git",
      "browser", "ego-browser", "tabbit", "orca", "computer-use", "playwright", "puppeteer",
      "python", "node", "repl", "orchestrat", "codex", "workflow", "automation",
      "mcp-app", "plugin", "skill", "migrate", "devils-advocate", "grill",
      "测试", "审查", "排错", "调试", "浏览器", "编排", "调度", "依赖"
    ],
    builtin: true
  },
  {
    id: "productivity-ops",
    name: "Workspace & Ops",
    nameZh: "协同与运维廊",
    icon: "🗂️",
    description: "Office docs, notes, chat bridges, SSH, remote agents, knowledge bases, general utilities",
    descriptionZh: "Office 文档、通讯桥接、知识库、SSH 运维、跨端协作与日常效率工具",
    keywords: [
      "office", "doc", "excel", "word", "pdf", "notion", "obsidian", "clawchat",
      "ask-gemini", "gemini-bridge", "quota", "ssh", "free-model", "web-search",
      "search", "chat", "memory", "conversations", "find-skills", "generative",
      "文档", "笔记", "知识库", "搜索", "对话", "通讯", "协同"
    ],
    builtin: true
  },
  {
    id: "inbox",
    name: "Inbox (Uncategorized)",
    nameZh: "待整理收件箱",
    icon: "📥",
    description: "Newly ingested skills or MCPs awaiting manual or AI-assisted room assignment",
    descriptionZh: "新自动纳管但置信度较低的能力暂存区，随时可检索并一键归入正式房间",
    keywords: [],
    builtin: true
  }
];

const SYSTEM_BASE_NAME_PATTERNS = [
  /^agy-fast$/i,
  /^agy-memory$/i,
  /^skill-palace$/i,
  /^memory-palace$/i,
  /^accidental-data-loss-prevention$/i,
  /^codex-orchestrator$/i,
  /^find-skills$/i
];

export interface ClassificationResult {
  room: string;
  confidence: number;
  tags: string[];
  isSystemBase: boolean;
}

export function isSystemBaseSkill(name: string, dirPath?: string): boolean {
  if (SYSTEM_BASE_NAME_PATTERNS.some((re) => re.test(name.trim()))) {
    return true;
  }
  if (dirPath) {
    if (existsSync(join(dirPath, "hooks.json")) || existsSync(join(dirPath, "plugin.json"))) {
      return true;
    }
  }
  return false;
}

export function isSystemBaseMcp(id: string): boolean {
  return /^(agy[-_]?fast|agy[-_]?memory|skill[-_]?palace|memory[-_]?palace)$/i.test(id.trim());
}

/**
 * Deterministic multi-room bilingual rule classifier.
 */
export function classifyCapability(
  input: {
    id: string;
    name: string;
    description: string;
    extraText?: string;
    dirPath?: string;
    kind: "skill" | "mcp";
  },
  rooms: RoomDefinition[] = DEFAULT_ROOMS
): ClassificationResult {
  const isBase =
    input.kind === "skill"
      ? isSystemBaseSkill(input.name, input.dirPath)
      : isSystemBaseMcp(input.id);

  const idLower = input.id.toLowerCase();
  const nameLower = input.name.toLowerCase();
  const descLower = (input.description || "").toLowerCase();
  const extraLower = (input.extraText || "").toLowerCase();

  let bestRoom = "inbox";
  let bestScore = 0;
  const matchedTags = new Set<string>();

  for (const room of rooms) {
    if (room.id === "inbox") continue;
    let score = 0;
    const roomMatches: string[] = [];

    for (const kwRaw of room.keywords) {
      const kw = kwRaw.toLowerCase();
      if (!kw) continue;

      let hitWeight = 0;
      if (idLower === kw || nameLower === kw) {
        hitWeight = 8;
      } else if (idLower.includes(kw) || nameLower.includes(kw)) {
        hitWeight = kw.length >= 4 ? 5 : 3;
      } else if (descLower.includes(kw)) {
        hitWeight = kw.length >= 4 ? 2.5 : 1.5;
      } else if (extraLower && extraLower.includes(kw)) {
        hitWeight = 1;
      }

      if (hitWeight > 0) {
        score += hitWeight;
        roomMatches.push(kw);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestRoom = room.id;
      matchedTags.clear();
      for (const m of roomMatches.slice(0, 8)) matchedTags.add(m);
    }
  }

  // Extract additional helpful tags from id/name tokens
  for (const token of idLower.split(/[^a-z0-9\u4e00-\u9fa5]+/)) {
    if (token.length >= 2 && matchedTags.size < 10) {
      matchedTags.add(token);
    }
  }

  const confidence = bestScore >= 6 ? 0.95 : bestScore >= 3 ? 0.78 : bestScore >= 1.5 ? 0.55 : 0.2;
  if (bestScore < 1.5) {
    bestRoom = "inbox";
  }

  return {
    room: bestRoom,
    confidence,
    tags: Array.from(matchedTags),
    isSystemBase: isBase
  };
}

/**
 * Auto-discover natural Skill <-> MCP workflow combos inside the same room.
 */
export function discoverAutoCombos(
  skills: Record<string, SkillRecord>,
  mcpServers: Record<string, McpServerRecord>,
  existingCombos: ComboRecord[]
): ComboRecord[] {
  const manualCombos = existingCombos.filter((c) => !c.autoGenerated);
  const autoCombos: ComboRecord[] = [];

  const comboSpecs: Array<{
    id: string;
    title: string;
    room: string;
    description: string;
    skillPattern: RegExp;
    mcpPattern: RegExp;
    triggerKeywords: string[];
  }> = [
    {
      id: "combo-industrial-elec-cad",
      title: "电气计算与原理图出图连招",
      room: "industrial-automation",
      description: "先用 fa_elec_calc 计算强电参数与物料选型，再按原理图规范审查与出图",
      skillPattern: /(elec|gurun|schematic)/i,
      mcpPattern: /(elec_calc|autocad|eplan)/i,
      triggerKeywords: ["原理图", "强电计算", "选型", "电柜", "schematic", "cad"]
    },
    {
      id: "combo-industrial-tia-plc",
      title: "西门子博途 PLC 工程连招",
      room: "industrial-automation",
      description: "按命名与 SCL/LAD 规范生成程序，联动 TIA Openness / 硬件组态 / 配网 MCP",
      skillPattern: /(tia-|plc-spec|openprimo)/i,
      mcpPattern: /(fa_tia|fa_smart200)/i,
      triggerKeywords: ["博途", "西门子", "tia", "s7-1500", "s7-1200", "梯形图", "scl"]
    },
    {
      id: "combo-industrial-mcgs-hmi",
      title: "PLC 与昆仑通态 MCGS 变量同步连招",
      room: "industrial-automation",
      description: "同步 PLC 变量到 McgsPro/McgsStu 工程并做画面联调验收",
      skillPattern: /(mcgs|scada|hmi)/i,
      mcpPattern: /(mcgs_sync|plctap|modbus)/i,
      triggerKeywords: ["昆仑通态", "mcgs", "触摸屏", "hmi", "变量同步", "上位机"]
    },
    {
      id: "combo-industrial-codesys",
      title: "CODESYS 软 PLC 联调连招",
      room: "industrial-automation",
      description: "CODESYS 工程编译、Modbus 通道绑定与通讯抓包验证",
      skillPattern: /(codesys|commissioning)/i,
      mcpPattern: /(codesys|modbus|opcua|plctap)/i,
      triggerKeywords: ["codesys", "软plc", "modbus", "抓包", "现场调试"]
    },
    {
      id: "combo-security-reverse",
      title: "软件逆向与安全分析连招",
      room: "security-reverse",
      description: "使用 REA 与 Craft-Anything 逆向工具链配合标准分析流程",
      skillPattern: /(reverse|craft-anything|security|butian)/i,
      mcpPattern: /(^rea$|craft-anything)/i,
      triggerKeywords: ["逆向", "反编译", "漏洞", "src", "reverse", "decompile"]
    },
    {
      id: "combo-cloud-bigquery",
      title: "GCP BigQuery 数据管道连招",
      room: "cloud-data",
      description: "BigQuery SQL / Dataform / dbt 搭配数据洞察与 Notebook 工具",
      skillPattern: /(bigquery|dataform|dbt|spark|gcp)/i,
      mcpPattern: /(data-agent|notebooks|visualization)/i,
      triggerKeywords: ["bigquery", "gcp", "dataform", "dbt", "spark", "数仓"]
    }
  ];

  const allSkills = Object.values(skills);
  const allMcps = Object.values(mcpServers);

  for (const spec of comboSpecs) {
    const matchedSkills = allSkills
      .filter((s) => spec.skillPattern.test(s.id) || spec.skillPattern.test(s.name))
      .map((s) => s.id);
    const matchedMcps = allMcps
      .filter((m) => spec.mcpPattern.test(m.id) || spec.mcpPattern.test(m.name))
      .map((m) => m.id);

    if (matchedSkills.length > 0 && matchedMcps.length > 0) {
      const prev = existingCombos.find((c) => c.id === spec.id);
      autoCombos.push({
        id: spec.id,
        title: spec.title,
        room: spec.room,
        description: spec.description,
        skills: matchedSkills.slice(0, 8),
        mcpServers: matchedMcps.slice(0, 8),
        triggerKeywords: spec.triggerKeywords,
        autoGenerated: true,
        useCount: prev?.useCount || 0
      });
    }
  }

  return [...manualCombos, ...autoCombos];
}
