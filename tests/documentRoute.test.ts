import assert from 'node:assert/strict';
import test from 'node:test';
import { routeExtractedDocument } from '../src/services/rag/documentRoute.ts';
import { CJK_CONTEXT_WEIGHT, RAG_THRESHOLD_CHARS } from '../src/constants/rag.ts';
import { makeDocId } from '../src/utils/rag/chunker.ts';
import { emptyCensus } from '../src/utils/rag/scriptCensus.ts';
import type { DocumentCapability } from '../src/types/index.ts';

const file = { name: 'book.pdf', size: 2048, lastModified: 42 };
const docId = makeDocId(file);

function document(text: string) {
  return { file, pages: [{ page: 1, text, census: emptyCensus() }] };
}

const blocking: DocumentCapability = {
  kind: 'no-text',
  blocking: true,
  message: 'no usable text layer',
};

const warning: DocumentCapability = {
  kind: 'glyph-loss',
  blocking: false,
  message: 'partially readable',
};

test('a small document stays in the prompt', () => {
  assert.deepEqual(
    routeExtractedDocument(document('short text'), null, { hasEmbedModel: true }),
    { kind: 'stuff' }
  );
});

test('the ceiling is exclusive and weighted, so CJK crosses it sooner', () => {
  const atCeiling = 'a'.repeat(RAG_THRESHOLD_CHARS);
  assert.equal(routeExtractedDocument(document(atCeiling), null, { hasEmbedModel: true }).kind, 'stuff');

  const cjkAtCeilingShare = Math.ceil(RAG_THRESHOLD_CHARS / CJK_CONTEXT_WEIGHT);
  const route = routeExtractedDocument(document('中'.repeat(cjkAtCeilingShare + 1)), null, {
    hasEmbedModel: true,
  });
  assert.deepEqual(route, { kind: 'index', docId });
});

test('a large document is indexed when an embedding model exists', () => {
  const route = routeExtractedDocument(document('a'.repeat(RAG_THRESHOLD_CHARS + 1)), null, {
    hasEmbedModel: true,
  });
  assert.deepEqual(route, { kind: 'index', docId });
});

test('without an embedding model a large document waits for the install', () => {
  const route = routeExtractedDocument(document('a'.repeat(RAG_THRESHOLD_CHARS + 1)), null, {
    hasEmbedModel: false,
  });
  assert.deepEqual(route, { kind: 'defer', docId });
});

test('an unreadable document is indexed even without a model, because nothing needs embedding', () => {
  const route = routeExtractedDocument(document('short text'), blocking, { hasEmbedModel: false });
  assert.deepEqual(route, { kind: 'index', docId });
});

test('a non-blocking warning does not force the index', () => {
  assert.deepEqual(
    routeExtractedDocument(document('short text'), warning, { hasEmbedModel: true }),
    { kind: 'stuff' }
  );
});
