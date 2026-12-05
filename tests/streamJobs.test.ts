import assert from 'node:assert/strict';
import test from 'node:test';
import { StreamJobs } from '../src/background/streamJobs.ts';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test('start acknowledges at once and hands the job a live signal', async () => {
  const jobs = new StreamJobs();
  let captured: AbortSignal | undefined;

  const ack = jobs.start('r1', async (signal) => {
    captured = signal;
  }, async () => {
    throw new Error('a successful job must not report a failure');
  });

  assert.deepEqual(ack, { started: true });
  await tick();
  assert.equal(captured?.aborted, false);
});

test('cancel aborts a running job', async () => {
  const jobs = new StreamJobs();
  let captured: AbortSignal | undefined;
  let release!: () => void;

  jobs.start('r1', (signal) => {
    captured = signal;
    return new Promise<void>((resolve) => {
      release = resolve;
    });
  }, async () => {});

  await tick();
  jobs.cancel('r1');

  assert.equal(captured?.aborted, true);
  release();
  await tick();
});

test('a finished job is released, so a later cancel cannot abort it', async () => {
  const jobs = new StreamJobs();
  let captured!: AbortSignal;

  jobs.start('r1', async (signal) => {
    captured = signal;
  }, async () => {});
  await tick();

  jobs.cancel('r1');

  assert.equal(captured.aborted, false);
});

test('a rejected job is reported once and released', async () => {
  const jobs = new StreamJobs();
  const reported: unknown[] = [];

  jobs.start('r1', async () => {
    throw new Error('boom');
  }, async (error) => {
    reported.push(error);
  });
  await tick();

  assert.equal(reported.length, 1);
  assert.equal((reported[0] as Error).message, 'boom');
});

test('a synchronous throw is reported through the same path', async () => {
  const jobs = new StreamJobs();
  const reported: unknown[] = [];

  jobs.start('r1', () => {
    throw new Error('sync boom');
  }, async (error) => {
    reported.push(error);
  });
  await tick();

  assert.equal((reported[0] as Error).message, 'sync boom');
});

test('jobs are independent: cancelling one leaves the other live', async () => {
  const jobs = new StreamJobs();
  const signals = new Map<string, AbortSignal>();
  const releases: (() => void)[] = [];

  for (const id of ['a', 'b']) {
    jobs.start(id, (signal) => {
      signals.set(id, signal);
      return new Promise<void>((resolve) => {
        releases.push(resolve);
      });
    }, async () => {});
  }

  await tick();
  jobs.cancel('a');

  assert.equal(signals.get('a')?.aborted, true);
  assert.equal(signals.get('b')?.aborted, false);
  releases.forEach((release) => release());
  await tick();
});
