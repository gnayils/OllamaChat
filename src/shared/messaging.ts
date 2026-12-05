/**
 * Chrome Extension Messaging Protocol
 * Type-safe discriminated unions for all extension message passing
 */

import type { ChatRequest, ChatResponse, ModelCapabilities, ModelInfo, PageReadPage, SearchEngine, SearchResult, TabInfo } from '../types';
import { TIMEOUTS } from '../constants/timeouts';
import { logger } from '../utils/logger';
import { toError } from '../utils/errors';

// ============================================================================
// Request Messages (Popup/Content -> Background)
// ============================================================================

export interface WebSearchRequest {
  type: 'WEB_SEARCH';
  query: string;
  maxResults: number;
  engine: SearchEngine;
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

export interface ReadPagesRequest {
  type: 'READ_PAGES';
  urls: string[];
  maxCharsPerPage: number;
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
  | TabContentRequest
  | ReadPagesRequest;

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
//
// Success shapes only: the sender below rejects a response that carries an
// `error` string, so a resolved promise never yields one.
// ============================================================================

export interface FetchModelsResponse {
  models: ModelInfo[];
}

export interface CheckConnectionResponse {
  isConnected: boolean;
}

export interface GetCapabilitiesResponse {
  capabilities: ModelCapabilities;
}

export interface WebSearchResponse {
  results: SearchResult[];
}

/** Both fire-and-forget streams answer the start request with the same ack. */
export interface StreamStartAck {
  started: boolean;
}

/**
 * Vectors travel as number[][] rather than Float32Array because typed-array
 * serialization across chrome.runtime messaging is not guaranteed. The page
 * side converts once at ingest.
 */
export interface EmbedPayloadResponse {
  embeddings: number[][];
}

export interface TabQueryResponse {
  tabs: TabInfo[];
}

export interface TabContentResponse {
  content: string;
  title: string;
  url: string;
}

export interface ReadPagesResponse {
  pages: PageReadPage[];
  permissionGranted: boolean;
}

/**
 * The one request-to-response contract. `sendExtensionMessage` is typed by this
 * map and the router's handlers must return their entry, so the page and the
 * worker cannot drift into two shapes for the same message.
 */
export interface ResponseByRequestType {
  WEB_SEARCH: WebSearchResponse;
  OLLAMA_FETCH_MODELS: FetchModelsResponse;
  OLLAMA_CHECK_CONNECTION: CheckConnectionResponse;
  OLLAMA_GET_MODEL_CAPABILITIES: GetCapabilitiesResponse;
  OLLAMA_CHAT_STREAM: StreamStartAck;
  OLLAMA_EMBED: EmbedPayloadResponse;
  OLLAMA_PULL: StreamStartAck;
  TAB_QUERY: TabQueryResponse;
  TAB_CONTENT: TabContentResponse;
  READ_PAGES: ReadPagesResponse;
}

type AssertTrue<T extends true> = T;

/**
 * Compile-time guard: a request type added without a response entry fails this
 * constraint, so the protocol cannot grow one-sided.
 */
export type EveryRequestHasAResponse = AssertTrue<
  Exclude<ExtensionRequest['type'], keyof ResponseByRequestType> extends never ? true : false
>;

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
 * Send a typed message to the background service worker and resolve with the
 * success payload its request type maps to. A response carrying an `error`
 * string is rejected here, so callers never see it.
 */
export function sendExtensionMessage<T extends ExtensionRequest>(
  message: T
): Promise<ResponseByRequestType[T['type']]> {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error('Extension message timed out'));
    }, MESSAGE_TIMEOUT);

    try {
      chrome.runtime.sendMessage(message, (response: ResponseByRequestType[T['type']]) => {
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
 * Post a request whose answer arrives on the stream channel rather than as a
 * response. Its ack is ignored by design — the job reports through its port —
 * but typing the message keeps these sends on the same protocol as
 * `sendExtensionMessage`.
 */
export function postExtensionMessage(message: ExtensionRequest): void {
  chrome.runtime.sendMessage(message);
}

/**
 * Chrome's wording when no page is listening for the message. A stream message
 * can legitimately arrive after the consumer stopped — it disconnects as soon
 * as it sees the terminal chunk — so this is the normal end of a stream, not a
 * failure. The match is case-insensitive because Chrome capitalizes it.
 */
const NO_RECEIVER = /could not establish connection|receiving end does not exist/i;

/**
 * Send a streaming response message to the popup/content script
 */
export async function sendStreamMessage(
  message: ExtensionStreamResponse
): Promise<void> {
  try {
    await chrome.runtime.sendMessage(message);
  } catch (err) {
    const error = toError(err);
    if (!NO_RECEIVER.test(error.message)) {
      logger.error('[Stream] Failed to send message:', error);
    }
  }
}
