/**
 * Local RAG Types
 *
 * All states are string-literal unions: `enum` is forbidden by
 * `erasableSyntaxOnly` in tsconfig.app.json.
 */

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

/**
 * Character counts by writing system, used to decide whether an index can
 * answer a question at all. A document that draws Chinese glyphs but carries no
 * CID-to-Unicode mapping extracts as pure Latin, and only a census shows that.
 */
export interface ScriptCensus {
  /** CJK ideographs (Han, plus the ext-B plane). */
  cjk: number;
  /** Hiragana and katakana. */
  kana: number;
  hangul: number;
  latin: number;
  digits: number;
  /** Everything else that is not whitespace: punctuation, math, arrows. */
  symbols: number;
  whitespace: number;
}

/** The writing systems a question is written in. */
export type ScriptTag = keyof Omit<ScriptCensus, 'whitespace'>;

/**
 * How much of a page's text pdf.js was asked to draw but could not decode.
 *
 * Measured from the operator list: a `showText` op whose glyph array is empty
 * means the content stream showed a string in a font whose code points pdf.js
 * could not map. Healthy PDFs score 0.000; a Chinese book typeset with
 * Identity-H subsets and no ToUnicode CMap scores 0.217.
 */
export interface GlyphLossReport {
  /** Text-showing operators seen. */
  shows: number;
  /** Of those, ones that rendered zero glyphs. */
  emptyShows: number;
  ratio: number;
}

/** One page of extracted text, with its 1-based page number. */
export interface PdfPage {
  page: number;
  text: string;
  census: ScriptCensus;
}

/**
 * The stable identity of an uploaded file. `makeDocId` is built from these
 * fields, so every layer that needs a document id speaks this shape instead of
 * requiring the whole `File`.
 */
export interface FileIdentity {
  name: string;
  size: number;
  lastModified: number;
}

/** Why a document cannot be searched, or absent when it can. */
export interface DocumentCapability {
  kind: 'glyph-loss' | 'no-text';
  /** False when the document is indexed anyway and only partially readable. */
  blocking: boolean;
  message: string;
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
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
  error?: string;
}

// ---------------------------------------------------------------------------
// Block model
// ---------------------------------------------------------------------------

/**
 * What a run of lines is, decided before anything is split. `heading` builds the
 * section path, `code` must never share a chunk with prose, `table` is a bail-out
 * signal for data semantic search is the wrong tool for.
 */
export type BlockKind = 'heading' | 'code' | 'table' | 'paragraph';

/** One run of same-typed lines within a page. */
export interface TextBlock {
  /** Unique within the document; `<page>::b<n>`. */
  blockId: string;
  page: number;
  kind: BlockKind;
  /** Block text with its lines already rejoined. */
  text: string;
  /** Heading trail above this block, e.g. "Chapter 2. Compile Time Evaluation > 2.1 Constant Expressions". */
  sectionPath: string;
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

export interface ChunkOptions {
  /** Child ceiling for Latin text; dense CJK scales toward `childMaxCharsCjk`. */
  childMaxCharsLatin: number;
  childMaxCharsCjk: number;
  /** Fragments shorter than this are dropped unless they are the whole block. */
  childMinChars: number;
  /** Below this a parent is a fragment of its section and gets merged back. */
  parentMinChars: number;
  parentMaxChars: number;
  /** CJK ends of the parent band; dense CJK scales toward these. */
  parentMinCharsCjk: number;
  parentMaxCharsCjk: number;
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
  /** The reading unit this child is embedded from; expanded into at retrieval. */
  parentId: string;
  sectionPath: string;
  /** Dominant block type, so a code child can be presented differently. */
  kind: BlockKind;
}

/**
 * The unit shown to the model: a section, or a slice of one. Parents are stored
 * whole and never embedded — small children decide what is relevant, and the
 * parent supplies the context around it.
 */
export interface ParentBlock {
  parentId: string;
  docId: string;
  page: number;
  sectionPath: string;
  text: string;
}

/** What chunking a document produces: the embedding units and the reading units. */
export interface DocumentPlan {
  children: TextChunk[];
  parents: ParentBlock[];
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
  parentId: string;
  sectionPath: string;
  kind: BlockKind;
}

export interface VectorIndex {
  docId: string;
  name: string;
  pageCount: number;
  /** Embedding model used; the primary mismatch guard, checked before dimension. */
  embedModel: string;
  dimension: number;
  chunks: IndexedChunk[];
  /** Reading units the children expand into; never embedded, never searched. */
  parents: ParentBlock[];
  createdAt: number;
  /** Writing systems actually indexed. A blocked document has an empty chunk list and a census of what survived. */
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
  /** Present when extraction proved the document is not (fully) searchable. */
  capability?: DocumentCapability;
  /** Layout of this record; set by `createIndex`, compared by `partitionIndexes`. */
  schemaVersion: number;
}

/**
 * One injected excerpt.
 *
 * `chunkId` and `score` identify the child that was matched — the unit whose
 * vector was compared — while `text`, `page` and `sectionPath` come from the
 * parent it belongs to, which is what the model actually reads.
 */
export interface RetrievalResult {
  docId: string;
  chunkId: string;
  page: number;
  pageMarker: string;
  text: string;
  score: number;
  parentId: string;
  sectionPath: string;
}
/** Why a retrieval or search could not run. Control flow the UI must render. */
export type RagFailureReason =
  | 'model-changed'
  | 'dimension-mismatch'
  /** Indexed by older code than the current `RAG_SCHEMA_VERSION`. */
  | 'schema-mismatch'
  | 'embed-failed'
  | 'no-index'
  | 'no-text'
  /** The PDF draws glyphs pdf.js cannot decode, so the text is not in the index. */
  | 'glyph-loss'
  /** The question is in a writing system the indexed text does not contain. */
  | 'script-missing';

/** How the excerpts were chosen: by the question, or as a document overview. */
export type RetrievalMode = 'query' | 'overview';

export type RetrievalOutcome =
  | {
      ok: true;
      chunks: RetrievalResult[];
      bestScore: number;
      usedChars: number;
      mode: RetrievalMode;
      /** How many attached documents this search actually covered, out of those attached. */
      documentCount: number;
      /** Set when part of a document was unreadable, so a miss is not proof of absence. */
      coverageWarning?: string;
    }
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
  | {
      ok: true;
      docId: string;
      chunkCount: number;
      dimension: number;
      /** Set when the index is usable but provably incomplete. */
      capability?: DocumentCapability;
    }
  | {
      ok: false;
      reason: RagFailureReason | 'too-large';
      message: string;
      /** Present when a blocked document was still registered so retrieval can explain it. */
      docId?: string;
      capability?: DocumentCapability;
    };

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------

export type RagIndexStatus =
  | 'idle'
  | 'chunking'
  | 'embedding'
  | 'indexed'
  /** Extraction proved the document carries no searchable text for its script. */
  | 'unreadable'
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
  /** Why the index is incomplete, when it is. Drives the chip's warning color. */
  capability?: DocumentCapability;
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

/** A stuffed text file handed from the composer to useChat. */
export interface TextFileAttachmentPayload {
  name: string;
  content: string;
  size: number;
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
