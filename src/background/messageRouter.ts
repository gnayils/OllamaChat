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
    console.error('[Tab Query] Failed to query tabs:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Failed to query tabs: ${errorMessage}`);
  }
});

messageHandlers.set('TAB_CONTENT', async (request) => {
  const { tabId } = request as Extract<ExtensionRequest, { type: 'TAB_CONTENT' }>;
  
  try {
    // Extract content from the specified tab using enhanced readability-inspired algorithm
    // IMPORTANT: Work on a clone to avoid modifying the actual page
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        // Helper function to extract text from Shadow DOM
        const getTextFromShadowDOM = (element: Element): string[] => {
          const texts: string[] = [];
          if ((element as any).shadowRoot) {
            const shadowContent = (element as any).shadowRoot.textContent;
            if (shadowContent && shadowContent.trim()) {
              texts.push(shadowContent.trim());
            }
          }
          return texts;
        };

        // Try multiple strategies to find main content area
        let contentContainer: Element | null = null;
        
        // Strategy 1: Check for Reddit-specific structures
        const redditPost = document.querySelector('shreddit-post, [data-testid="post-container"], .Post, .rpBJOHq2PR60pnwJlUyP0');
        const redditComments = document.querySelector('shreddit-comment-tree, #comment-tree, .commentarea');
        
        if (redditPost || redditComments) {
          // Create a wrapper to combine post and comments
          const wrapper = document.createElement('div');
          if (redditPost) {
            const clone = redditPost.cloneNode(true) as Element;
            wrapper.appendChild(clone);
          }
          if (redditComments) {
            const clone = redditComments.cloneNode(true) as Element;
            wrapper.appendChild(clone);
          }
          contentContainer = wrapper;
        }
        
        // Strategy 2: Traditional semantic containers
        if (!contentContainer) {
          contentContainer = document.querySelector('article, main, [role="main"], .content, .post, .article, #content, #main');
        }
        
        // Strategy 3: Score potential content containers
        if (!contentContainer) {
          const candidates = document.querySelectorAll('div, section, [class*="content"], [class*="article"], [class*="post"], [class*="thread"]');
          let bestCandidate: Element | null = null;
          let bestScore = 0;
          
          candidates.forEach(candidate => {
            let score = 0;
            const textLength = candidate.textContent?.length || 0;
            
            // Prefer elements with more text content
            score += Math.min(textLength / 100, 15);
            
            // Bonus for having paragraphs
            const paragraphs = candidate.querySelectorAll('p');
            score += paragraphs.length * 3;
            
            // Bonus for having headings
            const headings = candidate.querySelectorAll('h1, h2, h3');
            score += headings.length * 2;
            
            // Bonus for having divs with substantial text (common in modern frameworks)
            const textDivs = Array.from(candidate.querySelectorAll('div')).filter(div => {
              const text = div.textContent?.trim() || '';
              return text.length > 50 && text.split(' ').length > 10;
            });
            score += textDivs.length * 2;
            
            // Penalty for having too many links (likely navigation)
            const links = candidate.querySelectorAll('a');
            score -= links.length * 0.5;
            
            // Penalty for very short content
            if (textLength < 100) {
              score -= 10;
            }
            
            if (score > bestScore) {
              bestScore = score;
              bestCandidate = candidate;
            }
          });
          
          contentContainer = bestCandidate || document.body;
        }
        
        // IMPORTANT: Clone the content container to avoid modifying the actual page
        const clone = contentContainer.cloneNode(true) as Element;
        
        // Now work on the clone - remove non-essential elements
        const elementsToRemove = clone.querySelectorAll('script, style, noscript, iframe, svg, canvas, object, embed, form, button, input, select, textarea');
        elementsToRemove.forEach(el => el.remove());
        
        // Remove navigation, footer, sidebar, and header elements
        const structuralToRemove = clone.querySelectorAll('nav, footer, aside, header:not(article header), .sidebar, .navigation, .menu, .toolbar, .header-bar');
        structuralToRemove.forEach(el => el.remove());
        
        // Remove elements likely to be UI chrome (buttons, icons, etc.)
        const uiElements = clone.querySelectorAll('[aria-label], [role="button"], .icon, .button:not([class*="post"]), .btn:not([class*="submit"])');
        uiElements.forEach(el => {
          // Only remove if it doesn't contain substantial text
          const text = el.textContent?.trim() || '';
          if (text.length < 100) {
            el.remove();
          }
        });
        
        // Extract text content with enhanced strategy
        const extractText = (element: Element): string[] => {
          const lines: string[] = [];
          
          // First, check for Shadow DOM content
          const shadowTexts = getTextFromShadowDOM(element);
          lines.push(...shadowTexts);
          
          // Handle block-level elements and common content containers
          const blockElements = element.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th, div[class*="text"], div[class*="content"], div[class*="body"], span[class*="text"]');
          
          blockElements.forEach(el => {
            const text = el.textContent?.trim();
            if (text && text.length > 0) {
              lines.push(text);
              // Clear text to avoid duplication when processing parent
              el.textContent = '';
            }
          });
          
          // Get remaining text from elements not captured above
          const remainingText = element.textContent?.trim();
          if (remainingText && remainingText.length > 0) {
            // Split by multiple spaces/newlines and filter
            const parts = remainingText.split(/\s{2,}|\n+/).map(s => s.trim()).filter(s => s.length > 0);
            lines.push(...parts);
          }
          
          return lines;
        };
        
        const textLines = extractText(clone);
        
        // Clean and deduplicate lines
        const cleanedLines = textLines
          .map(line => line.trim())
          .filter(line => {
            // Remove very short lines (likely noise)
            if (line.length < 3) return false;
            // Remove lines that are mostly non-text (symbols, URLs, etc.)
            const textChars = line.replace(/[^a-zA-Z\u4e00-\u9fa5\d\s]/g, '').length;
            if (textChars / line.length < 0.5) return false;
            return true;
          });
        
        // Remove duplicate consecutive lines
        const deduplicatedLines = cleanedLines.filter((line, index) => {
          if (index === 0) return true;
          return line !== cleanedLines[index - 1];
        });
        
        // Join and limit length (increased limit for better context)
        const finalContent = deduplicatedLines.join('\n\n').substring(0, 100000);
        
        console.log('[Tab Content Extraction] Extracted', deduplicatedLines.length, 'lines,', finalContent.length, 'chars');
        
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
    console.error('[Tab Content] Failed to extract content:', error);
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
