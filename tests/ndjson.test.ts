import assert from 'node:assert/strict';
import test from 'node:test';
import { readNdjson } from '../src/api/ndjson.ts';

function streamOf(...parts: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(encoder.encode(part));
        controller.close();
      },
    })
  );
}

async function collect<T>(response: Response): Promise<T[]> {
  const values: T[] = [];
  for await (const value of readNdjson<T>(response)) values.push(value);
  return values;
}

test('reads one value per line', async () => {
  const values = await collect<{ n: number }>(streamOf('{"n":1}\n{"n":2}\n'));
  assert.deepEqual(values, [{ n: 1 }, { n: 2 }]);
});

test('reassembles a value split across chunks', async () => {
  const values = await collect<{ n: number }>(streamOf('{"n":', '1}\n{"n":2', '}\n'));
  assert.deepEqual(values, [{ n: 1 }, { n: 2 }]);
});

test('reads a final line without a trailing newline', async () => {
  const values = await collect<{ done: boolean }>(streamOf('{"done":false}\n{"done":true}'));
  assert.deepEqual(values, [{ done: false }, { done: true }]);
});

test('skips an unparseable line and reports it', async () => {
  const failures: string[] = [];
  const response = streamOf('{"n":1}\nnot json\n{"n":2}\n');

  const values: Array<{ n: number }> = [];
  for await (const value of readNdjson<{ n: number }>(response, {
    onParseError: (line) => failures.push(line),
  })) {
    values.push(value);
  }

  assert.deepEqual(values, [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(failures, ['not json']);
});

test('rejects a response without a body', async () => {
  await assert.rejects(collect(new Response(null)), /No response body/);
});
