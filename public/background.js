chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});

/**
 * Web Search Handler
 * Performs web searches via background service worker to avoid CORS issues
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
});

/**
 * Perform web search using Bing
 */
async function handleWebSearch(query, maxResults = 5, engine = 'bing') {
  try {
    // Use Bing search via HTML scraping (since we don't have API key)
    // This is a simplified implementation that fetches Bing search results
    const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=${maxResults}`;
    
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
    const results = parseBingResults(html, maxResults);
    
    if (results.length === 0) {
      console.warn('No results found from Bing, trying alternative...');
      return await searchViaDuckDuckGo(query, maxResults);
    }
    
    return results;
  } catch (error) {
    console.error('Bing search failed:', error);
    // Fallback to DuckDuckGo
    return await searchViaDuckDuckGo(query, maxResults);
  }
}

/**
 * Parse Bing search results from HTML
 */
function parseBingResults(html, maxResults) {
  const results = [];
  
  // Bing result selectors
  const resultRegex = /<li class="b_algo"[^>]*>([\s\S]*?)<\/li>/g;
  const titleRegex = /<h2[^>]*>(?:<a[^>]*>)?([^<]+)(?:<\/a>)?<\/h2>/i;
  const urlRegex = /<cite[^>]*>([^<]+)<\/cite>/i;
  const snippetRegex = /<p[^>]*>([\s\S]*?)<\/p>/i;
  
  let match;
  let count = 0;
  
  while ((match = resultRegex.exec(html)) !== null && count < maxResults) {
    const resultHtml = match[1];
    
    const titleMatch = resultHtml.match(titleRegex);
    const urlMatch = resultHtml.match(urlRegex);
    const snippetMatch = resultHtml.match(snippetRegex);
    
    if (titleMatch && urlMatch) {
      results.push({
        title: cleanHtmlText(titleMatch[1]),
        url: cleanHtmlText(urlMatch[1]),
        snippet: snippetMatch ? cleanHtmlText(snippetMatch[1]) : '',
      });
      count++;
    }
  }
  
  return results;
}

/**
 * Fallback search using DuckDuckGo HTML
 */
async function searchViaDuckDuckGo(query, maxResults) {
  try {
    // DuckDuckGo HTML version (no JS required)
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    if (!response.ok) {
      throw new Error(`DuckDuckGo search failed: ${response.status}`);
    }

    const html = await response.text();
    return parseDuckDuckGoResults(html, maxResults);
  } catch (error) {
    console.error('DuckDuckGo search failed:', error);
    return [];
  }
}

/**
 * Parse DuckDuckGo search results from HTML
 */
function parseDuckDuckGoResults(html, maxResults) {
  const results = [];
  
  // DuckDuckGo result selectors
  const resultRegex = /<div class="result results_links[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g;
  const titleRegex = /<a[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>/i;
  const urlRegex = /<a[^>]*class="result__url"[^>]*href="([^"]+)"[^>]*>/i;
  const snippetRegex = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i;
  
  let match;
  let count = 0;
  
  while ((match = resultRegex.exec(html)) !== null && count < maxResults) {
    const resultHtml = match[1];
    
    const titleMatch = resultHtml.match(titleRegex);
    const urlMatch = resultHtml.match(urlRegex);
    const snippetMatch = resultHtml.match(snippetRegex);
    
    if (titleMatch) {
      results.push({
        title: cleanHtmlText(titleMatch[1]),
        url: urlMatch ? cleanHtmlText(urlMatch[1]) : '',
        snippet: snippetMatch ? cleanHtmlText(snippetMatch[1]) : '',
      });
      count++;
    }
  }
  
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
