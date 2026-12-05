/**
 * Page-side page-read orchestration.
 *
 * The worker returns raw extracts; this layer maps them back onto their search
 * results and applies the CJK-weighted budget. A failure here never fails the
 * search: the snippet-only results are returned with a summary notice.
 */

import { sendExtensionMessage } from '../shared/messaging';
import { PAGE_READ_MAX_CHARS_PER_PAGE, PAGE_READ_MAX_PAGES } from '../constants/pageReader';
import { pageBudgetChars, trimPagesToBudget } from '../utils/pageBudget';
import { logger } from '../utils/logger';
import { errorMessage } from '../utils/errors';
import type { PageReadPage, PageReadSummary, SearchResult } from '../types';

export interface PageReadOutcome extends PageReadSummary {
  results: SearchResult[];
  pagesRead: number;
}

export async function readSearchResultPages(
  results: SearchResult[],
  options: { maxPages: number; contextLength?: number }
): Promise<PageReadOutcome> {
  const maxPages = Math.min(results.length, PAGE_READ_MAX_PAGES, Math.max(0, options.maxPages));
  if (maxPages === 0) return { results, pagesRead: 0, permissionGranted: true };

  const urls = results.slice(0, maxPages).map((result) => result.url);

  try {
    const response = await sendExtensionMessage({
      type: 'READ_PAGES',
      urls,
      maxCharsPerPage: PAGE_READ_MAX_CHARS_PER_PAGE,
    });

    if (!response.permissionGranted) {
      return { results, pagesRead: 0, permissionGranted: false };
    }

    const pagesByUrl = new Map<string, PageReadPage>();
    for (const page of response.pages) pagesByUrl.set(page.url, page);

    const pages = results
      .map((result) => pagesByUrl.get(result.url))
      .filter((page): page is PageReadPage => page !== undefined);

    const { pages: trimmedPages } = trimPagesToBudget(pages, pageBudgetChars(options.contextLength));
    const trimmedByUrl = new Map(trimmedPages.map((page) => [page.url, page]));

    return {
      results: results.map((result) => ({ ...result, page: trimmedByUrl.get(result.url) })),
      pagesRead: trimmedPages.filter((page) => Boolean(page.text && page.text.length > 0)).length,
      permissionGranted: true,
    };
  } catch (error) {
    const message = errorMessage(error, 'Page reading failed');
    logger.warn('[PageReader] READ_PAGES failed:', message);
    return { results, pagesRead: 0, permissionGranted: true, error: message };
  }
}
