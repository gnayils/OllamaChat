# PDF RAG Retrieval Strategy

Status: proposal, not implemented. Supersedes the chunking/threshold assumptions in
`src/constants/rag.ts` once accepted.
Evidence date: 2026-10-17. All measurements below were taken against the local Ollama
server (`all-minilm`, 384-dim, `context_length: 512`, 45.9 MB) and
`~/Desktop/modern-cpp-tutorial-zh-cn.pdf` (101 pages).

---

## 1. Why this document exists

A question in Chinese ("什么是常量表达式？") against an attached Chinese PDF returned
zero chunks, even though the answer was visibly on screen. Investigation showed the
retrieval pipeline behaved correctly and the index was empty of the thing being searched
for. The failure is upstream of every tunable we have been discussing.

This document records (1) the measured facts, (2) the corrected root cause, (3) a layered
target design, (4) a scenario matrix, and (5) a phased plan with acceptance criteria.

---

## 2. Measured findings

### 2.1 The index contains no Chinese

*Measured before L14, and wrong about the cause: the Chinese was unreachable because no CMap
was ever supplied, not because the file lacked the mapping.*

Whole-document census of what `extractPdfPages()` actually produces:

| | |
|---|---|
| text items returned | 9,036 |
| characters returned | 64,806 |
| ASCII | 64,667 (99.79%) |
| other BMP (symbols/arrows) | 137 (0.21%) |
| **CJK characters** | **0** |
| items with `str === ""` but non-zero width | **0** |

Page 15 extracts as:

```
2.1   2
NULL   0   nullptr   nullptr
decltype   std::is_same   C++
```

The original line is `从输出中我们可以看出，NULL 不同于 0 与 nullptr。` — the CJK runs
produce **no text items at all**. They are not mis-mapped into the PUA and not returned
as empty strings; pdf.js drops them.

macOS PDFKit on the identical page returns 218 CJK characters correctly
(`2.1 常量 第2 章语言可用性的强化 从输出中我们可以看出…`). A native renderer reads this
file fine. pdf.js does not.

### 2.2 Why pdf.js cannot read it

Byte-level inspection of the PDF (all 138 compressed streams decoded by `/Length`):

| probe | result |
|---|---|
| `/Type0` fonts with `/Encoding/Identity-H` | 4 |
| font program subtype | `CIDFontType0C` (CFF), subsets named `RZTCTJ`, `XHCLTN`, … |
| ToUnicode CMaps present in the whole file | **2**, both Latin: `<1B>→ﬀ`, `<A7>→ğ` |
| `uniXXXX`-style CFF glyph names | 0 |
| embedded SFNT tables (`cmap`) | 0 |

Identity-H means the 2-byte codes in the content stream are CIDs. Mapping CID→Unicode
requires one of: a ToUnicode CMap (absent for these fonts), a predefined ROS ordering
such as Adobe-GB1 plus a cmaps file, or glyph names that encode the code point (absent).
None exist. The information is not in the file.

Confirmed by experiment — both candidate fixes changed nothing:

- `cMapUrl` + `cMapPacked: true` → 0 CJK.
- `getTextContent({ includeMarkedContent: true })` → 0 CJK, 0 marked-content items (the
  PDF is untagged; no `/StructTreeRoot`, no `/ActualText`).

**Both of those two bullets were wrong, and §L14 is the correction.** The cMap test never
reached pdf.js: nothing in this project has ever passed `cMapUrl`, and no cmap files were
bundled, so the experiment measured a reader with no cmaps against a font that needed them
and concluded the cmaps did not help. The reasoning attached to it was wrong too — an
`Identity-H` encoding does not bypass the external CMaps when the font declares a
`/CIDSystemInfo` registry; that is exactly the case they are written for. Re-measured with
the files actually present: **0 CJK → 29,495 CJK across the whole book, every page, glyph
loss 0.217 → 0.000.** The information was in the file all along; it was the mapping that
was missing.

The `includeMarkedContent` bullet stands on its own measurement: the PDF really is untagged.

**Consequence, as of L14:** this document is readable and gets indexed. What is left is
not extraction but the shape of what extraction produces, which the block model was tuned
on Latin fixtures for and has not yet been tuned on Chinese.

### 2.3 The guard that should have caught it, didn't

`RAG_MIN_EXTRACTED_CHARS = 200` is a character-count floor. This document supplied 64,806
characters, so ingestion reported success and the chip went green. A count-based floor is
blind to script-level loss.

### 2.4 Chunking and retrieval defects (real, but second-order)

Measured with the production chunker (`chunkPages`) and the production scorer
(`searchIndexes` math) on live all-minilm vectors:

| finding | evidence |
|---|---|
| degenerate chunks | 326 chunks, median 146 chars, **min 1 character** |
| overlap duplicates the corpus | 89,604 chars indexed from 71,905 extracted (+25%) |
| silent tail loss | a chunk's vector is **bit-identical to its first ~255 CJK chars**; ~1,370 for Latin. `CHUNK_MAX_CHARS = 900` is past the CJK cliff |
| token estimator under-counts | `estimateTokens` assumes 1.5 CJK chars/token; the truncation point implies ~2.0. `CHUNK_MAX_TOKENS = 220` therefore admits ~330 CJK chars |
| CJK sentence breaks never fire | `lastSentenceBreak` requires whitespace *after* `。`; Chinese has none, so CJK chunks end at raw PDF line breaks — mid-sentence in justified prose |
| score collapses with window size | ~150-char prose **0.350** → same + code block (~300c) **0.180** → whole page (~560c) **0.139** |
| absolute floor mis-calibrated | `RAG_MIN_SCORE = 0.35` is commented "for nomic-embed-text-class models" and was never retuned; true all-minilm matches land 0.14–0.34 |
| prepending context to the **embedded** text backfires | bare child 0.3465 → child + heading path 0.2590. Metadata belongs on the displayed parent, not the vector |
| cross-lingual similarity is dead | CJK query vs English translation of the same sentence: **−0.098** |
| best-case separation is thin | relevant 0.376 vs strongest distractor 0.214 |

### 2.5 A capability we can rely on

`POST /api/embed` with **`truncate: false`** returns HTTP 400
`"the input length exceeds the context length"` instead of silently truncating
(verified). This lets us replace token *estimation* with server-side *enforcement*.

---

## 3. Design principles

1. **Extraction integrity before retrieval quality.** Never index a document we cannot
   prove we read. A green chip must mean "the text you are looking at is in the index".
2. **Separate the retrieval unit from the reading unit.** Small children for precision,
   parents for coherence. This is the consensus answer to the dilution table above.
3. **Chunk on structure, not on character counts.** A chunk is a sequence of typed blocks;
   it never cuts a sentence, a code block, or a list item.
4. **Enforce, don't estimate.** Let the embedding server reject oversized input.
5. **Keep the embedded string pure.** Context goes in metadata and in the rendered parent.
6. **No absolute cosine floor as the primary selector.** Cosine is not comparable across
   scripts, lengths or models; use a low safety gate plus a relative window.
7. **Every tunable is measured or it is a guess.** No parameter changes without the
   evaluation harness reporting hit@1 / hit@4 / MRR before and after.
