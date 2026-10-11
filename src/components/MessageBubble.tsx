import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Message } from '../types';
import { formatFileSize } from '../utils/textFileProcessor';


interface MessageBubbleProps {
  message: Message;
  isLoading?: boolean;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({ message, isLoading }) => {
  const isUser = message.role === 'user';
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const hasThinkingBlocks = message.thinkingBlocks && message.thinkingBlocks.filter(b => b.content.trim()).length > 0;
  const hasToolProgress = message.tool_progress && message.tool_progress.length > 0;
  const hasReferencedTabs = message.referencedTabs && message.referencedTabs.length > 0;
  const hasReferencedPdfs = message.referencedPdfs && message.referencedPdfs.length > 0;
  const hasReferencedTextFiles = message.referencedTextFiles && message.referencedTextFiles.length > 0;
  const hasRetrievedContext = message.retrievedContext && message.retrievedContext.length > 0;
  const isContextExpanded = expandedSections.has('retrieved-context');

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
              <span>
                Thinking
              </span>
            </button>
            
            {isExpanded && (
              <div className="mt-3 pl-4 border-l-2 border-border-primary ml-2">
                <div className="text-[14px] leading-relaxed text-text-secondary whitespace-pre-wrap">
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
              <span>
                Searching
              </span>
            </button>
            
            {isExpanded && (
              <div className="mt-3 pl-4 border-l-2 border-border-primary ml-2">
                <div className="text-[13px] leading-relaxed font-mono whitespace-pre-wrap break-words text-text-secondary">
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
                            <div className="pl-2 text-status-error-text break-words">Error: {entry.error}</div>
                          ) : (
                            <div className="pl-2 break-words">
                              {entry.result.split('\n').map((line: string, lineIdx: number) => {
                                // Check if this line contains a URL
                                const urlMatch = line.match(/^(URL:\s*)(https?:\/\/[^\s]+)$/);
                                if (urlMatch) {
                                  return (
                                    <div key={lineIdx}>
                                      <span>{urlMatch[1]}</span>
                                      <a
                                        href={urlMatch[2]}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-blue-600 hover:text-blue-800 underline cursor-pointer"
                                      >
                                        {urlMatch[2]}
                                      </a>
                                    </div>
                                  );
                                }
                                return <div key={lineIdx}>{line}</div>;
                              })}
                            </div>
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
            className={`rounded-2xl px-4 py-4 ${
              isUser
                ? 'bg-surface-header text-text-primary rounded-br-md shadow-md'
                : 'bg-transparent text-text-primary rounded-bl-md'
            }`}
          >
            {/* Referenced tabs indicator */}
            {isUser && hasReferencedTabs && (
              <div className="mb-3 flex flex-wrap gap-2">
                {message.referencedTabs!.map((tab) => (
                  <div
                    key={tab.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-gray-900/20 
                               border border-gray-200 dark:border-gray-800 rounded-lg
                               text-gray-700 dark:text-gray-300 text-xs"
                    title={tab.url}
                  >
                    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                    </svg>
                    <span className="truncate max-w-[200px]">{tab.title}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Referenced PDFs indicator */}
            {isUser && hasReferencedPdfs && (
              <div className="mb-3 flex flex-wrap gap-2">
                {message.referencedPdfs!.map((pdf, index) => (
                  <div
                    key={index}
                    className="inline-flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-gray-900/20 
                               border border-gray-200 dark:border-gray-800 rounded-lg
                               text-gray-700 dark:text-gray-300 text-xs"
                    title={pdf.name}
                  >
                    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                    </svg>
                    <span className="truncate max-w-[200px]">
                      {pdf.name}
                      <span className="text-xs opacity-75 ml-1">({pdf.pageCount}p)</span>
                    </span>
                    {pdf.indexed && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded border border-gray-200 dark:border-gray-700 opacity-75">
                        {pdf.chunkCount} passages indexed
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Retrieved context indicator */}
            {isUser && (hasRetrievedContext || message.retrievalError) && (
              <div className="mb-3">
                {hasRetrievedContext && (
                  <div className="inline-flex flex-col gap-1 px-3 py-1.5 bg-gray-50 dark:bg-gray-900/20
                                  border border-gray-200 dark:border-gray-800 rounded-lg
                                  text-gray-700 dark:text-gray-300 text-xs">
                    <button
                      onClick={() => toggleSection('retrieved-context')}
                      className="flex items-center gap-2 cursor-pointer hover:text-gray-900 dark:hover:text-gray-100 transition-colors"
                      title="Show which passages were sent to the model"
                    >
                      <svg className={`w-3 h-3 flex-shrink-0 transition-transform ${isContextExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                      <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 10a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                      <span>
                        Answered from {message.retrievedContext!.length} retrieved passage{message.retrievedContext!.length === 1 ? '' : 's'}
                      </span>
                    </button>
                    {isContextExpanded && (
                      <ul className="flex flex-col gap-0.5 pl-[22px]">
                        {message.retrievedContext!.map((ref) => (
                          <li key={ref.chunkId} className="opacity-80">
                            {ref.docName} · page {ref.page} · {Math.round(ref.score * 100)}% match
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {message.retrievalError && (
                  <p className="mt-1 text-xs text-status-warning-text">{message.retrievalError}</p>
                )}
              </div>
            )}

            {/* Referenced Text Files indicator */}
            {isUser && hasReferencedTextFiles && (
              <div className="mb-3 flex flex-wrap gap-2">
                {message.referencedTextFiles!.map((file, index) => (
                  <div
                    key={index}
                    className="inline-flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-gray-900/20 
                               border border-gray-200 dark:border-gray-800 rounded-lg
                               text-gray-700 dark:text-gray-300 text-xs"
                    title={file.name}
                  >
                    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <span className="truncate max-w-[200px]">
                      {file.name}
                      <span className="text-xs opacity-75 ml-1">({formatFileSize(file.size)})</span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Images for user messages */}
            {isUser && message.images && message.images.length > 0 && (
              <div className="mb-3 flex gap-2 flex-wrap">
                {message.images.map((img, index) => (
                  <img
                    key={index}
                    src={`data:image/jpeg;base64,${img}`}
                    alt={`Uploaded image ${index + 1}`}
                    className="max-w-[200px] max-h-[200px] rounded-lg object-cover border-2 border-border-primary/30"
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
              ) : message.content || hasThinkingBlocks || hasToolProgress ? (
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:text-blue-800 underline cursor-pointer"
                      >
                        {children}
                      </a>
                    ),
                    p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
                    table: ({ children }) => (
                      <div className="overflow-x-auto my-4">
                        <table className="border-collapse border border-border-primary min-w-full">
                          {children}
                        </table>
                      </div>
                    ),
                    thead: ({ children }) => (
                      <thead className="bg-table-header-bg">{children}</thead>
                    ),
                    th: ({ children }) => (
                      <th className="border border-border-primary px-4 py-2 text-left font-semibold">{children}</th>
                    ),
                    tr: ({ children }) => (
                      <tr className="hover:bg-table-row-hover-bg">{children}</tr>
                    ),
                    td: ({ children }) => (
                      <td className="border border-border-primary px-4 py-2">{children}</td>
                    ),
                    code: ({ children }) => (
                      <code className="bg-code-inline-bg px-1.5 py-0.5 rounded-md text-sm font-mono inline-block">
                        {children}
                      </code>
                    ),
                    pre: ({ children }) => (
                      <pre className="bg-code-block-bg p-4 rounded-xl my-3 overflow-x-auto border border-code-block-border">
                        {children}
                      </pre>
                    ),
                  }}
                >
                  {message.content}
                </ReactMarkdown>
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
