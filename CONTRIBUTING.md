# Contributing to SkillPalace

Thank you for helping make **SkillPalace** the cleanest Memory Palace orchestrator for AI Agent Skills & MCP servers!

## Local Development

```bash
git clone <your-repo-url>
cd skill-palace
npm install
npm test
```

All tests run in isolated temp sandboxes using `SKILL_PALACE_HOME` and `SKILL_PALACE_USER_HOME` — they never modify your real home directory.

## Adding a New Client Adapter

1. Open `src/adapters/clients.ts`.
2. Add your client ID to `ClientId` in `src/core/types.ts`.
3. Register a `createJsonMcpAdapter(...)` or custom adapter (for TOML/YAML clients) in `getAllClientAdapters()`.
4. Add a sandbox round-trip test (`scan -> apply -> auto-ingest -> restore`) in `src/test/adapters-sandbox.test.ts`.

## Adding Rooms or Bilingual Synonyms

- Default rooms live in `src/core/classifier.ts` (`DEFAULT_ROOMS`).
- Bilingual synonym clusters live in `src/core/search.ts` (`DEFAULT_SYNONYM_GROUPS`).
- Architectural floorplan layouts & default mnemonics live in `src/core/loci.ts`.

## Pull Request Checklist

- [ ] `npm test` passes cleanly on your machine.
- [ ] Zero personal paths, secrets, or machine-specific assumptions in code or docs.
- [ ] New CLI commands or UI features are documented in both `README.md` and `README.zh-CN.md`.
