/**
 * Embedding Model Provisioning
 *
 * The extension never downloads model weights itself: it asks the Ollama server
 * to pull them via /api/pull and renders the streamed progress. Ollama owns the
 * transfer, so a cancelled or interrupted pull resumes from its own cache.
 */

import { pullModelWithProgress } from './embedClient';
import { logger } from '../../utils/logger';

export interface InstallProgress {
  /** 0..100 for the dominant blob; undefined during non-byte phases. */
  percent?: number;
  /** Raw Ollama status text, e.g. "pulling 970aa74c0a90". */
  statusText?: string;
}

interface BlobProgress {
  total: number;
  completed: number;
}

/**
 * Ollama reports progress per blob and the blobs are not cumulative, so a
 * percentage summed across them would jump backwards. The model weights blob
 * dominates the download and is monotonic, so that one drives the bar.
 */
function dominantBlob(blobs: Map<string, BlobProgress>): BlobProgress | undefined {
  let best: BlobProgress | undefined;
  for (const blob of blobs.values()) {
    if (best === undefined || blob.total > best.total) {
      best = blob;
    }
  }
  return best;
}

export async function installEmbedModel(options: {
  model: string;
  hostUrl: string | undefined;
  signal?: AbortSignal;
  onProgress?: (progress: InstallProgress) => void;
}): Promise<void> {
  const { model, hostUrl, signal, onProgress } = options;
  const blobs = new Map<string, BlobProgress>();

  logger.log('[RAG] Installing embedding model:', model);

  await pullModelWithProgress(model, hostUrl, {
    signal,
    onProgress: (update) => {
      if (
        update.digest !== undefined &&
        typeof update.total === 'number' &&
        typeof update.completed === 'number'
      ) {
        blobs.set(update.digest, { total: update.total, completed: update.completed });
      }

      const dominant = dominantBlob(blobs);
      if (dominant !== undefined && dominant.total > 0) {
        const percent = Math.min(100, Math.round((dominant.completed / dominant.total) * 100));
        onProgress?.({ percent, statusText: update.status });
      } else {
        onProgress?.({ statusText: update.status });
      }
    },
  });

  logger.log('[RAG] Embedding model installed:', model);
}

export function isCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Ollama's own error text is more useful than anything we could summarize, so
 * it is passed through verbatim. Only cancellation gets custom copy, because
 * "the request was aborted" hides the fact that retrying is nearly free.
 */
export function describeInstallFailure(error: unknown): string {
  if (isCancellation(error)) {
    return 'Download cancelled. Ollama kept the partial file, so installing again resumes where it stopped.';
  }

  const raw = error instanceof Error ? error.message : String(error);
  return raw.length > 0 ? raw : 'The Ollama server could not download the embedding model.';
}
