import assert from 'node:assert/strict';
import test from 'node:test';
import { errorMessage, isAbortError, toError } from '../src/utils/errors.ts';

test('an Error is shown with its own message', () => {
  assert.equal(errorMessage(new Error('model not found')), 'model not found');
});

test('an empty Error message is preserved instead of replaced', () => {
  assert.equal(errorMessage(new Error(''), 'fallback'), '');
});

test('a non-Error is stringified, or replaced by the caller fallback', () => {
  assert.equal(errorMessage('plain string'), 'plain string');
  assert.equal(errorMessage('plain string', 'fallback'), 'fallback');
  assert.equal(errorMessage(undefined, 'fallback'), 'fallback');
});

test('an abort is recognised whatever its constructor', () => {
  const abort = new Error('cancelled');
  abort.name = 'AbortError';

  assert.equal(isAbortError(abort), true);
  assert.equal(isAbortError(new DOMException('cancelled', 'AbortError')), true);
  assert.equal(isAbortError(new Error('cancelled')), false);
  assert.equal(isAbortError('AbortError'), false);
  assert.equal(isAbortError(null), false);
  assert.equal(isAbortError(undefined), false);
});

test('toError keeps an Error and wraps anything else', () => {
  const original = new Error('boom');

  assert.equal(toError(original), original);
  assert.equal(toError('boom').message, 'boom');
  assert.equal(toError(42).message, '42');
});
