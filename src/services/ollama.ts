import { sendExtensionMessage } from '../shared/messaging';
import type { ExtensionStreamResponse } from '../shared/messaging';
import type { ChatRequest, ChatResponse, ModelCapabilities, ModelInfo } from '../types';
import { DEFAULT_MODEL_CAPABILITIES } from '../constants/ollama';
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
 * Send chat message to Ollama with streaming support
 */
export async function* chatStream(
  request: ChatRequest,
  hostUrl?: string,
  signal?: AbortSignal
): AsyncGenerator<ChatResponse, void, unknown> {
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  
  logger.log('[Ollama] Starting chat stream with requestId:', requestId);
  logger.log('[Ollama] Request model:', request.model);
  logger.log('[Ollama] Host URL:', hostUrl || 'default');
  
  // Create a queue to buffer incoming chunks
  const chunkQueue: Array<ChatResponse | { done: true }> = [];
  const yieldedChunks = new Set<string>(); // Track yielded chunk IDs to avoid duplicates
  let error: Error | null = null;
  let isComplete = false;
  let lastActivityTime = Date.now();

  // Set up listener for streaming responses
  const messageListener = (message: ExtensionStreamResponse) => {
    if (message.requestId !== requestId) return;

    if (message.type === 'OLLAMA_STREAM_CHUNK') {
      chunkQueue.push(message.response);
      lastActivityTime = Date.now();
      if (message.response.done) {
        isComplete = true;
      }
    } else if (message.type === 'OLLAMA_STREAM_ERROR') {
      logger.error('[Ollama] Received OLLAMA_STREAM_ERROR:', message.error);
      error = new Error(message.error);
      lastActivityTime = Date.now();
      // Don't set isComplete here - let the loop throw the error on next iteration
    } else if (message.type === 'OLLAMA_STREAM_COMPLETE') {
      isComplete = true;
      lastActivityTime = Date.now();
    }
  };

  chrome.runtime.onMessage.addListener(messageListener);

  // Establish a long-lived port connection to keep service worker alive
  const port = chrome.runtime.connect({ name: `ollama-stream-${requestId}` });
  
  // Set up keepalive interval to prevent port from being garbage collected during long model loading
  const portKeepaliveInterval = setInterval(() => {
    try {
      port.postMessage({ type: 'keepalive' });
    } catch {
      // Port might be disconnected, ignore errors
    }
  }, 10000); // Send keepalive every 10 seconds
  
  // Start the stream via background worker (fire-and-forget, no callback needed)
  chrome.runtime.sendMessage({
    type: 'OLLAMA_CHAT_STREAM',
    request,
    hostUrl,
    requestId,
  });

  try {
    // Poll for chunks until complete
    while (!isComplete) {
      // Check for abort signal
      if (signal?.aborted) {
        logger.log('[Ollama] Stream aborted by user');
        throw new DOMException('Chat stream aborted', 'AbortError');
      }

      // Check for error first before waiting for chunks
      if (error !== null) {
        const err = error as Error;
        logger.log('[Ollama] Throwing error from polling loop:', err.message);
        throw err;
      }

      // Check for inactivity timeout (3 minutes without any activity)
      const inactivityTimeout = 180000; // 3 minutes
      const timeSinceLastActivity = Date.now() - lastActivityTime;
      if (timeSinceLastActivity > inactivityTimeout) {
        logger.warn('[Ollama] Inactivity timeout detected after', timeSinceLastActivity, 'ms');
        throw new Error('Connection to Ollama server appears to be inactive. The model loading may have failed or the connection was closed.');
      }
      
      if (chunkQueue.length > 0) {
        const chunk = chunkQueue.shift()!;
        // Skip done marker
        if ('done' in chunk && chunk.done) {
          break;
        }
        const chatChunk = chunk as ChatResponse;
        // Skip if already yielded
        const chunkId = `${chatChunk.model}-${chatChunk.created_at}-${chatChunk.message?.content?.length || 0}`;
        if (yieldedChunks.has(chunkId)) {
          continue;
        }
        yieldedChunks.add(chunkId);
        yield chatChunk;
      } else {
        // Wait a bit before checking again
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    // Yield any remaining chunks
    for (const chunk of chunkQueue) {
      // Skip done marker
      if ('done' in chunk && chunk.done) {
        continue;
      }
      const chatChunk = chunk as ChatResponse;
      const chunkId = `${chatChunk.model}-${chatChunk.created_at}-${chatChunk.message?.content?.length || 0}`;
      if (!yieldedChunks.has(chunkId)) {
        yieldedChunks.add(chunkId);
        yield chatChunk;
      }
    }
    
    // If an error was received after the loop exited, throw it now
    if (error) {
      throw error;
    }
  } finally {
    // Clean up listener, port, and keepalive interval
    chrome.runtime.onMessage.removeListener(messageListener);
    clearInterval(portKeepaliveInterval);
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
