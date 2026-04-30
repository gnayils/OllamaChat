/**
 * Ollama API Configuration
 */

export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

export const OLLAMA_ENDPOINTS = {
  MODELS: '/api/tags',
  CHAT: '/api/chat',
  SHOW_MODEL: '/api/show',
} as const;
