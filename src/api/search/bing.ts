/**
 * Bing Search API Client
 */

import { SEARCH_CONFIG } from '../../constants/search';
import { parseBingResults } from '../../utils/htmlParser';
import { logger } from '../../utils/logger';
import { safeFetch } from '../utils';
import type { SearchResult } from '../../types';

/**
 * Perform web search using Bing
 */
export async function searchBing(
  query: string,
  maxResults: number = SEARCH_CONFIG.DEFAULT_MAX_RESULTS
): Promise<SearchResult[]> {
  const searchUrl = `${SEARCH_CONFIG.BING_URL}?q=${encodeURIComponent(query)}`;
  
  logger.log(`[Bing API] Search URL: ${searchUrl}`);
  
  const response = await safeFetch(searchUrl, {
    headers: {
      'User-Agent': SEARCH_CONFIG.BING_USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  }, 'Bing search');

  const html = await response.text();
  const results = parseBingResults(html, maxResults);
  
  return results;
}
