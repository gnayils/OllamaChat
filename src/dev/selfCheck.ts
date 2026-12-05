/**
 * RAG Self-Check (development only)
 *
 * Exercises the invariants whose violation would silently corrupt retrieval —
 * a chunk too long for the embedding window, a non-unit vector, a similarity
 * search that ignores its score floor. These all fail quietly in production, so
 * they are asserted loudly on every dev load instead.
 *
 * Guarded by `import.meta.env.DEV` at the call site, which Vite folds to a
 * literal so the whole module is dropped from production builds.
 */

import {
  CHILD_MAX_CHARS_LATIN,
  CJK_CONTEXT_WEIGHT,
  EMBED_TOKEN_BUDGET,
  GLYPH_LOSS_MIN_SHOWS,
  RAG_CHILD_CANDIDATES,
  RAG_CONTEXT_MAX_CHARS,
  RAG_CONTEXT_MIN_CHARS,
  RAG_GLYPH_LOSS_BLOCK_RATIO,
  RAG_GLYPH_LOSS_WARN_RATIO,
  RAG_MIN_SCORE,
  RAG_RELATIVE_WINDOW,
  RAG_SCHEMA_VERSION,
  RAG_TOP_K,
} from '../constants/rag';
import { logger } from '../utils/logger';
import { assessExtraction, findQueryBlindSpot } from '../services/rag/capability';
import { isOversizeRejection } from '../shared/embedContract';
import { buildBlocks } from '../utils/rag/blocks';
import { contextWeight } from '../utils/rag/cjk';
import { joinTextItems } from '../utils/rag/pdfText';
import { accumulateGlyphLoss, emptyAccumulator, finalizeGlyphLoss } from '../utils/rag/glyphLoss';
import { clipToEmbedBudget, embedCharCeiling, estimateEmbedTokens } from '../utils/rag/tokenCost';
import { censusText, emptyCensus, queryScript } from '../utils/rag/scriptCensus';
import {
  DEFAULT_CHUNK_OPTIONS,
  childCeiling,
  makeSplitId,
  planDocument,
  splitChildText,
  splitSentences,
} from '../utils/rag/chunker';
import {
  clearIndexes,
  cosineSimilarity,
  createIndex,
  getIndex,
  normalize,
  partitionIndexes,
  putIndex,
  searchIndexes,
} from '../utils/rag/vectorStore';
import { RETRIEVED_CONTEXT_MARKER, contextBudgetChars, formatRetrievedContext } from '../services/rag/retrieve';
import type { GlyphLossReport, IndexedChunk, PdfPage, RetrievalResult, VectorIndex } from '../types';

let failures = 0;

function check(condition: boolean, message: string): void {
  if (!condition) {
    failures++;
    logger.error(`[RAG self-check] ${message}`);
  }
}

function syntheticPage(page: number, paragraphs: number): PdfPage {
  const body = Array.from(
    { length: paragraphs },
    (_, i) => `Paragraph ${i} on page ${page}. The quick brown fox jumps over the lazy dog near the riverbank at dawn.`
  ).join('\n\n');
  return { page, text: body, census: censusText(body) };
}

function glyphLoss(shows: number, ratio: number): GlyphLossReport {
  const emptyShows = Math.round(shows * ratio);
  return { shows, emptyShows, ratio: shows > 0 ? emptyShows / shows : 0 };
}

const CLEAN_LOSS = glyphLoss(1000, 0);

function unitVector(dimension: number, seed: number): Float32Array {
  const raw = Array.from({ length: dimension }, (_, i) => Math.sin(seed * 31 + i * 7) + 0.1);
  return normalize(raw);
}

function checkNormalization(): void {
  const vector = normalize([3, 4]);
  check(Math.abs(Math.hypot(vector[0], vector[1]) - 1) < 1e-6, 'normalize should produce a unit vector');
  check(cosineSimilarity(vector, vector) > 0.999999, 'a unit vector should be identical to itself');

  const zero = normalize([0, 0, 0]);
  check(Number.isFinite(zero[0]) && zero[0] === 0, 'normalize must not produce NaN for a zero vector');
  check(cosineSimilarity(vector, normalize([1, 2, 3])) === 0, 'mismatched dimensions must score 0, not garbage');
}

