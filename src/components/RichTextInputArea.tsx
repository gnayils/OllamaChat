import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { sendExtensionMessage } from '../shared/messaging';
import type { TabInfo } from '../shared/messaging';
import { requestHostPermission, hasHostPermission } from '../utils/hostPermission';
import { extractPdfPages, formatPagesForContext, isValidPdf } from '../utils/pdfProcessor';
import { extractTextFileContent, isValidTextFile, formatFileSize } from '../utils/textFileProcessor';
import { makeDocId } from '../utils/rag/chunker';
import { contextWeight } from '../utils/rag/cjk';
import { assessExtraction } from '../services/rag/capability';
import { useRagIndex } from '../hooks/useRagIndex';
import { EMBED_MODEL, RAG_THRESHOLD_CHARS } from '../constants/rag';
import EmbedModelInstallDialog from './EmbedModelInstallDialog';
import RagIndexChip from './RagIndexChip';
import { logger } from '../utils/logger';
import type { EmbedModelInstallState, GlyphLossReport, PdfAttachmentPayload, PdfPage, ScriptCensus } from '../types';

// Unified attachment type to track all context items chronologically
type AttachmentType = 'tab' | 'image' | 'pdf' | 'textFile';

interface BaseAttachment {
  id: string;
  type: AttachmentType;
  timestamp: number;
}

interface TabAttachment extends BaseAttachment {
  type: 'tab';
  tab: TabInfo;
}

interface ImageAttachment extends BaseAttachment {
  type: 'image';
  name: string;
  base64: string;
}

interface PdfAttachment extends BaseAttachment {
  type: 'pdf';
  name: string;
  file: File;
  extracting: boolean;
  error?: string;
  content?: string;
  pageCount?: number;
  /** Set when the document is large enough to be indexed instead of stuffed. */
  docId?: string;
}

interface TextFileAttachment extends BaseAttachment {
  type: 'textFile';
  name: string;
  file: File;
  extracting: boolean;
  error?: string;
  content?: string;
  size?: number;
}

type Attachment = TabAttachment | ImageAttachment | PdfAttachment | TextFileAttachment;

/**
 * A large document held back until the embedding model exists. It is not shown
 * as a chip while the user is deciding, so declining leaves nothing behind.
 */
interface PendingRagDoc {
  file: File;
  pages: PdfPage[];
  totalChars: number;
  pageCount: number;
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
}

/** Local-RAG plumbing owned by App and consumed by the composer. */
export interface RagComposerProps {
  hostUrl?: string;
  embedModel?: string;
  install: EmbedModelInstallState;
  onStartInstall: () => void;
  onCancelInstall: () => void;
  onDismissInstallError: () => void;
}

interface RichTextInputAreaProps {
  onSendMessage: (message: string, images?: string[], pdfs?: PdfAttachmentPayload[], textFiles?: Array<{ name: string; content: string; size: number }>) => void;
  onStopMessage: () => void;
  isLoading: boolean;
  supportsImages: boolean;
  hasModel: boolean;
  isConnected: boolean;
  rag: RagComposerProps;
}