8. **Failures are visible and specific.** "Nothing matched" is only honest if we know the
   index was capable of matching.

---

## 4. Target architecture

```
File
 └─> L1 Extraction            pages + per-page script census + glyph-loss signal
      └─> L2 Capability gate  ── hard stop: "this PDF has no text layer for <script>"
           └─> L3 Block model  typed blocks: heading | para | code | table | furniture
                └─> L4 Hierarchy  section path metadata, parent/child assignment
                     └─> L5 Embed children   truncate:false, per-script ceilings
                          └─> L6 Index       child vectors + parent store (in-memory)
                               └─> L7 Retrieve  children → dedupe → parents
                                    └─> L8 Assemble  budget, reading order, citations
```

### L1 Extraction

Keep `hasEOL` line reconstruction. Add, per page:

- script census: counts for CJK-ideograph, kana, Hangul, Latin, digits, symbol.
- glyph-loss signal: **designed and shipped since L14**, and not by the route sketched here
  originally. Inspecting empty-but-wide items was ruled out by measurement (0 of 344), so
  `src/utils/rag/glyphLoss.ts` counts the PDF's *text-showing operators* against the items
  pdf.js actually returned: a run drawn but never decoded raises the ratio, and
  `RAG_GLYPH_LOSS_WARN_RATIO` / `_BLOCK_RATIO` turn it into a warning or a refusal. A clean
  document scores exactly 0.000; the book before its CMaps scored 0.217.

### L2 Capability gate (new, blocking)

Two checks, both cheap:

1. **Query/corpus script mismatch.** If the user's question is CJK and the document's CJK
   census is 0 while its Latin census is non-trivial, refuse to present an empty result
   and say why: *the PDF draws Chinese glyphs but carries no character mapping, so the
   text is not searchable.*
2. **Ink-coverage probe (sampled).** Render 3 pages to a canvas, measure non-white pixel
   ratio, compare against extracted characters per page. Catches both this case and
   scanned/image-only PDFs, which today are detected only by the 200-char floor.
   **Unvalidated:** the comparison threshold has never been measured, and it needs a corpus
   of healthy PDFs (Latin, CJK-with-ToUnicode, scanned) before it can be set. Given that the
   script-census approach in check 1 is direct and free, consider shipping check 1 alone
   first and only adding this if scenario 4 turns out to matter.

On failure: the attachment chip enters a distinct `unreadable` state with the reason and
the OCR opt-in offer. It must not be reported as "indexed".

### L3 Block model

Classify lines/blocks before any splitting:

- `heading` — short, matches `^\d+(\.\d+)*\s`, no terminal punctuation, or larger font
  size when available.
- `code` — `#include`/`int `/`{`/`}`/`=>` density, leading indentation, ASCII-only runs.
- `table` — repeated column-aligned short cells; guard exists as
  `RAG_MAX_CHUNKS_PER_PAGE`.
- `furniture` — running heads and folios, detected by **cross-page repetition** of the
  same short string at the same position. Today `15` and `2.1 常量 第2 章…` are indexed
  as content.
- `paragraph` — everything else; CJK sentences joined without inserting spaces, Latin
  sentences joined with one space; de-hyphenate line-wrapped words.

Multi-column pages are a known hazard: line-based reconstruction reads across columns and
interleaves them. Ordering items by x-position clusters is out of scope for phase 1, and the
suggested interim step — have the block model record `x`/`y` "so it becomes possible later" —
was **declined in L17**: nothing reads the coordinates, so it would be unused memory in every
extraction on the off chance a future column-ordering pass wants them. Reopen it together with
the ordering, not before it.

### L4 Hierarchy

Maintain a section stack from `heading` blocks. Every chunk carries
`{ sectionPath, page, blockIds }`. This metadata is **never** prepended to embedded text
(see 2.4) — it is used for display, citation, dedupe and filtering.

### L5 Chunking: small-to-big

- **Child** = the embedding unit. Target ≤ 200 CJK chars or ≤ 450 Latin chars, mixed text
  scaled by census. Children never span a code block and a paragraph, never cross a page,
  and are built from whole blocks or whole sentences.
- **Parent** = the reading unit. The enclosing section block, 900–1,400 chars; if a section
  exceeds that, split at paragraph boundaries into a second parent.
- **Overlap: none.** Parent expansion recovers boundary context, which removes the +25%
  duplication and the wasted top-k slots it creates.
- Drop children under ~40 chars.

### L6 Embedding contract

- Send `truncate: false`.
- On HTTP 400 `exceeds the context length`: bisect the batch to isolate the offender, split
  that chunk at its strongest internal boundary, re-embed, and log once. This makes ceiling
  mistakes self-healing instead of silent.
- Keep the existing warm-up-then-batch sizing and the batch-halving timeout recovery.

### L7 Index and retrieval

- Store child vectors (Float32Array, L2-normalized) + a parent string store keyed by
  `parentId`. Still in-memory, still no persistence, still no manifest change.
- Retrieve top-N children (N = 8), map to parents, dedupe, rank parents by best-child
  score, keep ≤ 4 parents.
- Safety floor ~0.15 with `RAG_RELATIVE_WINDOW` doing the real pruning. Final values come
  from the harness, not from this document.
- Compatibility check keeps comparing model name and dimension, and must additionally
  invalidate indexes built before the chunker changed (a `schemaVersion` on the index). Since
  L17 this is `partitionIndexes`, which holds back only the offending document — an all-or-nothing
  check let one stale index stop a healthy neighbour from being searched at all.

### L8 Context assembly

Present parents in reading order with `--- <file>, p.<page>, §<sectionPath> ---` headers and
the model-visible instruction that these are excerpts. **Shipped in L17** — the header had the
file, page and score but dropped the section that every chunk already carried. Preserve the
existing `RETRIEVED_CONTEXT_MARKER` contract used by `useChat` to keep context out of history.

### L9 Query expansion (optional, tier 2)

The local chat model can rewrite one question into 2–3 variants (or a hypothetical answer)
and union the child hits. Costs one chat round-trip, no new permissions. Only worth
implementing once the harness shows a recall problem that is not a chunking problem.

### L10 Evaluation harness (prerequisite for L7 tuning)

Promoted to the repo as `scripts/rag-eval/` (`npm run rag:eval`, `npm run rag:selfcheck`).
It loads the **production** chunker, vector store, search, capability gate and Ollama
embed client through Vite's SSR pipeline, so a number moving means the shipped code moved;
only the transport is substituted (the page-side one talks to the service worker over
`chrome.runtime`). Corpus is `scripts/rag-eval/fixture.js`: a 10-page technical PDF
generated at run time, committed as text so the 15 labels stay reviewable and license-clean.

Baseline, current pipeline (`CHUNK_MAX_CHARS = 900`, `CHUNK_OVERLAP_CHARS = 150`,
`RAG_MIN_SCORE = 0.35`, `RAG_TOP_K = 4`), all-minilm on localhost —
`hit@1`/`hit@4`/`MRR` are reported twice because a regression in the ranker and a
regression in the floor need different fixes:

