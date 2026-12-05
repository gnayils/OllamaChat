/**
 * Message Router
 *
 * The only bridge between the page and the service worker. Each request type
 * has exactly one handler; the dispatch switch is exhaustive, so adding a
 * request to the protocol without handling it fails type-checking.
 */

import * as ollamaApi from '../api/ollama/client';
import { searchDuckDuckGo } from '../api/search/duckduckgo';
import { searchBing } from '../api/search/bing';
import { SEARCH_CONFIG } from '../constants/search';
import { isOversizeRejection } from '../shared/embedContract';
import { sendStreamMessage } from '../shared/messaging';
import { handleChatStream, handleModelPull } from './ollamaService';
import { extractTabContent, listTabs } from './tabs';
import type { ExtensionRequest } from '../shared/messaging';
import type { SearchEngine } from '../types/search';
import { logger } from '../utils/logger';

// Abort controllers for in-flight streams and pulls, keyed by requestId. The
// page's port disconnecting is the cancel signal.
const streamControllers = new Map<string, AbortController>();

type RequestOf<K extends ExtensionRequest['type']> = Extract<ExtensionRequest, { type: K }>;

type Handler<K extends ExtensionRequest['type']> = (
  request: RequestOf<K>,
  sender: chrome.runtime.MessageSender
) => Promise<unknown> | unknown;

const handlers: { [K in ExtensionRequest['type']]: Handler<K> } = {
  WEB_SEARCH: async ({ query, maxResults, engine }) => {
    const searchEngine: SearchEngine = (engine as SearchEngine) || SEARCH_CONFIG.DEFAULT_ENGINE;

    try {
      const results =
        searchEngine === 'bing'
          ? await searchBing(query, maxResults)
          : await searchDuckDuckGo(query, maxResults);
      return { results };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(
        `Web search failed: ${errorMessage}. ${searchEngine === 'bing' ? 'Bing' : 'DuckDuckGo'} may be blocking automated requests. Please try again later or use a different search query.`
      );
    }
  },

  OLLAMA_FETCH_MODELS: async ({ hostUrl }) => ({
    models: await ollamaApi.fetchModels(hostUrl || ''),
  }),

  OLLAMA_CHECK_CONNECTION: async ({ hostUrl }) => ({
    isConnected: await ollamaApi.checkConnection(hostUrl || ''),
  }),

  OLLAMA_GET_MODEL_CAPABILITIES: async ({ modelName, hostUrl }) => ({
    capabilities: await ollamaApi.getModelCapabilities(modelName, hostUrl || ''),
  }),

  OLLAMA_CHAT_STREAM: ({ request: chatRequest, hostUrl, requestId }) => {
    logger.log('[Message Router] OLLAMA_CHAT_STREAM received, requestId:', requestId);

    const controller = new AbortController();
    streamControllers.set(requestId, controller);

    // Fire-and-forget: chat chunks, completion and failures all travel on the
    // stream channel. A rejection here is a bug, not a request failure.
    handleChatStream(chatRequest, hostUrl, requestId, controller.signal)
      .catch(async (error) => {
        logger.error('[Message Router] Ollama chat stream error:', error);
        await sendStreamMessage({
          type: 'OLLAMA_STREAM_ERROR',
          requestId,
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => streamControllers.delete(requestId));

    return { started: true };
  },

  OLLAMA_EMBED: async ({ model, input, hostUrl }) => ({
    embeddings: await ollamaApi.embedBatch(
      Array.isArray(input) ? input : [input],
      model,
      hostUrl || ''
    ),
  }),

  OLLAMA_PULL: ({ model, hostUrl, requestId }) => {
    logger.log('[Message Router] OLLAMA_PULL received, model:', model, 'requestId:', requestId);

    const controller = new AbortController();
    streamControllers.set(requestId, controller);

    // Fire-and-forget: a pull runs for minutes, far past the message timeout.
    // Port disconnect aborts the controller, and Ollama resumes the download.
    handleModelPull(model, hostUrl, requestId, controller.signal)
      .catch(async (error) => {
        logger.error('[Message Router] Ollama pull error:', error);
        await sendStreamMessage({
          type: 'OLLAMA_PULL_ERROR',
          requestId,
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => streamControllers.delete(requestId));

    return { started: true };
  },

  TAB_QUERY: async ({ filter }) => ({ tabs: await listTabs(filter) }),

  TAB_CONTENT: async ({ tabId }) => extractTabContent(tabId),
};

/**
 * Route one request to its handler. The switch exists solely so TypeScript can
 * correlate `request.type` with the handler's argument; it contains no logic.
 */
function dispatch(
  request: ExtensionRequest,
  sender: chrome.runtime.MessageSender
): Promise<unknown> | unknown {
  switch (request.type) {
    case 'WEB_SEARCH':
      return handlers.WEB_SEARCH(request, sender);
    case 'OLLAMA_FETCH_MODELS':
      return handlers.OLLAMA_FETCH_MODELS(request, sender);
    case 'OLLAMA_CHECK_CONNECTION':
      return handlers.OLLAMA_CHECK_CONNECTION(request, sender);
    case 'OLLAMA_GET_MODEL_CAPABILITIES':
      return handlers.OLLAMA_GET_MODEL_CAPABILITIES(request, sender);
    case 'OLLAMA_CHAT_STREAM':
      return handlers.OLLAMA_CHAT_STREAM(request, sender);
    case 'OLLAMA_EMBED':
      return handlers.OLLAMA_EMBED(request, sender);
    case 'OLLAMA_PULL':
      return handlers.OLLAMA_PULL(request, sender);
    case 'TAB_QUERY':
      return handlers.TAB_QUERY(request, sender);
    case 'TAB_CONTENT':
      return handlers.TAB_CONTENT(request, sender);
  }
}

const REQUEST_TYPES = new Set<string>(Object.keys(handlers));

function isExtensionRequest(message: unknown): message is ExtensionRequest {
  if (typeof message !== 'object' || message === null) return false;
  const type = (message as { type?: unknown }).type;
  return typeof type === 'string' && REQUEST_TYPES.has(type);
}

export function setupMessageRouter(): void {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isExtensionRequest(message)) {
      logger.warn('[Message Router] Unknown message:', message);
      sendResponse({ error: 'Unknown message type' });
      return false;
    }

    Promise.resolve(dispatch(message, sender))
      .then((response) => sendResponse(response))
      .catch((error) => {
        // `/api/embed` with `truncate:false` refuses an input past the model's
        // window; the page splits the child and retries. The router is only the
        // transport, so a handled refusal is not a routing failure.
        if (message.type === 'OLLAMA_EMBED' && isOversizeRejection(error)) {
          logger.warn(`[Message Router] ${message.type} refused as oversize; the page will split it and retry`);
        } else {
          logger.error(`[Message Router] ${message.type} error:`, error);
        }
        sendResponse({ error: error instanceof Error ? error.message : String(error) });
      });

    return true; // Keep the message channel open for the async response.
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (!port.name.startsWith('ollama-stream-')) return;

    const requestId = port.name.replace('ollama-stream-', '');
    logger.log('[Message Router] Port connected for streaming:', requestId);

    // The page pings to keep the worker alive; receiving them is the whole point.
    port.onMessage.addListener(() => {});

    port.onDisconnect.addListener(() => {
      logger.log('[Message Router] Port disconnected for streaming:', requestId);
      streamControllers.get(requestId)?.abort();
      streamControllers.delete(requestId);
    });
  });
}
