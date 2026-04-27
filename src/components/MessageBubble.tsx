import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Message } from '../types';

interface MessageBubbleProps {
  message: Message;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({ message }) => {
  const isUser = message.role === 'user';
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const hasThinkingBlocks = message.thinkingBlocks && message.thinkingBlocks.filter(b => b.content.trim()).length > 0;
  const hasToolProgress = message.tool_progress && message.tool_progress.length > 0;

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

  // Build timeline-ordered sections
  const renderSections = () => {
    if (isUser || (!hasThinkingBlocks && !hasToolProgress)) {
      return null;
    }

    const sections: Array<{ type: 'thinking' | 'tool', round: number, subOrder: number, content: any }> = [];
    
    // Add thinking blocks
    if (hasThinkingBlocks) {
      for (const block of message.thinkingBlocks!) {
        // Skip empty thinking blocks
        if (!block.content.trim()) continue;
        // Thinking blocks come before tool calls in the same round
        sections.push({ type: 'thinking', round: block.round, subOrder: 0, content: block });
      }
    }
    
    // Add tool progress blocks - tool calls happen after thinking in each round
    if (hasToolProgress) {
      for (const toolBlock of message.tool_progress!) {
        // Tool calls occur after thinking in the same round, so subOrder = 1
        sections.push({ type: 'tool', round: toolBlock.round, subOrder: 1, content: toolBlock });
      }
    }
    
    // Sort by round number first, then subOrder to maintain timeline order
    sections.sort((a, b) => {
      if (a.round !== b.round) return a.round - b.round;
      return a.subOrder - b.subOrder;
    });
    
    return sections.map((section) => {
      if (section.type === 'thinking') {
        const block = section.content;
        const key = `thinking-${block.round}`;
        const isExpanded = expandedSections.has(key);
        const isStreaming = !block.isComplete;
        
        return (
          <div key={key} className="mb-4">
            <button
              onClick={() => toggleSection(key)}
              className={`flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer
                ${isStreaming ? 'text-chat-accent animate-pulse' : 'text-chat-secondary hover:text-chat-accent'}`}
            >
              <svg
                className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
              <span>
                Thinking
              </span>
            </button>
            
            {isExpanded && (
              <div className="mt-3 pl-4 border-l-2 border-chat-border ml-2">
                <div className="text-[14px] leading-relaxed text-chat-secondary whitespace-pre-wrap">
                  {block.content}
                </div>
              </div>
            )}
          </div>
        );
      } else if (section.type === 'tool') {
        const toolBlock = section.content;
        const key = `tool-calls-${toolBlock.round}`;
        const isExpanded = expandedSections.has(key);
        // Check if any tool call is still in progress (has call but no result yet)
        const isStreaming = toolBlock.entries.some((entry: any, idx: number, arr: any[]) => {
          if (entry.type === 'call') {
            // Check if there's a corresponding result entry after this call
            const hasResult = arr.slice(idx).some((e: any) => e.type === 'result' && e.toolName === entry.toolName);
            return !hasResult;
          }
          return false;
        });
        
        return (
          <div key={key} className="mb-4">
            <button
              onClick={() => toggleSection(key)}
              className={`flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer
                ${isStreaming ? 'text-chat-accent animate-pulse' : 'text-chat-secondary hover:text-chat-accent'}`}
            >
              <svg
                className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
              <span>
                Searching
              </span>
            </button>
            
            {isExpanded && (
              <div className="mt-3 pl-4 border-l-2 border-chat-border ml-2">
                <div className="text-[13px] leading-relaxed font-mono whitespace-pre-wrap break-words text-chat-secondary">
                  {toolBlock.entries.map((entry: any, idx: number) => {
                    if (entry.type === 'call') {
                      const query = entry.args?.query as string || '';
                      return (
                        <div key={idx} className="mb-2">
                          <div className="pl-2 break-all">Search : {query}</div>
                        </div>
                      );
                    } else if (entry.type === 'result') {
                      return (
                        <div key={idx} className="mb-2">
                          {entry.error ? (
                            <div className="pl-2 text-red-600 dark:text-red-400 break-words">Error: {entry.error}</div>
                          ) : (
                            <div className="pl-2 break-words">{entry.result}</div>
                          )}
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
              </div>
            )}
          </div>
        );
      }
      return null;
    });
  };

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-6 animate-fade-in`}>
      {/* Message Content */}
      <div className={`max-w-[100%] ${isUser ? 'order-1' : 'order-2'}`}>
        <div className={`${isUser ? 'ml-auto' : ''}`}>
          <div
            className={`rounded-2xl px-5 py-3.5 ${
              isUser
                ? 'bg-chat-bg text-chat-accent rounded-br-md shadow-md'
                : 'bg-transparent text-chat-accent rounded-bl-md'
            }`}
          >
            {/* Images for user messages */}
            {isUser && message.images && message.images.length > 0 && (
              <div className="mb-3 flex gap-2 flex-wrap">
                {message.images.map((img, index) => (
                  <img
                    key={index}
                    src={`data:image/jpeg;base64,${img}`}
                    alt={`Uploaded image ${index + 1}`}
                    className="max-w-[200px] max-h-[200px] rounded-lg object-cover border-2 border-white/30 dark:border-gray-700"
                  />
                ))}
              </div>
            )}
            
            {/* Timeline-ordered sections (thinking and tool calls) */}
            {!isUser && renderSections()}
            
            {/* Main Content */}
            <div className={`text-[15px] leading-relaxed ${isUser ? 'markdown-content' : 'markdown-content'}`}>
              {isUser ? (
                <p className="whitespace-pre-wrap mb-2">{message.content}</p>
              ) : (
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
                    table: ({ children }) => (
                      <div className="overflow-x-auto my-4">
                        <table className="border-collapse border border-chat-border min-w-full">
                          {children}
                        </table>
                      </div>
                    ),
                    thead: ({ children }) => (
                      <thead className="bg-gray-100 dark:bg-gray-700">{children}</thead>
                    ),
                    th: ({ children }) => (
                      <th className="border border-chat-border px-4 py-2 text-left font-semibold">{children}</th>
                    ),
                    tr: ({ children }) => (
                      <tr className="hover:bg-gray-50 dark:hover:bg-gray-800">{children}</tr>
                    ),
                    td: ({ children }) => (
                      <td className="border border-chat-border px-4 py-2">{children}</td>
                    ),
                    code: ({ children }) => (
                      <code className="bg-black/[0.06] dark:bg-white/[0.1] px-1.5 py-0.5 rounded-md text-sm font-mono inline-block">
                        {children}
                      </code>
                    ),
                    pre: ({ children }) => (
                      <pre className="bg-gray-50 dark:bg-gray-800 p-4 rounded-xl my-3 overflow-x-auto border border-black/5 dark:border-white/10">
                        {children}
                      </pre>
                    ),
                  }}
                >
                  {message.content}
                </ReactMarkdown>
              )}
            </div>
            
            </div>
        </div>
      </div>
    </div>
  );
};

export default MessageBubble;
