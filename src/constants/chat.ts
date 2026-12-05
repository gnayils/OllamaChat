/**
 * Chat behaviour tunables.
 */

/**
 * Maximum number of tool-call rounds before the model must answer with what it
 * has. One guard, one number: the loop in `executeChatRounds` uses it to stop
 * executing tools, then allows one final model turn.
 */
export const MAX_TOOL_ROUNDS = 3;
