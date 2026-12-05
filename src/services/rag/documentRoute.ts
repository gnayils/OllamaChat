/**
 * How a freshly extracted document joins the conversation.
 *
 * Small documents go into the prompt whole, which is strictly more accurate
 * than top-k retrieval, so there is no reason to retrieve. Large ones are
 * searched instead: stuffing them either truncates or pushes the question out
 * of the model's context window.
 *
 * A document whose text was dropped on the way out of the PDF goes to the index
 * whatever its size, because an empty index with a recorded reason beats 3,000
 * characters of Latin scaffolding handed to the model as if it were the book.
 * That index needs no embedding model — it holds only the reason — so it is
 * built even when none is installed.
 *
 * The extraction assessment is computed here, once. Its result travels with the
 * route into the index request, so the gate that decides stuff-vs-index and the
 * gate that decides whether an index may be trusted are the same judgement.
 */

import { RAG_THRESHOLD_CHARS } from '../../constants/rag';
import { makeDocId } from '../../utils/rag/chunker';
import { contextWeight } from '../../utils/rag/cjk';
import { assessExtraction } from './capability';
import type { DocumentCapability, GlyphLossReport, PdfPage, ScriptCensus } from '../../types';

export interface ExtractedDocument {
  file: { name: string; size: number; lastModified: number };
  pages: PdfPage[];
  totalChars: number;
  pageCount: number;
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
}

/**
 * `stuff` sends the flattened pages with the message, `index` starts a
 * retrieval index, and `defer` holds the document until the embedding model
 * the index needs has been installed.
 *
 * `capability` is the assessment the route was decided on: null when nothing is
 * wrong, a warning for a partly readable document, a blocking reason when the
 * text cannot be searched.
 */
export type DocumentRoute =
  | { kind: 'stuff'; capability: DocumentCapability | null }
  | { kind: 'index'; docId: string; capability: DocumentCapability | null }
  | { kind: 'defer'; docId: string; capability: DocumentCapability | null };

/**
 * The ceiling is a token ceiling wearing a character count, so it is compared
 * against weighted characters: a 20,000-character Chinese book is nothing like
 * 5,000 tokens and stuffing it is the failure this branch exists to prevent.
 */
export function routeExtractedDocument(
  document: ExtractedDocument,
  options: { hasEmbedModel: boolean }
): DocumentRoute {
  const capability = assessExtraction({
    fileName: document.file.name,
    pageCount: document.pageCount,
    totalChars: document.totalChars,
    census: document.census,
    glyphLoss: document.glyphLoss,
  });

  const weightedChars = document.pages.reduce((sum, page) => sum + contextWeight(page.text), 0);
  const wantsIndex = capability?.blocking === true || weightedChars > RAG_THRESHOLD_CHARS;

  if (!wantsIndex) return { kind: 'stuff', capability };

  const docId = makeDocId(document.file);
  if (capability?.blocking || options.hasEmbedModel) return { kind: 'index', docId, capability };

  return { kind: 'defer', docId, capability };
}