function checkChunker(): void {
  const docId = 'self-check::0::0';
  const plan = planDocument(docId, [syntheticPage(1, 40), syntheticPage(2, 3)]);
  const children = plan.children;

  check(children.length > 1, 'a long page should produce more than one child');
  check(
    children.every((child) => child.text.trim().length > 0),
    'no child may be empty'
  );
  check(
    children.every((child) => child.text.length <= DEFAULT_CHUNK_OPTIONS.childMaxCharsLatin),
    'no child may exceed even the loosest ceiling; the embedder is what enforces the tighter ones'
  );
  check(
    children.every((child) => child.page === 1 || child.page === 2),
    'every child must cite a real page'
  );
  check(
    children.every((child) => child.pageMarker === `--- Page ${child.page} ---`),
    'pageMarker must agree with the page number'
  );
  check(new Set(children.map((child) => child.chunkId)).size === children.length, 'chunk ids must be unique');
  check(
    children.every((child) => plan.parents.some((parent) => parent.parentId === child.parentId)),
    'every child must belong to a stored parent'
  );

  // The premise of small-to-big: children partition the document, they do not
  // restate it. Any duplication here would be duplicated embedding cost.
  const pageChars = plan.parents.reduce((sum, parent) => sum + parent.text.length, 0);
  const childChars = children.reduce((sum, child) => sum + child.text.length, 0);
  check(
    plan.parents.length > 0 && childChars <= pageChars,
    `children must not exceed indexed text (${childChars} > ${pageChars}); overlap is gone`
  );

  const denseText = '漢字'.repeat(2000);
  const dense = planDocument(docId, [{ page: 3, text: denseText, census: censusText(denseText) }]);
  check(dense.children.length > 1, 'dense CJK with no break points must still be cut');
  check(
    dense.children.every((child) => child.text.length <= DEFAULT_CHUNK_OPTIONS.childMaxCharsCjk),
    'dense CJK must use the CJK ceiling, not the Latin one'
  );
  check(
    dense.children.reduce((sum, child) => sum + child.text.length, 0) === denseText.length,
    'cutting a block with no break points must keep all of it, not lose the remainder'
  );

  const unbrokenText = 'a'.repeat(5000);
  const unbroken = planDocument(docId, [{ page: 4, text: unbrokenText, census: censusText(unbrokenText) }]);
  check(unbroken.children.length > 0, 'text with no break points must still chunk rather than loop forever');
  check(
    unbroken.children.reduce((sum, child) => sum + child.text.length, 0) === unbrokenText.length,
    'a hard cut must cover the whole block'
  );
}

/**
 * The block model decides what is content, so its four classifications are
 * asserted on the shapes that occur in real technical PDFs.
 */
function checkBlocks(): void {
  const runningHead = 'Modern C++ Notes  Page 7';
  const head = (page: number) => ({
    page,
    text: [
      runningHead.replace('7', String(page)),
      '2.1 Constant Expressions',
      'A constant expression is one whose value the compiler computes during translation.',
      'It may be a literal or an arithmetic fold of literals; both are constant.',
      '#include <vector>',
      'std::vector<int> values {1, 2, 3};',
      'constexpr int square(int n) { return n * n; }',
      'The header repeats on every page and is not content.',
      `${page}`,
    ].join('\n'),
    census: emptyCensus(),
  });

  const blocks = buildBlocks([head(1), head(2), head(3)]);
  const kinds = blocks.map((block) => block.kind);

  check(kinds.includes('heading'), 'a numbered title must become a heading block');
  check(
    blocks.some((block) => block.kind === 'code' && block.text.includes('#include')),
    'a code run must be one code block'
  );
  check(
    !blocks.some((block) => block.text.includes('Page 7') || block.text === '1'),
    'a repeated running head and a folio must not be indexed as content'
  );
  check(
    blocks.every((block) => block.kind !== 'code' || !/[a-z]{4,}\s[a-z]{4,}\s[a-z]{4,}/.test(block.text)),
    'prose must never be merged into a code block'
  );
  check(
    blocks.filter((block) => block.kind === 'paragraph').every((block) => !block.text.includes('  ')),
    'rejoined paragraph lines must not leave the pdf.js inter-item spaces'
  );

  const section = blocks.find((block) => block.text.startsWith('A constant expression'));
  check(
    section?.sectionPath.includes('2.1 Constant Expressions') === true,
    'a block must carry the heading it sits under'
  );

  const sentences = splitSentences('A constexpr function may run at times. The keyword permits, it never requires.');
  check(sentences.length === 2, 'a paragraph must split on sentence ends');
  check(sentences[0].endsWith('.'), 'a sentence must keep its terminator');
  check(splitSentences('什么是常量表达式。关键字只是允许。').length === 2, 'CJK sentences must split without spaces');

  const artifactPage = {
    page: 1,
    text: ['x  y  z', '}', 'a  b  c', 'The rule of five names five special member functions.'].join('\n'),
    census: emptyCensus(),
  };
  const artifacts = buildBlocks([artifactPage]);
  check(
    !artifacts.some((block) => block.text.includes('}')),
    'a punctuation-only line between two runs must not become a block'
  );
  check(
    artifacts.some((block) => block.text.startsWith('The rule of five')),
    'dropping an artifact must not drop the prose next to it'
  );
}

