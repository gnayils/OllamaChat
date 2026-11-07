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
 * Child ceilings, by script. A child is the embedding unit, so its budget is what
 * has to fit the model's context window — and the window is measured in tokens,
 * which is why `EMBED_TOKEN_BUDGET` below caps these independently.
 *
 * These are the *meaning* ends: 450 Latin because a child should mean one thing,
 * 200 CJK because that is roughly how much Chinese fits in the window anyway. The
 * earlier 900-character ceiling was past the point `/api/embed` truncated silently,
 * which is how whole sentence tails went missing.
 */
export const CHILD_MAX_CHARS_LATIN = 450;
export const CHILD_MAX_CHARS_CJK = 200;

/**
 * How many tokens one child may spend of the embedder's window.
 *
 * `all-minilm` reports `context_length` 512 and `/api/embed` with `truncate:false`
 * refuses anything past it. Measured against the classes below, the per-character
 * estimate lands within about 5% of the real boundary — close, but a budget at 460
 * still called a 440-character run of `std::forward<T>(t)` affordable when the
 * server refused it at 439. The margin is what stands between an estimate and a
 * refused batch, so it is 14%, and any child it makes smaller than it had to be is
 * the cheaper failure.
 */
export const EMBED_TOKEN_BUDGET = 440;

/**
 * What one character costs that tokenizer, measured by binary-searching the
 * longest input of each class a local `all-minilm` accepts:
 *
 *   Latin prose   1159 chars  -> 0.44 tokens/char
 *   digits+spaces 1270 chars  -> 0.40
 *   C++ source     600 chars  -> 0.85
 *   mixed 中文+C++ 447 chars  -> 1.15
 *   base64, `::`-heavy idents 436-439 chars -> 1.17
 *   Chinese prose  254 chars  -> 2.01
 *   dash rules, `+`/`>` art   254 chars -> 2.01
 *
 * Weights are the measurement rounded up where a child must never be refused. They
 * are deliberately not a tokeniser: an unbroken base64 blob costs more per character
 * than any class here, and the server's refusal is still the authority on that one.
 */
export const TOKEN_COST_WORD = 0.5;
export const TOKEN_COST_CJK = 2.1;
export const TOKEN_COST_SYMBOL = 2.2;

/** Below this a child is a line fragment or a stray glyph; searching one is noise. */
export const CHILD_MIN_CHARS = 40;

/**
 * Parent size band. A parent is what the model reads, so it is sized by how much
 * context a chat model uses reliably rather than by the embedder: 900 chars keeps
 * a section whole, 1,400 stops a page of boilerplate from crowding the question.
 *
 * The band is in Latin characters. A Chinese glyph is not a character's worth of
 * context — measured on all-minilm's window, the same 512 tokens held ~1,150 Latin
 * characters but only ~275 CJK ones — so the CJK ends are the same token counts
 * divided by the same ratio, and a Chinese section is cut into more, smaller
 * parents rather than one that costs four times what the budget allowed.
 */
export const PARENT_MIN_CHARS = 900;
export const PARENT_MAX_CHARS = 1400;
export const PARENT_MIN_CHARS_CJK = 240;
export const PARENT_MAX_CHARS_CJK = 360;

/**
 * What one CJK character costs against a character budget written for Latin.
 *
 * `contextBudgetChars` spends a quarter of the model's window as `tokens * 4`
 * characters, which is the Latin ratio. Counting a Chinese glyph at its face
 * value let a 2,000-character budget carry ~3,500 tokens, which is the failure
 * this whole path exists to avoid: the system instructions pushed out of the
 * window. Same ratio as the CJK ceilings above.
 */
export const CJK_CONTEXT_WEIGHT = 4;

/**
 * Embedding contract. The chunker's ceilings are an estimate of what fits the
 * model's window; `/api/embed` with `truncate:false` is the authority, and it
 * refuses rather than embedding a prefix.
 *
 * A refused child is cut in half and both halves go back through, down to this
 * many attempts — five is a 32x reduction, far past the margin between the
 * ceilings above and the measured limit, so reaching it means the text itself is
 * the problem (an unbroken blob with no break points anywhere). After that the
 * child is dropped and counted in the ingest log instead of being truncated into
 * silence.
 */
export const EMBED_MAX_BISECTIONS = 5;

/** Below this many characters another half is not worth an embedding request. */
export const EMBED_MIN_SPLIT_CHARS = 16;

// ---------------------------------------------------------------------------
// Block model
// ---------------------------------------------------------------------------

/** A heading longer than this is a sentence that merely starts with a number. */
export const BLOCK_HEADING_MAX_CHARS = 90;

/** A line with at least this many whitespace-separated cells is table data. */
export const BLOCK_TABLE_MIN_CELLS = 3;

/**
 * Cells in a row are only columns if the next row agrees, so a single padded line
 * is a paragraph. Without this, one justified CJK sentence read as a table of
 * three cells and the whole page followed it.
 */
export const BLOCK_TABLE_MIN_ROWS = 2;

/** Furniture must recur on at least this many pages... */
export const FURNITURE_MIN_PAGES = 3;

/** ...and on this share of them, so a repeated figure caption survives. */
export const FURNITURE_MIN_PAGE_SHARE = 0.3;

