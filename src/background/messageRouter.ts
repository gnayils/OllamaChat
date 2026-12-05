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
import { streamRequestId } from '../shared/streamPort';
import { handleChatStream, handleModelPull } from './ollamaService';
import { StreamJobs } from './streamJobs';
import { extractTabContent, listTabs } from './tabs';
import type { ExtensionRequest, ResponseByRequestType } from '../shared/messaging';
import type { SearchEngine, SearchResult } from '../types/search';
import { logger } from '../utils/logger';
import { errorMessage } from '../utils/errors';

// Stream jobs live until their port disconnects; the map is owned by StreamJobs.
const streamJobs = new StreamJobs();

/**
 * One entry per engine: the parser and the name its failure copy uses. The
 * record makes the vocabulary exhaustive — a third engine fails type-checking
 * until it is handled here.
 */
const SEARCH_ENGINES: Record<
  SearchEngine,
  { label: string; search: (query: string, maxResults: number) => Promise<SearchResult[]> }
> = {
  bing: { label: 'Bing', search: searchBing },
  duckduckgo: { label: 'DuckDuckGo', search: searchDuckDuckGo },
};

type RequestOf<K extends ExtensionRequest['type']> = Extract<ExtensionRequest, { type: K }>;

type Handler<K extends ExtensionRequest['type']> = (
  request: RequestOf<K>,
  sender: chrome.runtime.MessageSender
) => Promise<ResponseByRequestType[K]> | ResponseByRequestType[K];

const handlers: { [K in ExtensionRequest['type']]: Handler<K> } = {
  WEB_SEARCH: async ({ query, maxResults, engine }) => {
    const { label, search } = SEARCH_ENGINES[engine || SEARCH_CONFIG.DEFAULT_ENGINE];

    try {
      return { results: await search(query, maxResults) };
    } catch (error) {
      const message = errorMessage(error, 'Unknown error');
      throw new Error(
        `Web search failed: ${message}. ${label} may be blocking automated requests. Please try again later or use a different search query.`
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

    return streamJobs.start(
      requestId,
      (signal) => handleChatStream(chatRequest, hostUrl, requestId, signal),
      async (error) => {
        logger.error('[Message Router] Ollama chat stream error:', error);
        await sendStreamMessage({
          type: 'OLLAMA_STREAM_ERROR',
          requestId,
          error: errorMessage(error),
        });
      }
    );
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

    return streamJobs.start(
      requestId,
      (signal) => handleModelPull(model, hostUrl, requestId, signal),
      async (error) => {
        logger.error('[Message Router] Ollama pull error:', error);
        await sendStreamMessage({
          type: 'OLLAMA_PULL_ERROR',
          requestId,
          error: errorMessage(error),
        });
      }
    );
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
        sendResponse({ error: errorMessage(error) });
      });

    return true; // Keep the message channel open for the async response.
  });

  chrome.runtime.onConnect.addListener((port) => {
    const requestId = streamRequestId(port.name);
    if (requestId === null) return;
    logger.log('[Message Router] Port connected for streaming:', requestId);

    // The page pings to keep the worker alive; receiving them is the whole point.
    port.onMessage.addListener(() => {});

    port.onDisconnect.addListener(() => {
      logger.log('[Message Router] Port disconnected for streaming:', requestId);
      streamJobs.cancel(requestId);
    });
  });
}
