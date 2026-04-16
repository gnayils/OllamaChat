import React, { useState, useRef, useEffect } from 'react';
import type { OllamaModel } from '../types';

interface HeaderProps {
  models: OllamaModel[];
  selectedModel: string;
  onModelChange: (model: string) => void;
  isLoading: boolean;
  thinkingEnabled: boolean;
  onThinkingToggle: (enabled: boolean) => void;
  webSearchEnabled: boolean;
  onWebSearchToggle: (enabled: boolean) => void;
  supportsTools: boolean;
}

const Header: React.FC<HeaderProps> = ({ 
  models, 
  selectedModel, 
  onModelChange, 
  isLoading, 
  thinkingEnabled, 
  onThinkingToggle,
  webSearchEnabled,
  onWebSearchToggle,
  supportsTools,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (model: string) => {
    onModelChange(model);
    setIsOpen(false);
  };
  return (
    <header className="w-full h-[60px] bg-[#fafafa] border-b border-[#e5e5e5] px-4 flex items-center justify-between sticky top-0 z-50">
      {/* Left: Logo */}
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#10a37f] to-[#0d8a6a] flex items-center justify-center shadow-sm">
          <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
        </div>
        <span className="text-lg font-semibold text-[#0d0d0d] tracking-tight">Ollama Chat</span>
      </div>
      
      {/* Right: Thinking Toggle + Web Search Toggle + Model Selector */}
      <div className="flex items-center gap-3">
        {/* Thinking Toggle */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onThinkingToggle(!thinkingEnabled)}
            className={`px-3 py-1.5 text-sm font-medium transition-all border rounded-md
              ${thinkingEnabled 
                ? 'bg-[#10a37f] text-white border-[#10a37f] hover:bg-[#0d8a6a]' 
                : 'bg-transparent text-[#6e6e80] border-[#e5e5e5] hover:bg-gray-50'
              }`}
          >
            Thinking
          </button>
        </div>
        
        {/* Web Search Toggle - Only show if model supports tools */}
        {supportsTools && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => onWebSearchToggle(!webSearchEnabled)}
              className={`px-3 py-1.5 text-sm font-medium transition-all border rounded-md flex items-center gap-1.5
                ${webSearchEnabled 
                  ? 'bg-[#10a37f] text-white border-[#10a37f] hover:bg-[#0d8a6a]' 
                  : 'bg-transparent text-[#6e6e80] border-[#e5e5e5] hover:bg-gray-50'
                }`}
              title="Enable web search to get up-to-date information"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              Web Search
            </button>
          </div>
        )}
        
        {/* Model Selector */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => !isLoading && setIsOpen(!isOpen)}
            disabled={isLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-transparent border border-[#e5e5e5] rounded-lg text-sm font-medium text-[#0d0d0d]
                       hover:border-[#d0d0d0] hover:bg-white/50 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span className="max-w-[120px] truncate">
              {isLoading ? 'Loading...' : selectedModel || 'Select model'}
            </span>
            <svg 
              className={`w-3.5 h-3.5 text-[#6e6e80] transition-transform ${isOpen ? 'rotate-180' : ''}`} 
              fill="none" 
              stroke="currentColor" 
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          
          {/* Dropdown Menu */}
          {isOpen && (
            <div className="absolute right-0 top-full mt-1 w-48 bg-white border border-[#e5e5e5] rounded-lg shadow-lg overflow-hidden z-50 animate-fade-in">
              <div className="max-h-60 overflow-y-auto py-1">
                {isLoading ? (
                  <div className="px-3 py-2 text-sm text-[#6e6e80]">Loading models...</div>
                ) : (
                  models.map((model) => (
                    <button
                      key={model.name}
                      onClick={() => handleSelect(model.name)}
                      className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                        selectedModel === model.name
                          ? 'bg-[#10a37f] text-white'
                          : 'text-[#0d0d0d] hover:bg-gray-50'
                      }`}
                    >
                      {model.name}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
