import type {
  ComboRecord,
  McpServerRecord,
  PalaceArchitectureId,
  PalaceJourney,
  PalaceState,
  RoomDefinition,
  SkillRecord,
  UsageMemory
} from "./types.js";

export interface PalaceArchitectureSpec {
  id: PalaceArchitectureId;
  name: string;
  nameZh: string;
  tagline: string;
  subtitle: string;
  /** Architectural room geometry on a uniform 1020x540 SVG floorplan canvas (3x3 equal grid with clean corridors). */
  floorplanCoords: Record<string, { x: number; y: number; w: number; h: number; wing: string; doorNo: string }>;
}

// Uniform 3x3 architectural grid on 1020x540 canvas:
// Columns: x=24, 358, 692 (each w=304, corridor gap=30)
// Rows:    y=24, 198, 372 (each h=144, corridor gap=30)
const GRID_CELLS = [
  { x: 24,  y: 24,  w: 304, h: 144 },
  { x: 358, y: 24,  w: 304, h: 144 },
  { x: 692, y: 24,  w: 304, h: 144 },
  { x: 24,  y: 198, w: 304, h: 144 },
  { x: 358, y: 198, w: 304, h: 144 },
  { x: 692, y: 198, w: 304, h: 144 },
  { x: 24,  y: 372, w: 304, h: 144 },
  { x: 358, y: 372, w: 304, h: 144 },
  { x: 692, y: 372, w: 304, h: 144 }
] as const;

export const PALACE_ARCHITECTURES: PalaceArchitectureSpec[] = [
  {
    id: "florentine",
    name: "Florentine Archive",
    nameZh: "佛罗伦萨古典图书馆",
    tagline: "暖石膏象牙白 · 墨绿铜金 · 文艺复兴记忆回廊",
    subtitle: "Classical Renaissance Library — Warm Parchment, Deep Cypress & Burnished Brass",
    floorplanCoords: {
      "industrial-automation": { ...GRID_CELLS[0], wing: "西翼 · 重工大厅", doorNo: "Rm.01" },
      "finance-quant":         { ...GRID_CELLS[1], wing: "中庭 · 金库议事厅", doorNo: "Rm.02" },
      "video-media":           { ...GRID_CELLS[2], wing: "东翼 · 声影剧场", doorNo: "Rm.03" },
      "frontend-miniapp":      { ...GRID_CELLS[3], wing: "西廊 · 造物画室", doorNo: "Rm.04" },
      "cloud-data":            { ...GRID_CELLS[4], wing: "中厅 · 天文算盘室", doorNo: "Rm.05" },
      "security-reverse":      { ...GRID_CELLS[5], wing: "东廊 · 密文暗室", doorNo: "Rm.06" },
      "dev-workflow":          { ...GRID_CELLS[6], wing: "南翼 · 锻造工坊", doorNo: "Rm.07" },
      "productivity-ops":      { ...GRID_CELLS[7], wing: "南庭 · 驿站信使廊", doorNo: "Rm.08" },
      "inbox":                 { ...GRID_CELLS[8], wing: "门厅 · 迎宾收件台", doorNo: "Rm.00" }
    }
  },
  {
    id: "blueprint",
    name: "Swiss Engineering Blueprint",
    nameZh: "瑞士工程蓝图馆",
    tagline: "普鲁士晒图蓝 · 工程网格线 · 朱红游标标尺",
    subtitle: "Precision Architectural Blueprint — Prussian Blue, Drafting Grid & Vermilion Callouts",
    floorplanCoords: {
      "industrial-automation": { ...GRID_CELLS[0], wing: "ZONE A · 控制中枢", doorNo: "A-01" },
      "cloud-data":            { ...GRID_CELLS[1], wing: "ZONE B · 算力机房", doorNo: "B-02" },
      "security-reverse":      { ...GRID_CELLS[2], wing: "ZONE C · 逆向实验室", doorNo: "C-03" },
      "dev-workflow":          { ...GRID_CELLS[3], wing: "ZONE D · 工程流水线", doorNo: "D-04" },
      "frontend-miniapp":      { ...GRID_CELLS[4], wing: "ZONE E · 人机交互舱", doorNo: "E-05" },
      "video-media":           { ...GRID_CELLS[5], wing: "ZONE F · 渲染演播厅", doorNo: "F-06" },
      "finance-quant":         { ...GRID_CELLS[6], wing: "ZONE G · 量化交易台", doorNo: "G-07" },
      "productivity-ops":      { ...GRID_CELLS[7], wing: "ZONE H · 调度枢纽", doorNo: "H-08" },
      "inbox":                 { ...GRID_CELLS[8], wing: "DOCK · 待检入库口", doorNo: "IN-0" }
    }
  },
  {
    id: "pavilion",
    name: "Eastern Sutra Pavilion",
    nameZh: "东方藏经阁",
    tagline: "宣纸温灰 · 徽墨黛青 · 朱砂篆印留白美学",
    subtitle: "Minimalist Ink & Seal Pavilion — Rice Paper, Charcoal Ink & Cinnabar Stamp",
    floorplanCoords: {
      "industrial-automation": { ...GRID_CELLS[0], wing: "天工阁 · 机巧电气", doorNo: "壹" },
      "finance-quant":         { ...GRID_CELLS[1], wing: "聚宝轩 · 财策投研", doorNo: "贰" },
      "video-media":           { ...GRID_CELLS[2], wing: "幻影亭 · 音画剪裁", doorNo: "叁" },
      "frontend-miniapp":      { ...GRID_CELLS[3], wing: "丹青斋 · 界面营造", doorNo: "肆" },
      "cloud-data":            { ...GRID_CELLS[4], wing: "观星台 · 云数推演", doorNo: "伍" },
      "security-reverse":      { ...GRID_CELLS[5], wing: "照妖镜 · 逆向破壁", doorNo: "陆" },
      "dev-workflow":          { ...GRID_CELLS[6], wing: "百炼堂 · 研测之道", doorNo: "柒" },
      "productivity-ops":      { ...GRID_CELLS[7], wing: "传书驿 · 协同运维", doorNo: "捌" },
      "inbox":                 { ...GRID_CELLS[8], wing: "门房案 · 新籍待归", doorNo: "零" }
    }
  }
];

