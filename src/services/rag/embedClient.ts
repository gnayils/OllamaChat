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
import { portStream } from '../portStream';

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
 * A pull runs for minutes, so it uses the worker-stream transport rather than
 * the request/response helper (which has a 30s timeout). Disconnecting the
 * port cancels the pull, which Ollama resumes from its cache next time.
 */
export async function pullModelWithProgress(
  model: string,
  hostUrl: string | undefined,
  options: { signal?: AbortSignal; onProgress?: (progress: PullProgressUpdate) => void } = {}
): Promise<void> {
  const { signal, onProgress } = options;
  const requestId = `pull-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  logger.log('[RAG] Starting model pull:', model, 'requestId:', requestId);

  const messages = portStream<PullStreamMessage>({
    requestId,
    signal,
    abortMessage: 'Model pull aborted',
    inactivityMs: TIMEOUTS.PULL_INACTIVITY,
    inactivityError: () => new Error(
      `No progress from the Ollama server for ${TIMEOUTS.PULL_INACTIVITY / 1000}s while pulling ${model}.`
    ),
    start: () => {
      chrome.runtime.sendMessage({ type: 'OLLAMA_PULL', model, hostUrl, requestId });
    },
  });

  for await (const message of messages) {
    switch (message.type) {
      case 'OLLAMA_PULL_PROGRESS':
        onProgress?.({
          status: message.status,
          digest: message.digest,
          total: message.total,
          completed: message.completed,
        });
        break;
      case 'OLLAMA_PULL_COMPLETE':
        logger.log('[RAG] Model pull complete:', model);
        return;
      case 'OLLAMA_PULL_ERROR':
        throw new Error(message.error ?? `Failed to pull ${model}`);
      default:
        break;
    }
  }
}
