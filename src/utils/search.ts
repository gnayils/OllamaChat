import { SEARCH_CONFIG } from '../constants/search';

/**
 * The one normalisation of a model-supplied result count. The tool schema
 * promises MIN_RESULTS..MAX_RESULTS, so anything outside that range is clamped
 * instead of returning nothing (0) or over-fetching (50).
 */
export function clampResultCount(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return SEARCH_CONFIG.DEFAULT_MAX_RESULTS;
  }
  return Math.min(
    SEARCH_CONFIG.MAX_RESULTS,
    Math.max(SEARCH_CONFIG.MIN_RESULTS, Math.round(value))
  );
}
