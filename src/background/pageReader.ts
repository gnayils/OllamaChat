/**
 * Worker-side page-read batch.
 *
 * The worker is the only layer with host permissions, so it verifies the broad
 * grant, filters targets, fetches in parallel and returns per-page outcomes.
 * A failed page is data, not a failed search: the caller keeps the snippet.
 */

import { fetchPageHtml, htmlToText, isBlockedPageUrl, pageTitle, PageFetchError } from '../api/pageContent';
import { withDeadline } from '../api/utils';
import {
  PAGE_READ_MAX_CHARS_PER_PAGE,
  PAGE_READ_MAX_PAGES,
  PAGE_READ_MIN_TEXT_CHARS,
  PAGE_READ_ORIGINS,
  PAGE_READ_SKIP_EXTENSIONS,
  PAGE_READ_TIMEOUT_MS,
  PAGE_READ_TOTAL_TIMEOUT_MS,
} from '../constants/pageReader';
import { logger } from '../utils/logger';
import type { PageReadErrorCode, PageReadPage } from '../types';
import type { ReadPagesResponse } from '../shared/messaging';

function hasPermission(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return Promise.resolve(false);

  return new Promise((resolve) => {
    chrome.permissions.contains({ origins: [...PAGE_READ_ORIGINS] }, (granted) => {
      resolve(!chrome.runtime?.lastError && granted);
    });
  });
}

function pageErrorCode(error: unknown): PageReadErrorCode {
  if (error instanceof PageFetchError) return error.code;
  if (error instanceof Error && error.name === 'AbortError') return 'timeout';
  return 'fetch';
}

function isSkippedExtension(url: URL): boolean {
  const path = url.pathname.toLowerCase();
  return PAGE_READ_SKIP_EXTENSIONS.some((extension) => path.endsWith(extension));
}

function uniqueTargets(urls: string[]): string[] {
  const seen = new Set<string>();
  const targets: string[] = [];

  for (const raw of urls) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    url.hash = '';
    if (seen.has(url.href)) continue;

    seen.add(url.href);
    targets.push(url.href);
  }

  return targets;
}

async function readOne(url: string, maxChars: number, totalSignal: AbortSignal): Promise<PageReadPage> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { url, error: 'blocked' };
  }

  if (isSkippedExtension(parsed)) return { url, error: 'unsupported' };
  if (isBlockedPageUrl(url)) return { url, error: 'blocked' };

  try {
    return await withDeadline(
      PAGE_READ_TIMEOUT_MS,
      async (signal) => {
        const fetched = await fetchPageHtml(url, signal);
        const fullText = htmlToText(fetched.html);
        const text = fullText.slice(0, maxChars);

        if (text.length < PAGE_READ_MIN_TEXT_CHARS) return { url, error: 'empty' };

        return {
          url,
          title: pageTitle(fetched.html),
          text,
          chars: text.length,
          truncated: fetched.truncated || text.length < fullText.length,
        };
      },
      totalSignal
    );
  } catch (error) {
    return { url, error: pageErrorCode(error) };
  }
}

export async function readPages(
  urls: string[],
  options: { maxCharsPerPage: number }
): Promise<ReadPagesResponse> {
  const permitted = await hasPermission();
  if (!permitted) {
    logger.warn('[PageReader] Read skipped: all-sites permission is not granted');
    return { pages: [], permissionGranted: false };
  }

  const targets = uniqueTargets(urls).slice(0, PAGE_READ_MAX_PAGES);
  if (targets.length === 0) return { pages: [], permissionGranted: true };

  const requested = Number.isFinite(options.maxCharsPerPage)
    ? options.maxCharsPerPage
    : PAGE_READ_MAX_CHARS_PER_PAGE;
  const maxChars = Math.min(Math.max(1, requested), PAGE_READ_MAX_CHARS_PER_PAGE);

  const pages = await withDeadline(PAGE_READ_TOTAL_TIMEOUT_MS, async (signal) =>
    Promise.all(targets.map((url) => readOne(url, maxChars, signal)))
  );

  logger.log(
    '[PageReader] Read',
    pages.filter((page) => Boolean(page.text)).length,
    'of',
    targets.length,
    'pages'
  );

  return { pages, permissionGranted: true };
}
