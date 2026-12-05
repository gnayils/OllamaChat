/**
 * Ollama Background Service
 * Handles Ollama API calls from background service worker context
 */

import { TIMEOUTS, RETRY_CONFIG } from '../constants/timeouts';
import * as ollamaApi from '../api/ollama/client';
import { readNdjson } from '../api/ndjson';
import { sendStreamMessage } from '../shared/messaging';
import type { ExtensionStreamResponse } from '../shared/messaging';
import type { ChatRequest, ChatResponse } from '../types';
import { logger } from '../utils/logger';
import { linkAbort } from '../utils/abort';
import { errorMessage, isAbortError, toError } from '../utils/errors';

/**
 * Failures that mean the connection died rather than the model refusing the
 * request. Ollama's own error text (e.g. "model not found") passes through.
 */
const CONNECTION_FAILURE =
  /failed to fetch|network|connection closed|closed before receiving|no response body/i;

function describeChatFailure(error: Error, timedOut: boolean): string {
  if (timedOut) {
    return `Request timed out after ${TIMEOUTS.CHAT_REQUEST / 1000}s. The model may be too large to load within the time limit.`;
  }
  if (CONNECTION_FAILURE.test(error.message)) {
    return 'Connection to Ollama server was closed. The server might be unavailable or the model loading took too long.';
  }
  return error.message || 'Chat request failed';
}

/**
 * Handle chat streaming via the service worker.
 *
 * Chunks, completion and failure all leave through the stream channel, so this
 * function reports a failure by sending one OLLAMA_STREAM_ERROR and returning —
 * throwing would make the router send the same error a second time.
 */
export async function handleChatStream(
  request: ChatRequest,
  hostUrl: string | undefined,
  requestId: string,
  signal?: AbortSignal
): Promise<void> {
  logger.log('[Ollama Service] handleChatStream starting for requestId:', requestId);

  const keepaliveInterval = setInterval(() => {
    logger.log('[Ollama Service] Keepalive ping for requestId:', requestId);
  }, TIMEOUTS.KEEPALIVE_INTERVAL);

  let lastError: Error | undefined;
  let lastTimedOut = false;

  try {
    for (let attempt = 1; attempt <= RETRY_CONFIG.MAX_ATTEMPTS; attempt++) {
      const controller = new AbortController();
      // A port that closed before this attempt must not start a request.
      const unlink = linkAbort(controller, signal);
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        logger.log(`[Ollama Service] Chat request timeout after ${TIMEOUTS.CHAT_REQUEST / 1000}s`);
        timedOut = true;
        controller.abort();
      }, TIMEOUTS.CHAT_REQUEST);

      let deliveredChunks = 0;
      let endedWithDone = false;

      try {
        const response = await ollamaApi.streamChat(request, hostUrl || '', controller.signal);

        for await (const chunk of readNdjson<ChatResponse>(response, {
          onParseError: (line, parseError) =>
            logger.error('[Ollama Service] Skipping unparseable chat chunk:', parseError, line),
        })) {
          deliveredChunks++;
          await sendStreamMessage({
            type: 'OLLAMA_STREAM_CHUNK',
            requestId,
            response: chunk,
          });

          if (chunk.done) {
            endedWithDone = true;
            break;
          }
        }

        if (deliveredChunks === 0) {
          throw new Error(
            'Connection closed before receiving any data. The Ollama server may have rejected the request or the connection was terminated.'
          );
        }

        // The page returns as soon as it sees the terminal chunk and then tears
        // down its listener and port, so a completion sent afterwards has no
        // receiver. It is only needed when the response ended without one.
        if (!endedWithDone) {
          await sendStreamMessage({ type: 'OLLAMA_STREAM_COMPLETE', requestId });
        }
        return;
      } catch (error) {
        lastError = toError(error);
        lastTimedOut = timedOut;

        if (signal?.aborted) {
          logger.log('[Ollama Service] Stream cancelled by the page, stopping without error');
          return;
        }

        logger.error(`[Ollama Service] Chat attempt ${attempt} failed:`, lastError);

        // A retry only helps a request that never reached the stream: part of an
        // answer has already been delivered otherwise, and a timeout has already
        // spent the whole budget.
        if (deliveredChunks > 0 || timedOut) break;
      } finally {
        clearTimeout(timeoutId);
        unlink();
      }

      if (attempt < RETRY_CONFIG.MAX_ATTEMPTS) {
        // The first request after a service worker wake-up can fail on connect.
        await new Promise((resolve) => setTimeout(resolve, TIMEOUTS.RETRY_DELAY));
      }
    }
  } finally {
    clearInterval(keepaliveInterval);
  }

  const failure = lastError ?? new Error('Chat request failed');
  await sendStreamMessage({
    type: 'OLLAMA_STREAM_ERROR',
    requestId,
    error: describeChatFailure(failure, lastTimedOut),
  });
}

