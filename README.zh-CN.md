# 🏛️ SkillPalace — AI 能力记忆宫殿

**用古代记忆大师的「记忆宫殿法」统一管理全机 100+ Skills、30+ MCP Servers 与**「跨 Agent 共享记忆（Obsidian 明文双链 + 生物抗遗忘）」**，跨 10 大主流 AI 客户端实时互通，每轮开局上下文 Token 直降 90% ~ 95%+。**

[English](./README.md) · [简体中文](./README.zh-CN.md) · [版本发布](https://github.com/Huii1/skill-palace/releases) · [功能许愿池 / 提建议](https://github.com/Huii1/skill-palace/issues/new?template=feature_request.yml)

[![Release v2.0.0](https://img.shields.io/badge/release-v2.0.0-D8AE63?style=flat-square)](https://github.com/Huii1/skill-palace/releases/tag/v2.0.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-38BDF8?style=flat-square)](https://nodejs.org)
[![MCP Compatible](https://img.shields.io/badge/MCP-Stdio%20%7C%20SSE%20%7C%20HTTP-8B5CF6?style=flat-square)](https://modelcontextprotocol.io)

---

<p align="center">
  <img src="./docs/assets/palace-florentine.png" alt="SkillPalace 佛罗伦萨古典图书馆记忆宫殿工作台" width="96%" />
</p>

## 为什么你需要 SkillPalace？

如果你重度使用 **Claude Code、Cursor、Antigravity、Codex、Trae、Cline、Roo Code、Windsurf、DSH、Gemini CLI**，一定撞过这三大痛点：

1. **开局烧爆 Token**：装了 100+ 个 Skill 和几十个 MCP 后，每次新开窗口什么还没问，光工具定义就先吃掉 **50,000 ~ 85,000+ Tokens**，直接触发上下文截断、响应变慢、额度飞快见底。
2. **多端散乱重复**：每个 AI 工具的配置格式和目录都不一样（JSON / TOML / YAML），新装个插件到处拷、极难维护。
3. **收起来怕 AI 忘了用**：把插件藏进二级网关，长对话聊到第 20 轮 AI 就忘了去查，又开始自己凭空瞎写。

**真机实测数据（189 Skills + 44 MCP Servers）：**

```text
安装前：每轮开局消耗 84,372 Tokens（44 个 MCP 进程 + 189 份 Skill 元数据全量平铺）
安装后：每轮开局消耗  5,377 Tokens（直省 -93.6%，每轮省下约 78,995 Tokens！）
```

---

## 🎨 三套建筑级记忆宫殿工作台 + GitHub 进化雷达

| 瑞士工程蓝图馆 & 巡殿路线 | 东方藏经阁 | GitHub 全网双栖进化雷达 |
| :---: | :---: | :---: |
| ![瑞士工程蓝图馆](./docs/assets/palace-blueprint.png) | ![东方藏经阁](./docs/assets/palace-pavilion.png) | ![GitHub 进化雷达](./docs/assets/palace-evolve.png) |

---

## ⚡ 30 秒极速上手（自带无损快照，不怕弄坏环境）

> 环境要求：Node.js `>= 20.0.0`（支持 Windows / macOS / Linux）

```bash
# 1. 克隆并安装全局命令 palace
git clone https://github.com/Huii1/skill-palace.git
cd skill-palace && npm install && npm run build && npm link

# 2. 只读扫描本机所有 AI 客户端，先看一眼你能省多少 Token（绝不改任何文件）
palace scan

# 3. 打开高颜值本地 2D 记忆宫殿可视化工作台（支持拖拽归房、换建筑风格、一键体检/生效/回滚）
palace ui

# 4. 新手一键初始化：自动创建无损备份快照 + 归档冷库 + 挂载统一网关 + 安装 <15ms 神经反射钩子
palace init --yes

# 任何时候不满意或想恢复原状？一条命令 100% 按字节无损回滚：
palace restore
```

> **使用 Cherry Studio、Zed、OpenWebUI 等其他 MCP 客户端？**
> 运行 `palace export-mcp`（或在网页工作台点顶部 **「📋 通用配置」** 一键复制），粘贴进客户端的 MCP 配置即可立即使用！

---

## 🏛️ 六大核心黑科技（v2.0.0 三位一体大进化）

0. **🧠 跨 Agent 共享记忆与生物防遗忘引擎（v2.0 重磅新增）**：
   - **同文件夹无缝跨端接力**：在 Antigravity 聊到一半切去 Claude Code / DSH / Codex / Cursor，同目录直接接着问即可接上最新项目交接单与避坑教训，跨项目严格隔离绝不串味；
   - **Obsidian 原生明文 + Git 时光机**：所有记忆以带 YAML Frontmatter 与 `[[双链]]` 的明文 Markdown 存于 `~/.skill-palace/memory/`（零外部数据库依赖），在 Obsidian 手改 1 秒热重载全网生效，支持 `palace memory import` 无损吸纳存量记忆与 `palace memory sync` 一键 Git 跨机同步；
   - **四层抗遗忘 + Supersede 取代链**：`evergreen`（常青铁律永不衰减）/ `room`（房间领域经验）/ `project`（项目专属交接单）/ `episodic`（情景日志按艾宾浩斯曲线衰减、高频召回自动强化晋升）；新决策自动取代旧记忆并保留历史链，绝不新旧打架；
   - **零额外费用三通道防遗忘**：`<15ms` 神经反射自动召回交接单与相关记忆（带会话级去重，后台唤醒不刷屏）+ `Stop`/`PreCompact` 零费用自动留底 + 仅新增 3 个高内聚 MCP 工具（`palace_remember` / `palace_recall` / `palace_memory_manage`）+ Web UI 独立 **「🧠 记忆」中枢**与 `palace ui --daemon` 独立后台常驻。
1. **L0 → L3 渐进式按需抽取 + 懒加载进程池**：
   - **随身热装（Hot Pocket）**：高频底层插件（如 `agy-fast` 等）自动识别保护，原生直连不进冷库，支持 `palace pin / unpin` 随时升降级；
   - **L0 ~ L2 按需抽取**：全机客户端只挂 **1 个**极简网关（12 个元工具，覆盖 Skills + MCP + Shared Memory），离线毫秒级 **BM25 + 中英双语同义词 + 使用记忆**精准定位，按需只读单本 `SKILL.md` 片段或单个工具 Schema；
   - **L3 懒启动进程池**：休眠 MCP 平时 **0 进程、0 内存占用**，真正调用时才毫秒拉起，空闲自动休眠。
2. **⚡ `<15ms` 神经反射钩子 v2（防遗忘 · 路径降噪 0 误报）**：
   - 自动给 Antigravity（`PreInvocation`）和 Claude Code（`UserPromptSubmit`）装上 `<15ms` 轻量反射钩子；
   - **v1.2 精准降噪**：自动剥离贴入的 Windows/Mac 文件路径、URL、系统日志与闲聊口语（再也不会因为贴了个 `xwechat_files` 路径而误触发小程序房间！），遇到真正的专业任务毫秒拍醒 AI 去推对应宫殿大门。
3. **🧬 GitHub Skill + MCP 双栖自我进化（`palace_scout` + `palace_evolve`）**：
   - 自动复用本机 `gh auth token` 或 `GITHUB_TOKEN`（每小时 5,000 次高额配额，告别匿名限流！）+ 10 分钟本地缓存；
   - 本地缺少轮子时，不仅能把 GitHub 高星 **Skill 仓库**一键克隆归房，**v1.2 还能自动解析 GitHub MCP 仓库的 README / `package.json`（提取 `npx`/`uvx` 启动命令），一键登记进冷库 MCP 工具柜（0 启动 Token 负担）！**
4. **🏛️ 真正落地的「记忆宫殿法」五大体验**：
   - **3 套建筑蓝图**（佛罗伦萨古典图书馆 / 瑞士工程蓝图馆 / 东方藏经阁）+ **巡殿路线（`palace_walk_route`）** + **跨房关联连桥** + **夸张记忆意象口诀** + **艾宾浩斯复习召回演练**。
5. **🛡️ 100% 安全兜底与可视化运维**：
   - 支持 **10 大主流 AI 客户端**（Antigravity、Claude Code、Codex、Cursor、**Trae**、**Cline**、**Roo Code**、Windsurf、DSH、Gemini CLI）；
   - Windows 目录联接（Junction / Symlink）安全解引用与无损重建，绝不伤外部源码目录；
   - `palace ui` 内直接内置 **「🩺 宫殿体检」**、**「⚡ 一键备份生效」**、**「⏪ 可视化一键回滚」**。

---

## 常见问题 FAQ

<details>
<summary><b>Q1：会不会把我自己辛辛苦苦配好的 Skill 或 MCP 弄丢、弄乱？</b></summary>

完全不会！每次执行 `palace apply` / `palace init --yes` 前，程序会**强制自动创建带时间戳的完整无损快照**（保存在 `~/.skill-palace/backups/`），连配置文件原文与目录软链接都会完整存档。任何时候运行 `palace restore`（或在网页点「快照回滚 → 一键回滚」），1 秒按字节恢复到安装前的样子。
</details>

<details>
<summary><b>Q2：我同时有脚本在后台调 Codex / DSH，归档 MCP 后脚本还能跑吗？</b></summary>

可以！执行 `palace apply --preserve-headless-compat` 即可保留 Codex / DSH 原生 MCP 定义供后台脚本直接调用，同时依然享受 Antigravity / Claude / Cursor 等交互客户端的 90%+ Token 极致压缩。
</details>

<details>
<summary><b>Q3：GitHub 进化雷达提示限流怎么办？</b></summary>

v1.2 已内置自动认证：只要你在终端执行过一次 `gh auth login`（GitHub 官方 CLI）或者在环境变量中设置了 `GITHUB_TOKEN`，`palace scout` 和网页版「🧬 进化」都会自动切换为认证模式（每小时 5,000 次免费额度，丝滑秒出结果）。
</details>

---

## 欢迎共建 & 提意见！

- 发现 Bug 或有想支持的客户端 / 新功能？👉 **[点击这里提交功能许愿单](https://github.com/Huii1/skill-palace/issues/new?template=feature_request.yml)**
- 如果 SkillPalace 帮你省下了大量 Token 和时间，欢迎右上角点一颗 **Star ⭐** 支持开源！

## 开源协议

[MIT License](./LICENSE) © 2026 SkillPalace Contributors
