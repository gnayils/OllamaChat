/**
 * Turns the composer's draft into the message contract.
 *
 * These rules — what counts as sendable, which attachments are complete, and
 * how a tab reference is written — belong to the composer's contract, not to
 * the textarea markup, so they can be exercised without a DOM.
 */

import type { ComposerSubmission, TabInfo } from '../../types';
import { formatTabReferences } from '../../utils/tabContext';
import type {
  ImageAttachment,
  PdfAttachment,
  TextFileAttachment,
} from './types';

export interface ComposerDraft {
  text: string;
  images: ImageAttachment[];
  tabs: TabInfo[];
  pdfs: PdfAttachment[];
  textFiles: TextFileAttachment[];
}

export function buildComposerSubmission(draft: ComposerDraft): ComposerSubmission | undefined {
  const text = draft.text.trim();

  // Matching the previous rule: any attached item makes the draft sendable,
  // even one that is still extracting. Only completed items reach the payload.
  const hasContent = text.length > 0
    || draft.images.length > 0
    || draft.tabs.length > 0
    || draft.pdfs.length > 0
    || draft.textFiles.length > 0;

  if (!hasContent) return undefined;

  // Indexed documents travel with an empty `content` and a `docId`; the text
  // lives in the vector store and is retrieved per question.
  const pdfs = draft.pdfs
    .filter((pdf) => !pdf.extracting && !pdf.error && pdf.content !== undefined && pdf.pageCount !== undefined)
    .map((pdf) => ({
      name: pdf.name,
      content: pdf.content!,
      pageCount: pdf.pageCount!,
      docId: pdf.docId,
    }));

  const textFiles = draft.textFiles
    .filter((file) => !file.extracting && !file.error && file.content !== undefined && file.size !== undefined)
    .map((file) => ({
      name: file.name,
      content: file.content!,
      size: file.size!,
    }));

  const tabReferences = formatTabReferences(draft.tabs);

  return {
    content: tabReferences ? (text ? `${text} ${tabReferences}` : tabReferences) : text,
    images: draft.images.map((image) => image.base64),
    pdfs,
    textFiles,
  };
}
