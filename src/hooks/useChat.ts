import { useState, useCallback, useRef } from 'react';
import { chatStream } from '../services/ollama';
import type { Message, Tool, ToolCall, ToolProgressEntry, ToolProgressBlock, ThinkingBlock, ChatMessage, ReferencedTab, ReferencedPDF, ReferencedTextFile } from '../types';
import { executeToolCalls, shouldContinueToolCalling, getMaxToolRounds } from '../services/toolExecutor';
import { webSearchToolDefinition } from '../services/webSearch';
import { processTabReferences, hasTabReferences } from '../utils/tabContext';
import { sendExtensionMessage } from '../shared/messaging';
import type { TabInfo } from '../shared/messaging';

interface UseChatReturn {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
  sendMessage: (content: string, model: string, enableThinking: boolean, enableWebSearch?: boolean, images?: string[], pdfs?: Array<{ name: string; content: string; pageCount: number }>, textFiles?: Array<{ name: string; content: string; size: number }>) => Promise<void>;
  clearMessages: () => void;
  stopGeneration: () => void;
}

interface ChatRoundResult {
  thinkingBlocks: ThinkingBlock[];
  toolProgressBlocks: ToolProgressBlock[];
}

interface ChatRoundParams {
  model: string;
  conversationHistory: ChatMessage[];
  enableThinking: boolean;
  tools: Tool[] | undefined;
  hostUrl?: string;
  assistantMessageId: string;
  signal?: AbortSignal;
  isCancelled: () => boolean;
}

/**
 * Execute multi-round chat with tool calling support.
 * Handles streaming responses and tool execution loops.
 */
async function executeChatRounds(
  params: ChatRoundParams,
  updateMessage: (content: string, thinkingBlocks: ThinkingBlock[], toolProgressBlocks: ToolProgressBlock[]) => void
): Promise<ChatRoundResult> {
  const { model, conversationHistory: initialHistory, enableThinking, tools, hostUrl, signal, isCancelled } = params;

  let conversationHistory = [...initialHistory];
  let toolRound = 0;
  let toolProgressBlocks: ToolProgressBlock[] = [];
  let thinkingBlocks: ThinkingBlock[] = [];

  while (toolRound <= getMaxToolRounds()) {
    let toolCalls: ToolCall[] | undefined;
    let isDone = false;
    let currentThinking = '';
    let currentContent = '';
    const currentRound = toolRound;
    let currentToolEntries: ToolProgressEntry[] = [];

    // Stream response
    for await (const response of chatStream({
      model,
      messages: conversationHistory,
      stream: true,
      think: enableThinking,
      tools,
    }, hostUrl, signal)) {
      if (response.message?.thinking) {
        currentThinking += response.message.thinking;
      }

      if (response.message?.content) {
        currentContent += response.message.content;
      }

      if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
        toolCalls = response.message.tool_calls;
      }

      if (isCancelled()) {
        break;
      }

      const streamingThinkingBlocks = currentThinking
        ? [...thinkingBlocks.filter(b => b.round !== currentRound), { round: currentRound, content: currentThinking, isComplete: false }]
        : [...thinkingBlocks.filter(b => b.round !== currentRound)];

      updateMessage(currentContent, streamingThinkingBlocks, toolProgressBlocks);

      if (response.done) {
        isDone = true;
        if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
          toolCalls = response.message.tool_calls;
        }
        break;
      }
    }

    console.log('Stream ended. toolCalls:', toolCalls, 'isDone:', isDone);

    // No tool calls — finalize thinking and exit
    if (!toolCalls || toolCalls.length === 0) {
      if (currentThinking) {
        thinkingBlocks = thinkingBlocks.filter(b => b.round !== currentRound);
        thinkingBlocks.push({ round: currentRound, content: currentThinking, isComplete: true });
      }
      break;
    }

    if (isCancelled()) {
      break;
    }

    if (!shouldContinueToolCalling(toolRound)) {
      break;
    }

    console.log('Executing tool calls:', toolCalls);

    // Save completed thinking block
    thinkingBlocks = thinkingBlocks.filter(b => b.round !== currentRound);
    if (currentThinking.trim()) {
      thinkingBlocks.push({ round: currentRound, content: currentThinking, isComplete: true });
    }

    // Record tool calls
    for (const toolCall of toolCalls) {
      currentToolEntries.push({
        type: 'call',
        toolName: toolCall.function.name,
        args: toolCall.function.arguments,
      });
    }

    toolProgressBlocks = toolProgressBlocks.filter(b => b.round !== currentRound);
    toolProgressBlocks.push({ round: currentRound, entries: [...currentToolEntries] });

    toolRound++;

    conversationHistory.push({
      role: 'assistant',
      content: currentContent,
      tool_calls: toolCalls,
    });

    if (isCancelled()) {
      break;
    }

    updateMessage(currentContent, [...thinkingBlocks], [...toolProgressBlocks]);

    const toolResults = await executeToolCalls(toolCalls);
    console.log('Tool results:', toolResults);

    for (const result of toolResults) {
      currentToolEntries.push({
        type: 'result',
        toolName: result.name,
        result: result.error ? undefined : result.content,
        error: result.error,
      });

      conversationHistory.push({
        role: 'tool',
        name: result.name,
        content: result.error ? `Error: ${result.error}` : result.content,
      });
    }

    toolProgressBlocks = toolProgressBlocks.filter(b => b.round !== currentRound);
    toolProgressBlocks.push({ round: currentRound, entries: [...currentToolEntries] });

    currentContent = '';
    currentThinking = '';
    currentToolEntries = [];
  }

  return { thinkingBlocks, toolProgressBlocks };
}

