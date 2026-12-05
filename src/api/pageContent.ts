/**
 * Full-page fetch and text extraction.
 *
 * Pure HTTP and string work: no chrome.*, no DOM. The worker owns permissions
 * and orchestration; this module owns the network request and the readable-text
 * conversion.
 */

import {
  PAGE_READ_ALLOWED_CONTENT_TYPES,
  PAGE_READ_MAX_BYTES,
  PAGE_READ_MAX_CHARS_PER_PAGE,
  PAGE_READ_MIN_TEXT_CHARS,
  PAGE_READ_USER_AGENT,
} from '../constants/pageReader';
import { cleanHtmlText } from '../utils/htmlText';
import type { PageReadErrorCode } from '../types';

/** Tags whose contents never belong in a readable extract. */
const HIDDEN_TAGS = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'object',
  'embed',
  'nav',
  'footer',
  'aside',
  'form',
];

/** Block-level tags become paragraph breaks before the remaining tags are stripped. */
const BLOCK_TAG =
  /<\/?(?:p|div|section|article|main|header|footer|aside|li|ul|ol|h[1-6]|br|tr|td|th|table|blockquote|pre|hr|form|fieldset|figure|figcaption)\b[^>]*>/gi;

export class PageFetchError extends Error {
  public readonly code: PageReadErrorCode;

  constructor(code: PageReadErrorCode, message: string) {
    super(message);
    this.name = 'PageFetchError';
    this.code = code;
  }
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return false;

  const [a, b, c, d] = parts.map(Number);
  if ([a, b, c, d].some((part) => part > 255)) return false;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return a >= 224;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '0.0.0.0' || host === '::' || host === '::1') return true;

  if (host.startsWith('::ffff:')) {
    const mapped = host.slice('::ffff:'.length);
    // A mapped address written in hex is blocked conservatively; dotted
    // mapped addresses are judged by the IPv4 rules.
    return mapped.includes(':') || isBlockedIpv4(mapped);
  }

  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd')) return true;
    return /^fe[89ab]/.test(host);
  }

  return isBlockedIpv4(host);
}

/**
 * True for anything the worker must not fetch: non-http(s) schemes, embedded
 * credentials, loopback, private, link-local, CGNAT and mDNS hosts.
 */
export function isBlockedPageUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
  if (parsed.username || parsed.password) return true;
  return isBlockedHostname(parsed.hostname);
}

async function readBody(response: Response): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const body = response.body;

  if (!body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    const truncated = buffer.byteLength > PAGE_READ_MAX_BYTES;
    return {
      bytes: truncated ? buffer.subarray(0, PAGE_READ_MAX_BYTES) : buffer,
      truncated,
    };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = PAGE_READ_MAX_BYTES - received;
      if (value.byteLength > remaining) {
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          received += remaining;
        }
        truncated = true;
        break;
      }

      chunks.push(value);
      received += value.byteLength;

      if (received >= PAGE_READ_MAX_BYTES) {
        truncated = true;
        break;
      }
    }
  } finally {
    if (truncated) {
      try {
        await reader.cancel();
      } catch {
        // The stream may already be closed; the cap still holds.
      }
    }
    reader.releaseLock();
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { bytes, truncated };
}

function decodeBytes(bytes: Uint8Array, contentType: string): string {
  const charsetMatch = contentType.match(/charset=["']?([^;"']+)/i);
  const charset = charsetMatch?.[1]?.trim().toLowerCase() ?? 'utf-8';

  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export interface FetchedPage {
  html: string;
  finalUrl: string;
  truncated: boolean;
}

/**
 * Fetch one page without cookies or a referrer. The final URL is checked again
 * because a public result can redirect to a private host.
 */
export async function fetchPageHtml(url: string, signal: AbortSignal): Promise<FetchedPage> {
  if (isBlockedPageUrl(url)) {
    throw new PageFetchError('blocked', 'Target host is private or unsupported');
  }

  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'follow',
    headers: {
      'User-Agent': PAGE_READ_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1',
    },
  });

  if (!response.ok) {
    throw new PageFetchError('http', `HTTP ${response.status}`);
  }

  if (isBlockedPageUrl(response.url)) {
    throw new PageFetchError('blocked', 'Redirected to a private or unsupported host');
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  const mediaType = contentType.split(';')[0].trim();
  if (mediaType && !(PAGE_READ_ALLOWED_CONTENT_TYPES as readonly string[]).includes(mediaType)) {
    throw new PageFetchError('unsupported', `Unsupported content type: ${mediaType}`);
  }

  const { bytes, truncated } = await readBody(response);
  return { html: decodeBytes(bytes, contentType), finalUrl: response.url, truncated };
}

function extractRegion(html: string, tag: string): string | undefined {
  const match = html.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match?.[1];
}

/** Drop C0 controls (keeping tab and newlines) and DEL from an extract. */
function stripControlChars(text: string): string {
  let stripped = '';
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const control = code <= 0x08 || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f) || code === 0x7f;
    if (!control) stripped += character;
  }
  return stripped;
}

function renderText(html: string): string {
  const withBreaks = html.replace(BLOCK_TAG, '\n');

  const normalized = cleanHtmlText(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n');

  return stripControlChars(normalized).trim();
}

/**
 * Convert a page to readable text. Prefer the article, then main, then body;
 * fall back to the whole document if the chosen region is too short.
 */
export function htmlToText(raw: string): string {
  let html = raw.replace(/<!--[\s\S]*?-->/g, ' ');

  for (const tag of HIDDEN_TAGS) {
    html = html.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
    html = html.replace(new RegExp(`<${tag}\\b[^>]*\\/>`, 'gi'), ' ');
  }

  const article = extractRegion(html, 'article');
  const main = extractRegion(html, 'main');
  const body = extractRegion(html, 'body');
  const primary = article ?? main ?? body ?? html;

  let text = renderText(primary);
  if (text.length < PAGE_READ_MIN_TEXT_CHARS && primary !== body && body) {
    text = renderText(body);
  }
  if (text.length < PAGE_READ_MIN_TEXT_CHARS && primary !== html) {
    text = renderText(html);
  }

  return text.slice(0, PAGE_READ_MAX_CHARS_PER_PAGE);
}

/** Page title for display; the model primarily sees the search-result title. */
export function pageTitle(html: string): string {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? cleanHtmlText(match[1]).slice(0, 200) : '';
}
