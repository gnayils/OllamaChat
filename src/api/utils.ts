/**
 * URL Building and Validation Utilities
 */

import { DEFAULT_OLLAMA_BASE_URL } from '../constants/ollama';

/**
 * Custom error class for API errors with status code
 */
export class ApiError extends Error {
  public statusCode: number;
  /** Raw response body, when available. Ollama puts its real reason here. */
  public bodyText?: string;

  constructor(message: string, statusCode: number, bodyText?: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.bodyText = bodyText;
  }
}

/**
 * Custom error class for network errors
 */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

/**
 * Safely fetch a URL with standardized error handling
 * @param url - The URL to fetch
 * @param options - Optional fetch options
 * @returns Promise resolving to Response
 * @throws ApiError for HTTP errors, NetworkError for network failures
 */
export async function safeFetch(url: string, options?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new ApiError(`HTTP ${response.status}: ${response.statusText}`, response.status);
    }
    return response;
  } catch (error) {
    // Check if it's already one of our custom errors
    if (error instanceof ApiError || error instanceof NetworkError) {
      throw error;
    }
    
    // Check for network-related errors
    if (error instanceof TypeError && error.message.includes('fetch')) {
      throw new NetworkError('Network request failed');
    }
    
    // Re-throw other errors as-is
    throw error;
  }
}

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
