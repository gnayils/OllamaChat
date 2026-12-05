/**
 * Tab rules shared by the router and the extractor.
 */

/** Protocols that are not pages a model can read. */
export const NON_WEB_PROTOCOLS = [
  'chrome://',
  'chrome-extension://',
  'about:',
  'edge://',
  'data:',
  'javascript:',
  'file://',
] as const;

/**
 * Ceiling on extracted page text. A page longer than this is almost always a
 * feed or a document viewer; the first 100k characters still frame it, and the
 * message stays within the extension's messaging budget.
 */
export const TAB_CONTENT_MAX_CHARS = 102400;
