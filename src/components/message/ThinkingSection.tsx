import React from 'react';
import type { ThinkingBlock } from '../../types';
import MessageSection from './MessageSection';

interface ThinkingSectionProps {
  block: ThinkingBlock;
  isExpanded: boolean;
  onToggle: () => void;
}

const ThinkingSection: React.FC<ThinkingSectionProps> = ({ block, isExpanded, onToggle }) => (
  <MessageSection label="Thinking" isStreaming={!block.isComplete} isExpanded={isExpanded} onToggle={onToggle}>
    <div className="text-[14px] leading-relaxed text-text-secondary whitespace-pre-wrap">
      {block.content}
    </div>
  </MessageSection>
);

export default ThinkingSection;