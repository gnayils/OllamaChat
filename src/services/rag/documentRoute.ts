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
 */

import { RAG_THRESHOLD_CHARS } from '../../constants/rag';
import { makeDocId } from '../../utils/rag/chunker';
import { contextWeight } from '../../utils/rag/cjk';
import type { DocumentCapability, PdfPage } from '../../types';

export interface ExtractedDocument {
  file: { name: string; size: number; lastModified: number };
  pages: PdfPage[];
}

/**
 * `stuff` sends the flattened pages with the message, `index` starts a
 * retrieval index, and `defer` holds the document until the embedding model
 * the index needs has been installed.
 */
export type DocumentRoute =
  | { kind: 'stuff' }
  | { kind: 'index'; docId: string }
  | { kind: 'defer'; docId: string };

/**
 * The ceiling is a token ceiling wearing a character count, so it is compared
 * against weighted characters: a 20,000-character Chinese book is nothing like
 * 5,000 tokens and stuffing it is the failure this branch exists to prevent.
 */
export function routeExtractedDocument(
  document: ExtractedDocument,
  capability: DocumentCapability | null,
  options: { hasEmbedModel: boolean }
): DocumentRoute {
  const weightedChars = document.pages.reduce((sum, page) => sum + contextWeight(page.text), 0);
  const wantsIndex = capability?.blocking === true || weightedChars > RAG_THRESHOLD_CHARS;

  if (!wantsIndex) return { kind: 'stuff' };

  const docId = makeDocId(document.file);
  if (capability?.blocking || options.hasEmbedModel) return { kind: 'index', docId };

  return { kind: 'defer', docId };
}
