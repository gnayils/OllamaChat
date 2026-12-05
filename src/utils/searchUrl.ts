/**
 * Turn a search-result href into a fetchable URL.
 *
 * Search engines wrap outbound links in redirectors and occasionally show a
 * scheme-less display URL. Page reading needs the real destination, so this is
 * the one normalization point for both parsers.
 */

import type { SearchEngine } from '../types';
import { cleanHtmlText } from './htmlText';

const SEARCH_ENGINE_HOST = /(^|\.)(?:bing\.com|duckduckgo\.com)$/i;

function isHost(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);

  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

/**
 * Normalize one result href. Returns null for anything that is not a plain
 * http(s) destination, including search-engine internal links.
 */
export function normalizeResultUrl(raw: string, engine: SearchEngine): string | null {
  const cleaned = cleanHtmlText(raw).trim();
  if (!cleaned) return null;

  let candidate = cleaned;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  let target = parsed.href;

  if (engine === 'duckduckgo' && isHost(parsed.hostname, 'duckduckgo.com')) {
    const unwrapped = parsed.searchParams.get('uddg') ?? parsed.searchParams.get('rut');
    if (unwrapped) target = unwrapped;
  }

  if (engine === 'bing' && isHost(parsed.hostname, 'bing.com') && parsed.pathname.includes('/ck/a')) {
    const encoded = parsed.searchParams.get('u');
    if (encoded) {
      if (encoded.startsWith('a1')) {
        const decoded = decodeBase64Url(encoded.slice(2));
        if (decoded) target = decoded;
      } else if (/^https?:\/\//i.test(encoded)) {
        target = encoded;
      }
    }
  }

  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (SEARCH_ENGINE_HOST.test(url.hostname)) return null;
  if (url.username || url.password) return null;

  url.hash = '';
  return url.href;
}
