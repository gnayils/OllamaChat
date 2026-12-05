import assert from 'node:assert/strict';
import test from 'node:test';
import { AsyncQueue } from '../src/utils/asyncQueue.ts';

test('delivers values in push order', async () => {
  const queue = new AsyncQueue<number>();
  queue.push(1);
  queue.push(2);
  queue.close();

  const seen: number[] = [];
  for await (const value of queue) seen.push(value);

  assert.deepEqual(seen, [1, 2]);
});

test('a waiting consumer wakes on push', async () => {
  const queue = new AsyncQueue<string>();
  const first = queue.next();

  queue.push('chunk');
  assert.deepEqual(await first, { value: 'chunk', done: false });
});

test('close resolves a waiting consumer with done', async () => {
  const queue = new AsyncQueue<string>();
  const first = queue.next();

  queue.close();
  assert.deepEqual(await first, { value: undefined, done: true });
});

test('fail rejects a waiting consumer', async () => {
  const queue = new AsyncQueue<string>();
  const first = queue.next();
  const failure = new Error('stream failed');

  queue.fail(failure);
  await assert.rejects(first, failure);
});

test('values queued before a failure are still delivered', async () => {
  const queue = new AsyncQueue<number>();
  queue.push(1);
  queue.fail(new Error('too late'));

  const seen: number[] = [];
  await assert.rejects(async () => {
    for await (const value of queue) seen.push(value);
  }, /too late/);

  assert.deepEqual(seen, [1]);
});

test('push after close is ignored', async () => {
  const queue = new AsyncQueue<number>();
  queue.close();
  queue.push(1);

  const seen: number[] = [];
  for await (const value of queue) seen.push(value);

  assert.deepEqual(seen, []);
});
