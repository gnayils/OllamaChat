/**
 * Ollama API Client
 * Handles direct API calls to Ollama server
 */

import { OLLAMA_ENDPOINTS } from '../../constants/ollama';
import { TIMEOUTS } from '../../constants/timeouts';
import { buildApiUrl, safeFetch } from '../utils';
import { logger } from '../../utils/logger';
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
export async function fetchModels(hostUrl: string, timeoutMs = TIMEOUTS.API_DEFAULT): Promise<ModelInfo[]> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.MODELS);
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const response = await safeFetch(url, {
      method: 'GET',
      signal: controller.signal,
    });

    const data: ModelsResponse = await response.json();
    return data.models || [];
  } finally {
    clearTimeout(timeoutId);
  }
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
  hostUrl: string,
  timeoutMs = TIMEOUTS.API_DEFAULT
): Promise<ModelCapabilities> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.SHOW_MODEL);
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const response = await safeFetch(url, {
      method: 'POST',
      body: JSON.stringify({ name: modelName }),
      signal: controller.signal,
    });

    const data: ShowModelResponse = await response.json();
    
    // Get capabilities from Ollama API response
    const capabilities = data.capabilities || [];
    const supportsImages = capabilities.includes('vision');
    const supportsTools = capabilities.includes('tools');
    const supportsThinking = capabilities.includes('thinking');
    
    // Extract context length from model_info
    // Look for any field ending with .context_length (model-specific)
    let contextLength: number | undefined;
    if (data.model_info) {
      const contextLengthKey = Object.keys(data.model_info).find(key => 
        key.endsWith('.context_length')
      );
      if (contextLengthKey) {
        contextLength = data.model_info[contextLengthKey] as number;
      }
    }

    logger.log(`[Ollama API] Model capabilities for ${modelName}:`, { 
      supportsImages, 
      supportsTools, 
      supportsThinking,
      capabilities,
      contextLength
    });

    return { 
      supportsImages, 
      supportsTools, 
      supportsThinking,
      capabilities,
      contextLength
    };
  } finally {
    clearTimeout(timeoutId);
  }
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
