/**
 * RAG Self-Check (development only)
 *
 * Exercises the invariants whose violation would silently corrupt retrieval —
 * a chunk too long for the embedding window, a non-unit vector, a similarity
 * search that ignores its score floor. These all fail quietly in production, so
 * they are asserted loudly on every dev load instead.
 *
 * Guarded by `import.meta.env.DEV` at the call site, which Vite folds to a
 * literal so the whole module is dropped from production builds.
 */

import {
  CHUNK_MAX_TOKENS,
  RAG_CONTEXT_MAX_CHARS,
  RAG_CONTEXT_MIN_CHARS,
  RAG_MIN_SCORE,
  RAG_TOP_K,
} from '../../constants/rag';
import { logger } from '../logger';
import { chunkPage, estimateTokens } from './chunker';
import {
  checkCompatibility,
  clearIndexes,
  cosineSimilarity,
  createIndex,
  normalize,
  putIndex,
  searchIndexes,
} from './vectorStore';
import { contextBudgetChars, formatRetrievedContext } from '../../services/rag/retrieve';
import type { IndexedChunk, PdfPage, RetrievalResult } from '../../types';

let failures = 0;

function check(condition: boolean, message: string): void {
  if (!condition) {
    failures++;
    logger.error(`[RAG self-check] ${message}`);
  }
}

function syntheticPage(page: number, paragraphs: number): PdfPage {
  const body = Array.from(
    { length: paragraphs },
    (_, i) => `Paragraph ${i} on page ${page}. The quick brown fox jumps over the lazy dog near the riverbank at dawn.`
  ).join('\n\n');
  return { page, text: body };
}

function unitVector(dimension: number, seed: number): Float32Array {
  const raw = Array.from({ length: dimension }, (_, i) => Math.sin(seed * 31 + i * 7) + 0.1);
  return normalize(raw);
}

function checkNormalization(): void {
  const vector = normalize([3, 4]);
  check(Math.abs(Math.hypot(vector[0], vector[1]) - 1) < 1e-6, 'normalize should produce a unit vector');
  check(cosineSimilarity(vector, vector) > 0.999999, 'a unit vector should be identical to itself');

  const zero = normalize([0, 0, 0]);
  check(Number.isFinite(zero[0]) && zero[0] === 0, 'normalize must not produce NaN for a zero vector');
  check(cosineSimilarity(vector, normalize([1, 2, 3])) === 0, 'mismatched dimensions must score 0, not garbage');
}

function checkChunker(): void {
  const docId = 'self-check::0::0';
  const pages = [syntheticPage(1, 40), syntheticPage(2, 3)];
  const chunks = pages.flatMap((page) => chunkPage(docId, page));

  check(chunks.length > 1, 'a long page should produce more than one chunk');
  check(
    chunks.every((chunk) => chunk.text.trim().length > 0),
    'no chunk may be empty'
  );
  check(
    chunks.every((chunk) => estimateTokens(chunk.text) <= CHUNK_MAX_TOKENS),
    `every chunk must fit the ${CHUNK_MAX_TOKENS}-token embedding window`
  );
  check(
    chunks.every((chunk) => chunk.page === 1 || chunk.page === 2),
    'every chunk must cite a real page'
  );
  check(
    chunks.every((chunk) => chunk.pageMarker === `--- Page ${chunk.page} ---`),
    'pageMarker must agree with the page number'
  );
  check(new Set(chunks.map((chunk) => chunk.chunkId)).size === chunks.length, 'chunk ids must be unique');

  const dense = chunkPage(docId, { page: 3, text: '漢字'.repeat(2000) });
  check(
    dense.every((chunk) => estimateTokens(chunk.text) <= CHUNK_MAX_TOKENS),
    'dense CJK text must respect the token budget, not just the character budget'
  );

  const unbroken = chunkPage(docId, { page: 4, text: 'a'.repeat(5000) });
  check(unbroken.length > 0, 'text with no break points must still chunk rather than loop forever');
}

