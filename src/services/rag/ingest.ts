/**
 * Document Ingestion
 *
 * Orchestrates chunk -> embed -> commit for one attached PDF. The commit is
 * all-or-nothing: a partially embedded index is worse than none, because a
 * retrieval miss on the un-embedded half looks exactly like "the document does
 * not mention this".
 */

import {
  EMBED_BATCH_SIZE,
  EMBED_WARMUP_BATCH,
  RAG_MAX_TOTAL_CHUNKS,
  RAG_MIN_EXTRACTED_CHARS,
} from '../../constants/rag';
import { logger } from '../../utils/logger';
import { chunkPages, makeDocId } from '../../utils/rag/chunker';
import {
  createIndex,
  getIndex,
  normalize,
  putIndex,
  removeIndex,
  totalChunks,
} from '../../utils/rag/vectorStore';
import { embedTexts } from './embedClient';
import type { IndexedChunk, IngestOutcome, IngestProgress, PdfPage, TextChunk } from '../../types';

export interface IngestRequest {
  file: { name: string; size: number; lastModified: number };
  pages: PdfPage[];
  totalChars: number;
  pageCount: number;
  embedModel: string;
  hostUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: IngestProgress) => void;
}

/**
 * Errors where a retry cannot help. Ollama puts these in the response body, and
 * the message router forwards that text verbatim, so matching is on substrings.
 */
const FATAL_PATTERNS = [
  'not found',
  'does not support embeddings',
  'failed to fetch',
  'connection refused',
];

function isFatalEmbedError(message: string): boolean {
  const lower = message.toLowerCase();
  return FATAL_PATTERNS.some((pattern) => lower.includes(pattern));
}

function isTimeoutError(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('timed out') || lower.includes('timeout');
}

/**
 * Embed every chunk, reporting progress after each batch.
 *
 * The first batch is a single text so that loading a cold model cannot exhaust
 * the request timeout for the whole batch. Batch size then halves on any
 * timeout, which lets the pipeline settle on whatever the local machine can
 * actually sustain instead of assuming a fixed speed.
 */
async function embedChunks(
  chunks: TextChunk[],
  model: string,
  hostUrl: string | undefined,
  signal: AbortSignal | undefined,
  onProgress: ((progress: IngestProgress) => void) | undefined
): Promise<number[][]> {
  const vectors: number[][] = [];
  let offset = 0;
  let batchSize = EMBED_WARMUP_BATCH;

  while (offset < chunks.length) {
    if (signal?.aborted) {
      throw new DOMException('Indexing aborted', 'AbortError');
    }

    const batch = chunks.slice(offset, offset + batchSize);
    const texts = batch.map((chunk) => chunk.text);

    try {
      const embeddings = await embedTexts(texts, model, hostUrl, signal);
      if (embeddings.length !== texts.length) {
        throw new Error(
          `Embedding server returned ${embeddings.length} vectors for ${texts.length} chunks.`
        );
      }

      vectors.push(...embeddings);
      offset += batch.length;
      if (batchSize < EMBED_BATCH_SIZE) {
        batchSize = EMBED_BATCH_SIZE;
      }

      onProgress?.({ phase: 'embedding', completed: offset, total: chunks.length });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      if (isFatalEmbedError(message)) {
        logger.error('[RAG] Fatal embedding error, giving up:', message);
        throw error;
      }
      if (isTimeoutError(message) && batchSize > 1) {
        batchSize = Math.max(1, Math.floor(batchSize / 2));
        logger.warn(`[RAG] Embed batch timed out; retrying with batch size ${batchSize}`);
        continue;
      }

      throw error;
    }
  }

  return vectors;
}

/**
 * Chunk, embed and index one document. Resolving the same file twice reuses the
 * existing index rather than re-embedding it.
 */
export async function ingestDocument(request: IngestRequest): Promise<IngestOutcome> {
  const { file, pages, totalChars, pageCount, embedModel, hostUrl, signal, onProgress } = request;
  const docId = makeDocId(file);

  const existing = getIndex(docId);
  if (existing && existing.embedModel === embedModel) {
    logger.log('[RAG] Reusing existing index for', file.name, existing.chunks.length, 'chunks');
    return { ok: true, docId, chunkCount: existing.chunks.length, dimension: existing.dimension };
  }
  if (existing) {
    removeIndex(docId);
  }

  if (totalChars < RAG_MIN_EXTRACTED_CHARS) {
    return {
      ok: false,
      reason: 'no-text',
      message:
        pageCount > 0
          ? `No selectable text was found in "${file.name}". It is probably a scan, which needs OCR before it can be searched.`
          : `"${file.name}" contains no text.`,
    };
  }

  onProgress?.({ phase: 'chunking', completed: 0, total: 0 });

  const chunks = chunkPages(docId, pages);
  if (chunks.length === 0) {
    return { ok: false, reason: 'no-text', message: `"${file.name}" produced no indexable text.` };
  }

  if (totalChunks() + chunks.length > RAG_MAX_TOTAL_CHUNKS) {
    return {
      ok: false,
      reason: 'too-large',
      message: `"${file.name}" needs ${chunks.length} chunks, above the ${RAG_MAX_TOTAL_CHUNKS} limit for in-memory indexing.`,
    };
  }

  onProgress?.({ phase: 'embedding', completed: 0, total: chunks.length });

  let vectors: number[][];
  try {
    vectors = await embedChunks(chunks, embedModel, hostUrl, signal, onProgress);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      logger.log('[RAG] Indexing cancelled for', file.name);
      return { ok: false, reason: 'embed-failed', message: 'Indexing was cancelled.' };
    }
    const message = error instanceof Error ? error.message : String(error);
    logger.error('[RAG] Indexing failed for', file.name, message);
    return { ok: false, reason: 'embed-failed', message };
  }

  const dimension = vectors[0].length;
  if (vectors.some((vector) => vector.length !== dimension)) {
    return {
      ok: false,
      reason: 'dimension-mismatch',
      message: `${embedModel} returned vectors of inconsistent length. The model may have been replaced mid-index.`,
    };
  }

  const indexedChunks: IndexedChunk[] = chunks.map((chunk, i) => ({
    chunkId: chunk.chunkId,
    page: chunk.page,
    pageMarker: chunk.pageMarker,
    text: chunk.text,
    vector: normalize(vectors[i]),
  }));

  putIndex(
    createIndex(
      { docId, name: file.name, pageCount, embedModel, dimension },
      indexedChunks
    )
  );

  logger.log(
    `[RAG] Indexed "${file.name}": ${indexedChunks.length} chunks, ${dimension}-dim, model ${embedModel}`
  );

  return { ok: true, docId, chunkCount: indexedChunks.length, dimension };
}
