import { sendExtensionMessage } from '../shared/messaging';
import { SEARCH_CONFIG } from '../constants/search';
import type { SearchResult, SearchEngine } from '../types';
import { logger } from '../utils/logger';
import { errorMessage } from '../utils/errors';

// Web search configuration
const WEB_SEARCH_CONFIG = {
  maxResults: 5,
};

/**
 * Perform web search using available search engines
 * Uses Chrome background service worker to avoid CORS issues
 */
export async function performWebSearch(query: string, numResults?: number, engine?: SearchEngine): Promise<SearchResult[]> {
  const maxResults = numResults ?? WEB_SEARCH_CONFIG.maxResults;
  const searchEngine = engine || SEARCH_CONFIG.DEFAULT_ENGINE;

  try {
    const response = await sendExtensionMessage<{ results: SearchResult[] }>({
      type: 'WEB_SEARCH',
      query,
      maxResults,
      engine: searchEngine,
    });
    return response.results || [];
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
          description: 'Number of results to return (1-10). Default is 5.',
        },
      },
      required: ['query'],
    },
  },
};
