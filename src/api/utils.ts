/**
 * API plumbing shared by every endpoint: error types, the failed-response
 * adapter, safe fetch, URL building and the request deadline.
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
 * Ollama's real reason out of a failed response body. See `toApiError`.
 */
function describeOllamaError(body: string): string | undefined {
  if (!body) return undefined;

  try {
    const parsed = JSON.parse(body) as { error?: string };
    if (typeof parsed.error === 'string' && parsed.error.length > 0) {
      return parsed.error;
    }
  } catch {
    // Not JSON; fall through to the raw-text case.
  }

  const trimmed = body.trim();
  return trimmed.length > 0 && trimmed.length <= 500 ? trimmed : undefined;
}

/**
 * Turn a non-2xx response into the one ApiError shape.
 *
 * Ollama reports failures as `{"error": "..."}`; that text is what tells a
 * missing model apart from an unreachable server, so it is preferred over the
 * status line. The raw body stays on the error for callers that need it.
 */
export async function toApiError(response: Response, context: string): Promise<ApiError> {
  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch {
    // Body already consumed or unreadable; the status line is still useful.
  }

  const detail = describeOllamaError(bodyText);
  const message = detail ? `${context}: ${detail}` : `${context}: HTTP ${response.status} ${response.statusText}`;
  return new ApiError(message, response.status, bodyText);
}

/**
 * Fetch a plain request/response endpoint, rejecting a non-2xx answer with
 * `toApiError`'s described `ApiError`.
 *
 * Streaming endpoints (`streamChat`, `pullModel`, `embedBatch`) fetch directly:
 * they need the successful response body, and they call `toApiError` only on
 * the failure path.
 */
export async function safeFetch(
  url: string,
  options: RequestInit | undefined,
  context: string
): Promise<Response> {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw await toApiError(response, context);
  }
  return response;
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
