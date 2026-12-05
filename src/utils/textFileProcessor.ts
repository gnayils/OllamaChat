/**
 * Text File Processing Utility
 * Reads and processes text-based files for LLM context injection
 */

import { STUFFING_CHAR_LIMIT } from '../constants/rag';
import { normalizeExtractedText } from './text';
import { logger } from './logger';

// Supported text file extensions
const SUPPORTED_EXTENSIONS = [
  '.txt', '.log', '.sh', '.bash',
  '.xml', '.json', '.yaml', '.yml',
  '.md', '.markdown',
  '.csv',
  '.html', '.htm',
  '.css',
  '.js', '.jsx', '.ts', '.tsx',
  '.py',
  '.java',
  '.c', '.cpp', '.h', '.hpp',
  '.rb',
  '.go',
  '.rs',
  '.swift',
  '.kt', '.scala'
];

// Common text MIME types
const TEXT_MIME_TYPES = [
  'text/plain',
  'text/html',
  'text/css',
  'text/javascript',
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'text/x-python',
  'text/x-java',
  'text/x-c',
  'text/x-c++',
  'text/x-shellscript',
  'text/x-ruby',
  'text/x-go',
  'text/x-rust',
  'text/x-swift',
  'text/x-kotlin',
  'text/markdown',
  'text/csv',
  'text/yaml',
  'application/x-yaml',
  'application/x-sh',
  'application/x-shellscript'
];

/**
 * The `accept` attribute for file pickers. Derived from SUPPORTED_EXTENSIONS so
 * the picker and the validator cannot disagree about what is attachable.
 */
export const TEXT_FILE_ACCEPT = `.pdf,application/pdf,${SUPPORTED_EXTENSIONS.join(',')}`;

export interface TextFileExtractResult {
  fileName: string;
  fileSize: number;
  content: string;
  error?: string;
}

/**
 * Extract text content from a text file
 * @param file - The text file to extract content from
 * @returns Promise resolving to extracted content and metadata
 */
export async function extractTextFileContent(file: File): Promise<TextFileExtractResult> {
  try {
    // Validate file type first
    if (!isValidTextFile(file)) {
      return {
        fileName: file.name,
        fileSize: file.size,
        content: '',
        error: 'Unsupported file type. Please upload a text-based file.'
      };
    }

    // Read file as text with UTF-8 encoding
    const text = await file.text();
    
    // Clean and format the extracted text
    const cleanedText = normalizeExtractedText(text);
    
    // Limit to prevent token overflow (same as PDF limit)
    const limitedText = cleanedText.substring(0, STUFFING_CHAR_LIMIT);
    
    return {
      fileName: file.name,
      fileSize: file.size,
      content: limitedText.trim(),
    };
  } catch (error) {
    logger.error('[Text File Processor] Error extracting text:', error);
    
    let errorMessage = 'Failed to read text file';
    if (error instanceof Error) {
      if (error.message.includes('encoding')) {
        errorMessage = 'File encoding is not supported. Please use UTF-8 encoded files.';
      } else if (error.message.includes('binary')) {
        errorMessage = 'This appears to be a binary file. Please upload text-based files only.';
      } else {
        errorMessage = `Text file extraction error: ${error.message}`;
      }
    }
    
    return {
      fileName: file.name,
      fileSize: file.size,
      content: '',
      error: errorMessage,
    };
  }
}

/**
 * Check if a file is a valid text file by checking MIME type and extension
 * @param file - File to check
 * @returns True if the file appears to be a text file
 */
export function isValidTextFile(file: File): boolean {
  if (file.type && TEXT_MIME_TYPES.includes(file.type)) {
    return true;
  }

  return SUPPORTED_EXTENSIONS.includes(getFileExtension(file.name).toLowerCase());
}

/**
 * Get file extension from filename
 * @param fileName - Name of the file
 * @returns File extension including the dot
 */
function getFileExtension(fileName: string): string {
  const lastDotIndex = fileName.lastIndexOf('.');
  if (lastDotIndex === -1) {
    return '';
  }
  return fileName.substring(lastDotIndex);
}
