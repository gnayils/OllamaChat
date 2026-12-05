import type { EmbedModelInstallState, TabInfo } from '../../types';
import type { IndexRequest } from '../../hooks/useRagIndex';

interface BaseAttachment {
  id: string;
  timestamp: number;
}

export interface TabAttachment extends BaseAttachment {
  type: 'tab';
  tab: TabInfo;
}

export interface ImageAttachment extends BaseAttachment {
  type: 'image';
  name: string;
  base64: string;
}

export interface PdfAttachment extends BaseAttachment {
  type: 'pdf';
  name: string;
  file: File;
  extracting: boolean;
  error?: string;
  content?: string;
  pageCount?: number;
  /** Set when the document is large enough to be indexed instead of stuffed. */
  docId?: string;
}

export interface TextFileAttachment extends BaseAttachment {
  type: 'textFile';
  name: string;
  file: File;
  extracting: boolean;
  error?: string;
  content?: string;
  size?: number;
}

/** One chronological list is the single source of truth for every context item. */
export type Attachment = TabAttachment | ImageAttachment | PdfAttachment | TextFileAttachment;

/**
 * A large document held back until the embedding model exists. It is exactly an
 * index request minus the model — the model is what it is waiting for — so the
 * queue and the indexer cannot disagree about what a document carries.
 */
export type PendingRagDoc = Omit<IndexRequest, 'embedModel'>;

/** Local-RAG plumbing owned by App and consumed by the composer. */
export interface RagComposerProps {
  hostUrl?: string;
  embedModel?: string;
  install: EmbedModelInstallState;
  onStartInstall: () => void;
  onCancelInstall: () => void;
  onDismissInstallError: () => void;
}