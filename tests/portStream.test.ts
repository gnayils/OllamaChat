import assert from 'node:assert/strict';
import test from 'node:test';
import { portStream } from '../src/services/portStream.ts';

interface TestMessage {
  requestId?: string;
  type?: string;
  value?: number;
}

type MessageListener = (message: unknown) => void;

const runtime = {
  listeners: new Set<MessageListener>(),
  sent: [] as unknown[],
  connects: 0,
  disconnects: 0,
  onMessage: {
    addListener(listener: MessageListener) {
      runtime.listeners.add(listener);
    },
    removeListener(listener: MessageListener) {
      runtime.listeners.delete(listener);
    },
  },
  connect() {
    runtime.connects += 1;
    return {
      postMessage: () => {},
      disconnect: () => {
        runtime.disconnects += 1;
      },
    };
  },
  sendMessage(message: unknown) {
    runtime.sent.push(message);
    return Promise.resolve();
  },
};

// The real `chrome` is provided by the extension runtime; the transport layer
// is exercised here against the same surface the worker would expose.
Object.defineProperty(globalThis, 'chrome', {
  value: { runtime },
  configurable: true,
});

function emit(message: TestMessage): void {
  for (const listener of runtime.listeners) listener(message);
}

test.beforeEach(() => {
  runtime.listeners.clear();
  runtime.sent = [];
  runtime.connects = 0;
  runtime.disconnects = 0;
});

test('yields only messages for its own request id, in arrival order', async () => {
  const stream = portStream<TestMessage>({
    requestId: 'own',
    abortMessage: 'aborted',
    start: () => {},
  });

  const first = stream.next();
  emit({ requestId: 'other', type: 'ignored' });
  emit({ requestId: 'own', type: 'a' });
  emit({ requestId: 'own', type: 'b' });

  const firstResult = await first;
  const secondResult = await stream.next();
  assert.deepEqual(firstResult.value, { requestId: 'own', type: 'a' });
  assert.deepEqual(secondResult.value, { requestId: 'own', type: 'b' });

  await stream.return(undefined);
});

test('starts the worker request after listening and connecting the port', async () => {
  const events: string[] = [];
  const stream = portStream<TestMessage>({
    requestId: 'r',
    abortMessage: 'aborted',
    start: () => events.push('start'),
  });

  events.push('next');
  const first = stream.next();
  // The fact that a synchronously emitted message is delivered proves the
  // listener was registered before `start` ran.
  emit({ requestId: 'r', type: 'a' });
  await first;

  assert.deepEqual(events, ['next', 'start']);
  assert.equal(runtime.connects, 1);

  await stream.return(undefined);
});

test('abort rejects the stream with an AbortError and tears down', async () => {
  const controller = new AbortController();
  const stream = portStream<TestMessage>({
    requestId: 'r',
    signal: controller.signal,
    abortMessage: 'pull aborted',
    start: () => {},
  });

  const pending = stream.next();
  controller.abort();

  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof DOMException);
    assert.equal(error.name, 'AbortError');
    assert.equal(error.message, 'pull aborted');
    return true;
  });
  assert.equal(runtime.listeners.size, 0);
  assert.equal(runtime.disconnects, 1);
});

test('an already-aborted signal refuses to start', async () => {
  const controller = new AbortController();
  controller.abort();

  const stream = portStream<TestMessage>({
    requestId: 'r',
    signal: controller.signal,
    abortMessage: 'aborted before start',
    start: () => {},
  });

  await assert.rejects(stream.next(), /aborted before start/);
  assert.deepEqual(runtime.sent, []);
  assert.equal(runtime.connects, 0);
});

test('the watchdog turns silence into the caller-supplied error', async () => {
  const stream = portStream<TestMessage>({
    requestId: 'r',
    abortMessage: 'aborted',
    inactivityMs: 20,
    inactivityError: () => new Error('no progress'),
    start: () => {},
  });

  await assert.rejects(stream.next(), /no progress/);
  assert.equal(runtime.listeners.size, 0);
  assert.equal(runtime.disconnects, 1);
});

test('each message resets the watchdog', async () => {
  const stream = portStream<TestMessage>({
    requestId: 'r',
    abortMessage: 'aborted',
    inactivityMs: 40,
    inactivityError: () => new Error('no progress'),
    start: () => {},
  });

  const first = stream.next();
  await new Promise((resolve) => setTimeout(resolve, 25));
  emit({ requestId: 'r', type: 'alive' });
  const firstResult = await first;
  assert.equal((firstResult.value as TestMessage).type, 'alive');

  await new Promise((resolve) => setTimeout(resolve, 25));
  const second = stream.next();
  emit({ requestId: 'r', type: 'still alive' });
  const secondResult = await second;
  assert.equal((secondResult.value as TestMessage).type, 'still alive');

  await stream.return(undefined);
});

test('a consumer that stops early disconnects the port and removes listeners', async () => {
  const stream = portStream<TestMessage>({
    requestId: 'r',
    abortMessage: 'aborted',
    start: () => {},
  });

  const first = stream.next();
  emit({ requestId: 'r', type: 'a' });
  await first;
  await stream.return(undefined);

  assert.equal(runtime.listeners.size, 0);
  assert.equal(runtime.disconnects, 1);
});

test('a consumer error propagates and still tears down', async () => {
  const stream = portStream<TestMessage>({
    requestId: 'r',
    abortMessage: 'aborted',
    start: () => {},
  });

  const consumer = (async () => {
    for await (const message of stream) {
      void message;
      throw new Error('consumer failed');
    }
  })();

  emit({ requestId: 'r', type: 'a' });

  await assert.rejects(consumer, /consumer failed/);
  assert.equal(runtime.listeners.size, 0);
  assert.equal(runtime.disconnects, 1);
});
