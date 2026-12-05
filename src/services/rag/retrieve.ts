/**
 * Retrieval
 *
 * Turns a user question into the excerpts that get injected into the prompt.
 * Retrieval failure is deliberately non-fatal: the caller still sends the chat
 * request, so a dead embedding model degrades to "the document is attached but
 * I cannot see it" rather than breaking the conversation.
 */

import {
  RAG_ASSUMED_CONTEXT,
  RAG_CONTEXT_FRACTION,
  RAG_CONTEXT_MAX_CHARS,
  RAG_CONTEXT_MIN_CHARS,
  RAG_MIN_SCORE,
  RAG_OVERVIEW_CHUNKS,
  RAG_TOP_K,
} from '../../constants/rag';
import { logger } from '../../utils/logger';
import { errorMessage } from '../../utils/errors';
import { contextWeight } from '../../utils/rag/cjk';
import { clipToEmbedBudget } from '../../utils/rag/tokenCost';
import { findQueryBlindSpot } from './capability';
import {
  bestChildScore,
  getIndex,
  hasIndex,
  normalize,
  partitionIndexes,
  searchIndexes,
} from '../../utils/rag/vectorStore';
import { embedText } from './embedClient';
import type {
  RetrievalMode,
  RetrievalOutcome,
  RetrievalResult,
  RetrievedChunkRef,
  VectorIndex,
} from '../../types';

/**
 * Anchor used to recognise an injected context message later. useChat filters on
 * this to keep retrieved context out of the persisted history, and the composer
 * uses it to strip a stale block if the user edits and resends.
 */
export const RETRIEVED_CONTEXT_MARKER = '[Retrieved Context]';

export function isRetrievedContextMessage(content: string): boolean {
  return content.startsWith(RETRIEVED_CONTEXT_MARKER);
}

/**
 * Character budget for injected excerpts, derived from the chat model's context
 * window. Clamped so a 128k model does not drown the question in excerpts and a
 * 4k model still gets enough to answer.
 */
export function contextBudgetChars(contextLength?: number): number {
  const tokens = contextLength && contextLength > 0 ? contextLength : RAG_ASSUMED_CONTEXT;
  const chars = tokens * RAG_CONTEXT_FRACTION * 4;
  return Math.max(RAG_CONTEXT_MIN_CHARS, Math.min(RAG_CONTEXT_MAX_CHARS, Math.round(chars)));
}

export interface FormattedContext {
  text: string;
  usedChars: number;
  refs: RetrievedChunkRef[];
}

export interface FormatContextOptions {
  /** Best score across all candidates; drives the no-match message. */
  bestScore?: number;
  /** How the excerpts were chosen. Defaults to 'query'. */
  mode?: RetrievalMode;
  /** Set when part of a document was unreadable, so a miss is not proof of absence. */
  coverageWarning?: string;
  /** How many attached documents the search covered. Defaults to one. */
  documentCount?: number;
}

/**
 * The block injected when there is nothing to show. Silence, or an empty block,
 * makes the model either answer from general knowledge or announce that the
 * document "does not mention" something it was never given — an explicit
 * no-match instruction is the lesser failure.
 */
function emptyContextText(
  bestScore: number,
  mode: RetrievalMode,
  coverageWarning?: string,
  documentCount = 1
): string {
  if (mode === 'overview') {
    return [
      RETRIEVED_CONTEXT_MARKER,
      'The attached document yielded no searchable text, so no excerpts are available. Tell the user the document could not be read rather than answering from general knowledge.',
    ].join('\n');
  }

  const several = documentCount > 1;
  const scope = several ? `the ${documentCount} attached documents` : 'the attached document';
  const pronoun = several ? 'them' : 'it';

  return [
    RETRIEVED_CONTEXT_MARKER,
    `${scope} ${several ? 'were' : 'was'} searched for this question but no passage scored above the ${RAG_MIN_SCORE} floor (the closest was ${bestScore.toFixed(2)}).`,
    ...(coverageWarning ? [coverageWarning] : []),
    `You have not been shown any part of ${pronoun}. Do not answer from general knowledge, and do not claim ${several ? 'the documents lack' : 'the document lacks'} this information — tell the user that nothing matched closely` +
      (coverageWarning ? ' and explain that part of the document could not be read.' : ' and suggest rephrasing the question or using a more specific term.'),
  ].join('\n');
}

/**
 * Select excerpts by relevance, then present them in reading order. A chunk that
 * does not fit the remaining budget is skipped whole — a half excerpt reads as a
 * complete thought and misleads the model.
 *
 * Always returns a block: an empty selection yields the explicit no-match
 * instruction instead of nothing.
 */
