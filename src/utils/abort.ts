/**
 * Cancel one controller when another signal cancels, including a signal that
 * was already aborted before this call.
 *
 * Every operation that hands its own controller to `fetch` while also obeying a
 * caller's signal needs exactly this rule; it exists once so an attempt, a
 * deadline and a pull cannot each drift. The returned disposer is a no-op when
 * there was nothing to link, so callers can run it unconditionally in
 * `finally`.
 */
export function linkAbort(controller: AbortController, signal?: AbortSignal): () => void {
  if (!signal) return () => {};
  if (signal.aborted) {
    controller.abort();
    return () => {};
  }

  const propagate = (): void => controller.abort();
  signal.addEventListener('abort', propagate, { once: true });
  return () => signal.removeEventListener('abort', propagate);
}
