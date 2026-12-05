import { useState, useCallback, useRef } from 'react';
import type { Message, Tool, ChatMessage, SendMessageRequest, RetrievedChunkRef } from '../types';
import { runChatTurn } from '../services/chatTurn';
import { webSearchToolDefinition } from '../services/webSearch';
import { processUserContext } from '../services/contextProcessor';
import { contextBudgetChars, formatRetrievedContext, retrieveContext } from '../services/rag/retrieve';
import { logger } from '../utils/logger';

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
  const isCancelledRef = useRef<boolean>(false);

  const sendMessage = useCallback(async (request: SendMessageRequest) => {
    const { content, model, enableThinking, enableWebSearch, images, pdfs, textFiles } = request;
    isCancelledRef.current = false;

    // Allow sending if there's content OR if there are attachments (images, PDFs, text files)
    const hasAttachments = (images && images.length > 0) || (pdfs && pdfs.length > 0) || (textFiles && textFiles.length > 0);
    if ((!content.trim() && !hasAttachments) || !model) {
      return;
    }

    // Process attachments (tabs, PDFs, text files)
    const contextResult = await processUserContext(content, pdfs, textFiles);

    const processedContent = contextResult.processedContent;
    const referencedTabs = contextResult.referencedTabs;
    const referencedPdfs = contextResult.referencedPdfs;
    const referencedTextFiles = contextResult.referencedTextFiles;

    // Context that is specific to this turn is never written to message state:
    // turn one's excerpts (and indexed-document notice) would otherwise still be
    // in the prompt when turn two asks about a different part of the document.
    const ephemeralSystemMessages: Message[] = [];
    const attachmentSystemMessages: Message[] = [];

    contextResult.systemMessages.forEach((ctxMsg, idx) => {
      const message: Message = {
        id: `ctx-${ctxMsg.source}-${Date.now()}-${idx}`,
        role: 'system',
        content: ctxMsg.content,
        timestamp: new Date(),
      };
      if (ctxMsg.ephemeral) {
        ephemeralSystemMessages.push(message);
      } else {
        attachmentSystemMessages.push(message);
      }
    });

    // Hoisted above retrieval so Stop also cancels an in-flight retrieval.
    const docIds = (pdfs ?? []).map(pdf => pdf.docId).filter((docId): docId is string => !!docId);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    let retrievedContext: RetrievedChunkRef[] | undefined;

    if (docIds.length > 0 && embedModel) {
      // With no question this turn, fall back to the previous user turn; if there
      // is none either, retrieveContext returns a head/tail document overview.
      const lastUserContent = [...messages].reverse().find(msg => msg.role === 'user')?.content ?? '';
      const effectiveQuery = processedContent.trim().length > 0 ? processedContent : lastUserContent;

      const outcome = await retrieveContext({
        docIds,
        query: effectiveQuery,
        embedModel,
        hostUrl,
        signal: controller.signal,
      });

      if (outcome.ok) {
        const formatted = formatRetrievedContext(outcome.chunks, contextBudgetChars(contextLength), {
          bestScore: outcome.bestScore,
          mode: outcome.mode,
          coverageWarning: outcome.coverageWarning,
          documentCount: outcome.documentCount,
        });
        retrievedContext = formatted.refs.length > 0 ? formatted.refs : undefined;
        ephemeralSystemMessages.push({
          id: `ctx-rag-${Date.now()}`,
          role: 'system',
          content: formatted.text,
          timestamp: new Date(),
        });
        logger.log(
          '[useChat] Injected',
          formatted.refs.length,
          `excerpt(s) (${outcome.mode}),`,
          formatted.usedChars,
          'chars'
        );
      } else {
        logger.warn('[useChat] Retrieval unavailable, sent without context:', outcome.message);
      }
    }

    if (isCancelledRef.current || controller.signal.aborted) {
      abortControllerRef.current = null;
      return;
    }

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: processedContent,
      images: images && images.length > 0 ? images : undefined,
      timestamp: new Date(),
      referencedTabs: referencedTabs.length > 0 ? referencedTabs : undefined,
      referencedPdfs: referencedPdfs.length > 0 ? referencedPdfs : undefined,
      referencedTextFiles: referencedTextFiles.length > 0 ? referencedTextFiles : undefined,
      retrievedContext,
    };

    // Add system messages and user message to state
    setMessages((prev) => [...prev, ...attachmentSystemMessages, userMessage]);
    setIsLoading(true);
    setError(null);

    const assistantMessageId = (Date.now() + 1).toString();
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, assistantMessage]);

    const tools: Tool[] | undefined = enableWebSearch ? [webSearchToolDefinition] : undefined;

    // Build conversation history from persisted messages plus this turn's
    // documented notice and retrieved excerpts, which live only in the request.
    const conversationHistory: ChatMessage[] = messages
      .concat(...attachmentSystemMessages)
      .concat(...ephemeralSystemMessages)
      .concat(userMessage)
      .map((msg) => ({
        role: msg.role,
        content: msg.content,
        images: msg.images,
        name: msg.name,
      }));

    logger.log('[useChat] Conversation history includes', attachmentSystemMessages.length, 'attachment context messages');

    try {
      const result = await runChatTurn(
        {
          model,
          conversationHistory,
          enableThinking,
          tools,
          hostUrl,
          signal: controller.signal,
          isCancelled: () => isCancelledRef.current,
        },
        (content, thinkingBlocks, toolProgressBlocks) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? {
                    ...msg,
                    content,
                    thinkingBlocks: thinkingBlocks.length > 0 ? thinkingBlocks : undefined,
                    tool_progress: toolProgressBlocks.length > 0 ? toolProgressBlocks : undefined,
                  }
                : msg
            )
          );
        }
      );

      if (!isCancelledRef.current) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? {
                  ...msg,
                  content: msg.content,
                  thinkingBlocks: result.thinkingBlocks.length > 0 ? result.thinkingBlocks : undefined,
                  tool_progress: result.toolProgressBlocks.length > 0 ? result.toolProgressBlocks : undefined,
                }
              : msg
          )
        );
      }
    } catch (err) {
      // Don't show error if the stream was intentionally aborted (e.g., new chat)
      if (isCancelledRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
        logger.log('[useChat] Stream was cancelled, not showing error');
        return;
      }

      const errorMessage = err instanceof Error
        ? err.message
        : 'Failed to get response from Ollama';

      setError(errorMessage);
      logger.error('Chat error:', err);

      setMessages((prev) =>
        prev.filter((msg) => msg.id !== assistantMessageId || msg.content.length > 0)
      );
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  }, [messages, hostUrl, embedModel, contextLength]);

  const clearMessages = useCallback(() => {
    isCancelledRef.current = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setMessages([]);
    setError(null);
    setIsLoading(false);
  }, []);

  const stopGeneration = useCallback(() => {
    isCancelledRef.current = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    // Note: We don't clear messages here - just stop the streaming
    setIsLoading(false);
  }, []);

  return {
    messages,
    isLoading,
    error,
    sendMessage,
    clearMessages,
    stopGeneration,
  };
}
