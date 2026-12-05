/**
 * Chrome Extension Messaging Protocol
 * Type-safe discriminated unions for all extension message passing
 */

import type { ChatRequest, ChatResponse, ModelCapabilities, ModelInfo, SearchResult } from '../types';
import { TIMEOUTS } from '../constants/timeouts';
import { logger } from '../utils/logger';

// ============================================================================
// Request Messages (Popup/Content -> Background)
// ============================================================================

export interface WebSearchRequest {
  type: 'WEB_SEARCH';
  query: string;
  maxResults: number;
  engine: string;
}

export interface OllamaFetchModelsRequest {
  type: 'OLLAMA_FETCH_MODELS';
  hostUrl?: string;
}

export interface OllamaCheckConnectionRequest {
  type: 'OLLAMA_CHECK_CONNECTION';
  hostUrl?: string;
}

export interface OllamaGetCapabilitiesRequest {
  type: 'OLLAMA_GET_MODEL_CAPABILITIES';
  modelName: string;
  hostUrl?: string;
}

export interface OllamaChatStreamRequest {
  type: 'OLLAMA_CHAT_STREAM';
  request: ChatRequest;
  hostUrl?: string;
  requestId: string;
}

export interface OllamaEmbedRequest {
  type: 'OLLAMA_EMBED';
  model: string;
  input: string | string[];
  hostUrl?: string;
}

/**
 * Fire-and-forget like OLLAMA_CHAT_STREAM: a pull runs for minutes and cannot
 * go through the 30s MESSAGE_TIMEOUT below.
 */
export interface OllamaPullRequest {
  type: 'OLLAMA_PULL';
  model: string;
  hostUrl?: string;
  requestId: string;
}

export interface TabQueryRequest {
  type: 'TAB_QUERY';
  filter?: string;
}

export interface TabContentRequest {
  type: 'TAB_CONTENT';
  tabId: number;
}

export interface TabContentResponse {
  content: string;
  title: string;
  url: string;
}

export type ExtensionRequest =
  | WebSearchRequest
  | OllamaFetchModelsRequest
  | OllamaCheckConnectionRequest
  | OllamaGetCapabilitiesRequest
  | OllamaChatStreamRequest
  | OllamaEmbedRequest
  | OllamaPullRequest
  | TabQueryRequest
  | TabContentRequest;

// ============================================================================
// Stream Messages (Background -> Popup/Content)
// ============================================================================

export interface OllamaStreamChunk {
  type: 'OLLAMA_STREAM_CHUNK';
  requestId: string;
  response: ChatResponse;
}

export interface OllamaStreamComplete {
  type: 'OLLAMA_STREAM_COMPLETE';
  requestId: string;
}

export interface OllamaStreamError {
  type: 'OLLAMA_STREAM_ERROR';
  requestId: string;
  error: string;
}

/**
 * One line of /api/pull progress. Byte fields are present only on the download
 * lines; the rest carry a human-readable status.
 */
export interface OllamaPullProgressMessage {
  type: 'OLLAMA_PULL_PROGRESS';
  requestId: string;
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
}

export interface OllamaPullComplete {
  type: 'OLLAMA_PULL_COMPLETE';
  requestId: string;
}

export interface OllamaPullError {
  type: 'OLLAMA_PULL_ERROR';
  requestId: string;
  error: string;
}

export type ExtensionStreamResponse =
  | OllamaStreamChunk
  | OllamaStreamComplete
  | OllamaStreamError
  | OllamaPullProgressMessage
  | OllamaPullComplete
  | OllamaPullError;

// ============================================================================
// Response Payloads
// ============================================================================

export interface FetchModelsResponse {
  models?: ModelInfo[];
  error?: string;
}

export interface CheckConnectionResponse {
  isConnected?: boolean;
  error?: string;
}

export interface GetCapabilitiesResponse {
  capabilities?: ModelCapabilities;
  error?: string;
}

export interface WebSearchResponse {
  results?: SearchResult[];
  error?: string;
}

export interface ChatStreamAckResponse {
  started?: boolean;
  error?: string;
}

/**
 * Vectors travel as number[][] rather than Float32Array because typed-array
 * serialization across chrome.runtime messaging is not guaranteed. The page
 * side converts once at ingest.
 */
export interface EmbedPayloadResponse {
  embeddings?: number[][];
  error?: string;
}

export interface PullAckResponse {
  started?: boolean;
  error?: string;
}

export interface TabInfo {
  id: number;
  title: string;
  url: string;
  favIconUrl?: string;
  content?: string; // Extracted page content for model context
}

export interface TabQueryResponse {
  tabs: TabInfo[];
}

// ============================================================================
// Type-safe Send Helpers
// ============================================================================

const MESSAGE_TIMEOUT = TIMEOUTS.API_DEFAULT;

function isErrorResponse(response: unknown): response is { error: string } {
  return (
    response !== null &&
    typeof response === 'object' &&
    'error' in response &&
    typeof (response as Record<string, unknown>).error === 'string'
  );
}

/**
 * Send a typed message to the background service worker
 */
export function sendExtensionMessage<TResponse>(
  message: ExtensionRequest
): Promise<TResponse> {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error('Extension message timed out'));
    }, MESSAGE_TIMEOUT);

    try {
      chrome.runtime.sendMessage(message, (response: TResponse) => {
        clearTimeout(timeoutId);

        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        if (isErrorResponse(response)) {
          reject(new Error(response.error));
          return;
        }

        resolve(response);
      });
    } catch (error) {
      clearTimeout(timeoutId);
      reject(error);
    }
  });
}

/**
 * Send a streaming response message to the popup/content script
 */
export async function sendStreamMessage(
  message: ExtensionStreamResponse
): Promise<void> {
  try {
    await chrome.runtime.sendMessage(message);
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    if (!error.message.includes('could not establish connection')) {
      logger.error('[Stream] Failed to send message:', error);
    }
  }
}

// ============================================================================
// Message Router Types
// ============================================================================

export type MessageHandler = (
  request: ExtensionRequest,
  sender: chrome.runtime.MessageSender
) => Promise<unknown> | unknown;
