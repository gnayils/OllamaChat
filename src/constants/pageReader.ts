/**
 * Full-page search reading configuration.
 *
 * Page reading is opt-in and uses the optional all-sites host grant already
 * declared in the manifest. The limits below keep one turn's page extracts
 * inside the model's context and bound the worker's network work.
 */

import { SEARCH_CONFIG } from './search';

/** The broad optional origins the "Read full pages" toggle requests. */
export const PAGE_READ_ORIGINS = ['https://*/*', 'http://*/*'] as const;

/** Pages read per web_search call. */
export const PAGE_READ_MAX_PAGES = 3;

/** Total pages read across every tool round in one user turn. */
export const PAGE_READ_MAX_PAGES_PER_TURN = 6;

/** Per-page request deadline. */
export const PAGE_READ_TIMEOUT_MS = 8_000;

/** Deadline for the whole parallel page-read batch. */
export const PAGE_READ_TOTAL_TIMEOUT_MS = 15_000;

/** Raw response body cap before decoding. */
export const PAGE_READ_MAX_BYTES = 1.5 * 1024 * 1024;

/** Raw characters kept from one page before the CJK-weighted trim. */
export const PAGE_READ_MAX_CHARS_PER_PAGE = 12_000;

/** A page shorter than this is treated as unreadable and falls back to its snippet. */
export const PAGE_READ_MIN_TEXT_CHARS = 200;

/** Share of the model's context window allowed for page extracts. */
export const PAGE_READ_CONTEXT_FRACTION = 0.15;

/** Weighted-character floor and ceiling for the page budget. */
export const PAGE_READ_MIN_WEIGHTED_CHARS = 1_000;
export const PAGE_READ_MAX_WEIGHTED_CHARS = 6_000;

/** Minimum allocation for one page when trimming a batch. */
export const PAGE_READ_MIN_PER_PAGE = 300;

/** Context window assumed when the selected model's length is unknown. */
export const PAGE_READ_ASSUMED_CONTEXT = 4_096;

/** Media types the worker is willing to decode. */
export const PAGE_READ_ALLOWED_CONTENT_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'text/plain',
] as const;

/** Result types that are left to the snippet path. */
export const PAGE_READ_SKIP_EXTENSIONS = [
  '.pdf',
  '.zip',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.mp4',
  '.mp3',
  '.wav',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
] as const;

/** Desktop UA; page reads send no cookies and no referrer. */
export const PAGE_READ_USER_AGENT = SEARCH_CONFIG.BING_USER_AGENT;
