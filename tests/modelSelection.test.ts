import assert from 'node:assert/strict';
import test from 'node:test';
import { pickDefaultModel } from '../src/utils/modelSelection.ts';
import type { ModelCapabilities, ModelInfo } from '../src/types/index.ts';

function model(name: string): ModelInfo {
  return {
    name,
    model: name,
    modified_at: '',
    size: 0,
    digest: '',
    details: {
      parent_model: '',
      format: '',
      family: '',
      families: [],
      parameter_size: '',
      quantization_level: '',
    },
  };
}

function capabilities(names: string[]): ModelCapabilities {
  return {
    supportsImages: false,
    supportsTools: false,
    supportsThinking: false,
    supportsEmbedding: false,
    capabilities: names,
  };
}

test('picks the first model that advertises completion', () => {
  const models = [model('llava'), model('llama3'), model('qwen')];
  const cache = {
    llava: capabilities(['vision']),
    llama3: capabilities(['completion', 'tools']),
    qwen: capabilities(['completion']),
  };
  assert.equal(pickDefaultModel(models, cache), 'llama3');
});

test('skips models whose capabilities have not arrived yet', () => {
  const models = [model('pending'), model('ready')];
  const cache = { ready: capabilities(['completion']) };
  assert.equal(pickDefaultModel(models, cache), 'ready');
});

test('skips embedding-only models', () => {
  const models = [model('all-minilm'), model('chat')];
  const cache = {
    'all-minilm': capabilities(['embedding']),
    chat: capabilities(['completion']),
  };
  assert.equal(pickDefaultModel(models, cache), 'chat');
});

test('returns undefined when no model can complete text', () => {
  const models = [model('all-minilm')];
  const cache = { 'all-minilm': capabilities(['embedding']) };
  assert.equal(pickDefaultModel(models, cache), undefined);
});

test('returns undefined for an empty model list', () => {
  assert.equal(pickDefaultModel([], {}), undefined);
});
