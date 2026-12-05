/**
 * Owns everything derived from "what can each installed model do": the
 * per-model capability cache, the selected model, and the two toggles whose
 * validity depends on the selected model's capabilities.
 *
 * Capabilities arrive asynchronously after the model list, so the two rules
 * below are render-time adjustments (React's supported pattern for derived
 * state that must not flash): a model is auto-selected once its capabilities
 * land, and a toggle is switched off when the selected model cannot honour it.
 * Keeping these in one place is the point — `App` only reads the result.
 */

import { useEffect, useState } from 'react';
import { DEFAULT_MODEL_CAPABILITIES } from '../constants/ollama';
import { getModelCapabilities } from '../services/ollama';
import { logger } from '../utils/logger';
import { capabilitiesForHost, emptyCapabilityCache, withCapabilities } from '../utils/modelCapabilityCache';
import type { CapabilityCache } from '../utils/modelCapabilityCache';
import { pickDefaultModel } from '../utils/modelSelection';
import type { ModelCapabilities, ModelInfo } from '../types';

export interface ModelSelection {
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  thinkingEnabled: boolean;
  setThinkingEnabled: (enabled: boolean) => void;
  webSearchEnabled: boolean;
  setWebSearchEnabled: (enabled: boolean) => void;
  /** Capabilities of the selected model; defaults until they are known. */
  capabilities: ModelCapabilities;
  /** The full cache, for badges and the embedding-model picker. */
  capabilitiesByModel: Record<string, ModelCapabilities>;
}

export function useModelSelection(
  models: ModelInfo[],
  isConnected: boolean,
  fullHostUrl: string,
): ModelSelection {
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [thinkingEnabled, setThinkingEnabled] = useState<boolean>(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(false);
  const [capabilityCache, setCapabilityCache] = useState<CapabilityCache>(() => emptyCapabilityCache(fullHostUrl));

  // A capability entry describes a model *on one host*. Reset in render, like
  // the derived-state adjustments below, so the first render after a host
  // change cannot expose the previous host's entries.
  if (capabilityCache.hostUrl !== fullHostUrl) {
    setCapabilityCache(emptyCapabilityCache(fullHostUrl));
  }

  const capabilitiesByModel = capabilitiesForHost(capabilityCache, fullHostUrl);

  // Fetch each model's capabilities once. A failed fetch leaves the model out
  // of the cache, so the next pass retries it instead of caching the failure.
  useEffect(() => {
    if (models.length === 0 || !isConnected || !fullHostUrl) return;

    let cancelled = false;

    const loadCapabilities = async () => {
      const updates: Record<string, ModelCapabilities> = {};

      await Promise.all(
        models.map(async (model) => {
          if (capabilitiesByModel[model.name]) return;
          try {
            updates[model.name] = await getModelCapabilities(model.name, fullHostUrl);
          } catch (error) {
            logger.error(`Failed to fetch capabilities for ${model.name}:`, error);
          }
        })
      );

      if (!cancelled && Object.keys(updates).length > 0) {
        setCapabilityCache((prev) => withCapabilities(prev, fullHostUrl, updates));
      }
    };

    void loadCapabilities();

    return () => { cancelled = true; };
  }, [models, isConnected, fullHostUrl, capabilitiesByModel]);

  const cachedCapabilities = capabilitiesByModel[selectedModel];

  if (models.length > 0 && !selectedModel) {
    const defaultModel = pickDefaultModel(models, capabilitiesByModel);
    if (defaultModel) setSelectedModel(defaultModel);
  }

  // Render-time adjustment: capabilities can arrive after the model was
  // selected, so the reset cannot live in the selection handler.
  const [appliedCapabilities, setAppliedCapabilities] = useState(cachedCapabilities);
  if (cachedCapabilities !== appliedCapabilities) {
    setAppliedCapabilities(cachedCapabilities);
    if (cachedCapabilities && !cachedCapabilities.supportsTools) {
      setWebSearchEnabled(false);
    }
    if (cachedCapabilities && !cachedCapabilities.supportsThinking) {
      setThinkingEnabled(false);
    }
  }

  return {
    selectedModel,
    setSelectedModel,
    thinkingEnabled,
    setThinkingEnabled,
    webSearchEnabled,
    setWebSearchEnabled,
    capabilities: cachedCapabilities ?? DEFAULT_MODEL_CAPABILITIES,
    capabilitiesByModel,
  };
}