export function formatRetrievedContext(
  results: RetrievalResult[],
  budgetChars: number,
  options: FormatContextOptions = {}
): FormattedContext {
  const mode = options.mode ?? 'query';

  if (results.length === 0) {
    return {
      text: emptyContextText(options.bestScore ?? 0, mode, options.coverageWarning, options.documentCount),
      usedChars: 0,
      refs: [],
    };
  }

  const selected: RetrievalResult[] = [];
  let usedChars = 0;

  for (const result of results) {
    // Weighted, not `text.length`: the budget is characters at the Latin ratio, and
    // a Chinese glyph costs several of those.
    const cost = contextWeight(result.text);
    if (selected.length > 0 && usedChars + cost > budgetChars) continue;
    selected.push(result);
    usedChars += cost;
  }

  selected.sort((a, b) => a.docId.localeCompare(b.docId) || a.page - b.page);

  const nameOf = (docId: string) => getIndex(docId)?.name ?? docId;

  // The section is what makes a citation findable in a 101-page book; a document
  // with no detectable headings has no section path, so the header loses the clause
  // rather than printing an empty `§`.
  const headerFor = (result: RetrievalResult): string => {
    const section = result.sectionPath ? `, §${result.sectionPath}` : '';
    const score = mode === 'overview' ? '' : ` (relevance ${result.score.toFixed(2)})`;
    return `--- ${nameOf(result.docId)}, p.${result.page}${section}${score} ---`;
  };

  const blocks = selected.map((result) => `${headerFor(result)}\n${result.text}`);

  const refs: RetrievedChunkRef[] = selected.map((result) => ({
    docId: result.docId,
    docName: nameOf(result.docId),
    chunkId: result.chunkId,
    page: result.page,
    score: result.score,
  }));

  const preamble =
    mode === 'overview'
      ? [
          RETRIEVED_CONTEXT_MARKER,
          'The user attached a large document without asking a specific question. Below are excerpts from the beginning and end of each attached document — a partial view, not the whole thing.',
          'If the user then asks something specific, say that you have only seen these excerpts and offer to search for a particular section.',
        ]
      : [
          RETRIEVED_CONTEXT_MARKER,
          'These excerpts were retrieved from the attached documents by semantic search over a local index. They are the only parts of those documents available to you — you do not have the full files.',
          'Answer from these excerpts and cite the page and section each one is labelled with. If they do not contain the answer, say so instead of filling the gap from general knowledge.',
        ];

  // A partial-coverage note matters most when nothing matched, but it is not a lie
  // worth telling only then: excerpts from a healthy document say nothing about the
  // one that was held back or half-read, and the model would otherwise present a
  // confident answer as though it had seen both files.
  const text = [...preamble, ...(options.coverageWarning ? [options.coverageWarning] : []), '', ...blocks].join('\n');

  return { text, usedChars, refs };
}

/**
 * The first and last few chunks of each indexed document, in document order.
 *
 * Used when the user sends an attachment with no question: there is nothing to
 * embed, yet the model still needs a sense of what the document is. These are
 * not relevance-ranked, so they carry no score.
 */
export function collectOverviewChunks(
  docIds: string[],
  perEnd = RAG_OVERVIEW_CHUNKS
): RetrievalResult[] {
  const picked: RetrievalResult[] = [];

  for (const docId of docIds) {
    const index = getIndex(docId);
    if (!index || index.chunks.length === 0) continue;

    const seen = new Set<string>();
    for (const chunk of [...index.chunks.slice(0, perEnd), ...index.chunks.slice(-perEnd)]) {
      if (seen.has(chunk.chunkId)) continue;
      seen.add(chunk.chunkId);
      picked.push({
        docId,
        chunkId: chunk.chunkId,
        page: chunk.page,
        pageMarker: chunk.pageMarker,
        text: chunk.text,
        score: 0,
        parentId: chunk.parentId,
        sectionPath: chunk.sectionPath,
      });
    }
  }

  return picked;
}

export interface RetrieveRequest {
  docIds: string[];
  query: string;
  embedModel: string;
  hostUrl?: string;
  signal?: AbortSignal;
}

/**
 * Embed the question and rank indexed chunks against it.
 *
 * An empty query is a valid state (the user attached a PDF and pressed send with
 * no text): there is nothing to embed, so this returns head/tail overview chunks
 * rather than guessing at an intent. Either way the caller tells the model a
 * document is attached.
 */
