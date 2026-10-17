/**
 * Block Model
 *
 * Splits a page's extracted text into typed blocks before anything is cut into
 * chunks. Character-count splitting cannot see that a line is a heading, a line
 * of code or the running head repeated on every page, and each of those needs
 * different handling: headings build the section path, code must never share a
 * chunk with prose, and furniture should not be indexed at all.
 *
 * Pure: input is the text pdf.js already produced. It deliberately does not use
 * coordinates — pdf.js hands back a reconstructed line per `hasEOL` group, and
 * that is enough for the classifications below. Multi-column pages remain a
 * known hazard (see docs/rag-retrieval-strategy.md, scenario 11).
 */

import {
  BLOCK_HEADING_MAX_CHARS,
  BLOCK_TABLE_MIN_CELLS,
  BLOCK_TABLE_MIN_ROWS,
  FURNITURE_MIN_PAGES,
  FURNITURE_MIN_PAGE_SHARE,
} from '../../constants/rag';
import type { BlockKind, PdfPage, TextBlock } from '../../types';

/** Numbered heading: "2.1 Constant Expressions", "Chapter 3.", "5.1.2 Things". */
const NUMBERED_HEADING = /^\d+(?:[.\uFF0E]\d+)*[.)\s]\s*\S/;
/** Title-case heading with no sentence punctuation at the end. */
const BARE_HEADING = /^[A-Z][A-Za-z+&#][^\n]{0,60}$/;
const SENTENCE_END = /[.!?:;\u3002\uFF01\uFF1F\u3002\uFF1B]$/;

/**
 * Clause punctuation anywhere inside a line means the line is prose that the
 * typesetter broke, not a title — whatever its last character is. Checking only
 * the end let a wrapped Chinese sentence ("…社区一致推进的方向，也指出了…") pose as a
 * heading, and every heading it invented went on the section stack.
 */
const CLAUSE_PUNCTUATION = /[\uFF0C,\u3001\uFF1B;\uFF1A:\uFF01!\uFF1F?\u3002]/;

/**
 * "1. 本书假定读者已经…" is a numbered list item. A real section number is either
 * dotted ("1.1 被弃用的特性") or bare ("3 容器"), so a lone integer followed by
 * "." or ")" plus a space is the marker of enumeration, not of structure.
 */
const LIST_ITEM = /^\d+[.)\uFF0E\uFF09]\s/;

/**
 * A dot leader is navigation — the table of contents and the index are the only
 * things that set one. Its entry text repeats a heading the body already has, and
 * the leaders themselves made a TOC page read as one 2,700-character paragraph.
 */
const DOT_LEADER = /(?:[.\uFF0E]\s){4,}|[.\uFF0E]{6,}/;

/**
 * Chapter and part tags, for spotting a running head. Twoside headers print
 * "<current section> <chapter tag and title>" on every page of a chapter, so the
 * tag arriving mid-line is what identifies the line as furniture; a genuine
 * chapter title has the tag at the start and only appears once.
 */
const CHAPTER_TAG = /第\s*\d+\s*[章节節回卷部]|Chapter\s+\d+|Part\s+\d+/i;

/**
 * Markers that mean "this line is source code". One alone is not enough: a
 * sentence that mentions `std::move` is prose, so classification needs the
 * corroborating second marker.
 */
const CODE_MARKERS: RegExp[] = [
  /^#\s*[a-z_]/, // preprocessor
  /::/,
  /[{}]/,
  /->/,
  /&&|\|\|/,
  /[=!]==?|\B\+=|-=|\*=|\^=/,
  /[;]\s*$/,
  /^\s*(?:return|const|let|var|func|def|class|struct|template|for|while|if|else)\b/,
  /<\w+>/,
];

function codeMarkers(line: string): number {
  return CODE_MARKERS.reduce((count, marker) => (marker.test(line) ? count + 1 : count), 0);
}

/** Two or more spaces separate table cells in text pdf.js emits for grids. */
function isTableRow(line: string): boolean {
  const cells = line.trim().split(/\s{2,}/);
  return cells.length >= BLOCK_TABLE_MIN_CELLS && cells.every((cell) => cell.length > 0 && cell.length <= 40);
}

function isHeadingLine(line: string): boolean {
  if (line.length === 0 || line.length > BLOCK_HEADING_MAX_CHARS) return false;
  if (SENTENCE_END.test(line)) return false;
  if (CLAUSE_PUNCTUATION.test(line)) return false;
  if (LIST_ITEM.test(line)) return false;
  if (isRunningHead(line)) return false;
  if (NUMBERED_HEADING.test(line)) return true;
  return BARE_HEADING.test(line) && codeMarkers(line) === 0;
}

/** A line that reads as furniture because of what it contains, not how often. */
function isRunningHead(line: string): boolean {
  if (line.length > BLOCK_HEADING_MAX_CHARS) return false;
  const tag = CHAPTER_TAG.exec(line);
  return tag !== null && tag.index > 0;
}

function isCodeLine(line: string): boolean {
  return codeMarkers(line) >= 2;
}

/**
 * Furniture key: digits folded to `#` so "Page 12" and "Page 13" are the same
 * string, since a folio varies by page while the running head around it does not.
 */
