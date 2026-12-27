# 🏛️ SkillPalace

**Memory Palace Architecture for AI Agents — Classify, Lazy-Load, and Orchestrate 100+ Skills & 30+ MCP Servers Across Every Client While Cutting Startup Context Tokens by Up to 95%+.**

[English](./README.md) · [简体中文](./README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)
[![MCP Compatible](https://img.shields.io/badge/MCP-Stdio%20%7C%20SSE%20%7C%20HTTP-purple.svg)](https://modelcontextprotocol.io)

---

## Why SkillPalace?

If you use **Antigravity, Claude Code, Codex, DeepSeek Harness (DSH), Cursor, Windsurf, or Gemini CLI**, you have probably hit the **Context Bloat Cliff**:

- Installing **80–150 Agent Skills** (`SKILL.md`) floods every session's system prompt with **10,000+ tokens** of metadata — often triggering hard truncation.
- Connecting **15–40 MCP Servers** dumps **20,000–50,000+ tokens** of JSON tool schemas upfront and spawns dozens of idle background processes.
- Every AI client keeps its own isolated folders (`~/.agents/skills`, `~/.codex/config.toml`, `~/.claude.json`, `~/.dsh/cordis.patch.yml`, `~/.cursor/mcp.json`), causing duplicates and drift.

**SkillPalace solves all three with the ancient _Method of Loci_ (Memory Palace):**

```
Before SkillPalace:  100+ Skills + 35 MCP Servers flat-dumped every turn  (~55,000 tokens/turn)
After  SkillPalace:  1 Unified Gateway (6 meta-tools) + Hot Pocket        (~900 tokens/turn, -98%)
```

---

## 🏛️ How the Memory Palace Works (L0 → L3 Progressive Disclosure)

```mermaid
flowchart LR
    U[User Request] --> HP{Hot Pocket / Pinned?}
    HP -- Yes --> Native[Native Direct Tool<br/>Zero Overhead + Native Hooks]
    HP -- No --> L0[L0: Palace Lobby<br/>~200 tokens Floorplan]
    L0 --> L1[L1: Enter Room / Locate<br/>Bilingual BM25 + Synonyms]
    L1 --> L2[L2: Draw Skill / Inspect Tool<br/>Exact SKILL.md Section or 1 Schema]
    L2 --> L3[L3: Invoke Downstream MCP<br/>Lazy-Spawn + Idle Auto-Sleep]
```

1. **Hot Pocket (Pinned Core)**: High-frequency foundational plugins/MCPs (such as code-search accelerators or plugins with native `hooks.json`) stay **native & pinned** — never vaulted.
2. **L0 Palace Lobby**: Every AI client only mounts **one** lightweight MCP (`skill-palace`, 6 meta-tools, `< 700 tokens`). Its tool descriptions dynamically list your active rooms so the AI **never forgets the palace across new windows**.
3. **L1 Enter Room & Bilingual Locator**: Zero-dependency offline **BM25 + CN/EN synonym expansion + usage-memory ranking** (`< 5ms`), plus automatic **Skill ↔ MCP Workflow Combos**.
4. **L2 Draw on Demand**: Pull only the single `SKILL.md` (or one markdown section) and the single MCP tool schema needed right now.
5. **L3 Lazy Process Pool**: Dormant downstream MCP servers stay at **0 processes / 0 RAM** until actually invoked, reuse warm connections, and automatically sleep after idle timeout.
6. **Zero-Friction Auto-Ingest**: Newly installed Skills/MCPs in any client directory are automatically detected via `mtime` fingerprinting (or real-time `palace watch`), classified into rooms (with system-base protection), and made immediately searchable.

---

## Supported Clients (Out of the Box)

| Client | Skills Auto-Scan | MCP Config | Anti-Amnesia Rule Injection | Lossless Restore |
| :--- | :---: | :---: | :---: | :---: |
| **Google Antigravity** | `~/.agents/skills`, `~/.gemini/config/skills` | `mcp_config.json` | `GEMINI.md` | ✅ |
| **Codex CLI** | `~/.codex/skills` | `config.toml` | `AGENTS.md` | ✅ |
| **Claude Code** | `~/.claude/skills` | `~/.claude.json` | `CLAUDE.md` | ✅ |
| **DeepSeek Harness (DSH)** | `~/.dsh/skills` | `cordis.patch.yml` | `AGENTS.md` | ✅ |
| **Cursor** | `~/.cursor/skills` | `mcp.json` | `rules/skill-palace.md` | ✅ |
| **Windsurf** | `~/.codeium/windsurf/skills` | `mcp_config.json` | `global_rules.md` | ✅ |
| **Gemini CLI** | `~/.gemini/skills` | `settings.json` | `GEMINI.md` | ✅ |

---

## Quick Start (30 Seconds)

```bash
# 1. Scan all installed clients & view your Before/After Token Audit (read-only)
npx skill-palace scan

# 2. Launch the local 2D Memory Palace Web UI to inspect rooms, drag-and-drop & test search
npx skill-palace ui

# 3. Preview exact changes before touching any file
npx skill-palace apply --dry-run

# 4. Activate with mandatory timestamped backup snapshot
npx skill-palace apply

# (Optional) Keep Codex/DSH native MCP entries intact for custom headless scripts
npx skill-palace apply --preserve-headless-compat

# Need to roll back? 100% lossless restore in one command:
npx skill-palace restore
```

---

## Workspace Room Hint (`.palace.json`)

Drop an optional `.palace.json` into any project root so agents automatically prioritize that project's room on turn 0:

```json
{
  "defaultRoom": "industrial-automation",
  "notes": "PLC + HMI + SCADA commissioning workspace"
}
```

---

## 🏛️ Five Pillars of the Memory Palace (Method of Loci)

1. **Choose Your Palace (3 Architectural Blueprints)**: Switch anytime between **Florentine Classical Archive**, **Swiss Engineering Blueprint**, and **Eastern Sutra Pavilion** — rendered as an interactive SVG architectural floorplan (`palace ui`).
2. **Walk Your Routes (`palace_walk_route`)**: Chain multi-step workflows across rooms as ordered journeys (`① → ② → ③ → ④`), routed cleanly along architectural corridors so both humans and AI agents walk proven pipelines.
3. **Associative Bridges (Tunnels)**: Bind complementary Skills ↔ MCP servers across rooms; selecting any capability illuminates its linked companions.
4. **Vivid Mnemonic Hooks**: Attach memorable, high-contrast imagery & trigger cues to rooms, Skills, and MCPs — boosting human recall while directly feeding SkillPalace's bilingual BM25 ranking.
5. **Spaced Repetition & Recall Drills**: Ebbinghaus-inspired memory decay tracking (`Hot / Warm / Dusty`) plus interactive AI recall drills that verify Top-3 retrieval accuracy and let you patch weak triggers in one click.

## ⚡ Neural Reflex Hooks & Self-Evolution (v1.1)

- **Zero-Reminder Auto-Trigger (`palace hooks install`)**: Installs a `<15ms` local lifecycle hook into Antigravity (`PreInvocation`, gated on `invocationNum === 0`) and Claude Code (`UserPromptSubmit`). Ordinary chitchat receives 0 interference; domain tasks immediately fire a compact reflex nudge pointing the AI straight to the right Memory Palace room & tools so it never "wings it" or forgets in long chats.
- **GitHub Self-Evolution Scout (`palace_scout` / `palace scout` / `palace evolve`)**: When your local palace lacks a capability (or when you ask for better plugins), SkillPalace searches top-starred GitHub MCP servers & Agent Skills, compares them against your local rooms, and lets you run `palace evolve <owner/repo>` (or click **收入宫殿** in `palace ui`) to clone, classify, and vault new Skills automatically.

## CLI Reference

| Command | Description |
| :--- | :--- |
| `palace scan` | Scan all installed clients, classify capabilities, print Token Audit |
| `palace status` | Show current rooms, Hot Pocket items, and Token savings |
| `palace ui [--port 4789]` | Open local interactive SVG Memory Palace Workbench (physical drag-drop, edge auto-scroll, 3 architectures, routes, recall drills, GitHub Scout tab) |
| `palace apply [--dry-run]` | Snapshot-backup and activate SkillPalace across detected clients (`--preserve-headless-compat` preserves Codex/DSH native MCPs for scripts) |
| `palace hooks install\|remove` | Install or remove `<15ms` Neural Reflex hooks for Antigravity & Claude Code |
| `palace scout <query>` | Search GitHub for top-starred Skills & MCPs and compare against your local Palace |
| `palace evolve <owner/repo>` | Import a GitHub Skill repository directly into the right Palace Vault room |
| `palace doctor` | Audit broken MCP executable paths, missing Skill files, client config syntax, and backup health |
| `palace verify [--probe-mcp <id>]` | Run live end-to-end stdio MCP verification (L0 → L1 → L2 → L3 lazy downstream execution) |
| `palace restore [backup-id]` | Restore config files and Skill folders byte-for-byte from snapshot |
| `palace search <query>` | Test bilingual BM25 + synonym search from terminal |
| `palace pin <id>` / `unpin <id>` | Toggle Hot Pocket (native direct) vs Memory Palace Vault |
| `palace move <id> <room>` | Move a Skill or MCP server to another room |
| `palace add <skill-dir>` | Import a local Skill directly into the Palace Vault |
| `palace watch` | Run real-time debounced filesystem watcher for auto-ingest |
| `palace serve` | Run as stdio MCP server (8 compact meta-tools including `palace_scout`) |

---

## License

[MIT](./LICENSE) © 2026 SkillPalace Contributors
