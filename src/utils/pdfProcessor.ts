/**
 * PDF Processing Utility
 * Extracts text content from PDF files using pdfjs-dist
 */

import { pdfCMapUrl, pdfjsLib } from './pdfConfig';
import { logger } from './logger';
import { STUFFING_CHAR_LIMIT } from '../constants/rag';
import { addCensus, censusText, emptyCensus } from './rag/scriptCensus';
import { joinTextItems } from './rag/pdfText';
import type { PdfTextItemLike } from './rag/pdfText';
import {
  SHOW_OP_NAMES,
  accumulateGlyphLoss,
  emptyAccumulator,
  finalizeGlyphLoss,
} from './rag/glyphLoss';
import type { PdfPage, PdfPageExtractResult } from '../types';

function describeExtractionError(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.includes('password')) {
      return 'This PDF is password-protected and cannot be processed';
    }
    if (error.message.includes('Invalid PDF')) {
      return 'Invalid or corrupted PDF file';
    }
    return `PDF extraction error: ${error.message}`;
  }
  return 'Failed to extract text from PDF';
}

/**
 * Extract a PDF page by page, keeping the full text of every page.
 *
 * Deliberately NOT truncated: the STUFFING_CHAR_LIMIT ceiling applied when
 * flattening for the prompt would silently drop most of a large document, which
 * is the failure RAG exists to fix. Page numbers are carried per page so chunks
 * can cite them exactly, and each page reports the writing systems it actually
 * yielded so a document that lost its Chinese can be identified before a
 * question is asked of it.
 */
export async function extractPdfPages(file: File): Promise<PdfPageExtractResult> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({
      data: arrayBuffer,
      cMapUrl: pdfCMapUrl,
      cMapPacked: true,
    }).promise;

    const showOps = new Set<number>(
      SHOW_OP_NAMES.map((name) => (pdfjsLib.OPS as Record<string, number>)[name]).filter(
        (code) => typeof code === 'number'
      )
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
      fileName: file.name,
      pageCount,
      pages,
      totalChars,
      emptyPageCount,
      census,
      glyphLoss: finalizeGlyphLoss(loss),
    };
  } catch (error) {
    logger.error('[PDF Processor] Error extracting pages:', error);

    return {
      fileName: file.name,
      pageCount: 0,
      pages: [],
      totalChars: 0,
      emptyPageCount: 0,
      census: emptyCensus(),
      glyphLoss: finalizeGlyphLoss(emptyAccumulator()),
      error: describeExtractionError(error),
    };
  }
}

/**
 * Flatten extracted pages into one string for full-context stuffing.
 * Applies the historical 100k ceiling so small documents behave exactly as before.
 */
export function formatPagesForContext(pages: PdfPage[]): string {
  const fullText = pages
    .map((page) => `\n\n--- Page ${page.page} ---\n${page.text}`)
    .join('');

  return cleanAndFormatText(fullText).substring(0, STUFFING_CHAR_LIMIT).trim();
}

/**
 * Clean and format extracted text for LLM consumption
 * @param text - Raw extracted text
 * @returns Cleaned and formatted text
 */
function cleanAndFormatText(text: string): string {
  // Remove excessive whitespace and normalize line breaks
  let cleaned = text
    .replace(/\r\n/g, '\n')           // Normalize line endings
    .replace(/\n{3,}/g, '\n\n')       // Replace 3+ newlines with 2
    .replace(/[ \t]+/g, ' ')          // Replace multiple spaces/tabs with single space
    .trim();
  
  // Remove lines that are only whitespace
  cleaned = cleaned
    .split('\n')
    .filter(line => line.trim().length > 0)
    .join('\n');
  
  return cleaned;
}

/**
 * Check if a file is a valid PDF by checking its magic number
 * @param file - File to check
 * @returns True if the file appears to be a PDF
 */
export function isValidPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}
