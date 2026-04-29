/**
 * Web Search Service
 * Handles web search functionality using DuckDuckGo
 */

import { SEARCH_CONFIG } from '../constants/api';
import { parseDuckDuckGoResults, type SearchResult } from '../utils/htmlParser';

/**
 * Perform web search using DuckDuckGo
 * 
 * @param query - Search query
 * @param maxResults - Maximum number of results to return
 * @param engine - Search engine (currently only duckduckgo supported)
 * @returns Array of search results
 */
export async function handleWebSearch(
  query: string,
  maxResults: number = SEARCH_CONFIG.DEFAULT_MAX_RESULTS,
  _engine: string = SEARCH_CONFIG.DEFAULT_ENGINE
): Promise<SearchResult[]> {
  try {
    // Use DuckDuckGo HTML version (no JS required)
    const searchUrl = `${SEARCH_CONFIG.DUCKDUCKGO_URL}?q=${encodeURIComponent(query)}`;
    
    console.log(`[Web Search] Search URL: ${searchUrl}`);
    
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': SEARCH_CONFIG.DUCKDUCKGO_USER_AGENT,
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
    console.error('[Web Search] DuckDuckGo search failed:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(
      `Web search failed: ${errorMessage}. DuckDuckGo may be blocking automated requests. Please try again later or use a different search query.`
    );
  }
}
