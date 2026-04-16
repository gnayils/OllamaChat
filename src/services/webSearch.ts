/// <reference types="chrome" />
import type { SearchResult } from '../types';

// Web search configuration
const SEARCH_CONFIG = {
  // Primary: Bing search (user preference)
  primaryEngine: 'bing' as const,
  // Fallback: SearXNG instance (can be configured)
  searxngUrl: 'https://search.brave.com/search', // Using Brave as fallback
  // Maximum results to return
  maxResults: 5,
  // Request timeout in milliseconds
  timeout: 15000,
};

/**
 * Perform web search using available search engines
 * Uses Chrome background service worker to avoid CORS issues
 */
export async function performWebSearch(query: string, numResults?: number): Promise<SearchResult[]> {
  const maxResults = numResults ?? SEARCH_CONFIG.maxResults;
  
  try {
    // Try primary search engine (Bing via background worker)
    const results = await searchViaBackgroundWorker(query, maxResults);
    
    if (results.length > 0) {
      return results;
    }
    
    // Fallback to alternative search if primary fails
    console.warn('Primary search returned no results, trying fallback...');
    return await searchViaFallback(query, maxResults);
  } catch (error) {
    console.error('Web search failed:', error);
    throw new Error(`Web search failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Search via Chrome background service worker
 * This avoids CORS restrictions by using the extension's background context
 */
async function searchViaBackgroundWorker(query: string, maxResults: number): Promise<SearchResult[]> {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error('Search request timed out'));
    }, SEARCH_CONFIG.timeout);

    try {
      chrome.runtime.sendMessage(
        {
          type: 'WEB_SEARCH',
          query,
          maxResults,
          engine: SEARCH_CONFIG.primaryEngine,
        },
        (response: { results?: SearchResult[]; error?: string }) => {
          clearTimeout(timeoutId);
          
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          
          if (response?.error) {
            reject(new Error(response.error));
            return;
          }
          
          if (response?.results && Array.isArray(response.results)) {
            resolve(response.results as SearchResult[]);
          } else {
            resolve([]);
          }
        }
      );
    } catch (error) {
      clearTimeout(timeoutId);
      reject(error);
    }
  });
}

/**
 * Fallback search using alternative methods
 * Note: This is a simplified fallback that may not work due to CORS
 */
async function searchViaFallback(_query: string, _maxResults: number): Promise<SearchResult[]> {
  // In a real implementation, this could use:
  // 1. A different search API
  // 2. A proxy server
  // 3. Cached results
  
  // For now, return empty results to indicate fallback also failed
  console.warn('Fallback search not implemented');
  return [];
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
