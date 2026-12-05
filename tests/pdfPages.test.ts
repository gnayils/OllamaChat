import assert from 'node:assert/strict';
import test from 'node:test';
import { readPdfPages } from '../src/utils/rag/pdfPages.ts';
import type { PdfDocumentLike, PdfPageLike } from '../src/utils/rag/pdfPages.ts';

const OPS = {
  showText: 1,
  showSpacedText: 2,
  nextLineShowText: 3,
  nextLineSetSpacingShowText: 4,
};

interface FakePageOptions {
  items: { str?: string }[];
  showArgs?: unknown[];
  operatorListThrows?: boolean;
  onCleanup?: () => void;
}

function fakePage(options: FakePageOptions): PdfPageLike {
  return {
    getTextContent: async () => ({ items: options.items }),
    getOperatorList: async () => {
      if (options.operatorListThrows) throw new Error('operator list unavailable');
      return { fnArray: (options.showArgs ?? []).map(() => OPS.showText), argsArray: options.showArgs ?? [] };
    },
    cleanup: options.onCleanup,
  };
}

function fakeDocument(pages: PdfPageLike[]): PdfDocumentLike {
  return {
    numPages: pages.length,
    getPage: async (pageNumber) => pages[pageNumber - 1],
  };
}

test('pages keep their 1-based numbers, text and census; empty pages are counted and skipped', async () => {
  const result = await readPdfPages(
    fakeDocument([fakePage({ items: [{ str: 'Hello' }, { str: 'world' }] }), fakePage({ items: [] })]),
    'doc.pdf',
    OPS
  );

  assert.equal(result.fileName, 'doc.pdf');
  assert.equal(result.pageCount, 2);
  assert.deepEqual(
    result.pages.map((page) => [page.page, page.text]),
    [[1, 'Hello world']]
  );
  assert.equal(result.totalChars, 'Hello world'.length);
  assert.equal(result.emptyPageCount, 1);
  assert.deepEqual(result.pages[0].census, {
    cjk: 0,
    kana: 0,
    hangul: 0,
    latin: 10,
    digits: 0,
    symbols: 0,
    whitespace: 1,
  });
});

test('glyph loss accumulates across pages and reports the ratio', async () => {
  const result = await readPdfPages(
    fakeDocument([
      fakePage({ items: [{ str: 'a' }], showArgs: [['abc']] }),
      fakePage({ items: [{ str: 'b' }], showArgs: [['']] }),
    ]),
    'doc.pdf',
    OPS
  );

  assert.deepEqual(result.glyphLoss, { shows: 2, emptyShows: 1, ratio: 0.5 });
});

test('a failing operator list does not cost the page its text', async () => {
  const result = await readPdfPages(
    fakeDocument([fakePage({ items: [{ str: 'kept' }], operatorListThrows: true })]),
    'doc.pdf',
    OPS
  );

  assert.equal(result.pages[0].text, 'kept');
  assert.equal(result.glyphLoss.shows, 0);
});

test('the probe is skipped when the operator map has no show codes', async () => {
  let operatorListReads = 0;
  const page: PdfPageLike = {
    getTextContent: async () => ({ items: [{ str: 'a' }] }),
    getOperatorList: async () => {
      operatorListReads++;
      return { fnArray: [], argsArray: [] };
    },
  };

  await readPdfPages(fakeDocument([page]), 'doc.pdf', {});
  assert.equal(operatorListReads, 0);
});

test('every page is released after it is read', async () => {
  let cleanups = 0;
  await readPdfPages(
    fakeDocument([
      fakePage({ items: [{ str: 'a' }], onCleanup: () => cleanups++ }),
      fakePage({ items: [], onCleanup: () => cleanups++ }),
    ]),
    'doc.pdf',
    OPS
  );

  assert.equal(cleanups, 2);
});
