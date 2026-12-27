import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import YAML from "yaml";

export interface ParsedSkillFile {
  name: string;
  description: string;
  body: string;
  raw: string;
  hash: string;
  sections: string[];
  metadataTokens: number;
  fullTokens: number;
  hasScripts: boolean;
  hasReferences: boolean;
}

/**
 * Bilingual token estimator calibrated for CJK + English/JSON prompts.
 * English/ASCII averages ~4 chars/token; CJK averages ~1.5 chars/token.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.max(1, Math.ceil(cjkCount / 1.45 + otherCount / 3.8));
}

export function extractFrontmatter(raw: string): {
  meta: Record<string, unknown>;
  body: string;
} {
  const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { meta: {}, body: normalized };
  }
  const endIndex = normalized.indexOf("\n---", 4);
  if (endIndex < 0) {
    return { meta: {}, body: normalized };
  }
  const yamlBlock = normalized.slice(4, endIndex);
  const body = normalized.slice(endIndex + 4).replace(/^\n+/, "");

  try {
    const parsed = YAML.parse(yamlBlock);
    if (parsed && typeof parsed === "object") {
      return { meta: parsed as Record<string, unknown>, body };
    }
  } catch {
    // Fallback regex extraction when frontmatter contains unescaped colons
    const meta: Record<string, unknown> = {};
    const nameMatch = yamlBlock.match(/^name:\s*(.+)$/m);
    if (nameMatch) meta.name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
    const descMatch = yamlBlock.match(/^description:\s*([>-]?\s*[\s\S]+?)(?=\n[a-zA-Z0-9_-]+:|$)/m);
    if (descMatch) {
      meta.description = descMatch[1]
        .replace(/^[>-]\s*/, "")
        .replace(/\n\s+/g, " ")
        .trim()
        .replace(/^["']|["']$/g, "");
    }
    return { meta, body };
  }
  return { meta: {}, body };
}

export function extractMarkdownSections(body: string): string[] {
  const sections: string[] = [];
  for (const line of body.split("\n")) {
    const m = line.match(/^(#{1,3})\s+(.+?)\s*$/);
    if (m) {
      sections.push(m[2].trim());
    }
  }
  return sections;
}

/**
 * Extract a specific markdown section by heading substring match.
 */
export function sliceMarkdownSection(body: string, sectionQuery: string): string | null {
  const needle = sectionQuery.trim().toLowerCase();
  if (!needle) return null;
  const lines = body.split("\n");
  let start = -1;
  let startLevel = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/^(#{1,4})\s+(.+?)\s*$/);
    if (!m) continue;
    const level = m[1].length;
    const title = m[2].trim().toLowerCase();
    if (start < 0) {
      if (title.includes(needle)) {
        start = i;
        startLevel = level;
      }
    } else if (level <= startLevel) {
      return lines.slice(start, i).join("\n").trim();
    }
  }

  if (start >= 0) {
    return lines.slice(start).join("\n").trim();
  }
  return null;
}

export async function listSkillSubFiles(skillDir: string): Promise<{
  scripts: string[];
  references: string[];
  otherFiles: string[];
}> {
  const scripts: string[] = [];
  const references: string[] = [];
  const otherFiles: string[] = [];

  async function walk(sub: string, bucket: string[], depth = 0): Promise<void> {
    if (depth > 3 || !existsSync(sub)) return;
    const entries = await readdir(sub, { withFileTypes: true }).catch(() => []);
    for (const ent of entries) {
      if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
      const full = join(sub, ent.name);
      if (ent.isDirectory()) {
        await walk(full, bucket, depth + 1);
      } else {
        bucket.push(full);
      }
    }
  }

  await Promise.all([
    walk(join(skillDir, "scripts"), scripts),
    walk(join(skillDir, "references"), references),
    walk(join(skillDir, "docs"), references),
    walk(join(skillDir, "resources"), otherFiles),
    walk(join(skillDir, "examples"), otherFiles)
  ]);

  return { scripts, references, otherFiles };
}

export async function parseSkillDirectory(skillDir: string): Promise<ParsedSkillFile | null> {
  const skillMdPath = join(skillDir, "SKILL.md");
  if (!existsSync(skillMdPath)) return null;

  const raw = await readFile(skillMdPath, "utf8");
  const { meta, body } = extractFrontmatter(raw);
  const folderName = basename(skillDir);

  const name =
    typeof meta.name === "string" && meta.name.trim() ? meta.name.trim() : folderName;
  let description =
    typeof meta.description === "string" && meta.description.trim()
      ? meta.description.trim().replace(/\s+/g, " ")
      : "";

  if (!description) {
    const firstParagraph = body
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("#") && !l.startsWith("---"));
    description = (firstParagraph || `Skill ${name}`).slice(0, 220);
  }

  const hash = createHash("sha256").update(raw, "utf8").digest("hex").slice(0, 16);
  const sections = extractMarkdownSections(body);
  // Typical agent prompt injection format: "- <name> (<path>): <description>"
  const metadataPromptSample = `- ${name} (${skillMdPath}): ${description}`;

  return {
    name,
    description,
    body,
    raw,
    hash,
    sections,
    metadataTokens: estimateTokens(metadataPromptSample),
    fullTokens: estimateTokens(raw),
    hasScripts: existsSync(join(skillDir, "scripts")),
    hasReferences: existsSync(join(skillDir, "references")) || existsSync(join(skillDir, "docs"))
  };
}
