/**
 * URL Helper Utilities
 */

import { DEFAULT_OLLAMA_BASE_URL } from '../constants/api';

/**
 * Normalize URL by converting localhost to 127.0.0.1
 * Chrome extensions can have DNS resolution issues with localhost
 * 
 * @param url - The URL to normalize
 * @returns Normalized URL with localhost replaced by 127.0.0.1
 */
export function normalizeHostUrl(url?: string): string {
  if (!url) return DEFAULT_OLLAMA_BASE_URL;
  const normalized = url.replace(/localhost/i, '127.0.0.1');
  console.log('[URL Helper] Normalizing URL:', url, '->', normalized);
  return normalized;
}

/**
 * Build full API URL from base URL and endpoint
 * 
 * @param baseUrl - Base URL (e.g., http://127.0.0.1:11434)
 * @param endpoint - API endpoint (e.g., /api/tags)
 * @returns Full URL
 */
export function buildApiUrl(baseUrl: string, endpoint: string): string {
  const normalized = normalizeHostUrl(baseUrl);
  return `${normalized}${endpoint}`;
}
