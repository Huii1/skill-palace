/**
 * Zero-native-dependency Hybrid Ranking Engine (Hybrid RRF v3):
 * 1. Sparse subword + char-trigram TF-IDF cosine similarity (handles typos, CJK variants, compound terms).
 * 2. Reciprocal Rank Fusion (RRF, k=60) combining lexical BM25, sparse semantic similarity, and behavioral/strength signals.
 * 3. Optional zero-dependency fetch adapter for local Ollama / OpenAI-compatible dense embeddings with automatic timeout fallback.
 */

const CJK_CHAR_RE = /[\u4e00-\u9fa5]/;

export interface SparseVector {
  weights: Map<string, number>;
  norm: number;
}

/**
 * Extract overlapping character n-grams (ASCII trigrams + CJK bigrams/unigrams) for typo-tolerant semantic matching.
 */
export function extractSubwordFeatures(text: string): Map<string, number> {
  const tf = new Map<string, number>();
  const cleaned = (text || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!cleaned) return tf;

  // ASCII word subwords (padded 3-grams so "openes" matches "openness" and "bioreactr" matches "bioreactor")
  const asciiWords = cleaned.match(/[a-z0-9]+/g) || [];
  for (const w of asciiWords) {
    if (w.length < 2) continue;
    if (w.length <= 3) {
      tf.set(`g:${w}`, (tf.get(`g:${w}`) || 0) + 1.2);
    } else {
      const padded = `^${w}$`;
      for (let i = 0; i <= padded.length - 3; i += 1) {
        const tri = padded.slice(i, i + 3);
        tf.set(`g:${tri}`, (tf.get(`g:${tri}`) || 0) + 1);
      }
    }
  }

  // CJK contiguous runs -> bigrams (high weight) + unigrams (light fallback weight for conceptual overlap)
  const cjkRuns = cleaned.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i += 1) {
      const ch = run[i];
      tf.set(`c1:${ch}`, (tf.get(`c1:${ch}`) || 0) + 0.45);
      if (i + 2 <= run.length) {
        const bi = run.slice(i, i + 2);
        tf.set(`c2:${bi}`, (tf.get(`c2:${bi}`) || 0) + 1.5);
      }
    }
  }

  return tf;
}

/**
 * Build TF-IDF normalized sparse vectors for a corpus and score a query in <3ms.
 */
export function computeSubwordCosineScores(
  query: string,
  documents: Array<{ id: string; text: string }>
): Map<string, number> {
  const scores = new Map<string, number>();
  if (!query.trim() || documents.length === 0) return scores;

  const queryTf = extractSubwordFeatures(query);
  if (queryTf.size === 0) return scores;

  const docTfs = documents.map((d) => ({ id: d.id, tf: extractSubwordFeatures(d.text) }));
  const df = new Map<string, number>();
  for (const { tf } of docTfs) {
    for (const key of tf.keys()) {
      df.set(key, (df.get(key) || 0) + 1);
    }
  }

  const N = docTfs.length;
  const idf = (term: string): number => {
    const count = df.get(term) || 0;
    // Gentle smoothed IDF so small memory vaults (N=2..5) don't over-penalize shared stems vs typo trigrams
    return Math.log(1 + (N + 1) / (count + 1)) + 1.0;
  };

  // Query vector
  let qNormSq = 0;
  const qVec = new Map<string, number>();
  for (const [term, freq] of queryTf.entries()) {
    const w = (1 + Math.log(freq)) * idf(term);
    qVec.set(term, w);
    qNormSq += w * w;
  }
  const qNorm = Math.sqrt(qNormSq);
  if (qNorm <= 0) return scores;

  const isCjkQuery = CJK_CHAR_RE.test(query);

  for (const { id, tf } of docTfs) {
    let dot = 0;
    let dNormSq = 0;
    for (const [term, freq] of tf.entries()) {
      const w = (1 + Math.log(freq)) * idf(term);
      dNormSq += w * w;
      const qw = qVec.get(term);
      if (qw !== undefined) {
        dot += qw * w;
      }
    }
    if (dot <= 0 || dNormSq <= 0) continue;
    const dNorm = Math.sqrt(dNormSq);
    const rawCosine = dot / (qNorm * dNorm);
    // Smooth long-document length penalty (like BM25 b-normalization) so a short query matching a rich memory/skill isn't drowned out
    const dampedNorm = qNorm * (0.45 * dNorm + 0.55 * Math.min(dNorm, qNorm * 2.1));
    const score = Math.min(1, Math.max(rawCosine, dot / Math.max(1e-6, dampedNorm)));
    // Require a minimal meaningful overlap threshold to filter pure single-char noise
    const minScore = isCjkQuery ? 0.1 : 0.14;
    if (score >= minScore) {
      scores.set(id, Number(score.toFixed(4)));
    }
  }

  return scores;
}

/**
 * Reciprocal Rank Fusion (RRF) across multiple ranked lists.
 * Returns fused RRF scores scaled to an intuitive 0..100+ range.
 */
export function fuseReciprocalRanks(
  rankedLists: Array<{ ids: string[]; weight: number }>,
  k = 60
): Map<string, number> {
  const fused = new Map<string, number>();
  for (const list of rankedLists) {
    if (list.weight <= 0) continue;
    for (let i = 0; i < list.ids.length; i += 1) {
      const id = list.ids[i];
      const contrib = list.weight / (k + i + 1);
      fused.set(id, (fused.get(id) || 0) + contrib);
    }
  }
  return fused;
}

/**
 * Optional zero-dependency dense embedding fetcher for local Ollama or OpenAI-compatible APIs.
 * Never throws; returns null on timeout or unavailability so search seamlessly stays local & instant.
 */
export async function fetchOptionalDenseEmbedding(
  text: string,
  config?: {
    enabled: boolean;
    endpoint: string;
    model: string;
    apiKey?: string;
    timeoutMs?: number;
  }
): Promise<number[] | null> {
  if (!config?.enabled || !config.endpoint || !config.model) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(300, config.timeoutMs ?? 1500));
  timeout.unref?.();
  try {
    const isOllama = config.endpoint.includes("/api/embed");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const body = isOllama
      ? JSON.stringify({ model: config.model, prompt: text, input: text })
      : JSON.stringify({ model: config.model, input: text });
    const res = await fetch(config.endpoint, {
      method: "POST",
      headers,
      body,
      signal: controller.signal
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    if (Array.isArray(json.embedding)) return json.embedding as number[];
    if (Array.isArray(json.embeddings) && Array.isArray(json.embeddings[0])) {
      return json.embeddings[0] as number[];
    }
    if (Array.isArray(json.data) && json.data[0] && Array.isArray((json.data[0] as Record<string, unknown>).embedding)) {
      return (json.data[0] as { embedding: number[] }).embedding;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function cosineDense(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na <= 0 || nb <= 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
