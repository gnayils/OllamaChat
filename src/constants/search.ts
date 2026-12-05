/**
 * Web Search Configuration
 */

export const SEARCH_CONFIG = {
  MIN_RESULTS: 1,
  MAX_RESULTS: 10,
  DEFAULT_MAX_RESULTS: 5,
  DEFAULT_ENGINE: 'bing' as const,
  DUCKDUCKGO_URL: 'https://html.duckduckgo.com/html/',
  DUCKDUCKGO_USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  BING_URL: 'https://www.bing.com/search',
  BING_USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
} as const;
