/**
 * API Endpoints and Configuration Constants
 */

// Ollama API Configuration
export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

// Ollama API Endpoints
export const OLLAMA_ENDPOINTS = {
  MODELS: '/api/tags',
  CHAT: '/api/chat',
  SHOW_MODEL: '/api/show',
} as const;

// Timeout Configuration
export const TIMEOUTS = {
  CONNECTION_CHECK: 5000, // 5 seconds for connection check
  CHAT_REQUEST: 300000, // 5 minutes for chat (allows model loading time for large models)
  KEEPALIVE_INTERVAL: 15000, // 15 seconds keepalive ping
  RETRY_DELAY: 100, // 100ms delay before retry
} as const;

// Retry Configuration
export const RETRY_CONFIG = {
  MAX_ATTEMPTS: 2,
} as const;

// Web Search Configuration
export const SEARCH_CONFIG = {
  DEFAULT_MAX_RESULTS: 5,
  DEFAULT_ENGINE: 'duckduckgo',
  DUCKDUCKGO_URL: 'https://html.duckduckgo.com/html/',
  DUCKDUCKGO_USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
} as const;

// Declarative Net Request Configuration
export const DNR_RULES = {
  OLLAMA_RULE_ID: 1,
  REMOVE_RULE_IDS: [1, 2] as number[],
};