export async function retrieveContext(request: RetrieveRequest): Promise<RetrievalOutcome> {
  const { docIds, query, embedModel, hostUrl, signal } = request;

  const indexed = docIds.filter(hasIndex);
  if (indexed.length === 0) {
    return {
      ok: false,
      reason: 'no-index',
      message: 'None of the attached documents have a local index yet.',
    };
  }

  const indexes = indexed
    .map((docId) => getIndex(docId))
    .filter((index): index is VectorIndex => index !== undefined);
  const readable = indexes.filter((index) => index.chunks.length > 0);

  // Every attached document was refused at extraction: the reason belongs in the
  // conversation, and embedding the question would only cost a request to prove
  // what is already known.
  if (readable.length === 0) {
    const blocked = indexes.find((index) => index.capability);
    return {
      ok: false,
      reason: blocked?.capability?.kind ?? 'no-index',
      message:
        blocked?.capability?.message ??
        'The attached documents produced no searchable text.',
    };
  }

  // Each attached document can carry its own coverage note. `find` surfaced only the
  // first, so a partially unreadable second book went unmentioned while its excerpts
  // were still presented as the whole truth.
  const notes = [
    ...new Set(readable.map((index) => index.capability?.message).filter((message): message is string => !!message)),
  ];
  const warning = notes.length > 0 ? notes.join(' ') : undefined;
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    // Nothing to embed. Rather than guess an intent, hand the model the head and
    // tail of the document so it can at least frame what was attached.
    const chunks = collectOverviewChunks(readable.map((index) => index.docId));
    const usedChars = chunks.reduce((sum, chunk) => sum + contextWeight(chunk.text), 0);
    logger.log(`[RAG] Empty query; injecting ${chunks.length} overview excerpts`);
    return {
      ok: true,
      chunks,
      bestScore: 0,
      usedChars,
      mode: 'overview',
      documentCount: readable.length,
      coverageWarning: warning,
    };
  }

  const blindSpot = findQueryBlindSpot(indexes, trimmed);
  if (blindSpot) {
    logger.warn('[RAG] Question cannot match the index:', blindSpot.message);
    return { ok: false, reason: blindSpot.reason, message: blindSpot.message };
  }

  let queryVector: Float32Array;
  try {
    // One input, and no split-and-retry loop under it: a question long enough to
    // pass the embedder's window would come back as a refused request, so the part
    // that will not fit is dropped here and said out loud instead.
    const queryForEmbed = clipToEmbedBudget(trimmed);
    if (queryForEmbed !== trimmed) {
      logger.warn(
        `[RAG] Question too long to embed (${trimmed.length} chars); searched its first ${queryForEmbed.length}.`
      );
    }
    queryVector = normalize(await embedText(queryForEmbed, embedModel, hostUrl, signal));
  } catch (error) {
    const message = errorMessage(error);
    logger.error('[RAG] Query embedding failed:', message);
    return { ok: false, reason: 'embed-failed', message };
  }

  const { usable, rejected } = partitionIndexes(
    readable.map((index) => index.docId),
    embedModel,
    queryVector.length
  );

  if (usable.length === 0) {
    const first = rejected[0];
    logger.warn('[RAG] No attached index is compatible with the current embed model:', first?.message);
    return {
      ok: false,
      reason: first?.reason ?? 'no-index',
      message: rejected.map((failure) => failure.message).join(' '),
      indexModel: first?.indexModel,
    };
  }

  // A held-back document is a fact about the answer, not about the search: reading
  // "nothing from the second PDF matched" as "the second PDF does not discuss it"
  // is the failure this path exists to prevent.
  const coverageNote = [...notes, ...rejected.map((failure) => failure.message)].join(' ') || undefined;

  const chunks = searchIndexes(usable, queryVector, { topK: RAG_TOP_K });
  // Nothing cleared the floor, so the search cannot report a score for it; the
  // no-match message is only useful if it says how close the closest passage was.
  const bestScore = chunks.length > 0 ? chunks[0].score : bestChildScore(usable, queryVector);
  const usedChars = chunks.reduce((sum, chunk) => sum + contextWeight(chunk.text), 0);

  logger.log(
    `[RAG] Retrieved ${chunks.length} passages from ${usable.length}/${readable.length} indexed document(s) ` +
      `for "${trimmed.slice(0, 60)}", best score ${bestScore.toFixed(3)}`
  );

  return {
    ok: true,
    chunks,
    bestScore,
    usedChars,
    mode: 'query',
    documentCount: usable.length,
    coverageWarning: coverageNote,
  };
}
