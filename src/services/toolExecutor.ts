import type { ToolCall, ToolResult } from '../types';
import { performWebSearch, formatSearchResultsForLLM } from './webSearch';
import { logger } from '../utils/logger';
import { errorMessage } from '../utils/errors';

/**
 * The one built-in tool. A registry existed for a second tool that never
 * arrived; adding one now means adding a case here, which is the same amount of
 * work as registering it but keeps the set of tools statically knowable.
 */
async function executeWebSearch(args: Record<string, unknown>): Promise<string> {
  const query = args.query;
  const numResults = args.num_results;

  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new Error('Query parameter is required and must be a string');
  }

  const results = await performWebSearch(query, typeof numResults === 'number' ? numResults : undefined);
  return formatSearchResultsForLLM(results);
}

async function executeToolCall(toolCall: ToolCall): Promise<ToolResult> {
  const { name, arguments: args } = toolCall.function;

  if (name !== 'web_search') {
    return {
      name,
      content: '',
      error: `Tool "${name}" is not registered or not supported.`,
    };
  }

  try {
    return { name, content: await executeWebSearch(args) };
  } catch (error) {
    logger.error('[Tools] web_search failed:', error);
    return {
      name,
      content: '',
      error: errorMessage(error, `Failed to execute tool "${name}"`),
    };
  }
}

/** Execute tool calls in parallel; each failure is reported per call. */
export async function executeToolCalls(toolCalls: ToolCall[]): Promise<ToolResult[]> {
  return Promise.all(toolCalls.map(executeToolCall));
}
