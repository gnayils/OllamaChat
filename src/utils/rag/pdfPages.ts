/**
 * PDF Page Walk (pure)
 *
 * The loop that turns a loaded pdf.js document into pages, a script census and
 * a glyph-loss report. It takes the document and pdf.js's operator map rather
 * than importing pdfjs: the extension loads the library's worker build while
 * the evaluation harness loads the legacy Node build, and both must run this
 * same loop or the harness's numbers stop describing the extension.
 */

import { addCensus, censusText, emptyCensus } from './scriptCensus';
import { joinTextItems } from './pdfText';
import type { PdfTextItemLike } from './pdfText';
import {
  SHOW_OP_NAMES,
  accumulateGlyphLoss,
  emptyAccumulator,
  finalizeGlyphLoss,
} from './glyphLoss';
import type { PdfPage, PdfPageExtractResult } from '../../types';

/** The parts of a pdf.js page the page walk reads. */
export interface PdfPageLike {
  getTextContent(): Promise<{ items: unknown[] }>;
  getOperatorList(): Promise<{ fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }>;
  /** Frees the page's font and operator buffers; absent on older builds. */
  cleanup?: () => void;
}

/** The parts of a pdf.js document the page walk reads. */
export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

/**
 * Extract a document page by page, keeping the full text of every page.
 *
 * Deliberately NOT truncated: the ceiling applied when flattening for the
 * prompt would silently drop most of a large document, which is the failure RAG
 * exists to fix. Page numbers are carried per page so chunks can cite them
 * exactly, and each page reports the writing systems it actually yielded so a
 * document that lost its Chinese can be identified before a question is asked
 * of it.
 */
export async function readPdfPages(
  pdf: PdfDocumentLike,
  fileName: string,
  pdfOps: Record<string, number>
): Promise<PdfPageExtractResult> {
  const showOps = new Set<number>(
    SHOW_OP_NAMES.map((name) => pdfOps[name]).filter((code) => typeof code === 'number')
  );

  const pageCount = pdf.numPages;
  const pages: PdfPage[] = [];
  const census = emptyCensus();
  const loss = emptyAccumulator();
  let totalChars = 0;
  let emptyPageCount = 0;

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    const text = joinTextItems(textContent.items as readonly PdfTextItemLike[]);

    if (showOps.size > 0) {
      try {
        accumulateGlyphLoss(await page.getOperatorList(), showOps, loss);
      } catch {
        // The probe must never cost us a document we can otherwise read.
      }
    }

    // Frees the per-page font and operator buffers; this page is never revisited.
    page.cleanup?.();

    if (text.length === 0) {
      emptyPageCount++;
      continue;
    }

    const pageCensus = censusText(text);
    addCensus(census, pageCensus);
    totalChars += text.length;
    pages.push({ page: pageNum, text, census: pageCensus });
  }

  return {
    fileName,
    pageCount,
    pages,
    totalChars,
    emptyPageCount,
    census,
    glyphLoss: finalizeGlyphLoss(loss),
  };
}
