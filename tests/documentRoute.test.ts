import assert from 'node:assert/strict';
import test from 'node:test';
import { routeExtractedDocument } from '../src/services/rag/documentRoute.ts';
import {
  CJK_CONTEXT_WEIGHT,
  GLYPH_LOSS_MIN_SHOWS,
  RAG_MIN_EXTRACTED_CHARS,
  RAG_THRESHOLD_CHARS,
} from '../src/constants/rag.ts';
import { makeDocId } from '../src/utils/rag/chunker.ts';
import { censusText } from '../src/utils/rag/scriptCensus.ts';
import type { GlyphLossReport } from '../src/types/index.ts';

const file = { name: 'book.pdf', size: 2048, lastModified: 42 };
const docId = makeDocId(file);
const cleanLoss: GlyphLossReport = { shows: 0, emptyShows: 0, ratio: 0 };

function document(text: string, glyphLoss: GlyphLossReport = cleanLoss) {
  return {
    file,
    pages: [{ page: 1, text, census: censusText(text) }],
    totalChars: text.length,
    pageCount: 1,
    census: censusText(text),
    glyphLoss,
  };
}

test('a small document stays in the prompt', () => {
  const route = routeExtractedDocument(document('a'.repeat(RAG_MIN_EXTRACTED_CHARS)), {
    hasEmbedModel: true,
  });

  assert.deepEqual(route, { kind: 'stuff', capability: null });
});

test('the ceiling is exclusive and weighted, so CJK crosses it sooner', () => {
  const atCeiling = 'a'.repeat(RAG_THRESHOLD_CHARS);
  assert.equal(routeExtractedDocument(document(atCeiling), { hasEmbedModel: true }).kind, 'stuff');

  const cjkAtCeilingShare = Math.ceil(RAG_THRESHOLD_CHARS / CJK_CONTEXT_WEIGHT);
  const route = routeExtractedDocument(document('中'.repeat(cjkAtCeilingShare + 1)), {
    hasEmbedModel: true,
  });
  assert.deepEqual(route, { kind: 'index', docId, capability: null });
});

test('a large document is indexed when an embedding model exists', () => {
  const route = routeExtractedDocument(document('a'.repeat(RAG_THRESHOLD_CHARS + 1)), {
    hasEmbedModel: true,
  });
  assert.deepEqual(route, { kind: 'index', docId, capability: null });
});

test('without an embedding model a large document waits for the install', () => {
  const route = routeExtractedDocument(document('a'.repeat(RAG_THRESHOLD_CHARS + 1)), {
    hasEmbedModel: false,
  });
  assert.deepEqual(route, { kind: 'defer', docId, capability: null });
});

test('a document with no text layer is indexed even without a model, carrying the reason', () => {
  const route = routeExtractedDocument(document(''), { hasEmbedModel: false });

  assert.equal(route.kind, 'index');
  assert.equal(route.docId, docId);
  assert.equal(route.capability?.kind, 'no-text');
  assert.equal(route.capability?.blocking, true);
});

test('a readable document with heavy glyph loss is refused an index too', () => {
  const lost: GlyphLossReport = { shows: GLYPH_LOSS_MIN_SHOWS, emptyShows: 60, ratio: 0.5 };
  const route = routeExtractedDocument(document('a'.repeat(300), lost), { hasEmbedModel: false });

  assert.equal(route.kind, 'index');
  assert.equal(route.capability?.kind, 'glyph-loss');
  assert.equal(route.capability?.blocking, true);
});

test('a non-blocking warning travels with a stuffed document', () => {
  const warned: GlyphLossReport = { shows: GLYPH_LOSS_MIN_SHOWS, emptyShows: 6, ratio: 0.05 };
  const route = routeExtractedDocument(document('a'.repeat(300), warned), { hasEmbedModel: true });

  assert.equal(route.kind, 'stuff');
  assert.equal(route.capability?.kind, 'glyph-loss');
  assert.equal(route.capability?.blocking, false);
});
