import { useState, useCallback, useRef } from 'react';
import type { Message, SendMessageRequest, ThinkingBlock, Tool, ToolProgressBlock } from '../types';
import { runChatTurn } from '../services/chatTurn';
import { prepareTurnContext } from '../services/turnContext';
import { webSearchToolDefinition } from '../services/webSearch';
import { logger } from '../utils/logger';
import { createId } from '../utils/id';
import { errorMessage, isAbortError } from '../utils/errors';

export interface UseChatOptions {
  hostUrl?: string;
  /** Embedding model for local RAG. Retrieval is skipped when undefined. */
  embedModel?: string;
  /** Context window of the selected chat model, used to size injected excerpts. */
  contextLength?: number;
}

interface UseChatReturn {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
  sendMessage: (request: SendMessageRequest) => Promise<void>;
  clearMessages: () => void;
  stopGeneration: () => void;
}

export function useChat(options: UseChatOptions = {}): UseChatReturn {
  const { hostUrl, embedModel, contextLength } = options;
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // The active turn's signal is the only cancellation state: Stop and New Chat
  // abort it, and `runChatTurn` reads the same signal. A per-turn controller
  // also means an old turn can never observe a newer turn's cancel.
  const cancelActiveTurn = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  const applyAssistantState = useCallback(
    (
      id: string,
      content: string | undefined,
      thinkingBlocks: ThinkingBlock[],
      toolProgressBlocks: ToolProgressBlock[]
    ) => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === id
            ? {
                ...msg,
                content: content ?? msg.content,
                thinkingBlocks: thinkingBlocks.length > 0 ? thinkingBlocks : undefined,
                tool_progress: toolProgressBlocks.length > 0 ? toolProgressBlocks : undefined,
              }
            : msg
        )
      );
    },
    []
  );

  const sendMessage = useCallback(async (request: SendMessageRequest) => {
    const { content, model, enableThinking, enableWebSearch, enablePageReading, images, pdfs, textFiles } = request;

    // Allow sending if there's content OR if there are attachments (images, PDFs, text files)
    const hasAttachments = (images && images.length > 0) || (pdfs && pdfs.length > 0) || (textFiles && textFiles.length > 0);
    if ((!content.trim() && !hasAttachments) || !model) {
      return;
    }

    // Created before context preparation so Stop also cancels an in-flight
    // retrieval, not only the stream.
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const turn = await prepareTurnContext({
      content,
      images,
      pdfs,
      textFiles,
      previousMessages: messages,
      embedModel,
      contextLength,
      hostUrl,
      signal: controller.signal,
    });

    if (turn.cancelled) {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      return;
    }

    setMessages((prev) => [...prev, ...turn.persistedMessages]);
    setIsLoading(true);
    setError(null);

    const assistantMessageId = createId('assistant');
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, assistantMessage]);

    const tools: Tool[] | undefined = enableWebSearch ? [webSearchToolDefinition] : undefined;

    try {
      const result = await runChatTurn(
        {
          model,
          conversationHistory: turn.conversationHistory,
          enableThinking,
          tools,
          // Page reading needs the search tool: without it there is nothing to read.
          readPages: enablePageReading === true && tools !== undefined,
          contextLength,
          hostUrl,
          signal: controller.signal,
        },
        (content, thinkingBlocks, toolProgressBlocks) => {
          applyAssistantState(assistantMessageId, content, thinkingBlocks, toolProgressBlocks);
        }
      );

      if (!controller.signal.aborted) {
        applyAssistantState(assistantMessageId, undefined, result.thinkingBlocks, result.toolProgressBlocks);
      }
    } catch (err) {
      // Don't show error if the stream was intentionally aborted (e.g., new chat)
      if (controller.signal.aborted || isAbortError(err)) {
        logger.log('[useChat] Stream was cancelled, not showing error');
        return;
      }

      setError(errorMessage(err, 'Failed to get response from Ollama'));
      logger.error('Chat error:', err);

      setMessages((prev) =>
        prev.filter((msg) => msg.id !== assistantMessageId || msg.content.length > 0)
      );
    } finally {
      setIsLoading(false);
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
    }
  }, [messages, hostUrl, embedModel, contextLength, applyAssistantState]);

  const clearMessages = useCallback(() => {
    cancelActiveTurn();
    setMessages([]);
    setError(null);
    setIsLoading(false);
  }, [cancelActiveTurn]);

  const stopGeneration = useCallback(() => {
    cancelActiveTurn();
    // Note: We don't clear messages here - just stop the streaming
    setIsLoading(false);
  }, [cancelActiveTurn]);

  return {
    messages,
    isLoading,
    error,
    sendMessage,
    clearMessages,
    stopGeneration,
  };
}
