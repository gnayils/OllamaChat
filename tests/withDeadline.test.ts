import assert from 'node:assert/strict';
import test from 'node:test';
import { withDeadline } from '../src/api/utils.ts';

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const fail = () => reject(new Error('aborted'));
    if (signal.aborted) {
      fail();
      return;
    }
    signal.addEventListener('abort', fail, { once: true });
  });
}

test('work runs with a live signal and its value is returned', async () => {
  const result = await withDeadline(50, async (signal) => {
    assert.equal(signal.aborted, false);
    return 'ok';
  });

  assert.equal(result, 'ok');
});

test('the deadline aborts the work', async () => {
  await assert.rejects(withDeadline(5, waitForAbort), /aborted/);
});

test("a caller's abort reaches the work", async () => {
  const caller = new AbortController();
  const pending = withDeadline(10_000, waitForAbort, caller.signal);

  caller.abort();

  await assert.rejects(pending, /aborted/);
});

test('a caller that aborted before the call is seen as aborted by the work', async () => {
  const caller = new AbortController();
  caller.abort();

  await assert.rejects(
    withDeadline(10_000, async (signal) => {
      assert.equal(signal.aborted, true);
      throw new Error('aborted');
    }, caller.signal),
    /aborted/
  );
});
