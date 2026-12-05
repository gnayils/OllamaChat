/**
 * Search and Tool Types
 */

export type SearchEngine = 'duckduckgo' | 'bing';

export type PageReadErrorCode = 'blocked' | 'timeout' | 'http' | 'unsupported' | 'empty' | 'fetch' | 'permission';

/** One page the worker tried to read, attached to its search result by URL. */
export interface PageReadPage {
  url: string;
  title?: string;
  text?: string;
  chars?: number;
  truncated?: boolean;
  error?: PageReadErrorCode;
}

/** Page-reading outcome carried into the tool result and display summary. */
export interface PageReadSummary {
  permissionGranted: boolean;
  error?: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  page?: PageReadPage;
}

export interface ToolResult {
  name: string;
  content: string;
  /** UI-facing text; defaults to `content` when omitted. */
  displayContent?: string;
  error?: string;
  /** Successful page extracts in this tool call, for the turn's page cap. */
  pagesRead?: number;
}