/**
 * How many parents get injected. Children decide relevance in bulk and these are
 * the reading units that survive the dedupe, so the budget is 4 x ~1,300 chars ≈
 * 1,400 tokens, inside `RAG_CONTEXT_MIN_CHARS` at the smallest allowed window.
 */
export const RAG_TOP_K = 4;

/**
 * Children considered before dedupe. Wider than `RAG_TOP_K` because several
 * children of one section all compete for the same four slots; at 8, a page whose
 * answer sits in three children still reaches the model once rather than thrice.
 */
export const RAG_CHILD_CANDIDATES = 8;

/**
 * Safety floor, not a selector.
 *
 * Measured on the fixture: true matches reach 0.367-0.804 while the strongest
 * distractor across the same queries is 0.795, so no absolute threshold can keep
 * one and bar the other — `RAG_RELATIVE_WINDOW` below does the selecting and this
 * only rejects scores that are not a match in any ranking. Set from the observed
 * all-minilm spread, replacing the 0.35 that was carried over for a different
 * model and killed a fifth of the fixture's answers at launch.
 */
export const RAG_MIN_SCORE = 0.15;

/**
 * The primary selector: drop parents further than this below the best one.
 *
 * Tuned against the fixture, where it counts parents rather than children. The
 * sweep is one number per width — 0.1 → 1 parent, 0.15 → 1, 0.25 → 3, 0.35 → 4 —
 * and 0.15 is what the child-era used, so keeping it would have collapsed every
 * answer to a single section and spent about a third of `RAG_CONTEXT_MIN_CHARS`.
 * 0.25 admits the runner-up sections a question's answer often spills into; it also
 * admits distractors, which is the trade, and each excerpt carries its own relevance
 * score so the model can see which one is weakest.
 */
export const RAG_RELATIVE_WINDOW = 0.25;

/**
 * Bump when the shape of an in-memory index changes, so existing indexes are
 * re-built instead of searched with the wrong assumptions. `partitionIndexes` holds
 * a mismatch back through the same path a model switch already uses.
 */
export const RAG_SCHEMA_VERSION = 1;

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

/**
 * Children per embed request once the model is warm. Measured against a local
 * `all-minilm`: 16 children at the `EMBED_TOKEN_BUDGET` ceiling (14,976 characters,
 * ~7,000 tokens) took 227 ms, against 96 ms for one — so a full batch costs barely
 * more than a single child, which is the whole argument for batching.
 *
 * The first batch is intentionally 1 (`EMBED_WARMUP_BATCH`) so a cold model load
 * cannot time the larger one out.
 */
export const EMBED_BATCH_SIZE = 16;

/** Chunks per request while embedding. One-text batch first so model load cannot time out. */
export const EMBED_WARMUP_BATCH = 1;

/** Beyond this a page is tabular data where semantic search is the wrong tool. */
export const RAG_MAX_CHUNKS_PER_PAGE = 60;

/**
 * Ceiling on the in-memory index, measured rather than guessed: 20,000 children at
 * `all-minilm`'s 384 dimensions are 30.7MB of `Float32Array` before the chunk text is
 * counted, and a brute-force pass over all of them measured 11ms — an order of
 * magnitude cheaper than the query embedding that precedes it. This is the number a
 * 600-page document runs into, and the scan is not what makes it expensive.
 */
export const RAG_MAX_TOTAL_CHUNKS = 20000;

/** Below this with pages present, the PDF has no text layer at all. */
export const RAG_MIN_EXTRACTED_CHARS = 200;

/**
 * Ceiling on full-text stuffing. Documents under RAG_THRESHOLD_CHARS never get
 * near this; it exists so the small-document path keeps its historical behavior.
 */
export const STUFFING_CHAR_LIMIT = 100000;

// ---------------------------------------------------------------------------
// Extraction capability
//
// pdf.js drops a glyph run entirely when the font carrying it has no route to
// Unicode. Nothing downstream of that can tell the difference between "the
// document does not discuss this" and "we never saw the text", so the drop is
// measured during extraction instead. Ratios below come from live documents: a
// Chinese book typeset with Identity-H subsets and no ToUnicode CMap scores
// 0.217 overall (every page >= 0.055), while healthy Chinese and English PDFs
// both score exactly 0.000.
// ---------------------------------------------------------------------------

/** Below this many text-showing operators, the empty ratio is noise, not evidence. */
export const GLYPH_LOSS_MIN_SHOWS = 120;

/** Ratio at which the chip warns that part of the document is missing. */
export const RAG_GLYPH_LOSS_WARN_RATIO = 0.02;

/**
 * Ratio at which the document is refused rather than indexed.
 *
 * A tenth of the drawn text missing means retrieval answers would be wrong in a
 * way no one could see, and a green "searchable" badge would be a lie.
 */
export const RAG_GLYPH_LOSS_BLOCK_RATIO = 0.1;

/** A writing system counts as present when it is this share of meaningful characters... */
export const RAG_SCRIPT_PRESENT_MIN_SHARE = 0.01;

/** ...and at least this many characters, so stray glyphs cannot claim a script. */
export const RAG_SCRIPT_PRESENT_MIN_CHARS = 25;
