/**
 * Ollama Background Service
 * Handles Ollama API calls from background service worker context
 */

import { TIMEOUTS, RETRY_CONFIG } from '../constants/timeouts';
import * as ollamaApi from '../api/ollama/client';
import { sendStreamMessage } from '../shared/messaging';
import type { ExtensionStreamResponse } from '../shared/messaging';
import type { ChatRequest } from '../types';
import { logger } from '../utils/logger';

/**
 * Handle chat streaming via background service worker
 * Streams response chunks back to the content script via chrome.runtime.sendMessage
 * 
 * @param request - Chat request payload
 * @param hostUrl - Ollama host URL
 * @param tabId - Tab ID (if sending to specific tab)
 * @param requestId - Unique request identifier
 */
export async function handleChatStream(
  request: ChatRequest,
  hostUrl: string | undefined,
  _tabId: number | undefined,
  requestId: string,
  signal?: AbortSignal
): Promise<void> {
  logger.log('[Ollama Service] handleChatStream starting for requestId:', requestId);
  
  // Retry logic for first request after service worker wake-up
  let lastError: Error | undefined;
  
  // Keepalive interval to prevent service worker from sleeping during long requests
  const keepaliveInterval = setInterval(() => {
    logger.log('[Ollama Service] Keepalive ping for requestId:', requestId);
  }, TIMEOUTS.KEEPALIVE_INTERVAL);
  
  for (let attempt = 0; attempt < RETRY_CONFIG.MAX_ATTEMPTS; attempt++) {
    // Create abort controller with extended timeout for model loading
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      logger.log(`[Ollama Service] Chat request timeout after ${TIMEOUTS.CHAT_REQUEST / 1000}s`);
      controller.abort();
    }, TIMEOUTS.CHAT_REQUEST);
    
    try {
      // Combine external abort signal with local timeout
      const fetchController = new AbortController();
      if (signal) {
        signal.addEventListener('abort', () => fetchController.abort(), { once: true });
      }

      const response = await ollamaApi.streamChat(request, hostUrl || '', fetchController.signal);
      
      clearTimeout(timeoutId);
      logger.log('[Ollama Service] Fetch response received, status:', response.status);

      if (!response.ok) {
        const errorText = `${response.status} ${response.statusText}`;
        logger.error('[Ollama Service] Chat request failed with status:', errorText);
        
        // Send error to content script and wait for delivery before throwing
        logger.log('[Ollama Service] Sending OLLAMA_STREAM_ERROR to content script, requestId:', requestId);
        await sendStreamMessage({
          type: 'OLLAMA_STREAM_ERROR',
          requestId: requestId,
          error: `Ollama server error: ${errorText}`,
        });
        
        throw new Error(`Chat request failed: ${errorText}`);
      }

      if (!response.body) {
        throw new Error('No response body');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let receivedAnyData = false;

      try {
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();

          if (done) {
            logger.log('[Ollama Service] Stream ended, receivedAnyData:', receivedAnyData);
            // If stream ended without any data, it means connection was closed
            if (!receivedAnyData) {
              throw new Error('Connection closed before receiving any data. The Ollama server may have rejected the request or the connection was terminated.');
            }
            break;
          }

          receivedAnyData = true;
          buffer += decoder.decode(value, { stream: true });

          // Process complete lines
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.trim()) {
              try {
                const parsed = JSON.parse(line);
                // Send chunk to the content script
                await sendStreamMessage({
                  type: 'OLLAMA_STREAM_CHUNK',
                  requestId,
                  response: parsed,
                });

                if (parsed.done) {
                  // Send completion signal
                  logger.log('[Ollama Service] Stream complete received from server');
                  await sendStreamMessage({
                    type: 'OLLAMA_STREAM_COMPLETE',
                    requestId: requestId,
                  });
                  clearInterval(keepaliveInterval);
                  return;
                }
              } catch (e) {
                logger.error('[Ollama Service] Error parsing JSON:', e, line);
              }
            }
          }
        }

        // Process any remaining buffer
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer);
            await sendStreamMessage({
              type: 'OLLAMA_STREAM_CHUNK',
              requestId,
              response: parsed,
            });
          } catch (e) {
            logger.error('[Ollama Service] Error parsing final buffer:', e);
          }
        }
        
        // Send completion signal when stream ends naturally
        await sendStreamMessage({
          type: 'OLLAMA_STREAM_COMPLETE',
          requestId: requestId,
        });
        clearInterval(keepaliveInterval);
        return; // Success, exit function
      } finally {
        reader.releaseLock();
      }
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error instanceof Error ? error : new Error(String(error));
      
      // Check if this was an intentional abort (user cancelled)
      const isAbortError = lastError.name === 'AbortError';
      
      // Don't retry on user-initiated abort
      if (isAbortError) {
        logger.log('[Ollama Service] Stream was aborted, stopping without retry');
        clearInterval(keepaliveInterval);
        return; // Exit immediately without sending error or retrying
      }
      
      logger.error(`[Ollama Service] Chat attempt ${attempt + 1} failed:`, lastError);
      logger.error(`[Ollama Service] Error name:`, lastError.name);
      logger.error(`[Ollama Service] Error message:`, lastError.message);
      logger.error(`[Ollama Service] Error stack:`, lastError.stack);
      
      // Check if this was a timeout (AbortError from our timeout controller)
      const isTimeout = isAbortError;
      const isNetworkError = lastError.message.includes('fetch') || lastError.message.includes('network');
      
      let errorMessage: string;
      if (isTimeout) {
        errorMessage = `Request timed out after ${TIMEOUTS.CHAT_REQUEST / 1000}s. The model may be too large to load within the time limit.`;
      } else if (isNetworkError || lastError.message.includes('closed')) {
        errorMessage = 'Connection to Ollama server was closed. The server might be unavailable or the model loading took too long.';
      } else {
        errorMessage = lastError.message || 'Chat request failed';
      }
      
      // Send error to content script and wait for delivery
      logger.log('[Ollama Service] Sending OLLAMA_STREAM_ERROR (catch block), requestId:', requestId);
      await sendStreamMessage({
        type: 'OLLAMA_STREAM_ERROR',
        requestId: requestId,
        error: errorMessage,
      });
      
      if (attempt === 0) {
        // Wait a bit before retry (service worker might need to warm up)
        await new Promise(resolve => setTimeout(resolve, TIMEOUTS.RETRY_DELAY));
      }
    }
  }
  
  clearInterval(keepaliveInterval);
  
  // All retries failed - send final error
  if (lastError) {
    // Check if this was a timeout
    const isTimeout = lastError.name === 'AbortError';
    const isNetworkError = lastError.message.includes('fetch') || lastError.message.includes('network');
    
    let errorMessage: string;
    if (isTimeout) {
      errorMessage = `Request timed out after ${TIMEOUTS.CHAT_REQUEST / 1000}s. The model may be too large to load within the time limit.`;
    } else if (isNetworkError || lastError.message.includes('closed')) {
      errorMessage = 'Connection to Ollama server was closed. The server might be unavailable or the model loading took too long.';
    } else {
      errorMessage = lastError.message || 'Chat request failed after retries';
    }
    
    // Await delivery before throwing
    logger.log('[Ollama Service] Sending OLLAMA_STREAM_ERROR (final), requestId:', requestId);
    await sendStreamMessage({
      type: 'OLLAMA_STREAM_ERROR',
      requestId: requestId,
      error: errorMessage,
    });
  }
  
  throw lastError;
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

  const propagateAbort = (): void => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', propagateAbort, { once: true });
    }
  }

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

    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    clearInterval(keepaliveInterval);

    enqueue({ type: 'OLLAMA_PULL_COMPLETE', requestId });
    await sendChain;
    logger.log('[Ollama Service] Pull complete for', model);
  } catch (error) {
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    clearInterval(keepaliveInterval);

    const isAbort = error instanceof Error && error.name === 'AbortError';
    if (isAbort && !timedOut) {
      // User cancelled. Ollama resumes a cancelled pull, so there is nothing to
      // clean up and no error worth surfacing.
      logger.log('[Ollama Service] Pull cancelled by user for', model);
      await sendChain;
      return;
    }

    const errorMessage = timedOut
      ? `No progress from the Ollama server for ${TIMEOUTS.PULL_INACTIVITY / 1000}s while pulling ${model}.`
      : error instanceof Error
        ? error.message
        : String(error);

    logger.error('[Ollama Service] Pull failed for', model, ':', error);
    await sendChain;
    enqueue({ type: 'OLLAMA_PULL_ERROR', requestId, error: errorMessage });
    await sendChain;
  } finally {
    signal?.removeEventListener('abort', propagateAbort);
  }
}
