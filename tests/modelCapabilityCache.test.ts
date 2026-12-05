import assert from 'node:assert/strict';
import test from 'node:test';
import {
  capabilitiesForHost,
  emptyCapabilityCache,
  withCapabilities,
} from '../src/utils/modelCapabilityCache.ts';
import type { ModelCapabilities } from '../src/types/index.ts';

function capabilities(overrides: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return {
    supportsImages: false,
    supportsTools: false,
    supportsThinking: false,
    supportsEmbedding: false,
    ...overrides,
  };
}

const HOST_A = 'http://alpha:11434';
const HOST_B = 'http://beta:11434';

test('an empty cache exposes nothing for its host', () => {
  const cache = emptyCapabilityCache(HOST_A);

  assert.equal(cache.hostUrl, HOST_A);
  assert.deepEqual(capabilitiesForHost(cache, HOST_A), {});
});

test('entries are visible to the host they were fetched from', () => {
  const entry = capabilities({ supportsTools: true });
  const cache = withCapabilities(emptyCapabilityCache(HOST_A), HOST_A, { llama: entry });

  assert.deepEqual(capabilitiesForHost(cache, HOST_A), { llama: entry });
});

test('entries are never visible to another host', () => {
  const cache = withCapabilities(emptyCapabilityCache(HOST_A), HOST_A, {
    llama: capabilities({ supportsTools: true }),
  });

  assert.deepEqual(capabilitiesForHost(cache, HOST_B), {});
});

test('same-host updates merge with the entries already cached', () => {
  let cache = withCapabilities(emptyCapabilityCache(HOST_A), HOST_A, {
    llama: capabilities({ supportsTools: true }),
  });
  cache = withCapabilities(cache, HOST_A, {
    qwen: capabilities({ supportsThinking: true }),
  });

  assert.deepEqual(Object.keys(capabilitiesForHost(cache, HOST_A)).sort(), ['llama', 'qwen']);
});

test('an update for another host is ignored', () => {
  const cache = withCapabilities(emptyCapabilityCache(HOST_A), HOST_A, {
    llama: capabilities({ supportsTools: true }),
  });

  const ignored = withCapabilities(cache, HOST_B, {
    qwen: capabilities({ supportsThinking: true }),
  });

  assert.equal(ignored.hostUrl, HOST_A);
  assert.deepEqual(capabilitiesForHost(ignored, HOST_A), {
    llama: capabilities({ supportsTools: true }),
  });
  assert.deepEqual(capabilitiesForHost(ignored, HOST_B), {});
});

test('a response that arrives after a host switch cannot repopulate the old host', () => {
  // The user switched to HOST_B and its cache is being filled; a slow response
  // for HOST_A now arrives. It must not leak into the HOST_B cache.
  const cacheB = withCapabilities(emptyCapabilityCache(HOST_B), HOST_B, {
    llama: capabilities({ supportsThinking: true }),
  });

  const late = withCapabilities(cacheB, HOST_A, {
    llama: capabilities({ supportsTools: true }),
  });

  assert.equal(late, cacheB);
  assert.equal(late.hostUrl, HOST_B);
  assert.deepEqual(capabilitiesForHost(late, HOST_B), {
    llama: capabilities({ supportsThinking: true }),
  });
  assert.deepEqual(capabilitiesForHost(late, HOST_A), {});
});