const RichTextInputArea: React.FC<RichTextInputAreaProps> = ({ 
  onSendMessage, 
  onStopMessage, 
  isLoading, 
  supportsImages, 
  hasModel,
  isConnected,
  rag
}) => {
  const [inputValue, setInputValue] = useState('');
  // Keep individual state arrays for backward compatibility with existing logic
  const [attachedImages, setAttachedImages] = useState<Array<{ name: string; base64: string }>>([]);
  const [attachedPdfs, setAttachedPdfs] = useState<Array<{ name: string; file: File; extracting: boolean; error?: string; content?: string; pageCount?: number; docId?: string }>>([]);
  const [attachedTextFiles, setAttachedTextFiles] = useState<Array<{ name: string; file: File; extracting: boolean; error?: string; content?: string; size?: number }>>([]);
  const [pendingRagDocs, setPendingRagDocs] = useState<PendingRagDoc[]>([]);
  const [installDialogOpen, setInstallDialogOpen] = useState(false);

  const { statuses: ragStatuses, startIndex, cancelIndex } = useRagIndex(rag.embedModel, rag.hostUrl);
  
  // Tab reference state
  const [selectedTabs, setSelectedTabs] = useState<TabInfo[]>([]);
  
  // Unified chronological list of all attachments
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  
  // Unified attachment menu state
  const [menuTabs, setMenuTabs] = useState<TabInfo[]>([]);
  const [isMenuLoading, setIsMenuLoading] = useState(false);
  const tabButtonRect = useRef<DOMRect | null>(null);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [attachmentMenuPosition, setAttachmentMenuPosition] = useState({ top: 0, left: 0 });
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  const attachmentMenuRef = useRef<HTMLDivElement>(null);

  // Tab dropdown click outside handler
  useEffect(() => {
    if (!showAttachmentMenu) return;
    
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const isClickInsideButton = attachmentButtonRef.current && attachmentButtonRef.current.contains(target);
      const isClickInsideDropdown = attachmentMenuRef.current && attachmentMenuRef.current.contains(target);
      
      if (!isClickInsideButton && !isClickInsideDropdown) {
        setShowAttachmentMenu(false);
      }
    };
    
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showAttachmentMenu]);

  // Auto-focus textarea when loading completes
  useEffect(() => {
    if (!isLoading && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isLoading]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollHeight = textareaRef.current.scrollHeight;
      const newHeight = Math.min(scrollHeight, 200);
      textareaRef.current.style.height = `${newHeight}px`;
      textareaRef.current.style.overflowY = scrollHeight > 200 ? 'auto' : 'hidden';
    }
  }, [inputValue]);

  // Clear attached images when switching to a model that doesn't support images
  useEffect(() => {
    if (!supportsImages && attachedImages.length > 0) {
      setAttachedImages([]);
      // Also remove image attachments from unified list
      setAttachments(prev => prev.filter(att => att.type !== 'image'));
    }
  }, [supportsImages, attachedImages.length]);

  // Remove a PDF from both the per-type list and the unified attachment list.
  const dropPdf = (file: File) => {
    setAttachedPdfs(prev => prev.filter(pdf => pdf.file !== file));
    setAttachments(prev => prev.filter(att => !(att.type === 'pdf' && att.file === file)));
  };

  // Handle unified file selection
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      
      // Route to appropriate handler based on file type
      if (file.type.startsWith('image/')) {
        // Handle image
        const reader = new FileReader();
        reader.onload = (event) => {
          const base64 = event.target?.result as string;
          const base64Data = base64.split(',')[1];
          const imageId = `image-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          setAttachedImages(prev => [...prev, { name: file.name, base64: base64Data }]);
          setAttachments(prev => [...prev, {
            id: imageId,
            type: 'image',
            name: file.name,
            base64: base64Data,
            timestamp: Date.now()
          }]);
        };
        reader.readAsDataURL(file);
      } else if (isValidPdf(file)) {
        // Handle PDF
        const pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        setAttachedPdfs(prev => [...prev, { name: file.name, file, extracting: true }]);
        setAttachments(prev => [...prev, {
          id: pdfId,
          type: 'pdf',
          name: file.name,
          file,
          extracting: true,
          timestamp: Date.now()
        }]);

        try {
          const result = await extractPdfPages(file);

          if (result.error) {
            setAttachedPdfs(prev => prev.map(pdf => 
              pdf.file === file ? { ...pdf, extracting: false, error: result.error } : pdf
            ));
            setAttachments(prev => prev.map(att => 
              att.type === 'pdf' && att.file === file ? { ...att, extracting: false, error: result.error } : att
            ));
          } else {
            // Small documents go into the prompt whole, which is strictly more
            // accurate than top-k retrieval. Large ones are searched instead:
            // stuffing them either truncates or pushes the question out of the
            // model's context window.
            //
            // A document whose text was dropped on the way out of the PDF goes to
            // the index path whatever its size, because an empty index with a
            // recorded reason beats 3,000 characters of Latin scaffolding handed
            // to the model as if it were the book.
            const capability = assessExtraction({
              fileName: result.fileName,
              pageCount: result.pageCount,
              totalChars: result.totalChars,
              census: result.census,
              glyphLoss: result.glyphLoss,
            });
            // Weighted, because the threshold is a token ceiling wearing a character
            // count: a 20,000-character Chinese book is nothing like 5,000 tokens and
            // stuffing it is the failure this branch exists to prevent.
            const weightedChars = result.pages.reduce((sum, page) => sum + contextWeight(page.text), 0);
            const useRag = capability?.blocking === true || weightedChars > RAG_THRESHOLD_CHARS;
            const content = useRag ? '' : formatPagesForContext(result.pages);
            const docId = useRag ? makeDocId(file) : undefined;

            if (useRag && !capability?.blocking && !rag.embedModel) {
              // No model yet: hold the document back and ask for the download.
              // Nothing is attached, so declining leaves the composer untouched.
              dropPdf(file);
              setPendingRagDocs(prev => [...prev, {
                file,
                pages: result.pages,
                totalChars: result.totalChars,
                pageCount: result.pageCount,
                census: result.census,
                glyphLoss: result.glyphLoss,
              }]);
              setInstallDialogOpen(true);
            } else {
              setAttachedPdfs(prev => prev.map(pdf => 
                pdf.file === file ? { 
                  ...pdf, 
                  extracting: false, 
                  error: undefined,
                  content,
                  pageCount: result.pageCount,
                  docId,
                } : pdf
              ));
              setAttachments(prev => 
                prev.map(att => 
                  att.type === 'pdf' && att.file === file ? { 
                    ...att, 
                    extracting: false, 
                    error: undefined,
                    content,
                    pageCount: result.pageCount,
                    docId
                  } : att
                )
              );

              if (docId) {
                startIndex({
                  docId,
                  file,
                  pages: result.pages,
                  totalChars: result.totalChars,
                  pageCount: result.pageCount,
                  census: result.census,
                  glyphLoss: result.glyphLoss,
                  embedModel: EMBED_MODEL,
                });
                if (result.emptyPageCount > 0) {
                  logger.warn('[RichTextInputArea]', file.name, 'had', result.emptyPageCount, 'pages with no text layer');
                }
              }
            }
          }
        } catch (error) {
          logger.error('[RichTextInputArea] PDF extraction failed:', error);
          setAttachedPdfs(prev => prev.map(pdf => 
            pdf.file === file ? { ...pdf, extracting: false, error: 'Failed to extract PDF content' } : pdf
          ));
          setAttachments(prev => prev.map(att => 
            att.type === 'pdf' && att.file === file ? { ...att, extracting: false, error: 'Failed to extract PDF content' } : att
          ));
        }
      } else if (isValidTextFile(file)) {
        // Handle text file
        const textFileId = `textfile-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        setAttachedTextFiles(prev => [...prev, { name: file.name, file, extracting: true }]);
        setAttachments(prev => [...prev, {
          id: textFileId,
          type: 'textFile',
          name: file.name,
          file,
          extracting: true,
          timestamp: Date.now()
        }]);

        try {
          const result = await extractTextFileContent(file);
          
          if (result.error) {
            setAttachedTextFiles(prev => prev.map(f => 
              f.file === file ? { ...f, extracting: false, error: result.error } : f
            ));
            setAttachments(prev => prev.map(att => 
              att.type === 'textFile' && att.file === file ? { ...att, extracting: false, error: result.error } : att
            ));
          } else {
            setAttachedTextFiles(prev => prev.map(f => 
              f.file === file ? { 
                ...f, 
                extracting: false, 
                error: undefined,
                content: result.content,
                size: result.fileSize
              } : f
            ));
            setAttachments(prev => prev.map(att => 
              att.type === 'textFile' && att.file === file ? { 
                ...att, 
                extracting: false, 
                error: undefined,
                content: result.content,
                size: result.fileSize
              } : att
            ));
          }
        } catch (error) {
          logger.error('[RichTextInputArea] Text file extraction failed:', error);
          setAttachedTextFiles(prev => prev.map(f => 
            f.file === file ? { ...f, extracting: false, error: 'Failed to extract file content' } : f
          ));
          setAttachments(prev => prev.map(att => 
            att.type === 'textFile' && att.file === file ? { ...att, extracting: false, error: 'Failed to extract file content' } : att
          ));
        }
      }
    }
    
    // Reset input value so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Handle unified attachment button click - opens consolidated menu
  const handleAttachmentButtonClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const buttonRect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
    
    // Fetch tabs when opening dropdown
    setIsMenuLoading(true);
    try {
      const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({
        type: 'TAB_QUERY'
      });
      setMenuTabs(response.tabs || []);
    } catch (error) {
      logger.error('[RichTextInputArea] Failed to fetch tabs for dropdown:', error);
      setMenuTabs([]);
    } finally {
      setIsMenuLoading(false);
    }
    
    // Store button position for later calculation
    tabButtonRect.current = buttonRect;
    setShowAttachmentMenu(true);
  };

  // Close attachment menu
  const handleCloseAttachmentMenu = () => {
    setShowAttachmentMenu(false);
  };

  // Calculate attachment menu position after tabs are loaded and menu renders
  useEffect(() => {
    if (!showAttachmentMenu || !tabButtonRect.current) return;

    // Wait for DOM to update with new tab content
    requestAnimationFrame(() => {
      if (!attachmentMenuRef.current || !tabButtonRect.current) return;

      const buttonRect = tabButtonRect.current;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const dropdownMaxHeight = 400;
      const dropdownMaxWidth = 400;
      
      // Get actual menu dimensions from rendered DOM
      const menuRect = attachmentMenuRef.current.getBoundingClientRect();
      const actualHeight = menuRect.height || Math.min(dropdownMaxHeight, (menuTabs.length + 3) * 44 + 20); // +3 for separator and file option
      const actualWidth = menuRect.width || dropdownMaxWidth;
      
      // Check space above and below
      const spaceAbove = buttonRect.top;
      const spaceBelow = viewportHeight - buttonRect.bottom;
      
      // Calculate positions for both directions
      const aboveTop = buttonRect.top - actualHeight - 8;
      const belowTop = buttonRect.bottom + 8;
      
      // Check which direction fits better
      const aboveFits = aboveTop >= 8;
      const belowFits = belowTop + actualHeight <= viewportHeight - 8;
      
      let top;
      
      // Choose the best direction that fits
      if (aboveFits && belowFits) {
        // Both fit, prefer the one with more space
        top = spaceAbove > spaceBelow ? aboveTop : belowTop;
      } else if (aboveFits) {
        // Only above fits
        top = aboveTop;
      } else if (belowFits) {
        // Only below fits
        top = belowTop;
      } else {
        // Neither fits perfectly, choose the one that clips less
        top = spaceAbove > spaceBelow ? aboveTop : belowTop;
      }
      
      // Final constraint to ensure it's within viewport
      if (top < 8) {
        top = 8;
      } else if (top + actualHeight > viewportHeight - 8) {
        top = viewportHeight - actualHeight - 8;
      }
      
      let left = buttonRect.left;
      
      // Check if menu would overflow right edge
      if (left + actualWidth > viewportWidth - 16) {
        left = Math.max(0, viewportWidth - actualWidth - 16);
      }
      
      // Check if menu would overflow left edge
      if (left < 8) {
        left = 8;
      }
      
      setAttachmentMenuPosition({ top, left });
    });
  }, [showAttachmentMenu, menuTabs]);

  // Handle tab selection from attachment menu
  const handleTabSelect = async (tab: TabInfo) => {
    try {
      // Request host permission for this tab's URL before adding it
      if (tab.url) {
        const url = new URL(tab.url);
        const hostUrl = `${url.protocol}//${url.hostname}${url.port ? ':' + url.port : ''}`;
        
        // Check if we already have permission using utility function
        const hasPermission = await hasHostPermission(hostUrl);
        
        if (!hasPermission) {
          // Request permission - this must be during a user gesture
          const granted = await requestHostPermission(hostUrl);
          
          if (!granted) {
            logger.log(`[RichTextInputArea] Permission denied by user for ${tab.url}`);
            handleCloseAttachmentMenu();
            return; // Don't add the tab if permission is denied
          }
        }
      }
      
      insertTabReference(tab);
      handleCloseAttachmentMenu();
    } catch (error) {
      logger.error('[RichTextInputArea] Error requesting permission:', error);
      handleCloseAttachmentMenu();
      // Don't add the tab if there was an error
    }
  };

  // Get dynamic accept attribute based on model capabilities
  const getAcceptAttribute = () => {
    const textExtensions = '.txt,.log,.sh,.bash,.xml,.json,.yaml,.yml,.md,.markdown,.csv,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.h,.hpp,.rb,.go,.rs,.swift,.kt,.scala';
    const pdfTypes = '.pdf,application/pdf';
    
    if (supportsImages) {
      return `image/*,${pdfTypes},${textExtensions}`;
    } else {
      return `${pdfTypes},${textExtensions}`;
    }
  };

  // Handle file button click
  const handleFileButtonClick = () => {
    fileInputRef.current?.click();
  };

  // Handle pasting images from clipboard
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    // Check if there's an image in the clipboard
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      
      // Handle binary image data (e.g., from screenshots)
      if (item.type.startsWith('image/')) {
        // Prevent image pasting if the current model does not support images
        if (!supportsImages) {
          e.preventDefault();
          return;
        }

        e.preventDefault(); // Prevent default paste behavior
        const file = item.getAsFile();
        if (file) {
          const reader = new FileReader();
          reader.onload = (event) => {
            const base64 = event.target?.result as string;
            const base64Data = base64.split(',')[1];
            const fileName = `pasted-image-${Date.now()}.${file.type.split('/')[1] || 'png'}`;
            const imageId = `image-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
            setAttachedImages(prev => [...prev, { name: fileName, base64: base64Data }]);
            // Add to unified attachments
            setAttachments(prev => [...prev, {
              id: imageId,
              type: 'image',
              name: fileName,
              base64: base64Data,
              timestamp: Date.now()
            }]);
          };
          reader.readAsDataURL(file);
        }
        return; // Exit after handling the image
      }
    }
  };

  const removeImage = (index: number) => {
    const imageToRemove = attachedImages[index];
    setAttachedImages(prev => prev.filter((_, i) => i !== index));
    // Remove from unified attachments
    setAttachments(prev => prev.filter(att => !(att.type === 'image' && att.base64 === imageToRemove.base64)));
  };

  const removePdf = (index: number) => {
    const pdfToRemove = attachedPdfs[index];
    // The same file can be attached twice and shares one index; only drop it
    // when no other chip still needs it.
    const stillAttached = attachedPdfs.some((pdf, i) => i !== index && pdf.docId === pdfToRemove.docId);
    if (pdfToRemove.docId && !stillAttached) {
      cancelIndex(pdfToRemove.docId);
    }
    setAttachedPdfs(prev => prev.filter((_, i) => i !== index));
    // Remove from unified attachments
    setAttachments(prev => prev.filter(att => !(att.type === 'pdf' && att.file === pdfToRemove.file)));
  };



  const removeTextFile = (index: number) => {
    const fileToRemove = attachedTextFiles[index];
    setAttachedTextFiles(prev => prev.filter((_, i) => i !== index));
    // Remove from unified attachments
    setAttachments(prev => prev.filter(att => !(att.type === 'textFile' && att.file === fileToRemove.file)));
  };

  const handleSend = async () => {
    const trimmedValue = inputValue.trim();
    if ((trimmedValue || attachedImages.length > 0 || selectedTabs.length > 0 || attachedPdfs.length > 0 || attachedTextFiles.length > 0) && !isLoading && hasModel) {
      const images = attachedImages.map(img => img.base64);
      
      // Prepare PDF data (only include successfully extracted PDFs).
      // Indexed documents travel with an empty `content` and a `docId`; the text
      // lives in the vector store and is retrieved per question.
      const pdfs: PdfAttachmentPayload[] = attachedPdfs
        .filter(pdf => !pdf.extracting && !pdf.error && pdf.content !== undefined && pdf.pageCount !== undefined)
        .map(pdf => ({
          name: pdf.name,
          content: pdf.content!,
          pageCount: pdf.pageCount!,
          docId: pdf.docId
        }));
      
      // Prepare text file data (only include successfully extracted files)
      const textFiles = attachedTextFiles
        .filter(f => !f.extracting && !f.error && f.content !== undefined && f.size !== undefined)
        .map(f => ({
          name: f.name,
          content: f.content!,
          size: f.size!
        }));
      
      // Reconstruct content with @{id} format for backend compatibility
      let finalContent = trimmedValue;
      if (selectedTabs.length > 0) {
        // Append tab references to the end of the content
        const tabReferences = selectedTabs.map(tab => `@{${tab.id}}`).join(' ');
        finalContent = trimmedValue ? `${trimmedValue} ${tabReferences}` : tabReferences;
      }
      
      onSendMessage(finalContent, images, pdfs, textFiles);

      // Indexed documents stay attached: their text never enters the
      // conversation, so the index and its docId must survive for follow-up
      // questions. Everything else is one-shot and cleared.
      const retainedPdfs = attachedPdfs.filter(pdf => pdf.docId);
      const retainedFiles = new Set(retainedPdfs.map(pdf => pdf.file));

      setInputValue('');
      setAttachedImages([]);
      setSelectedTabs([]);
      setAttachedTextFiles([]);
      setAttachedPdfs(retainedPdfs);
      setAttachments(prev => prev.filter(att => att.type === 'pdf' && retainedFiles.has(att.file)));
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Only send on Enter when not currently loading and not composing with IME
    // IME composition (CJK input methods) should not trigger send on Enter
    if (e.key === 'Enter' && !e.shiftKey && !isLoading && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  // Insert tab reference - add to selectedTabs state and unified attachments
  const insertTabReference = (tab: TabInfo) => {
    // Check if tab is already selected (avoid duplicates)
    if (selectedTabs.some(t => t.id === tab.id)) {
      // Focus back on textarea
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
        }
      }, 0);
      return;
    }
    
    const tabId = `tab-${tab.id}-${Date.now()}`;
    setSelectedTabs(prev => [...prev, tab]);
    // Add to unified attachments
    setAttachments(prev => [...prev, {
      id: tabId,
      type: 'tab',
      tab,
      timestamp: Date.now()
    }]);
    
    // Focus back on textarea
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
      }
    }, 0);
  };

  // Handle input changes in textarea
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    setInputValue(newValue);
  };

  // Remove tab from selected tabs and unified attachments
  const removeTab = (tabId: number) => {
    setSelectedTabs(prev => prev.filter(tab => tab.id !== tabId));
    // Remove from unified attachments
    setAttachments(prev => prev.filter(att => !(att.type === 'tab' && att.tab.id === tabId)));
  };

  // The download finished: attach the deferred documents and start indexing.
  useEffect(() => {
    if (rag.install.status !== 'installed' || pendingRagDocs.length === 0) return;

    for (const doc of pendingRagDocs) {
      const docId = makeDocId(doc.file);
      const attachmentId = `pdf-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      setAttachedPdfs(prev => [...prev, {
        name: doc.file.name,
        file: doc.file,
        extracting: false,
        content: '',
        pageCount: doc.pageCount,
        docId,
      }]);
      setAttachments(prev => [...prev, {
        id: attachmentId,
        type: 'pdf',
        name: doc.file.name,
        file: doc.file,
        extracting: false,
        pageCount: doc.pageCount,
        docId,
        timestamp: Date.now(),
      }]);
      startIndex({
        docId,
        file: doc.file,
        pages: doc.pages,
        totalChars: doc.totalChars,
        pageCount: doc.pageCount,
        census: doc.census,
        glyphLoss: doc.glyphLoss,
        embedModel: EMBED_MODEL,
      });
    }

    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  }, [rag.install.status, pendingRagDocs, startIndex]);

  // The download failed: its message is surfaced in the App warning banner, so
  // the dialog closes and the deferred documents are discarded — the user
  // re-attaches the PDF to try again.
  useEffect(() => {
    if (rag.install.status !== 'error') return;
    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  }, [rag.install.status]);

  const handleConfirmInstall = () => {
    rag.onStartInstall();
  };

  const handleDeclineInstall = () => {
    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  };

  const handleAbortInstall = () => {
    rag.onCancelInstall();
    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  };

  return (
    <div className="w-full glass border-t border-border-primary px-4 py-4">
      <div className="max-w-4xl mx-auto">
        <div className="relative bg-surface-card rounded-2xl shadow-card hover:shadow-card-hover transition-all duration-200">
          
          {/* Row 1: System Context (Tabs, PDFs, Text Files) */}
          {attachments.some(att => att.type === 'tab' || att.type === 'pdf' || att.type === 'textFile') && (
            <div className="flex flex-wrap gap-2 px-4 pt-3 pb-1">
              {attachments
                .filter(att => att.type === 'tab' || att.type === 'pdf' || att.type === 'textFile')
                .map((attachment) => {
                  if (attachment.type === 'pdf') {
                    return (
                      <RagIndexChip
                        key={attachment.id}
                        name={attachment.name}
                        pageCount={attachment.pageCount}
                        extracting={attachment.extracting}
                        error={attachment.error}
                        indexState={attachment.docId ? ragStatuses[attachment.docId] : undefined}
                        onRemove={() => {
                          const index = attachedPdfs.findIndex(pdf => pdf.file === attachment.file);
                          if (index !== -1) removePdf(index);
                        }}
                      />
                    );
                  } else if (attachment.type === 'textFile') {
                    return (
                      <span
                        key={attachment.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-md
                                   text-[13px] font-medium select-none cursor-default whitespace-nowrap relative group
                                   ${attachment.extracting ? 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400' :
                                     attachment.error ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300' :
                                     'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300'}`}
                        title={attachment.error || attachment.name}
                      >
                        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        <span className="truncate max-w-[150px]">
                          {attachment.name}
                          {attachment.size && !attachment.extracting && !attachment.error && (
                            <span className="text-xs opacity-75 ml-1">({formatFileSize(attachment.size)})</span>
                          )}
                        </span>
                        {attachment.extracting && (
                          <svg className="animate-spin w-3 h-3" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                        )}
                        {attachment.error && (
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        )}
                        
                        {/* Remove button */}
                        <button
                          onClick={() => {
                            const index = attachedTextFiles.findIndex(f => f.file === attachment.file);
                            if (index !== -1) removeTextFile(index);
                          }}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full 
                                     flex items-center justify-center opacity-0 group-hover:opacity-100 
                                     transition-opacity hover:bg-red-600"
                          title="Remove file"
                        >
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </span>
                    );
                  } else if (attachment.type === 'tab') {
                    return (
                      <span
                        key={attachment.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-50 dark:bg-gray-900/20 
                                   border border-gray-200 dark:border-gray-800 rounded-md
                                   text-gray-700 dark:text-gray-300 text-[13px] font-medium
                                   select-none cursor-default whitespace-nowrap relative group"
                        title={attachment.tab.url}
                      >
                        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                        </svg>
                        <span className="truncate max-w-[150px]">{attachment.tab.title || `Tab ${attachment.tab.id}`}</span>
                        
                        {/* Remove button */}
                        <button
                          onClick={() => removeTab(attachment.tab.id)}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full 
                                     flex items-center justify-center opacity-0 group-hover:opacity-100 
                                     transition-opacity hover:bg-red-600"
                          title="Remove tab reference"
                        >
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </span>
                    );
                  }
                  return null;
                })}
            </div>
          )}
          
          {/* Row 2: User Media (Images) */}
          {attachedImages.length > 0 && (
            <div className="flex gap-2 px-4 pt-2 pb-1 flex-wrap">
              {attachedImages.map((img, index) => (
                <div key={index} className="relative group">
                  <img 
                    src={`data:image/jpeg;base64,${img.base64}`} 
                    alt={img.name}
                    className="w-16 h-16 object-cover rounded-lg border border-border-primary"
                  />
                  <button
                    onClick={() => removeImage(index)}
                    className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full 
                               flex items-center justify-center opacity-0 group-hover:opacity-100 
                               transition-opacity hover:bg-red-600"
                  >
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
          
          {installDialogOpen && pendingRagDocs.length > 0 && (
            <EmbedModelInstallDialog
              documentCount={pendingRagDocs.length}
              install={rag.install}
              onConfirm={handleConfirmInstall}
              onCancel={rag.install.status === 'installing' ? handleAbortInstall : handleDeclineInstall}
            />
          )}

          <div className="flex items-end gap-2">
            {/* Unified attachment button */}
            <button
              ref={attachmentButtonRef}
              onClick={handleAttachmentButtonClick}
              disabled={!isConnected || !hasModel}
              className="ml-3 mb-3 p-2 rounded-xl
                         bg-transparent text-text-secondary
                         hover:bg-surface-hover hover:text-text-primary
                         disabled:opacity-30 disabled:cursor-not-allowed
                         transition-all duration-200"
              title="Add attachments"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
              </svg>
            </button>
            
            {/* Textarea for input */}
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={handleChange}
              onPaste={handlePaste}
              onKeyDown={handleKeyPress}
              placeholder={hasModel ? "How can I help you today?" : "No model available..."}
              disabled={!hasModel}
              rows={1}
              className="relative w-full bg-transparent text-text-primary
                         placeholder:text-text-muted focus:outline-none resize-none 
                         disabled:opacity-50 disabled:cursor-not-allowed
                         box-border z-10"
              style={{ 
                lineHeight: '1.5',
                fontSize: '15px',
                fontFamily: 'inherit',
                whiteSpace: 'pre-wrap',
                wordWrap: 'break-word',
                letterSpacing: 'normal',
                wordSpacing: 'normal',
                border: 'none',
                margin: '0',
                outline: 'none',
                padding: '16px',
                paddingLeft: '8px',
                paddingRight: '56px',
                minHeight: '24px',
                maxHeight: '200px',
              }}
            />
            
            {/* Send/Stop Button */}
            <button
              onClick={isLoading ? onStopMessage : handleSend}
              disabled={!hasModel}
              className="absolute right-3 bottom-3 p-2 rounded-xl z-20
                         bg-surface-active text-text-on-active
                         hover:bg-accent-hover
                         disabled:opacity-30 disabled:hover:bg-surface-active disabled:cursor-not-allowed
                         transition-all duration-200 
                         shadow-sm hover:shadow-md"
              title={isLoading ? "Stop generating" : "Send message"}
            >
              {isLoading ? (
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <rect x="6" y="6" width="12" height="12" rx="1" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M12 19V5M5 12l7-7 7 7"
                  />
                </svg>
              )}
            </button>
          </div>
          
          {/* Unified Attachment Menu Popover */}
          {showAttachmentMenu && createPortal((
            <div
              ref={attachmentMenuRef}
              onPointerDown={(e) => e.stopPropagation()}
              className="fixed z-50 glass border border-border-primary rounded-xl shadow-lg overflow-hidden min-w-[280px] max-w-[400px] max-h-[400px] flex flex-col"
              style={{ top: attachmentMenuPosition.top, left: attachmentMenuPosition.left }}
            >
              {/* Tabs Section */}
              <div className="flex-1 overflow-y-auto">
                {isMenuLoading ? (
                  <div className="px-4 py-3 text-sm text-text-secondary">Loading tabs...</div>
                ) : menuTabs.length === 0 ? (
                  <div className="px-4 py-3 text-sm text-text-secondary">No tabs found</div>
                ) : (
                  <div>
                    {menuTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTabSelect(tab);
                        }}
                        className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                                   hover:bg-surface-hover transition-colors"
                      >
                        {/* Favicon or default icon */}
                        {tab.favIconUrl ? (
                          <img 
                            src={tab.favIconUrl} 
                            alt="" 
                            className="w-4 h-4 flex-shrink-0 rounded"
                            onError={(e) => {
                              // Hide broken image
                              (e.target as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <svg className="w-4 h-4 text-text-secondary flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                        )}
                        <span className="text-sm text-text-primary truncate flex-1">{tab.title || 'Untitled'}</span>
                      </button>
                    ))}
                  </div>
                )}
                
                {/* Separator */}
                {menuTabs.length > 0 && (
                  <div className="border-t border-border-primary"></div>
                )}
                
                {/* File Attachment Option */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseAttachmentMenu();
                    handleFileButtonClick();
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                             hover:bg-surface-hover transition-colors"
                >
                  <svg className="w-4 h-4 text-text-secondary flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                  <span className="text-sm text-text-primary">{supportsImages ? 'Image, PDF or Text File' : 'PDF or Text File'}</span>
                </button>
              </div>
            </div>
          ), document.body)}
          
          {/* Hidden file input for all attachment types */}
          <input
            ref={fileInputRef}
            type="file"
            accept={getAcceptAttribute()}
            multiple
            onChange={handleFileSelect}
            className="hidden"
          />
        </div>
        
        {/* Footer hint */}
        <p className="text-xs text-text-secondary text-center mt-3">
          Ollama Chat can make mistakes. Consider checking important information.
        </p>
      </div>
    </div>
  );
};

export default RichTextInputArea;