/**
 * Vivid, exaggerated mnemonic imagery per room (Method of Loci principle #4):
 * Concrete, absurd, high-contrast mental imagery boosts both human recall and LLM intent anchoring.
 */
export const DEFAULT_ROOM_MNEMONICS: Record<string, string> = {
  "industrial-automation":
    "门口矗立着一尊三米高、浑身劈啪冒蓝火的钢铁电工巨人，左手攥着冒烟的 380V 电缆卡尺，右手甩出一串会发光的博途梯形图闪电！",
  "finance-quant":
    "一只戴着防爆钢盔的纯金牛头犬，正举着巨型扫雷金属探测器，在翻滚的红绿 K 线海浪里嗅出每一颗暴雷基金！",
  "video-media":
    "一卷会自己挥剪刀砍掉“嗯啊废话”的胶片巨兽，一边跟着鼓点蹦迪，一边往天上喷射会跳舞的字幕弹幕！",
  "frontend-miniapp":
    "一位长着六条手臂的建筑画师，脚踩滑板在微信 Skyline 轨道上漂移，随手甩出像素级对齐的玻璃幕墙！",
  "cloud-data":
    "一座漂浮在云海上的巨型青铜算盘塔，千万条彩色光流瀑布从 BigQuery 穹顶倾泻而下，瞬间炼出纯净数据晶体！",
  "security-reverse":
    "穿黑色风衣的 X 光透视侦探，拿一把发光撬棍把封闭黑盒“咔嚓”撬开，里面旋转的每一颗字节齿轮都无所遁形！",
  "dev-workflow":
    "一座轰鸣的自动化瑞士钟表锻造炉，代码丢进去自动红绿重构、放大镜抓虫，再由隐形机械臂精准测试打包！",
  "productivity-ops":
    "一群背着信筒的发条机械鸽在拱廊里高速穿梭，把文档、笔记、跨端消息一秒投递到对应桌面！",
  "inbox":
    "大门玄关处一张滴答作响的黄铜分拣转盘，所有新闯进宫殿的神秘卷轴都先落在这里，等你轻轻一甩归入正殿！"
};

