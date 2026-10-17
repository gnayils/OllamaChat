/**
 * Document Ingestion
 *
 * Orchestrates chunk -> embed -> commit for one attached PDF. The commit is
 * all-or-nothing: a partially embedded index is worse than none, because a
 * retrieval miss on the un-embedded half looks exactly like "the document does
 * not mention this".
 *
 * One exception, deliberately: a child that `embedChildren` refuses to place —
 * even after EMBED_MAX_BISECTIONS splits — is dropped and counted in the ingest
 * log. Losing a pathological block (an unbroken base64 blob, say) beats refusing a
 * document the rest of which is perfectly searchable, but it is said out loud
 * rather than folded into the chunk count.
 */

import { RAG_MAX_TOTAL_CHUNKS } from '../../constants/rag';
import { logger } from '../../utils/logger';
import { makeDocId, planDocument } from '../../utils/rag/chunker';
import {
  createIndex,
  getIndex,
  normalize,
  putIndex,
  registerBlockedIndex,
  removeIndex,
  totalChunks,
} from '../../utils/rag/vectorStore';
import { assessExtraction } from './capability';
import { embedChildren, type EmbeddedChild } from './embedding';
import { embedTexts } from './embedClient';
import type {
  GlyphLossReport,
  IndexedChunk,
  IngestOutcome,
  IngestProgress,
  PdfPage,
  ScriptCensus,
} from '../../types';

export interface IngestRequest {
  file: { name: string; size: number; lastModified: number };
  pages: PdfPage[];
  totalChars: number;
  pageCount: number;
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
  embedModel: string;
  hostUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: IngestProgress) => void;
}

/**
 * Chunk, embed and index one document. Resolving the same file twice reuses the
 * existing index rather than re-embedding it.
 */
export async function ingestDocument(request: IngestRequest): Promise<IngestOutcome> {
  const { file, pages, totalChars, pageCount, census, glyphLoss, embedModel, hostUrl, signal, onProgress } =
    request;
  const docId = makeDocId(file);

  const existing = getIndex(docId);
  if (existing && existing.embedModel === embedModel && !existing.capability?.blocking) {
    logger.log('[RAG] Reusing existing index for', file.name, existing.chunks.length, 'chunks');
    return {
      ok: true,
      docId,
      chunkCount: existing.chunks.length,
      dimension: existing.dimension,
      capability: existing.capability,
    };
  }
  if (existing) {
    removeIndex(docId);
  }

  const capability = assessExtraction({
    fileName: file.name,
    pageCount,
    totalChars,
    census,
    glyphLoss,
  });

  if (capability?.blocking) {
    // Registered rather than dropped: an unanswered question about this file has
    // to come back with this reason, not with "no document is attached".
    registerBlockedIndex({ docId, name: file.name, pageCount, embedModel, census, glyphLoss, capability });
    logger.warn('[RAG] Refusing to index', file.name, capability.message);
    return { ok: false, reason: capability.kind, message: capability.message, docId, capability };
  }

  onProgress?.({ phase: 'chunking', completed: 0, total: 0 });

  const plan = planDocument(docId, pages);
  if (plan.children.length === 0) {
    return { ok: false, reason: 'no-text', message: `"${file.name}" produced no indexable text.` };
  }

  if (totalChunks() + plan.children.length > RAG_MAX_TOTAL_CHUNKS) {
    return {
      ok: false,
      reason: 'too-large',
      message: `"${file.name}" needs ${plan.children.length} chunks, above the ${RAG_MAX_TOTAL_CHUNKS} limit for in-memory indexing.`,
    };
  }

  onProgress?.({ phase: 'embedding', completed: 0, total: plan.children.length });

  let embedded: EmbeddedChild[] = [];
  let dropped = 0;
  try {
    const result = await embedChildren(plan.children, (texts) => embedTexts(texts, embedModel, hostUrl, signal), {
      signal,
      onProgress: (completed, total) => onProgress?.({ phase: 'embedding', completed, total }),
    });
    embedded = result.embedded;
    dropped = result.dropped;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      logger.log('[RAG] Indexing cancelled for', file.name);
      return { ok: false, reason: 'embed-failed', message: 'Indexing was cancelled.' };
    }
    const message = error instanceof Error ? error.message : String(error);
    logger.error('[RAG] Indexing failed for', file.name, message);
    return { ok: false, reason: 'embed-failed', message };
  }

  if (embedded.length === 0) {
    return {
      ok: false,
      reason: 'embed-failed',
      message: `${embedModel} refused every part of "${file.name}" as too long, so nothing was indexed.`,
    };
  }

  const dimension = embedded[0].vector.length;
  if (embedded.some((child) => child.vector.length !== dimension)) {
    return {
      ok: false,
      reason: 'dimension-mismatch',
      message: `${embedModel} returned vectors of inconsistent length. The model may have been replaced mid-index.`,
    };
  }

  const indexedChunks: IndexedChunk[] = embedded.map(({ chunk, vector }) => ({
    chunkId: chunk.chunkId,
    page: chunk.page,
    pageMarker: chunk.pageMarker,
    text: chunk.text,
    vector: normalize(vector),
    parentId: chunk.parentId,
    sectionPath: chunk.sectionPath,
    kind: chunk.kind,
  }));

  putIndex(
    createIndex(
      {
        docId,
        name: file.name,
        pageCount,
        embedModel,
        dimension,
        census,
        glyphLoss,
        capability: capability ?? undefined,
        parents: plan.parents,
      },
      indexedChunks
    )
  );

  logger.log(
    `[RAG] Indexed "${file.name}": ${indexedChunks.length} chunks, ${dimension}-dim, model ${embedModel}` +
      (capability ? `, warning: ${capability.kind}` : '') +
      (dropped > 0 ? `, ${dropped} child(ren) dropped for length` : '')
  );

  return {
    ok: true,
    docId,
    chunkCount: indexedChunks.length,
    dimension,
    capability: capability ?? undefined,
  };
}
