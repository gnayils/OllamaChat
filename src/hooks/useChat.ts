import { useState, useCallback, useRef } from 'react';
import { chatStream } from '../services/ollama';
import type { Message, Tool, ToolCall, ToolProgress } from '../types';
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

export function useChat(): UseChatReturn {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(async (content: string, model: string, enableThinking: boolean, enableWebSearch?: boolean, images?: string[]) => {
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

      let fullContent = '';
      let fullThinking = '';
      let toolRound = 0;
      let hasToolCalls = false;
      let toolProgress: ToolProgress[] = [];

      // Multi-round conversation loop for tool calling
      while (toolRound <= getMaxToolRounds()) {
        let toolCalls: ToolCall[] | undefined;
        let isDone = false;

        // Stream response
        for await (const response of chatStream({
          model,
          messages: conversationHistory,
          stream: true,
          think: enableThinking,
          tools,
        })) {
          // Capture thinking process
          if (response.message?.thinking) {
            fullThinking += response.message.thinking;
          }
          
          // Capture response content
          if (response.message?.content) {
            fullContent += response.message.content;
          }
          
          // Capture tool_calls from each response chunk
          if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
            toolCalls = response.message.tool_calls;
          }

          // Update assistant message with streaming content and thinking
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { 
                    ...msg, 
                    content: fullContent,
                    thinking: fullThinking || undefined,
                    tool_calls: hasToolCalls ? msg.tool_calls : undefined,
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

        // Check if model wants to call tools
        if (toolCalls && toolCalls.length > 0 && shouldContinueToolCalling(toolRound)) {
          console.log('Executing tool calls:', toolCalls);
          hasToolCalls = true;
          toolRound++;

          // Add the assistant's response (with tool calls) to conversation history
          conversationHistory.push({
            role: 'assistant',
            content: fullContent,
            tool_calls: toolCalls,
          });

          // Track tool progress
          const currentToolProgress: ToolProgress[] = toolCalls.map(tc => ({
            name: tc.function.name,
            args: tc.function.arguments,
            status: 'running',
            timestamp: new Date(),
          }));
          
          toolProgress = [...toolProgress, ...currentToolProgress];
          
          // Append tool progress to thinking content
          const toolProgressText = currentToolProgress
            .map(tp => `\n[Tool Call] Executing ${tp.name}: ${JSON.stringify(tp.args)}`)
            .join('');
          fullThinking += toolProgressText;

          // Update UI to show tool execution started
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { 
                    ...msg, 
                    content: fullContent,
                    thinking: fullThinking || undefined,
                    tool_calls: toolCalls,
                    tool_progress: toolProgress,
                  }
                : msg
            )
          );

          // Execute tool calls
          const toolResults = await executeToolCalls(toolCalls);

          console.log('Tool results:', toolResults);

          // Update tool progress status
          toolProgress = toolProgress.map((tp, index) => {
            const result = toolResults[index];
            if (result) {
              return {
                ...tp,
                status: result.error ? 'error' : 'completed',
                timestamp: new Date(),
              };
            }
            return tp;
          });

          // Append tool results to thinking content
          const toolResultsText = toolResults
            .map((result) => {
              const status = result.error ? '❌ Error' : '✓ Completed';
              return `\n[${status}] ${result.name}: ${result.error || result.content.substring(0, 100) + (result.content.length > 100 ? '...' : '')}`;
            })
            .join('');
          fullThinking += toolResultsText;

          // Add tool results to conversation history
          for (const result of toolResults) {
            conversationHistory.push({
              role: 'tool',
              name: result.name,
              content: result.error ? `Error: ${result.error}` : result.content,
            });
          }

          // Clear content for next round
          fullContent = '';
          
          // Update UI with completed tool progress
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { 
                    ...msg, 
                    content: fullContent,
                    thinking: fullThinking || undefined,
                    tool_calls: toolCalls,
                    tool_progress: toolProgress,
                  }
                : msg
            )
          );
        } else if (isDone) {
          // Request completed without tool calls, exit the loop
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
