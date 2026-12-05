/**
 * Prepare one user turn before it is streamed.
 *
 * Everything the model will see for this turn is decided here: attachment
 * context, retrieved excerpts, and the conversation history built from the
 * persisted messages. `useChat` keeps React state and the assistant message;
 * it no longer knows how a prompt is assembled.
 *
 * Retrieval failure is deliberately non-fatal: the turn is still prepared so a
 * dead embedding model degrades to "the document is attached but I cannot see
 * it" instead of breaking the conversation.
 */

import { logger } from '../utils/logger';
import { createId } from '../utils/id';
import { contextBudgetChars, formatRetrievedContext, retrieveContext } from './rag/retrieve';
import { processUserContext } from './contextProcessor';
import type {
  ChatMessage,
  Message,
  PdfAttachmentPayload,
  RetrievedChunkRef,
  TextFileAttachmentPayload,
} from '../types';

export interface TurnContextInput {
  /** The typed message, or '' when the turn carries only attachments. */
  content: string;
  images?: string[];
  pdfs?: PdfAttachmentPayload[];
  textFiles?: TextFileAttachmentPayload[];
  /** The persisted conversation before this turn. */
  previousMessages: Message[];
  /** Retrieval is skipped when the embedding model is unknown. */
  embedModel?: string;
  /** Context window of the chat model, used to size injected excerpts. */
  contextLength?: number;
  hostUrl?: string;
  signal: AbortSignal;
}

export type TurnContextResult =
  | { cancelled: true }
  | {
      cancelled: false;
      /** Messages the UI keeps: attachment context, then the user's message. */
      persistedMessages: Message[];
      /** What the model receives: previous + persisted + this turn's excerpts. */
      conversationHistory: ChatMessage[];
    };

export interface TurnContextDeps {
  processContext: typeof processUserContext;
  retrieve: typeof retrieveContext;
}

const defaultDeps: TurnContextDeps = {
  processContext: processUserContext,
  retrieve: retrieveContext,
};

export async function prepareTurnContext(
  input: TurnContextInput,
  deps: TurnContextDeps = defaultDeps
): Promise<TurnContextResult> {
  const {
    content,
    images,
    pdfs,
    textFiles,
    previousMessages,
    embedModel,
    contextLength,
    hostUrl,
    signal,
  } = input;

  if (signal.aborted) return { cancelled: true };

  const contextResult = await deps.processContext(content, pdfs, textFiles);
  if (signal.aborted) return { cancelled: true };

  // Attachment context that describes this turn only (an indexed document's
  // notice) must not outlive it: a stale "excerpts supplied separately" promise
  // makes the model ask for a document it was already given.
  const attachmentSystemMessages: Message[] = [];
  const ephemeralSystemMessages: Message[] = [];

  contextResult.systemMessages.forEach((ctxMsg) => {
    const message: Message = {
      id: createId(`ctx-${ctxMsg.source}`),
      role: 'system',
      content: ctxMsg.content,
      timestamp: new Date(),
    };
    if (ctxMsg.ephemeral) {
      ephemeralSystemMessages.push(message);
    } else {
      attachmentSystemMessages.push(message);
    }
  });

  const docIds = (pdfs ?? []).map((pdf) => pdf.docId).filter((docId): docId is string => !!docId);
  let retrievedContext: RetrievedChunkRef[] | undefined;

  if (docIds.length > 0 && embedModel) {
    // With no question this turn, fall back to the previous user turn; if there
    // is none either, retrieval returns a head/tail document overview.
    const lastUserContent = [...previousMessages].reverse().find((msg) => msg.role === 'user')?.content ?? '';
    const effectiveQuery = contextResult.processedContent.trim().length > 0
      ? contextResult.processedContent
      : lastUserContent;

    const outcome = await deps.retrieve({
      docIds,
      query: effectiveQuery,
      embedModel,
      hostUrl,
      signal,
    });
    if (signal.aborted) return { cancelled: true };

    if (outcome.ok) {
      const formatted = formatRetrievedContext(outcome.chunks, contextBudgetChars(contextLength), {
        bestScore: outcome.bestScore,
        mode: outcome.mode,
        coverageWarning: outcome.coverageWarning,
        documentCount: outcome.documentCount,
      });
      retrievedContext = formatted.refs.length > 0 ? formatted.refs : undefined;
      ephemeralSystemMessages.push({
        id: createId('ctx-rag'),
        role: 'system',
        content: formatted.text,
        timestamp: new Date(),
      });
      logger.log(
        '[turnContext] Injected',
        formatted.refs.length,
        `excerpt(s) (${outcome.mode}),`,
        formatted.usedChars,
        'chars'
      );
    } else {
      logger.warn('[turnContext] Retrieval unavailable, sent without context:', outcome.message);
    }
  }

  const userMessage: Message = {
    id: createId('user'),
    role: 'user',
    content: contextResult.processedContent,
    images: images && images.length > 0 ? images : undefined,
    timestamp: new Date(),
    referencedTabs: contextResult.referencedTabs.length > 0 ? contextResult.referencedTabs : undefined,
    referencedPdfs: contextResult.referencedPdfs.length > 0 ? contextResult.referencedPdfs : undefined,
    referencedTextFiles: contextResult.referencedTextFiles.length > 0 ? contextResult.referencedTextFiles : undefined,
    retrievedContext,
  };

  const conversationHistory: ChatMessage[] = previousMessages
    .concat(attachmentSystemMessages, ephemeralSystemMessages, [userMessage])
    .map((msg) => ({
      role: msg.role,
      content: msg.content,
      images: msg.images,
      name: msg.name,
    }));

  return {
    cancelled: false,
    persistedMessages: [...attachmentSystemMessages, userMessage],
    conversationHistory,
  };
}
