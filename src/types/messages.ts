/**
 * Chat Message Types
 */

import type { ToolCall } from './api';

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
}

// Re-export ToolCall from api types
export type { ToolCall } from './api';
