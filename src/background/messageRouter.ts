/**
 * Message Router
 * Registry-based routing of Chrome extension messages to appropriate handlers
 */

import * as ollamaApi from '../api/ollama/client';
import { searchDuckDuckGo } from '../api/search/duckduckgo';
import { searchBing } from '../api/search/bing';
import { SEARCH_CONFIG } from '../constants/search';
import { isOversizeRejection } from '../shared/embedContract';
import { handleChatStream, handleModelPull } from './ollamaService';
import type { ExtensionRequest, MessageHandler } from '../shared/messaging';
import type { SearchEngine } from '../types/search';
import { logger } from '../utils/logger';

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
    logger.error(`[Web Search] ${searchEngine} search failed:`, error);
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

  logger.log('[Message Router] OLLAMA_CHAT_STREAM received, requestId:', requestId);
  logger.log('[Message Router] Model:', chatRequest.model);
  logger.log('[Message Router] Host URL:', hostUrl || 'default');
  logger.log('[Message Router] Sender tab ID:', sender.tab?.id);

  const controller = new AbortController();
  streamControllers.set(requestId, controller);

  // Fire-and-forget stream handling; errors are sent via stream messages
  handleChatStream(chatRequest, hostUrl, sender.tab?.id, requestId, controller.signal).catch(async (error) => {
    logger.error('[Message Router] Ollama chat stream error:', error);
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

messageHandlers.set('OLLAMA_EMBED', async (request) => {
  const { model, input, hostUrl } = request as Extract<ExtensionRequest, { type: 'OLLAMA_EMBED' }>;
  const embeddings = await ollamaApi.embedBatch(
    Array.isArray(input) ? input : [input],
    model,
    hostUrl || ''
  );
  return { embeddings };
});

messageHandlers.set('OLLAMA_PULL', async (request) => {
  const { model, hostUrl, requestId } = request as Extract<ExtensionRequest, { type: 'OLLAMA_PULL' }>;

  logger.log('[Message Router] OLLAMA_PULL received, model:', model, 'requestId:', requestId);

  const controller = new AbortController();
  streamControllers.set(requestId, controller);

  // Fire-and-forget: a pull runs for minutes, far past the 30s message timeout.
  // Port disconnect aborts the controller, and Ollama resumes the download.
  handleModelPull(model, hostUrl, requestId, controller.signal).catch(async (error) => {
    logger.error('[Message Router] Ollama pull error:', error);
    streamControllers.delete(requestId);
    const { sendStreamMessage } = await import('../shared/messaging');
    await sendStreamMessage({
      type: 'OLLAMA_PULL_ERROR',
      requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  });

  return { started: true };
});

messageHandlers.set('TAB_QUERY', async (request) => {
  const { filter } = request as Extract<ExtensionRequest, { type: 'TAB_QUERY' }>;
  
  try {
    const tabs = await chrome.tabs.query({});
    
    // List of protocols that should be excluded (non-web pages)
    const excludedProtocols = [
      'chrome://',
      'chrome-extension://',
      'about:',
      'edge://',
      'data:',
      'javascript:',
      'file://'
    ];
    
    let filteredTabs = tabs
      .filter(tab => tab.id && tab.title && tab.url)
      .filter(tab => !excludedProtocols.some(protocol => tab.url!.startsWith(protocol)))
      .map(tab => ({
        id: tab.id!,
        title: tab.title!,
        url: tab.url!,
        favIconUrl: tab.favIconUrl
      }));
    
    if (filter) {
      const lowerFilter = filter.toLowerCase();
      filteredTabs = filteredTabs.filter(tab => 
        tab.title.toLowerCase().includes(lowerFilter) ||
        tab.url.toLowerCase().includes(lowerFilter)
      );
    }
    
    return { tabs: filteredTabs };
  } catch (error) {
    logger.error('[Tab Query] Failed to query tabs:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Failed to query tabs: ${errorMessage}`);
  }
});

messageHandlers.set('TAB_CONTENT', async (request) => {
  const { tabId } = request as Extract<ExtensionRequest, { type: 'TAB_CONTENT' }>;
  
  try {
    // Extract content from the specified tab using simplified HTML cleaning strategy
    // IMPORTANT: Work on a clone to avoid modifying the actual page
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        // Step 1: Clone the entire document body to avoid modifying the actual page
        const bodyClone = document.body.cloneNode(true) as HTMLElement;
        
        // Step 2: Remove all non-visual elements from the clone
        const elementsToRemove = bodyClone.querySelectorAll(
          'script, style, noscript, iframe, svg, canvas, object, embed, img, ' +
          'nav, footer, aside, header:not(article header), .sidebar, .navigation, .menu, .toolbar'
        );
        elementsToRemove.forEach(el => el.remove());
        
        // Step 3: Remove form elements and interactive UI components
        const formElements = bodyClone.querySelectorAll('form, button, input, select, textarea');
        formElements.forEach(el => el.remove());
        
        // Step 4: Remove hidden elements
        const allElements = bodyClone.querySelectorAll('*');
        allElements.forEach(el => {
          const computedStyle = window.getComputedStyle(el);
          if (computedStyle.display === 'none' || computedStyle.visibility === 'hidden') {
            el.remove();
          }
        });
        
        // Step 5: Strip all attributes from remaining tags
        const remainingElements = bodyClone.querySelectorAll('*');
        remainingElements.forEach(el => {
          // Remove all attributes (including href from links)
          while (el.attributes.length > 0) {
            el.removeAttribute(el.attributes[0].name);
          }
        });
        
        // Step 6: Remove HTML comments
        const walker = document.createTreeWalker(
          bodyClone,
          NodeFilter.SHOW_COMMENT,
          null
        );
        
        const commentsToRemove: Comment[] = [];
        let commentNode = walker.nextNode() as Comment | null;
        while (commentNode) {
          commentsToRemove.push(commentNode);
          commentNode = walker.nextNode() as Comment | null;
        }
        
        commentsToRemove.forEach(comment => {
          if (comment.parentNode) {
            comment.parentNode.removeChild(comment);
          }
        });
        
        // Step 7: Remove empty tags (tags with no text content and no child elements)
        // Iterate multiple times to catch nested empty tags
        for (let iteration = 0; iteration < 5; iteration++) {
          const allElements = Array.from(bodyClone.querySelectorAll('*'));
          let removedCount = 0;
          
          allElements.forEach(el => {
            // Skip void elements that are naturally empty
            const voidElements = ['br', 'hr', 'img', 'input', 'meta', 'link'];
            if (voidElements.includes(el.tagName.toLowerCase())) {
              return;
            }
            
            // Check if element is empty (no text content and no child elements)
            const textContent = el.textContent?.trim() || '';
            const hasChildElements = el.children.length > 0;
            
            if (!textContent && !hasChildElements) {
              if (el.parentNode) {
                el.parentNode.removeChild(el);
                removedCount++;
              }
            }
          });
          
          // If no elements were removed in this iteration, we're done
          if (removedCount === 0) {
            break;
          }
        }
        
        // Step 8: Get the cleaned HTML
        const cleanedHTML = bodyClone.innerHTML;
        
        // Step 9: Remove all HTML tags, keeping only text content
        const textContent = cleanedHTML.replace(/<[^>]*>/g, ' ');
        
        // Step 10: Decode HTML entities (e.g., &amp; -> &, &nbsp; -> space)
        const decodeHTMLEntities = (text: string): string => {
          const textarea = document.createElement('textarea');
          textarea.innerHTML = text;
          return textarea.value;
        };
        const decodedText = decodeHTMLEntities(textContent);
        
        // Step 11: Clean up whitespace - replace multiple spaces/newlines with single space
        const cleanedText = decodedText
          .replace(/\s{2,}/g, '\n')  // Replace multiple whitespace with single line break
          .trim();
        
        // Step 12: Limit length to prevent excessive data
        const finalContent = cleanedText.substring(0, 102400);
        
        return {
          title: document.title,
          url: window.location.href,
          content: finalContent
        };
      }
    });
    
    if (results && results[0] && results[0].result) {
      return results[0].result as { title: string; url: string; content: string };
    }
    
    throw new Error('Failed to extract tab content');
  } catch (error) {
    logger.error('[Tab Content] Failed to extract content:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Failed to extract tab content: ${errorMessage}`);
  }
});

// ---------------------------------------------------------------------------
// Setup listeners
// ---------------------------------------------------------------------------

export function setupMessageRouter(): void {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    const handler = messageHandlers.get(request.type);

    if (!handler) {
      logger.warn('[Message Router] Unknown message type:', request.type);
      sendResponse({ error: 'Unknown message type' });
      return false;
    }

    Promise.resolve(handler(request as ExtensionRequest, sender))
      .then((response) => sendResponse(response))
      .catch((error) => {
        // `/api/embed` with `truncate:false` answers an input past the model's
        // window with this, and the page splits the child and retries — the router
        // is only the transport. Logging a handled refusal as a routing failure
        // made a working index look like a broken extension.
        if (request.type === 'OLLAMA_EMBED' && isOversizeRejection(error)) {
          logger.warn(`[Message Router] ${request.type} refused as oversize; the page will split it and retry`);
        } else {
          logger.error(`[Message Router] ${request.type} error:`, error);
        }
        sendResponse({ error: error instanceof Error ? error.message : String(error) });
      });

    return true; // Keep message channel open for async response
  });

  // Handle long-lived port connections for streaming keepalive
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name.startsWith('ollama-stream-')) {
      const requestId = port.name.replace('ollama-stream-', '');
      logger.log('[Message Router] Port connected for streaming:', requestId);

      activeStreams.set(requestId, port);

      // Handle port messages (keepalive)
      port.onMessage.addListener((message) => {
        // Ignore keepalive messages, just keep the port active
        if (message.type === 'keepalive') {
          // Port is alive, no action needed
        }
      });

      port.onDisconnect.addListener(() => {
        logger.log('[Message Router] Port disconnected for streaming:', requestId);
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
