/**
 * Driving the Embedder
 *
 * The loop that turns children into vectors, including what happens when the
 * server refuses one.
 *
 * Transport is injected rather than imported: the page passes `embedTexts` (which
 * reaches Ollama through the service worker), and the evaluation harness passes its
 * own fetch. That matters because the recovery below decides whether a document's
 * text survives — it must be the code that ships, not a copy of it.
 *
 * The contract is `truncate:false` on the request, set in src/api/ollama/client.ts.
 * An input that will not fit the model's window is therefore refused instead of
 * quietly embedded as its own prefix, and this module is what makes that refusal
 * recoverable.
 */

import { isOversizeRejection } from '../../shared/embedContract';
import { EMBED_BATCH_SIZE, EMBED_MAX_BISECTIONS, EMBED_WARMUP_BATCH } from '../../constants/rag';
import { logger } from '../../utils/logger';
import { makeSplitId, splitChildText } from '../../utils/rag/chunker';
import type { TextChunk } from '../../types';

/** Sends one batch of texts and returns one vector per text, in order. */
export type EmbedTransport = (texts: string[]) => Promise<number[][]>;

/** A child that made it into the index: the exact text the server accepted. */
export interface EmbeddedChild {
  chunk: TextChunk;
  vector: number[];
}

export interface EmbedResult {
  embedded: EmbeddedChild[];
  /** Children refused even after every split was used up. Their text is not in the index. */
  dropped: number;
  requests: number;
}

export interface EmbedOptions {
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}

/**
 * Errors where a retry cannot help. Ollama puts these in the response body and the
 * message router forwards that text verbatim, so matching stays on substrings.
 */
const FATAL_PATTERNS = ['not found', 'does not support embeddings', 'failed to fetch', 'connection refused'];

function isFatalError(message: string): boolean {
  const lower = message.toLowerCase();
  return FATAL_PATTERNS.some((pattern) => lower.includes(pattern));
}

function isTimeout(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('timed out') || lower.includes('timeout');
}

/** One child while it is being embedded. `depth` counts the splits it survived. */
interface QueueItem {
  chunk: TextChunk;
  depth: number;
}

/**
 * Embed every child, reporting progress after each batch.
 *
 * Three failures mean three different things and get three responses. The first
 * batch is one text so a cold model cannot exhaust the deadline for a whole batch.
 * A timeout halves the batch, which lets the pipeline settle on whatever the local
 * machine sustains. An oversize rejection is the contract talking: the batch
 * narrows to one request to find the offender, that child is cut in half and both
 * halves go back through the queue, so the text stays in the index and its tail is
 * never dropped in silence. After EMBED_MAX_BISECTIONS the child is counted as
 * dropped — a section that will not fit is a fact about the document, not a retry.
 */
export async function embedChildren(
  children: TextChunk[],
  embed: EmbedTransport,
  options: EmbedOptions = {}
): Promise<EmbedResult> {
  const { signal, onProgress } = options;
  const queue: QueueItem[] = children.map((chunk) => ({ chunk, depth: 0 }));
  const embedded: EmbeddedChild[] = [];
  let dropped = 0;
  let requests = 0;
  let offset = 0;
  let batchSize = EMBED_WARMUP_BATCH;

  while (offset < queue.length) {
    if (signal?.aborted) {
      throw new DOMException('Indexing aborted', 'AbortError');
    }

    const batch = queue.slice(offset, offset + batchSize);
    const texts = batch.map((item) => item.chunk.text);

    try {
      const embeddings = await embed(texts);
      requests += 1;

      if (embeddings.length !== texts.length) {
        throw new Error(`Embedding server returned ${embeddings.length} vectors for ${texts.length} chunks.`);
      }

      for (let i = 0; i < batch.length; i++) {
        embedded.push({ chunk: batch[i].chunk, vector: embeddings[i] });
      }

      offset += batch.length;
      if (batchSize < EMBED_BATCH_SIZE) {
        batchSize = EMBED_BATCH_SIZE;
      }

      onProgress?.(embedded.length, queue.length);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      if (isFatalError(message)) {
        logger.error('[RAG] Fatal embedding error, giving up:', message);
        throw error;
      }

      if (isOversizeRejection(error)) {
        if (batch.length > 1) {
          batchSize = 1;
          logger.warn('[RAG] An embed batch was refused as too long; retrying it one child at a time');
          continue;
        }

        const offender = batch[0];
        const halves = offender.depth >= EMBED_MAX_BISECTIONS ? null : splitChildText(offender.chunk.text);
        if (halves === null) {
          dropped += 1;
          logger.warn(
            `[RAG] Dropped a ${offender.chunk.text.length}-char child of "${offender.chunk.docId}" ` +
              `after ${offender.depth} split(s); the embedder still refused it.`
          );
          offset += 1;
          continue;
        }

        logger.warn(
          `[RAG] A ${offender.chunk.text.length}-char child was refused; embedding it as two halves instead`
        );
        queue.splice(
          offset,
          1,
          ...halves.map((text, part): QueueItem => ({
            chunk: { ...offender.chunk, chunkId: makeSplitId(offender.chunk.chunkId, part), text },
            depth: offender.depth + 1,
          }))
        );
        continue;
      }

      if (isTimeout(message) && batchSize > 1) {
        batchSize = Math.max(1, Math.floor(batchSize / 2));
        logger.warn(`[RAG] Embed batch timed out; retrying with batch size ${batchSize}`);
        continue;
      }

      throw error;
    }
  }

  return { embedded, dropped, requests };
}
