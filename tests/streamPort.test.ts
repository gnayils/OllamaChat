import assert from 'node:assert/strict';
import test from 'node:test';
import { streamPortName, streamRequestId } from '../src/shared/streamPort.ts';

test('the worker recovers the exact request id the page opened', () => {
  assert.equal(streamRequestId(streamPortName('chat-abc-123')), 'chat-abc-123');
});

test('the port name keeps the prefix the worker looks for', () => {
  assert.equal(streamPortName('pull-1'), 'ollama-stream-pull-1');
});

test('a port owned by something else is not a stream', () => {
  assert.equal(streamRequestId('some-other-port'), null);
});
