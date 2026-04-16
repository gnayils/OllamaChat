import type { ToolCall, ToolResult } from '../types';
import { performWebSearch, formatSearchResultsForLLM } from './webSearch';

// Maximum number of tool call rounds to prevent infinite loops
const MAX_TOOL_ROUNDS = 3;

/**
 * Tool executor registry
 * Maps tool names to their execution functions
 */
type ToolExecutor = (args: Record<string, unknown>) => Promise<string>;

const toolRegistry: Map<string, ToolExecutor> = new Map();

/**
 * Register a tool executor
 */
export function registerTool(name: string, executor: ToolExecutor): void {
  toolRegistry.set(name, executor);
}

/**
 * Execute a single tool call
 */
export async function executeToolCall(toolCall: ToolCall): Promise<ToolResult> {
  const { name, arguments: args } = toolCall.function;
  
  const executor = toolRegistry.get(name);
  
  if (!executor) {
    return {
      name,
      content: '',
      error: `Tool "${name}" is not registered or not supported.`,
    };
  }

  try {
    const result = await executor(args);
    return {
      name,
      content: result,
    };
  } catch (error) {
    return {
      name,
      content: '',
      error: error instanceof Error ? error.message : `Failed to execute tool "${name}"`,
    };
  }
}

/**
 * Execute multiple tool calls in parallel
 */
export async function executeToolCalls(toolCalls: ToolCall[]): Promise<ToolResult[]> {
  const executions = toolCalls.map(toolCall => executeToolCall(toolCall));
  return Promise.all(executions);
}

/**
 * Check if a tool is registered
 */
export function isToolRegistered(name: string): boolean {
  return toolRegistry.has(name);
}

/**
 * Get list of registered tool names
 */
export function getRegisteredTools(): string[] {
  return Array.from(toolRegistry.keys());
}

/**
 * Web search tool implementation
 */
async function webSearchExecutor(args: Record<string, unknown>): Promise<string> {
  const query = args.query as string;
  const numResults = args.num_results as number | undefined;

  if (!query || typeof query !== 'string') {
    throw new Error('Query parameter is required and must be a string');
  }

  const results = await performWebSearch(query, numResults);
  return formatSearchResultsForLLM(results);
}

// Register built-in tools
registerTool('web_search', webSearchExecutor);

/**
 * Check if we should continue tool calling (prevent infinite loops)
 */
export function shouldContinueToolCalling(currentRound: number): boolean {
  return currentRound < MAX_TOOL_ROUNDS;
}

/**
 * Get max tool rounds constant
 */
export function getMaxToolRounds(): number {
  return MAX_TOOL_ROUNDS;
}
