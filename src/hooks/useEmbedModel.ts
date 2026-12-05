/**
 * Embedding model resolution and provisioning state.
 *
 * There is exactly one embedding model, so this hook answers a single question —
 * does the Ollama server have it? — and owns the /api/pull download that provides
 * it when it does not.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EMBED_MODEL } from '../constants/rag';
import {
  describeInstallFailure,
  installEmbedModel,
} from '../services/rag/embedModelProvision';
import { isAbortError } from '../utils/errors';
import { isEmbedModelInstalled } from '../utils/rag/embedModelSelector';
import { logger } from '../utils/logger';
import type { EmbedModelInstallState, ModelCapabilities, ModelInfo } from '../types';

export interface UseEmbedModelReturn {
  /** The embedding model to embed with, or undefined while the server lacks it. */
  embedModel: string | undefined;
  install: EmbedModelInstallState;
  startInstall: () => void;
  cancelInstall: () => void;
  dismissInstallError: () => void;
}

const IDLE_INSTALL: EmbedModelInstallState = { status: 'idle' };

export function useEmbedModel(
  models: ModelInfo[],
  capabilities: Record<string, ModelCapabilities>,
  hostUrl: string | undefined,
  onInstalled?: () => Promise<void> | void
): UseEmbedModelReturn {
  const [rawInstall, setInstall] = useState<EmbedModelInstallState>(IDLE_INSTALL);
  // The server a download was started against. Switching servers invalidates it,
  // so stale progress is ignored during render instead of cleared in an effect.
  const [installHost, setInstallHost] = useState<string | undefined>(hostUrl);
  const abortRef = useRef<AbortController | null>(null);

  const install = installHost === hostUrl ? rawInstall : IDLE_INSTALL;

  const installed = useMemo(
    () => isEmbedModelInstalled(models, capabilities),
    [models, capabilities]
  );

  // A freshly pulled model is usable before /api/tags has been re-read.
  const embedModel = installed || install.status === 'installed' ? EMBED_MODEL : undefined;

  // Cancels a download belonging to a server we are no longer talking to.
  // Clearing the ref marks it superseded, so its late callbacks write nothing.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [hostUrl]);

  const cancelInstall = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setInstall(IDLE_INSTALL);
  }, []);

  const startInstall = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    // The one ownership rule: only the install whose controller is still in the
    // ref may move the state machine. A cancelled, superseded or unmounted
    // download writes nothing.
    const stillOwner = (): boolean => abortRef.current === controller;
    setInstallHost(hostUrl);

    setInstall({ status: 'installing', model: EMBED_MODEL, percent: 0 });
    logger.log('[useEmbedModel] Installing', EMBED_MODEL);

    installEmbedModel({
      model: EMBED_MODEL,
      hostUrl,
      signal: controller.signal,
      onProgress: ({ percent, statusText }) => {
        if (!stillOwner()) return;
        setInstall({ status: 'installing', model: EMBED_MODEL, percent, statusText });
      },
    })
      .then(async () => {
        if (!stillOwner()) return;
        setInstall({ status: 'installed', model: EMBED_MODEL, percent: 100 });
        await onInstalled?.();
      })
      .catch((error) => {
        if (!stillOwner()) {
          logger.log('[useEmbedModel] Superseded install finished, ignoring its result');
          return;
        }
        if (isAbortError(error)) {
          logger.log('[useEmbedModel] Install cancelled');
          setInstall(IDLE_INSTALL);
          return;
        }
        const message = describeInstallFailure(error);
        logger.error('[useEmbedModel] Install failed:', message);
        setInstall({ status: 'error', model: EMBED_MODEL, error: message });
      })
      .finally(() => {
        if (stillOwner()) {
          abortRef.current = null;
        }
      });
  }, [hostUrl, onInstalled]);

  const dismissInstallError = useCallback(() => {
    setInstall(IDLE_INSTALL);
  }, []);

  return { embedModel, install, startInstall, cancelInstall, dismissInstallError };
}
