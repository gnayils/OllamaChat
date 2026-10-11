/**
 * Ollama API Request/Response Types
 */

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  images?: string[];
  name?: string;
  tool_calls?: ToolCall[];
  thinking?: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  think?: boolean | 'low' | 'medium' | 'high';
  tools?: Tool[];
}

export interface ChatResponse {
  model: string;
  created_at: string;
  message: ChatMessage;
  done: boolean;
  done_reason?: string;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

export interface ModelInfo {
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

export interface ModelsResponse {
  models: ModelInfo[];
}

export interface ShowModelRequest {
  name: string;
}

export interface ShowModelResponse {
  license: string;
  modelfile: string;
  parameters: string;
  template: string;
  system: string;
  details: ModelInfo['details'];
  capabilities: string[];
  model_info: {
    general_context_length?: number;
    [key: string]: unknown;
  };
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
  id: string;
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

export interface ModelCapabilities {
  supportsImages: boolean;
  supportsTools: boolean;
  supportsThinking: boolean;
  supportsEmbedding: boolean;
  template?: string;
  capabilities?: string[];
  contextLength?: number;
}

/**
 * POST /api/embed — the batched embedding endpoint.
 * `input` accepts a single string or an array; array is what makes a 700-chunk
 * document 44 requests instead of 700.
 */
export interface EmbedRequest {
  model: string;
  input: string | string[];
  truncate?: boolean;
  keep_alive?: string;
  options?: Record<string, unknown>;
}

export interface EmbedResponse {
  model: string;
  embeddings: number[][];
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
}

/**
 * POST /api/embeddings — deprecated single-text endpoint, kept only as a
 * fallback when /api/embed returns 404 on an older server.
 */
export interface LegacyEmbedRequest {
  model: string;
  prompt: string;
  options?: Record<string, unknown>;
  keep_alive?: string;
}

export interface LegacyEmbedResponse {
  embedding: number[];
}

/**
 * POST /api/pull. Both `model` and `name` are sent: current servers read
 * `model`, older builds read `name`.
 */
export interface PullRequest {
  model: string;
  name: string;
  stream?: boolean;
  insecure?: boolean;
}

/**
 * One NDJSON line of a pull stream. The download lines carry byte progress;
 * the remaining lines carry only a human-readable `status`. An `error` field
 * instead of `status` is a failure and ends the stream.
 */
export interface PullProgress {
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
  error?: string;
}
