import assert from 'node:assert/strict';
import test from 'node:test';
import { hasTabReferences, processTabReferences } from '../src/utils/tabContext.ts';

const tabs = [
  { id: 1, title: 'Docs', url: 'https://example.com/docs' },
  { id: 2, title: 'News', url: 'https://example.com/news' },
];

test('hasTabReferences recognises the @{id} form only', () => {
  assert.equal(hasTabReferences('summarise @{1}'), true);
  assert.equal(hasTabReferences('what is @{not-a-number}?'), false);
  assert.equal(hasTabReferences('no references here'), false);
});

test('hasTabReferences keeps no regex state between calls', () => {
  assert.equal(hasTabReferences('@{1}'), true);
  assert.equal(hasTabReferences('@{1}'), true);
});

test('resolves references against the open tabs and strips them from the text', () => {
  const result = processTabReferences('compare @{1} with @{2}', tabs);

  assert.equal(result.cleanedContent, 'compare  with');
  assert.deepEqual(result.referencedTabs, [
    { id: 1, title: 'Docs', url: 'https://example.com/docs' },
    { id: 2, title: 'News', url: 'https://example.com/news' },
  ]);
});

test('drops references to tabs that are no longer open, and de-duplicates ids', () => {
  const result = processTabReferences('@{1} @{1} @{99}', tabs);

  assert.deepEqual(result.referencedTabs.map((tab) => tab.id), [1]);
});
