/**
 * PDF Processing Utility
 * Extracts text content from PDF files using pdfjs-dist
 */

import { pdfCMapUrl, pdfjsLib } from './pdfConfig';
import { logger } from './logger';
import { STUFFING_CHAR_LIMIT } from '../constants/rag';
import { emptyCensus } from './rag/scriptCensus';
import { readPdfPages } from './rag/pdfPages';
import { normalizeExtractedText } from './text';
import { emptyAccumulator, finalizeGlyphLoss } from './rag/glyphLoss';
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
 * Extract a PDF page by page. The walk itself lives in `rag/pdfPages`, shared
 * with the evaluation harness; this wrapper owns the extension's pdf.js
 * transport and turns a thrown error into a user-facing message.
 */
export async function extractPdfPages(file: File): Promise<PdfPageExtractResult> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({
      data: arrayBuffer,
      cMapUrl: pdfCMapUrl,
      cMapPacked: true,
    }).promise;

    return await readPdfPages(pdf, file.name, pdfjsLib.OPS);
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

  return normalizeExtractedText(fullText).substring(0, STUFFING_CHAR_LIMIT).trim();
}

/**
 * Check if a file is a valid PDF by MIME type or extension.
 * @param file - File to check
 * @returns True if the file appears to be a PDF
 */
export function isValidPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}