/**
 * CJK text is a different shape in every stage: pdf.js pads a justified Chinese
 * line with spaces that were never in the text, the classifiers read those spaces
 * as table gutters and heading breaks, and one Chinese glyph costs several
 * Latin characters of the model's window. A Latin-tuned pipeline indexes a Chinese
 * book as a wall of one-line tables and heads, so each of those is asserted here.
 */
function checkCjkText(): void {
  // Extraction: a space is owed between two Latin runs, never around CJK.
  check(
    joinTextItems([{ str: '现代' }, { str: 'C++' }, { str: '教程' }]) === '现代C++教程',
    'CJK items must not be joined with spaces that the PDF never drew'
  );
  check(joinTextItems([{ str: 'std' }, { str: 'move' }]) === 'std move', 'Latin runs still need the space between them');
  check(
    joinTextItems([{ str: 'Name  ' }, { str: 'Age' }]) === 'Name  Age',
    'a drawn gutter must survive assembly, or no table can be recognised'
  );

  const head = (page: number) =>
    [
      `2.${page} 类型推导 第 2 章语言可用性的强化`,
      '从 C++14 起，auto 能用于 lambda 表达式中的函数传参，而 C++20 起该功能推广到了一般的',
      '函数。考虑下面的例子：',
      '1. 本书假定读者已经熟悉了传统 C++，至少在阅读传统 C++ 代码上不具备任何困难。',
      '3.3 右值引用 . . . . . . . . . . . . . . . . . . 40',
      `2.${page} 类型推导 第 2 章语言可用性的强化`,
    ].join('\n');
  const cjkPages = [1, 2, 3].map((page) => ({
    page,
    text: head(page),
    census: censusText(head(page)),
  }));
  const cjkBlocks = buildBlocks(cjkPages);
  const cjkText = cjkBlocks.map((block) => block.text).join('\n');

  check(
    !cjkText.includes('第 2 章语言可用性的强化'),
    'a twoside running head must be dropped as furniture wherever its section changes'
  );
  check(!cjkText.includes('. . . .'), 'a table-of-contents leader is navigation and must not be indexed');
  check(
    !cjkBlocks.some((block) => block.kind === 'heading' && block.text.includes('，')),
    'a wrapped Chinese sentence must not become a heading'
  );
  check(
    !cjkBlocks.some((block) => /^\d+[.)]/.test(block.text) && block.kind === 'heading'),
    'a numbered list item must not become a heading'
  );
  check(
    cjkBlocks.every((block) => block.kind !== 'table'),
    'a justified line without a second row is not a table'
  );
  check(
    cjkBlocks.some((block) => block.kind === 'paragraph' && block.text.includes('从 C++14 起，auto')),
    'a Chinese paragraph must rejoin its wrapped lines into one block'
  );

  const rows = ['alpha  31  oslo', 'beta   22  rome'].join('\n');
  check(
    buildBlocks([{ page: 1, text: rows, census: emptyCensus() }]).some((block) => block.kind === 'table'),
    'two matching rows are a grid and must be a table'
  );
  check(
    !buildBlocks([{ page: 1, text: 'alpha  31  oslo', census: emptyCensus() }]).some((block) => block.kind === 'table'),
    'one padded line is a paragraph'
  );

  // A parent is sized by what the model can read, and a Chinese glyph is worth
  // several Latin characters of that.
  const paragraph = `${'常量表达式是值在编译期即可求值的表达式。'.repeat(30)}\n`;
  const cjkPlan = planDocument('cjk::1::1', [{ page: 1, text: paragraph, census: censusText(paragraph) }]);
  check(
    cjkPlan.parents.length > 1,
    'a Chinese paragraph longer than the CJK parent ceiling must be cut, not carried whole'
  );
  check(
    cjkPlan.parents.every((parent) => parent.text.length <= DEFAULT_CHUNK_OPTIONS.parentMaxCharsCjk),
    'a dense CJK parent must use the CJK ceiling, not the Latin one'
  );

  check(
    contextWeight('中'.repeat(10)) === 10 * CJK_CONTEXT_WEIGHT && contextWeight('abcdef') === 6,
    'a character budget written for Latin must charge CJK at its token cost'
  );

  const parent = {
    docId: 'cjk::1::1',
    chunkId: 'cjk::1::1::c0',
    page: 1,
    pageMarker: '--- Page 1 ---',
    text: '中文'.repeat(200),
    score: 0.8,
    parentId: 'cjk::1::1::s0',
    sectionPath: '',
  };
  const latin = { ...parent, chunkId: 'latin::c0', docId: 'latin', score: 0.7, text: 'x'.repeat(200) };
  const fitted = formatRetrievedContext([parent, latin], 1000);
  check(
    fitted.refs.length === 1,
    'the weighted budget must stop at one Chinese parent where two Latin ones would fit'
  );
}

