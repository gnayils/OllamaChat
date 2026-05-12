import React, { useState, useEffect, useRef } from 'react';
import { sendExtensionMessage } from '../shared/messaging';
import type { TabInfo } from '../shared/messaging';
import { extractPdfText, isValidPdf } from '../utils/pdfProcessor';
import { extractTextFileContent, isValidTextFile, formatFileSize } from '../utils/textFileProcessor';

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

interface RichTextInputAreaProps {
  onSendMessage: (message: string, images?: string[], pdfs?: Array<{ name: string; content: string; pageCount: number }>, textFiles?: Array<{ name: string; content: string; size: number }>) => void;
  onStopMessage: () => void;
  isLoading: boolean;
  supportsImages: boolean;
  hasModel: boolean;
  isConnected: boolean;
}

const RichTextInputArea: React.FC<RichTextInputAreaProps> = ({ 
  onSendMessage, 
  onStopMessage, 
  isLoading, 
  supportsImages, 
  hasModel,
  isConnected
}) => {
  const [inputValue, setInputValue] = useState('');
  // Keep individual state arrays for backward compatibility with existing logic
  const [attachedImages, setAttachedImages] = useState<Array<{ name: string; base64: string }>>([]);
  const [attachedPdfs, setAttachedPdfs] = useState<Array<{ name: string; file: File; extracting: boolean; error?: string; content?: string; pageCount?: number }>>([]);
  const [attachedTextFiles, setAttachedTextFiles] = useState<Array<{ name: string; file: File; extracting: boolean; error?: string; content?: string; size?: number }>>([]);
  
  // Tab reference state
  const [selectedTabs, setSelectedTabs] = useState<TabInfo[]>([]);
  
  // Unified chronological list of all attachments
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  
  // Unified "+" menu state
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [addMenuPosition, setAddMenuPosition] = useState({ top: 0, left: 0 });
  const [menuTabs, setMenuTabs] = useState<TabInfo[]>([]);
  const [isMenuLoading, setIsMenuLoading] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const addButtonRect = useRef<DOMRect | null>(null);

  // Add menu click outside handler
  useEffect(() => {
    if (!showAddMenu) return;
    
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const isClickInsideButton = addButtonRef.current && addButtonRef.current.contains(target);
      const isClickInsideMenu = addMenuRef.current && addMenuRef.current.contains(target);
      
      if (!isClickInsideButton && !isClickInsideMenu) {
        setShowAddMenu(false);
      }
    };
    
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showAddMenu]);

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

  // Handle PDF file selection
  const handlePdfSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!isValidPdf(file)) continue;

      // Add placeholder entry while extracting
      const pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      setAttachedPdfs(prev => [...prev, { name: file.name, file, extracting: true }]);
      // Add to unified attachments
      setAttachments(prev => [...prev, {
        id: pdfId,
        type: 'pdf',
        name: file.name,
        file,
        extracting: true,
        timestamp: Date.now()
      }]);

      try {
        // Extract text from PDF
        const result = await extractPdfText(file);
        
        if (result.error) {
          // Update with error
          setAttachedPdfs(prev => prev.map(pdf => 
            pdf.file === file ? { ...pdf, extracting: false, error: result.error } : pdf
          ));
          // Update unified attachments
          setAttachments(prev => prev.map(att => 
            att.type === 'pdf' && att.file === file ? { ...att, extracting: false, error: result.error } : att
          ));
        } else {
          // Update with extracted content
          setAttachedPdfs(prev => prev.map(pdf => 
            pdf.file === file ? { 
              ...pdf, 
              extracting: false, 
              error: undefined,
              content: result.content,
              pageCount: result.pageCount
            } : pdf
          ));
          // Update unified attachments
          setAttachments(prev => prev.map(att => 
            att.type === 'pdf' && att.file === file ? { 
              ...att, 
              extracting: false, 
              error: undefined,
              content: result.content,
              pageCount: result.pageCount
            } : att
          ));
        }
      } catch (error) {
        console.error('[RichTextInputArea] PDF extraction failed:', error);
        setAttachedPdfs(prev => prev.map(pdf => 
          pdf.file === file ? { ...pdf, extracting: false, error: 'Failed to extract PDF content' } : pdf
        ));
        // Update unified attachments
        setAttachments(prev => prev.map(att => 
          att.type === 'pdf' && att.file === file ? { ...att, extracting: false, error: 'Failed to extract PDF content' } : att
        ));
      }
    }
    
    // Reset input value so same file can be selected again
    if (pdfInputRef.current) {
      pdfInputRef.current.value = '';
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (event) => {
          const base64 = event.target?.result as string;
          // Extract just the base64 data after the comma
          const base64Data = base64.split(',')[1];
          const imageId = `image-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          setAttachedImages(prev => [...prev, { name: file.name, base64: base64Data }]);
          // Add to unified attachments
          setAttachments(prev => [...prev, {
            id: imageId,
            type: 'image',
            name: file.name,
            base64: base64Data,
            timestamp: Date.now()
          }]);
        };
        reader.readAsDataURL(file);
      }
    });
    
    // Reset input value so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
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
      
      // Handle text that might contain a file path
      if (item.type === 'text/plain') {
        item.getAsString((pastedText) => {
          // Check if the text looks like a file URL for an image
          if (pastedText.startsWith('file:///') && 
              (pastedText.toLowerCase().endsWith('.png') || 
               pastedText.toLowerCase().endsWith('.jpg') || 
               pastedText.toLowerCase().endsWith('.jpeg') || 
               pastedText.toLowerCase().endsWith('.gif') || 
               pastedText.toLowerCase().endsWith('.webp') || 
               pastedText.toLowerCase().endsWith('.bmp'))) {
            e.preventDefault(); // Prevent default paste behavior
            
            // Try to load the image from the file path
            fetch(pastedText)
              .then(response => response.blob())
              .then(blob => {
                if (blob.type.startsWith('image/')) {
                  const reader = new FileReader();
                  reader.onload = (event) => {
                    const base64 = event.target?.result as string;
                    const base64Data = base64.split(',')[1];
                    const fileName = pastedText.split('/').pop() || `pasted-file-${Date.now()}`;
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
                  reader.readAsDataURL(blob);
                }
              })
              .catch(error => {
                console.error('[RichTextInputArea] Failed to load image from file path:', error);
                // If we can't load the image, the original text has already been prevented
                // This is acceptable as file:/// URLs aren't typically useful as plain text
              });
          }
        });
        return; // Exit after handling the text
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
    setAttachedPdfs(prev => prev.filter((_, i) => i !== index));
    // Remove from unified attachments
    setAttachments(prev => prev.filter(att => !(att.type === 'pdf' && att.file === pdfToRemove.file)));
  };

  // Handle text file selection
  const handleTextFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!isValidTextFile(file)) continue;

      // Add placeholder entry while extracting
      const textFileId = `textfile-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      setAttachedTextFiles(prev => [...prev, { name: file.name, file, extracting: true }]);
      // Add to unified attachments
      setAttachments(prev => [...prev, {
        id: textFileId,
        type: 'textFile',
        name: file.name,
        file,
        extracting: true,
        timestamp: Date.now()
      }]);

      try {
        // Extract text from file
        const result = await extractTextFileContent(file);
        
        if (result.error) {
          // Update with error
          setAttachedTextFiles(prev => prev.map(f => 
            f.file === file ? { ...f, extracting: false, error: result.error } : f
          ));
          // Update unified attachments
          setAttachments(prev => prev.map(att => 
            att.type === 'textFile' && att.file === file ? { ...att, extracting: false, error: result.error } : att
          ));
        } else {
          // Update with extracted content
          setAttachedTextFiles(prev => prev.map(f => 
            f.file === file ? { 
              ...f, 
              extracting: false, 
              error: undefined,
              content: result.content,
              size: result.fileSize
            } : f
          ));
          // Update unified attachments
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
        console.error('[RichTextInputArea] Text file extraction failed:', error);
        setAttachedTextFiles(prev => prev.map(f => 
          f.file === file ? { ...f, extracting: false, error: 'Failed to extract file content' } : f
        ));
        // Update unified attachments
        setAttachments(prev => prev.map(att => 
          att.type === 'textFile' && att.file === file ? { ...att, extracting: false, error: 'Failed to extract file content' } : att
        ));
      }
    }
    
    // Reset input value so same file can be selected again
    if (textInputRef.current) {
      textInputRef.current.value = '';
    }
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
      
      // Prepare PDF data (only include successfully extracted PDFs)
      const pdfs = attachedPdfs
        .filter(pdf => !pdf.extracting && !pdf.error && pdf.content !== undefined && pdf.pageCount !== undefined)
        .map(pdf => ({
          name: pdf.name,
          content: pdf.content!,
          pageCount: pdf.pageCount!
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
      
      onSendMessage(finalContent || 'Describe this image', images, pdfs, textFiles);
      setInputValue('');
      setAttachedImages([]);
      setSelectedTabs([]);
      setAttachedPdfs([]);
      setAttachedTextFiles([]);
      setAttachments([]);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Normal send behavior
    if (e.key === 'Enter' && !e.shiftKey) {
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

  // Handle add menu button click
  const handleAddMenuClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const buttonRect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
    
    // Fetch tabs when opening menu
    setIsMenuLoading(true);
    try {
      const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({
        type: 'TAB_QUERY'
      });
      setMenuTabs(response.tabs || []);
    } catch (error) {
      console.error('[RichTextInputArea] Failed to fetch tabs for menu:', error);
      setMenuTabs([]);
    } finally {
      setIsMenuLoading(false);
    }
    
    // Store button position for later calculation
    addButtonRect.current = buttonRect;
    setShowAddMenu(true);
  };

  // Calculate menu position after tabs are loaded and menu renders
  useEffect(() => {
    if (!showAddMenu || !addButtonRect.current) return;

    // Wait for DOM to update with new tab content
    requestAnimationFrame(() => {
      if (!addMenuRef.current || !addButtonRect.current) return;

      const buttonRect = addButtonRect.current;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const menuMaxHeight = 400;
      const menuMaxWidth = 400;
      
      // Get actual menu dimensions from rendered DOM
      const menuRect = addMenuRef.current.getBoundingClientRect();
      const actualHeight = menuRect.height || Math.min(menuMaxHeight, (menuTabs.length + 1) * 44 + 20);
      const actualWidth = menuRect.width || menuMaxWidth;
      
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
      
      setAddMenuPosition({ top, left });
    });
  }, [showAddMenu, menuTabs]);

  // Close add menu
  const handleCloseAddMenu = () => {
    setShowAddMenu(false);
  };

  // Handle image option from add menu
  const handleAddImage = () => {
    fileInputRef.current?.click();
    handleCloseAddMenu();
  };

  // Handle PDF option from add menu
  const handleAddPdf = () => {
    pdfInputRef.current?.click();
    handleCloseAddMenu();
  };

  // Handle text file option from add menu
  const handleAddTextFile = () => {
    textInputRef.current?.click();
    handleCloseAddMenu();
  };

  // Handle direct tab selection from menu
  const handleMenuTabSelect = (tab: TabInfo) => {
    insertTabReference(tab);
    handleCloseAddMenu();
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

  return (
    <div className="w-full bg-gradient-to-t from-surface-app via-surface-app to-transparent px-4 py-4 pt-8">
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
                      <span
                        key={attachment.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-md
                                   text-[13px] font-medium select-none cursor-default whitespace-nowrap relative group
                                   ${attachment.extracting ? 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400' :
                                     attachment.error ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300' :
                                     'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300'}`}
                        title={attachment.error || attachment.name}
                      >
                        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                        </svg>
                        <span className="truncate max-w-[150px]">
                          {attachment.name}
                          {attachment.pageCount && !attachment.extracting && !attachment.error && (
                            <span className="text-xs opacity-75 ml-1">({attachment.pageCount}p)</span>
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
                            const index = attachedPdfs.findIndex(pdf => pdf.file === attachment.file);
                            if (index !== -1) removePdf(index);
                          }}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full 
                                     flex items-center justify-center opacity-0 group-hover:opacity-100 
                                     transition-opacity hover:bg-red-600"
                          title="Remove PDF"
                        >
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </span>
                    );
                  } else if (attachment.type === 'textFile') {
                    return (
                      <span
                        key={attachment.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-md
                                   text-[13px] font-medium select-none cursor-default whitespace-nowrap relative group
                                   ${attachment.extracting ? 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400' :
                                     attachment.error ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300' :
                                     'bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300'}`}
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
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-50 dark:bg-blue-900/20 
                                   border border-blue-200 dark:border-blue-800 rounded-md
                                   text-blue-700 dark:text-blue-300 text-[13px] font-medium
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
          
          <div className="flex items-end gap-2">
            {/* Unified "+" menu button */}
            <button
              ref={addButtonRef}
              onClick={handleAddMenuClick}
              disabled={isLoading || !isConnected || !hasModel}
              className="ml-3 mb-3 p-2 rounded-xl
                         bg-transparent text-text-secondary
                         hover:bg-surface-hover hover:text-text-primary
                         disabled:opacity-30 disabled:cursor-not-allowed
                         transition-all duration-200"
              title="Add context"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
            </button>
            
            {/* Textarea for input */}
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={handleChange}
              onPaste={handlePaste}
              onKeyDown={handleKeyPress}
              placeholder={hasModel ? (supportsImages ? "Send a message with tab pages and images..." : "Send a message with tab pages...") : "No model available..."}
              disabled={isLoading || !hasModel}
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
                paddingLeft: supportsImages ? '8px' : '16px',
                paddingRight: '56px',
                minHeight: '24px',
                maxHeight: '200px',
              }}
            />
            
            {/* Send/Stop Button */}
            <button
              onClick={isLoading ? onStopMessage : handleSend}
              disabled={!isLoading && (!inputValue.trim() && attachedImages.length === 0)}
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
                    d="M5 12h14M12 5l7 7-7 7"
                  />
                </svg>
              )}
            </button>
          </div>
          
          {/* Add Menu Popover */}
          {showAddMenu && (
            <div
              ref={addMenuRef}
              onPointerDown={(e) => e.stopPropagation()}
              className="fixed z-50 bg-surface-card border border-border-primary rounded-xl shadow-lg overflow-hidden min-w-[280px] max-w-[400px] max-h-[400px] flex flex-col"
              style={{ top: addMenuPosition.top, left: addMenuPosition.left }}
            >
              {/* Tabs Section */}
              <div className="flex-1 overflow-y-auto">
                {isMenuLoading ? (
                  <div className="px-4 py-3 text-sm text-text-secondary">Loading tabs...</div>
                ) : menuTabs.length === 0 ? (
                  <div className="px-4 py-3 text-sm text-text-secondary">No tabs found</div>
                ) : (
                  <div className="py-1">
                    {menuTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMenuTabSelect(tab);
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
              </div>
              
              {/* Separator and Image/PDF Options (only if model supports images) */}
              {supportsImages && (
                <>
                  {/* Separator */}
                  <div className="border-t border-border-primary"></div>
                  
                  {/* Image Option */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAddImage();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                               hover:bg-surface-hover transition-colors"
                  >
                    <svg className="w-4 h-4 text-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <span className="text-sm text-text-primary">Image</span>
                  </button>
                  
                  {/* Separator */}
                  <div className="border-t border-border-primary"></div>
                  
                  {/* PDF Option */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAddPdf();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                               hover:bg-surface-hover transition-colors"
                  >
                    <svg className="w-4 h-4 text-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                    </svg>
                    <span className="text-sm text-text-primary">PDF</span>
                  </button>
                  
                  {/* Separator */}
                  <div className="border-t border-border-primary"></div>
                  
                  {/* Text File Option */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAddTextFile();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                               hover:bg-surface-hover transition-colors"
                  >
                    <svg className="w-4 h-4 text-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <span className="text-sm text-text-primary">Text File</span>
                  </button>
                </>
              )}
            </div>
          )}
          
          {/* Hidden file inputs */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImageSelect}
            className="hidden"
          />
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            onChange={handlePdfSelect}
            className="hidden"
          />
          <input
            ref={textInputRef}
            type="file"
            accept=".txt,.log,.sh,.bash,.xml,.json,.yaml,.yml,.md,.markdown,.csv,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.h,.hpp,.rb,.go,.rs,.swift,.kt,.scala,text/*,application/json,application/xml,application/javascript,application/x-yaml,application/x-sh"
            multiple
            onChange={handleTextFileSelect}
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
