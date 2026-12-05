/**
 * HTML search transport. Bing and DuckDuckGo differ only in URL, user agent and
 * result parser, so one request/parse flow serves both; the record makes a new
 * engine fail type-checking until its transport entry and parser exist.
 */

import { SEARCH_CONFIG } from '../constants/search';
import type { SearchEngine, SearchResult } from '../types';
import { parseBingResults, parseDuckDuckGoResults } from '../utils/htmlParser';
import { logger } from '../utils/logger';
import { safeFetch } from './utils';

interface SearchEngineTransport {
  readonly label: string;
  readonly url: string;
  readonly userAgent: string;
  readonly parse: (html: string, maxResults: number) => SearchResult[];
}

export const SEARCH_ENGINES: Record<SearchEngine, SearchEngineTransport> = {
  bing: {
    label: 'Bing',
    url: SEARCH_CONFIG.BING_URL,
    userAgent: SEARCH_CONFIG.BING_USER_AGENT,
    parse: parseBingResults,
  },
  duckduckgo: {
    label: 'DuckDuckGo',
    url: SEARCH_CONFIG.DUCKDUCKGO_URL,
    userAgent: SEARCH_CONFIG.DUCKDUCKGO_USER_AGENT,
    parse: parseDuckDuckGoResults,
  },
};

/** Fetch and parse one engine's results; the count arrives already clamped. */
export async function searchHtml(
  engine: SearchEngine,
  query: string,
  maxResults: number = SEARCH_CONFIG.DEFAULT_MAX_RESULTS
): Promise<SearchResult[]> {
  const { label, url, userAgent, parse } = SEARCH_ENGINES[engine];
  const searchUrl = `${url}?q=${encodeURIComponent(query)}`;

  logger.log(`[${label} API] Search URL: ${searchUrl}`);

  const response = await safeFetch(searchUrl, {
    headers: {
      'User-Agent': userAgent,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  }, `${label} search`);

  return parse(await response.text(), maxResults);
}
