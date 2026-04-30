/**
 * URL Building and Validation Utilities
 */

import { DEFAULT_OLLAMA_BASE_URL } from '../constants/ollama';

/**
 * Build a complete API URL from host and endpoint
 */
export function buildApiUrl(hostUrl: string, endpoint: string): string {
  const normalizedHost = normalizeHostUrl(hostUrl);
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${normalizedHost}${cleanEndpoint}`;
}

/**
 * Normalize host URL to ensure it has protocol
 */
export function normalizeHostUrl(hostUrl: string): string {
  let normalized = hostUrl.trim();
  
  // Remove trailing slashes
  normalized = normalized.replace(/\/+$/, '');
  
  // Remove existing protocol
  normalized = normalized.replace(/^https?:\/\//, '');
  
  // Always use HTTP for local connections
  return `http://${normalized}`;
}

/**
 * Validate host URL format
 */
export function validateHostUrl(hostUrl: string): boolean {
  const pattern = /^(localhost|[\d.]+|\[?[a-fA-F0-9:]+\]?)(:\d+)?$/;
  return pattern.test(hostUrl.trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''));
}

/**
 * Get default Ollama URL
 */
export function getDefaultOllamaUrl(): string {
  return DEFAULT_OLLAMA_BASE_URL;
}
