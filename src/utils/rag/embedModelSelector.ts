/**
 * Whether the Ollama server can serve the fixed embedding model.
 *
 * Pure: no chrome APIs, no I/O, so it is trivial to reason about and test.
 */

import { EMBED_MODEL } from '../../constants/rag';
import type { ModelCapabilities, ModelInfo } from '../../types';

/** Ollama reports tags as "name:tag"; match either form. */
function matchesBase(modelName: string, base: string): boolean {
  return modelName === base || modelName.startsWith(`${base}:`);
}

/**
 * True when the server already has the embedding model this extension embeds with.
 *
 * Prefers /api/show capabilities, but while those are still loading a name match
 * is trusted so a large document does not flash an install prompt that would
 * disappear a moment later.
 */
export function isEmbedModelInstalled(
  models: ModelInfo[],
  capabilities: Record<string, ModelCapabilities>
): boolean {
  const match = models.find((model) => matchesBase(model.name, EMBED_MODEL));
  if (!match) return false;

  const known = capabilities[match.name];
  return known === undefined ? true : known.supportsEmbedding;
}
