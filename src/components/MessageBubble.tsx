import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Message } from '../types';

interface MessageBubbleProps {
  message: Message;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({ message }) => {
  const isUser = message.role === 'user';
  const [showThinking, setShowThinking] = useState(false);
  const hasThinking = message.thinking && message.thinking.length > 0;
  const isThinkingComplete = message.content && message.content.length > 0;
  const hasToolProgress = message.tool_progress && message.tool_progress.length > 0;

  const renderToolArgs = (args: Record<string, unknown>) => {
    if (args.query && typeof args.query === 'string') {
      return args.query;
    }
    return null;
  };

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-6 animate-fade-in`}>
      {/* Message Content */}
      <div className={`max-w-[75%] ${isUser ? 'order-1' : 'order-2'}`}>
        <div className={`${isUser ? 'ml-auto' : ''}`}>
          <div className="w-fit">
            <div
              className={`rounded-2xl px-5 py-3.5 ${
                isUser
                  ? 'bg-[#10a37f] text-white rounded-br-md shadow-md'
                  : 'bg-transparent text-[#0d0d0d] rounded-bl-md'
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
                    className="max-w-[200px] max-h-[200px] rounded-lg object-cover border-2 border-white/30"
                  />
                ))}
              </div>
            )}
            
            {/* Thinking Process Section */}
            {!isUser && hasThinking && (
              <div className="mb-4">
                <button
                  onClick={() => setShowThinking(!showThinking)}
                  className="flex items-center gap-2 text-sm font-medium text-[#6e6e80] hover:text-[#10a37f] transition-colors cursor-pointer"
                >
                  <svg
                    className={`w-4 h-4 transition-transform ${showThinking ? 'rotate-90' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                  <span>
                    {isThinkingComplete ? 'Thought process' : 'Thinking...'}
                  </span>
                  {!isThinkingComplete && (
                    <span className="inline-block w-2 h-2 bg-[#10a37f] rounded-full animate-pulse"></span>
                  )}
                </button>
                
                {showThinking && (
                  <div className="mt-3 pl-4 border-l-2 border-[#e5e5e5] ml-2">
                    {/* Tool Progress Section */}
                    {hasToolProgress && message.tool_progress && (
                      <div className="mb-3 space-y-2">
                        {message.tool_progress.map((tool, index) => (
                          <div key={index} className="flex items-start gap-2">
                            <div className="flex-shrink-0 mt-0.5">
                              {tool.status === 'running' && (
                                <svg className="w-4 h-4 animate-spin text-[#10a37f]" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                </svg>
                              )}
                              {tool.status === 'completed' && (
                                <svg className="w-4 h-4 text-[#10a37f]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                </svg>
                              )}
                              {tool.status === 'error' && (
                                <svg className="w-4 h-4 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium text-[#0d0d0d] capitalize">
                                {tool.name === 'web_search' ? 'Web Search' : tool.name}
                              </div>
                              {renderToolArgs(tool.args) && (
                                <div className="text-xs text-[#6e6e80] mt-0.5 truncate">
                                  {renderToolArgs(tool.args)}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    
                    {/* Thinking text */}
                    <div className="text-[14px] leading-relaxed text-[#6e6e80] whitespace-pre-wrap">
                      {message.thinking}
                    </div>
                  </div>
                )}
              </div>
            )}
            
            {/* Main Content */}
            <div className={`text-[15px] leading-relaxed ${isUser ? 'markdown-content' : 'markdown-content'}`}>
              {isUser ? (
                <p className="whitespace-pre-wrap mb-2">{message.content}</p>
              ) : (
                <ReactMarkdown
                  components={{
                    p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
                    code: ({ children }) => (
                      <code className="bg-[rgba(0,0,0,0.06)] px-1.5 py-0.5 rounded-md text-sm font-mono inline-block">
                        {children}
                      </code>
                    ),
                    pre: ({ children }) => (
                      <pre className="bg-[#f7f7f8] p-4 rounded-xl my-3 overflow-x-auto border border-[rgba(0,0,0,0.05)]">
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
    </div>
  );
};

export default MessageBubble;
