/**
 * One chat turn: stream the assistant reply, run any tools the model asks for,
 * and stream again until it answers without tool calls or the round budget is
 * spent. React state stays in `useChat`; the loop lives here so it can be
 * exercised without a DOM.
 */

import { MAX_TOOL_ROUNDS } from '../constants/chat';
import { PAGE_READ_MAX_PAGES, PAGE_READ_MAX_PAGES_PER_TURN } from '../constants/pageReader';
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ThinkingBlock,
  Tool,
  ToolCall,
  ToolProgressBlock,
  ToolProgressEntry,
  ToolResult,
} from '../types';
import { logger } from '../utils/logger';
import { chatStream } from './ollama';
import { executeToolCalls } from './toolExecutor';
import type { ToolExecutionOptions } from './toolExecutor';

export interface ChatTurnParams {
  model: string;
  conversationHistory: ChatMessage[];
  enableThinking: boolean;
  tools: Tool[] | undefined;
  /** When true, web_search may read its top result pages. */
  readPages?: boolean;
  /** Selected model's context window, used to size page extracts. */
  contextLength?: number;
  hostUrl?: string;
  /** Aborts the stream and stops the loop at its next cancellation check. */
  signal?: AbortSignal;
}

export interface ChatTurnResult {
  thinkingBlocks: ThinkingBlock[];
  toolProgressBlocks: ToolProgressBlock[];
}

export type ChatTurnUpdate = (
  content: string,
  thinkingBlocks: ThinkingBlock[],
  toolProgressBlocks: ToolProgressBlock[]
) => void;

export interface ChatTurnDeps {
  stream: (request: ChatRequest, hostUrl?: string, signal?: AbortSignal) => AsyncIterable<ChatResponse>;
  executeTools: (toolCalls: ToolCall[], options: ToolExecutionOptions) => Promise<ToolResult[]>;
}

const defaultDeps: ChatTurnDeps = {
  stream: chatStream,
  executeTools: executeToolCalls,
};

/** Replace the blocks of one round, keeping every other round untouched. */
function withoutRound<T extends { round: number }>(blocks: T[], round: number): T[] {
  return blocks.filter((block) => block.round !== round);
}

function toolProgressBlock(round: number, entries: ToolProgressEntry[]): ToolProgressBlock {
  return { round, entries: [...entries] };
}

export async function runChatTurn(
  params: ChatTurnParams,
  onUpdate: ChatTurnUpdate,
  deps: ChatTurnDeps = defaultDeps
): Promise<ChatTurnResult> {
  const {
    model,
    conversationHistory: initialHistory,
    enableThinking,
    tools,
    readPages,
    contextLength,
    hostUrl,
    signal,
  } = params;
  // Cancellation has one representation: the turn's signal. Stop and New Chat
  // abort it, and the stream under this loop reads the same one.
  const isCancelled = (): boolean => signal?.aborted === true;
  const pageReadingEnabled = readPages === true && tools !== undefined;

  const conversationHistory = [...initialHistory];
  let thinkingBlocks: ThinkingBlock[] = [];
  let toolProgressBlocks: ToolProgressBlock[] = [];
  let remainingPages = PAGE_READ_MAX_PAGES_PER_TURN;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    let content = '';
    let thinking = '';
    let toolCalls: ToolCall[] | undefined;

    for await (const response of deps.stream({
      model,
      messages: conversationHistory,
      stream: true,
      think: enableThinking,
      tools,
    }, hostUrl, signal)) {
      if (response.message?.thinking) {
        thinking += response.message.thinking;
      }

      if (response.message?.content) {
        content += response.message.content;
      }

      if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
        toolCalls = response.message.tool_calls;
      }

      if (isCancelled()) {
        break;
      }

      thinkingBlocks = withoutRound(thinkingBlocks, round);
      if (thinking) {
        thinkingBlocks.push({ round, content: thinking, isComplete: false });
      }

      onUpdate(content, thinkingBlocks, toolProgressBlocks);

      if (response.done) {
        if (response.message?.tool_calls && response.message.tool_calls.length > 0) {
          toolCalls = response.message.tool_calls;
        }
        break;
      }
    }

    logger.log('Stream ended. toolCalls:', toolCalls);

    // No tool calls — finalize thinking and exit.
    if (!toolCalls || toolCalls.length === 0) {
      if (thinking) {
        thinkingBlocks = withoutRound(thinkingBlocks, round);
        thinkingBlocks.push({ round, content: thinking, isComplete: true });
      }
      break;
    }

    if (isCancelled()) {
      break;
    }

    if (round >= MAX_TOOL_ROUNDS) {
      break;
    }

    logger.log('Executing tool calls:', toolCalls);

    thinkingBlocks = withoutRound(thinkingBlocks, round);
    if (thinking.trim()) {
      thinkingBlocks.push({ round, content: thinking, isComplete: true });
    }

    const toolEntries: ToolProgressEntry[] = toolCalls.map((toolCall) => ({
      type: 'call',
      toolName: toolCall.function.name,
      args: toolCall.function.arguments,
    }));

    toolProgressBlocks = withoutRound(toolProgressBlocks, round);
    toolProgressBlocks.push(toolProgressBlock(round, toolEntries));

    conversationHistory.push({
      role: 'assistant',
      content,
      tool_calls: toolCalls,
    });

    onUpdate(content, [...thinkingBlocks], [...toolProgressBlocks]);

    const maxPages = pageReadingEnabled ? Math.min(PAGE_READ_MAX_PAGES, remainingPages) : 0;
    const toolResults = await deps.executeTools(toolCalls, {
      readPages: pageReadingEnabled,
      contextLength,
      maxPages,
    });

    if (pageReadingEnabled) {
      remainingPages = Math.max(
        0,
        remainingPages - toolResults.reduce((sum, result) => sum + (result.pagesRead ?? 0), 0)
      );
    }

    // Log counts, never page text: the content can carry a whole page extract.
    logger.log('Tool results:', toolResults.map((result) => ({
      name: result.name,
      error: result.error,
      chars: result.content.length,
      pagesRead: result.pagesRead,
    })));

    for (const result of toolResults) {
      toolEntries.push({
        type: 'result',
        toolName: result.name,
        result: result.error ? undefined : (result.displayContent ?? result.content),
        error: result.error,
      });

      conversationHistory.push({
        role: 'tool',
        name: result.name,
        content: result.error ? `Error: ${result.error}` : result.content,
      });
    }

    toolProgressBlocks = withoutRound(toolProgressBlocks, round);
    toolProgressBlocks.push(toolProgressBlock(round, toolEntries));
  }

  return { thinkingBlocks, toolProgressBlocks };
}