| metric | ranker (all chunks scored) | shipped (production `searchIndexes`) |
|---|---|---|
| hit@1 | 0.867 | 0.800 |
| hit@4 | 0.933 | 0.867 |
| MRR | 0.906 | — |
| correct answers discarded by the floor | — | 1 of 15 |

Chunk shape: 47 chunks over 10 pages, median 62 chars, **min 4 chars**, max 655 chars,
max 164 estimated tokens; **duplication +25%** (6,969 chunk chars over 5,569 page chars) —
the same +25% measured on the real 101-page book, so the overlap defect reproduces in the
fixture and needs no proprietary file to tune against. 19 embed requests (4 for 47 chunks,
15 for queries).

Separation band: the weakest best-correct hit is **0.281** and the strongest distractor
**0.700**. No absolute floor can both keep that answer and drop that distractor, which is
the measurement behind principle 6 — the floor has to become a low safety gate and the
relative window the primary selector. Two labels fail on the ranker itself (`constexpr-permit`
ranks the correct page 2nd behind a 0.700 distractor on another page; `consteval` ranks it
11th) and one is killed by the floor (`nullptr`, correct at 0.320, below 0.35).

Every parameter change in phases 3–5 must come with before/after numbers from this harness;
`--json` emits them. `--pdf <file>` without labels still reports extraction census, glyph
loss, capability verdict and chunk shape, which is the diagnostic to run on a real document.

### L11 Phase 3 result (block model + small-to-big)

Same fixture, same model, same 15 labels, after `blocks.ts` plus `planDocument`
(`CHILD_MAX_CHARS_LATIN = 450`, `CHILD_MAX_CHARS_CJK = 200`, `CHILD_MIN_CHARS = 40`,
`PARENT_MIN_CHARS = 900`, `PARENT_MAX_CHARS = 1,400`, overlap removed):

| metric | baseline | phase 3 |
|---|---|---|
| ranker hit@1 | 0.867 | 0.867 |
| ranker hit@4 | 0.933 | **1.000** |
| MRR | 0.906 | 0.911 |
| shipped hit@1 | 0.800 | **0.867** |
| shipped hit@4 | 0.867 | **1.000** |
| answers discarded by the floor | 1 of 15 | **0 of 15** |
| duplication | +25% | **-1%** |
| children | 47, min 4 chars | 45, min 18 chars |
| embed requests | 19 | 19 |

The ranker's own ceiling barely moved — the model is the limit, not the chunker — but the
two failures that were *shape* problems are gone: the 4-character chunk that was a fragment
of a sentence no longer exists, and no child exceeds its script's budget. The shipped
numbers improved purely because the floor is no longer discarding a well-shaped answer,
which is why `nullptr` (0.320) came back.

Separation band is still inverted — weakest best-correct 0.367 vs strongest distractor
0.795 — so the absolute floor is still unfixable on its own. That is Phase 5's job, and
Phase 3 does not touch `RAG_MIN_SCORE`.

Two incidental defects the harness exposed and this phase fixed:

- **Punctuation-only blocks** (`}`, `---`) were indexed as content. `buildBlocks` now drops a
  run with no two-character alphanumeric sequence in it; the dense-CJK cut and the folio
  removal below are asserted in `checkBlocks`.
- **Bare folios** were kept because furniture required a letter, and a page number has none.
  Furniture is now detected on the pre-folding line, so `12` folds to `#` and is recognised
  as running furniture. On the real 101-page book this took children from 1,792 to 1,520 and
  the minimum child from 1 char to 2.

Dense CJK with no punctuation at all (`漢字` repeated, base64, a long URL) has no sentence
terminator and no space, so `splitSentences` returned it whole and it sailed past the
ceiling — the original silent-truncation bug in miniature. `forceFit` now cuts at the
ceiling (word boundary if one exists in the upper half, otherwise a code-point boundary),
and CJK terminators break at the next glyph instead of waiting for a space that correct
typesetting never emits.

Unchanged and still true: the book's 0.217 glyph loss is blocking, so none of its 1,520
children would ever be indexed. They are measured here because the chunker is the thing
under test, not because the document is searchable.

### L12 Phase 4 result (embedding contract)

`/api/embed` is now called with `truncate:false`, which converts "the chunk was too
long" from a silent data loss into a refusal. Measured against the local server
(Ollama 0.34.2, `all-minilm`), sweeping a single input upward in length:

| input | accepted up to | refused from |
|---|---|---|
| Latin prose | 1,000 chars | 1,300 chars |
| dense CJK | 250 chars | 300 chars |

Two numbers, and the ratio between them is the whole argument against an estimator:
the same 512-token window is about 0.45 tokens per Latin character but about 1.9 per CJK
glyph — four times the tokens for a quarter of the characters — so one character ceiling
is wrong for whichever script it was not tuned for. The ceilings in
`src/constants/rag.ts` sit at roughly a third of each limit — 450 and 200 — and the
refusal is what catches the cases the table gets wrong. `CHUNK_MAX_TOKENS` and
`estimateTokens` are gone from the chunk path; the harness keeps a private estimator
purely to report how far off the guess was.

`{"error":"the input length exceeds the context length"}` is the wording matched on,
because the status differs (`/api/embed` answers 400, the deprecated `/api/embeddings`
answers 500 — both measured) and because `ApiError` does not survive
`chrome.runtime.sendMessage`, so only the message string reaches the page.

The recovery is `embedChildren()` in `src/services/rag/embedding.ts`, which takes the
transport as a parameter. That is what lets the harness run the shipped loop instead of
a copy of it, and `npm run rag:eval -- --probe-contract` proves the pair against the
live server:

```
Contract probe against http://localhost:11434 with all-minilm
  refusal      recognized: Embedding request failed: the input length exceeds the context length
  recovery     16 children, 0 dropped, 15 requests, 14384/14400 characters kept
  verdict      the oversize child self-healed into smaller children
```

A 14,400-character child becomes 16 embedded children and loses only the 16 characters
that were spaces at the cut points. A refusal costs two calls: the batch that was
rejected, then the same text re-sent alone to identify which child the server means. The
loop then keeps one child per request until a success restores `EMBED_BATCH_SIZE`, so a
second offender costs one call rather than another batch. 19 embed requests on the
fixture, unchanged from L11, because nothing there is oversized.

A child refused even after `EMBED_MAX_BISECTIONS` (5 — a 32x reduction) is dropped and
counted in the ingest log, and the chunk count in the chip then disagrees with the
document by a known amount. Reaching that means the text has no break point anywhere,
which is a blob, not prose; the alternative was refusing the whole document.

### L13 Phase 5 result (retrieval recalibration)

`searchIndexes` now scores children and returns parents: the best `RAG_CHILD_CANDIDATES`
(8) children above the floor, collapsed onto the section each one came from, capped at
`RAG_TOP_K` (4) sections, then filtered by the relative window. A matched child keeps its
own `chunkId` and `score` — that is what was compared — while the text, page and section
path come from the parent.

