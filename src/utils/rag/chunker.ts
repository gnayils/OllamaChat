/**
 * Text Chunker
 *
 * Two units, deliberately different sizes. A **child** is what gets embedded:
 * small, whole, one kind of content, so its vector means one thing. A **parent**
 * is what the model reads: the enclosing section, reached by expanding the
 * children that matched it. Splitting on blocks rather than character counts is
 * what makes the pair possible — a chunk never lands in the middle of a sentence,
 * a code block or a list item, and children carry no overlap because the parent
 * is what restores boundary context.
 *
 * Pure: no React, no chrome APIs, no I/O.
 */

import {
  CHILD_MAX_CHARS_CJK,
  CHILD_MAX_CHARS_LATIN,
  CHILD_MIN_CHARS,
  EMBED_MIN_SPLIT_CHARS,
  PARENT_MAX_CHARS,
  PARENT_MAX_CHARS_CJK,
  PARENT_MIN_CHARS,
  PARENT_MIN_CHARS_CJK,
  RAG_MAX_CHUNKS_PER_PAGE,
} from '../../constants/rag';
import { logger } from '../logger';
import { buildBlocks } from './blocks';
import { isCjkCodePoint, cjkShare } from './cjk';
import { embedCharCeiling } from './tokenCost';
import type { ChunkOptions, DocumentPlan, ParentBlock, PdfPage, TextBlock } from '../../types';

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = {
  childMaxCharsLatin: CHILD_MAX_CHARS_LATIN,
  childMaxCharsCjk: CHILD_MAX_CHARS_CJK,
  childMinChars: CHILD_MIN_CHARS,
  parentMinChars: PARENT_MIN_CHARS,
  parentMaxChars: PARENT_MAX_CHARS,
  parentMinCharsCjk: PARENT_MIN_CHARS_CJK,
  parentMaxCharsCjk: PARENT_MAX_CHARS_CJK,
  maxChunksPerPage: RAG_MAX_CHUNKS_PER_PAGE,
};

const SENTENCE_TERMINATORS = new Set(['.', '!', '?', '。', '！', '？', '；', ';']);

/**
 * Fullwidth punctuation is never followed by whitespace in correct typesetting, so
 * a CJK clause ends at the next glyph rather than at a space that will not come.
 */
const CJK_TERMINATORS = new Set(['。', '！', '？', '；']);

/**
 * Deterministic document identity. Same file attached twice resolves to the same
 * id, so the vector store can short-circuit a re-embed.
 */
export function makeDocId(file: { name: string; size: number; lastModified: number }): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function makeChunkId(docId: string, page: number, index: number): string {
  return `${docId}::p${page}::c${index}`;
}

export function makeParentId(docId: string, page: number, index: number): string {
  return `${docId}::p${page}::s${index}`;
}

/**
 * Id for a half of a child the embedder refused. Derived from its parent id, so it
 * is unique the same way and still names the same place in the document.
 */
export function makeSplitId(chunkId: string, part: number): string {
  return `${chunkId}::h${part}`;
}

export function pageMarker(page: number): string {
  return `--- Page ${page} ---`;
}

/**
 * Interpolate a Latin-sized budget toward its CJK end by how much CJK the text
 * actually carries. A Chinese glyph costs several times the tokens of a Latin
 * character, so every budget measured in characters needs this or it silently
 * spends that multiple on the model's window.
 */
function scaleByScript(text: string, latin: number, cjk: number): number {
  return Math.round(latin + (cjk - latin) * cjkShare(text));
}

/**
 * Child ceiling for a block: the smaller of what a child should mean and what the
 * embedder will accept.
 *
 * The script interpolation alone was not enough. It knows Chinese costs more per
 * character than English, but not that a line of ASCII art (`T1 ----+-----> x.store(1)`)
 * costs more than either, and those were the only children the real server refused.
 */
