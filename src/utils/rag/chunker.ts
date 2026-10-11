/**
 * Text Chunker
 *
 * Pure: no React, no chrome APIs, no I/O. Splitting quality decides retrieval
 * quality, so every rule here is deterministic and independently checkable.
 */

import {
  CHUNK_MAX_CHARS,
  CHUNK_MAX_TOKENS,
  CHUNK_OVERLAP_CHARS,
  RAG_MAX_CHUNKS_PER_PAGE,
} from '../../constants/rag';
import { logger } from '../logger';
import type { ChunkOptions, PdfPage, TextChunk } from '../../types';

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = {
  maxChars: CHUNK_MAX_CHARS,
  overlapChars: CHUNK_OVERLAP_CHARS,
  maxChunksPerPage: RAG_MAX_CHUNKS_PER_PAGE,
};

const SENTENCE_TERMINATORS = new Set(['.', '!', '?', '。', '！', '？', '；', ';']);
const CLAUSE_TERMINATORS = new Set([',', ':', '，', '：', '、']);
const WHITESPACE = new Set([' ', '\n', '\t', '\r']);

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

export function pageMarker(page: number): string {
  return `--- Page ${page} ---`;
}

function isCjkCodePoint(code: number): boolean {
  return (
    (code >= 0x3040 && code <= 0x30ff) || // Hiragana, Katakana
    (code >= 0x4e00 && code <= 0x9fff) || // CJK Unified Ideographs
    (code >= 0xac00 && code <= 0xd7af)    // Hangul Syllables
  );
}

/**
 * Rough token count. CJK gets its own ratio because one character there carries
 * roughly the weight of a whole Latin word.
 */
export function estimateTokens(text: string): number {
  let cjkCount = 0;
  for (const character of text) {
    if (isCjkCodePoint(character.codePointAt(0) ?? 0)) {
      cjkCount++;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.ceil(cjkCount / 1.5 + otherCount / 4);
}

/** Last index where a sentence terminator is followed by whitespace. */
function lastSentenceBreak(window: string): number {
  for (let i = window.length - 1; i > 0; i--) {
    if (WHITESPACE.has(window[i]) && SENTENCE_TERMINATORS.has(window[i - 1])) {
      return i;
    }
  }
  return -1;
}

/** Last clause punctuation, returned as the offset just past it. */
function lastClauseBreak(window: string): number {
  for (let i = window.length - 1; i >= 0; i--) {
    if (CLAUSE_TERMINATORS.has(window[i])) {
      return i + 1;
    }
  }
  return -1;
}

/**
 * Best break offset within a window, first tier that fits.
 * Always returns a value in (0, window.length] so the caller makes progress.
 */
function findBreakOffset(window: string): number {
  const newline = window.lastIndexOf('\n');
  if (newline > 0) {
    return newline + 1;
  }

  const sentence = lastSentenceBreak(window);
  if (sentence > 0) {
    return sentence;
  }

  const clause = lastClauseBreak(window);
  if (clause > 0) {
    return clause;
  }

  const space = window.lastIndexOf(' ');
  if (space > 0) {
    return space + 1;
  }

  // No break at all (a long URL, a base64 blob, unpunctuated CJK): hard cut.
  return window.length;
}

/**
 * Shrink the window until it fits the embedding model's token budget.
 * Without this a dense CJK page silently loses its tail to `truncate: true`.
 */
function applyTokenBudget(text: string, start: number, end: number, maxTokens: number): number {
  let limit = end;
  let attempts = 0;

  while (limit > start + 1 && attempts < 8) {
    if (estimateTokens(text.slice(start, limit)) <= maxTokens) {
      break;
    }
    limit = start + Math.max(1, Math.floor((limit - start) / 2));
    attempts++;
  }

  return limit;
}

/**
 * Start of the next chunk: back off from the current end by the overlap, then
 * snap forward to a word boundary so the next chunk does not begin mid-word.
 * Returns `end` (no overlap) when there is no room, which also guarantees the
 * walk always advances.
 */
function computeNextStart(text: string, start: number, end: number, overlapChars: number): number {
  if (overlapChars <= 0) {
    return end;
  }

  const candidate = end - overlapChars;
  if (candidate <= start) {
    return end;
  }

  for (let i = candidate; i < end; i++) {
    if (!WHITESPACE.has(text[i])) {
      continue;
    }
    let boundary = i;
    while (boundary < end && WHITESPACE.has(text[boundary])) {
      boundary++;
    }
    return boundary < end ? boundary : end;
  }

  return end;
}

/**
 * Chunk a single page. Chunks never cross a page boundary, so every chunk can
 * cite its page exactly.
 */
export function chunkPage(
  docId: string,
  page: PdfPage,
  options: ChunkOptions = DEFAULT_CHUNK_OPTIONS
): TextChunk[] {
  const { text } = page;
  const { maxChars, overlapChars, maxChunksPerPage } = options;
  const chunks: TextChunk[] = [];

  let start = 0;
  let index = 0;

  while (start < text.length) {
    const hardEnd = Math.min(start + maxChars, text.length);
    const window = text.slice(start, hardEnd);
    const breakOffset = findBreakOffset(window);
    const end = applyTokenBudget(text, start, start + breakOffset, CHUNK_MAX_TOKENS);

    const chunkText = text.slice(start, end).trim();
    if (chunkText.length > 0) {
      if (chunks.length >= maxChunksPerPage) {
        logger.warn(
          `[chunker] Page ${page.page} exceeded ${maxChunksPerPage} chunks; remaining text on this page was dropped. It is probably tabular data.`
        );
        break;
      }

      chunks.push({
        chunkId: makeChunkId(docId, page.page, index),
        docId,
        page: page.page,
        pageMarker: pageMarker(page.page),
        text: chunkText,
        index,
      });
      index++;
    }

    if (end >= text.length) {
      break;
    }

    const next = computeNextStart(text, start, end, overlapChars);
    start = next > start ? next : end;
  }

  return chunks;
}

/**
 * Chunk an entire extracted document, page by page.
 */
export function chunkPages(
  docId: string,
  pages: PdfPage[],
  options: ChunkOptions = DEFAULT_CHUNK_OPTIONS
): TextChunk[] {
  const chunks: TextChunk[] = [];
  for (const page of pages) {
    chunks.push(...chunkPage(docId, page, options));
  }
  return chunks;
}