| constant | before | after | basis |
|---|---|---|---|
| `RAG_MIN_SCORE` | 0.35, commented for a different model | 0.15 | the band is inverted (weakest best-correct 0.367, strongest distractor 0.795), so no absolute number separates matches from distractors; this one only rejects non-matches |
| `RAG_RELATIVE_WINDOW` | 0.15 | 0.25 | the sweep below — measured against parents, not children |
| `RAG_TOP_K` | 4 children | 4 parents | the unit the model reads |
| `RAG_CHILD_CANDIDATES` | – | 8 | pool wide enough that three children of one section cost one slot, not three |
| `RAG_SCHEMA_VERSION` | – | 1 | `createIndex` stamps it, `partitionIndexes` holds a mismatch back through the same path a model switch already uses |

```
Parents per answer by window   0.1: 1   0.15: 1   0.25: 3   0.35: 4
shipped     hit@1 87%   hit@4 100%   answers discarded by the floor: 0
injected    median 3 passages, 1211 chars per answer
```

The sweep is the reason the window moved. 0.15 was tuned when the unit was a 450-character
child; applied to sections it collapsed every answer to one passage, so the retrieval was
quietly spending a fraction of the budget `contextBudgetChars` allows. 0.25 brings the
runner-up sections back — the ones an answer spills into — and admits distractors with it,
which is the trade. Each excerpt still prints its own relevance score, so the weakest block
is visible to the model.

hit@1 and hit@4 did not move: the ranking already had the right page at rank 1 for 13 of 15
queries, and a metric that only asks *which page came back* cannot see what was on it. What
changed is the reading unit — 3 sections and 1,211 characters per answer instead of four
fragments — plus the floor no longer discards an answer at all.

`RAG_SCHEMA_VERSION` is the one piece here that cannot fire today: the index is in-memory
only, so nothing survives to be re-read by newer code. It exists so that if that ever
changes, the mismatch is reported by the re-attach message already in the UI instead of a
search that reads a field the old layout never had.

Two known limits survive this phase. The separation band is still inverted, which is the
embedder's ceiling and is why Phase 6 is a decision rather than a task; and the harness
scores a parent by its first page, so a section that straddles a page boundary counts as a
miss even though its text was returned.

---

### L14 CMaps: the Chinese book was readable all along

pdf.js was never given a CMap directory. `getDocument` was called with `{ data }` and
nothing else, and no `.bcmap` file was in the bundle, so every `Type0`/CID font whose only
route to Unicode is its `/CIDSystemInfo` registry — which is how Chinese is typeset —
returned empty strings for its glyph runs. The console said so out loud, in the one line
the earlier analysis had read as a rendering nuisance:

```
Warning: loadFont - translateFont failed: "UnknownErrorException: Ensure that the `cMapUrl` API parameter is provided."
```

Fixed by bundling them and passing the two parameters they were always asking for.

| | before | after |
|---|---|---|
| characters, 101-page book | 64,806 | 111,678 |
| **CJK characters** | **0** | **29,495** |
| glyph-loss ratio | 0.217 (blocking) | **0.000** |
| capability verdict | refused, "no searchable Chinese" | clean, indexed |
| pages yielding no text | 0 | 0 |

| piece | what it does |
|---|---|
| `scripts/copy-cmaps.mjs` | copies all 169 packed `.bcmap` files (1.6 MB) from the installed `pdfjs-dist` into `public/cmaps/`, so the data can never drift from the library that reads it |
| `vite.config.ts` | runs it in `buildStart`, so dev, `build` and `build:debug` all get the files; `public/cmaps` is gitignored |
| `src/utils/pdfConfig.ts` | exports `pdfCMapUrl = chrome.runtime.getURL('cmaps/')` — the worker fetches its own packaged resource, which is same-origin, so no `web_accessible_resources` entry and **no manifest edit** |
| `src/utils/pdfProcessor.ts` | passes `cMapUrl` + `cMapPacked: true` to `getDocument` |
| `scripts/rag-eval/extract.js` | the harness reads the same files out of `node_modules`, so its numbers describe a working reader instead of the broken one |

**What this does not fix.** The embedder still cannot cross a language boundary: measured
earlier at **−0.098** for a Chinese sentence against its own English translation. A Chinese
document now indexes in Chinese, so it answers Chinese questions and still refuses English
ones — that is the multilingual-embedder half of Phase 6, and it is still a decision rather
than a task. The OCR half is retired: these fonts were never image-only.

**What this exposed.** With real Chinese text in the index, the block model behaves like
something tuned on Latin:

```
Children  1732 over 101 pages, median 44 chars, min 2, max 443
Parents   235, median 374 chars, min 6, max 2460
Block mix table=481 paragraph=652 heading=197 code=402
Duplication -3% (108591 child chars from 111678 page chars)
```

A median 44-character child is a fragment rather than a thought; a median 374-character
parent is under `PARENT_MIN_CHARS` (900) while a 2,460-character one is far over
`PARENT_MAX_CHARS` (1,400), so the parent band is not holding either; and 481 `table`
blocks in a prose book says the cell-count heuristic is reading justified Chinese lines as
columns. Extraction is no longer the bottleneck — the chunker's behaviour on Chinese is.
That is L15.

### L15 CJK chunking: one bad space, and everything downstream of it

**Done (2026-10-17).** `npm run rag:selfcheck` green, `npx tsc -b` clean, `npm run build`
clean, lint unchanged at its 18 pre-existing problems, `public/manifest.json` untouched.

The root cause was in extraction, not in the heuristics. `joinTextItems` appended a space
after *every* pdf.js item, and a justified Chinese page arrives as one item per font run,
some of them a drawn space. So the page text came out as:

```
现代   C++   教程：高速上手   C++11/14/17/20
第   1   章迈向现代   C++   9
```

Those gaps were never in the document, and every classifier downstream reads whitespace:
`isTableRow` saw three columns in a sentence, `NUMBERED_HEADING` saw a title in a list
item, and `joinParagraphLines` could not rejoin wrapped CJK lines because the spaces made
each line look complete. A space is now owed only between two Latin runs (`needsSeparator`
in [src/utils/rag/pdfText.ts:30](../src/utils/rag/pdfText.ts)), and a drawn run of two or
more spaces survives, so real grids are still detectable.

With the padding gone, four heuristics still needed Chinese-specific answers:

| defect | measured | fix |
|---|---|---|
| one padded line is a "table" | 481 `table` blocks in a prose book | a table needs `BLOCK_TABLE_MIN_ROWS` (2) matching rows, so a lone line is a paragraph |
| prose poses as a heading | 89 of 208 "headings" contained clause punctuation | `CLAUSE_PUNCTUATION` anywhere in the line disqualifies it, not only at the end |
| list items pose as headings | 38 lines like "1. 本书假定读者…" | `LIST_ITEM` (`^\d+[.)] `) disqualifies; a section number is dotted ("1.1 被弃用的特性") |
| twoside running heads | 90 lines like "2.3 类型推导 第 2 章语言可用性的强化" | a chapter tag arriving **mid-line** at a page edge is furniture by structure; frequency cannot catch a header whose left half changes every section. A genuine chapter title has the tag at position 0 and survives |
| table-of-contents leaders | 131 lines, producing 2,400–2,766-character "paragraph" parents | a dot leader is navigation; `DOT_LEADER` lines are dropped and the section titles they list are already in the body |