export function childCeiling(text: string, options: ChunkOptions): number {
  return Math.min(scaleByScript(text, options.childMaxCharsLatin, options.childMaxCharsCjk), embedCharCeiling(text));
}

/** How much a parent may hold before the section is cut. */
function parentCeiling(text: string, options: ChunkOptions): number {
  return scaleByScript(text, options.parentMaxChars, options.parentMaxCharsCjk);
}

/** How small a parent has to be before it counts as a fragment of its section. */
function parentFloor(text: string, options: ChunkOptions): number {
  return scaleByScript(text, options.parentMinChars, options.parentMinCharsCjk);
}

/**
 * Split a block on sentence endings.
 *
 * Only reached when one block cannot fit a child. Cutting here beats cutting at a
 * character count, which is where chunks used to lose clause tails.
 */
export function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const terminator = text[i];
    if (!SENTENCE_TERMINATORS.has(terminator)) continue;
    const next = text[i + 1];
    // A terminator only ends a sentence when the following character is not a
    // continuation: Latin needs whitespace, CJK is happy with the next glyph, and
    // "?!" or "..." is one terminator.
    if (next !== undefined && !isSentenceEnd(next, terminator)) continue;
    parts.push(text.slice(start, i + 1));
    start = i + 1;
  }

  if (start < text.length) parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** What may legally follow a terminator for it to actually end the sentence. */
function isSentenceEnd(char: string, terminator: string): boolean {
  if (CJK_TERMINATORS.has(terminator)) return true;
  return /\s/.test(char) || SENTENCE_TERMINATORS.has(char) || char === '"' || char === "'" || char === ')';
}

/** Group whole lines of a code block so a child never splits a statement. */
function splitCodeLines(text: string, ceiling: number): string[] {
  const pieces: string[] = [];
  let current = '';

  for (const line of text.split('\n')) {
    if (current.length > 0 && current.length + 1 + line.length > ceiling) {
      pieces.push(current);
      current = line;
      continue;
    }
    current = current.length === 0 ? line : `${current}\n${line}`;
  }

  if (current.length > 0) pieces.push(current);
  return pieces;
}

/** CJK fragments abut; a Latin one needs the space back that the line break took. */
function separatorFor(left: string, right: string): string {
  const endsCjk = isCjkCodePoint(left.charCodeAt(left.length - 1));
  const startsCjk = isCjkCodePoint(right.charCodeAt(0));
  return endsCjk || startsCjk ? '' : ' ';
}

/** Pack sentence pieces up to the ceiling, never past it. */
function packPieces(pieces: string[], ceiling: number): string[] {
  const packed: string[] = [];
  for (const piece of pieces) {
    const last = packed[packed.length - 1];
    const separator = last === undefined ? '' : separatorFor(last, piece);
    if (last !== undefined && last.length + separator.length + piece.length <= ceiling) {
      packed[packed.length - 1] = `${last}${separator}${piece}`;
    } else {
      packed.push(piece);
    }
  }
  return packed;
}

/** A cut point that cannot split a surrogate pair in half. */
function boundaryOffset(text: string, offset: number): number {
  const code = text.charCodeAt(offset);
  return code >= 0xdc00 && code <= 0xdfff ? offset - 1 : offset;
}

/**
 * Last resort for a piece with no legal break point: dense CJK with no
 * punctuation, a base64 blob, a long URL. Prefer the last whole word, then fall
 * back to the ceiling itself.
 *
 * Passing such a piece through whole is what used to push a child past the
 * embedding window, and a server that truncates silently turns the lost tail into
 * a retrieval miss that looks like the document not saying it.
 */
function forceFit(text: string, ceiling: number): string[] {
  const pieces: string[] = [];
  let start = 0;

  while (text.length - start > ceiling) {
    const limit = start + ceiling;
    const wordEnd = text.lastIndexOf(' ', limit - 1);
    const cut = wordEnd > start + Math.floor(ceiling / 2) ? wordEnd : boundaryOffset(text, limit);
    pieces.push(text.slice(start, cut));
    start = cut;
    while (text[start] === ' ') start++;
  }

  if (start < text.length) pieces.push(text.slice(start));
  return pieces.filter((piece) => piece.length > 0);
}

