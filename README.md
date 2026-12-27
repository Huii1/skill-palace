# 🏛️ SkillPalace

**Memory Palace Architecture for AI Agents — Classify, Lazy-Load, Neural-Reflex & Self-Evolve 100+ Skills and 30+ MCP Servers Across 10 AI Clients While Cutting Startup Context Tokens by Up to 95%+.**

[English](./README.md) · [简体中文](./README.zh-CN.md) · [Releases](https://github.com/Huii1/skill-palace/releases) · [Feature Wishlist](https://github.com/Huii1/skill-palace/issues/new?template=feature_request.yml)

[![Release v1.2.0](https://img.shields.io/badge/release-v1.2.0-D8AE63?style=flat-square)](https://github.com/Huii1/skill-palace/releases/tag/v1.2.0)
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

### What's New in v1.2.0
- **Precision Neural Reflex v2 (`src/core/reflex.ts`)**: Automatically strips Windows/POSIX file paths, URLs, system wrappers, and conversational filler words before matching — **0 false positives** when pasting file paths or chatting casually, while keeping `<15ms` precision triggers for real domain tasks.
- **Dual-Mode GitHub Self-Evolution (`palace_scout` + `palace_evolve`)**: Automatically authenticates via `GITHUB_TOKEN` or local `gh auth token` (5,000 req/hr instead of 10/min anonymous limit), adds 10-min TTL caching, and now supports **both** Skill packs (`SKILL.md`) **and** GitHub MCP servers (auto-parses `npx`/`uvx`/`mcpServers` JSON from README and registers them straight into your dormant 0-token MCP vault!).
- **10 AI Clients Supported**: Added native adapters for **Trae IDE**, **Cline**, and **Roo Code** alongside Antigravity, Claude Code, Codex, Cursor, Windsurf, DSH, and Gemini CLI — plus universal `palace export-mcp`.
- **Visual Apply, Rollback & Copy in `palace ui`**: Preview token savings, trigger backed-up apply, restore any timestamped snapshot, or copy universal MCP config right from the browser — zero CLI memorization needed.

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
| `palace ui [--port 4789]` | Open local 2D Architectural Memory Palace Workbench |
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
