/**
 * Central Type Definitions
 * Re-exports from organized type modules
 */

// API Types
export type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ModelInfo,
  ModelsResponse,
  ShowModelRequest,
  ShowModelResponse,
  Tool,
  ToolCall,
  ModelCapabilities,
  EmbedRequest,
  EmbedResponse,
  LegacyEmbedRequest,
  LegacyEmbedResponse,
  PullRequest,
  PullProgress,
} from './api';

// Message Types
export type {
  ThinkingBlock,
  ToolProgressEntry,
  ToolProgressBlock,
  ReferencedTab,
  ReferencedPDF,
  ReferencedTextFile,
  Message,
} from './messages';

// Search Types
export type {
  SearchResult,
  ToolResult,
  SearchEngine,
} from './search';

// RAG Types
export type {
  PdfPage,
  PdfPageExtractResult,
  ChunkOptions,
  TextChunk,
  IndexedChunk,
  VectorIndex,
  RetrievalResult,
  RetrievalOutcome,
  RetrievalMode,
  RagFailureReason,
  IngestPhase,
  IngestProgress,
  IngestOutcome,
  RagIndexStatus,
  RagAttachmentState,
  PdfAttachmentPayload,
  RetrievedChunkRef,
  EmbedModelInstallStatus,
  EmbedModelInstallState,
} from './rag';


