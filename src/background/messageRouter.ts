/**
 * Message Router
 * Registry-based routing of Chrome extension messages to appropriate handlers
 */

import * as ollamaApi from '../api/ollama/client';
import { searchDuckDuckGo } from '../api/search/duckduckgo';
import { searchBing } from '../api/search/bing';
import { SEARCH_CONFIG } from '../constants/search';
import { handleChatStream } from './ollamaService';
import type { ExtensionRequest, MessageHandler } from '../shared/messaging';
import type { SearchEngine } from '../types/search';

// Track active streaming ports and abort controllers
const activeStreams = new Map<string, chrome.runtime.Port>();
const streamControllers = new Map<string, AbortController>();

// Registry of message type -> handler
const messageHandlers = new Map<string, MessageHandler>();

// ---------------------------------------------------------------------------
// Register handlers
// ---------------------------------------------------------------------------

messageHandlers.set('WEB_SEARCH', async (request) => {
  const { query, maxResults, engine } = request as Extract<ExtensionRequest, { type: 'WEB_SEARCH' }>;
  const searchEngine = (engine as SearchEngine) || SEARCH_CONFIG.DEFAULT_ENGINE;

  try {
    let results;
    if (searchEngine === 'bing') {
      results = await searchBing(query, maxResults);
    } else {
      results = await searchDuckDuckGo(query, maxResults);
    }
    return { results };
  } catch (error) {
    console.error(`[Web Search] ${searchEngine} search failed:`, error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(
      `Web search failed: ${errorMessage}. ${searchEngine === 'bing' ? 'Bing' : 'DuckDuckGo'} may be blocking automated requests. Please try again later or use a different search query.`
    );
  }
});

messageHandlers.set('OLLAMA_FETCH_MODELS', async (request) => {
  const { hostUrl } = request as Extract<ExtensionRequest, { type: 'OLLAMA_FETCH_MODELS' }>;
  const models = await ollamaApi.fetchModels(hostUrl || '');
  return { models };
});

messageHandlers.set('OLLAMA_CHECK_CONNECTION', async (request) => {
  const { hostUrl } = request as Extract<ExtensionRequest, { type: 'OLLAMA_CHECK_CONNECTION' }>;
  const isConnected = await ollamaApi.checkConnection(hostUrl || '');
  return { isConnected };
});

messageHandlers.set('OLLAMA_GET_MODEL_CAPABILITIES', async (request) => {
  const { modelName, hostUrl } = request as Extract<ExtensionRequest, { type: 'OLLAMA_GET_MODEL_CAPABILITIES' }>;
  const capabilities = await ollamaApi.getModelCapabilities(modelName, hostUrl || '');
  return { capabilities };
});

messageHandlers.set('OLLAMA_CHAT_STREAM', async (request, sender) => {
  const { request: chatRequest, hostUrl, requestId } = request as Extract<ExtensionRequest, { type: 'OLLAMA_CHAT_STREAM' }>;

  const controller = new AbortController();
  streamControllers.set(requestId, controller);

  // Fire-and-forget stream handling; errors are sent via stream messages
  handleChatStream(chatRequest, hostUrl, sender.tab?.id, requestId, controller.signal).catch(async (error) => {
    console.error('[Message Router] Ollama chat stream error:', error);
    streamControllers.delete(requestId);
    const { sendStreamMessage } = await import('../shared/messaging');
    await sendStreamMessage({
      type: 'OLLAMA_STREAM_ERROR',
      requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  });

  return { started: true };
});

// ---------------------------------------------------------------------------
// Setup listeners
// ---------------------------------------------------------------------------

export function setupMessageRouter(): void {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    const handler = messageHandlers.get(request.type);

    if (!handler) {
      console.warn('[Message Router] Unknown message type:', request.type);
      sendResponse({ error: 'Unknown message type' });
      return false;
    }

    Promise.resolve(handler(request as ExtensionRequest, sender))
      .then((response) => sendResponse(response))
      .catch((error) => {
        console.error(`[Message Router] ${request.type} error:`, error);
        sendResponse({ error: error instanceof Error ? error.message : String(error) });
      });

    return true; // Keep message channel open for async response
  });

  // Handle long-lived port connections for streaming keepalive
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name.startsWith('ollama-stream-')) {
      const requestId = port.name.replace('ollama-stream-', '');
      console.log('[Message Router] Port connected for streaming:', requestId);

      activeStreams.set(requestId, port);

      // Handle port messages (keepalive)
      port.onMessage.addListener((message) => {
        // Ignore keepalive messages, just keep the port active
        if (message.type === 'keepalive') {
          // Port is alive, no action needed
        }
      });

      port.onDisconnect.addListener(() => {
        console.log('[Message Router] Port disconnected for streaming:', requestId);
        activeStreams.delete(requestId);
        const controller = streamControllers.get(requestId);
        if (controller) {
          controller.abort();
          streamControllers.delete(requestId);
        }
      });
    }
  });
}