/**
 * Format file size in human-readable format
 * @param bytes - File size in bytes
 * @returns Formatted size string (e.g., "2.3 KB")
 */
function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  
  const units = ['B', 'KB', 'MB', 'GB'];
  const unitIndex = Math.floor(Math.log(bytes) / Math.log(1024));
  const unitValue = bytes / Math.pow(1024, unitIndex);
  
  // Round to 1 decimal place
  const roundedValue = Math.round(unitValue * 10) / 10;
  
  return `${roundedValue} ${units[unitIndex]}`;
}

export function useChat(hostUrl?: string): UseChatReturn {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isCancelledRef = useRef<boolean>(false);

  const sendMessage = useCallback(async (content: string, model: string, enableThinking: boolean, enableWebSearch?: boolean, images?: string[], pdfs?: Array<{ name: string; content: string; pageCount: number }>, textFiles?: Array<{ name: string; content: string; size: number }>) => {
    isCancelledRef.current = false;

    if (!content.trim() || !model) {
      return;
    }

    // Process tab references if present
    let processedContent = content.trim();
    let tabSystemMessages: ChatMessage[] = [];
    let referencedTabs: ReferencedTab[] = [];
    
    if (hasTabReferences(content)) {
      console.log('[useChat] Detected tab references in content');
      // Fetch current tabs to resolve references
      try {
        const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({
          type: 'TAB_QUERY'
        });
        const availableTabs = response.tabs || [];
        console.log('[useChat] Fetched tabs from extension:', availableTabs.length);
        
        // Process tab references
        const result = processTabReferences(content, availableTabs);
        processedContent = result.cleanedContent;
        referencedTabs = result.referencedTabs;
        
        // Fetch actual content for each referenced tab
        console.log('[useChat] Fetching content for referenced tabs:', referencedTabs.length);
        const contentPromises = referencedTabs.map(async (tab) => {
          try {
            const contentResponse = await sendExtensionMessage<{ content: string; title: string; url: string }>({
              type: 'TAB_CONTENT',
              tabId: tab.id
            });
            return { id: tab.id, title: tab.title, url: tab.url, content: contentResponse.content };
          } catch (error) {
            console.error('[useChat] Failed to fetch content for tab', tab.id, error);
            return { id: tab.id, title: tab.title, url: tab.url, content: '' };
          }
        });
        
        const tabsWithContent = await Promise.all(contentPromises);
        
        // Build system messages with actual content
        tabSystemMessages = tabsWithContent.map(tab => ({
          role: 'system' as const,
          content: `The user has attached this browser tab:\n\n[Referenced Tab]\nTitle: ${tab.title}\nURL: ${tab.url}\nPage Content:\n${tab.content || '(Content could not be extracted)'}\n\nPlease use this page content to answer the user's questions.`
        }));
        
        console.log('[useChat] Processed tab result:', {
          cleanedContent: result.cleanedContent,
          systemMessagesCount: tabSystemMessages.length,
          referencedTabsCount: referencedTabs.length
        });
      } catch (error) {
        console.error('[useChat] Failed to process tab references:', error);
        // Continue with original content if processing fails
      }
    }

    // Process PDF attachments
    let pdfSystemMessages: ChatMessage[] = [];
    let referencedPdfs: ReferencedPDF[] = [];
    
    if (pdfs && pdfs.length > 0) {
      console.log('[useChat] Processing PDF attachments:', pdfs.length);
      
      // Build system messages for each PDF
      pdfSystemMessages = pdfs.map(pdf => ({
        role: 'system' as const,
        content: `The user has attached this PDF document:\n\n[PDF Document]\nFilename: ${pdf.name}\nPages: ${pdf.pageCount}\nContent:\n${pdf.content}\n\nPlease use this PDF content to answer the user's questions.`
      }));
      
      // Store PDF references for display
      referencedPdfs = pdfs.map(pdf => ({
        name: pdf.name,
        pageCount: pdf.pageCount,
        content: pdf.content
      }));
      
      console.log('[useChat] Created', pdfSystemMessages.length, 'PDF system messages');
    }

    // Process text file attachments
    let textFileSystemMessages: ChatMessage[] = [];
    let referencedTextFiles: ReferencedTextFile[] = [];
    
    if (textFiles && textFiles.length > 0) {
      console.log('[useChat] Processing text file attachments:', textFiles.length);
      
      // Build system messages for each text file
      textFileSystemMessages = textFiles.map(file => ({
        role: 'system' as const,
        content: `The user has attached this text file:\n\n[Text File]\nFilename: ${file.name}\nSize: ${formatFileSize(file.size)} bytes\nContent:\n${file.content}\n\nPlease use this file content to answer the user's questions.`
      }));
      
      // Store text file references for display
      referencedTextFiles = textFiles.map(file => ({
        name: file.name,
        size: file.size,
        content: file.content
      }));
      
      console.log('[useChat] Created', textFileSystemMessages.length, 'text file system messages');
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
    };

    // Create system messages for attachments to persist in conversation history
    const attachmentSystemMessages: Message[] = [];
    
    if (tabSystemMessages.length > 0) {
      tabSystemMessages.forEach((ctxMsg, idx) => {
        attachmentSystemMessages.push({
          id: `ctx-tab-${Date.now()}-${idx}`,
          role: 'system',
          content: ctxMsg.content,
          timestamp: new Date(),
        });
      });
    }
    
    if (pdfSystemMessages.length > 0) {
      pdfSystemMessages.forEach((ctxMsg, idx) => {
        attachmentSystemMessages.push({
          id: `ctx-pdf-${Date.now()}-${idx}`,
          role: 'system',
          content: ctxMsg.content,
          timestamp: new Date(),
        });
      });
    }
    
    if (textFileSystemMessages.length > 0) {
      textFileSystemMessages.forEach((ctxMsg, idx) => {
        attachmentSystemMessages.push({
          id: `ctx-text-${Date.now()}-${idx}`,
          role: 'system',
          content: ctxMsg.content,
          timestamp: new Date(),
        });
      });
    }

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

    // Build conversation history from persisted messages (now includes system messages)
    const conversationHistory: ChatMessage[] = messages
      .concat(...attachmentSystemMessages)
      .concat(userMessage)
      .map((msg) => ({
        role: msg.role,
        content: msg.content,
        images: msg.images,
        name: msg.name,
      }));

    console.log('[useChat] Conversation history includes', attachmentSystemMessages.length, 'attachment context messages');

    try {
      abortControllerRef.current = new AbortController();

      const result = await executeChatRounds(
        {
          model,
          conversationHistory,
          enableThinking,
          tools,
          hostUrl,
          assistantMessageId,
          signal: abortControllerRef.current.signal,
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
        console.log('[useChat] Stream was cancelled, not showing error');
        return;
      }

      const errorMessage = err instanceof Error
        ? err.message
        : 'Failed to get response from Ollama';

      setError(errorMessage);
      console.error('Chat error:', err);

      setMessages((prev) =>
        prev.filter((msg) => msg.id !== assistantMessageId || msg.content.length > 0)
      );
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  }, [messages, hostUrl]);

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
