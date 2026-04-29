/**
 * Ollama API Service
 * Handles all interactions with the Ollama API
 */

import { OLLAMA_ENDPOINTS, TIMEOUTS, RETRY_CONFIG } from '../constants/api';
import { buildApiUrl } from '../utils/urlHelpers';

export interface ModelInfo {
  name: string;
  modified_at: string;
  size: number;
  digest: string;
  details: any;
}

export interface ModelCapabilities {
  supportsImages: boolean;
  supportsTools: boolean;
  supportsThinking: boolean;
}

export interface ChatRequest {
  model: string;
  messages: any[];
  stream?: boolean;
  tools?: any[];
}

export interface StreamChunk {
  message: {
    content: string;
    role: string;
  };
  done: boolean;
}

/**
 * Fetch available models from Ollama
 * 
 * @param hostUrl - Ollama host URL
 * @returns Array of model information
 */
export async function fetchModels(hostUrl?: string): Promise<ModelInfo[]> {
  const url = buildApiUrl(hostUrl || '', OLLAMA_ENDPOINTS.MODELS);
  const response = await fetch(url, {
    method: 'GET',
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch models: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  return data.models || [];
}

/**
 * Check if Ollama service is available
 * 
 * @param hostUrl - Ollama host URL
 * @returns True if connection is successful
 */
export async function checkConnection(hostUrl?: string): Promise<boolean> {
  const url = buildApiUrl(hostUrl || '', OLLAMA_ENDPOINTS.MODELS);
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUTS.CONNECTION_CHECK);
    
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    return response.ok;
  } catch (error) {
    console.error('[Ollama Service] Connection check failed:', error);
    return false;
  }
}

/**
 * Get model capabilities using Ollama API
 * Uses the /api/show endpoint to determine actual model capabilities
 * 
 * @param modelName - Name of the model
 * @param hostUrl - Ollama host URL
 * @returns Model capabilities
 */
export async function getModelCapabilities(
  modelName: string,
  hostUrl?: string
): Promise<ModelCapabilities> {
  const url = buildApiUrl(hostUrl || '', OLLAMA_ENDPOINTS.SHOW_MODEL);
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({ name: modelName }),
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch model details: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  
  // Get capabilities from Ollama API response
  const capabilities = data.capabilities || [];
  const supportsImages = capabilities.includes('vision');
  const supportsTools = capabilities.includes('tools');
  const supportsThinking = capabilities.includes('thinking');

  console.log(`[Ollama Service] Model capabilities for ${modelName}:`, { 
    supportsImages, 
    supportsTools, 
    supportsThinking 
  });

  return { supportsImages, supportsTools, supportsThinking };
}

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
  requestId: string
): Promise<void> {
  const url = buildApiUrl(hostUrl || '', OLLAMA_ENDPOINTS.CHAT);
  console.log('[Ollama Service] handleChatStream fetching from:', url);
  
  // Retry logic for first request after service worker wake-up
  let lastError: Error | undefined;
  
  // Keepalive interval to prevent service worker from sleeping during long requests
  const keepaliveInterval = setInterval(() => {
    console.log('[Ollama Service] Keepalive ping for requestId:', requestId);
  }, TIMEOUTS.KEEPALIVE_INTERVAL);
  
  for (let attempt = 0; attempt < RETRY_CONFIG.MAX_ATTEMPTS; attempt++) {
    // Create abort controller with extended timeout for model loading
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      console.log(`[Ollama Service] Chat request timeout after ${TIMEOUTS.CHAT_REQUEST / 1000}s`);
      controller.abort();
    }, TIMEOUTS.CHAT_REQUEST);
    
    try {
      const response = await fetch(url, {
        method: 'POST',
        body: JSON.stringify({
          ...request,
          stream: true,
        }),
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = `${response.status} ${response.statusText}`;
        console.error('[Ollama Service] Chat request failed:', errorText);
        
        // Send error to content script and wait for delivery before throwing
        console.log('[Ollama Service] Sending OLLAMA_STREAM_ERROR to content script, requestId:', requestId);
        await sendMessageWithErrorHandling({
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

      try {
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });

          // Process complete lines
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.trim()) {
              try {
                const parsed = JSON.parse(line);
                // Send chunk to the content script
                chrome.runtime.sendMessage({
                  type: 'OLLAMA_STREAM_CHUNK',
                  requestId: requestId,
                  response: parsed,
                }).catch(err => {
                  // Tab might be closed, ignore errors
                  if (!err.message.includes('could not establish connection')) {
                    console.error('[Ollama Service] Error sending chunk:', err);
                  }
                });

                if (parsed.done) {
                  // Send completion signal
                  await sendMessageWithErrorHandling({
                    type: 'OLLAMA_STREAM_COMPLETE',
                    requestId: requestId,
                  });
                  return;
                }
              } catch (e) {
                console.error('[Ollama Service] Error parsing JSON:', e, line);
              }
            }
          }
        }

        // Process any remaining buffer
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer);
            chrome.runtime.sendMessage({
              type: 'OLLAMA_STREAM_CHUNK',
              requestId: requestId,
              response: parsed,
            }).catch(err => {
              console.error('[Ollama Service] Error sending final chunk:', err);
            });
          } catch (e) {
            console.error('[Ollama Service] Error parsing final buffer:', e);
          }
        }
        
        // Send completion signal when stream ends naturally
        await sendMessageWithErrorHandling({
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
      console.log(`[Ollama Service] Chat attempt ${attempt + 1} failed:`, lastError.message);
      
      // Check if this was a timeout (AbortError from our timeout controller)
      const isTimeout = lastError.name === 'AbortError';
      const errorMessage = isTimeout 
        ? `Request timed out after ${TIMEOUTS.CHAT_REQUEST / 1000}s while waiting for Ollama` 
        : lastError.message || 'Chat request failed';
      
      // Send error to content script and wait for delivery
      console.log('[Ollama Service] Sending OLLAMA_STREAM_ERROR (catch block), requestId:', requestId);
      await sendMessageWithErrorHandling({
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
    const errorMessage = isTimeout 
      ? `Request timed out after ${TIMEOUTS.CHAT_REQUEST / 1000}s while waiting for Ollama` 
      : lastError.message || 'Chat request failed after retries';
    
    // Await delivery before throwing
    console.log('[Ollama Service] Sending OLLAMA_STREAM_ERROR (final), requestId:', requestId);
    await sendMessageWithErrorHandling({
      type: 'OLLAMA_STREAM_ERROR',
      requestId: requestId,
      error: errorMessage,
    });
  }
  
  throw lastError;
}

/**
 * Send Chrome message with proper error handling and delivery confirmation
 * 
 * @param message - Message to send
 */
async function sendMessageWithErrorHandling(message: any): Promise<void> {
  await chrome.runtime.sendMessage(message).then(() => {
    console.log('[Ollama Service] Message delivered successfully');
  }).catch(err => {
    console.error('[Ollama Service] Failed to send message:', err);
  });
}
