import React, { useState, type KeyboardEvent, useEffect, useRef } from 'react';

interface InputAreaProps {
  onSendMessage: (message: string, images?: string[]) => void;
  isLoading: boolean;
  supportsImages: boolean;
  hasModel: boolean;
}

const InputArea: React.FC<InputAreaProps> = ({ onSendMessage, isLoading, supportsImages, hasModel }) => {
  const [inputValue, setInputValue] = useState('');
  const [attachedImages, setAttachedImages] = useState<Array<{ name: string; base64: string }>>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [inputValue]);

  // Auto-focus textarea when loading completes
  useEffect(() => {
    if (!isLoading && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isLoading]);

  // Clear attached images when switching to a model that doesn't support images
  useEffect(() => {
    if (!supportsImages && attachedImages.length > 0) {
      setAttachedImages([]);
    }
  }, [supportsImages, attachedImages.length]);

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

  const handleKeyPress = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value);
  };

  return (
    <div className="w-full bg-gradient-to-t from-white via-white to-transparent dark:from-[#202124] dark:via-[#202124] dark:to-transparent px-4 py-4 pt-8">
      <div className="max-w-4xl mx-auto">
        <div className="relative bg-white dark:bg-[#292A2D] rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.3),0_0_0_1px_rgba(255,255,255,0.08)]
                         hover:shadow-[0_2px_12px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.12)] dark:hover:shadow-[0_2px_12px_rgba(0,0,0,0.4),0_0_0_1px_rgba(255,255,255,0.12)]
                         transition-all duration-200">
          {/* Attached images preview */}
          {attachedImages.length > 0 && (
            <div className="flex gap-2 px-4 pt-3 flex-wrap">
              {attachedImages.map((img, index) => (
                <div key={index} className="relative group">
                  <img 
                    src={`data:image/jpeg;base64,${img.base64}`} 
                    alt={img.name}
                    className="w-16 h-16 object-cover rounded-lg border border-gray-200 dark:border-gray-600"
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
                           bg-transparent text-chat-secondary
                           hover:bg-gray-100 dark:hover:bg-[#38393B] hover:text-chat-accent
                           disabled:opacity-30 disabled:cursor-not-allowed
                           transition-all duration-200"
                title="Upload image"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </button>
            )}
            
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={handleChange}
              onKeyDown={handleKeyPress}
              placeholder={hasModel ? (supportsImages ? "Send a message or upload an image..." : "Send a message...") : "No model available..."}
              disabled={isLoading || !hasModel}
              rows={1}
              className="flex-1 py-4 pr-14 bg-transparent text-[15px] text-chat-accent 
                         placeholder-chat-secondary
                         focus:outline-none
                         disabled:opacity-50 disabled:cursor-not-allowed
                         resize-none min-h-[56px] max-h-[200px]
                         leading-relaxed"
              style={{ height: 'auto', paddingLeft: supportsImages ? '8px' : '16px' }}
            />
            
            {/* Send Button */}
            <button
              onClick={handleSend}
              disabled={(!inputValue.trim() && attachedImages.length === 0) || isLoading}
              className="absolute right-3 bottom-3 p-2 rounded-xl
                         bg-chat-accent text-white
                         hover:bg-[#1a1a1a] dark:bg-[#38393B] dark:hover:bg-[#4a4b4d] 
                         disabled:opacity-30 disabled:hover:bg-chat-accent disabled:cursor-not-allowed
                         transition-all duration-200 
                         shadow-sm hover:shadow-md"
            >
              {isLoading ? (
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                    fill="none"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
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
        <p className="text-xs text-chat-secondary text-center mt-3">
          Ollama Chat can make mistakes. Consider checking important information.
        </p>
      </div>
    </div>
  );
};

export default InputArea;
