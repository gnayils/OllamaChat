/**
 * One reading of a thrown value.
 *
 * `catch` receives `unknown`, and the same two questions used to be spelled out
 * at every call site: "what message should be shown?" and "is this an abort?".
 * These helpers are the one place that answers them.
 */

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * The message to show for a thrown value. Callers with domain-specific copy
 * pass `fallback`; otherwise a non-Error is stringified as-is. An Error's own
 * message is never replaced, including when it is empty.
 */
export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof Error) return error.message;
  return fallback ?? String(error);
}

/**
 * Abort is identified by name rather than constructor: DOMException, Error and
 * queue failures all carry it, and engines do not agree on whether a
 * DOMException is an Error.
 */
export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}
