import { sendExtensionMessage } from '../shared/messaging';
import type { ExtensionStreamResponse } from '../shared/messaging';
import type { ChatRequest, ChatResponse, ModelCapabilities, ModelInfo } from '../types';
import { DEFAULT_MODEL_CAPABILITIES } from '../constants/ollama';
import { TIMEOUTS } from '../constants/timeouts';
import { AsyncQueue } from '../utils/asyncQueue';
import { logger } from '../utils/logger';

/**
 * Fetch available models from Ollama
 */
export async function fetchModels(hostUrl?: string): Promise<ModelInfo[]> {
  const response = await sendExtensionMessage<{ models: ModelInfo[] }>({
    type: 'OLLAMA_FETCH_MODELS',
    hostUrl,
  });
  return response.models || [];
}

/**
 * Send chat message to Ollama with streaming support.
 *
 * The service worker pushes chunks over runtime messages; the queue turns them
 * into the async iterable the caller consumes. Message order is preserved by
 * the worker, so chunks are yielded exactly as Ollama produced them.
 */
export async function* chatStream(
  request: ChatRequest,
  hostUrl?: string,
  signal?: AbortSignal
): AsyncGenerator<ChatResponse, void, unknown> {
  if (signal?.aborted) {
    throw new DOMException('Chat stream aborted', 'AbortError');
  }

  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  logger.log('[Ollama] Starting chat stream with requestId:', requestId);
  logger.log('[Ollama] Request model:', request.model);

  const chunks = new AsyncQueue<ChatResponse>();
  let inactivityTimer: ReturnType<typeof setTimeout> | undefined;

  // A dropped worker looks exactly like a slow model: nothing arrives. The
  // watchdog turns that silence into an error instead of a hang.
  const resetInactivityTimer = (): void => {
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    inactivityTimer = setTimeout(() => {
      chunks.fail(
        new Error('Connection to Ollama server appears to be inactive. The model loading may have failed or the connection was closed.')
      );
    }, TIMEOUTS.STREAM_INACTIVITY);
  };

  const messageListener = (message: ExtensionStreamResponse): void => {
    if (message.requestId !== requestId) return;

    switch (message.type) {
      case 'OLLAMA_STREAM_CHUNK':
        resetInactivityTimer();
        chunks.push(message.response);
        if (message.response.done) {
          chunks.close();
        }
        break;
      case 'OLLAMA_STREAM_COMPLETE':
        chunks.close();
        break;
      case 'OLLAMA_STREAM_ERROR':
        logger.error('[Ollama] Received OLLAMA_STREAM_ERROR:', message.error);
        chunks.fail(new Error(message.error));
        break;
      default:
        // Pull messages carry their own request ids.
        break;
    }
  };

  const abortListener = (): void => {
    chunks.fail(new DOMException('Chat stream aborted', 'AbortError'));
  };

  chrome.runtime.onMessage.addListener(messageListener);
  signal?.addEventListener('abort', abortListener, { once: true });

  // The long-lived port keeps the worker awake for the whole model load, and
  // its disconnect is the background's cancel signal.
  const port = chrome.runtime.connect({ name: `ollama-stream-${requestId}` });
  const portKeepaliveInterval = setInterval(() => {
    try {
      port.postMessage({ type: 'keepalive' });
    } catch {
      // The port is gone; teardown happens in finally.
    }
  }, TIMEOUTS.KEEPALIVE_INTERVAL);

  try {
    chrome.runtime.sendMessage({
      type: 'OLLAMA_CHAT_STREAM',
      request,
      hostUrl,
      requestId,
    });

    resetInactivityTimer();

    for await (const chunk of chunks) {
      if (chunk.done) break;
      yield chunk;
    }
  } finally {
    if (inactivityTimer !== undefined) {
      clearTimeout(inactivityTimer);
    }
    clearInterval(portKeepaliveInterval);
    signal?.removeEventListener('abort', abortListener);
    chrome.runtime.onMessage.removeListener(messageListener);
    port.disconnect();
  }
}



/**
 * Check if Ollama service is available
 */
export async function checkOllamaConnection(hostUrl?: string): Promise<boolean> {
  try {
    const response = await sendExtensionMessage<{ isConnected: boolean }>({
      type: 'OLLAMA_CHECK_CONNECTION',
      hostUrl,
    });
    return response.isConnected || false;
  } catch (error) {
    logger.error('Connection check failed:', error);
    return false;
  }
}

/**
 * Get model details and check if it supports images
 */
export async function getModelCapabilities(modelName: string, hostUrl?: string): Promise<ModelCapabilities> {
  const response = await sendExtensionMessage<{ capabilities: ModelCapabilities }>({
    type: 'OLLAMA_GET_MODEL_CAPABILITIES',
    modelName,
    hostUrl,
  });
  return response.capabilities || DEFAULT_MODEL_CAPABILITIES;
}
