/**
 * Local RAG Types
 *
 * All states are string-literal unions: `enum` is forbidden by
 * `erasableSyntaxOnly` in tsconfig.app.json.
 */

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

/** One page of extracted text, with its 1-based page number. */
export interface PdfPage {
  page: number;
  text: string;
}

/**
 * Result of extracting a PDF page-by-page. Deliberately NOT truncated —
 * the whole document must reach the chunker.
 */
export interface PdfPageExtractResult {
  fileName: string;
  pageCount: number;
  pages: PdfPage[];
  totalChars: number;
  /** Pages that yielded no text at all; nonzero on scanned/image PDFs. */
  emptyPageCount: number;
  error?: string;
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

export interface ChunkOptions {
  maxChars: number;
  overlapChars: number;
  maxChunksPerPage: number;
}

/** A piece of a document, carrying an exact page number for citation. */
export interface TextChunk {
  chunkId: string;
  docId: string;
  page: number;
  /** Rendered page label, e.g. "--- Page 12 ---". */
  pageMarker: string;
  text: string;
  /** Index within its page. */
  index: number;
}

// ---------------------------------------------------------------------------
// Vector store
// ---------------------------------------------------------------------------

/** A chunk with its embedding attached. Vectors are stored L2-normalized. */
export interface IndexedChunk {
  chunkId: string;
  page: number;
  pageMarker: string;
  text: string;
  vector: Float32Array;
}

export interface VectorIndex {
  docId: string;
  name: string;
  pageCount: number;
  /** Embedding model used; the primary mismatch guard, checked before dimension. */
  embedModel: string;
  dimension: number;
  chunks: IndexedChunk[];
  createdAt: number;
}

export interface RetrievalResult {
  docId: string;
  chunkId: string;
  page: number;
  pageMarker: string;
  text: string;
  score: number;
}

/** Why a retrieval or search could not run. Control flow the UI must render. */
export type RagFailureReason =
  | 'model-changed'
  | 'dimension-mismatch'
  | 'embed-failed'
  | 'no-index';

/** How the excerpts were chosen: by the question, or as a document overview. */
export type RetrievalMode = 'query' | 'overview';

export type RetrievalOutcome =
  | { ok: true; chunks: RetrievalResult[]; bestScore: number; usedChars: number; mode: RetrievalMode }
  | { ok: false; reason: RagFailureReason; message: string; indexModel?: string };

// ---------------------------------------------------------------------------
// Ingestion
// ---------------------------------------------------------------------------

export type IngestPhase = 'chunking' | 'embedding';

export interface IngestProgress {
  phase: IngestPhase;
  completed: number;
  total: number;
}

export type IngestOutcome =
  | { ok: true; docId: string; chunkCount: number; dimension: number }
  | { ok: false; reason: RagFailureReason | 'no-text' | 'too-large'; message: string };

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------

export type RagIndexStatus =
  | 'idle'
  | 'chunking'
  | 'embedding'
  | 'indexed'
  | 'error';

/** Per-attachment indexing state, mirrored onto the PDF attachment chip. */
export interface RagAttachmentState {
  status: RagIndexStatus;
  completed: number;
  total: number;
  chunkCount: number;
  docId: string;
  embedModel: string;
  error?: string;
}

/**
 * PDF payload handed from the composer to useChat. Named because the inline
 * tuple was previously duplicated in four places.
 *
 * An indexed document carries `docId` with an empty `content` — the text lives
 * in the vector store, not in the payload.
 */
export interface PdfAttachmentPayload {
  name: string;
  content: string;
  pageCount: number;
  docId?: string;
}

/** Display-only record of what was retrieved for one user turn. */
export interface RetrievedChunkRef {
  docId: string;
  docName: string;
  chunkId: string;
  page: number;
  score: number;
}

// ---------------------------------------------------------------------------
// Embed model provisioning
// ---------------------------------------------------------------------------

export type EmbedModelInstallStatus = 'idle' | 'installing' | 'error' | 'installed';

export interface EmbedModelInstallState {
  status: EmbedModelInstallStatus;
  model?: string;
  /** 0..100 for the largest blob; undefined while in a non-byte phase. */
  percent?: number;
  /** Raw Ollama status text, e.g. "pulling 970aa74c0a90". */
  statusText?: string;
  error?: string;
}
