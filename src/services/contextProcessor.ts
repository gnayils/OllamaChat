import { sendExtensionMessage } from '../shared/messaging';
import type { TabInfo } from '../shared/messaging';
import type {
  ReferencedTab,
  ReferencedPDF,
  ReferencedTextFile,
  PdfAttachmentPayload,
  TextFileAttachmentPayload,
} from '../types';
import { processTabReferences, hasTabReferences } from '../utils/tabContext';
import { formatFileSize } from '../utils/format';
import { getIndex } from '../utils/rag/vectorStore';
import { logger } from '../utils/logger';

/**
 * One system message produced by an attachment.
 *
 * `source` exists so callers never have to recognise the message by inspecting
 * its text: the wording belongs to this module, the classification is a field.
 */
export interface AttachmentSystemMessage {
  source: 'tab' | 'pdf' | 'text-file';
  content: string;
  /**
   * True when the message describes this turn only. An indexed document's text
   * never enters history, so its notice must not either — otherwise a stale
   * "excerpts supplied separately" promise outlives the excerpts and the model
   * asks the user for the document.
   */
  ephemeral?: boolean;
}

export interface AttachmentProcessingResult {
  processedContent: string;
  /** System messages for the attached context, in attachment order. */
  systemMessages: AttachmentSystemMessage[];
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
  pdfs?: PdfAttachmentPayload[],
  textFiles?: TextFileAttachmentPayload[]
): Promise<AttachmentProcessingResult> {
  let processedContent = content.trim();
  const systemMessages: AttachmentSystemMessage[] = [];
  let referencedTabs: ReferencedTab[] = [];
  const referencedPdfs: ReferencedPDF[] = [];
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
          logger.error('[contextProcessor] Failed to fetch content for tab', tab.id, error);
          return { id: tab.id, title: tab.title, url: tab.url, content: '' };
        }
      });
      
      const tabsWithContent = await Promise.all(contentPromises);
      
      // Build system messages with actual content
      const tabSystemMessages = tabsWithContent.map(tab => ({
        source: 'tab' as const,
        content: `The user has attached this browser tab:\n\n[Referenced Tab]\nTitle: ${tab.title}\nURL: ${tab.url}\nPage Content:\n${tab.content || '(Content could not be extracted)'}\n\nPlease use this page content to answer the user's questions.`
      }));
      
      systemMessages.push(...tabSystemMessages);
      
      logger.log('[contextProcessor] Processed tab result:', {
        cleanedContent: result.cleanedContent,
        systemMessagesCount: tabSystemMessages.length,
        referencedTabsCount: referencedTabs.length
      });
    } catch (error) {
      logger.error('[contextProcessor] Failed to process tab references:', error);
      // Continue with original content if processing fails
    }
  }

  // Process PDF attachments
  if (pdfs && pdfs.length > 0) {
    logger.log('[contextProcessor] Processing PDF attachments:', pdfs.length);

    for (const pdf of pdfs) {
      if (pdf.docId) {
        // A retrieved document is never inlined; its text lives in the vector
        // store and only the matching excerpts are sent, in a separate message.
        // The notice is per-turn: it describes an index that is rebuilt (or
        // reused) each turn, not a fact that stays true in history.
        const index = getIndex(pdf.docId);
        systemMessages.push({
          source: 'pdf',
          ephemeral: true,
          content: index
            ? `The user has attached this PDF document:\n\n[PDF Document]\nFilename: ${pdf.name}\nPages: ${pdf.pageCount}\nThis document is too large to include in full. It is indexed locally and the relevant excerpts are supplied separately in a [Retrieved Context] message.`
            : `The user has attached this PDF document:\n\n[PDF Document]\nFilename: ${pdf.name}\nPages: ${pdf.pageCount}\nThis document is too large to include in full and its local index is not ready yet, so you cannot see its contents. Tell the user it is still being indexed.`
        });
        referencedPdfs.push({
          name: pdf.name,
          pageCount: pdf.pageCount,
          content: '',
          indexed: index !== undefined,
          chunkCount: index?.chunks.length
        });
        continue;
      }

      if (pdf.content.trim().length === 0) {
        logger.warn('[contextProcessor] Skipping PDF with no content:', pdf.name);
        continue;
      }

      systemMessages.push({
        source: 'pdf',
        content: `The user has attached this PDF document:\n\n[PDF Document]\nFilename: ${pdf.name}\nPages: ${pdf.pageCount}\nContent:\n${pdf.content}\n\nPlease use this PDF content to answer the user's questions.`
      });
      referencedPdfs.push({
        name: pdf.name,
        pageCount: pdf.pageCount,
        content: pdf.content
      });
    }

    logger.log('[contextProcessor] Created', referencedPdfs.length, 'PDF system messages');
  }

  // Process text file attachments
  if (textFiles && textFiles.length > 0) {
    logger.log('[contextProcessor] Processing text file attachments:', textFiles.length);
    
    // Build system messages for each text file
    const textFileSystemMessages = textFiles.map(file => ({
      source: 'text-file' as const,
      content: `The user has attached this text file:\n\n[Text File]\nFilename: ${file.name}\nSize: ${formatFileSize(file.size)}\nContent:\n${file.content}\n\nPlease use this file content to answer the user's questions.`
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