/**
 * The `truncate:false` contract: the server refuses an oversized input instead of
 * embedding its prefix, and ingest turns that refusal into two smaller children.
 * A contract with a remote process cannot be asserted against the process here, so
 * its two halves are: that the refusal is recognised, and that the recovery makes
 * progress rather than looping.
 */
function checkEmbedContract(): void {
  const long =
    'The quick brown fox jumps over the lazy dog near the riverbank at dawn, ' +
    'and then the same sentence again because a child that is too long has to be cut somewhere sensible.';
  const halves = splitChildText(long);
  check(halves !== null, 'a long child must be splittable');
  if (halves) {
    const [left, right] = halves;
    check(
      left.length + right.length <= long.length && long.startsWith(left) && long.endsWith(right),
      'a split must keep every word of the child and invent none'
    );
    check(
      left.length < long.length && right.length < long.length,
      'both halves must be strictly smaller, or the recovery loop never terminates'
    );
    check(
      makeSplitId('d::p1::c0', 0) !== makeSplitId('d::p1::c0', 1) &&
        makeSplitId('d::p1::c0::h0', 1) !== 'd::p1::c0::h1',
      'split children need ids distinct from their parent and from each other'
    );
  }

  check(splitChildText('short text') === null, 'a child below the split floor must report unsplittable, not loop');

  // Wording measured against a local Ollama: /api/embed answers HTTP 400 and the
  // deprecated /api/embeddings HTTP 500, both with this body.
  check(
    isOversizeRejection(new Error('Embedding request failed: the input length exceeds the context length')),
    'the server wording for an oversize input must be recognised'
  );
  check(
    !isOversizeRejection(new Error('Embedding request failed: HTTP 500 Internal Server Error')),
    'a server error must not be mistaken for an oversize rejection'
  );
  check(!isOversizeRejection('the input length exceeds the context length'), 'a non-Error must not count as a rejection');
}

/**
 * The token budget the child ceiling is built from.
 *
 * Each case is a content class whose real acceptance boundary was measured against
 * a local `all-minilm`. The invariant is one-directional on purpose: the estimate is
 * allowed to be pessimistic (a child cut smaller than it had to be), but never
 * optimistic about a class that has been measured, because that is what produces a
 * refused batch.
 */
function checkTokenBudget(): void {
  const classes: { name: string; unit: string; refusedAt: number }[] = [
    { name: 'Chinese prose', unit: '模板是泛型编程的基础，它允许生成多个版本。', refusedAt: 255 },
    { name: 'Latin prose', unit: 'the quick brown fox jumps over the lazy dog near the riverbank. ', refusedAt: 1160 },
    { name: 'digits', unit: '2011 2014 2017 2020 ', refusedAt: 1271 },
    { name: 'C++ source', unit: 'template<typename T> constexpr auto forward(T&& t) noexcept -> T&& { return static_cast<T&&>(t); }\n', refusedAt: 601 },
    { name: 'identifiers', unit: 'std::forward<T>(t) ', refusedAt: 440 },
    { name: 'dash rule', unit: '-'.repeat(20), refusedAt: 255 },
  ];

  for (const item of classes) {
    const text = item.unit.repeat(Math.ceil(item.refusedAt / item.unit.length)).slice(0, item.refusedAt);
    check(
      estimateEmbedTokens(text) > EMBED_TOKEN_BUDGET,
      `the estimate must not call a ${item.name} input the server refuses (${item.refusedAt} chars) affordable`
    );
  }

  // The shape that was actually refused in a real document: a diagram of rules and
  // arrows, whose character count looks like safe Latin prose.
  const diagram = Array.from(
    { length: 12 },
    (_, row) => `T${row} ----+-----------+------------------> x.store(${row}) 或者 x.forward(${row})`
  ).join('\n');
  const plan = planDocument('self-check::tokens', [{ page: 1, text: diagram, census: censusText(diagram) }]);
  check(plan.children.length > 1, 'a page of diagrams must still be cut into children');
  check(
    plan.children.every((child) => estimateEmbedTokens(child.text) <= EMBED_TOKEN_BUDGET),
    'no child of a symbol-dense block may cost more than the embedder window allows'
  );
  check(
    plan.children.every((child) => child.text.length < CHILD_MAX_CHARS_LATIN),
    'a diagram block must be cut by its own density, not by the Latin meaning ceiling'
  );

  // The other half of the same rule: prose the window could swallow whole keeps its
  // meaning-sized ceiling, so this does not quietly shrink every child in the app.
  const mixedText = '我们已经熟知了传统 C++ 中的有序容器 std::map / std::set，这些元素内部通过红黑树进行实现。'.repeat(6);
  const mixed = planDocument('self-check::mixed', [{ page: 1, text: mixedText, census: censusText(mixedText) }]);
  check(
    mixed.children.every((child) => estimateEmbedTokens(child.text) <= EMBED_TOKEN_BUDGET),
    'a child denser than the block it came from must be cut again by its own density'
  );

  const prose = 'The quick brown fox jumps over the lazy dog near the riverbank at dawn, and then again. '.repeat(10);
  check(
    childCeiling(prose, DEFAULT_CHUNK_OPTIONS) === CHILD_MAX_CHARS_LATIN,
    'Latin prose must still be sized by what a child should mean, not by the window'
  );

  const question = '请详细说明常量表达式与 constexpr 关键字在 C++11、C++14 和 C++17 中的区别，' +
    '并且解释为什么编译器需要在编译期求出这些值，以及这会给模板推导带来什么影响。'.repeat(6);
  const clipped = clipToEmbedBudget(question);
  check(clipped.length < question.length, 'a question longer than the window must be shortened, not refused');
  check(estimateEmbedTokens(clipped) <= EMBED_TOKEN_BUDGET, 'a clipped question must fit the embedder window');
  check(question.startsWith(clipped), 'clipping a question must only drop its tail, never rewrite it');
  check(clipToEmbedBudget('什么是常量表达式？') === '什么是常量表达式？', 'a short question must pass through untouched');
  check(embedCharCeiling('x'.repeat(100)) > 100, 'text well inside the window must report a ceiling above its length');
}

