import { sendExtensionMessage } from '../shared/messaging';
import type { TabInfo } from '../shared/messaging';
import type { ChatMessage, ReferencedTab, ReferencedPDF, ReferencedTextFile } from '../types';
import { processTabReferences, hasTabReferences } from '../utils/tabContext';
import { formatFileSize } from '../utils/textFileProcessor';
import { logger } from '../utils/logger';

export interface AttachmentProcessingResult {
  processedContent: string;
  systemMessages: ChatMessage[];
  referencedTabs: ReferencedTab[];
  referencedPdfs: ReferencedPDF[];
  referencedTextFiles: ReferencedTextFile[];
}

/**
 * Process user message attachments (tabs, PDFs, text files) and generate context.
 * Extracted from useChat hook for better separation of concerns.
 */
export async function processUserContext(
  content: string,
  pdfs?: Array<{ name: string; content: string; pageCount: number }>,
  textFiles?: Array<{ name: string; content: string; size: number }>
): Promise<AttachmentProcessingResult> {
  let processedContent = content.trim();
  const systemMessages: ChatMessage[] = [];
  let referencedTabs: ReferencedTab[] = [];
  let referencedPdfs: ReferencedPDF[] = [];
  let referencedTextFiles: ReferencedTextFile[] = [];

  // Process tab references if present
  if (hasTabReferences(content)) {
    logger.log('[contextProcessor] Detected tab references in content');
    try {
      const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({
        type: 'TAB_QUERY'
      });
      const availableTabs = response.tabs || [];
      logger.log('[contextProcessor] Fetched tabs from extension:', availableTabs.length);
      
      // Process tab references
      const result = processTabReferences(content, availableTabs);
      processedContent = result.cleanedContent;
      referencedTabs = result.referencedTabs;
      
      // Fetch actual content for each referenced tab
      logger.log('[contextProcessor] Fetching content for referenced tabs:', referencedTabs.length);
      const contentPromises = referencedTabs.map(async (tab) => {
        try {
          const contentResponse = await sendExtensionMessage<{ content: string; title: string; url: string }>({
            type: 'TAB_CONTENT',
            tabId: tab.id
          });
          return { id: tab.id, title: tab.title, url: tab.url, content: contentResponse.content };
        } catch (error) {
          console.error('[contextProcessor] Failed to fetch content for tab', tab.id, error);
          return { id: tab.id, title: tab.title, url: tab.url, content: '' };
        }
      });
      
      const tabsWithContent = await Promise.all(contentPromises);
      
      // Build system messages with actual content
      const tabSystemMessages = tabsWithContent.map(tab => ({
        role: 'system' as const,
        content: `The user has attached this browser tab:\n\n[Referenced Tab]\nTitle: ${tab.title}\nURL: ${tab.url}\nPage Content:\n${tab.content || '(Content could not be extracted)'}\n\nPlease use this page content to answer the user's questions.`
      }));
      
      systemMessages.push(...tabSystemMessages);
      
      logger.log('[contextProcessor] Processed tab result:', {
        cleanedContent: result.cleanedContent,
        systemMessagesCount: tabSystemMessages.length,
        referencedTabsCount: referencedTabs.length
      });
    } catch (error) {
      console.error('[contextProcessor] Failed to process tab references:', error);
      // Continue with original content if processing fails
    }
  }

  // Process PDF attachments
  if (pdfs && pdfs.length > 0) {
    logger.log('[contextProcessor] Processing PDF attachments:', pdfs.length);
    
    // Build system messages for each PDF
    const pdfSystemMessages = pdfs.map(pdf => ({
      role: 'system' as const,
      content: `The user has attached this PDF document:\n\n[PDF Document]\nFilename: ${pdf.name}\nPages: ${pdf.pageCount}\nContent:\n${pdf.content}\n\nPlease use this PDF content to answer the user's questions.`
    }));
    
    systemMessages.push(...pdfSystemMessages);
    
    // Store PDF references for display
    referencedPdfs = pdfs.map(pdf => ({
      name: pdf.name,
      pageCount: pdf.pageCount,
      content: pdf.content
    }));
    
    logger.log('[contextProcessor] Created', pdfSystemMessages.length, 'PDF system messages');
  }

  // Process text file attachments
  if (textFiles && textFiles.length > 0) {
    logger.log('[contextProcessor] Processing text file attachments:', textFiles.length);
    
    // Build system messages for each text file
    const textFileSystemMessages = textFiles.map(file => ({
      role: 'system' as const,
      content: `The user has attached this text file:\n\n[Text File]\nFilename: ${file.name}\nSize: ${formatFileSize(file.size)} bytes\nContent:\n${file.content}\n\nPlease use this file content to answer the user's questions.`
    }));
    
    systemMessages.push(...textFileSystemMessages);
    
    // Store text file references for display
    referencedTextFiles = textFiles.map(file => ({
      name: file.name,
      size: file.size,
      content: file.content
    }));
    
    logger.log('[contextProcessor] Created', textFileSystemMessages.length, 'text file system messages');
  }

  return {
    processedContent,
    systemMessages,
    referencedTabs,
    referencedPdfs,
    referencedTextFiles,
  };
}
