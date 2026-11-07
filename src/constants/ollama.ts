/**
 * Ollama API Configuration
 */

import type { ModelCapabilities } from '../types';

export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

export const DEFAULT_MODEL_CAPABILITIES: ModelCapabilities = {
  supportsImages: false,
  supportsTools: false,
  supportsThinking: false,
  supportsEmbedding: false,
};

export const OLLAMA_ENDPOINTS = {
  MODELS: '/api/tags',
  CHAT: '/api/chat',
  SHOW_MODEL: '/api/show',
  EMBED: '/api/embed',
  EMBED_LEGACY: '/api/embeddings',
  PULL: '/api/pull',
} as const;
