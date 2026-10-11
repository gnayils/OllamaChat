/**
 * In-Memory Vector Store
 *
 * A module-level Map keyed by docId. It lives in the page (not the service
 * worker) because MV3 tears the worker down after ~30s idle and the index has
 * to survive between chat turns.
 *
 * Function API rather than a class: `erasableSyntaxOnly` forbids parameter
 * properties, and a plain Map keeps the module trivially inspectable.
 *
 * Vectors are stored L2-normalized so cosine similarity is a bare dot product.
 * Search is brute force — at the RAG_MAX_TOTAL_CHUNKS ceiling a scan is
 * ~10-20ms, well under the cost of the query embedding request that precedes it.
 */

import { RAG_MIN_SCORE, RAG_RELATIVE_WINDOW, RAG_TOP_K } from '../../constants/rag';
import type { IndexedChunk, RetrievalResult, VectorIndex } from '../../types/rag';

const indexes = new Map<string, VectorIndex>();

/** L2-normalize in place into a new Float32Array. A zero vector stays zero. */
export function normalize(vector: number[] | Float32Array): Float32Array {
  const out = new Float32Array(vector.length);
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i++) {
    const v = vector[i];
    out[i] = v;
    sumSquares += v * v;
  }
  const norm = Math.sqrt(sumSquares);
  if (norm === 0) return out;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/** Cosine similarity of two normalized vectors. */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export interface IndexMeta {
  docId: string;
  name: string;
  pageCount: number;
  embedModel: string;
  dimension: number;
}

export function createIndex(meta: IndexMeta, chunks: IndexedChunk[]): VectorIndex {
  return { ...meta, chunks, createdAt: Date.now() };
}

export function putIndex(index: VectorIndex): void {
  indexes.set(index.docId, index);
}

export function getIndex(docId: string): VectorIndex | undefined {
  return indexes.get(docId);
}

export function hasIndex(docId: string): boolean {
  return indexes.has(docId);
}

export function removeIndex(docId: string): boolean {
  return indexes.delete(docId);
}

export function clearIndexes(): void {
  indexes.clear();
}

export function listIndexes(): VectorIndex[] {
  return [...indexes.values()];
}

export function totalChunks(): number {
  let total = 0;
  for (const index of indexes.values()) total += index.chunks.length;
  return total;
}

/**
 * Whether every named index can be searched with a query vector produced by
 * `embedModel` at `dimension`.
 *
 * The model name is checked first and the dimension second on purpose: two
 * different 384-dim models produce confidently wrong scores rather than an
 * error, so a dimension check alone would let a model switch through silently.
 */
export type IndexCompatibility =
  | { ok: true }
  | {
      ok: false;
      reason: 'model-changed' | 'dimension-mismatch';
      message: string;
      indexModel?: string;
    };

export function checkCompatibility(
  docIds: string[],
  embedModel: string,
  dimension: number
): IndexCompatibility {
  for (const docId of docIds) {
    const index = indexes.get(docId);
    if (!index) continue;

    if (index.embedModel !== embedModel) {
      return {
        ok: false,
        reason: 'model-changed',
        indexModel: index.embedModel,
        message: `"${index.name}" was indexed with ${index.embedModel}, but ${embedModel} is the current embedding model. Re-attach the PDF to index it again.`,
      };
    }

    if (index.dimension !== dimension) {
      return {
        ok: false,
        reason: 'dimension-mismatch',
        indexModel: index.embedModel,
        message: `"${index.name}" was indexed at ${index.dimension} dimensions but the query vector has ${dimension}. Re-attach the PDF to index it again.`,
      };
    }
  }

  return { ok: true };
}

export interface SearchOptions {
  topK?: number;
  minScore?: number;
  /** Drop matches further than this below the best score, so one strong hit is not padded with weak ones. */
  relativeWindow?: number;
}

/**
 * Rank chunks across the named indexes against a normalized query vector.
 * Results are sorted best-first and never include a chunk below `minScore`.
 */
export function searchIndexes(
  docIds: string[],
  queryVector: Float32Array,
  options: SearchOptions = {}
): RetrievalResult[] {
  const topK = options.topK ?? RAG_TOP_K;
  const minScore = options.minScore ?? RAG_MIN_SCORE;
  const relativeWindow = options.relativeWindow ?? RAG_RELATIVE_WINDOW;

  const matches: RetrievalResult[] = [];

  for (const docId of docIds) {
    const index = indexes.get(docId);
    if (!index) continue;

    for (const chunk of index.chunks) {
      const score = cosineSimilarity(chunk.vector, queryVector);
      if (score < minScore) continue;
      matches.push({
        docId: index.docId,
        chunkId: chunk.chunkId,
        page: chunk.page,
        pageMarker: chunk.pageMarker,
        text: chunk.text,
        score,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);

  const kept = matches.slice(0, topK);
  if (kept.length === 0) return kept;

  const floor = kept[0].score - relativeWindow;
  return kept.filter((match) => match.score >= floor);
}