function checkSearch(): void {
  clearIndexes();

  const docId = 'self-check-doc::1::1';
  const chunks: IndexedChunk[] = [
    indexedChunk(docId, 1, 'alpha', unitVector(8, 1)),
    indexedChunk(docId, 2, 'beta', unitVector(8, 2)),
    indexedChunk(docId, 3, 'gamma', unitVector(8, 3)),
  ];
  putIndex(
    createIndex(
      {
        docId,
        name: 'self-check.pdf',
        pageCount: 3,
        embedModel: 'model-a',
        dimension: 8,
        census: censusText('alpha beta gamma'),
        glyphLoss: CLEAN_LOSS,
        parents: chunks.map((chunk, i) => ({
          parentId: chunk.parentId,
          docId,
          page: chunk.page,
          sectionPath: '',
          text: chunk.text + (i === 0 ? ' and its surrounding section' : ''),
        })),
      },
      chunks
    )
  );

  const query = unitVector(8, 1);
  const hits = searchIndexes([docId], query, { minScore: RAG_MIN_SCORE, topK: RAG_TOP_K });
  check(hits.length > 0, 'an exact query should match its own chunk');
  check(hits[0].chunkId === chunks[0].chunkId, 'the best match must be the identical vector');
  check(
    hits[0].text.includes('surrounding section'),
    'a matched child must be shown as its parent section, not as the child'
  );
  check(hits.every((hit) => hit.score >= RAG_MIN_SCORE), 'search must never return a chunk below the score floor');
  check(
    getIndex(docId)?.schemaVersion === RAG_SCHEMA_VERSION,
    'an index created by this code must carry the current schema version'
  );

  const none = searchIndexes([docId], unitVector(8, 1), { minScore: 1.0001 });
  check(none.length === 0, 'an unreachable score floor must return nothing');
  check(searchIndexes(['missing-doc'], query).length === 0, 'searching an unknown docId must be a no-op');

  const compatible = partitionIndexes([docId], 'model-a', 8);
  check(compatible.usable.length === 1 && compatible.rejected.length === 0, 'a matching model and dimension must be accepted');

  const wrongModel = partitionIndexes([docId], 'model-b', 8);
  check(
    wrongModel.rejected.length === 1 && wrongModel.rejected[0].reason === 'model-changed',
    'a model switch must be reported even when the dimension still matches'
  );

  const wrongDimension = partitionIndexes([docId], 'model-a', 16);
  check(
    wrongDimension.rejected.length === 1 && wrongDimension.rejected[0].reason === 'dimension-mismatch',
    'a dimension change must be reported'
  );

  // The failure this exists to catch: two documents attached, one indexed by a model
  // that no longer matches. All-or-nothing here refused to search the healthy file.
  const staleDocId = 'self-check-stale::1::1';
  putIndex(
    createIndex(
      {
        docId: staleDocId,
        name: 'stale.pdf',
        pageCount: 1,
        embedModel: 'model-b',
        dimension: 8,
        census: censusText('delta'),
        glyphLoss: CLEAN_LOSS,
        parents: [],
      },
      [indexedChunk(staleDocId, 1, 'delta', unitVector(8, 4))]
    )
  );

  const mixed = partitionIndexes([docId, staleDocId], 'model-a', 8);
  check(
    mixed.usable.length === 1 && mixed.usable[0] === docId,
    'one incompatible index must not stop a healthy document from being searched'
  );
  check(
    mixed.rejected.length === 1 && mixed.rejected[0].message.includes('stale.pdf'),
    'a held-back document must be named, with its own reason'
  );

  clearIndexes();
}

