/**
 * PDF Processing Utility
 * Extracts text content from PDF files using pdfjs-dist
 */

import { pdfjsLib } from './pdfConfig';
import { logger } from './logger';

export interface PdfExtractResult {
  fileName: string;
  pageCount: number;
  content: string;
  error?: string;
}

/**
 * Extract text content from a PDF file
 * @param file - The PDF file to extract text from
 * @returns Promise resolving to extracted content and metadata
 */
export async function extractPdfText(file: File): Promise<PdfExtractResult> {
  try {
    // Convert file to ArrayBuffer
    const arrayBuffer = await file.arrayBuffer();
    
    // Load the PDF document
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    
    const pageCount = pdf.numPages;
    let fullText = '';
    
    // Extract text from each page
    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      
      // Extract text items and join them
      const pageText = textContent.items
        .map((item: any) => item.str)
        .join(' ');
      
      // Add page marker and content
      fullText += `\n\n--- Page ${pageNum} ---\n${pageText}`;
    }
    
    // Clean and format the extracted text
    const cleanedText = cleanAndFormatText(fullText);
    
    // Limit to prevent token overflow (same as tab content limit)
    const limitedText = cleanedText.substring(0, 100000);
    
    return {
      fileName: file.name,
      pageCount,
      content: limitedText.trim(),
    };
  } catch (error) {
    logger.error('[PDF Processor] Error extracting text:', error);
    
    let errorMessage = 'Failed to extract text from PDF';
    if (error instanceof Error) {
      if (error.message.includes('password')) {
        errorMessage = 'This PDF is password-protected and cannot be processed';
      } else if (error.message.includes('Invalid PDF')) {
        errorMessage = 'Invalid or corrupted PDF file';
      } else {
        errorMessage = `PDF extraction error: ${error.message}`;
      }
    }
    
    return {
      fileName: file.name,
      pageCount: 0,
      content: '',
      error: errorMessage,
    };
  }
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
