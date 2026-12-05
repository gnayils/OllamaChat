/**
 * Timeout and Retry Configuration
 */

export const TIMEOUTS = {
  CONNECTION_CHECK: 5000, // 5 seconds for connection check
  API_DEFAULT: 30000, // 30 seconds for standard API calls
  CHAT_REQUEST: 300000, // 5 minutes for chat (allows model loading time for large models)
  STREAM_INACTIVITY: 180000, // page-side: give up when no chunk arrives for 3 minutes
  KEEPALIVE_INTERVAL: 15000, // 15 seconds keepalive ping
  RETRY_DELAY: 100, // 100ms delay before retry
  // Both embed timeouts must stay under the 30s MESSAGE_TIMEOUT in shared/messaging.ts
  EMBED_BATCH: 25000, // a batch of chunks to embed
  EMBED_QUERY: 15000, // a single query to embed at retrieval time
  PULL_INACTIVITY: 300000, // liveness guard, not a wall clock limit: a large download may run for minutes
} as const;

export const RETRY_CONFIG = {
  MAX_ATTEMPTS: 2,
} as const;
