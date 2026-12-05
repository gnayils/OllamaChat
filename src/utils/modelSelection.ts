/**
 * Model selection rules.
 *
 * Kept apart from the hook so the rule can be tested without a React renderer:
 * `useModelSelection` supplies the inputs, this module decides.
 */

import type { ModelCapabilities, ModelInfo } from '../types';

/**
 * The default model is the first one that advertises text completion. Models
 * whose capabilities have not arrived yet are skipped rather than assumed
 * capable — a vision-only or embedding-only model would fail at the first
 * prompt.
 */
export function pickDefaultModel(
  models: ModelInfo[],
  capabilitiesByModel: Record<string, ModelCapabilities>,
): string | undefined {
  return models.find((model) =>
    capabilitiesByModel[model.name]?.capabilities?.includes('completion'),
  )?.name;
}
