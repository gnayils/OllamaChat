import React, { useState, useEffect, useRef, useCallback } from 'react';
import TabDropdown from './TabDropdown';
import { sendExtensionMessage } from '../shared/messaging';
import type { TabInfo } from '../shared/messaging';

// Pattern to match tab references
const TAB_REFERENCE_PATTERN = /@\{(\d+)\}/g;

interface InputAreaProps {
  onSendMessage: (message: string, images?: string[]) => void;
  onStopMessage: () => void;
  isLoading: boolean;
  supportsImages: boolean;
  hasModel: boolean;
}

const InputArea: React.FC<InputAreaProps> = ({ onSendMessage, onStopMessage, isLoading, supportsImages, hasModel }) => {
  const [inputValue, setInputValue] = useState('');
  const [attachedImages, setAttachedImages] = useState<Array<{ name: string; base64: string }>>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  
  // Tab reference state
  const [showTabDropdown, setShowTabDropdown] = useState(false);
  const [tabQuery, setTabQuery] = useState('');
  const [availableTabs, setAvailableTabs] = useState<TabInfo[]>([]);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isFetchingTabs, setIsFetchingTabs] = useState(false);
  const [resolvedTabs, setResolvedTabs] = useState<Map<number, TabInfo>>(new Map());
  const atSymbolPosition = useRef<number | null>(null);

  // Resolve tab references to display chips
  useEffect(() => {
    const matches = [...inputValue.matchAll(new RegExp(TAB_REFERENCE_PATTERN.source, 'g'))];
    const tabIds = [...new Set(matches.map(m => parseInt(m[1], 10)))];
    
    if (tabIds.length === 0) {
      setResolvedTabs(new Map());
      return;
    }
    
    // Fetch tabs to resolve IDs to titles
    const fetchAndResolve = async () => {
      try {
        const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({
          type: 'TAB_QUERY'
        });
        const tabs = response.tabs || [];
        const tabMap = new Map<number, TabInfo>();
        tabIds.forEach(id => {
          const tab = tabs.find(t => t.id === id);
          if (tab) tabMap.set(id, tab);
        });
        setResolvedTabs(tabMap);
      } catch (error) {
        console.error('[InputArea] Failed to resolve tabs:', error);
      }
    };
    
    fetchAndResolve();
  }, [inputValue]);

  // Auto-focus textarea when loading completes
  useEffect(() => {
    if (!isLoading && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isLoading]);

  // Auto-resize textarea and sync overlay height
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollHeight = textareaRef.current.scrollHeight;
      const newHeight = Math.min(scrollHeight, 200);
      textareaRef.current.style.height = `${newHeight}px`;
      // Only show scrollbar if content exceeds max-height
      textareaRef.current.style.overflowY = scrollHeight > 200 ? 'auto' : 'hidden';
      
      // Sync overlay height to match textarea
      if (overlayRef.current) {
        overlayRef.current.style.height = `${newHeight}px`;
      }
    }
  }, [inputValue]);

  // Clear attached images when switching to a model that doesn't support images
  useEffect(() => {
    if (!supportsImages && attachedImages.length > 0) {
      setAttachedImages([]);
    }
  }, [supportsImages, attachedImages.length]);

  // Fetch tabs from background when dropdown is shown
  const fetchTabs = useCallback(async (filter?: string) => {
    try {
      setIsFetchingTabs(true);
      const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({
        type: 'TAB_QUERY',
        filter
      });
      setAvailableTabs(response.tabs || []);
      // Recalculate position after tabs are loaded
      setTimeout(() => calculateDropdownPosition(), 50);
    } catch (error) {
      console.error('[InputArea] Failed to fetch tabs:', error);
      setAvailableTabs([]);
    } finally {
      setIsFetchingTabs(false);
    }
  }, []);

  // Debounced tab fetching for filtering
  useEffect(() => {
    if (!showTabDropdown) return;
    
    const timeoutId = setTimeout(() => {
      fetchTabs(tabQuery || undefined);
    }, 150);
    
    return () => clearTimeout(timeoutId);
  }, [tabQuery, showTabDropdown, fetchTabs]);

  // Recalculate position when tabs are loaded
  // Only update horizontal position, keep vertical locked
  useEffect(() => {
    if (!showTabDropdown) return;
    
    // Just recalculate horizontal position if needed
    const recalculate = () => {
      if (!textareaRef.current) return;
      const textarea = textareaRef.current;
      const textareaRect = textarea.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const dropdownWidth = 400;
      
      let left = textareaRect.left;
      if (left + dropdownWidth > viewportWidth - 16) {
        left = Math.max(0, viewportWidth - dropdownWidth - 16);
      }
      
      setDropdownPosition(prev => ({ ...prev, left }));
    };
    
    recalculate();
  }, [availableTabs.length, showTabDropdown]);

  // Recalculate position on window resize
  useEffect(() => {
    if (!showTabDropdown) return;
    
    const handleResize = () => {
      calculateDropdownPosition();
    };
    
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [showTabDropdown]);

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
          setAttachedImages(prev => [...prev, { name: file.name, base64: base64Data }]);
        };
        reader.readAsDataURL(file);
      }
    });
    
    // Reset input value so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeImage = (index: number) => {
    setAttachedImages(prev => prev.filter((_, i) => i !== index));
  };

  const handleSend = () => {
    const trimmedValue = inputValue.trim();
    if ((trimmedValue || attachedImages.length > 0) && !isLoading && hasModel) {
      const images = attachedImages.map(img => img.base64);
      onSendMessage(trimmedValue || 'Describe this image', images);
      setInputValue('');
      setAttachedImages([]);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showTabDropdown) {
      // Handle dropdown navigation
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => 
          prev < availableTabs.length - 1 ? prev + 1 : prev
        );
        return;
      }
      
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => prev > 0 ? prev - 1 : 0);
        return;
      }
      
      if (e.key === 'Enter' && availableTabs.length > 0) {
        e.preventDefault();
        const selectedTab = availableTabs[selectedIndex];
        if (selectedTab) {
          insertTabReference(selectedTab);
        }
        return;
      }
      
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowTabDropdown(false);
        atSymbolPosition.current = null;
        return;
      }
    }
    
    // Normal send behavior
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Insert tab reference into textarea
  const insertTabReference = (tab: TabInfo) => {
    if (atSymbolPosition.current === null || !textareaRef.current) return;
    
    const beforeAt = inputValue.substring(0, atSymbolPosition.current);
    const afterCursor = inputValue.substring(textareaRef.current.selectionStart);
    const reference = `@{${tab.id}}`;
    
    const newValue = `${beforeAt}${reference}${afterCursor}`;
    setInputValue(newValue);
    setShowTabDropdown(false);
    atSymbolPosition.current = null;
    
    // Focus back on textarea
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const cursorPos = beforeAt.length + reference.length;
        textareaRef.current.setSelectionRange(cursorPos, cursorPos);
      }
    }, 0);
  };

  // Handle tab selection from dropdown
  const handleTabSelect = (tab: TabInfo) => {
    insertTabReference(tab);
  };

  // Close dropdown
  const handleCloseDropdown = () => {
    setShowTabDropdown(false);
    atSymbolPosition.current = null;
  };



  // Handle input changes in textarea
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart;
    setInputValue(newValue);

    // Check if we're typing after an @ symbol
    if (showTabDropdown) {
      // Find the @ symbol position
      const textBeforeCursor = newValue.substring(0, cursorPos);
      const lastAtIndex = textBeforeCursor.lastIndexOf('@');
      
      if (lastAtIndex !== -1 && lastAtIndex === atSymbolPosition.current) {
        // Extract filter text after @
        const filterText = textBeforeCursor.substring(lastAtIndex + 1);
        setTabQuery(filterText);
      } else {
        // @ was deleted or cursor moved away
        setShowTabDropdown(false);
        atSymbolPosition.current = null;
      }
    } else {
      // Check if user just typed @
      if (newValue.endsWith('@') && cursorPos > 0) {
        atSymbolPosition.current = cursorPos - 1;
        setShowTabDropdown(true);
        setTabQuery('');
        setSelectedIndex(0);
        // Calculate dropdown position
        calculateDropdownPosition();
      }
    }
  };

  // Calculate dropdown position using fixed positioning (relative to viewport)
  // This ensures the dropdown is not clipped by parent containers
  const calculateDropdownPosition = () => {
    if (!textareaRef.current) return;
    
    const textarea = textareaRef.current;
    const textareaRect = textarea.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    
    // Dropdown dimensions
    const dropdownMaxHeight = 300;
    const dropdownWidth = 400;
    
    // Determine if we should position above or below
    const spaceBelow = viewportHeight - textareaRect.bottom;
    const spaceAbove = textareaRect.top;
    
    // Lock direction based on available space
    const shouldShowAbove = spaceBelow < dropdownMaxHeight && spaceAbove >= dropdownMaxHeight;
    
    // Calculate fixed position (relative to viewport)
    let top = shouldShowAbove 
      ? textareaRect.top - dropdownMaxHeight - 8
      : textareaRect.bottom + 8;
    
    let left = textareaRect.left;
    
    // Check if dropdown would overflow right edge of viewport
    if (left + dropdownWidth > viewportWidth - 16) {
      left = Math.max(0, viewportWidth - dropdownWidth - 16);
    }
    
    setDropdownPosition({ top, left });
  };

  // Render content with styled tab chips
  const renderContentWithChips = () => {
    if (!inputValue) return null;

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let matchIndex = 0;

    const pattern = new RegExp(TAB_REFERENCE_PATTERN.source, 'g');
    let match;
    while ((match = pattern.exec(inputValue)) !== null) {
      const tabId = parseInt(match[1], 10);
      const tab = resolvedTabs.get(tabId);
      
      // Add text before the match
      if (match.index > lastIndex) {
        parts.push(
          <span key={`text-${matchIndex}`}>
            {inputValue.substring(lastIndex, match.index)}
          </span>
        );
      }
      
      // Add chip
      if (tab) {
        parts.push(
          <span
            key={`chip-${matchIndex}`}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-blue-50 dark:bg-blue-900/20 
                       border border-blue-200 dark:border-blue-800 rounded-md
                       text-blue-700 dark:text-blue-300 text-[13px]
                       select-none cursor-default whitespace-nowrap"
            style={{ verticalAlign: 'text-bottom', display: 'inline-flex', lineHeight: '1.5', fontSize: '13px', margin: '0 2px' }}
            title={tab.url}
          >
            <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ verticalAlign: 'middle' }}>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            <span className="truncate max-w-[120px]">{tab.title}</span>
          </span>
        );
      } else {
        // Fallback to plain text if tab not resolved yet
        parts.push(
          <span key={`unresolved-${matchIndex}`} className="text-text-muted">
            @{tabId}
          </span>
        );
      }
      
      lastIndex = match.index + match[0].length;
      matchIndex++;
    }

    // Add remaining text
    if (lastIndex < inputValue.length) {
      parts.push(
        <span key="text-end">{inputValue.substring(lastIndex)}</span>
      );
    }

    return parts;
  };

  return (
    <div className="w-full bg-gradient-to-t from-surface-app via-surface-app to-transparent px-4 py-4 pt-8">
      <div className="max-w-4xl mx-auto">
        <div className="relative bg-surface-card rounded-2xl shadow-card hover:shadow-card-hover transition-all duration-200">
          {/* Attached images preview */}
          {attachedImages.length > 0 && (
            <div className="flex gap-2 px-4 pt-3 flex-wrap">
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
                               flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 
                               transition-opacity hover:bg-red-600"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          
          <div className="flex items-end gap-2">
            {/* Image upload button */}
            {supportsImages && (
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isLoading}
                className="ml-3 mb-3 p-2 rounded-xl
                           bg-transparent text-text-secondary
                           hover:bg-surface-hover hover:text-text-primary
                           disabled:opacity-30 disabled:cursor-not-allowed
                           transition-all duration-200"
                title="Upload image"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </button>
            )}
            
            {/* Input wrapper - textarea with overlay for chips */}
            <div className="relative flex-1">
              {/* Visible overlay with styled chips - positioned underneath textarea */}
              <div
                ref={overlayRef}
                className="absolute top-0 left-0 right-0 bottom-0 w-full text-text-primary 
                           whitespace-pre-wrap break-words pointer-events-none
                           box-border z-0"
                style={{ 
                  paddingLeft: supportsImages ? '8px' : '16px',
                  paddingRight: '56px',
                  paddingTop: '16px',
                  paddingBottom: '16px',
                  lineHeight: '1.5',
                  fontSize: '15px',
                  fontFamily: 'inherit',
                  textIndent: '0',
                  textAlign: 'left',
                  letterSpacing: 'normal',
                  wordSpacing: 'normal',
                }}
                aria-hidden="true"
              >
                {inputValue ? renderContentWithChips() : (
                  <span className="text-text-muted">
                    {hasModel ? (supportsImages ? "Send a message or upload an image..." : "Send a message...") : "No model available..."}
                  </span>
                )}
              </div>
              
              {/* Invisible textarea for input handling - positioned over overlay */}
              <textarea
                ref={textareaRef}
                value={inputValue}
                onChange={handleChange}
                onKeyDown={handleKeyPress}
                placeholder={hasModel ? (supportsImages ? "Send a message or upload an image..." : "Send a message...") : "No model available..."}
                disabled={isLoading || !hasModel}
                rows={1}
                className="relative w-full bg-transparent
                           placeholder-transparent focus:outline-none resize-none 
                           disabled:opacity-50 disabled:cursor-not-allowed
                           box-border z-10"
                style={{ 
                  color: 'transparent',
                  WebkitTextFillColor: 'transparent',
                  caretColor: 'var(--text-primary)', 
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
                  padding: '0',
                  paddingTop: '16px',
                  paddingBottom: '16px',
                  paddingLeft: supportsImages ? '8px' : '16px',
                  paddingRight: '56px',
                  textIndent: '0',
                  textAlign: 'left',
                }}
              />
            </div>
            
            {/* Send/Stop Button */}
            <button
              onClick={isLoading ? onStopMessage : handleSend}
              disabled={!isLoading && (!inputValue.trim() && attachedImages.length === 0)}
              className="absolute right-3 bottom-3 p-2 rounded-xl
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
          
          {/* Tab Dropdown - positioned at relative container level */}
          {showTabDropdown && (
            <TabDropdown
              tabs={availableTabs}
              filter={tabQuery}
              selectedIndex={selectedIndex}
              position={dropdownPosition}
              onSelect={handleTabSelect}
              onClose={handleCloseDropdown}
              isLoading={isFetchingTabs}
            />
          )}
          
          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImageSelect}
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

export default InputArea;