export function generateDefaultJourneys(
  skills: Record<string, SkillRecord>,
  mcpServers: Record<string, McpServerRecord>,
  existing: PalaceJourney[] = []
): PalaceJourney[] {
  const manual = existing.filter((j) => !j.autoGenerated);
  const auto: PalaceJourney[] = [];

  const hasSkill = (id: string) => Boolean(skills[id]);
  const hasMcp = (id: string) => Boolean(mcpServers[id]);
  const pickSkills = (candidates: string[]) => candidates.filter(hasSkill);
  const pickMcps = (candidates: string[]) => candidates.filter(hasMcp);

  // Journey 1: Industrial Full-Lifecycle Delivery Route
  const indStations: PalaceJourney["stations"] = [
    {
      step: 1,
      title: "强电计算与选型",
      room: "industrial-automation",
      skills: pickSkills(["fa-electrical-calc"]),
      mcpServers: pickMcps(["fa_elec_calc"]),
      mnemonicCue: "先过门口闪电秤，严禁心算强电参数，先称电流和空开！"
    },
    {
      step: 2,
      title: "原理图审查与出图",
      room: "industrial-automation",
      skills: pickSkills(["gurun-schematic-standard", "elec-schematic-review"]),
      mcpServers: pickMcps(["fa_autocad_elec", "fa_eplan"]),
      mnemonicCue: "拿起红蓝审图放大镜，给每条母排和端子排照 X 光！"
    },
    {
      step: 3,
      title: "PLC 编程与仿真",
      room: "industrial-automation",
      skills: pickSkills(["tia-naming", "tia-scl-style", "tia-fb-templates", "plc-spec-driven", "openprimo"]),
      mcpServers: pickMcps(["fa_tia_portal", "fa_tia_module_mount", "fa_tia_netconfig", "fa_codesys"]),
      mnemonicCue: "把规范铁锤敲进博途/CODESYS，先仿真再下装！"
    },
    {
      step: 4,
      title: "HMI / SCADA 三端联动",
      room: "industrial-automation",
      skills: pickSkills(["mcgs-var-sync", "industrial-scada-delivery"]),
      mcpServers: pickMcps(["fa_mcgs_sync", "fa_plctap", "fa_modbus"]),
      mnemonicCue: "拉起 PLC↔触摸屏↔上位机三股黄金桥，现场抓包验收闭环！"
    }
  ].filter((st) => st.skills.length > 0 || st.mcpServers.length > 0);

  if (indStations.length >= 2) {
    auto.push({
      id: "journey-industrial-delivery",
      title: "工控整厂交付漫游路线",
      description: "从强电选型、原理图审查、PLC 编程到 HMI/SCADA 联调的端到端记忆动线",
      mnemonicStory: "进工控大门先称电流→再照图纸→锻造梯形图→最后三端握手通电验收！",
      stations: indStations.map((s, idx) => ({ ...s, step: idx + 1 })),
      autoGenerated: true
    });
  }

  // Journey 2: Finance Research & Risk Audit Route
  const finStations: PalaceJourney["stations"] = [
    {
      step: 1,
      title: "财经情报与舆情雷达",
      room: "finance-quant",
      skills: pickSkills(["finance-news", "alphaear-news", "alphaear-sentiment"]),
      mcpServers: [],
      mnemonicCue: "先听牛头犬耳朵里的 7×24 财经警报！"
    },
    {
      step: 2,
      title: "行情与基本面取数",
      room: "finance-quant",
      skills: pickSkills(["astock-data-source", "akshare-stock", "tushare-data"]),
      mcpServers: [],
      mnemonicCue: "打开多源水龙头，把 K 线与财报原汁灌进验钞机！"
    },
    {
      step: 3,
      title: "深度尽调与风险排雷",
      room: "finance-quant",
      skills: pickSkills(["fund-deep-research", "minesweeper", "portfolio-health-check", "portfolio-risk-radar"]),
      mcpServers: [],
      mnemonicCue: "戴上防爆头盔扫雷，一票否决项亮红灯立刻绕道！"
    }
  ].filter((st) => st.skills.length > 0);

  if (finStations.length >= 2) {
    auto.push({
      id: "journey-finance-research",
      title: "A股与基金投研扫雷路线",
      description: "先看宏观快讯与情绪，再拉权威行情财报，最后穿透持仓做排雷体检",
      mnemonicStory: "金牛犬先竖耳听新闻→再喝数据源泉→最后举扫雷器排净红旗雷区！",
      stations: finStations.map((s, idx) => ({ ...s, step: idx + 1 })),
      autoGenerated: true
    });
  }

  // Journey 3: Video Production Pipeline Route
  const vidStations: PalaceJourney["stations"] = [
    {
      step: 1,
      title: "环境体检与删词剪口播",
      room: "video-media",
      skills: pickSkills(["chengfeng-check-updates", "chengfeng-cut"]),
      mcpServers: [],
      mnemonicCue: "胶片怪兽先热身，咔嚓剪光所有口误和停顿！"
    },
    {
      step: 2,
      title: "精准字幕与分镜配画面",
      room: "video-media",
      skills: pickSkills(["chengfeng-subtitle", "chengfeng-visual", "remotion-captions", "hyperframes"]),
      mcpServers: [],
      mnemonicCue: "把金句贴上字幕轨道，盖上圈重点与节奏动效！"
    },
    {
      step: 3,
      title: "烧录渲染出成片",
      room: "video-media",
      skills: pickSkills(["chengfeng-export", "remotion-render", "video-shotcraft"]),
      mcpServers: [],
      mnemonicCue: "推进终极渲染熔炉，一键吐出高清 MP4 成片！"
    }
  ].filter((st) => st.skills.length > 0);

  if (vidStations.length >= 2) {
    auto.push({
      id: "journey-video-studio",
      title: "口播与视觉成片工坊路线",
      description: "从口播去废话、字幕分屏、分镜动效到最终渲染成片的标准流水线",
      mnemonicStory: "胶片怪兽先砍废话→再喷字幕穿花衣→最后跳进熔炉炼出成片！",
      stations: vidStations.map((s, idx) => ({ ...s, step: idx + 1 })),
      autoGenerated: true
    });
  }

  // Journey 4: Cross-Wing Engineering Loop (Dev -> Security -> Ops)
  const engStations: PalaceJourney["stations"] = [
    {
      step: 1,
      title: "测试驱动与架构设计",
      room: "dev-workflow",
      skills: pickSkills(["tdd", "diagnosing-bugs", "code-review"]),
      mcpServers: pickMcps(["node_repl"]),
      mnemonicCue: "先立红绿测试靶心，再敲第一行代码！"
    },
    {
      step: 2,
      title: "前端视觉与交互打磨",
      room: "frontend-miniapp",
      skills: pickSkills(["frontend-design", "ui-ux-pro-max", "web-design-guidelines"]),
      mcpServers: [],
      mnemonicCue: "请六臂画师擦掉 AI 塑料味，上真实建筑级排版！"
    },
    {
      step: 3,
      title: "安全审计与逆向核验",
      room: "security-reverse",
      skills: pickSkills(["security-best-practices", "reverse-engineer-anything", "craft-anything"]),
      mcpServers: pickMcps(["rea", "craft-anything"]),
      mnemonicCue: "拉 X 光侦探过安检，查净安全隐患后放行！"
    }
  ].filter((st) => st.skills.length > 0 || st.mcpServers.length > 0);

  if (engStations.length >= 2) {
    auto.push({
      id: "journey-fullstack-craft",
      title: "跨殿全栈研测与安审路线",
      description: "串联研发工程室 → 前端造物厅 → 安全逆向室的跨房间记忆走廊",
      mnemonicStory: "锻造炉写好测过→送画室精装→最后过黑风衣侦探的 X 光安检门！",
      stations: engStations.map((s, idx) => ({ ...s, step: idx + 1 })),
      autoGenerated: true
    });
  }

  return [...manual, ...auto];
}

