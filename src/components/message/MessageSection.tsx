import React from 'react';

interface MessageSectionProps {
  label: string;
  isStreaming: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const MessageSection: React.FC<MessageSectionProps> = ({ label, isStreaming, isExpanded, onToggle, children }) => (
  <div className="mb-4">
    <button
      onClick={onToggle}
      className={`flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer
        ${isStreaming ? 'text-text-primary animate-pulse' : 'text-text-secondary hover:text-text-primary'}`}
    >
      <svg
        className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
      </svg>
      <span>{label}</span>
    </button>

    {isExpanded && (
      <div className="mt-3 pl-4 border-l-2 border-border-primary ml-2">
        {children}
      </div>
    )}
  </div>
);

export default MessageSection;