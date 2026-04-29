/**
 * Message Router
 * Handles routing of Chrome extension messages to appropriate handlers
 */

import { handleWebSearch } from './webSearchService';
import { fetchModels, checkConnection, getModelCapabilities, handleChatStream } from './ollamaService';

// Track active streaming ports to keep service worker alive
const activeStreams = new Map<string, chrome.runtime.Port>();

/**
 * Setup message listener for Chrome extension API calls
 * Routes requests through background service worker to avoid CORS issues
 */
export function setupMessageRouter(): void {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    // Web Search
    if (request.type === 'WEB_SEARCH') {
      handleWebSearch(request.query, request.maxResults, request.engine)
        .then(results => {
          sendResponse({ results });
        })
        .catch(error => {
          console.error('[Message Router] Web search error:', error);
          sendResponse({ error: error.message });
        });
      return true; // Keep message channel open for async response
    }

    // Ollama: Fetch Models
    if (request.type === 'OLLAMA_FETCH_MODELS') {
      handleFetchModels(request.hostUrl)
        .then(models => {
          sendResponse({ models });
        })
        .catch(error => {
          console.error('[Message Router] Ollama fetch models error:', error);
          sendResponse({ error: error.message });
        });
      return true;
    }

    // Ollama: Check Connection
    if (request.type === 'OLLAMA_CHECK_CONNECTION') {
      handleCheckConnection(request.hostUrl)
        .then(isConnected => {
          sendResponse({ isConnected });
        })
        .catch(error => {
          console.error('[Message Router] Ollama connection check error:', error);
          sendResponse({ error: error.message, isConnected: false });
        });
      return true;
    }

    // Ollama: Get Model Capabilities
    if (request.type === 'OLLAMA_GET_MODEL_CAPABILITIES') {
      handleGetModelCapabilities(request.modelName, request.hostUrl)
        .then(capabilities => {
          sendResponse({ capabilities });
        })
        .catch(error => {
          console.error('[Message Router] Ollama model capabilities error:', error);
          sendResponse({ error: error.message });
        });
      return true;
    }

    // Ollama: Chat Stream
    if (request.type === 'OLLAMA_CHAT_STREAM') {
      handleChatStream(request.request, request.hostUrl, sender.tab?.id, request.requestId)
        .catch(async error => {
          console.error('[Message Router] Ollama chat stream error:', error);
          await chrome.runtime.sendMessage({
            type: 'OLLAMA_STREAM_ERROR',
            requestId: request.requestId,
            error: error.message,
          }).catch(err => {
            console.error('[Message Router] Failed to send final error:', err);
          });
        });
      // Immediately acknowledge receipt
      sendResponse({ started: true });
      return true;
    }

    // Unknown message type
    console.warn('[Message Router] Unknown message type:', request.type);
    sendResponse({ error: 'Unknown message type' });
    return false;
  });

  // Handle long-lived port connections for streaming
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name.startsWith('ollama-stream-')) {
      const requestId = port.name.replace('ollama-stream-', '');
      console.log('[Message Router] Port connected for streaming:', requestId);
      
      // Store the port to keep service worker alive
      activeStreams.set(requestId, port);
      
      // Handle port disconnection
      port.onDisconnect.addListener(() => {
        console.log('[Message Router] Port disconnected for streaming:', requestId);
        activeStreams.delete(requestId);
      });
    }
  });
}

/**
 * Fetch available models from Ollama
 * Wrapper function for message handler
 */
async function handleFetchModels(hostUrl?: string) {
  return await fetchModels(hostUrl);
}

/**
 * Check if Ollama service is available
 * Wrapper function for message handler
 */
async function handleCheckConnection(hostUrl?: string) {
  return await checkConnection(hostUrl);
}

/**
 * Get model capabilities
 * Wrapper function for message handler
 */
async function handleGetModelCapabilities(modelName: string, hostUrl?: string) {
  return await getModelCapabilities(modelName, hostUrl);
}
