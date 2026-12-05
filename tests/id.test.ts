import assert from 'node:assert/strict';
import test from 'node:test';
import { createId } from '../src/utils/id.ts';

test('keeps the caller prefix so ids stay readable in keys and logs', () => {
  assert.match(createId('assistant'), /^assistant-[0-9a-f-]{36}$/);
});

test('ids minted in one burst never collide', () => {
  // The user and assistant messages of one turn used to be minted in the same
  // millisecond, with the assistant id offset by +1 to dodge the collision.
  const ids = new Set(Array.from({ length: 1000 }, () => createId('user')));
  assert.equal(ids.size, 1000);
});
