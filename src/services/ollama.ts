import { sendExtensionMessage } from '../shared/messaging';
import type { ExtensionStreamResponse } from '../shared/messaging';
import type { ChatRequest, ChatResponse, ModelCapabilities, ModelInfo } from '../types';
import { DEFAULT_MODEL_CAPABILITIES } from '../constants/ollama';
import { TIMEOUTS } from '../constants/timeouts';
import { logger } from '../utils/logger';
import { portStream } from './portStream';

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
 * `portStream` owns the worker transport (port keepalive, watchdog, abort,
 * teardown); this function only maps stream events to chunks. The chunk that
 * carries `done: true` is not yielded: it repeats content the caller has
 * already received.
 */
export async function* chatStream(
  request: ChatRequest,
  hostUrl?: string,
  signal?: AbortSignal
): AsyncGenerator<ChatResponse, void, unknown> {
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  logger.log('[Ollama] Starting chat stream with requestId:', requestId);
  logger.log('[Ollama] Request model:', request.model);

  const messages = portStream<ExtensionStreamResponse>({
    requestId,
    signal,
    abortMessage: 'Chat stream aborted',
    inactivityMs: TIMEOUTS.STREAM_INACTIVITY,
    inactivityError: () => new Error(
      'Connection to Ollama server appears to be inactive. The model loading may have failed or the connection was closed.'
    ),
    start: () => {
      chrome.runtime.sendMessage({
        type: 'OLLAMA_CHAT_STREAM',
        request,
        hostUrl,
        requestId,
      });
    },
  });

  for await (const message of messages) {
    switch (message.type) {
      case 'OLLAMA_STREAM_CHUNK':
        if (message.response.done) return;
        yield message.response;
        break;
      case 'OLLAMA_STREAM_COMPLETE':
        return;
      case 'OLLAMA_STREAM_ERROR':
        logger.error('[Ollama] Received OLLAMA_STREAM_ERROR:', message.error);
        throw new Error(message.error);
      default:
        // Not part of the chat protocol; ignore.
        break;
    }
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
