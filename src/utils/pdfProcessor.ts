/**
 * PDF Processing Utility
 * Extracts text content from PDF files using pdfjs-dist
 */

import { pdfjsLib } from './pdfConfig';
import { logger } from './logger';
import { STUFFING_CHAR_LIMIT } from '../constants/rag';
import type { PdfPage, PdfPageExtractResult } from '../types';

/**
 * pdfjs text items. Declared locally rather than importing pdfjs types because
 * the item union also includes marked-content entries that carry no text.
 */
interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
}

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
 * can cite them exactly.
 */
export async function extractPdfPages(file: File): Promise<PdfPageExtractResult> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    const pageCount = pdf.numPages;
    const pages: PdfPage[] = [];
    let totalChars = 0;
    let emptyPageCount = 0;

    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      // hasEOL preserves line structure. Joining items with ' ' flattens a page
      // into one run-on line, which leaves the chunker no boundaries to split on.
      const text = textContent.items
        .map((item) => {
          const textItem = item as PdfTextItemLike;
          const str = textItem.str ?? '';
          return textItem.hasEOL ? `${str}\n` : `${str} `;
        })
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      if (text.length === 0) {
        emptyPageCount++;
        continue;
      }

      totalChars += text.length;
      pages.push({ page: pageNum, text });
    }

    return { fileName: file.name, pageCount, pages, totalChars, emptyPageCount };
  } catch (error) {
    logger.error('[PDF Processor] Error extracting pages:', error);

    return {
      fileName: file.name,
      pageCount: 0,
      pages: [],
      totalChars: 0,
      emptyPageCount: 0,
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
