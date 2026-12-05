/**
 * A chat stream belongs to a page port. If that port is already gone when the
 * worker picks the request up, the request must not go on the wire — and it
 * must not be retried.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { handleChatStream } from '../src/background/ollamaService.ts';
import type { ChatRequest } from '../src/types/index.ts';

const chatRequest: ChatRequest = {
  model: 'test-model',
  messages: [{ role: 'user', content: 'hello' }],
};

test('a page that aborted before the attempt sees an aborted request and no retry', async () => {
  const signals: Array<AbortSignal | null | undefined> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    signals.push(init?.signal);
    throw new DOMException('The operation was aborted.', 'AbortError');
  }) as typeof fetch;

  try {
    const page = new AbortController();
    page.abort();

    await handleChatStream(chatRequest, 'http://127.0.0.1:11434', 'req-aborted', page.signal);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(signals.length, 1, 'an aborted turn is not retried');
  assert.equal(signals[0]?.aborted, true, 'the request itself is already aborted');
});
