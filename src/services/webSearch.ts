import { sendExtensionMessage } from '../shared/messaging';
import { SEARCH_CONFIG } from '../constants/search';
import type { SearchResult, SearchEngine } from '../types';
import { logger } from '../utils/logger';
import { errorMessage } from '../utils/errors';
import { clampResultCount } from '../utils/search';

/**
 * Perform web search using available search engines
 * Uses Chrome background service worker to avoid CORS issues
 */
export async function performWebSearch(query: string, numResults?: number, engine?: SearchEngine): Promise<SearchResult[]> {
  const maxResults = clampResultCount(numResults);
  const searchEngine = engine || SEARCH_CONFIG.DEFAULT_ENGINE;

  try {
    const response = await sendExtensionMessage({
      type: 'WEB_SEARCH',
      query,
      maxResults,
      engine: searchEngine,
    });
    return response.results;
  } catch (error) {
    logger.error('Web search failed:', error);
    throw new Error(`Web search failed: ${errorMessage(error, 'Unknown error')}`);
  }
}



/**
 * Format search results into a text format suitable for LLM consumption
 */
export function formatSearchResultsForLLM(results: SearchResult[]): string {
  if (results.length === 0) {
    return 'No search results found.';
  }

  const formattedResults = results.map((result, index) => {
    return `[${index + 1}] ${result.title}\nURL: ${result.url}\n${result.snippet}`;
  });

  return `Search Results:\n\n${formattedResults.join('\n\n')}`;
}

/**
 * Web search tool definition for Ollama API
 */
export const webSearchToolDefinition = {
  type: 'function' as const,
  function: {
    name: 'web_search',
    description: 'Search the web for current information. Use this when you need up-to-date information that may not be in your training data.',
    parameters: {
      type: 'object' as const,
      properties: {
        query: {
          type: 'string',
          description: 'The search query to execute. Be specific and include relevant keywords.',
        },
        num_results: {
          type: 'number',
          minimum: SEARCH_CONFIG.MIN_RESULTS,
          maximum: SEARCH_CONFIG.MAX_RESULTS,
          description: `Number of results to return (${SEARCH_CONFIG.MIN_RESULTS}-${SEARCH_CONFIG.MAX_RESULTS}). Default is ${SEARCH_CONFIG.DEFAULT_MAX_RESULTS}.`,
        },
      },
      required: ['query'],
    },
  },
};
