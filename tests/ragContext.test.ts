import assert from 'node:assert/strict';
import test from 'node:test';
import { CJK_CONTEXT_WEIGHT, RAG_SCHEMA_VERSION } from '../src/constants/rag.ts';
import {
  RETRIEVED_CONTEXT_MARKER,
  formatRetrievedContext,
} from '../src/services/rag/retrieve.ts';
import {
  clearIndexes,
  createIndex,
  partitionIndexes,
  putIndex,
} from '../src/utils/rag/vectorStore.ts';
import type {
  GlyphLossReport,
  IndexedChunk,
  RetrievalResult,
  ScriptCensus,
} from '../src/types/rag.ts';

const EMPTY_CENSUS: ScriptCensus = {
  cjk: 0,
  kana: 0,
  hangul: 0,
  latin: 0,
  digits: 0,
  symbols: 0,
  whitespace: 0,
};

const NO_GLYPH_LOSS: GlyphLossReport = { shows: 0, emptyShows: 0, ratio: 0 };

function chunk(chunkId: string, page: number, text: string): IndexedChunk {
  return {
    chunkId,
    page,
    pageMarker: `[p.${page}]`,
    text,
    vector: new Float32Array([1, 0]),
    parentId: `parent-${chunkId}`,
    sectionPath: '',
    kind: 'paragraph',
  };
}

function registerDoc(
  docId: string,
  name: string,
  options: { embedModel?: string; dimension?: number; chunks?: IndexedChunk[] } = {},
) {
  const index = createIndex(
    {
      docId,
      name,
      pageCount: 1,
      embedModel: options.embedModel ?? 'all-minilm',
      dimension: options.dimension ?? 2,
      census: EMPTY_CENSUS,
      glyphLoss: NO_GLYPH_LOSS,
      parents: [],
    },
    options.chunks ?? [],
  );
  putIndex(index);
  return index;
}

function result(
  docId: string,
  chunkId: string,
  page: number,
  text: string,
  score = 0.9,
  sectionPath = '',
): RetrievalResult {
  return {
    docId,
    chunkId,
    page,
    pageMarker: `[p.${page}]`,
    text,
    score,
    parentId: `parent-${chunkId}`,
    sectionPath,
  };
}

test.afterEach(() => {
  clearIndexes();
});

test('an empty selection still explains that nothing matched', () => {
  const formatted = formatRetrievedContext([], 1000, { bestScore: 0.12 });
  assert.equal(formatted.usedChars, 0);
  assert.deepEqual(formatted.refs, []);
  assert.ok(formatted.text.startsWith(RETRIEVED_CONTEXT_MARKER));
  assert.match(formatted.text, /no passage scored above/);
  assert.match(formatted.text, /closest was 0\.12/);
});

test('a chunk that does not fit is skipped whole, never truncated', () => {
  const first = result('doc-a', 'c1', 1, 'a'.repeat(600));
  const second = result('doc-a', 'c2', 2, 'b'.repeat(600));

  const formatted = formatRetrievedContext([first, second], 700);

  assert.equal(formatted.usedChars, 600);
  assert.ok(formatted.text.includes(first.text));
  assert.ok(!formatted.text.includes(second.text));
  assert.equal(formatted.refs.length, 1);
});

test('the first excerpt is kept even when it alone exceeds the budget', () => {
  const oversized = result('doc-a', 'c1', 1, 'a'.repeat(500));
  const formatted = formatRetrievedContext([oversized], 100);
  assert.equal(formatted.refs.length, 1);
  assert.equal(formatted.usedChars, 500);
});

test('budget cost is CJK-weighted, not text length', () => {
  const cjk = result('doc-a', 'c1', 1, '汉'.repeat(100));
  const formatted = formatRetrievedContext([cjk], 10_000);
  assert.equal(formatted.usedChars, 100 * CJK_CONTEXT_WEIGHT);
});

test('excerpts are presented in reading order, not relevance order', () => {
  const later = result('doc-b', 'c1', 1, 'second document', 0.99);
  const earlierPage = result('doc-a', 'c2', 5, 'later page', 0.5);
  const firstPage = result('doc-a', 'c1', 2, 'earlier page', 0.7);

  registerDoc('doc-a', 'a.pdf');
  registerDoc('doc-b', 'b.pdf');

  const formatted = formatRetrievedContext([later, earlierPage, firstPage], 10_000);
  const order = ['--- a.pdf, p.2', '--- a.pdf, p.5', '--- b.pdf, p.1'].map((header) =>
    formatted.text.indexOf(header),
  );
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2]);
});

