import assert from 'node:assert/strict';
import test from 'node:test';
import { SEARCH_CONFIG } from '../src/constants/search.ts';
import { webSearchToolDefinition } from '../src/services/webSearch.ts';
import { clampResultCount } from '../src/utils/search.ts';

const { MIN_RESULTS, MAX_RESULTS, DEFAULT_MAX_RESULTS } = SEARCH_CONFIG;

test('the result count defaults when the model omits it', () => {
  assert.equal(clampResultCount(undefined), DEFAULT_MAX_RESULTS);
  assert.equal(clampResultCount(Number.NaN), DEFAULT_MAX_RESULTS);
});

test('the result count is clamped to the promised range', () => {
  assert.equal(clampResultCount(0), MIN_RESULTS);
  assert.equal(clampResultCount(-3), MIN_RESULTS);
  assert.equal(clampResultCount(MAX_RESULTS + 1), MAX_RESULTS);
  assert.equal(clampResultCount(50), MAX_RESULTS);
});

test('in-range counts pass through, fractions round', () => {
  assert.equal(clampResultCount(3), 3);
  assert.equal(clampResultCount(3.4), 3);
  assert.equal(clampResultCount(3.6), 4);
});

test('the tool schema and the clamp share one range', () => {
  const schema = webSearchToolDefinition.function.parameters.properties.num_results;
  assert.equal(schema.minimum, MIN_RESULTS);
  assert.equal(schema.maximum, MAX_RESULTS);
  assert.ok(schema.description.includes(`${MIN_RESULTS}-${MAX_RESULTS}`));
  assert.ok(schema.description.includes(`Default is ${DEFAULT_MAX_RESULTS}`));
});
