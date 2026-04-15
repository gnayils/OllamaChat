import React from 'react';
import type { OllamaModel } from '../types';

interface HeaderProps {
  models: OllamaModel[];
  selectedModel: string;
  onModelChange: (model: string) => void;
  isLoading: boolean;
  thinkingEnabled: boolean;
  onThinkingToggle: (enabled: boolean) => void;
}

const Header: React.FC<HeaderProps> = ({ models, selectedModel, onModelChange, isLoading, thinkingEnabled, onThinkingToggle }) => {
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
      
      {/* Right: Thinking Toggle + Model Selector */}
      <div className="flex items-center gap-3">
        {/* Thinking Toggle */}
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <div className="relative">
              <input
                type="checkbox"
                checked={thinkingEnabled}
                onChange={(e) => onThinkingToggle(e.target.checked)}
                className="sr-only"
              />
              <div className={`block w-10 h-6 rounded-full transition-colors ${
                thinkingEnabled ? 'bg-[#10a37f]' : 'bg-gray-300'
              }`}></div>
              <div className={`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${
                thinkingEnabled ? 'translate-x-4' : 'translate-x-0'
              }`}></div>
            </div>
            <span className="text-sm font-medium text-[#0d0d0d]">Thinking</span>
          </label>
        </div>
        
        {/* Model Selector */}
        <div className="relative">
          <select
            id="model-select"
            value={selectedModel}
            onChange={(e) => onModelChange(e.target.value)}
            disabled={isLoading}
            className="appearance-none px-4 py-2 pr-10 bg-white border border-[#e5e5e5] rounded-xl text-sm font-medium text-[#0d0d0d]
                       focus:outline-none focus:ring-2 focus:ring-[#10a37f]/20 focus:border-[#10a37f]
                       disabled:opacity-50 disabled:cursor-not-allowed
                       hover:border-[#d0d0d0] hover:bg-gray-50 transition-all cursor-pointer
                       shadow-sm"
          >
            {isLoading ? (
              <option value="">Loading models...</option>
            ) : (
              <>
                <option value="" disabled>Select model</option>
                {models.map((model) => (
                  <option key={model.name} value={model.name}>
                    {model.name}
                  </option>
                ))}
              </>
            )}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3">
            <svg className="w-4 h-4 text-[#6e6e80]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
