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
  ComposerSubmission,
  SendMessageRequest,
} from './messages';

// Search Types
export type {
  SearchResult,
  ToolResult,
  SearchEngine,
  PageReadPage,
  PageReadSummary,
  PageReadErrorCode,
} from './search';

// Tab Types
export type { TabInfo } from './tabs';

// RAG Types
export type {
  PdfPage,
  PdfPageExtractResult,
  FileIdentity,
  ScriptCensus,
  ScriptTag,
  GlyphLossReport,
  DocumentCapability,
  ChunkOptions,
  BlockKind,
  TextBlock,
  TextChunk,
  ParentBlock,
  DocumentPlan,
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
  TextFileAttachmentPayload,
  RetrievedChunkRef,
  EmbedModelInstallStatus,
  EmbedModelInstallState,
} from './rag';


