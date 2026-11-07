import React, { useState } from 'react';
import type { Message, ThinkingBlock, ToolProgressBlock } from '../types';
import MarkdownContent from './message/MarkdownContent';
import ReferencedAttachments from './message/ReferencedAttachments';
import ThinkingSection from './message/ThinkingSection';
import ToolProgressSection from './message/ToolProgressSection';

interface MessageBubbleProps {
  message: Message;
  isLoading?: boolean;
}

type TimelineSection =
  | { type: 'thinking'; round: number; block: ThinkingBlock }
  | { type: 'tool'; round: number; block: ToolProgressBlock };

// Thinking precedes tool calls within the same round.
const buildTimeline = (message: Message): TimelineSection[] => {
  const sections: TimelineSection[] = [
    ...(message.thinkingBlocks ?? [])
      .filter(block => block.content.trim())
      .map(block => ({ type: 'thinking' as const, round: block.round, block })),
    ...(message.tool_progress ?? [])
      .map(block => ({ type: 'tool' as const, round: block.round, block })),
  ];
  return sections.sort((a, b) =>
    a.round - b.round || (a.type === b.type ? 0 : a.type === 'thinking' ? -1 : 1)
  );
};

const MessageBubble: React.FC<MessageBubbleProps> = ({ message, isLoading }) => {
  const isUser = message.role === 'user';
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const hasThinkingBlocks = !!message.thinkingBlocks?.some(b => b.content.trim());
  const hasToolProgress = !!message.tool_progress?.length;

  const toggleSection = (key: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-6 animate-fade-in`}>
      <div className={`max-w-[100%] ${isUser ? 'order-1' : 'order-2'}`}>
        <div className={`${isUser ? 'ml-auto' : ''}`}>
          <div
            className={`rounded-2xl px-4 py-4 ${
              isUser
                ? 'bg-surface-header text-text-primary rounded-br-md shadow-md'
                : 'bg-transparent text-text-primary rounded-bl-md'
            }`}
          >
            {isUser && (
              <ReferencedAttachments
                message={message}
                isContextExpanded={expandedSections.has('retrieved-context')}
                onToggleContext={() => toggleSection('retrieved-context')}
              />
            )}

            {!isUser && buildTimeline(message).map((section) => {
              const key = section.type === 'thinking' ? `thinking-${section.round}` : `tool-calls-${section.round}`;
              return section.type === 'thinking' ? (
                <ThinkingSection
                  key={key}
                  block={section.block}
                  isExpanded={expandedSections.has(key)}
                  onToggle={() => toggleSection(key)}
                />
              ) : (
                <ToolProgressSection
                  key={key}
                  block={section.block}
                  isExpanded={expandedSections.has(key)}
                  onToggle={() => toggleSection(key)}
                />
              );
            })}

            <div className="text-[15px] leading-relaxed markdown-content">
              {isUser ? (
                <p className="whitespace-pre-wrap mb-2">{message.content}</p>
              ) : message.content || hasThinkingBlocks || hasToolProgress ? (
                <MarkdownContent content={message.content} />
              ) : isLoading ? (
                <div className="flex items-center gap-1 text-text-secondary animate-pulse">
                  <span className="w-2 h-2 bg-text-secondary rounded-full"></span>
                  <span className="w-2 h-2 bg-text-secondary rounded-full animation-delay-200"></span>
                  <span className="w-2 h-2 bg-text-secondary rounded-full animation-delay-400"></span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MessageBubble;