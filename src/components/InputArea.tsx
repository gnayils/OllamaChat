import React, { useState, type KeyboardEvent, useEffect, useRef } from 'react';

interface InputAreaProps {
  onSendMessage: (message: string) => void;
  isLoading: boolean;
}

const InputArea: React.FC<InputAreaProps> = ({ onSendMessage, isLoading }) => {
  const [inputValue, setInputValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [inputValue]);

  const handleSend = () => {
    const trimmedValue = inputValue.trim();
    if (trimmedValue && !isLoading) {
      onSendMessage(trimmedValue);
      setInputValue('');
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
    <div className="w-full bg-gradient-to-t from-white via-white to-transparent px-4 py-4 pt-8">
      <div className="max-w-4xl mx-auto">
        <div className="relative bg-white rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.08)] 
                         hover:shadow-[0_2px_12px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.12)] 
                         transition-all duration-200">
          <textarea
            ref={textareaRef}
            value={inputValue}
            onChange={handleChange}
            onKeyDown={handleKeyPress}
            placeholder="Send a message..."
            disabled={isLoading}
            rows={1}
            className="w-full px-4 py-4 pr-14 bg-transparent text-[15px] text-[#0d0d0d] 
                       placeholder-[#6e6e80]
                       focus:outline-none
                       disabled:opacity-50 disabled:cursor-not-allowed
                       resize-none min-h-[56px] max-h-[200px]
                       leading-relaxed"
            style={{ height: 'auto' }}
          />
          
          {/* Send Button */}
          <button
            onClick={handleSend}
            disabled={!inputValue.trim() || isLoading}
            className="absolute right-3 bottom-3 p-2 rounded-xl
                       bg-[#10a37f] text-white
                       hover:bg-[#0d8a6a] 
                       disabled:opacity-30 disabled:hover:bg-[#10a37f] disabled:cursor-not-allowed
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
        
        {/* Footer hint */}
        <p className="text-xs text-[#6e6e80] text-center mt-3">
          Ollama Chat can make mistakes. Consider checking important information.
        </p>
      </div>
    </div>
  );
};

export default InputArea;
