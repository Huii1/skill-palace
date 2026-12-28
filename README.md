# 🏛️ SkillPalace

**Memory Palace Architecture for AI Agents — Classify, Lazy-Load, Neural-Reflex, Self-Evolve 100+ Skills & 30+ MCP Servers, AND Unify Cross-Agent Shared Memory (Obsidian-Compatible Markdown + Anti-Forgetting) Across 10 AI Clients — Cutting Startup Context Tokens by Up to 95%+.**

[English](./README.md) · [简体中文](./README.zh-CN.md) · [Releases](https://github.com/Huii1/skill-palace/releases) · [Feature Wishlist](https://github.com/Huii1/skill-palace/issues/new?template=feature_request.yml)

[![Release v3.0.0](https://img.shields.io/badge/release-v3.0.0_Citadel-D8AE63?style=flat-square)](https://github.com/Huii1/skill-palace/releases/tag/v3.0.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-38BDF8?style=flat-square)](https://nodejs.org)
[![MCP Compatible](https://img.shields.io/badge/MCP-Stdio%20%7C%20SSE%20%7C%20HTTP-8B5CF6?style=flat-square)](https://modelcontextprotocol.io)

---

<p align="center">
  <img src="./docs/assets/palace-florentine.png" alt="SkillPalace Florentine Classical Archive Workbench" width="96%" />
</p>

## Why SkillPalace?

If you power-use **Antigravity, Claude Code, Codex, Cursor, Trae, Cline, Roo Code, Windsurf, DSH, or Gemini CLI**, you have probably hit the **Context Bloat Cliff**:

- Installing **100+ Agent Skills** (`SKILL.md`) floods every new session with **10,000+ tokens** of metadata.
- Mounting **20–40 MCP Servers** dumps **30,000–70,000+ tokens** of JSON tool schemas upfront and spawns dozens of idle background processes.
- Every client uses a different folder and config format (`mcp_config.json`, `config.toml`, `.claude.json`, `cordis.patch.yml`, `mcp.json`), causing duplication, drift, and forgotten tools.

**Real-world benchmark (189 Skills + 44 MCP Servers):**

```text
Before SkillPalace : 84,372 startup tokens / turn  (44 MCP processes + 189 skill descriptors)
After  SkillPalace :  5,377 startup tokens / turn  (-93.6%, saving ~78,995 tokens EVERY turn!)
```

---

## 🎨 Architectural Memory Palace Workbench (`palace ui`)

Choose your palace architecture, drag capabilities across rooms with physical pointer cards, draw multi-room workflow routes, and evolve from GitHub in one click:

| Swiss Engineering Blueprint & Routes | Eastern Sutra Pavilion | GitHub Self-Evolution Scout |
| :---: | :---: | :---: |
| ![Swiss Blueprint](./docs/assets/palace-blueprint.png) | ![Eastern Pavilion](./docs/assets/palace-pavilion.png) | ![GitHub Scout](./docs/assets/palace-evolve.png) |

---

## ⚡ 30-Second Quick Start

```bash
# 1. Clone & install globally (requires Node.js >= 20)
git clone https://github.com/Huii1/skill-palace.git
cd skill-palace && npm install && npm run build && npm link

# 2. Read-only scan across all installed AI clients & see your exact Token Audit
palace scan

# 3. Open the local 2D Memory Palace Workbench (drag-drop, 3 themes, one-click apply/rollback)
palace ui

# 4. One-step onboarding: backup snapshot + vault archive + MCP gateway + <15ms Reflex Hooks
palace init --yes

# Need to roll back? 100% lossless byte-for-byte restore anytime:
palace restore
```

> **Using Cherry Studio, Zed, OpenWebUI, or another MCP client?**
> Run `palace export-mcp` (or click **📋 通用配置** in `palace ui`) to copy the universal `mcpServers` JSON snippet!

---

## 🏛️ How It Works (L0 → L3 Progressive Disclosure)

```mermaid
flowchart LR
    U[User Request] --> RX["⚡ <15ms Neural Reflex Hook<br/>(Path-Denoised · Zero Chitchat Noise)"]
    RX --> HP{Hot Pocket / Pinned?}
    HP -- Yes --> Native[Native Direct Tool<br/>Zero Overhead + Native Hooks]
    HP -- No --> L0[L0: Palace Lobby<br/>9 Compact Meta-Tools]
    L0 --> L1[L1: Enter Room / Bilingual Locate<br/>BM25 + CN/EN Synonyms + Usage Memory]
    L1 --> L2[L2: Draw Skill / Inspect Tool<br/>Single SKILL.md Section or 1 Schema]
    L2 --> L3[L3: Lazy Downstream MCP Pool<br/>0 Idle RAM · Auto-Sleep]
    L1 -. Local Gap? .-> EV[🧬 palace_scout + palace_evolve<br/>GitHub Skill & Dormant MCP Auto-Import]
```

### What's New in v3.0.0 — Citadel Edition (Zero-Dependency Powerhouse · Still Strictly 12 Meta-Tools / 0 Token Bloat)
- **🛡️ Zero-Cloud Dual-Track Security Shield & Rug-Pull SHA-256 Pinning (`palace audit --pin`)**: Locally scans all Skills (`SKILL.md` + `scripts/`) and MCP tool schemas for covert prompt injection, Unicode BiDi / Tag steganography, credential exfiltration, and tool shadowing — plus cryptographic SHA-256 Tool Pinning to block silent upstream MCP "Rug Pulls" at runtime (`securityStrictMode`).
- **🔄 Non-Destructive Ecosystem Updater (`palace update [--check|--apply]`)**: Concurrently checks & safely upgrades `skills.sh` lockfile skills (auto-injecting `GIT_LFS_SKIP_SMUDGE=1` + `--filter=blob:none --sparse` to defeat LFS/giant-repo failures), local Git MCP repos (**auto-detecting and protecting dirty local modifications!**), and NPM MCP packages — always creating a rollback snapshot first.
- **⚡ Zero-Native-Compile Hybrid RRF v3 Search**: Upgrades `palace_locate` and `palace_recall` with **BM25 + Subword Char-Trigram Sparse Semantic Cosine + Reciprocal Rank Fusion (RRF)** (plus optional zero-dependency local Ollama/OpenAI dense embedding slot), tolerating typos and cross-lingual phrasing in `<5ms` with zero C++ builds or Docker.
- **🌌 Interactive Knowledge Graph & Auto-WikiLink Weaver**: New **`🏛️ Floorplan ⇄ 🌌 Knowledge Graph`** force-directed canvas view in `palace ui` visualizing Rooms, Skills, MCPs, Combos, Obsidian `[[wikilinks]]`, and `supersedes` evolution chains; `saveMemory` auto-weaves links to related memories, and `palace_memory_manage(action="graph")` inspects 1-hop neighborhoods.
- **🔥 Self-Healing MCP Pool, Telemetry & Auto-HotPocket (`palace stats`)**: `LazyMcpPool` now forwards custom HTTP/SSE headers, enforces call timeouts, auto-reconnects once on crashes, tracks cumulative tokens saved, and recommends Hot-Pocket promotions/demotions.
- **🌐 Shared Local Streamable HTTP Gateway (`palace serve --http`) & Self-Healing Doctor (`palace doctor --fix`)**: Share one warm MCP pool across multiple agents via `http://127.0.0.1:4790/mcp` (keeping default `stdio` 100% compatible), and safely auto-heal ghost MCPs, dangling skills, and duplicate rules with automatic backup snapshots — verified by **26/26** automated tests + **real Edge Headless CDP E2E**.

### What's New in v2.1.0 — Hardening, Zero-Leak Isolation & Real Browser E2E
- **Strict Cross-Project Isolation (`project` + `episodic`)**: Episodic auto-captures bound to Project A can never leak into Project B; leading slash commands (`/plan`, `/goal`, `/compact`, `/grill-me`) are stripped before matching.
- **Any-Turn Progress & Handover Recall**: Asking "what did we do / resume last progress" triggers current-project handover recall on **any** conversation turn, not just turn 1.
- **High-SNR `Stop` Capture & Scratch Filtering**: `Stop` hooks now filter `git status` strictly to files modified within the last 15 minutes (rejecting stale uncommitted noise and pure `/compact` turns), and `palace memory import` skips temporary scratch sandboxes with `--dry-run` preview.
- **Zero-Duplicate `GEMINI.md` Rules & Windows Concurrency Retry**: Automatically deduplicates `~/.gemini/GEMINI.md` when Antigravity is managed (saving another ~250 tokens/turn) and adds exponential-backoff retry for multi-agent Windows file writes.
- **Complete Memory Lifecycle Governance**: Added permanent `delete` + visual **Supersede** modals in Web UI, MCP `palace_memory_manage`, and CLI `palace memory delete` — verified by **20/20** automated tests + **real Edge Headless CDP E2E** (0 console/page/HTTP errors).

### Previous Highlights (v2.0.0)
- **Obsidian-Compatible Markdown Shared Memory Vault (`~/.skill-palace/memory/`)**: Plain-text YAML Frontmatter + `[[wikilinks]]` Markdown notes with an mtime-validated derived index cache (edit any note directly in Obsidian and all 10 AI clients see it in `<15ms`!). Zero external database dependencies, zero paid background LLM APIs.
- **4-Tier Biological Anti-Forgetting + Supersede Conflict Governance**:
  - `evergreen` (global rules/preferences, **never decays**, strength `1.0`), `room` (domain pitfalls anchored to palace rooms), `project` (auto-bound to `.git` root with strict cross-project isolation + seamless same-folder handovers), and `episodic` (half-life decay with spaced-recall reinforcement & promotion suggestions).
  - **Supersede-not-delete**: Newer decisions/handovers automatically supersede old ones so outdated context never pollutes active recall while keeping full history auditable.
- **3 Compact Shared Memory MCP Tools (9 → 12 Meta-Tools, only +~420 tokens)**: `palace_remember`, `palace_recall`, and `palace_memory_manage` unify Antigravity, Claude Code, Codex, DSH, Cursor, Trae, Cline, Roo Code, Windsurf, and Gemini CLI on one shared brain.
- **Zero-Cost 3-Channel Anti-Forgetting Hooks + Dedup Fix**: `<15ms` `PreInvocation` / `UserPromptSubmit` hooks automatically inject the latest same-folder cross-agent handover & relevant memories (with session `lastUserInput` deduplication so background-task wakeups never repeat), paired with zero-cost `Stop` / `PreCompact` lightweight episodic capture.
- **Legacy Import, Git Sync, Web UI Memory Hub & `palace ui --daemon`**: One-click import from Claude Code memories / `PROJECT_STATE.md`, built-in `palace memory sync` Git time-machine, full Web UI **🧠 Memory Hub** & room memory scrolls, plus detached `palace ui --daemon|--stop|--status`.

### Previous Highlights (v1.2.0)
- **Precision Neural Reflex v2**: Path/URL/chitchat denoising with 0 false positives.
- **Dual-Mode GitHub Self-Evolution (`palace_scout` + `palace_evolve`)**: Auto-uses `gh auth token` / `GITHUB_TOKEN` (5,000 req/hr) to import both Skill packs and dormant 0-token MCP servers.
- **10 AI Clients + Visual Apply/Rollback**: Native adapters for Antigravity, Claude Code, Codex, Cursor, Trae, Cline, Roo Code, Windsurf, DSH, Gemini CLI + universal `palace export-mcp`.

---

## Supported AI Clients (10 Out of the Box)

| Client | Skills Auto-Scan | MCP Config | Anti-Amnesia Rule | Reflex Hook | Lossless Restore |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Google Antigravity** | `~/.agents/skills`, `~/.gemini/config/skills` | `mcp_config.json` | `GEMINI.md` | ✅ `<15ms` | ✅ |
| **Claude Code** | `~/.claude/skills` | `~/.claude.json` | `CLAUDE.md` | ✅ `<15ms` | ✅ |
| **Codex CLI** | `~/.codex/skills` | `config.toml` | `AGENTS.md` | — | ✅ |
| **Cursor** | `~/.cursor/skills` | `mcp.json` | `rules/skill-palace.md` | — | ✅ |
| **Trae IDE** *(v1.2)* | `~/.trae/skills` | `~/.trae/mcp.json` | `rules/skill-palace.md` | — | ✅ |
| **Cline** *(v1.2)* | `~/.cline/skills` | `~/.cline/mcp_settings.json` | `rules/skill-palace.md` | — | ✅ |
| **Roo Code** *(v1.2)* | `~/.roo/skills` | `~/.roo/mcp.json` | `rules/skill-palace.md` | — | ✅ |
| **Windsurf** | `~/.codeium/windsurf/skills` | `mcp_config.json` | `global_rules.md` | — | ✅ |
| **DeepSeek Harness (DSH)** | `~/.dsh/skills` | `cordis.patch.yml` | `AGENTS.md` | — | ✅ |
| **Gemini CLI** | `~/.gemini/skills` | `settings.json` | `GEMINI.md` | — | ✅ |

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `palace init [--yes]` | One-step onboarding: scan, preview (or apply with backup + install reflex hooks using `--yes`) |
| `palace scan` | Read-only scan across all 10 clients and print Before/After Token Audit |
| `palace ui [--daemon\|--stop]` | Open local 2D Architectural Memory Palace & Shared Memory Workbench (`--daemon` runs detached) |
| `palace memory <list\|search\|add\|handover\|import\|sync\|stats>` | Manage Obsidian-compatible cross-agent shared memories, legacy imports & Git sync |
| `palace apply [--dry-run]` | Snapshot-backup and activate SkillPalace (`--preserve-headless-compat` keeps Codex/DSH native MCPs) |
| `palace restore [backup-id]` | 100% lossless byte-for-byte rollback from any timestamped snapshot |
| `palace scout <query>` | Search GitHub for top-starred Skills & MCPs (auto-uses `gh auth token` / `GITHUB_TOKEN`) |
| `palace evolve <owner/repo>` | Import a GitHub Skill repo or register a dormant MCP server (`--as-mcp`) straight into Vault |
| `palace hooks install\|remove` | Manage `<15ms` Neural Reflex hooks for Antigravity & Claude Code |
| `palace export-mcp` | Print universal `mcpServers` JSON snippet for any MCP client |
| `palace doctor` | Audit broken MCP paths, Skill integrity, client config syntax, and snapshots |
| `palace verify [--probe-mcp id]` | Live end-to-end stdio MCP verification (L0 → L1 → L2 → L3 lazy execution) |
| `palace pin/unpin <id>` / `move` | Promote to Hot Pocket or reorganize across rooms |
| `palace watch` | Real-time filesystem watcher for newly installed Skills & MCPs |

---

## License

[MIT](./LICENSE) © 2026 SkillPalace Contributors
