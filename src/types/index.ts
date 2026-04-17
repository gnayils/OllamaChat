export interface ThinkingBlock {
  round: number;
  content: string;
  isComplete: boolean;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  thinking?: string;
  thinkingBlocks?: ThinkingBlock[];
  timestamp: Date;
  tool_calls?: ToolCall[];
  tool_progress?: ToolProgressBlock[];
  name?: string;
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

export interface Tool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, {
        type: string;
        description: string;
      }>;
      required?: string[];
    };
  };
}

export interface ToolCall {
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

export interface ToolResult {
  name: string;
  content: string;
  error?: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface OllamaModel {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
  details: {
    parent_model: string;
    format: string;
    family: string;
    families: string[];
    parameter_size: string;
    quantization_level: string;
  };
}

export interface ChatState {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
}

export interface ModelCapabilities {
  supportsImages: boolean;
  supportsTools: boolean;
  supportsThinking: boolean;
  template?: string;
}
