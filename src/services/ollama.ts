export interface ChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  images?: string[];
  name?: string;
  tool_calls?: ToolCall[];
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  think?: boolean | 'low' | 'medium' | 'high';
  tools?: Tool[];
}

export interface ChatResponse {
  model: string;
  created_at: string;
  message: ChatMessage & { thinking?: string; tool_calls?: ToolCall[] };
  done: boolean;
}

import type { Tool, ToolCall } from '../types';

/**
 * Fetch available models from Ollama
 */
export async function fetchModels(hostUrl?: string): Promise<Array<{ name: string; model: string; modified_at: string; size: number; digest: string; details: any }>> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: 'OLLAMA_FETCH_MODELS', hostUrl },
      (response: { models?: any[]; error?: string }) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (response?.error) {
          reject(new Error(response.error));
          return;
        }
        resolve(response.models || []);
      }
    );
  });
}

/**
 * Send chat message to Ollama with streaming support
 */
export async function* chatStream(
  request: ChatRequest,
  hostUrl?: string
): AsyncGenerator<ChatResponse, void, unknown> {
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  
  // Create a queue to buffer incoming chunks
  const chunkQueue: Array<ChatResponse | { done: true }> = [];
  const yieldedChunks = new Set<string>(); // Track yielded chunk IDs to avoid duplicates
  let error: Error | null = null;
  let isComplete = false;
  let lastActivityTime = Date.now();

  // Set up listener for streaming responses
  const messageListener = (message: any) => {
    console.log('[Ollama] Received message:', message.type, 'requestId:', message.requestId, 'expected:', requestId);
    if (message.requestId !== requestId) return;

    if (message.type === 'OLLAMA_STREAM_CHUNK') {
      console.log('[Ollama] Received stream chunk');
      chunkQueue.push(message.response);
      lastActivityTime = Date.now();
      if (message.response.done) {
        isComplete = true;
      }
    } else if (message.type === 'OLLAMA_STREAM_ERROR') {
      console.error('[Ollama] Received OLLAMA_STREAM_ERROR:', message.error);
      error = new Error(message.error);
      lastActivityTime = Date.now();
      // Don't set isComplete here - let the loop throw the error on next iteration
    } else if (message.type === 'OLLAMA_STREAM_COMPLETE') {
      console.log('[Ollama] Received OLLAMA_STREAM_COMPLETE');
      isComplete = true;
      lastActivityTime = Date.now();
    }
  };

  console.log('[Ollama] Adding message listener for requestId:', requestId);
  chrome.runtime.onMessage.addListener(messageListener);

  // Establish a long-lived port connection to keep service worker alive
  console.log('[Ollama] Establishing port connection for streaming');
  const port = chrome.runtime.connect({ name: `ollama-stream-${requestId}` });
  
  // Start the stream via background worker (no callback needed for streaming)
  console.log('[Ollama] Sending OLLAMA_CHAT_STREAM message to background');
  chrome.runtime.sendMessage({
    type: 'OLLAMA_CHAT_STREAM',
    request,
    hostUrl,
    requestId,
  }, () => {
    // Ignore errors from initial message - streaming errors are handled separately
    console.log('[Ollama] OLLAMA_CHAT_STREAM message sent');
  });

  try {
    // Poll for chunks until complete
    while (!isComplete) {
      // Check for error first before waiting for chunks
      if (error !== null) {
        const err = error as Error;
        console.log('[Ollama] Throwing error from polling loop:', err.message);
        throw err;
      }
      
      // Check for inactivity timeout (3 minutes without any activity)
      const inactivityTimeout = 180000; // 3 minutes
      const timeSinceLastActivity = Date.now() - lastActivityTime;
      if (timeSinceLastActivity > inactivityTimeout) {
        console.log('[Ollama] Inactivity timeout detected, throwing error');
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
    // Clean up listener and port
    chrome.runtime.onMessage.removeListener(messageListener);
    port.disconnect();
    console.log('[Ollama] Cleaned up message listener and port');
  }
}



/**
 * Check if Ollama service is available
 */
export async function checkOllamaConnection(hostUrl?: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(
        { type: 'OLLAMA_CHECK_CONNECTION', hostUrl },
        (response) => {
          if (chrome.runtime.lastError) {
            console.error('Connection check failed:', chrome.runtime.lastError.message);
            resolve(false);
            return;
          }
          if (response?.error) {
            console.error('Connection check error:', response.error);
            resolve(false);
            return;
          }
          resolve(response?.isConnected || false);
        }
      );
    } catch (error) {
      console.error('Failed to send connection check message:', error);
      resolve(false);
    }
  });
}

/**
 * Get model details and check if it supports images
 */
export async function getModelCapabilities(modelName: string, hostUrl?: string): Promise<{
  supportsImages: boolean;
  supportsTools: boolean;
  supportsThinking: boolean;
  template?: string;
}> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: 'OLLAMA_GET_MODEL_CAPABILITIES', modelName, hostUrl },
      (response: { capabilities?: { supportsImages: boolean; supportsTools: boolean; supportsThinking: boolean }; error?: string }) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (response?.error) {
          reject(new Error(response.error));
          return;
        }
        resolve(response.capabilities || {
          supportsImages: false,
          supportsTools: false,
          supportsThinking: false,
        });
      }
    );
  });
}
