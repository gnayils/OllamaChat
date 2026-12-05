/**
 * Host Permission Manager
 * Handles dynamic permission requests for custom Ollama hosts
 */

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
