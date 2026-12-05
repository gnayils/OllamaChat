/**
 * Host Permission Manager
 * Handles dynamic permission requests for custom Ollama hosts
 */

import { logger } from './logger';

interface HostParts {
  hostname: string;
  /** Includes the leading colon, or an empty string when the default port is used. */
  port: string;
}

/**
 * Parse a host the user typed ("192.168.1.10:11434", "http://nas:11434") into the
 * pieces a permission pattern needs. Returns null for anything unparsable, so
 * callers do not have to guess at a regex result.
 */
function parseHost(hostUrl: string): HostParts | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(hostUrl) ? hostUrl : `http://${hostUrl}`;

  try {
    const url = new URL(withScheme);
    if (!url.hostname) return null;
    return { hostname: url.hostname, port: url.port ? `:${url.port}` : '' };
  } catch {
    return null;
  }
}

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
 * Loopback hosts are already covered by `host_permissions`, so no prompt is
 * needed for them.
 */
export function isLoopbackHost(hostUrl: string): boolean {
  const host = parseHost(hostUrl);
  if (!host) return false;
  // URL.hostname keeps the brackets around IPv6 literals.
  return host.hostname === 'localhost' || host.hostname === '127.0.0.1' || host.hostname === '[::1]';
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