/**
 * Small-to-big, asserted with arithmetic rather than a model.
 *
 * Three children of one section must answer once, carrying the section's text and
 * the strongest child's id; a fourth child of a different section must reach its
 * own parent; and that parent must then be dropped by the relative window while
 * still clearing the score floor — which is the whole division of labour between
 * the two, in one fixture.
 */
function checkSmallToBig(): void {
  clearIndexes();

  const docId = 'self-check-small-to-big';
  const shared = `${docId}::p1::s0`;
  const other = `${docId}::p2::s0`;
  const sharedText = 'the section the model should read, in full';
  const otherText = 'a section that only half answers';

  // The query is one-hot on dimension 0, so a child's score is its leading
  // component over its own length: [1, b] scores 1/sqrt(1+b^2).
  const query = normalize([1, 0, 0, 0, 0, 0, 0, 0]);
  const child = (index: number, parentId: string, page: number, text: string, b: number): IndexedChunk => ({
    chunkId: `${docId}::c${index}`,
    page,
    pageMarker: `--- Page ${page} ---`,
    text,
    vector: normalize([1, b, 0, 0, 0, 0, 0, 0]),
    parentId,
    sectionPath: '',
    kind: 'paragraph',
  });

  const chunks = [
    child(0, shared, 1, 'the answer, stated shortly', 0.1416), // ≈0.990
    child(1, shared, 1, 'the answer, restated', 0.3287), // ≈0.950
    child(2, shared, 1, 'an example of it', 0.4843), // ≈0.900
    child(3, other, 2, 'a near miss', 2), // ≈0.447, above the floor
  ];

  putIndex(
    createIndex(
      {
        docId,
        name: 'small-to-big.pdf',
        pageCount: 2,
        embedModel: 'model-a',
        dimension: 8,
        census: censusText(`${sharedText} ${otherText}`),
        glyphLoss: CLEAN_LOSS,
        parents: [
          { parentId: shared, docId, page: 1, sectionPath: 'Chapter 1', text: sharedText },
          { parentId: other, docId, page: 2, sectionPath: 'Chapter 2', text: otherText },
        ],
      },
      chunks
    )
  );

  const all = searchIndexes([docId], query, { relativeWindow: 1 });
  check(all.length === 2, 'four children across two sections must collapse to two parents');
  check(all[0].text === sharedText, 'a parent is shown whole, not as the child that matched');
  check(all[0].chunkId === `${docId}::c0`, 'the parent keeps its strongest child as the match');
  check(all[0].page === 1 && all[1].page === 2, 'each parent cites its own page');

  const windowed = searchIndexes([docId], query);
  check(windowed.length === 1, 'the relative window must drop the parent that falls behind the best');
  check(
    chunks[3].vector[0] > RAG_MIN_SCORE,
    'the dropped parent must clear the score floor, so it is the window that dropped it'
  );

  const narrow = searchIndexes([docId], query, { childCandidates: 2, relativeWindow: 1 });
  check(narrow.length === 1, 'two children of one section can only reach one parent');
  check(
    RAG_CHILD_CANDIDATES > RAG_TOP_K,
    'the child pool must be wider than the parent slots, or dedupe cannot help'
  );
  check(RAG_RELATIVE_WINDOW > 0, 'a zero relative window would return exactly one parent always');

  clearIndexes();
}

