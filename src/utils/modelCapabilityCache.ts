/**
 * Capability cache keyed by host.
 *
 * A model name identifies a model *on one Ollama server*. The same name can be
 * a different model on another host, so capability entries never cross hosts:
 * the cache stores the host it was filled for, and reads for any other host
 * return nothing.
 */

import type { ModelCapabilities } from '../types';

export interface CapabilityCache {
  hostUrl: string;
  byModel: Record<string, ModelCapabilities>;
}

const EMPTY: Record<string, ModelCapabilities> = {};

export function emptyCapabilityCache(hostUrl: string): CapabilityCache {
  return { hostUrl, byModel: {} };
}

/** The entries this host may use; another host's entries are not visible. */
export function capabilitiesForHost(
  cache: CapabilityCache,
  hostUrl: string,
): Record<string, ModelCapabilities> {
  return cache.hostUrl === hostUrl ? cache.byModel : EMPTY;
}

/**
 * Merge entries fetched for the cache's current host. An update for any other
 * host is ignored: the hook resets the cache in render when the host changes,
 * so a late response from the previous host cannot resurrect its entries.
 */
export function withCapabilities(
  cache: CapabilityCache,
  hostUrl: string,
  updates: Record<string, ModelCapabilities>,
): CapabilityCache {
  if (cache.hostUrl !== hostUrl) return cache;
  return { hostUrl, byModel: { ...cache.byModel, ...updates } };
}
