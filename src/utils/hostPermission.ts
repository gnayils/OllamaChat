/**
 * Host Permission Manager
 * Handles dynamic permission requests for custom Ollama hosts
 */

import { logger } from '../utils/logger';

/**
 * Request permission to access a specific host
 * @param hostUrl - The host URL to request permission for (e.g., "192.168.31.33:11434")
 * @returns Promise resolving to true if permission was granted
 */
export async function requestHostPermission(hostUrl: string): Promise<boolean> {
  // Extract hostname and port from the URL
  let hostname: string;
  
  // Remove protocol if present
  const cleanUrl = hostUrl.replace(/^https?:\/\//, '');
  
  // Extract hostname (with or without port)
  const match = cleanUrl.match(/^([^:/]+)(:\d+)?/);
  if (!match) {
    logger.error('[HostPermission] Invalid host URL format:', hostUrl);
    return false;
  }
  
  hostname = match[1];
  const port = match[2] || '';
  
  // Construct the origin pattern
  // For IP addresses and hostnames, we need to request permission for both http and https
  const patterns = [
    `http://${hostname}${port}/*`,
    `https://${hostname}${port}/*`
  ];
  
  logger.log('[HostPermission] Requesting permission for patterns:', patterns);
  
  return new Promise((resolve) => {
    chrome.permissions.request(
      {
        origins: patterns
      },
      (granted) => {
        if (granted) {
          logger.log('[HostPermission] Permission granted for:', hostname);
          resolve(true);
        } else {
          logger.warn('[HostPermission] Permission denied for:', hostname);
          resolve(false);
        }
      }
    );
  });
}

/**
 * Check if permission is already granted for a host
 * @param hostUrl - The host URL to check
 * @returns Promise resolving to true if permission exists
 */
export async function hasHostPermission(hostUrl: string): Promise<boolean> {
  // Extract hostname and port
  const cleanUrl = hostUrl.replace(/^https?:\/\//, '');
  const match = cleanUrl.match(/^([^:/]+)(:\d+)?/);
  
  if (!match) {
    return false;
  }
  
  const hostname = match[1];
  const port = match[2] || '';
  
  const patterns = [
    `http://${hostname}${port}/*`,
    `https://${hostname}${port}/*`
  ];
  
  return new Promise((resolve) => {
    chrome.permissions.contains(
      {
        origins: patterns
      },
      (result) => {
        resolve(result);
      }
    );
  });
}

/**
 * Remove permission for a specific host
 * @param hostUrl - The host URL to remove permission for
 * @returns Promise resolving to true if permission was removed
 */
export async function removeHostPermission(hostUrl: string): Promise<boolean> {
  const cleanUrl = hostUrl.replace(/^https?:\/\//, '');
  const match = cleanUrl.match(/^([^:/]+)(:\d+)?/);
  
  if (!match) {
    return false;
  }
  
  const hostname = match[1];
  const port = match[2] || '';
  
  const patterns = [
    `http://${hostname}${port}/*`,
    `https://${hostname}${port}/*`
  ];
  
  return new Promise((resolve) => {
    chrome.permissions.remove(
      {
        origins: patterns
      },
      (removed) => {
        if (removed) {
          logger.log('[HostPermission] Permission removed for:', hostname);
        }
        resolve(removed);
      }
    );
  });
}
