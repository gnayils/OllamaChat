/**
 * PDF Text Assembly
 *
 * Turns a pdf.js `getTextContent()` item list into the page text every
 * downstream stage sees. Split out from `pdfProcessor` because it is pure: the
 * evaluation harness reads PDFs with the legacy pdf.js build and must produce
 * byte-identical text to the extension, or its numbers mean nothing.
 */

/**
 * pdfjs text items. Declared locally rather than importing pdfjs types because
 * the item union also includes marked-content entries that carry no text.
 */
export interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
}

import { isCjkChar } from './cjk';

/**
 * Whether a space is owed between two pdf.js items.
 *
 * Justified CJK typesetting pads its items with spaces that were never in the
 * text, and pdf.js emits one item per font run — so a Chinese page came out as
 * `现代   C++   教程`, and those gaps are what made every prose line look like a
 * table row and every numbered list item look like a heading. A space belongs
 * between two Latin word runs and nowhere else.
 */
function needsSeparator(left: string, right: string): boolean {
  const before = left[left.length - 1];
  const after = right[0];
  if (before === undefined || after === undefined) return false;
  if (/\s/.test(before) || /\s/.test(after)) return false;
  return !isCjkChar(before) && !isCjkChar(after);
}

/**
 * hasEOL preserves line structure. Joining items with ' ' flattens a page into
 * one run-on line, which leaves the chunker no boundaries to split on.
 */
export function joinTextItems(items: readonly PdfTextItemLike[]): string {
  let text = '';

  for (const item of items) {
    const str = item.str ?? '';
    if (str.length === 0) {
      if (item.hasEOL) text += '\n';
      continue;
    }
    if (text.length > 0 && needsSeparator(text, str)) text += ' ';
    text += str;
    if (item.hasEOL) text += '\n';
  }

  // Runs of two or more spaces are the only table gutter `blocks.ts` can see, so
  // they are preserved even though a justified CJK page no longer produces any.
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