/** Where a reader would accept a break: after whitespace, or after a clause end. */
function isBreakPosition(text: string, offset: number): boolean {
  if (/\s/.test(text[offset] ?? '')) return true;
  return SENTENCE_TERMINATORS.has(text[offset - 1] ?? '');
}

/**
 * Split one child into two, for the embedder's oversize recovery.
 *
 * The cut goes nearest the middle: within `reach` of it, the first position that
 * is a break; failing that, the middle itself on a code-point boundary. Returns
 * null when the text is too short for another half to be worth embedding, which is
 * what stops the recovery loop from bisecting a child down to nothing.
 */
export function splitChildText(text: string): [string, string] | null {
  if (text.length < EMBED_MIN_SPLIT_CHARS) return null;

  const middle = Math.floor(text.length / 2);
  const cut = findSplitOffset(text, middle, Math.floor(text.length / 3));
  const left = text.slice(0, cut).trim();
  const right = text.slice(cut).trim();
  if (left.length === 0 || right.length === 0) return null;
  return [left, right];
}

function findSplitOffset(text: string, middle: number, reach: number): number {
  for (let radius = 0; radius <= reach; radius++) {
    for (const candidate of [middle - radius, middle + radius]) {
      if (candidate > 0 && candidate < text.length && isBreakPosition(text, candidate)) {
        return boundaryOffset(text, candidate);
      }
    }
  }
  return boundaryOffset(text, middle);
}

/** The units a block becomes when cut to a ceiling. */
function piecesFor(block: TextBlock, ceiling: number): string[] {
  if (block.text.length <= ceiling) return [block.text];
  const pieces =
    block.kind === 'code' ? splitCodeLines(block.text, ceiling) : packPieces(splitSentences(block.text), ceiling);
  return pieces.flatMap((piece) => forceFit(piece, ceiling));
}

/**
 * The child-sized units one block becomes.
 *
 * A piece can be denser than the block it was cut from — a Chinese paragraph whose
 * inline `std::map` references cost more per character than its own average — and
 * then the block's ceiling no longer means "fits the embedder". Re-cut those by
 * their own density, which is what makes "no child costs more than the budget"
 * hold for the document rather than for its average.
 */
function blockPieces(block: TextBlock, options: ChunkOptions): string[] {
  const ceiling = childCeiling(block.text, options);
  return piecesFor(block, ceiling).flatMap((piece) => {
    const own = embedCharCeiling(piece);
    return piece.length <= own ? [piece] : piecesFor({ ...block, text: piece }, Math.min(ceiling, own));
  });
}

/**
 * Cut a block that no parent can hold in one piece.
 *
 * A parent's ceiling is only a ceiling between blocks unless the oversized block
 * itself is split, and once CJK parents are sized in tokens rather than face-value
 * characters, a single Chinese paragraph is routinely longer than one parent may
 * carry. The cut follows the same sentence rules, so an over-long block becomes
 * several whole-section parents instead of one that eats the context window.
 */
function explodeForParents(blocks: TextBlock[], options: ChunkOptions): TextBlock[] {
  const exploded: TextBlock[] = [];

  for (const block of blocks) {
    const ceiling = parentCeiling(block.text, options);
    // A heading is the section path, not a passage; it is never a parent on its own.
    if (block.kind === 'heading' || block.text.length <= ceiling) {
      exploded.push(block);
      continue;
    }
    piecesFor(block, ceiling).forEach((piece, part) => {
      exploded.push({ ...block, blockId: `${block.blockId}::p${part}`, text: piece.trim() });
    });
  }

  return exploded;
}

/** Consecutive blocks that belong to one reading unit. */
interface ParentDraft {
  page: number;
  sectionPath: string;
  blocks: TextBlock[];
  /** Kept alongside the blocks so the script share is available while grouping. */
  text: string;
}

