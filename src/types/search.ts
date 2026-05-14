/**
 * Search and Tool Types
 */

export type SearchEngine = 'duckduckgo' | 'bing';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface ToolResult {
  name: string;
  content: string;
  error?: string;
}
