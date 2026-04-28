// Remove Origin and Referer headers for Ollama requests to bypass 403 Forbidden
// This rule applies to ANY IP address connecting to Ollama's API
function setupOllamaRules() {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1, 2], // Clear old rules
    addRules: [
      {
        id: 1,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "remove" },
            { header: "Referer", operation: "remove" }
          ]
        },
        condition: {
          // Matches any request to Ollama's API path regardless of host or port
          urlFilter: "/api/",
          resourceTypes: ["xmlhttprequest", "other"]
        }
      }
    ]
  }).catch(err => console.error('Failed to setup Ollama rules:', err));
}

// Setup rules immediately when service worker starts
setupOllamaRules();

// Also setup on install/update
chrome.runtime.onInstalled.addListener(setupOllamaRules);

// And on browser startup
chrome.runtime.onStartup.addListener(setupOllamaRules);

chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});

const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

/**
 * Normalize URL by converting localhost to 127.0.0.1
 * Chrome extensions can have DNS resolution issues with localhost
 */
function normalizeHostUrl(url) {
  if (!url) return DEFAULT_OLLAMA_BASE_URL;
  const normalized = url.replace(/localhost/i, '127.0.0.1');
  console.log('[Background] Normalizing URL:', url, '->', normalized);
  return normalized;
}

/**
 * Message Handler for Extension API Calls
 * Routes requests through background service worker to avoid CORS issues
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'WEB_SEARCH') {
    handleWebSearch(request.query, request.maxResults, request.engine)
      .then(results => {
        sendResponse({ results });
      })
      .catch(error => {
        console.error('Web search error:', error);
        sendResponse({ error: error.message });
      });
    return true; // Keep message channel open for async response
  }

  if (request.type === 'OLLAMA_FETCH_MODELS') {
    handleFetchModels(request.hostUrl)
      .then(models => {
        sendResponse({ models });
      })
      .catch(error => {
        console.error('Ollama fetch models error:', error);
        sendResponse({ error: error.message });
      });
    return true;
  }

  if (request.type === 'OLLAMA_CHECK_CONNECTION') {
    handleCheckConnection(request.hostUrl)
      .then(isConnected => {
        sendResponse({ isConnected });
      })
      .catch(error => {
        console.error('Ollama connection check error:', error);
        sendResponse({ error: error.message, isConnected: false });
      });
    return true;
  }

  if (request.type === 'OLLAMA_GET_MODEL_CAPABILITIES') {
    handleGetModelCapabilities(request.modelName, request.hostUrl)
      .then(capabilities => {
        sendResponse({ capabilities });
      })
      .catch(error => {
        console.error('Ollama model capabilities error:', error);
        sendResponse({ error: error.message });
      });
    return true;
  }

  if (request.type === 'OLLAMA_CHAT_STREAM') {
    handleChatStream(request.request, request.hostUrl, sender.tab?.id, request.requestId)
      .catch(async error => {
        console.error('Ollama chat stream error:', error);
        await chrome.runtime.sendMessage({
          type: 'OLLAMA_STREAM_ERROR',
          requestId: request.requestId,
          error: error.message,
        }).catch(err => {
          console.error('Failed to send final error:', err);
        });
      });
    // Immediately acknowledge receipt
    sendResponse({ started: true });
    return true;
  }
});

/**
 * Fetch available models from Ollama
 */
