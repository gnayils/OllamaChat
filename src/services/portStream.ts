/**
 * The page-side half of a worker stream.
 *
 * Chat streaming and model pulls follow the same protocol: send a request,
 * listen for runtime messages tagged with its id, keep a long-lived port open
 * (it keeps the MV3 worker alive, and disconnecting it is the cancel signal),
 * turn silence into an error, and tear everything down when the consumer
 * stops. This module owns that lifecycle; callers only decide what a message
 * means.
 *
 * Messages are yielded raw because the event names — and whether a chunk ends
 * the stream — belong to each feature's protocol, not to the transport.
 */

import { TIMEOUTS } from '../constants/timeouts';
import { streamPortName } from '../shared/streamPort';
import { AsyncQueue } from '../utils/asyncQueue';

export interface PortStreamOptions {
  requestId: string;
  signal?: AbortSignal;
  /** Post the worker-side request that starts the stream. */
  start: () => void;
  /** Silence after this many ms fails the stream; omit to disable the watchdog. */
  inactivityMs?: number;
  /** Builds the error surfaced when the watchdog fires. */
  inactivityError?: () => Error;
  /** Message of the DOMException thrown when `signal` aborts. */
  abortMessage: string;
}

export async function* portStream<T extends { requestId?: string }>(
  options: PortStreamOptions
): AsyncGenerator<T, void, unknown> {
  const { requestId, signal, start, inactivityMs, inactivityError, abortMessage } = options;

  if (signal?.aborted) {
    throw new DOMException(abortMessage, 'AbortError');
  }

  const messages = new AsyncQueue<T>();
  let inactivityTimer: ReturnType<typeof setTimeout> | undefined;

  const resetWatchdog = (): void => {
    if (inactivityMs === undefined) return;
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    inactivityTimer = setTimeout(() => {
      messages.fail(inactivityError ? inactivityError() : new Error('Stream inactive'));
    }, inactivityMs);
  };

  const messageListener = (message: T): void => {
    if (message?.requestId !== requestId) return;
    resetWatchdog();
    messages.push(message);
  };

  const abortListener = (): void => {
    messages.fail(new DOMException(abortMessage, 'AbortError'));
  };

  chrome.runtime.onMessage.addListener(messageListener);
  signal?.addEventListener('abort', abortListener, { once: true });

  const port = chrome.runtime.connect({ name: streamPortName(requestId) });
  const keepaliveInterval = setInterval(() => {
    try {
      port.postMessage({ type: 'keepalive' });
    } catch {
      // The port is gone; teardown happens in finally.
    }
  }, TIMEOUTS.KEEPALIVE_INTERVAL);

  try {
    start();
    resetWatchdog();

    for await (const message of messages) {
      yield message;
    }
  } finally {
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    clearInterval(keepaliveInterval);
    signal?.removeEventListener('abort', abortListener);
    chrome.runtime.onMessage.removeListener(messageListener);
    port.disconnect();
  }
}
