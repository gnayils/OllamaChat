/**
 * Timeout and Retry Configuration
 */

export const TIMEOUTS = {
  CONNECTION_CHECK: 5000, // 5 seconds for connection check
  API_DEFAULT: 30000, // 30 seconds for standard API calls
  CHAT_REQUEST: 300000, // 5 minutes for chat (allows model loading time for large models)
  KEEPALIVE_INTERVAL: 15000, // 15 seconds keepalive ping
  RETRY_DELAY: 100, // 100ms delay before retry
} as const;

export const RETRY_CONFIG = {
  MAX_ATTEMPTS: 2,
} as const;