function checkSearch(): void {
  clearIndexes();

  const docId = 'self-check-doc::1::1';
  const chunks: IndexedChunk[] = [
    { chunkId: `${docId}::p1::c0`, page: 1, pageMarker: '--- Page 1 ---', text: 'alpha', vector: unitVector(8, 1) },
    { chunkId: `${docId}::p2::c0`, page: 2, pageMarker: '--- Page 2 ---', text: 'beta', vector: unitVector(8, 2) },
    { chunkId: `${docId}::p3::c0`, page: 3, pageMarker: '--- Page 3 ---', text: 'gamma', vector: unitVector(8, 3) },
  ];
  putIndex(createIndex({ docId, name: 'self-check.pdf', pageCount: 3, embedModel: 'model-a', dimension: 8 }, chunks));

  const query = unitVector(8, 1);
  const hits = searchIndexes([docId], query, { minScore: RAG_MIN_SCORE, topK: RAG_TOP_K });
  check(hits.length > 0, 'an exact query should match its own chunk');
  check(hits[0].chunkId === chunks[0].chunkId, 'the best match must be the identical vector');
  check(hits.every((hit) => hit.score >= RAG_MIN_SCORE), 'search must never return a chunk below the score floor');

  const none = searchIndexes([docId], unitVector(8, 1), { minScore: 1.0001 });
  check(none.length === 0, 'an unreachable score floor must return nothing');
  check(searchIndexes(['missing-doc'], query).length === 0, 'searching an unknown docId must be a no-op');

  const compatible = checkCompatibility([docId], 'model-a', 8);
  check(compatible.ok, 'a matching model and dimension must be accepted');

  const wrongModel = checkCompatibility([docId], 'model-b', 8);
  check(
    !wrongModel.ok && wrongModel.reason === 'model-changed',
    'a model switch must be reported even when the dimension still matches'
  );

  const wrongDimension = checkCompatibility([docId], 'model-a', 16);
  check(!wrongDimension.ok && wrongDimension.reason === 'dimension-mismatch', 'a dimension change must be reported');

  clearIndexes();
}

function checkBudget(): void {
  check(contextBudgetChars(undefined) >= RAG_CONTEXT_MIN_CHARS, 'an unknown context length must fall back to at least the minimum budget');
  check(contextBudgetChars(1_000_000) <= RAG_CONTEXT_MAX_CHARS, 'a huge context window must be capped');
  check(contextBudgetChars(128) >= RAG_CONTEXT_MIN_CHARS, 'a tiny context window must be floored');

  const results: RetrievalResult[] = Array.from({ length: 6 }, (_, i) => ({
    docId: 'd',
    chunkId: `d::p${i + 1}::c0`,
    page: i + 1,
    pageMarker: `--- Page ${i + 1} ---`,
    text: 'x'.repeat(1000),
    score: 0.9 - i * 0.01,
  }));

  const formatted = formatRetrievedContext(results, 2500);
  check(
    formatted.refs.length > 0 && formatted.refs.length < results.length,
    'the character budget must actually drop chunks'
  );
  check(formatted.text.startsWith('[Retrieved Context]'), 'the injected block must start with its anchor marker');

  const noMatch = formatRetrievedContext([], 2500, { bestScore: 0.21 });
  check(noMatch.refs.length === 0, 'an empty result set must produce no refs');
  check(noMatch.text.startsWith('[Retrieved Context]'), 'the no-match block must still start with its anchor marker');
  check(noMatch.text.includes('0.21'), 'the no-match block must report the best score');
  check(noMatch.text.includes(String(RAG_MIN_SCORE)), 'the no-match block must name the score threshold');

  const overview = formatRetrievedContext(results, 2500, { mode: 'overview' });
  check(overview.text.includes('--- d, Page 1 ---'), 'overview blocks must omit the relevance score');
  check(!overview.text.includes('relevance'), 'overview blocks must not claim relevance for an unranked excerpt');
}

/**
 * Run every invariant check. Safe to call repeatedly; leaves the store empty.
 */
export function runRagSelfCheck(): void {
  failures = 0;

  checkNormalization();
  checkChunker();
  checkSearch();
  checkBudget();

  clearIndexes();

  if (failures === 0) {
    logger.log('[RAG self-check] all invariants hold');
  } else {
    logger.error(`[RAG self-check] ${failures} invariant(s) failed`);
  }
}