async function handleFetchModels(hostUrl) {
  const baseUrl = normalizeHostUrl(hostUrl);
  const response = await fetch(`${baseUrl}/api/tags`, {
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
 */
async function handleCheckConnection(hostUrl) {
  const baseUrl = normalizeHostUrl(hostUrl);
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    return response.ok;
  } catch (error) {
    console.error('Connection check failed:', error);
    return false;
  }
}

/**
 * Get model capabilities using Ollama API
 * Uses the /api/show endpoint to determine actual model capabilities
 */
async function handleGetModelCapabilities(modelName, hostUrl) {
  const baseUrl = normalizeHostUrl(hostUrl);
  const response = await fetch(`${baseUrl}/api/show`, {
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

  console.log(`[Background] Model capabilities for ${modelName}:`, { supportsImages, supportsTools, supportsThinking });

  return { supportsImages, supportsTools, supportsThinking };
}

/**
 * Handle chat streaming via background service worker
 * Streams response chunks back to the content script via chrome.tabs.sendMessage
 */
async function handleChatStream(request, hostUrl, tabId, requestId) {
  const baseUrl = normalizeHostUrl(hostUrl);
  console.log('[Background] handleChatStream fetching from:', baseUrl);
  
  // Retry logic for first request after service worker wake-up
  let lastError;
  const timeoutDuration = 120000; // Extended timeout for model loading (2 minutes)
  
  // Keepalive interval to prevent service worker from sleeping during long requests
  const keepaliveInterval = setInterval(() => {
    console.log('[Background] Keepalive ping for requestId:', requestId);
  }, 15000);
  
  for (let attempt = 0; attempt < 2; attempt++) {
    // Create abort controller with extended timeout for model loading
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      console.log(`[Background] Chat request timeout after ${timeoutDuration / 1000}s`);
      controller.abort();
    }, timeoutDuration);
    
    try {
      const response = await fetch(`${baseUrl}/api/chat`, {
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
        console.error('[Background] Chat request failed:', errorText);
        
        // Send error to content script and wait for delivery before throwing
        console.log('[Background] Sending OLLAMA_STREAM_ERROR to content script, requestId:', requestId);
        await chrome.runtime.sendMessage({
          type: 'OLLAMA_STREAM_ERROR',
          requestId: requestId,
          error: `Ollama server error: ${errorText}`,
        }).then(() => {
          console.log('[Background] OLLAMA_STREAM_ERROR delivered successfully');
        }).catch(err => {
          console.error('[Background] Failed to send error message:', err);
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
                    console.error('Error sending chunk:', err);
                  }
                });

                if (parsed.done) {
                  // Send completion signal
                  chrome.runtime.sendMessage({
                    type: 'OLLAMA_STREAM_COMPLETE',
                    requestId: requestId,
                  }).catch(err => {
                    console.error('Error sending completion signal:', err);
                  });
                  return;
                }
              } catch (e) {
                console.error('Error parsing JSON:', e, line);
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
              console.error('Error sending final chunk:', err);
            });
          } catch (e) {
            console.error('Error parsing final buffer:', e);
          }
        }
        
        // Send completion signal when stream ends naturally
        chrome.runtime.sendMessage({
          type: 'OLLAMA_STREAM_COMPLETE',
          requestId: requestId,
        }).catch(err => {
          console.error('Error sending completion signal:', err);
        });
        clearInterval(keepaliveInterval);
        return; // Success, exit function
      } finally {
        reader.releaseLock();
      }
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;
      console.log(`[Background] Chat attempt ${attempt + 1} failed:`, error.message);
      
      // Check if this was a timeout (AbortError from our timeout controller)
      const isTimeout = error.name === 'AbortError';
      const errorMessage = isTimeout 
        ? `Request timed out after ${timeoutDuration / 1000}s while waiting for Ollama` 
        : error.message || 'Chat request failed';
      
      // Send error to content script and wait for delivery
      console.log('[Background] Sending OLLAMA_STREAM_ERROR (catch block), requestId:', requestId);
      await chrome.runtime.sendMessage({
        type: 'OLLAMA_STREAM_ERROR',
        requestId: requestId,
        error: errorMessage,
      }).then(() => {
        console.log('[Background] OLLAMA_STREAM_ERROR (catch block) delivered successfully');
      }).catch(err => {
        console.error('[Background] Failed to send error message in catch block:', err);
      });
      
      if (attempt === 0) {
        // Wait a bit before retry (service worker might need to warm up)
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
  }
  
  clearInterval(keepaliveInterval);
  
  // All retries failed - send final error
  if (lastError) {
    // Check if this was a timeout
    const isTimeout = lastError.name === 'AbortError';
    const errorMessage = isTimeout 
      ? `Request timed out after ${timeoutDuration / 1000}s while waiting for Ollama` 
      : lastError.message || 'Chat request failed after retries';
    
    // Await delivery before throwing
    console.log('[Background] Sending OLLAMA_STREAM_ERROR (final), requestId:', requestId);
    await chrome.runtime.sendMessage({
      type: 'OLLAMA_STREAM_ERROR',
      requestId: requestId,
      error: errorMessage,
    }).then(() => {
      console.log('[Background] OLLAMA_STREAM_ERROR (final) delivered successfully');
    }).catch(err => {
      console.error('[Background] Failed to send final error message:', err);
    });
  }
  
  throw lastError;
}

/**
 * Perform web search using DuckDuckGo
 */
async function handleWebSearch(query, maxResults = 5, engine = 'duckduckgo') {
  try {
    // Use DuckDuckGo HTML version (no JS required)
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    
    console.log(`search url: ${searchUrl}`)
    
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!response.ok) {
      throw new Error(`Search request failed: ${response.status}`);
    }

    const html = await response.text();
    const results = parseDuckDuckGoResults(html, maxResults);
    
    return results;
  } catch (error) {
    console.error('DuckDuckGo search failed:', error);
    throw new Error(`Web search failed: ${error.message}. DuckDuckGo may be blocking automated requests. Please try again later or use a different search query.`);
  }
}

/**
 * Parse DuckDuckGo search results from HTML
 */
function parseDuckDuckGoResults(html, maxResults) {
  const results = [];
  
  // DuckDuckGo result selectors
  const resultRegex = /<div class="result[^"]*"[^>]*>([\s\S]*?)<div class="clear"><\/div>/g;
  const titleRegex = /<a[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>/i;
  const urlRegex = /<a[^>]*class="result__url"[^>]*>([\s\S]*?)<\/a>/i;
  // Snippet can be in <a> or other elements with result__snippet class
  const snippetRegex = /class="result__snippet[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i;
  
  let match;
  let count = 0;
  
  while ((match = resultRegex.exec(html)) !== null && count < maxResults) {
    const resultHtml = match[1];
    
    const titleMatch = resultHtml.match(titleRegex);
    const urlMatch = resultHtml.match(urlRegex);
    const snippetMatch = resultHtml.match(snippetRegex);
    
    if (titleMatch) {
      const title = cleanHtmlText(titleMatch[1]);
      const url = urlMatch ? cleanHtmlText(urlMatch[1]) : '';
      const snippet = snippetMatch ? cleanHtmlText(snippetMatch[1]) : '';
      
      console.log(`[Search] Parsed result ${count + 1}:`, { title, url, snippetLength: snippet.length });
      
      results.push({
        title,
        url,
        snippet,
      });
      count++;
    }
  }
  
  console.log(`[Search] Total results parsed: ${results.length}`);
  return results;
}

/**
 * Clean HTML entities and tags from text
 */
function cleanHtmlText(text) {
  if (!text) return '';
  
  return text
    .replace(/<[^>]+>/g, '') // Remove HTML tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}
