/**
 * Shared Utilities Module
 */

export { sendExtensionMessage, sendStreamMessage } from './messaging';
export type {
  ExtensionRequest,
  ExtensionStreamResponse,
  MessageHandler,
  WebSearchRequest,
  OllamaFetchModelsRequest,
  OllamaCheckConnectionRequest,
  OllamaGetCapabilitiesRequest,
  OllamaChatStreamRequest,
  OllamaStreamChunk,
  OllamaStreamComplete,
  OllamaStreamError,
  FetchModelsResponse,
  CheckConnectionResponse,
  GetCapabilitiesResponse,
  WebSearchResponse,
  ChatStreamAckResponse,
} from './messaging';