/**
 * Group the document's blocks into parents: same page, same section, cut at the
 * parent ceiling. Parents never cross a page so every citation stays exact, and a
 * section that spans pages becomes two parents rather than one misleading quote.
 */
function draftParents(blocks: TextBlock[], options: ChunkOptions): ParentDraft[] {
  const drafts: ParentDraft[] = [];
  let current: ParentDraft | null = null;

  for (const block of blocks) {
    const continues =
      current !== null && current.page === block.page && current.sectionPath === block.sectionPath &&
      // A new heading starts a new reading unit even inside the same section path.
      block.kind !== 'heading';

    if (current !== null && continues && current.text.length + 2 + block.text.length <= parentCeiling(current.text, options)) {
      current.blocks.push(block);
      current.text = `${current.text}\n\n${block.text}`;
      continue;
    }

    if (current) drafts.push(current);
    current = { page: block.page, sectionPath: block.sectionPath, blocks: [block], text: block.text };
  }

  if (current) drafts.push(current);

  // A parent shorter than the reading minimum is a fragment; join it back to its
  // neighbour when they share a section, which is the common trailing-paragraph case.
  const merged: ParentDraft[] = [];
  for (const draft of drafts) {
    const previous = merged[merged.length - 1];
    const joined = previous ? `${previous.text}\n\n${draft.text}` : draft.text;
    if (
      previous &&
      draft.text.length < parentFloor(draft.text, options) &&
      previous.page === draft.page &&
      previous.sectionPath === draft.sectionPath &&
      joined.length <= parentCeiling(joined, options)
    ) {
      previous.blocks.push(...draft.blocks);
      previous.text = joined;
      continue;
    }
    merged.push(draft);
  }

  return merged;
}

/**
 * Chunk a document into embedded children plus the parents they expand into.
 *
 * A child never mixes block kinds, so a code child's vector stays comparable to
 * other code, and a parent is cut only at a sentence or line boundary — never
 * mid-clause — whether that boundary is a block edge or one the block needed
 * split to fit what a model can read.
 */
export function planDocument(docId: string, pages: PdfPage[], options: ChunkOptions = DEFAULT_CHUNK_OPTIONS): DocumentPlan {
  const blocks = explodeForParents(buildBlocks(pages), options);
  const drafts = draftParents(blocks, options);

  const parents: ParentBlock[] = [];
  const children: DocumentPlan['children'] = [];
  const perPage = new Map<number, number>();

  drafts.forEach((draft, draftIndex) => {
    const parentId = makeParentId(docId, draft.page, draftIndex);
    parents.push({
      parentId,
      docId,
      page: draft.page,
      sectionPath: draft.sectionPath,
      text: draft.text,
    });

    for (const block of draft.blocks) {
      const pieces = blockPieces(block, options);
      for (const piece of pieces) {
        const text = piece.trim();
        if (text.length === 0) continue;
        // Short fragments of a larger block add distractors. A block that is only
        // that short is a real answer ("Rule of five"), so it survives on its own.
        if (text.length < options.childMinChars && pieces.length > 1) continue;

        const index = perPage.get(draft.page) ?? 0;
        if (index >= options.maxChunksPerPage) {
          if (index === options.maxChunksPerPage) {
            logger.warn(
              `[chunker] Page ${draft.page} exceeded ${options.maxChunksPerPage} children; the rest of this page was dropped. It is probably tabular data.`
            );
          }
          perPage.set(draft.page, index + 1);
          continue;
        }

        children.push({
          chunkId: makeChunkId(docId, draft.page, index),
          docId,
          page: draft.page,
          pageMarker: pageMarker(draft.page),
          text,
          index,
          parentId,
          sectionPath: block.sectionPath,
          kind: block.kind,
        });
        perPage.set(draft.page, index + 1);
      }
    }
  });

  return { children, parents };
}
