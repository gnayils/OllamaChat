import { useState, useCallback, useRef } from 'react';
import { chatStream } from '../services/ollama';
import type { Message } from '../types';
import type { ChatMessage } from '../services/ollama';

interface UseChatReturn {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
  sendMessage: (content: string, model: string, enableThinking: boolean, images?: string[]) => Promise<void>;
  clearMessages: () => void;
}

export function useChat(): UseChatReturn {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(async (content: string, model: string, enableThinking: boolean, images?: string[]) => {
    if (!content.trim() || !model) {
      return;
    }

    // Add user message
    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: content.trim(),
      images: images && images.length > 0 ? images : undefined,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setIsLoading(true);
    setError(null);

    // Create assistant message placeholder
    const assistantMessageId = (Date.now() + 1).toString();
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, assistantMessage]);

    // Prepare chat history
    const chatHistory: ChatMessage[] = messages
      .concat(userMessage)
      .map((msg) => ({
        role: msg.role,
        content: msg.content,
        images: msg.images,
      }));

    try {
      // Create abort controller for cancellation
      abortControllerRef.current = new AbortController();

      let fullContent = '';
      let fullThinking = '';

      // Stream response
      for await (const response of chatStream({
        model,
        messages: chatHistory,
        stream: true,
        think: enableThinking,
      })) {
        // Capture thinking process
        if (response.message?.thinking) {
          fullThinking += response.message.thinking;
        }
        
        // Capture response content
        if (response.message?.content) {
          fullContent += response.message.content;
        }
        
        // Update assistant message with streaming content and thinking
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? { 
                  ...msg, 
                  content: fullContent,
                  thinking: fullThinking || undefined
                }
              : msg
          )
        );

        if (response.done) {
          break;
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error 
        ? err.message 
        : 'Failed to get response from Ollama';
      
      setError(errorMessage);
      console.error('Chat error:', err);

      // Remove empty assistant message on error
      setMessages((prev) =>
        prev.filter((msg) => msg.id !== assistantMessageId || msg.content.length > 0)
      );
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  }, [messages]);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return {
    messages,
    isLoading,
    error,
    sendMessage,
    clearMessages,
  };
}
