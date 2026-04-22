import { useState, useCallback, useRef } from 'react';
import { chatStream } from '../services/ollama';
import type { Message, Tool, ToolCall, ToolProgressEntry, ToolProgressBlock, ThinkingBlock } from '../types';
import type { ChatMessage } from '../services/ollama';
import { executeToolCalls, shouldContinueToolCalling, getMaxToolRounds } from '../services/toolExecutor';
import { webSearchToolDefinition } from '../services/webSearch';

interface UseChatReturn {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
  sendMessage: (content: string, model: string, enableThinking: boolean, enableWebSearch?: boolean, images?: string[]) => Promise<void>;
  clearMessages: () => void;
}

export function useChat(hostUrl?: string): UseChatReturn {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isCancelledRef = useRef<boolean>(false);

  const sendMessage = useCallback(async (content: string, model: string, enableThinking: boolean, enableWebSearch?: boolean, images?: string[]) => {
    // Reset cancellation flag at the start of a new message
    isCancelledRef.current = false;
    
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

    // Prepare tools if web search is enabled
    const tools: Tool[] | undefined = enableWebSearch ? [webSearchToolDefinition] : undefined;

    // Track conversation history for tool calling
    let conversationHistory: ChatMessage[] = messages
      .concat(userMessage)
      .map((msg) => ({
        role: msg.role,
        content: msg.content,
        images: msg.images,
        name: msg.name,
      }));

    try {
      // Create abort controller for cancellation
      abortControllerRef.current = new AbortController();

      let toolRound = 0;
      let toolProgressBlocks: ToolProgressBlock[] = [];
      let thinkingBlocks: ThinkingBlock[] = [];

      // Multi-round conversation loop for tool calling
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
        }, hostUrl)) {
          // Capture thinking process for current round
          if (response.message?.thinking) {
            currentThinking += response.message.thinking;
          }
          
          // Capture response content for current round
          if (response.message?.content) {
            currentContent += response.message.content;
          }
          
          // Capture tool_calls from each response chunk
          if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
            toolCalls = response.message.tool_calls;
          }

          // Check if cancelled
          if (isCancelledRef.current) {
            break;
          }

          // Update assistant message with streaming content and thinking
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { 
                    ...msg, 
                    content: currentContent,
                    thinkingBlocks: currentThinking
                      ? [...thinkingBlocks.filter(b => b.round !== currentRound), { round: currentRound, content: currentThinking, isComplete: false }]
                      : [...thinkingBlocks.filter(b => b.round !== currentRound)],
                    tool_progress: toolProgressBlocks.length > 0 ? [...toolProgressBlocks] : undefined,
                  }
                : msg
            )
          );

          if (response.done) {
            isDone = true;
            // On done, also check the final response for tool_calls
            if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
              toolCalls = response.message.tool_calls;
            }
            break;
          }
        }

        // Log for debugging
        console.log('Stream ended. toolCalls:', toolCalls, 'isDone:', isDone);

        // Always break if stream ended without tool calls to prevent infinite loop
        if (!toolCalls || toolCalls.length === 0) {
          // Save final thinking block if any
          if (currentThinking) {
            thinkingBlocks = thinkingBlocks.filter(b => b.round !== currentRound);
            thinkingBlocks.push({ round: currentRound, content: currentThinking, isComplete: true });
          }
          // Request completed without tool calls, exit the loop
          break;
        }

        // Check if cancelled
        if (isCancelledRef.current) {
          break;
        }

        // Check if model wants to call tools
        if (shouldContinueToolCalling(toolRound)) {
          console.log('Executing tool calls:', toolCalls);
          
          // Save completed thinking block for this round
          thinkingBlocks = thinkingBlocks.filter(b => b.round !== currentRound);
          if (currentThinking.trim()) {
            thinkingBlocks.push({ round: currentRound, content: currentThinking, isComplete: true });
          }
          
          // Save tool call entries for this round
          for (const toolCall of toolCalls) {
            const progressEntry: ToolProgressEntry = {
              type: 'call',
              toolName: toolCall.function.name,
              args: toolCall.function.arguments,
            };
            currentToolEntries.push(progressEntry);
          }
          
          // Save tool progress block for this round
          toolProgressBlocks = toolProgressBlocks.filter(b => b.round !== currentRound);
          toolProgressBlocks.push({ round: currentRound, entries: [...currentToolEntries] });
          
          toolRound++;

          // Add the assistant's response (with tool calls) to conversation history
          conversationHistory.push({
            role: 'assistant',
            content: currentContent,
            tool_calls: toolCalls,
          });

          // Update UI to show tool calls being made
          // Skip if cancelled
          if (isCancelledRef.current) {
            break;
          }
          
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { 
                    ...msg, 
                    content: currentContent,
                    thinkingBlocks: [...thinkingBlocks],
                    tool_progress: [...toolProgressBlocks],
                    tool_calls: toolCalls,
                  }
                : msg
            )
          );

          // Execute tool calls
          const toolResults = await executeToolCalls(toolCalls);

          console.log('Tool results:', toolResults);

          // Record tool results
          for (const result of toolResults) {
            const resultEntry: ToolProgressEntry = {
              type: 'result',
              toolName: result.name,
              result: result.error ? undefined : result.content,
              error: result.error,
            };
            currentToolEntries.push(resultEntry);

            // Add tool results to conversation history
            conversationHistory.push({
              role: 'tool',
              name: result.name,
              content: result.error ? `Error: ${result.error}` : result.content,
            });
          }
          
          // Update tool progress block with results
          toolProgressBlocks = toolProgressBlocks.filter(b => b.round !== currentRound);
          toolProgressBlocks.push({ round: currentRound, entries: [...currentToolEntries] });

          // Clear content and thinking for next round
          currentContent = '';
          currentThinking = '';
          currentToolEntries = [];
        } else {
          // Tool calls exist but we're not continuing, break the loop
          break;
        }
      }
      
      // Update final message with all thinking blocks and tool progress
      // Skip if cancelled
      if (!isCancelledRef.current) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? { 
                  ...msg, 
                  content: msg.content,
                  thinkingBlocks: thinkingBlocks.length > 0 ? thinkingBlocks : undefined,
                  tool_progress: toolProgressBlocks.length > 0 ? toolProgressBlocks : undefined,
                }
              : msg
          )
        );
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
  }, [messages, hostUrl]);

  const clearMessages = useCallback(() => {
    // Set cancellation flag to stop ongoing streams
    isCancelledRef.current = true;
    
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setMessages([]);
    setError(null);
    setIsLoading(false);
  }, []);

  return {
    messages,
    isLoading,
    error,
    sendMessage,
    clearMessages,
  };
}
