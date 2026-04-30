/**
 * DuckDuckGo Search API Client
 */

import { SEARCH_CONFIG } from '../../constants/search';
import { parseDuckDuckGoResults } from '../../utils/htmlParser';
import type { SearchResult } from '../../types';

/**
 * Perform web search using DuckDuckGo HTML version
 */
export async function searchDuckDuckGo(
  query: string,
  maxResults: number = SEARCH_CONFIG.DEFAULT_MAX_RESULTS
): Promise<SearchResult[]> {
  const searchUrl = `${SEARCH_CONFIG.DUCKDUCKGO_URL}?q=${encodeURIComponent(query)}`;
  
  console.log(`[DuckDuckGo API] Search URL: ${searchUrl}`);
  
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
}