function checkBudget(): void {
  check(contextBudgetChars(undefined) >= RAG_CONTEXT_MIN_CHARS, 'an unknown context length must fall back to at least the minimum budget');
  check(contextBudgetChars(1_000_000) <= RAG_CONTEXT_MAX_CHARS, 'a huge context window must be capped');
  check(contextBudgetChars(128) >= RAG_CONTEXT_MIN_CHARS, 'a tiny context window must be floored');

  const results: RetrievalResult[] = Array.from({ length: 6 }, (_, i) => ({
    docId: 'd',
    chunkId: `d::p${i + 1}::c0`,
    page: i + 1,
    pageMarker: `--- Page ${i + 1} ---`,
    text: 'x'.repeat(1000),
    score: 0.9 - i * 0.01,
    parentId: `d::p${i + 1}::s0`,
    sectionPath: '',
  }));

  const formatted = formatRetrievedContext(results, 2500);
  check(
    formatted.refs.length > 0 && formatted.refs.length < results.length,
    'the character budget must actually drop chunks'
  );
  check(formatted.text.startsWith(RETRIEVED_CONTEXT_MARKER), 'the injected block must start with its anchor marker');

  const noMatch = formatRetrievedContext([], 2500, { bestScore: 0.21 });
  check(noMatch.refs.length === 0, 'an empty result set must produce no refs');
  check(noMatch.text.startsWith(RETRIEVED_CONTEXT_MARKER), 'the no-match block must still start with its anchor marker');
  check(noMatch.text.includes('0.21'), 'the no-match block must report the best score');
  check(noMatch.text.includes(String(RAG_MIN_SCORE)), 'the no-match block must name the score threshold');

  const overview = formatRetrievedContext(results, 2500, { mode: 'overview' });
  check(overview.text.includes('--- d, p.1 ---'), 'overview blocks must omit the relevance score');
  check(!overview.text.includes('relevance'), 'overview blocks must not claim relevance for an unranked excerpt');
  check(!overview.text.includes('§'), 'an excerpt with no section path must not print an empty section clause');

  const withSections = results.map((result, i) => ({ ...result, sectionPath: `2.${i} Expressions` }));
  check(
    formatRetrievedContext(withSections, 2500).text.includes('p.1, §2.0 Expressions (relevance 0.90)'),
    'a retrieved excerpt must cite the page and the section path'
  );

  // A held-back or half-read document has to stay visible even when the other one
  // answered, or the excerpts read as if they covered every attachment.
  const withNote = formatRetrievedContext(results, 2500, { coverageWarning: 'part of b.pdf was never readable' });
  check(
    withNote.text.includes('part of b.pdf was never readable'),
    'a coverage note must survive into a block that did find excerpts'
  );

  const twoDocMiss = formatRetrievedContext([], 2500, { bestScore: 0.21, documentCount: 2 });
  check(
    twoDocMiss.text.includes('the 2 attached documents were searched'),
    'a no-match block must say how many documents were searched, not imply one'
  );
  check(!twoDocMiss.text.includes('the attached document was searched'), 'a two-document miss must not use singular wording');
}

/**
 * The census is the only thing that distinguishes "the document does not say
 * that" from "we never read the document", so its accounting is asserted.
 */
function checkCensus(): void {
  const latin = censusText('The quick brown fox jumps over the lazy dog.');
  check(latin.cjk === 0 && latin.latin > 20, 'a Latin sentence must census as Latin');
  check(latin.whitespace > 0, 'spaces must be counted apart from searchable characters');

  const han = censusText('什么是常量表达式');
  check(han.cjk === 8, 'CJK must census as CJK, not as symbols');
  check(han.latin === 0, 'CJK must not leak into the Latin count');

  const mixed = censusText('constexpr 常量表达式 value');
  check(mixed.cjk > 0 && mixed.latin > 0, 'mixed text must report both scripts');

  check(queryScript('what is a constexpr expression?') === 'latin', 'an English question must read as Latin');
  check(queryScript('什么是常量表达式？') === 'cjk', 'a Chinese question must read as CJK');
  check(queryScript('??? ... !!!') === null, 'a question with no writing system must not claim one');
}

/**
 * Capability gates decide whether a document is trusted at all, so both the
 * measured bands and the sample-size guard are asserted.
 */
