/**
 * Chrome Extension Message Types
 * Centralized message type constants for communication between
 * background script, content scripts, and popup
 */

// Ollama-related message types
export const OLLAMA_FETCH_MODELS = 'OLLAMA_FETCH_MODELS';
export const OLLAMA_CHECK_CONNECTION = 'OLLAMA_CHECK_CONNECTION';
export const OLLAMA_GET_MODEL_CAPABILITIES = 'OLLAMA_GET_MODEL_CAPABILITIES';
export const OLLAMA_CHAT_STREAM = 'OLLAMA_CHAT_STREAM';
export const OLLAMA_STREAM_CHUNK = 'OLLAMA_STREAM_CHUNK';
export const OLLAMA_STREAM_COMPLETE = 'OLLAMA_STREAM_COMPLETE';
export const OLLAMA_STREAM_ERROR = 'OLLAMA_STREAM_ERROR';

// Web search message types
export const WEB_SEARCH = 'WEB_SEARCH';

// Message type union for type safety
export type MessageType =
  | typeof OLLAMA_FETCH_MODELS
  | typeof OLLAMA_CHECK_CONNECTION
  | typeof OLLAMA_GET_MODEL_CAPABILITIES
  | typeof OLLAMA_CHAT_STREAM
  | typeof OLLAMA_STREAM_CHUNK
  | typeof OLLAMA_STREAM_COMPLETE
  | typeof OLLAMA_STREAM_ERROR
  | typeof WEB_SEARCH;

// Request/Response type definitions
export interface OllamaFetchRequest {
  type: typeof OLLAMA_FETCH_MODELS;
  hostUrl?: string;
}

export interface OllamaCheckConnectionRequest {
  type: typeof OLLAMA_CHECK_CONNECTION;
  hostUrl?: string;
}

export interface OllamaModelCapabilitiesRequest {
  type: typeof OLLAMA_GET_MODEL_CAPABILITIES;
  modelName: string;
  hostUrl?: string;
}

export interface OllamaChatStreamRequest {
  type: typeof OLLAMA_CHAT_STREAM;
  request: any;
  hostUrl?: string;
  requestId: string;
}

export interface WebSearchRequest {
  type: typeof WEB_SEARCH;
  query: string;
  maxResults?: number;
  engine?: string;
}

export interface StreamChunkResponse {
  type: typeof OLLAMA_STREAM_CHUNK;
  requestId: string;
  response: any;
}

export interface StreamCompleteResponse {
  type: typeof OLLAMA_STREAM_COMPLETE;
  requestId: string;
}

export interface StreamErrorResponse {
  type: typeof OLLAMA_STREAM_ERROR;
  requestId: string;
  error: string;
}