Then the sizes, which were the second half of the complaint. A character budget is a Latin
budget: `PARENT_MAX_CHARS` (1,400) is ~350 tokens of English and ~2,500 tokens of Chinese.
Parents now interpolate their band by script exactly as children do
(`PARENT_MIN_CHARS_CJK` 240 / `PARENT_MAX_CHARS_CJK` 360), and a block longer than one
parent may hold is cut at its own sentence boundaries instead of being carried whole
(`explodeForParents`). The two remaining character-shaped budgets — the injection budget in
`formatRetrievedContext` and the stuffing threshold in the composer — charge a CJK glyph at
`CJK_CONTEXT_WEIGHT` (4) through `contextWeight`, which is the same ratio measured on
all-minilm's window in L6. Weighting those matters: an unweighted 2,000-character budget
carried ~3,500 tokens of Chinese, which is the "system instructions pushed out of the
window" failure this pipeline exists to avoid.

The self-check caught one more thing on the way: 、。「」and ？ are CJK at an ideograph's
width and tokenize like one, but they sat outside the script ranges, so a Chinese paragraph
scored as mostly Latin and was handed back the Latin budget it had just been denied. They
are in `CJK_RANGES` now.

```
                 before                          after
Children    1732, median 44, min 2, max 443   1011, median 55, min 4, max 415
Parents      235, median 374, max 2460         163, median 576, max 1209
Block mix  table=481 paragraph=652 heading=197  paragraph=566 heading=43 code=402
                                       code=402 table=0
Coverage   (not reported)              85% of page text indexed, 15,700 chars of
                                       furniture dropped; 120 chars lost between
                                       blocks and children
```

Headings went from 208 to 43, and the 43 are the book's actual section titles. The Latin
fixture is unchanged where it matters — hit@1 87%, hit@4 100%, nothing discarded by the
floor, injected median 3 passages / 1,211 characters — which is the evidence that none of
this was tuned at the cost of English.

The harness's duplication ratio moved onto indexed characters for the same reason the
number had become unreadable: measured against page text it reported −17%, and 17,249 of
those characters were the furniture and leaders we drop on purpose. It now prints
`Duplication` (children against parents) and a separate `Coverage` line.

**What remains.** The Chinese numbers describe shape, not accuracy: there is no labelled
Chinese query set, so "a 55-character child is a thought" is a reading of the dump, not a
measured hit rate — that fixture is the prerequisite for tuning any of this further, the
same way L10 was for the Latin side. Cross-lingual retrieval is still the −0.098 problem
from L14 (ask in Chinese). A few makefile and compiler-output lines still reach `heading`
(43 headings, roughly a handful false), and multi-column pages remain scenario 11.

| file | change |
|---|---|
| `src/utils/rag/pdfText.ts` | `needsSeparator`: a space only between two Latin runs; drawn gutters preserved |
| `src/utils/rag/cjk.ts` (new) | one answer for "is this CJK", shared by extraction, chunking and budgeting; `cjkShare`, `contextWeight`, punctuation ranges included |
| `src/utils/rag/blocks.ts` | clause punctuation, list items, dot leaders, structural running heads, two-row minimum for a table |
| `src/utils/rag/chunker.ts` | parent band interpolated by script, `explodeForParents`, shared `scaleByScript` |
| `src/services/rag/retrieve.ts` | excerpts and `usedChars` charged by `contextWeight` |
| `src/components/RichTextInputArea.tsx` | the stuffing threshold compared against weighted characters |
| `src/constants/rag.ts` | `BLOCK_TABLE_MIN_ROWS`, `PARENT_MIN_CHARS_CJK`, `PARENT_MAX_CHARS_CJK`, `CJK_CONTEXT_WEIGHT` |
| `src/utils/rag/selfCheck.ts` | `checkCjkText()`: assembly spacing, all five classification rules, the CJK parent ceiling, weighted budget |
| `scripts/rag-eval/metrics.js` | duplication against indexed chars, new coverage line |

---

### L16 The embed window is in tokens, and only two children knew it

Reported from the running extension on the Chinese book:

```
[Message Router] OLLAMA_EMBED error: ApiError: Embedding request failed:
    the input length exceeds the context length
[RAG] An embed batch was refused as too long; retrying it one child at a time
```

The recovery did its job — nothing was lost — but the console read as a failure, and
every refused batch cost sixteen requests instead of one: the loop drops to one child at
a time to find the offender, then goes back to a batch of sixteen, where the next offender
poisons another batch.

**What was actually refused.** Every child of the book was sent to a local `all-minilm`
in batches, and a batch that came back oversize was bisected by index until each offender
was named. Two of 1,011 were refused, both on page 82, both 349 and 415 characters of
ASCII art:

```
T2 ---------------+----------------------> x.store(2) 或者 x.store(3)
a = 1  b = 2  T1 ----+-----------+----------------------------> T2
```

**Why the budget missed them.** `childCeiling` interpolated between two measured points —
450 Latin characters, 200 Chinese ones — and a diagram is neither. Its `cjkShare` is near
zero, so it was handed the Latin budget, while the server's window fills at about the
length of a Chinese sentence. The interpolation had two axes where the tokenizer has more.

The boundaries were then measured directly, by binary-searching the longest input of each
class that `/api/embed` accepts (`context_length` is 512):

| content class | longest accepted | tokens per character |
|---|---|---|
| Latin prose | 1,159 chars | 0.44 |
| digits and spaces | 1,270 | 0.40 |
| C++ source (`template<typename T> …`) | 600 | 0.85 |
| mixed 中文 + `std::forward` | 447 | 1.15 |
| identifiers (`std::forward<T>(t)`), base64 | 436–439 | 1.17 |
| the two real diagram children | 311–315 | 1.63 |
| Chinese prose | 254 | 2.01 |
| dash rules, `----+---->` art | 254–290 | 1.8–2.0 |

A dash costs as much as a Chinese ideograph, and both cost four times what a Latin
character costs. Nothing in the pipeline knew that the diagram and the sentence next to it
were the same size to the model.

