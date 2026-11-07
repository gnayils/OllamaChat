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
 * Search is brute force — a measured 11ms over the `RAG_MAX_TOTAL_CHUNKS` ceiling of
 * 20,000 children, well under the cost of the query embedding request that precedes it.
 */

import {
  RAG_CHILD_CANDIDATES,
  RAG_MIN_SCORE,
  RAG_RELATIVE_WINDOW,
  RAG_SCHEMA_VERSION,
  RAG_TOP_K,
} from '../../constants/rag';
import { pageMarker } from './chunker';
import type {
  DocumentCapability,
  GlyphLossReport,
  IndexedChunk,
  ParentBlock,
  RetrievalResult,
  ScriptCensus,
  VectorIndex,
} from '../../types/rag';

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
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
  capability?: DocumentCapability;
  /** Reading units children expand into. Stored, never searched. */
  parents: ParentBlock[];
}

export function createIndex(meta: IndexMeta, chunks: IndexedChunk[]): VectorIndex {
  return { ...meta, chunks, createdAt: Date.now(), schemaVersion: RAG_SCHEMA_VERSION };
}

/**
 * Record a document that could not be indexed.
 *
 * Kept in the store with no chunks so retrieval can still identify it and say
 * why, instead of reporting it as a document that was never attached.
 */
export function registerBlockedIndex(
  meta: Omit<IndexMeta, 'dimension' | 'parents'> & { dimension?: number; parents?: ParentBlock[] }
): VectorIndex {
  const index = createIndex({ ...meta, dimension: meta.dimension ?? 0, parents: meta.parents ?? [] }, []);
  putIndex(index);
  return index;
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
export type IndexCompatibilityFailure = {
  ok: false;
  reason: 'schema-mismatch' | 'model-changed' | 'dimension-mismatch';
  message: string;
  indexModel?: string;
};

/** Why one document could not be compared against the current query vector. */
export type RejectedIndex = IndexCompatibilityFailure & { docId: string };

export interface IndexPartition {
  /** docIds safe to search with this query vector. */
  usable: string[];
  /** Documents held back, each with the message the user should see. */
  rejected: RejectedIndex[];
}

/**
 * Split the named indexes into those a query vector can be compared against and those
 * that must be held back.
 *
 * This used to be an all-or-nothing check, which was fine until a second document could
 * be attached: one index built by older code then refused to search a healthy document
 * next to it. A stale document is a loss limited to itself.
 *
 * The model name is checked before the dimension on purpose: two different 384-dim
 * models produce confidently wrong scores rather than an error, so a dimension check
 * alone would let a model switch through silently.
 */
export function partitionIndexes(docIds: string[], embedModel: string, dimension: number): IndexPartition {
  const usable: string[] = [];
  const rejected: RejectedIndex[] = [];

  for (const docId of docIds) {
    const index = indexes.get(docId);
    // A blocked document has no vectors to be incompatible with; its own capability
    // record is what retrieval reports.
    if (!index || index.chunks.length === 0) {
      usable.push(docId);
      continue;
    }

    if (index.schemaVersion !== RAG_SCHEMA_VERSION) {
      rejected.push({
        docId,
        ok: false,
        reason: 'schema-mismatch',
        indexModel: index.embedModel,
        message: `"${index.name}" was indexed by older code than this version of the extension can read. Re-attach the PDF to index it again.`,
      });
      continue;
    }

    if (index.embedModel !== embedModel) {
      rejected.push({
        docId,
        ok: false,
        reason: 'model-changed',
        indexModel: index.embedModel,
        message: `"${index.name}" was indexed with ${index.embedModel}, but ${embedModel} is the current embedding model. Re-attach the PDF to index it again.`,
      });
      continue;
    }

    if (index.dimension !== dimension) {
      rejected.push({
        docId,
        ok: false,
        reason: 'dimension-mismatch',
        indexModel: index.embedModel,
        message: `"${index.name}" was indexed at ${index.dimension} dimensions but the query vector has ${dimension}. Re-attach the PDF to index it again.`,
      });
      continue;
    }

    usable.push(docId);
  }

  return { usable, rejected };
}

export interface SearchOptions {
  /** Parents returned. */
  topK?: number;
  /** Safety floor only; the relative window is what selects. */
  minScore?: number;
  /** Drop matches further than this below the best score, so one strong hit is not padded with weak ones. */
  relativeWindow?: number;
  /** Children ranked before the dedupe into parents. */
  childCandidates?: number;
}

/** The reading unit a matched child stands for, or the child itself if it has none. */
function expandChild(index: VectorIndex, child: RetrievalResult): RetrievalResult {
  const parent = index.parents.find((unit) => unit.parentId === child.parentId);
  if (!parent) return child;
  return {
    ...child,
    page: parent.page,
    pageMarker: pageMarker(parent.page),
    sectionPath: parent.sectionPath,
    text: parent.text,
  };
}

/**
 * The best score any child reaches, with no floor applied.
 *
 * Only for the no-match message: "nothing was returned" is worth more when it
 * says how close the closest thing was, and `searchIndexes` cannot report a score
 * for children it rejected.
 */
export function bestChildScore(docIds: string[], queryVector: Float32Array): number {
  let best = 0;
  for (const docId of docIds) {
    const index = indexes.get(docId);
    if (!index) continue;
    for (const chunk of index.chunks) {
      const score = cosineSimilarity(chunk.vector, queryVector);
      if (score > best) best = score;
    }
  }
  return best;
}

/**
 * Rank documents against a normalized query vector, best-first.
 *
 * Small-to-big: children hold the vectors and decide what is relevant, parents are
 * what the model reads. `childCandidates` children are taken best-first and
 * collapsed onto the sections they belong to — three children of one section are
 * one answer, not three of the four slots — and `relativeWindow` then drops parents
 * falling behind the best. `minScore` cannot select anything (see its comment) and
 * exists only to reject scores that are not a match in any ranking.
 */
export function searchIndexes(
  docIds: string[],
  queryVector: Float32Array,
  options: SearchOptions = {}
): RetrievalResult[] {
  const topK = options.topK ?? RAG_TOP_K;
  const minScore = options.minScore ?? RAG_MIN_SCORE;
  const relativeWindow = options.relativeWindow ?? RAG_RELATIVE_WINDOW;
  const childCandidates = options.childCandidates ?? RAG_CHILD_CANDIDATES;

  const children: RetrievalResult[] = [];

  for (const docId of docIds) {
    const index = indexes.get(docId);
    if (!index) continue;

    for (const chunk of index.chunks) {
      const score = cosineSimilarity(chunk.vector, queryVector);
      if (score < minScore) continue;
      children.push({
        docId: index.docId,
        chunkId: chunk.chunkId,
        page: chunk.page,
        pageMarker: chunk.pageMarker,
        text: chunk.text,
        score,
        parentId: chunk.parentId,
        sectionPath: chunk.sectionPath,
      });
    }
  }

  children.sort((a, b) => b.score - a.score);

  const parents: RetrievalResult[] = [];
  const seen = new Set<string>();

  for (const child of children.slice(0, childCandidates)) {
    if (seen.has(child.parentId)) continue;
    seen.add(child.parentId);
    const index = indexes.get(child.docId);
    if (!index) continue;
    parents.push(expandChild(index, child));
  }

  const kept = parents.slice(0, topK);
  if (kept.length === 0) return kept;

  const floor = kept[0].score - relativeWindow;
  return kept.filter((match) => match.score >= floor);
}
