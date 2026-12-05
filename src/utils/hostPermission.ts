/**
 * Host Permission Manager
 * Handles dynamic permission requests for custom Ollama hosts
 */

import { PAGE_READ_ORIGINS } from '../constants/pageReader';
import { parseHost } from './hostUrl';
import { logger } from './logger';

/**
 * The origin patterns a host needs permission for.
 *
 * Both schemes are requested even though the client currently talks plain HTTP:
 * the host may later sit behind a TLS terminator, and a permission prompt that
 * only covers one scheme fails in a way the user cannot act on.
 */
function hostOriginPatterns(hostUrl: string): string[] {
  const host = parseHost(hostUrl);
  if (!host) return [];
  return [`http://${host.hostname}${host.port}/*`, `https://${host.hostname}${host.port}/*`];
}

/**
 * Request permission to access a specific host.
 * @param url - A host address or a page URL; only its hostname and port matter.
 * @returns Promise resolving to true if permission was granted
 */
export async function requestHostPermission(url: string): Promise<boolean> {
  const patterns = hostOriginPatterns(url);
  if (patterns.length === 0) {
    logger.error('[HostPermission] Invalid host URL format:', url);
    return false;
  }

  logger.log('[HostPermission] Requesting permission for patterns:', patterns);

  return new Promise((resolve) => {
    chrome.permissions.request({ origins: patterns }, (granted) => {
      if (granted) {
        logger.log('[HostPermission] Permission granted for:', url);
      } else {
        logger.warn('[HostPermission] Permission denied for:', url);
      }
      resolve(granted);
    });
  });
}

/**
 * Check if permission is already granted for a host.
 * @param url - A host address or a page URL; only its hostname and port matter.
 * @returns Promise resolving to true if permission exists
 */
export async function hasHostPermission(url: string): Promise<boolean> {
  const patterns = hostOriginPatterns(url);
  if (patterns.length === 0) return false;

  return new Promise((resolve) => {
    chrome.permissions.contains({ origins: patterns }, resolve);
  });
}

/**
 * Request read access to arbitrary sites for full-page search reading.
 *
 * The request is issued synchronously inside the promise executor so it stays
 * within the click handler's user gesture. Chrome only shows the prompt when
 * called that way; an `await` before the call would consume the gesture.
 *
 * A denial is a normal outcome: the caller keeps page reading off and search
 * falls back to snippets.
 */
export function requestPageReadPermission(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    logger.warn('[HostPermission] chrome.permissions is unavailable; page reading stays off');
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    chrome.permissions.request({ origins: [...PAGE_READ_ORIGINS] }, (granted) => {
      const error = chrome.runtime?.lastError;
      if (error) {
        logger.warn('[HostPermission] Page-read permission request failed:', error.message);
      } else if (granted) {
        logger.log('[HostPermission] Page-read permission granted');
      } else {
        logger.warn('[HostPermission] Page-read permission denied');
      }
      resolve(!error && granted === true);
    });
  });
}