test('headers carry the registered document name, section and relevance', () => {
  registerDoc('doc-a', 'book.pdf');
  const formatted = formatRetrievedContext(
    [result('doc-a', 'c1', 3, 'body text', 0.87, 'Intro')],
    10_000,
  );

  assert.ok(formatted.text.includes('--- book.pdf, p.3, §Intro (relevance 0.87) ---'));
  assert.deepEqual(formatted.refs, [
    { docId: 'doc-a', docName: 'book.pdf', chunkId: 'c1', page: 3, score: 0.87 },
  ]);
});

test('an unregistered document falls back to its docId as the name', () => {
  const formatted = formatRetrievedContext([result('raw-doc', 'c1', 1, 'body')], 10_000);
  assert.ok(formatted.text.includes('--- raw-doc, p.1'));
});

test('overview mode omits relevance scores', () => {
  registerDoc('doc-a', 'book.pdf');
  const formatted = formatRetrievedContext([result('doc-a', 'c1', 3, 'body', 0.9)], 10_000, {
    mode: 'overview',
  });
  assert.ok(formatted.text.includes('--- book.pdf, p.3 ---'));
  assert.ok(!formatted.text.includes('relevance'));
});

test('a coverage warning is carried into the context block', () => {
  registerDoc('doc-a', 'book.pdf');
  const formatted = formatRetrievedContext(
    [result('doc-a', 'c1', 1, 'body', 0.9)],
    10_000,
    { coverageWarning: 'PART OF THE DOCUMENT WAS UNREADABLE' },
  );
  assert.ok(formatted.text.includes('PART OF THE DOCUMENT WAS UNREADABLE'));
});

test('partitionIndexes keeps chunks-less documents and compatible indexes', () => {
  registerDoc('blocked', 'blocked.pdf');
  registerDoc('healthy', 'healthy.pdf', { chunks: [chunk('c1', 1, 'text')] });

  const partition = partitionIndexes(['blocked', 'healthy', 'unknown'], 'all-minilm', 2);
  assert.deepEqual(partition.usable, ['blocked', 'healthy', 'unknown']);
  assert.deepEqual(partition.rejected, []);
});

test('partitionIndexes rejects an index built by a different embedding model', () => {
  registerDoc('doc-a', 'a.pdf', { embedModel: 'model-a', chunks: [chunk('c1', 1, 'text')] });

  const partition = partitionIndexes(['doc-a'], 'model-b', 2);
  assert.deepEqual(partition.usable, []);
  assert.equal(partition.rejected.length, 1);
  assert.equal(partition.rejected[0].reason, 'model-changed');
  assert.equal(partition.rejected[0].indexModel, 'model-a');
  assert.match(partition.rejected[0].message, /model-a/);
  assert.match(partition.rejected[0].message, /model-b/);
});

test('partitionIndexes checks the model before the dimension', () => {
  registerDoc('doc-a', 'a.pdf', { embedModel: 'model-a', dimension: 8, chunks: [chunk('c1', 1, 'x')] });

  const partition = partitionIndexes(['doc-a'], 'model-b', 384);
  assert.equal(partition.rejected[0].reason, 'model-changed');
});

test('partitionIndexes rejects a same-model index with a different dimension', () => {
  registerDoc('doc-a', 'a.pdf', { embedModel: 'model-a', dimension: 8, chunks: [chunk('c1', 1, 'x')] });

  const partition = partitionIndexes(['doc-a'], 'model-a', 384);
  assert.equal(partition.rejected[0].reason, 'dimension-mismatch');
  assert.match(partition.rejected[0].message, /8 dimensions/);
  assert.match(partition.rejected[0].message, /384/);
});

test('partitionIndexes rejects an index written by older code', () => {
  const index = registerDoc('doc-a', 'a.pdf', { chunks: [chunk('c1', 1, 'x')] });
  putIndex({ ...index, schemaVersion: RAG_SCHEMA_VERSION - 1 });

  const partition = partitionIndexes(['doc-a'], 'all-minilm', 2);
  assert.equal(partition.rejected[0].reason, 'schema-mismatch');
});

test('one stale index does not block a healthy neighbour', () => {
  const stale = registerDoc('stale', 'stale.pdf', { embedModel: 'old-model', chunks: [chunk('c1', 1, 'x')] });
  putIndex(stale);
  registerDoc('healthy', 'healthy.pdf', { chunks: [chunk('c2', 1, 'y')] });

  const partition = partitionIndexes(['stale', 'healthy'], 'all-minilm', 2);
  assert.deepEqual(partition.usable, ['healthy']);
  assert.deepEqual(partition.rejected.map((entry) => entry.docId), ['stale']);
});
