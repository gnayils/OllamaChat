/**
 * Web Search Service
 * Handles web search functionality using DuckDuckGo
 */

import { searchDuckDuckGo } from '../api/search/duckduckgo';
import type { SearchResult } from '../types';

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
  maxResults: number = 5,
  _engine: string = 'duckduckgo'
): Promise<SearchResult[]> {
  try {
    return await searchDuckDuckGo(query, maxResults);
  } catch (error) {
    console.error('[Web Search] DuckDuckGo search failed:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(
      `Web search failed: ${errorMessage}. DuckDuckGo may be blocking automated requests. Please try again later or use a different search query.`
    );
  }
}
