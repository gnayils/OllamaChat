/**
 * Ollama API Client
 * Handles direct API calls to Ollama server
 */

import { OLLAMA_ENDPOINTS } from '../../constants/ollama';
import { TIMEOUTS } from '../../constants/timeouts';
import { buildApiUrl } from '../utils';
import type {
  ChatRequest,
  ChatResponse,
  ModelInfo,
  ModelsResponse,
  ShowModelResponse,
  ModelCapabilities,
} from '../../types';

/**
 * Fetch available models from Ollama
 */
export async function fetchModels(hostUrl: string): Promise<ModelInfo[]> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.MODELS);
  const response = await fetch(url, {
    method: 'GET',
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch models: ${response.status} ${response.statusText}`);
  }

  const data: ModelsResponse = await response.json();
  return data.models || [];
}

/**
 * Check if Ollama service is available
 */
export async function checkConnection(hostUrl: string): Promise<boolean> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.MODELS);
  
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
    console.error('[Ollama API] Connection check failed:', error);
    return false;
  }
}

/**
 * Get model capabilities using Ollama API
 * Uses the /api/show endpoint to determine actual model capabilities
 */
export async function getModelCapabilities(
  modelName: string,
  hostUrl: string
): Promise<ModelCapabilities> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.SHOW_MODEL);
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({ name: modelName }),
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch model details: ${response.status} ${response.statusText}`);
  }

  const data: ShowModelResponse = await response.json();
  
  // Get capabilities from Ollama API response
  const capabilities = data.capabilities || [];
  const supportsImages = capabilities.includes('vision');
  const supportsTools = capabilities.includes('tools');
  const supportsThinking = capabilities.includes('thinking');

  console.log(`[Ollama API] Model capabilities for ${modelName}:`, { 
    supportsImages, 
    supportsTools, 
    supportsThinking 
  });

  return { supportsImages, supportsTools, supportsThinking };
}

/**
 * Send chat request with streaming response
 * Returns a ReadableStream for processing chunks
 */
export async function streamChat(
  request: ChatRequest,
  hostUrl: string,
  signal?: AbortSignal
): Promise<Response> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.CHAT);

  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({
      ...request,
      stream: true,
    }),
    signal,
  });

  if (!response.ok) {
    const errorText = `${response.status} ${response.statusText}`;
    throw new Error(`Chat request failed: ${errorText}`);
  }

  if (!response.body) {
    throw new Error('No response body from Ollama server');
  }

  return response;
}

/**
 * Process streaming response and yield parsed chunks
 */
export async function* parseStreamChunks(
  response: Response
): AsyncGenerator<ChatResponse, void, unknown> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();

  try {
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        // Process any remaining buffer
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer);
            yield parsed;
          } catch (e) {
            console.error('[Ollama API] Error parsing final buffer:', e);
          }
        }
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
            yield parsed;
            
            if (parsed.done) {
              return;
            }
          } catch (e) {
            console.error('[Ollama API] Error parsing JSON:', e, line);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