/**
 * Ask the Ollama server to download a model, streaming /api/pull progress to
 * the page.
 *
 * A pull is a long-running job, so it uses the fire-and-forget + long-lived-port
 * pattern rather than request/response, which would hit the 30s MESSAGE_TIMEOUT.
 * The download itself is executed server-side by Ollama, so it survives this
 * service worker being evicted and resumes where it left off.
 */
export async function handleModelPull(
  model: string,
  hostUrl: string | undefined,
  requestId: string,
  signal?: AbortSignal
): Promise<void> {
  logger.log('[Ollama Service] handleModelPull starting for', model, 'requestId:', requestId);

  const controller = new AbortController();
  const unlink = linkAbort(controller, signal);
  let timedOut = false;
  let inactivityTimer: ReturnType<typeof setTimeout> | undefined;

  // Liveness guard, not a wall clock limit: a large download on a slow
  // connection legitimately runs for minutes, but silence means something died.
  const resetInactivityTimer = (): void => {
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    inactivityTimer = setTimeout(() => {
      logger.error('[Ollama Service] Pull inactive for', TIMEOUTS.PULL_INACTIVITY / 1000, 'seconds, aborting');
      timedOut = true;
      controller.abort();
    }, TIMEOUTS.PULL_INACTIVITY);
  };

  // Serialize delivery. chrome.runtime.sendMessage ordering is not guaranteed
  // under load, and a reordered progress line would make the bar jump backwards.
  let sendChain: Promise<void> = Promise.resolve();
  const enqueue = (message: ExtensionStreamResponse): void => {
    sendChain = sendChain.then(() => sendStreamMessage(message));
  };

  const keepaliveInterval = setInterval(() => {
    logger.log('[Ollama Service] Pull keepalive for requestId:', requestId);
  }, TIMEOUTS.KEEPALIVE_INTERVAL);

  resetInactivityTimer();

  let failureText: string | undefined;

  try {
    await ollamaApi.pullModel(model, hostUrl || '', {
      signal: controller.signal,
      onProgress: (progress) => {
        resetInactivityTimer();
        enqueue({
          type: 'OLLAMA_PULL_PROGRESS',
          requestId,
          status: progress.status,
          digest: progress.digest,
          total: progress.total,
          completed: progress.completed,
        });
      },
    });

    enqueue({ type: 'OLLAMA_PULL_COMPLETE', requestId });
  } catch (error) {
    if (isAbortError(error) && !timedOut) {
      // User cancelled. Ollama resumes a cancelled pull, so there is nothing to
      // clean up and no error worth surfacing.
      logger.log('[Ollama Service] Pull cancelled by user for', model);
      await sendChain;
      return;
    }

    failureText = timedOut
      ? `No progress from the Ollama server for ${TIMEOUTS.PULL_INACTIVITY / 1000}s while pulling ${model}.`
      : errorMessage(error);

    logger.error('[Ollama Service] Pull failed for', model, ':', error);
  } finally {
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    clearInterval(keepaliveInterval);
    unlink();
  }

  // The terminal message follows the progress backlog, never overtakes it.
  await sendChain;

  if (failureText !== undefined) {
    enqueue({ type: 'OLLAMA_PULL_ERROR', requestId, error: failureText });
    await sendChain;
    return;
  }

  logger.log('[Ollama Service] Pull complete for', model);
}
