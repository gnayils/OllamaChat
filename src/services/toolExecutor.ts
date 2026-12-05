import type { ToolCall, ToolResult } from '../types';
import { formatSearchResultsForDisplay, formatSearchResultsForLLM, performWebSearch } from './webSearch';
import { readSearchResultPages } from './pageReader';
import { logger } from '../utils/logger';
import { errorMessage } from '../utils/errors';

export interface ToolExecutionOptions {
  readPages?: boolean;
  contextLength?: number;
  maxPages?: number;
}

/**
 * The one built-in tool. A registry existed for a second tool that never
 * arrived; adding one now means adding a case here, which is the same amount of
 * work as registering it but keeps the set of tools statically knowable.
 */
async function executeWebSearch(
  args: Record<string, unknown>,
  options: ToolExecutionOptions
): Promise<Omit<ToolResult, 'name'>> {
  const query = args.query;
  const numResults = args.num_results;

  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new Error('Query parameter is required and must be a string');
  }

  const results = await performWebSearch(query, typeof numResults === 'number' ? numResults : undefined);
  const maxPages = options.readPages === true ? Math.max(0, options.maxPages ?? 0) : 0;

  let outcome = { results, pagesRead: 0, permissionGranted: true };
  if (maxPages > 0) {
    try {
      outcome = await readSearchResultPages(results, {
        maxPages,
        contextLength: options.contextLength,
      });
    } catch (error) {
      // Page reading is additive: a failure here must not discard the snippets.
      logger.warn('[Tools] Page reading failed:', errorMessage(error));
    }
  }

  return {
    content: formatSearchResultsForLLM(outcome.results, outcome),
    displayContent: formatSearchResultsForDisplay(outcome.results, outcome),
    pagesRead: outcome.pagesRead,
  };
}

async function executeToolCall(
  toolCall: ToolCall,
  options: ToolExecutionOptions
): Promise<ToolResult> {
  const { name, arguments: args } = toolCall.function;

  if (name !== 'web_search') {
    return {
      name,
      content: '',
      error: `Tool "${name}" is not registered or not supported.`,
    };
  }

  try {
    return { name, ...(await executeWebSearch(args, options)) };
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
export async function executeToolCalls(
  toolCalls: ToolCall[],
  options: ToolExecutionOptions = {}
): Promise<ToolResult[]> {
  const pageBudget = options.readPages === true ? Math.max(0, options.maxPages ?? 0) : 0;
  const perCall = pageBudget > 0
    ? Math.max(1, Math.floor(pageBudget / Math.max(1, toolCalls.length)))
    : 0;

  return Promise.all(
    toolCalls.map((toolCall) => executeToolCall(toolCall, { ...options, maxPages: perCall }))
  );
}
