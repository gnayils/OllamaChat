import assert from 'node:assert/strict';
import test from 'node:test';
import { pageBudgetChars, trimPagesToBudget } from '../src/utils/pageBudget.ts';
import { contextWeight } from '../src/utils/rag/cjk.ts';
import {
  PAGE_READ_ASSUMED_CONTEXT,
  PAGE_READ_CONTEXT_FRACTION,
  PAGE_READ_MAX_WEIGHTED_CHARS,
  PAGE_READ_MIN_PER_PAGE,
  PAGE_READ_MIN_WEIGHTED_CHARS,
} from '../src/constants/pageReader.ts';
import type { PageReadPage } from '../src/types/index.ts';

function page(url: string, text: string, extra: Partial<PageReadPage> = {}): PageReadPage {
  return { url, text, chars: text.length, ...extra };
}

test('the budget is a clamped share of the context window', () => {
  const assumed = Math.round(PAGE_READ_ASSUMED_CONTEXT * PAGE_READ_CONTEXT_FRACTION * 4);
  assert.equal(pageBudgetChars(), assumed);
  assert.equal(pageBudgetChars(0), assumed);
  assert.equal(pageBudgetChars(-10), assumed);
  assert.equal(pageBudgetChars(100), PAGE_READ_MIN_WEIGHTED_CHARS);
  assert.equal(pageBudgetChars(10_000), PAGE_READ_MAX_WEIGHTED_CHARS);
  assert.equal(pageBudgetChars(1_000_000), PAGE_READ_MAX_WEIGHTED_CHARS);
});

test('a fair share keeps a long first page from starving the rest', () => {
  const { pages, usedChars } = trimPagesToBudget(
    [page('a', 'a'.repeat(1_000)), page('b', 'b'.repeat(1_000))],
    1_000
  );

  assert.deepEqual(pages.map((item) => item.text?.length), [500, 500]);
  assert.deepEqual(pages.map((item) => item.truncated), [true, true]);
  assert.deepEqual(pages.map((item) => item.chars), [500, 500]);
  assert.equal(usedChars, 1_000);
});

test('CJK characters cost their context weight, not one character', () => {
  const text = '\u6c49'.repeat(200);

  const { pages, usedChars } = trimPagesToBudget([page('cjk', text)], 400);

  assert.equal(pages[0].text, text.slice(0, 100));
  assert.equal(usedChars, 400);
  assert.equal(contextWeight(pages[0].text ?? ''), 400);
  assert.equal(pages[0].truncated, true);
});

test('the per-page floor wins over an exhausted budget', () => {
  const { pages } = trimPagesToBudget([page('a', 'a'.repeat(1_000))], 200);

  assert.equal(pages[0].text?.length, PAGE_READ_MIN_PER_PAGE);
});

test('pages without text keep their error and consume no budget', () => {
  const failed: PageReadPage = { url: 'a', error: 'timeout' };

  const { pages, usedChars } = trimPagesToBudget([failed, page('b', 'b'.repeat(1_000))], 600);

  assert.deepEqual(pages[0], failed);
  assert.equal(pages[1].text?.length, 600);
  assert.equal(usedChars, 600);
});

test('an already truncated page stays marked after trimming', () => {
  const { pages } = trimPagesToBudget([page('a', 'short', { truncated: true })], 1_000);

  assert.equal(pages[0].truncated, true);
  assert.equal(pages[0].text, 'short');
  assert.equal(pages[0].chars, 5);
});
