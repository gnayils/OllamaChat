/**
 * Local RAG Configuration
 *
 * Every tunable number for the retrieval pipeline lives here.
 */

/**
 * The single embedding model the extension uses for local document search.
 *
 * One model means one vector space: an index is only reusable while this model
 * is unchanged, so fixing the choice removes a whole class of mismatch. all-minilm
 * is the smallest embedding model Ollama ships, which keeps the install prompt
 * cheap to accept and the local index small.
 */
export const EMBED_MODEL = 'all-minilm';

/** Approximate download size in MB, shown before the pull starts. */
export const EMBED_MODEL_DOWNLOAD_MB = 46;

/**
 * Above this many extracted characters a document is retrieved from instead of
 * stuffed into the prompt in full.
 *
 * Not 100000 (where pdfProcessor truncates): below ~6k tokens stuffing has zero
 * recall loss and is strictly more accurate than top-k retrieval, so there is
 * no reason to retrieve. Above it stuffing either truncates or pushes the
 * system instructions out of the model's context window.
 */
export const RAG_THRESHOLD_CHARS = 24000;

/**
 * ~225 tokens. Sized for all-minilm, whose 256-token window is the smallest of
 * the models we offer: /api/embed defaults to `truncate: true`, so an oversized
 * chunk silently embeds only its first half rather than erroring.
 */
export const CHUNK_MAX_CHARS = 900;

/** ~17% of a chunk; recovers a clause cut at a boundary. */
export const CHUNK_OVERLAP_CHARS = 150;

/** Per-chunk token ceiling, enforced for dense CJK where chars underestimate tokens. */
export const CHUNK_MAX_TOKENS = 220;

/** 4 x 900 chars is roughly 900 tokens of injected context. */
export const RAG_TOP_K = 4;

/** Absolute cosine floor for nomic-embed-text-class models. */
export const RAG_MIN_SCORE = 0.35;

/** Also keep anything within this much of the best match, so one strong hit is not padded with three weak ones. */
export const RAG_RELATIVE_WINDOW = 0.15;

/**
 * Chunks sampled from the head and tail of each document when the user sends an
 * attachment with no question. Enough to frame the document without pretending
 * it is a real retrieval result.
 */
export const RAG_OVERVIEW_CHUNKS = 2;

/** Fraction of the model's context window spent on retrieved excerpts. */
export const RAG_CONTEXT_FRACTION = 0.25;

/** Assumed context window when ModelCapabilities.contextLength is unknown. */
export const RAG_ASSUMED_CONTEXT = 4096;

/** Floor and ceiling on injected excerpt characters, independent of context length. */
export const RAG_CONTEXT_MIN_CHARS = 2000;
export const RAG_CONTEXT_MAX_CHARS = 8000;

/** ~4800 tokens per request; ~1s warmed. The first batch is intentionally 1. */
export const EMBED_BATCH_SIZE = 16;

/** Chunks per request while embedding. One-text batch first so model load cannot time out. */
export const EMBED_WARMUP_BATCH = 1;

/** Beyond this a page is tabular data where semantic search is the wrong tool. */
export const RAG_MAX_CHUNKS_PER_PAGE = 60;

/** ~60MB of Float32Array at 768 dims; brute-force scan stays ~10-20ms below this. */
export const RAG_MAX_TOTAL_CHUNKS = 20000;

/** Below this with pages present, the PDF has no text layer at all. */
export const RAG_MIN_EXTRACTED_CHARS = 200;

/**
 * Ceiling on full-text stuffing. Documents under RAG_THRESHOLD_CHARS never get
 * near this; it exists so the small-document path keeps its historical behavior.
 */
export const STUFFING_CHAR_LIMIT = 100000;