export interface MemoryHealthReport {
  overallStrength: number;
  hotCount: number;
  warmCount: number;
  dustyCount: number;
  dueForReview: Array<{
    itemType: "skill" | "mcp";
    id: string;
    name: string;
    room: string;
    strength: number;
    useCount: number;
    reason: string;
    samplePrompt: string;
  }>;
}

/**
 * Ebbinghaus-inspired Spaced Repetition & Memory Decay analyzer.
 * Computes memory strength (0-100) from usage frequency, recency, and review streak.
 */
export function computeMemoryHealth(
  state: PalaceState,
  usage: UsageMemory
): MemoryHealthReport {
  const now = Date.now();
  const dueList: MemoryHealthReport["dueForReview"] = [];
  let sumStrength = 0;
  let totalItems = 0;
  let hotCount = 0;
  let warmCount = 0;
  let dustyCount = 0;

  const evaluate = (
    itemType: "skill" | "mcp",
    id: string,
    name: string,
    room: string,
    pinned: boolean,
    description: string,
    tags: string[]
  ) => {
    totalItems += 1;
    const key = `${itemType}:${id}`;
    const count = usage.itemCounts[key] || 0;
    const reviewRec = usage.reviewStates?.[key];
    const lastTrace = usage.recentTraces.find((t) => t.itemId === id && t.itemType === itemType);
    const lastAt = reviewRec?.lastReviewedAt || lastTrace?.timestamp;

    let strength = pinned ? 85 : 32;
    if (count > 0) {
      strength = Math.min(98, 52 + Math.round(Math.log2(1 + count) * 18));
    }
    if (reviewRec) {
      strength = Math.min(100, Math.max(strength, 55 + reviewRec.streak * 14));
    }

    // Apply gentle time decay when untouched for days
    if (lastAt) {
      const daysAgo = Math.max(0, (now - Date.parse(lastAt)) / (1000 * 60 * 60 * 24));
      const stabilityDays = Math.max(3, (reviewRec?.intervalDays || 4) + count * 2);
      const decayFactor = Math.exp(-daysAgo / (stabilityDays * 2.5));
      strength = Math.max(12, Math.round(strength * decayFactor));
    }

    sumStrength += strength;
    if (strength >= 75) hotCount += 1;
    else if (strength >= 45) warmCount += 1;
    else dustyCount += 1;

    const isDue =
      !reviewRec ||
      (reviewRec.nextReviewAt && Date.parse(reviewRec.nextReviewAt) <= now) ||
      strength < 45;

    if (isDue && room !== "inbox") {
      const keyword = tags[0] || name;
      dueList.push({
        itemType,
        id,
        name,
        room,
        strength,
        useCount: count,
        reason:
          count === 0
            ? "尚未激活过（建议做一次召回演练检验 AI 命中率）"
            : strength < 45
              ? "记忆热度衰减，建议巡殿巩固"
              : "到达间隔复习周期",
        samplePrompt: buildSampleRecallPrompt(name, description, keyword)
      });
    }
  };

  for (const s of Object.values(state.skills)) {
    evaluate("skill", s.id, s.name, s.room, s.pinned, s.description, s.tags);
  }
  for (const m of Object.values(state.mcpServers)) {
    evaluate("mcp", m.id, m.name, m.room, m.pinned, m.description || m.id, m.tags);
  }

  // Prioritize items with rich descriptions & varied rooms for engaging review drills
  dueList.sort((a, b) => a.strength - b.strength || a.room.localeCompare(b.room));

  return {
    overallStrength: totalItems > 0 ? Math.round(sumStrength / totalItems) : 100,
    hotCount,
    warmCount,
    dustyCount,
    dueForReview: dueList.slice(0, 24)
  };
}

