import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Message } from '../types';

interface MessageBubbleProps {
  message: Message;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({ message }) => {
  const isUser = message.role === 'user';
  const [showThinking, setShowThinking] = useState(false);
  const [showToolCalls, setShowToolCalls] = useState(false);
  const hasThinking = message.thinking && message.thinking.length > 0;
  const isThinkingComplete = message.content && message.content.length > 0;
  const hasToolProgress = message.tool_progress && message.tool_progress.length > 0;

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
                    <div className="text-[14px] leading-relaxed text-[#6e6e80] whitespace-pre-wrap">
                      {message.thinking}
                    </div>
                  </div>
                )}
              </div>
            )}
            
            {/* Tool Call Progress Section */}
            {!isUser && hasToolProgress && (
              <div className="mb-4">
                <button
                  onClick={() => setShowToolCalls(!showToolCalls)}
                  className="flex items-center gap-2 text-sm font-medium text-[#6e6e80] hover:text-[#10a37f] transition-colors cursor-pointer"
                >
                  <svg
                    className={`w-4 h-4 transition-transform ${showToolCalls ? 'rotate-90' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                  <span>
                    Tool Calls
                  </span>
                </button>
                
                {showToolCalls && (
                  <div className="mt-3 pl-4 border-l-2 border-[#e5e5e5] ml-2">
                    <div className="text-[13px] leading-relaxed font-mono whitespace-pre-wrap text-[#6e6e80]">
                      {message.tool_progress!.map((entry, index) => {
                        if (entry.type === 'call') {
                          return (
                            <div key={index} className="mb-2">
                              <div className="text-[#10a37f] font-semibold">Perform tool call:</div>
                              <div className="pl-2">{JSON.stringify({
                                tool: entry.toolName,
                                ...entry.args
                              }, null, 2)}</div>
                            </div>
                          );
                        } else if (entry.type === 'result') {
                          return (
                            <div key={index} className="mb-2">
                              <div className="text-[#10a37f] font-semibold">Tool call result:</div>
                              {entry.error ? (
                                <div className="pl-2 text-red-600">Error: {entry.error}</div>
                              ) : (
                                <div className="pl-2">{entry.result}</div>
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
