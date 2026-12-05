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
 * @param hostUrl - The host URL to request permission for (e.g., "192.168.31.33:11434")
 * @returns Promise resolving to true if permission was granted
 */
export async function requestHostPermission(hostUrl: string): Promise<boolean> {
  const patterns = hostOriginPatterns(hostUrl);
  if (patterns.length === 0) {
    logger.error('[HostPermission] Invalid host URL format:', hostUrl);
    return false;
  }

  logger.log('[HostPermission] Requesting permission for patterns:', patterns);

  return new Promise((resolve) => {
    chrome.permissions.request({ origins: patterns }, (granted) => {
      if (granted) {
        logger.log('[HostPermission] Permission granted for:', hostUrl);
      } else {
        logger.warn('[HostPermission] Permission denied for:', hostUrl);
      }
      resolve(granted);
    });
  });
}

/**
 * Check if permission is already granted for a host.
 * @param hostUrl - The host URL to check
 * @returns Promise resolving to true if permission exists
 */
export async function hasHostPermission(hostUrl: string): Promise<boolean> {
  const patterns = hostOriginPatterns(hostUrl);
  if (patterns.length === 0) return false;

  return new Promise((resolve) => {
    chrome.permissions.contains({ origins: patterns }, resolve);
  });
}