function furnitureKey(line: string): string {
  return line.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

function splitRuns(page: PdfPage, furniture: Set<string>): string[] {
  const lines: string[] = [];

  for (const raw of page.text.split('\n')) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (DOT_LEADER.test(line)) continue;
    if (furniture.has(furnitureKey(line))) continue;
    lines.push(line);
  }

  return lines;
}

/**
 * The furniture of a whole document: short lines repeated at the top or bottom
 * of most pages, plus the running heads that only a page position gives away.
 * Frequency catches a repeated line; it cannot catch a twoside header whose
 * left half changes with every section, so that half is caught by structure.
 */
function findFurniture(pages: PdfPage[]): Set<string> {
  if (pages.length < 3) return new Set();

  const counts = new Map<string, number>();
  const structural = new Set<string>();
  const bump = (line: string, atEdge: boolean): void => {
    if (atEdge && isRunningHead(line)) structural.add(furnitureKey(line));
    // Tested before the digits are folded away: a bare folio is furniture even
    // though it has no word in it, and "#*" is not recognizably one afterwards.
    if (/[\p{L}\p{N}]/u.test(line) === false) return;
    const key = furnitureKey(line);
    if (key.length === 0 || key.length > BLOCK_HEADING_MAX_CHARS) return;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };

  for (const page of pages) {
    const lines = page.text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
    if (lines.length === 0) continue;
    bump(lines[0], true);
    bump(lines[lines.length - 1], true);
  }

  const threshold = Math.max(FURNITURE_MIN_PAGES, Math.ceil(pages.length * FURNITURE_MIN_PAGE_SHARE));
  const furniture = new Set(structural);
  for (const [key, count] of counts) {
    if (count >= threshold) furniture.add(key);
  }
  return furniture;
}

/**
 * Whether anything could match this block. A stray brace, a rule line or an
 * extraction artifact has no word in it, so indexing one spends an embedding
 * request on a guaranteed distractor.
 */
function isIndexable(text: string): boolean {
  return /[\p{L}\p{N}]{2,}/u.test(text);
}

/** Heading depth from its number: "1" is 1, "2.1" is 2, "2.1.3" is 3. */
function headingLevel(heading: string): number {
  const match = heading.match(/^(\d+(?:[.\uFF0E]\d+)*)/);
  if (!match) return 1;
  return match[1].split(/[.\uFF0E]/).length;
}

/**
 * Join wrapped lines of one paragraph.
 *
 * Latin lines were broken by the typesetter mid-word or mid-sentence, so they
 * rejoin with a space and a trailing hyphen is undone. CJK has no spaces at all:
 * joining with one would inject breaks that were never in the text.
 */
function joinParagraphLines(lines: string[], isCjk: boolean): string {
  let text = '';
  for (const line of lines) {
    if (text.length === 0) {
      text = line;
      continue;
    }
    if (!isCjk && text.endsWith('-') && /[\w-]$/.test(line)) {
      text = `${text.slice(0, -1)}${line}`;
      continue;
    }
    text = isCjk ? `${text}${line}` : `${text} ${line}`;
  }
  return text;
}

function cjkHeavy(page: PdfPage): boolean {
  return page.census.cjk + page.census.kana > page.census.latin;
}

/**
 * Turn every page into typed blocks, carrying the section path each block sits
 * under. Blocks are document-scoped because furniture is only visible across
 * pages.
 */
export function buildBlocks(pages: PdfPage[]): TextBlock[] {
  const furniture = findFurniture(pages);
  const blocks: TextBlock[] = [];
  const stack: string[] = [];
  let blockIndex = 0;

  for (const page of pages) {
    const lines = splitRuns(page, furniture);
    const isCjk = cjkHeavy(page);

    let run: string[] = [];
    let runKind: BlockKind | null = null;
    const flush = (): void => {
      if (run.length === 0 || runKind === null) return;
      // One padded line is not a grid. A table needs consecutive rows before its
      // gutters mean columns, which is what stopped a justified sentence reading
      // as a row of cells.
      const kind: BlockKind = runKind === 'table' && run.length < BLOCK_TABLE_MIN_ROWS ? 'paragraph' : runKind;
      const text = kind === 'code' ? run.join('\n') : joinParagraphLines(run, isCjk);
      if (isIndexable(text)) {
        blocks.push({
          blockId: `${page.page}::b${blockIndex++}`,
          page: page.page,
          kind,
          text: text.trim(),
          sectionPath: stack.join(' > '),
        });
      }
      run = [];
    };

    const start = (kind: BlockKind): void => {
      if (runKind !== kind) {
        flush();
        runKind = kind;
      }
    };

    for (const line of lines) {
      if (isHeadingLine(line)) {
        flush();
        runKind = null;
        // Truncate to the parent depth, then append: a jump from level 1 to
        // level 3 must not leave a hole in the path that renders as " > > ".
        stack.length = Math.min(stack.length, headingLevel(line) - 1);
        stack.push(line);
        blocks.push({
          blockId: `${page.page}::b${blockIndex++}`,
          page: page.page,
          kind: 'heading',
          text: line,
          sectionPath: stack.join(' > '),
        });
        continue;
      }

      const kind: BlockKind = isCodeLine(line) ? 'code' : isTableRow(line) ? 'table' : 'paragraph';
      start(kind);
      run.push(line);
    }

    flush();
  }

  return blocks;
}
