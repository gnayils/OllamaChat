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
  
  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-6 animate-fade-in`}>
      {/* Avatar */}
      {!isUser && (
        <div className="flex-shrink-0 mr-4">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#10a37f] to-[#0d8a6a] flex items-center justify-center shadow-md">
            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
        </div>
      )}

      {/* Message Content */}
      <div className={`max-w-[75%] ${isUser ? 'order-1' : 'order-2'}`}>
        <div
          className={`rounded-2xl px-5 py-3.5 ${
            isUser
              ? 'bg-[#10a37f] text-white rounded-br-md shadow-md'
              : 'bg-transparent text-[#0d0d0d] rounded-bl-md'
          }`}
        >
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
                  {isThinkingComplete ? '思考过程' : '思考中...'}
                </span>
                {!isThinkingComplete && (
                  <span className="inline-block w-2 h-2 bg-[#10a37f] rounded-full animate-pulse"></span>
                )}
              </button>
              
              {showThinking && (
                <div className="mt-3 pl-4 border-l-2 border-[#e5e5e5] ml-2">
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
              <p className="whitespace-pre-wrap">{message.content}</p>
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
        
        {/* Timestamp */}
        <div
          className={`text-xs mt-2 px-1 ${
            isUser ? 'text-[#6e6e80] text-right' : 'text-[#6e6e80]'
          }`}
        >
          {formatTime(message.timestamp)}
        </div>
      </div>

      {/* User Avatar */}
      {isUser && (
        <div className="flex-shrink-0 ml-4 order-3">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#667eea] to-[#764ba2] flex items-center justify-center shadow-md">
            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};

export default MessageBubble;
