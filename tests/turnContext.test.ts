import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareTurnContext } from '../src/services/turnContext.ts';
import type { TurnContextInput } from '../src/services/turnContext.ts';
import type { AttachmentProcessingResult } from '../src/services/contextProcessor.ts';
import type {
  Message,
  PdfAttachmentPayload,
  RetrievalOutcome,
  RetrievalResult,
} from '../src/types/index.ts';
import type { RetrieveRequest } from '../src/services/rag/retrieve.ts';

const pdf: PdfAttachmentPayload = { name: 'book.pdf', content: '', pageCount: 40, docId: 'doc-1' };

function message(role: Message['role'], content: string): Message {
  return { id: `${role}-1`, role, content, timestamp: new Date('2026-01-01T00:00:00Z') };
}

function context(overrides: Partial<AttachmentProcessingResult> = {}): AttachmentProcessingResult {
  return {
    processedContent: '',
    systemMessages: [],
    referencedTabs: [],
    referencedPdfs: [],
    referencedTextFiles: [],
    ...overrides,
  };
}

function input(overrides: Partial<TurnContextInput> = {}): TurnContextInput {
  return {
    content: '',
    previousMessages: [],
    signal: new AbortController().signal,
    ...overrides,
  };
}

const chunk: RetrievalResult = {
  docId: 'doc-1',
  chunkId: 'chunk-1',
  page: 3,
  pageMarker: '--- Page 3 ---',
  text: 'the passage that matched',
  score: 0.82,
  parentId: 'parent-1',
  sectionPath: 'Intro',
};

function retrieving(outcome: RetrievalOutcome) {
  const requests: RetrieveRequest[] = [];
  return {
    requests,
    retrieve: async (request: RetrieveRequest) => {
      requests.push(request);
      return outcome;
    },
  };
}

test('persists attachment context before the user message and sends both to the model', async () => {
  const { retrieve, requests } = retrieving({ ok: false, reason: 'no-index', message: 'none' });

  const result = await prepareTurnContext(input({
    content: 'question',
    images: ['data:image/png;base64,xx'],
    previousMessages: [message('user', 'earlier'), message('assistant', 'answer')],
  }), {
    processContext: async () => context({
      processedContent: 'question',
      systemMessages: [
        { source: 'text-file', content: 'file context' },
        { source: 'pdf', content: 'per-turn notice', ephemeral: true },
      ],
    }),
    retrieve,
  });

  assert.equal(result.cancelled, false);
  if (result.cancelled) return;

  assert.deepEqual(result.persistedMessages.map((msg) => msg.content), ['file context', 'question']);
  assert.deepEqual(
    result.conversationHistory.map((msg) => msg.content),
    ['earlier', 'answer', 'file context', 'per-turn notice', 'question']
  );
  assert.deepEqual(result.conversationHistory[4].images, ['data:image/png;base64,xx']);
  assert.equal(requests.length, 0, 'no indexed document and no embed model: no retrieval');
});

test('sends retrieved excerpts to the model without persisting them', async () => {
  const { retrieve, requests } = retrieving({
    ok: true,
    chunks: [chunk],
    bestScore: 0.82,
    usedChars: 100,
    mode: 'query',
    documentCount: 1,
  });

  const result = await prepareTurnContext(input({
    content: 'what is x?',
    pdfs: [pdf],
    embedModel: 'nomic-embed-text',
  }), {
    processContext: async () => context({
      processedContent: 'what is x?',
      systemMessages: [{ source: 'pdf', content: 'document notice', ephemeral: true }],
      referencedPdfs: [{ name: 'book.pdf', pageCount: 40, content: '', indexed: true }],
    }),
    retrieve,
  });

  assert.equal(result.cancelled, false);
  if (result.cancelled) return;

  assert.deepEqual(result.persistedMessages.map((msg) => msg.role), ['user']);
  assert.deepEqual(result.persistedMessages[0].retrievedContext, [{
    docId: 'doc-1',
    docName: 'doc-1',
    chunkId: 'chunk-1',
    page: 3,
    score: 0.82,
  }]);

  const excerptMessage = result.conversationHistory[1];
  assert.equal(excerptMessage.role, 'system');
  assert.match(excerptMessage.content, /^\[Retrieved Context\]/);
  assert.match(excerptMessage.content, /the passage that matched/);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].docIds, ['doc-1']);
  assert.equal(requests[0].query, 'what is x?');
});