function checkCapability(): void {
  const profile = (over: Partial<Parameters<typeof assessExtraction>[0]>) => ({
    fileName: 'self-check.pdf',
    pageCount: 10,
    totalChars: 60000,
    census: censusText('The quick brown fox jumps over the lazy dog near the riverbank at dawn. '.repeat(20)),
    glyphLoss: CLEAN_LOSS,
    ...over,
  });

  check(assessExtraction(profile({})) === null, 'a clean extraction must raise nothing');

  const warnMid = (RAG_GLYPH_LOSS_WARN_RATIO + RAG_GLYPH_LOSS_BLOCK_RATIO) / 2;
  const warned = assessExtraction(profile({ glyphLoss: glyphLoss(GLYPH_LOSS_MIN_SHOWS, warnMid) }));
  check(warned?.kind === 'glyph-loss' && warned.blocking === false, 'a small loss must warn without refusing');

  const blocked = assessExtraction(
    profile({ glyphLoss: glyphLoss(GLYPH_LOSS_MIN_SHOWS, RAG_GLYPH_LOSS_BLOCK_RATIO + 0.05) })
  );
  check(blocked?.blocking === true, 'a heavy loss must refuse the document');

  check(
    assessExtraction(profile({ glyphLoss: glyphLoss(GLYPH_LOSS_MIN_SHOWS - 1, 0.9) })) === null,
    'a sample too small to be evidence must never refuse a document'
  );

  const noText = assessExtraction(
    profile({ totalChars: 0, pageCount: 5, census: emptyCensus(), glyphLoss: glyphLoss(0, 0) })
  );
  check(noText?.kind === 'no-text' && noText.blocking, 'an empty text layer must be reported as one');

  const latinOnlyIndex = indexedIndex('latin-only.pdf', 'alpha beta gamma delta epsilon zeta eta theta');
  const blind = findQueryBlindSpot([latinOnlyIndex], '什么是常量表达式');
  check(blind?.reason === 'script-missing', 'a CJK question against Latin-only text must be named as a script gap');
  check(
    findQueryBlindSpot([latinOnlyIndex], 'what is a constexpr expression') === null,
    'a question in a present script must be allowed to search'
  );

  const unreadable = indexedIndex('broken.pdf', 'NULL 0 nullptr decltype std');
  putIndex(unreadable);
  const partiallyReadable = indexedIndex('other.pdf', 'constexpr constant expression evaluation');
  partiallyReadable.capability = { kind: 'glyph-loss', blocking: true, message: 'dropped' };
  const glyphGap = findQueryBlindSpot([unreadable, partiallyReadable], '什么是常量表达式');
  check(
    glyphGap?.reason === 'glyph-loss',
    'a document that lost its script must be blamed on the loss, not on the question'
  );
  clearIndexes();
}

function indexedChunk(docId: string, page: number, text: string, vector: Float32Array): IndexedChunk {
  return {
    chunkId: `${docId}::p${page}::c0`,
    page,
    pageMarker: `--- Page ${page} ---`,
    text,
    vector,
    parentId: `${docId}::p${page}::s0`,
    sectionPath: '',
    kind: 'paragraph',
  };
}

function indexedIndex(name: string, text: string): VectorIndex {
  const docId = `self-check::${name}`;
  const chunk = indexedChunk(docId, 1, text, unitVector(8, 1));
  return createIndex(
    {
      docId,
      name,
      pageCount: 1,
      embedModel: 'model-a',
      dimension: 8,
      census: censusText(text),
      glyphLoss: CLEAN_LOSS,
      parents: [{ parentId: chunk.parentId, docId, page: 1, sectionPath: '', text }],
    },
    [chunk]
  );
}

/**
 * The probe decides whether a document is refused, so both its arithmetic and
 * its refusal to guess about unknown operator shapes are asserted.
 */
function checkGlyphLossProbe(): void {
  const SHOW = 44;
  const OTHER = 12;
  const showOps = new Set<number>([SHOW]);

  const list = {
    fnArray: [OTHER, SHOW, SHOW, SHOW, OTHER],
    argsArray: [null, [[1, 2, 3]], [[]], ['abc'], null],
  };
  const acc = emptyAccumulator();
  accumulateGlyphLoss(list, showOps, acc);
  // The string form is a recognised shape, so three shows are counted and one is empty.
  check(acc.shows === 3 && acc.emptyShows === 1, 'the probe must count recognized show ops and their empty ones');
  check(finalizeGlyphLoss(acc).ratio === 1 / 3, 'the ratio must be empty over shows');

  const unknown = emptyAccumulator();
  accumulateGlyphLoss({ fnArray: [SHOW, SHOW], argsArray: [{ unexpected: true }, undefined] }, showOps, unknown);
  check(
    unknown.shows === 0 && unknown.emptyShows === 0,
    'an unrecognized operator shape must be ignored, never counted as lost text'
  );

  check(finalizeGlyphLoss(emptyAccumulator()).ratio === 0, 'an empty document must report zero loss, not NaN');
}

/**
 * Run every invariant check. Safe to call repeatedly; leaves the store empty.
 * Returns the failure count so the evaluation harness can exit non-zero; the
 * development caller only logs.
 */
export function runRagSelfCheck(): number {
  failures = 0;

  checkNormalization();
  checkBlocks();
  checkCjkText();
  checkChunker();
  checkEmbedContract();
  checkTokenBudget();
  checkSearch();
  checkSmallToBig();
  checkBudget();
  checkCensus();
  checkCapability();
  checkGlyphLossProbe();

  clearIndexes();

  if (failures === 0) {
    logger.log('[RAG self-check] all invariants hold');
  } else {
    logger.error(`[RAG self-check] ${failures} invariant(s) failed`);
  }

  return failures;
}