function buildSampleRecallPrompt(name: string, description: string, keyword: string): string {
  const cleanDesc = (description || "").replace(/\s+/g, " ").trim();
  if (cleanDesc.length >= 12) {
    const snippet = cleanDesc
      .split(/[。.!?\n]/)[0]
      .slice(0, 48)
      .replace(/[,，;；:：\s-]+$/, "")
      .trim();
    if (snippet) return `帮我处理：${snippet}`;
  }
  return `我要使用 ${keyword} (${name}) 相关能力`;
}

/**
 * Enrich rooms with default vivid mnemonics when missing.
 */
export function ensureRoomMnemonics(rooms: RoomDefinition[]): RoomDefinition[] {
  return rooms.map((r) => ({
    ...r,
    mnemonic: r.mnemonic || DEFAULT_ROOM_MNEMONICS[r.id] || `一扇刻着「${r.nameZh}」铜牌的记忆之门。`
  }));
}

/**
 * Build cross-item associative links (Tunnels) from combos, journeys, and user links.
 */
export function buildAssociativeLinks(
  state: PalaceState
): Array<{ from: string; to: string; kind: "combo" | "journey" | "manual"; label: string }> {
  const links: Array<{ from: string; to: string; kind: "combo" | "journey" | "manual"; label: string }> = [];
  const seen = new Set<string>();

  const pushLink = (
    from: string,
    to: string,
    kind: "combo" | "journey" | "manual",
    label: string
  ) => {
    if (!from || !to || from === to) return;
    const key = [from, to].sort().join("<->");
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ from, to, kind, label });
  };

  for (const c of state.combos as ComboRecord[]) {
    for (const s of c.skills.slice(0, 4)) {
      for (const m of c.mcpServers.slice(0, 4)) {
        pushLink(s, m, "combo", c.title);
      }
    }
  }

  for (const s of Object.values(state.skills)) {
    for (const peer of s.links || []) {
      pushLink(s.id, peer, "manual", "手动记忆连桥");
    }
  }
  for (const m of Object.values(state.mcpServers)) {
    for (const peer of m.links || []) {
      pushLink(m.id, peer, "manual", "手动记忆连桥");
    }
  }

  return links;
}