test('falls back to the previous user turn when the draft carries no question', async () => {
  const { retrieve, requests } = retrieving({
    ok: true,
    chunks: [],
    bestScore: 0,
    usedChars: 0,
    mode: 'overview',
    documentCount: 1,
  });

  const result = await prepareTurnContext(input({
    previousMessages: [message('user', 'the earlier question'), message('assistant', 'reply')],
    pdfs: [pdf],
    embedModel: 'nomic-embed-text',
  }), {
    processContext: async () => context({ referencedPdfs: [{ name: 'book.pdf', pageCount: 40, content: '' }] }),
    retrieve,
  });

  assert.equal(result.cancelled, false);
  assert.equal(requests[0].query, 'the earlier question');
  if (result.cancelled) return;
  assert.equal(result.persistedMessages[0].content, '');
});

test('uses the processed content as the query once tab references are stripped', async () => {
  const { retrieve, requests } = retrieving({
    ok: false,
    reason: 'no-index',
    message: 'none',
  });

  await prepareTurnContext(input({
    content: '@{1} summarise this',
    pdfs: [pdf],
    embedModel: 'nomic-embed-text',
  }), {
    processContext: async () => context({
      processedContent: 'summarise this',
      systemMessages: [{ source: 'tab', content: 'tab context' }],
    }),
    retrieve,
  });

  assert.equal(requests[0].query, 'summarise this');
});

test('skips retrieval without an embedding model', async () => {
  const { retrieve, requests } = retrieving({
    ok: true,
    chunks: [chunk],
    bestScore: 0.82,
    usedChars: 100,
    mode: 'query',
    documentCount: 1,
  });

  const result = await prepareTurnContext(input({ content: 'hello', pdfs: [pdf] }), {
    processContext: async () => context({ processedContent: 'hello' }),
    retrieve,
  });

  assert.equal(requests.length, 0);
  assert.equal(result.cancelled, false);
  if (result.cancelled) return;
  assert.equal(result.persistedMessages[0].retrievedContext, undefined);
  assert.equal(result.conversationHistory.length, 1);
});

test('a failed retrieval still prepares the turn without excerpts', async () => {
  const { retrieve } = retrieving({ ok: false, reason: 'embed-failed', message: 'model missing' });

  const result = await prepareTurnContext(input({
    content: 'hello',
    pdfs: [pdf],
    embedModel: 'nomic-embed-text',
  }), {
    processContext: async () => context({ processedContent: 'hello' }),
    retrieve,
  });

  assert.equal(result.cancelled, false);
  if (result.cancelled) return;
  assert.equal(result.persistedMessages[0].retrievedContext, undefined);
  assert.deepEqual(result.conversationHistory.map((msg) => msg.content), ['hello']);
});

test('a signal that is already aborted does no work', async () => {
  const controller = new AbortController();
  controller.abort();
  let processed = false;

  const result = await prepareTurnContext(input({ signal: controller.signal }), {
    processContext: async () => {
      processed = true;
      return context();
    },
    retrieve: async () => {
      throw new Error('retrieval must not run');
    },
  });

  assert.deepEqual(result, { cancelled: true });
  assert.equal(processed, false);
});

test('an abort during retrieval cancels the turn', async () => {
  const controller = new AbortController();

  const result = await prepareTurnContext(input({
    content: 'hello',
    pdfs: [pdf],
    embedModel: 'nomic-embed-text',
    signal: controller.signal,
  }), {
    processContext: async () => context({ processedContent: 'hello' }),
    retrieve: async () => {
      controller.abort();
      return { ok: false, reason: 'no-index', message: 'none' };
    },
  });

  assert.deepEqual(result, { cancelled: true });
});
