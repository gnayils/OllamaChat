/**
 * Per-attachment indexing state.
 *
 * Documents are embedded one at a time: the local Ollama server is the
 * bottleneck, so parallel documents would only contend for it. Requests that
 * arrive before an embedding model exists are queued and drained as soon as one
 * does, which is what makes "attach a 300-page PDF, then accept the install
 * prompt" work without the user re-attaching anything.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ingestDocument } from '../services/rag/ingest';
import { removeIndex } from '../utils/rag/vectorStore';
import { logger } from '../utils/logger';
import type { PdfPage, RagAttachmentState } from '../types';

export interface IndexRequest {
  docId: string;
  file: File;
  pages: PdfPage[];
  totalChars: number;
  pageCount: number;
  /**
   * Model to embed with. Set when re-indexing after a model switch, where
   * `embedModelRef` still holds the previous value for this tick.
   */
  embedModel?: string;
}

export interface UseRagIndexReturn {
  statuses: Record<string, RagAttachmentState>;
  startIndex: (request: IndexRequest) => void;
  cancelIndex: (docId: string) => void;
  clearStatus: (docId: string) => void;
}

export function useRagIndex(
  embedModel: string | undefined,
  hostUrl: string | undefined
): UseRagIndexReturn {
  const [statuses, setStatuses] = useState<Record<string, RagAttachmentState>>({});

  const queueRef = useRef<IndexRequest[]>([]);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const drainingRef = useRef(false);
  const embedModelRef = useRef(embedModel);
  const hostUrlRef = useRef(hostUrl);

  embedModelRef.current = embedModel;
  hostUrlRef.current = hostUrl;

  const patchStatus = useCallback(
    (docId: string, patch: Partial<RagAttachmentState>) => {
      setStatuses((prev) => {
        const current = prev[docId];
        if (!current) return prev;
        return { ...prev, [docId]: { ...current, ...patch } };
      });
    },
    []
  );

  const cancelIndex = useCallback(
    (docId: string) => {
      controllersRef.current.get(docId)?.abort();
      controllersRef.current.delete(docId);
      queueRef.current = queueRef.current.filter((request) => request.docId !== docId);
      removeIndex(docId);
      setStatuses((prev) => {
        const next = { ...prev };
        delete next[docId];
        return next;
      });
    },
    []
  );

  const runIndex = useCallback(
    async (request: IndexRequest, model: string) => {
      const { docId, file, pages, totalChars, pageCount } = request;
      const controller = new AbortController();
      controllersRef.current.set(docId, controller);

      patchStatus(docId, { status: 'chunking', completed: 0, total: 0, error: undefined });

      const outcome = await ingestDocument({
        file,
        pages,
        totalChars,
        pageCount,
        embedModel: model,
        hostUrl: hostUrlRef.current,
        signal: controller.signal,
        onProgress: (progress) => {
          patchStatus(docId, {
            status: progress.phase === 'chunking' ? 'chunking' : 'embedding',
            completed: progress.completed,
            total: progress.total,
          });
        },
      });

      controllersRef.current.delete(docId);

      if (outcome.ok) {
        patchStatus(docId, {
          status: 'indexed',
          completed: outcome.chunkCount,
          total: outcome.chunkCount,
          chunkCount: outcome.chunkCount,
          error: undefined,
        });
      } else {
        logger.warn('[useRagIndex] Indexing failed for', file.name, outcome.message);
        patchStatus(docId, { status: 'error', error: outcome.message });
      }
    },
    [patchStatus]
  );

  const drain = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;

    try {
      while (queueRef.current.length > 0) {
        const next = queueRef.current[0];
        const model = next.embedModel ?? embedModelRef.current;
        if (!model) return;
        const request = queueRef.current.shift()!;
        await runIndex(request, model);
      }
    } finally {
      drainingRef.current = false;
    }
  }, [runIndex]);

  // A model arriving later (install finished, or the server list loaded) drains
  // whatever queued up while there was none.
  useEffect(() => {
    if (!embedModel || queueRef.current.length === 0) return;
    void drain();
  }, [embedModel, drain]);

  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    };
  }, []);

  const startIndex = useCallback(
    (request: IndexRequest) => {
      const existing = statuses[request.docId];
      if (existing && existing.status !== 'error' && existing.status !== 'idle') {
        return;
      }

      setStatuses((prev) => ({
        ...prev,
        [request.docId]: {
          status: 'idle',
          completed: 0,
          total: 0,
          chunkCount: 0,
          docId: request.docId,
          embedModel: request.embedModel ?? embedModelRef.current ?? '',
        },
      }));

      if (queueRef.current.some((queued) => queued.docId === request.docId)) return;
      queueRef.current.push(request);
      void drain();
    },
    [statuses, drain]
  );

  const clearStatus = useCallback((docId: string) => {
    setStatuses((prev) => {
      const next = { ...prev };
      delete next[docId];
      return next;
    });
  }, []);

  return { statuses, startIndex, cancelIndex, clearStatus };
}
