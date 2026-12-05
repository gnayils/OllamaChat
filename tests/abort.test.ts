import assert from 'node:assert/strict';
import test from 'node:test';
import { linkAbort } from '../src/utils/abort.ts';

test("a caller's abort reaches the linked controller", () => {
  const caller = new AbortController();
  const controller = new AbortController();

  linkAbort(controller, caller.signal);
  caller.abort();

  assert.equal(controller.signal.aborted, true);
});

test('a caller that aborted before linking is honoured immediately', () => {
  const caller = new AbortController();
  caller.abort();
  const controller = new AbortController();

  linkAbort(controller, caller.signal);

  assert.equal(controller.signal.aborted, true);
});

test('disposing stops the link', () => {
  const caller = new AbortController();
  const controller = new AbortController();

  const unlink = linkAbort(controller, caller.signal);
  unlink();
  caller.abort();

  assert.equal(controller.signal.aborted, false);
});

test('no caller signal means nothing to clean up', () => {
  const controller = new AbortController();
  assert.doesNotThrow(() => linkAbort(controller)());
  assert.equal(controller.signal.aborted, false);
});
