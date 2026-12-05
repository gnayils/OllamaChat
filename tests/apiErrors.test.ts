import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, safeFetch, toApiError } from '../src/api/utils.ts';

function failedResponse(body: string, status = 500, statusText = 'Internal Server Error'): Response {
  return new Response(body, { status, statusText });
}

test("a failed response keeps Ollama's JSON error text", async () => {
  const error = await toApiError(
    failedResponse('{"error":"model \'llama3.2\' not found"}', 404, 'Not Found'),
    'Failed to fetch models'
  );

  assert.equal(error.message, "Failed to fetch models: model 'llama3.2' not found");
  assert.equal(error.statusCode, 404);
  assert.equal(error.bodyText, '{"error":"model \'llama3.2\' not found"}');
});

test('a short non-JSON body is used as the detail', async () => {
  const error = await toApiError(failedResponse('  Bad Gateway  ', 502, 'Bad Gateway'), 'Request failed');

  assert.equal(error.message, 'Request failed: Bad Gateway');
});

test('an empty body falls back to the status line', async () => {
  const error = await toApiError(failedResponse(''), 'Request failed');

  assert.equal(error.message, 'Request failed: HTTP 500 Internal Server Error');
});

test('an oversized body is discarded in favour of the status line', async () => {
  const error = await toApiError(failedResponse('x'.repeat(501)), 'Request failed');

  assert.equal(error.message, 'Request failed: HTTP 500 Internal Server Error');
  assert.equal(error.bodyText?.length, 501, 'the raw body is still kept on the error');
});

test('an unreadable body still yields the status line', async () => {
  const response = {
    ok: false,
    status: 500,
    statusText: 'Internal Server Error',
    text: async () => {
      throw new Error('body already used');
    },
  } as unknown as Response;

  const error = await toApiError(response, 'Request failed');

  assert.equal(error.message, 'Request failed: HTTP 500 Internal Server Error');
  assert.equal(error.bodyText, '');
});

test('safeFetch rejects a non-2xx response with the described ApiError', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => failedResponse('{"error":"pull access denied"}')) as typeof fetch;

  try {
    await assert.rejects(
      safeFetch('http://127.0.0.1:11434/api/tags', { method: 'GET' }, 'Failed to fetch models'),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.message, 'Failed to fetch models: pull access denied');
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('safeFetch returns a successful response untouched', async () => {
  const originalFetch = globalThis.fetch;
  const response = new Response('{"models":[]}', { status: 200 });
  globalThis.fetch = (async () => response) as typeof fetch;

  try {
    assert.equal(await safeFetch('http://127.0.0.1:11434/api/tags', undefined, 'Failed to fetch models'), response);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('safeFetch lets a network failure reach the caller unchanged', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  try {
    await assert.rejects(
      safeFetch('http://127.0.0.1:11434/api/tags', undefined, 'Failed to fetch models'),
      (error: unknown) => {
        assert.ok(error instanceof TypeError);
        assert.equal(error.message, 'Failed to fetch');
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
