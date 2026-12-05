import assert from 'node:assert/strict';
import test from 'node:test';
import { buildComposerSubmission } from '../src/components/composer/submission.ts';
import type { ComposerDraft } from '../src/components/composer/submission.ts';
import type {
  ImageAttachment,
  PdfAttachment,
  TextFileAttachment,
} from '../src/components/composer/types.ts';
import type { TabInfo } from '../src/types/index.ts';

function tab(id: number): TabInfo {
  return { id, title: `Tab ${id}`, url: `https://example.com/${id}` };
}

function image(name: string): ImageAttachment {
  return { id: name, timestamp: 0, type: 'image', name, base64: `data:${name}` };
}

function pdf(overrides: Partial<PdfAttachment> = {}): PdfAttachment {
  return {
    id: 'pdf',
    timestamp: 0,
    type: 'pdf',
    name: 'doc.pdf',
    file: {} as File,
    extracting: false,
    content: 'text',
    pageCount: 3,
    ...overrides,
  };
}

function textFile(overrides: Partial<TextFileAttachment> = {}): TextFileAttachment {
  return {
    id: 'text',
    timestamp: 0,
    type: 'textFile',
    name: 'notes.txt',
    file: {} as File,
    extracting: false,
    content: 'text',
    size: 4,
    ...overrides,
  };
}

function draft(overrides: Partial<ComposerDraft> = {}): ComposerDraft {
  return { text: '', images: [], tabs: [], pdfs: [], textFiles: [], ...overrides };
}

test('an empty or whitespace-only draft produces no submission', () => {
  assert.equal(buildComposerSubmission(draft()), undefined);
  assert.equal(buildComposerSubmission(draft({ text: '   ' })), undefined);
});

test('text and selected tabs become one message with references in selection order', () => {
  const submission = buildComposerSubmission(draft({
    text: '  compare  ',
    tabs: [tab(2), tab(1)],
  }));

  assert.deepEqual(submission, {
    content: 'compare @{2} @{1}',
    images: [],
    pdfs: [],
    textFiles: [],
  });
});

test('an attachment alone is enough to send', () => {
  const submission = buildComposerSubmission(draft({ tabs: [tab(7)] }));

  assert.equal(submission?.content, '@{7}');
});

test('images travel as base64 with no text', () => {
  const submission = buildComposerSubmission(draft({ images: [image('a.png')] }));

  assert.deepEqual(submission, {
    content: '',
    images: ['data:a.png'],
    pdfs: [],
    textFiles: [],
  });
});

test('only complete PDFs reach the payload', () => {
  const submission = buildComposerSubmission(draft({
    pdfs: [
      pdf({ name: 'ok.pdf', content: 'text', pageCount: 2, docId: 'doc-1' }),
      pdf({ name: 'indexed.pdf', content: '', pageCount: 9, docId: 'doc-2' }),
      pdf({ name: 'busy.pdf', extracting: true }),
      pdf({ name: 'broken.pdf', error: 'bad' }),
      pdf({ name: 'short.pdf', content: undefined }),
    ],
  }));

  assert.deepEqual(submission?.pdfs, [
    { name: 'ok.pdf', content: 'text', pageCount: 2, docId: 'doc-1' },
    { name: 'indexed.pdf', content: '', pageCount: 9, docId: 'doc-2' },
  ]);
});

test('only complete text files reach the payload', () => {
  const submission = buildComposerSubmission(draft({
    textFiles: [
      textFile({ name: 'notes.txt', content: 'hello', size: 5 }),
      textFile({ name: 'busy.txt', extracting: true }),
      textFile({ name: 'broken.txt', error: 'bad' }),
      textFile({ name: 'empty.txt', content: undefined }),
    ],
  }));

  assert.deepEqual(submission?.textFiles, [
    { name: 'notes.txt', content: 'hello', size: 5 },
  ]);
});
