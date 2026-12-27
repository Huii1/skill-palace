# 🏛️ SkillPalace — AI 能力记忆宫殿

**用「记忆宫殿法」统一分类、按需抽取并懒加载全机 100+ Skills 与 30+ MCP Servers，跨 Antigravity / Codex / Claude Code / DSH / Cursor 通用，启动上下文 Token 直降 90%~98%。**

[English](./README.md) · [简体中文](./README.zh-CN.md)

---

## 为什么需要 SkillPalace？

当你同时使用 **Antigravity、Codex、Claude Code、DSH（DeepSeek Harness）、Cursor** 等多个 AI 工具，并攒下了几十上百个 Skill 和几十个 MCP 时，会立刻撞上三大痛点：

1. **启动 Token 爆炸与硬截断**：哪怕 Skill 只注入名称和描述，100 个 Skill + 30 个 MCP 也会在每轮对话前吃掉 **30,000 ~ 60,000+ Tokens**，直接触发截断、首字延迟飙升、模型注意力分散。
2. **多端各自为政**：每个客户端扫描不同目录、使用不同配置格式（JSON / TOML / YAML），同一份能力反复拷贝、改一处忘三处。
3. **跨窗口易遗忘 + 新装能力懒得整理**：口头教 AI 换个新窗口就忘；每次新装 Skill / MCP 还要手动分类太折磨。

---

## 🏛️ 记忆宫殿四层按需抽取架构（L0 → L3）

1. **随身热装（Hot Pocket / Pinned Core）**：高频底层插件（如 `agy-fast` 或自带 `hooks.json` 的系统加速插件）默认识别保护、**原生直连不进冷库**；任何能力可用 `palace pin / unpin` 随时升降级。
2. **L0 宫殿大厅（~200 Tokens）**：全机客户端只需挂载 **1 个** `skill-palace` MCP（6 个极简元工具，总计 `< 700 Tokens`），工具描述中**动态嵌入房间列表**，配合各端全局规则注入 ~120 Tokens 极简铁律，**新开 1000 个窗口 0 遗忘**。
3. **L1 推门入室 & 双语混合定位**：离线零依赖 **BM25 + 中英文同义词映射 + 神经通路使用记忆**（毫秒级响应，搜“博途梯形图”自动命中 `tia`/`s7-1500`，搜“口播字幕”自动命中 `chengfeng`/`remotion`），并自动聚合房间内的 **Skill ↔ MCP 黄金连招（Combos）**。
4. **L2 精准抽书 / 开柜**：按需读取单本 `SKILL.md`（支持按 Markdown 标题切片读取）或单个 MCP 工具的 JSON Schema。
5. **L3 懒加载进程池**：休眠后端 MCP 平时 **0 进程、0 内存占用**，调用时才按需唤醒并缓存 Schema，空闲超时自动休眠释放内存。
6. **三层自动纳管（Auto-Ingest）**：新装的 Skill / MCP 在下次检索前静默 `mtime` 扫描自动分类入库（也支持 `palace watch` 实时监听），底座插件防误伤。

---

## 30 秒极速上手

```bash
# 1. 只读盘点本机所有客户端，输出 Before vs After 真实 Token 审计报告
npx skill-palace scan

# 2. 一键打开本地 2D 记忆宫殿可视化控制中心（拖拽分类 / 一键 Pin / 搜索沙盒）
npx skill-palace ui

# 3. 预览将要执行的变更（不修改任何真实文件）
npx skill-palace apply --dry-run

# 4. 自动打带时间戳的完整快照并正式生效
npx skill-palace apply

# （可选）若 Codex/DSH 有外部无头调度脚本按原名引用 MCP，可加兼容开关：
npx skill-palace apply --preserve-headless-compat

# 任何时候想反悔？一条命令 100% 无损还原全部配置与 Skill 原目录：
npx skill-palace restore
```

---

## 项目级房间直通（`.palace.json`）

在任意项目根目录放一个极简 `.palace.json`，AI 进入该目录即可自动优先定位目标殿堂：

```json
{
  "defaultRoom": "industrial-automation",
  "notes": "工控 PLC / 触摸屏 / SCADA 联调项目"
}
```

---

## 🏛️ 记忆宫殿五大核心法则（全部前后端 + MCP 协议打通）

1. **选择你的宫殿（3 套建筑蓝图）**：`palace ui` 首屏即交互式 SVG 建筑平面图，可在 **佛罗伦萨古典图书馆** / **瑞士工程蓝图馆** / **东方藏经阁** 间一键切换。
2. **确定你的路线（`palace_walk_route`）**：在平面图走廊上绘制 `①→②→③→④` 多站工作流漫游路线，支持自定义新建；AI 可直接按路线一站站拉起全流程能力。
3. **关联记忆（跨房连桥 Tunnels）**：将互补的 Skill 与 MCP 绑定成双向连桥，点选任一节点即亮起全部关联宝物。
4. **趣味夸张意象（Mnemonic Hooks）**：为每个房间和核心能力定制夸张画面记忆口诀，同时自动注入双语 BM25 检索加权，人机双重增强召回。
5. **重复与复习（巡殿召回演练）**：内置艾宾浩斯遗忘衰减追踪与互动式召回演练，一键实测 AI 能否 Top-3 精准命中并动态延长复习周期。

## ⚡ 神经反射钩子与全网自我进化（v1.1）

- **永不犯懒的神经反射（`palace hooks install`）**：自动在 Antigravity（`PreInvocation`）与 Claude Code（`UserPromptSubmit`）安装 `<15ms` 本地轻量钩子——日常闲聊 0 干扰；一旦你提到专业领域，立刻触发条件反射把 AI 拍醒去抽对应殿堂的 Skill 与 MCP，聊 50 轮也不忘、永远不用你提醒。
- **GitHub 自我迭代进化（`palace_scout` / `palace scout` / `palace evolve`）**：遇到本地宫殿空缺的新领域，或你随口想找更好的插件时，自动检索 GitHub 高星开源 Skill 与 MCP 并与本地宫殿对比，支持终端一行 `palace evolve <owner/repo>` 或在 `palace ui` 的「🧬 进化」标签页一键收入冷库并自动归房！

## 健康体检与真机自测命令

```bash
# 全机体检：检查失效 MCP 可执行路径、冷库完整性、四端配置 JSON/TOML/YAML 语法与备份快照
palace doctor

# 真机端到端验收：真实拉起 skill-palace serve 走通 L0->L1->L2->L3（可指定真实下游 MCP 懒启动验真）
palace verify --probe-mcp <your-mcp-id>
```

## 开源协议

[MIT License](./LICENSE)
