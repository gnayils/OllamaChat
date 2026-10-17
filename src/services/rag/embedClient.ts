/**
 * Page-side transport for embeddings and model pulls.
 *
 * Mirrors src/services/ollama.ts: the background service worker owns the HTTP
 * (that is where host_permissions and the /api/ Origin-stripping DNR rule
 * apply), and this module fans progress back into the React app.
 */

import { sendExtensionMessage } from '../../shared/messaging';
import { TIMEOUTS } from '../../constants/timeouts';
import { logger } from '../../utils/logger';

/** One /api/pull progress line, forwarded from the service worker. */
export interface PullProgressUpdate {
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
}

interface PullStreamMessage {
  type?: string;
  requestId?: string;
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
  error?: string;
}

/**
 * Embed a batch of texts. Vectors come back as number[][] and are converted to
 * Float32Array once, at ingest.
 *
 * What a refusal means, and how the pipeline recovers from one, is decided by
 * `embedChildren` in ./embedding.ts — not here, and not by a second copy of that
 * logic in the evaluation harness.
 */
export async function embedTexts(
  texts: string[],
  model: string,
  hostUrl: string | undefined,
  signal?: AbortSignal
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }
  if (signal?.aborted) {
    throw new DOMException('Embedding aborted', 'AbortError');
  }

  const response = await sendExtensionMessage<{ embeddings?: number[][] }>({
    type: 'OLLAMA_EMBED',
    model,
    input: texts,
    hostUrl,
  });

  return response.embeddings ?? [];
}

export async function embedText(
  text: string,
  model: string,
  hostUrl: string | undefined,
  signal?: AbortSignal
): Promise<number[]> {
  const [vector] = await embedTexts([text], model, hostUrl, signal);
  if (!vector) {
    throw new Error('Embedding request returned no vector');
  }
  return vector;
}

/**
 * Ask Ollama to download a model, reporting progress.
 *
 * Uses the long-lived-port pattern rather than request/response because a pull
 * runs for minutes and the shared messaging helper has a 30s timeout. The port
 * also keeps the service worker alive; disconnecting it cancels the pull, which
 * Ollama resumes from its cache on the next attempt.
 */
export async function pullModelWithProgress(
  model: string,
  hostUrl: string | undefined,
  options: { signal?: AbortSignal; onProgress?: (progress: PullProgressUpdate) => void } = {}
): Promise<void> {
  const { signal, onProgress } = options;
  const requestId = `pull-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  logger.log('[RAG] Starting model pull:', model, 'requestId:', requestId);

  const progressQueue: PullProgressUpdate[] = [];
  let error: Error | null = null;
  let isComplete = false;
  let lastActivityTime = Date.now();

  const messageListener = (message: PullStreamMessage): void => {
    if (message?.requestId !== requestId) return;

    lastActivityTime = Date.now();

    if (message.type === 'OLLAMA_PULL_PROGRESS') {
      progressQueue.push({
        status: message.status,
        digest: message.digest,
        total: message.total,
        completed: message.completed,
      });
    } else if (message.type === 'OLLAMA_PULL_COMPLETE') {
      isComplete = true;
    } else if (message.type === 'OLLAMA_PULL_ERROR') {
      error = new Error(message.error ?? `Failed to pull ${model}`);
      isComplete = true;
    }
  };

  chrome.runtime.onMessage.addListener(messageListener);
  const port = chrome.runtime.connect({ name: `ollama-stream-${requestId}` });

  const keepaliveInterval = setInterval(() => {
    try {
      port.postMessage({ type: 'keepalive' });
    } catch {
      // Port already disconnected; the abort path will surface the failure.
    }
  }, TIMEOUTS.KEEPALIVE_INTERVAL);

  chrome.runtime.sendMessage({ type: 'OLLAMA_PULL', model, hostUrl, requestId });

  try {
    while (!isComplete) {
      if (signal?.aborted) {
        throw new DOMException('Model pull aborted', 'AbortError');
      }
      if (error !== null) {
        throw error;
      }
      if (Date.now() - lastActivityTime > TIMEOUTS.PULL_INACTIVITY) {
        throw new Error(
          `No progress from the Ollama server for ${TIMEOUTS.PULL_INACTIVITY / 1000}s while pulling ${model}.`
        );
      }

      if (progressQueue.length > 0) {
        onProgress?.(progressQueue.shift()!);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }

    while (progressQueue.length > 0) {
      onProgress?.(progressQueue.shift()!);
    }
    if (error !== null) {
      throw error;
    }

    logger.log('[RAG] Model pull complete:', model);
  } finally {
    chrome.runtime.onMessage.removeListener(messageListener);
    clearInterval(keepaliveInterval);
    port.disconnect();
  }
}
