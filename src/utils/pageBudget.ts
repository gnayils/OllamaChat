/**
 * CJK-weighted budget for page extracts.
 *
 * A page is trimmed to the same kind of character budget as retrieved PDF
 * excerpts, but with a smaller share of the context window: page text is an
 * addition to snippets and history rather than the primary source.
 */

import {
  PAGE_READ_ASSUMED_CONTEXT,
  PAGE_READ_CONTEXT_FRACTION,
  PAGE_READ_MAX_WEIGHTED_CHARS,
  PAGE_READ_MIN_PER_PAGE,
  PAGE_READ_MIN_WEIGHTED_CHARS,
} from '../constants/pageReader';
import { contextWeight, truncateByContextWeight } from './rag/cjk';
import type { PageReadPage } from '../types';

/** Weighted characters allowed for all page extracts in one tool call. */
export function pageBudgetChars(contextLength?: number): number {
  const tokens = contextLength && contextLength > 0 ? contextLength : PAGE_READ_ASSUMED_CONTEXT;
  const weighted = Math.round(tokens * PAGE_READ_CONTEXT_FRACTION * 4);
  return Math.max(PAGE_READ_MIN_WEIGHTED_CHARS, Math.min(PAGE_READ_MAX_WEIGHTED_CHARS, weighted));
}

export interface BudgetedPages {
  pages: PageReadPage[];
  usedChars: number;
}

/**
 * Trim pages in result order. Each page gets a fair share of what remains,
 * with a floor so a long first page cannot starve the rest of the batch.
 */
export function trimPagesToBudget(pages: PageReadPage[], budget: number): BudgetedPages {
  let pagesLeft = pages.filter((page) => Boolean(page.text && page.text.length > 0)).length;
  let remaining = Math.max(0, budget);
  let usedChars = 0;

  const trimmed = pages.map((page) => {
    if (!page.text || page.text.length === 0) return page;

    const cap = Math.max(PAGE_READ_MIN_PER_PAGE, Math.floor(remaining / Math.max(1, pagesLeft)));
    const text = truncateByContextWeight(page.text, cap);
    const weight = contextWeight(text);

    remaining = Math.max(0, remaining - weight);
    usedChars += weight;
    pagesLeft = Math.max(0, pagesLeft - 1);

    return {
      ...page,
      text,
      chars: text.length,
      truncated: page.truncated === true || text.length < page.text.length,
    };
  });

  return { pages: trimmed, usedChars };
}
