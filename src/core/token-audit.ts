import type { ClientId, PalaceState, TokenAuditSummary } from "./types.js";

/**
 * Overhead of SkillPalace's own 6 meta-tools (compact JSON schemas + dynamic room enum).
 */
export const PALACE_GATEWAY_BASE_TOKENS = 540;
/**
 * Overhead of the compact cross-window anti-amnesia rule block (~120 tokens).
 */
export const PALACE_RULE_INJECTION_TOKENS = 125;
/**
 * Fallback schema estimate per MCP server when tools have not yet been lazily introspected.
 * Industry average for an MCP server with 8-12 tools is ~1,600-2,800 tokens; we use a conservative 1,400.
 */
export const CONSERVATIVE_UNSCANNED_MCP_TOKENS = 1400;

export function estimateServerSchemaTokens(
  tools: Array<{ estimatedTokens?: number }> | undefined
): number {
  if (!tools || tools.length === 0) return CONSERVATIVE_UNSCANNED_MCP_TOKENS;
  return tools.reduce((sum, t) => sum + (t.estimatedTokens || 180), 0);
}

/**
 * Compute transparent before-vs-after startup token consumption across the entire machine and per client.
 */
export function computeTokenAudit(
  state: PalaceState,
  detectedClients: ClientId[] = []
): TokenAuditSummary {
  const skills = Object.values(state.skills);
  const mcps = Object.values(state.mcpServers);

  const skillMetadataTokens = skills.reduce((sum, s) => sum + (s.metadataTokens || 75), 0);
  const mcpSchemaTokens = mcps.reduce(
    (sum, m) => sum + (m.estimatedSchemaTokens || estimateServerSchemaTokens(m.tools)),
    0
  );
  const mcpToolCount = mcps.reduce((sum, m) => sum + m.tools.length, 0);

  const pinnedSkills = skills.filter((s) => s.pinned);
  const pinnedMcps = mcps.filter((m) => m.pinned);

  const pinnedSkillTokens = pinnedSkills.reduce((sum, s) => sum + (s.metadataTokens || 75), 0);
  const pinnedMcpTokens = pinnedMcps.reduce(
    (sum, m) => sum + (m.estimatedSchemaTokens || estimateServerSchemaTokens(m.tools)),
    0
  );

  // Dynamic room list adds ~14 tokens per non-empty room
  const activeRoomsCount = state.rooms.filter((r) => {
    const hasSkill = skills.some((s) => s.room === r.id);
    const hasMcp = mcps.some((m) => m.room === r.id);
    return hasSkill || hasMcp;
  }).length;
  const palaceGatewayTokens = PALACE_GATEWAY_BASE_TOKENS + activeRoomsCount * 14;

  const beforeTotal = skillMetadataTokens + mcpSchemaTokens;
  const afterTotal =
    palaceGatewayTokens + PALACE_RULE_INJECTION_TOKENS + pinnedSkillTokens + pinnedMcpTokens;

  const savedTokens = Math.max(0, beforeTotal - afterTotal);
  const savedPercent =
    beforeTotal > 0 ? Number(((savedTokens / beforeTotal) * 100).toFixed(1)) : 0;

  const allClients = new Set<ClientId>([
    ...detectedClients,
    ...state.managedClients
  ]);
  for (const s of skills) {
    for (const c of s.sourceClients) allClients.add(c);
  }
  for (const m of mcps) {
    for (const c of m.sourceClients) allClients.add(c);
  }

  const byClient: TokenAuditSummary["byClient"] = {};
  for (const client of allClients) {
    const cSkills = skills.filter((s) => s.sourceClients.includes(client));
    const cMcps = mcps.filter((m) => m.sourceClients.includes(client));
    const cBefore =
      cSkills.reduce((sum, s) => sum + (s.metadataTokens || 75), 0) +
      cMcps.reduce((sum, m) => sum + (m.estimatedSchemaTokens || CONSERVATIVE_UNSCANNED_MCP_TOKENS), 0);
    const cPinnedBefore =
      cSkills.filter((s) => s.pinned).reduce((sum, s) => sum + (s.metadataTokens || 75), 0) +
      cMcps
        .filter((m) => m.pinned)
        .reduce((sum, m) => sum + (m.estimatedSchemaTokens || CONSERVATIVE_UNSCANNED_MCP_TOKENS), 0);
    const cAfter = palaceGatewayTokens + PALACE_RULE_INJECTION_TOKENS + cPinnedBefore;
    const cSavedPct =
      cBefore > 0 ? Number(((Math.max(0, cBefore - cAfter) / cBefore) * 100).toFixed(1)) : 0;

    byClient[client] = {
      detected: detectedClients.includes(client) || cSkills.length > 0 || cMcps.length > 0,
      skillsBefore: cSkills.length,
      mcpsBefore: cMcps.length,
      tokensBefore: cBefore,
      tokensAfter: cAfter,
      savedPercent: cSavedPct
    };
  }

  return {
    before: {
      skillMetadataTokens,
      mcpSchemaTokens,
      totalStartupTokens: beforeTotal,
      skillCount: skills.length,
      mcpServerCount: mcps.length,
      mcpToolCount
    },
    after: {
      palaceGatewayTokens,
      ruleInjectionTokens: PALACE_RULE_INJECTION_TOKENS,
      pinnedSkillTokens,
      pinnedMcpTokens,
      totalStartupTokens: afterTotal,
      pinnedSkillCount: pinnedSkills.length,
      pinnedMcpCount: pinnedMcps.length
    },
    savedTokens,
    savedPercent,
    byClient
  };
}