**The fix.** `src/utils/rag/tokenCost.ts` (new) estimates a string's cost additively from
three character classes — word/digit/space 0.5, CJK 2.1, symbol 2.2 — and
`embedCharCeiling(text)` converts that into how many characters *of this text* fit.
`childCeiling` is now `min(meaning ceiling, window ceiling)`, so prose keeps the size it
had (450 Latin is 237 tokens, nowhere near the window; the ceiling there is "a child should
mean one thing") and a diagram gets 265 characters instead of 450.

`EMBED_TOKEN_BUDGET` is 440 of 512, a 14% margin. Not 460: at 460 the estimate still
called a 440-character run of `std::forward<T>(t)` affordable when the server refused it at
439, and an estimate that is 1% optimistic on a measured class is a refused batch. The
margin is what stands between a heuristic and a guarantee, and a child cut smaller than it
had to be is the cheaper failure.

One level of the problem was not enough: a piece can be **denser than the block it was cut
from** — a Chinese paragraph whose inline `std::map` references cost more than its average —
so `blockPieces` re-cuts any piece over its own ceiling. That took the book from 9 children
estimated over budget to 1 (456 against 440, accepted by the server).

**Two things that were failing quietly in the same place.** A question is embedded as a
single input with no split-and-retry loop underneath it, so a pasted paragraph-long one came
back as a failed search; `clipToEmbedBudget` now drops the tail that will not fit and says
so in the log. And `isOversizeRejection` moved to `src/shared/embedContract.ts` — it had
lived in the page's recovery loop, but the background needs the same answer, and importing
`api/ollama/client.ts` into a page module would cross the boundary that file exists to
enforce. The router now calls a handled refusal a warning instead of an error.

```
                        before                       after
refused children     2 of 1,011                    0 of 1,029
children             1,011, median 55, max 415      1,029, median 56, max 371
estimated over       (not measured)                 1 (456 of a 440 budget)
embed requests       64 + 2 poisoned batches        65
Latin fixture        hit@1 87% hit@4 100%           unchanged, 45 children, 19 requests
```

The Latin fixture is the control that matters here: 45 children, 19 embed requests, hit@1
87%, hit@4 100%, injected median 3 passages / 1,211 characters — all identical, because the
window ceiling only ever binds below the meaning ceiling on text the window would otherwise
swallow whole.

**What remains.** The estimator is additive per character, so it cannot see that a string
of random base64 is out of vocabulary and costs more per character than any class measured
above; those children still rely on the refusal and the bisection. Diagrams are indexed at
all — page 82's figure is now eleven small children, each searchable, which may be worse for
relevance than it is good for coverage, and there is still no labelled Chinese query set to
tell. The one child left over budget is the residual of using a block's average density
where a fixed point would need the piece's.

| file | change |
|---|---|
| `src/utils/rag/tokenCost.ts` (new) | measured per-class token weights, `estimateEmbedTokens`, `embedCharCeiling`, `clipToEmbedBudget` |
| `src/utils/rag/chunker.ts` | `childCeiling` takes the min with the window; `blockPieces` re-cuts a piece denser than its block |
| `src/constants/rag.ts` | `EMBED_TOKEN_BUDGET`, `TOKEN_COST_WORD` / `_CJK` / `_SYMBOL` with the measurement table |
| `src/services/rag/retrieve.ts` | the query is clipped to the window before it is embedded |
| `src/shared/embedContract.ts` (new) | `isOversizeRejection`, shared by the page that recovers and the background that reports |
| `src/services/rag/embedding.ts` | imports the shared predicate instead of owning it |
| `src/background/messageRouter.ts` | a refusal the page is built to recover from is a warning, not a routing error |
| `src/utils/rag/selfCheck.ts` | `checkTokenBudget()`: never optimistic about a measured class, diagrams cut by their own density, prose ceiling untouched, query clipping |
| `scripts/rag-eval/metrics.js` | `max N tokens against a 440 budget (M over)`, using the production estimator rather than the harness's old guess |

---

### L17 The audit pass: what §6 asked for that no phase owned

Phases 1-5 and the three corrections were done, so this pass audited the document against
the code and took the leftovers: §4's L8 header, §8's acceptance criteria 3 and 4, and
§6's Target rows that no phase had claimed. One of them turned out to be a bug; one turned
out not to exist; the rest are deliberately not done, with the reason recorded rather than
a checkbox ticked.

**L8: the section path was recorded, carried and never printed.** `sectionPath` existed on
every chunk and parent, survived `expandChild`, arrived in `RetrievalResult` and was then
dropped: the header the model reads was `--- file, Page 12 (relevance 0.62) ---`. It is now
`--- file, p.12, §2.1 Constant Expressions (relevance 0.62) ---`, with the `§…` clause
omitted when the document has no headings and no relevance in overview mode, because an
unranked excerpt must not claim a score. The citation instruction changed to match, since
"the page numbers" are only citable if the header carries them.

**A second document could veto the first.** `checkCompatibility` returned on the first
mismatch, so an index built by older code failed the turn for *every* attached document,
including a healthy one that shared nothing with it. It is now `partitionIndexes`, which
returns `usable` and `rejected`: one stale document is held back, the rest are searched, and
the held-back one is named in the same note that covers partial readability, so the model
cannot read "nothing from that file matched" as "that file does not discuss it". Two more
singular-document assumptions went with it: a coverage note used to surface only when
*nothing* matched, and the no-match message said "the attached document was searched"
whatever the attachment count. Both are now honest about how many files the search actually
covered — and a note that the second PDF was half-unreadable is printed even when the first
answered the question.

**Scenario 13 measured instead of fixed.** The target was "per-doc normalization before
merge", on the theory that one document can occupy all four parent slots and starve the
other. `npm run rag:eval -- --two-doc` splits the labelled fixture at page 5 into two
documents (22 + 23 children), asks all fifteen labels against both, and compares the shipped
global pool against a per-document pool merged by the same truncation and window. The two
selections are identical on every number, and provably the same function when there is one
document to select from — which is what makes the comparison worth anything:

```
                     hit@1  doc-represented  answer-page  passages  chars  slots from the wrong document
shipped                87%            100%        100%          3   1211                             7
per-document pool      87%            100%        100%          3   1211                             7
```

The one query where it could have mattered is `consteval`: its answer document peaks at
**0.37** while the other document peaks at **0.42**, and the correct page still reached the
model. So starvation is real in the code but was not reachable in the measured corpus, and
normalization is **not** implemented: rescaling each document against its own best score
manufactures a match out of a document that has nothing to do with the question — the same
trap §2 already proved for absolute thresholds, in the opposite direction. The evidence is
committed as `two-document.json` rather than left in this prose.

**Criterion 3's stale arithmetic.** `RAG_MAX_TOTAL_CHUNKS` justified itself as "~60MB of
Float32Array at 768 dims" — 768 is not `all-minilm`, and at 384 dimensions 20,000 children
are **30.7MB**, which the comment's own arithmetic had doubled. `EMBED_BATCH_SIZE` claimed
"~4800 tokens per request; ~1s warmed"; measured against a local server with sixteen
children at the `EMBED_TOKEN_BUDGET` ceiling, a full batch is ~7,000 tokens and takes
**227 ms** against 96 ms for one child. Both now carry the measurement, and the scan claim
in `vectorStore`'s header went from "roughly 10-20ms" to a measured **11 ms** over the full
ceiling.

**Criterion 4 made literal.** Harness output could not be committed because the only
snapshot path lived under the gitignored `out/`. `--json` now writes `baseline.json` beside
the harness (and `--two-doc --json` writes `two-document.json`), so a threshold change
carries its own numbers into the diff. `out/` stays ignored: the generated PDF is a build
artifact, not evidence.

| file | change |
|---|---|
| `src/services/rag/retrieve.ts` | `§section` in the excerpt header, coverage notes in the non-empty block, document count in the no-match message, partition-based retrieval |
| `src/utils/rag/vectorStore.ts` | `checkCompatibility` → `partitionIndexes` (`usable` / `rejected` per document) |
| `src/types/rag.ts` | `RetrievalOutcome.ok` carries `documentCount` |
| `src/hooks/useChat.ts` | passes the document count through to the formatter |
| `src/constants/rag.ts` | `RAG_MAX_TOTAL_CHUNKS` and `EMBED_BATCH_SIZE` re-justified with measurements at 384 dims |
| `scripts/rag-eval/run.js` | `--two-doc` mode, committed snapshots |
| `src/utils/rag/selfCheck.ts` | section header, held-back-document isolation, coverage note survives a hit, plural no-match wording |

**Deliberately not done, with the reason.** The ink-coverage probe stays out: §4's own L2
marks it unvalidated and says to ship the script-census check alone unless scenario 4
matters, and the glyph-loss probe already refuses a text-less page. Recording `x`/`y` for
multi-column pages stays out too — that target asked for data to be stored *for later*, and
later has no consumer, so it would be unused memory in every extraction. `/ActualText`
recovery needs a tagged corpus nobody here has. The `RAG_MAX_TOTAL_CHUNKS` ceiling now has
its cost measured and still stands: the scan is 11 ms, so what a 600-page document actually
costs is the embedding, not the search. And L9 query expansion remains conditional on the
harness showing a recall problem that is not a chunking problem — which, after this pass, it
still does not show.

**Regression.** `baseline.json` after the pass is identical to the numbers L16 recorded:
45 children, 19 embed requests, hit@1 87% / hit@4 100% / MRR 0.911, median 3 passages and
1,211 characters injected, nothing discarded by the floor.

---

## 5. Configuration targets


| constant | now | target | basis |
|---|---|---|---|
| `RAG_MIN_EXTRACTED_CHARS` | 200 | keep, **plus** per-script census gate | count floor is blind to script loss |
| `RAG_MIN_SCORE` | 0.15 | done (L13) | the band is inverted, so this is a non-match rejecter, not a selector |
| `RAG_RELATIVE_WINDOW` | 0.25 | done (L13) | primary selector; swept against parents |
| `RAG_TOP_K` | 4 parents | done (L13) | `RAG_CHILD_CANDIDATES = 8` children feed it |
| `RAG_MAX_CHUNKS_PER_PAGE` | 60 | keep | |
| ~~`CHUNK_MAX_TOKENS`~~ | removed | — | estimator under-counted ~2× on CJK; `truncate:false` is the authority now |
| ~~`CHUNK_MAX_CHARS`~~ | removed | — | was 900, past the ~255 CJK truncation cliff |
| ~~`CHUNK_OVERLAP_CHARS`~~ | removed | — | was 150; +25% duplication, median chunk < overlap |
| `CHILD_MAX_CHARS_LATIN` / `_CJK` | 450 / 200 | keep | meaning-sized, not window-sized: 450 Latin prose is ~237 tokens and 200 CJK ~420 of 512. The window is enforced separately (L16) |
| `EMBED_TOKEN_BUDGET` | 440 of 512 | done (L16) | 14% margin under `all-minilm`'s window; 460 was 1% optimistic on an identifier run the server refused |
| `TOKEN_COST_WORD` / `_CJK` / `_SYMBOL` | 0.5 / 2.1 / 2.2 | done (L16) | measured acceptance boundaries per content class (L16 table) |
| `CHILD_MIN_CHARS` | 40 | keep | 1-char chunks observed |
| `PARENT_MIN_CHARS` / `PARENT_MAX_CHARS` | 900 / 1,400 Latin, 240 / 360 CJK | done (L15) | band interpolated by script, same as the child ceilings; a block too long for one parent is cut at its own sentence boundaries |
| `BLOCK_TABLE_MIN_ROWS` | 2 | done (L15) | one padded line is a paragraph; 481 false `table` blocks came from a single justified CJK line |
| `CJK_CONTEXT_WEIGHT` | 4 | done (L15) | the ratio measured on all-minilm's window (~1,150 Latin vs ~275 CJK characters per 512 tokens); used for the injection budget and the stuffing threshold |
| `RAG_SCHEMA_VERSION` | 1 | done (L13) | stamped at `createIndex`; cannot fire while the index is in-memory only |
| `RAG_MAX_TOTAL_CHUNKS` | 20,000 | keep (L17) | cost measured at `all-minilm`'s 384 dims: 30.7MB of vectors, an 11ms brute-force pass. The scan is not what a 600-page document makes expensive |
| `EMBED_BATCH_SIZE` | 16 | keep (L17) | measured: 16 ceiling-sized children (~7,000 tokens) in 227ms warmed, one in 96ms — a full batch is nearly free next to a single child |

---

## 6. Scenario matrix

| # | Scenario | Today | Target |
|---|---|---|---|
| 1 | English PDF with a text layer | works; coarse chunks | L3–L6 improve precision |
| 2 | CJK PDF **with** ToUnicode | works but mid-sentence cuts, silent truncation | fixed by L5/L6 |
| 3 | CJK PDF **without** ToUnicode (**this file**) | silent empty index, green chip | L2 hard stop + honest message |
| 4 | Scanned PDF, no text layer | caught only if < 200 chars | caught by ink-coverage probe — **not built**, see L17: L2 defers it as unvalidated |
| 5 | Mixed: some pages scanned | invisible | per-page census flags it |
| 6 | Textbook with running heads/folios | indexed as content | L3 furniture removal |
| 7 | Code-heavy technical doc | prose+code chunks score 0.18 | code isolated in its own child |
| 8 | Table-heavy spec sheets | `RAG_MAX_CHUNKS_PER_PAGE` bail-out | `table` block type, row+header children |
| 9 | Math / symbol-dense | 137 stray BMP chars | keep, but exclude from children under 40 chars |
| 10 | Slides exported to PDF | short lines → many tiny chunks | block merging, `CHILD_MIN_CHARS` |
| 11 | Multi-column layout | interleaved garbage | record x/y now, order later — **not built**, see L17: nothing reads it yet |
| 12 | 600-page document | hits `RAG_MAX_TOTAL_CHUNKS` | revisit ceiling + cost — cost measured (30.7MB, 11ms scan), ceiling stands, see L17 |
| 13 | Several documents attached | flat cross-doc ranking | per-doc normalization before merge — **measured, not needed**, see L17; the veto bug it exposed *was* fixed |
| 14 | Same file re-attached | reuses index by `docId` | keep; add `schemaVersion` |
| 15 | Query language ≠ document language | thin/negative scores | L2 mismatch message |
| 16 | Attachment with no question | head/tail overview chunks | keep, add section framing — done in L17 |
| 17 | Encrypted PDF | error path exists | keep |
| 18 | Tagged PDF with `/ActualText` | unused | could recover text pdf.js drops; investigate — **not started**, needs a tagged corpus |

---

## 7. Phased plan

**Phase 1 — make the failure honest (small, no risk).** `Done.`
`src/utils/pdfProcessor.ts` (census + glyph-loss signal), new
`src/services/rag/capability.ts` (gate), `src/constants/rag.ts` (guard thresholds),
`src/types/rag.ts` + `RagIndexChip.tsx` (`unreadable` state), composer banner text.
Exit: this PDF reports "no searchable Chinese in this file", not "nothing matched".

**Phase 2 — the harness.** `Done.`
Promote the throwaway extract→chunk→embed→rank script into a repo fixture with labeled
queries and the metrics above. Exit: a baseline `hit@1 / hit@4 / MRR` number for the current
pipeline on at least one healthy PDF.

**Phase 3 — block model + small-to-big chunking.** `Done.` (see L11)
New `src/utils/rag/blocks.ts`, rework `src/utils/rag/chunker.ts`, extend
`src/services/rag/ingest.ts`, parent store in `src/utils/rag/vectorStore.ts`.
Exit: harness shows improved hit@1 and the +25% duplication is gone.

**Phase 4 — embedding contract.** `Done.` (see L12)
`truncate:false` in `src/api/ollama/client.ts`, the refusal-aware embed loop in the new
`src/services/rag/embedding.ts` (split-and-retry via `splitChildText`, called from
`ingest.ts`), `estimateTokens` removed from the chunk path.
Exit: no chunk can lose its tail silently; a forced oversized input self-heals.

**Phase 5 — retrieval recalibration.** `Done.` (see L13)
`searchIndexes` child→parent dedupe, safety floor + relative window, `schemaVersion`.
Exit: harness-tuned numbers, with the separation band reported.

**Phase 6 — decide, with evidence.**
~~OCR opt-in~~ retired by L14: the Chinese fonts were never image-only, they were missing a
CMap. What remains is the multilingual embedding model option, which changes the install-size
promise behind the locked `all-minilm` decision, so it stays the user's call.

**Correction — pdf.js CMaps (2026-10-17).** `Done.` (see L14)
Not a phase: §2.2's conclusion that the book was unreadable was an artifact of cMaps never
having been supplied. Bundling them and passing `cMapUrl`/`cMapPacked` made the whole corpus
readable, and moved the bottleneck to the chunker's CJK behaviour.

**Correction — CJK chunking (2026-10-17).** `Done.` (see L15)
The bottleneck L14 moved was one invented space per pdf.js item, plus four Latin-shaped
classifiers and three character budgets that assumed a character is a quarter of a token.
Fixing them took the Chinese book from 1,732 fragment children and 481 phantom table blocks
to 1,011 children at a median 55 characters and no table blocks at all, with the Latin
fixture's hit@1/hit@4 unchanged. What is left on CJK is measurement, not heuristics: a
labelled Chinese query set.

**Correction — the embed window in tokens (2026-10-17).** `Done.` (see L16)
Also not a phase: two children of the Chinese book were still refused by `/api/embed`, and
they were ASCII-art diagrams, whose dashes cost the window what a Chinese ideograph costs
and the Latin/Chinese interpolation could not see. Children are now capped by an estimated
token budget as well as by the script-interpolated one, the query is clipped to the same
window, and a refusal the page recovers from is no longer logged as a routing error. 0 of
1,029 children refused, Latin fixture untouched.

**Completion pass — what the audit found outside the phases (2026-10-18).** `Done.` (see L17)
Every phase was finished, so this pass went after what §4 L8, §6 and §8 asked for that no
phase owned: the section path in the citation header, a second attached document no longer
vetoing the first's search, the two stale numbers in `src/constants/rag.ts`, committable
harness output, and a measurement of cross-document starvation — which came back negative,
so normalization was left out on evidence rather than by omission.

---

## 8. Acceptance criteria

Audited against the code on 2026-10-18 (see L17). All five hold; the honest part of each is
what it does *not* cover.

1. Attaching this PDF surfaces a specific, correct explanation instead of an empty result.
   Met: the capability gate names the failure, `selfCheck` asserts both the blocking and the
   warning path, and since L17 an unreadable *second* document no longer hides behind a
   healthy first one's excerpts.
2. No indexed chunk can exceed the embedding model's context window undetected. Met: the
   estimator caps children first, `truncate:false` makes the server the authority second, and a
   refusal splits instead of truncating. One child of 1,029 estimates 456 against a 440 budget
   and the server accepts it — over-estimating is the direction that cannot lose text.
3. Every parameter in `src/constants/rag.ts` carries a measurement or a harness number as
   its justification — no model names in comments that do not match `EMBED_MODEL`. Partly met,
   and the gap is now stated in the comments rather than hidden: two numbers were measured
   against the pinned model in L17 (the 30.7MB / 11ms ceiling, the 227ms batch), while
   `STUFFING_CHAR_LIMIT`, `RAG_MAX_CHUNKS_PER_PAGE` and the furniture pair are judgement calls
   kept from before this pipeline existed. No comment still describes a model that is not
   `all-minilm`.
4. Harness output committed alongside any threshold or chunk-size change. Met as of L17:
   `--json` writes `scripts/rag-eval/baseline.json` and `--two-doc --json` writes
   `two-document.json`, both tracked. Before that the only snapshot path lived under the
   gitignored `out/`, so the criterion could not be satisfied by construction.
5. `public/manifest.json` unchanged; index still in-memory only; Ollama still performs all
   model downloads; `npx tsc -b` and `npm run build` clean. Met and re-verified — the manifest
   has not moved since the pre-work commit, and the only `localStorage` in the tree is the
   unrelated host-address history.

---

## 9. Constraints preserved

No new permissions or manifest edits; no persistence of vectors or documents; embeddings
and pulls stay on the user's Ollama server; `/api/pull` keeps `insecure: false` semantics
(field omitted); all tunables stay in `src/constants/rag.ts`; the composer footer stays
free of implementation narration.

---

## 10. Open decisions

1. **Embedding model.** all-minilm is English-trained: cross-lingual similarity measured
   −0.098 and same-language separation 0.376 vs 0.214. A multilingual embedder
   (`bge-m3`-class) would likely out-combine phases 3–5, at ~700 MB instead of 46 MB.
   **Still open, and the user's call** — it changes the install-size promise behind the pinned
   `EMBED_MODEL`, so nothing here starts on it.
2. **OCR.** ~~Open~~ retired by L14. The book's Chinese fonts were never image-only; they were
   missing a CMap, which is now bundled. Scenario 4 (a genuinely image-only page) is still
   detected rather than fixed, and the ink-coverage probe that would catch it is deferred by
   §4 L2 as unvalidated.
3. **Scope of phase 3.** ~~Open~~ settled by the implementation: parents are **sections**
   (`planDocument` groups by `sectionPath`, `childCeiling` and the parent band size what a
   section holds), and a section too long for one parent is cut at its own sentence boundaries
   rather than handed a fixed window. Cost is predictable because the parent band is capped.
4. **Harness placement.** ~~Open~~ settled: `scripts/rag-eval/` is a dev-only script reached
   through `npm run rag:eval` / `rag:selfcheck`, imported by nothing in `src/`, so it never
   enters `dist`. Its committed evidence is `baseline.json` and `two-document.json`, not the
   generated PDF.
5. **Cross-document normalization.** Added by L17's measurement and closed the same way:
   per-document pools changed nothing on the labelled corpus (the answer page survived all 15
   queries either way, with identical medians), and normalizing each document against its own
   best score would promote a document that has nothing to do with the question. Reopen it if
   a second real corpus shows the starved case — `npm run rag:eval -- --two-doc --pdf <file>`
   splits one labelled document in two, so a genuinely two-file fixture would be new harness
   work, not a flag.
