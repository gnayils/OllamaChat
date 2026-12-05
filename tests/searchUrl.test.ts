import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeResultUrl } from '../src/utils/searchUrl.ts';

test('plain and protocol-relative hrefs become absolute http(s) URLs', () => {
  assert.equal(normalizeResultUrl('https://example.com/page', 'bing'), 'https://example.com/page');
  assert.equal(normalizeResultUrl('http://example.com/page', 'duckduckgo'), 'http://example.com/page');
  assert.equal(normalizeResultUrl('//example.com/page', 'duckduckgo'), 'https://example.com/page');
});

test('a scheme-less display URL is treated as https', () => {
  assert.equal(normalizeResultUrl('example.com/display', 'duckduckgo'), 'https://example.com/display');
  assert.equal(normalizeResultUrl('www.example.com/display', 'bing'), 'https://www.example.com/display');
});

test('duckduckgo redirect wrappers are unwrapped', () => {
  assert.equal(
    normalizeResultUrl('https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Ftarget&rut=abc', 'duckduckgo'),
    'https://example.com/target'
  );
  assert.equal(
    normalizeResultUrl('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Frelative', 'duckduckgo'),
    'https://example.com/relative'
  );
});

test('bing ck/a redirect wrappers are unwrapped', () => {
  assert.equal(
    normalizeResultUrl(
      'https://www.bing.com/ck/a?!&&p=abc&u=a1aHR0cHM6Ly9leGFtcGxlLmNvbS9jay10YXJnZXQ_cT0x&ntb=1',
      'bing'
    ),
    'https://example.com/ck-target?q=1'
  );
  assert.equal(
    normalizeResultUrl('https://www.bing.com/ck/a?u=https%3A%2F%2Fexample.com%2Fdirect', 'bing'),
    'https://example.com/direct'
  );
});

test('non-http(s) schemes and embedded credentials are rejected', () => {
  assert.equal(normalizeResultUrl('javascript:void(0)', 'bing'), null);
  assert.equal(normalizeResultUrl('mailto:hi@example.com', 'duckduckgo'), null);
  assert.equal(normalizeResultUrl('data:text/html,hi', 'bing'), null);
  assert.equal(normalizeResultUrl('https://user:pass@example.com/', 'bing'), null);
  assert.equal(normalizeResultUrl('', 'bing'), null);
});

test('search-engine internal links are rejected', () => {
  assert.equal(normalizeResultUrl('https://duckduckgo.com/about', 'duckduckgo'), null);
  assert.equal(normalizeResultUrl('https://www.bing.com/search?q=ollama', 'bing'), null);
  // A malformed payload leaves the bing wrapper URL itself, which is internal.
  assert.equal(normalizeResultUrl('https://www.bing.com/ck/a?u=a1not-base64-%%%', 'bing'), null);
});

test('fragments are dropped so duplicates collapse to one URL', () => {
  const first = normalizeResultUrl('https://example.com/article#section-1', 'bing');
  const second = normalizeResultUrl('//example.com/article#section-2', 'duckduckgo');

  assert.equal(first, 'https://example.com/article');
  assert.equal(second, first);
});
