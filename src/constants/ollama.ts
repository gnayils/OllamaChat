/**
 * Ollama API Configuration
 */

import type { ModelCapabilities } from '../types';

/**
 * The host the UI starts from, without a scheme: this is what the address box
 * holds and what the host history stores.
 */
export const DEFAULT_OLLAMA_HOST = 'localhost:11434';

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
