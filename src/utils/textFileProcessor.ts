/**
 * Text File Processing Utility
 * Reads and processes text-based files for LLM context injection
 */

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
    const cleanedText = cleanAndFormatText(text);
    
    // Limit to prevent token overflow (same as PDF limit)
    const limitedText = cleanedText.substring(0, 100000);
    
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
  // Check MIME type first
  if (file.type && TEXT_MIME_TYPES.some(type => file.type.startsWith(type.split('/')[0]))) {
    return true;
  }
  
  // Fallback to extension check
  const extension = getFileExtension(file.name).toLowerCase();
  return SUPPORTED_EXTENSIONS.includes(extension);
}

/**
 * Get appropriate icon name based on file extension
 * @param fileName - Name of the file
 * @returns Icon identifier for the file type
 */
export function getTextFileType(fileName: string): string {
  const extension = getFileExtension(fileName).toLowerCase();
  
  // Map extensions to file type categories
  const typeMap: Record<string, string> = {
    '.txt': 'text',
    '.log': 'log',
    '.sh': 'script',
    '.bash': 'script',
    '.xml': 'code',
    '.json': 'code',
    '.yaml': 'code',
    '.yml': 'code',
    '.md': 'markdown',
    '.markdown': 'markdown',
    '.csv': 'data',
    '.html': 'code',
    '.htm': 'code',
    '.css': 'code',
    '.js': 'code',
    '.jsx': 'code',
    '.ts': 'code',
    '.tsx': 'code',
    '.py': 'code',
    '.java': 'code',
    '.c': 'code',
    '.cpp': 'code',
    '.h': 'code',
    '.hpp': 'code',
    '.rb': 'code',
    '.go': 'code',
    '.rs': 'code',
    '.swift': 'code',
    '.kt': 'code',
    '.scala': 'code'
  };
  
  return typeMap[extension] || 'text';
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

/**
 * Format file size in human-readable format
 * @param bytes - File size in bytes
 * @returns Formatted size string (e.g., "2.3 KB")
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  
  const units = ['B', 'KB', 'MB', 'GB'];
  const unitIndex = Math.floor(Math.log(bytes) / Math.log(1024));
  const unitValue = bytes / Math.pow(1024, unitIndex);
  
  // Round to 1 decimal place
  const roundedValue = Math.round(unitValue * 10) / 10;
  
  return `${roundedValue} ${units[unitIndex]}`;
}
