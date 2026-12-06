import assert from 'node:assert/strict';
import test from 'node:test';
import { chatStream } from '../src/services/ollama.ts';
import type { ChatResponse } from '../src/types/index.ts';

interface StartMessage {
  type: string;
  requestId: string;
}

type MessageListener = (message: unknown) => void;

const runtime = {
  listeners: new Set<MessageListener>(),
  sent: [] as StartMessage[],
  onMessage: {
    addListener(listener: MessageListener) {
      runtime.listeners.add(listener);
    },
    removeListener(listener: MessageListener) {
      runtime.listeners.delete(listener);
    },
  },
  connect() {
    return {
      postMessage: () => {},
      disconnect: () => {},
    };
  },
  sendMessage(message: StartMessage) {
    runtime.sent.push(message);
    return Promise.resolve();
  },
};

Object.defineProperty(globalThis, 'chrome', {
  value: { runtime },
  configurable: true,
});

function emit(message: unknown): void {
  for (const listener of runtime.listeners) listener(message);
}

function terminalResponse(toolCalls = false): ChatResponse {
  return {
    model: 'test-model',
    created_at: '2026-01-01T00:00:00Z',
    message: {
      role: 'assistant',
      content: '',
      tool_calls: toolCalls
        ? [{
            id: 'call-1',
            function: {
              name: 'web_search',
              arguments: { query: 'weather in Beijing now' },
            },
          }]
        : undefined,
    },
    done: true,
  };
}

test.beforeEach(() => {
  runtime.listeners.clear();
  runtime.sent = [];
});

test('yields a terminal chunk when it carries the model tool call', async () => {
  const stream = chatStream({
    model: 'test-model',
    messages: [{ role: 'user', content: 'weather?' }],
  });

  const pending = stream.next();
  const request = runtime.sent[0];
  assert.ok(request);

  const response = terminalResponse(true);
  emit({
    type: 'OLLAMA_STREAM_CHUNK',
    requestId: request.requestId,
    response,
  });

  const result = await pending;
  assert.deepEqual(result.value, response);
  await stream.return(undefined);
});

test('filters a terminal chunk that only carries completion metadata', async () => {
  const stream = chatStream({
    model: 'test-model',
    messages: [{ role: 'user', content: 'hello' }],
  });

  const pending = stream.next();
  const request = runtime.sent[0];
  assert.ok(request);

  emit({
    type: 'OLLAMA_STREAM_CHUNK',
    requestId: request.requestId,
    response: terminalResponse(),
  });

  assert.deepEqual(await pending, { value: undefined, done: true });
});
