/**
 * API plumbing shared by every endpoint: error types, safe fetch, URL building
 * and the request deadline.
 */

import { normalizeHostUrl } from '../utils/hostUrl';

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
 * Run `work` with a signal that aborts after `timeoutMs`, optionally linked to a
 * caller's signal. The timer and listener are always released, and a caller
 * that is already aborted reaches the request before it starts.
 */
export async function withDeadline<T>(
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>,
  callerSignal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const propagateAbort = () => controller.abort();

  if (callerSignal?.aborted) controller.abort();
  callerSignal?.addEventListener('abort', propagateAbort, { once: true });

  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', propagateAbort);
  }
}
