/**
 * Chat Message Types
 */

import type { ToolCall } from './api';
import type { PdfAttachmentPayload, RetrievedChunkRef, TextFileAttachmentPayload } from './rag';

export interface ThinkingBlock {
  round: number;
  content: string;
  isComplete: boolean;
}

export interface ToolProgressEntry {
  type: 'call' | 'result';
  toolName: string;
  args?: Record<string, unknown>;
  result?: string;
  error?: string;
}

export interface ToolProgressBlock {
  round: number;
  entries: ToolProgressEntry[];
}

export interface ReferencedTab {
  id: number;
  title: string;
  url: string;
}

export interface ReferencedPDF {
  name: string;
  pageCount: number;
  content: string;
  /** True when the document was indexed into the vector store rather than stuffed. */
  indexed?: boolean;
  chunkCount?: number;
}

export interface ReferencedTextFile {
  name: string;
  size: number;
  content: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  images?: string[];
  thinking?: string;
  thinkingBlocks?: ThinkingBlock[];
  timestamp: Date;
  tool_calls?: ToolCall[];
  tool_progress?: ToolProgressBlock[];
  name?: string;
  referencedTabs?: ReferencedTab[];
  referencedPdfs?: ReferencedPDF[];
  referencedTextFiles?: ReferencedTextFile[];
  /** Display-only record of the chunks retrieved for this turn; the text itself is never persisted. */
  retrievedContext?: RetrievedChunkRef[];
}

/**
 * One user turn as the page hands it to `useChat`: what to say, for which
 * model, and which turn options apply. A parameter object because the
 * positional form had seven arguments whose order call sites had to remember.
 */
export interface SendMessageRequest {
  content: string;
  model: string;
  enableThinking: boolean;
  enableWebSearch: boolean;
  images?: string[];
  pdfs?: PdfAttachmentPayload[];
  textFiles?: TextFileAttachmentPayload[];
}

/**
 * What the composer knows when the user presses send. The App adds the model
 * and toggles, which are owned by the header rather than the composer.
 */
export type ComposerSubmission = Omit<
  SendMessageRequest,
  'model' | 'enableThinking' | 'enableWebSearch'
>;

// Re-export ToolCall from api types
export type { ToolCall } from './api';
