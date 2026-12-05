/**
 * Extraction Capability Assessment
 *
 * Decides what an index is actually able to answer, from evidence gathered
 * during extraction rather than from a character count. A document can supply
 * 64,800 characters and still hold none of the text the user is asking about,
 * because pdf.js silently drops glyph runs whose font offers no route to
 * Unicode; the surviving Latin skeleton reads like a document, indices fine,
 * and then returns "nothing matched" for a question the file answers on screen.
 *
 * Two independent checks:
 *
 * - `assessExtraction` runs once per document, when it is routed to stuff /
 *   index / defer, and looks at how much drawn text was dropped. The result
 *   travels with the route into the index request.
 * - `findQueryBlindSpot` runs per question and asks whether the writing system
 *   of the question exists in the index at all.
 */

import {
  GLYPH_LOSS_MIN_SHOWS,
  RAG_GLYPH_LOSS_BLOCK_RATIO,
  RAG_GLYPH_LOSS_WARN_RATIO,
  RAG_SCRIPT_PRESENT_MIN_CHARS,
  RAG_SCRIPT_PRESENT_MIN_SHARE,
  RAG_MIN_EXTRACTED_CHARS,
} from '../../constants/rag';
import {
  addCensus,
  contentChars,
  describeScript,
  emptyCensus,
  presentScripts,
  queryScript,
} from '../../utils/rag/scriptCensus';
import type { DocumentCapability, GlyphLossReport, ScriptCensus, VectorIndex } from '../../types';

export interface ExtractionProfile {
  fileName: string;
  pageCount: number;
  totalChars: number;
  census: ScriptCensus;
  glyphLoss: GlyphLossReport;
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/**
 * Whether this extraction can be trusted, or should be refused.
 * Returns null when nothing is wrong.
 */
export function assessExtraction(profile: ExtractionProfile): DocumentCapability | null {
  const { fileName, glyphLoss, census, totalChars } = profile;
  const meaningful = contentChars(census);

  if (meaningful < RAG_MIN_EXTRACTED_CHARS) {
    return {
      kind: 'no-text',
      blocking: true,
      message:
        `"${fileName}" has no usable text layer: ${totalChars} characters were recovered across ` +
        `${profile.pageCount} pages. It is probably a scan, which needs OCR before it can be searched.`,
    };
  }

  if (glyphLoss.shows < GLYPH_LOSS_MIN_SHOWS || glyphLoss.ratio < RAG_GLYPH_LOSS_WARN_RATIO) {
    return null;
  }

  const missing = percent(glyphLoss.ratio);
  const survived = [...presentScripts(census, RAG_SCRIPT_PRESENT_MIN_SHARE, RAG_SCRIPT_PRESENT_MIN_CHARS)]
    .map(describeScript)
    .join(', ');

  if (glyphLoss.ratio >= RAG_GLYPH_LOSS_BLOCK_RATIO) {
    return {
      kind: 'glyph-loss',
      blocking: true,
      message:
        // Indexed anyway, this document answers in its own Latin scaffolding and
        // reads as an authoritative "the document does not say that".
        `"${fileName}" draws ${missing} of its text with fonts that carry no character mapping, so that ` +
        `text was never readable. Only fragments survived extraction${survived ? ` (${survived})` : ''}, ` +
        `which is not enough to search. Export the PDF with an embedded character map, or run OCR over it, ` +
        `and attach it again.`,
    };
  }

  return {
    kind: 'glyph-loss',
    blocking: false,
    message:
      `"${fileName}" was indexed, but ${missing} of its drawn text uses fonts with no character mapping ` +
      `and could not be read. Answers may miss whole sections of the document.`,
  };
}

export interface QueryBlindSpot {
  reason: 'glyph-loss' | 'script-missing';
  message: string;
}

function mergedCensus(indexes: VectorIndex[]): ScriptCensus {
  const merged = emptyCensus();
  for (const index of indexes) addCensus(merged, index.census);
  return merged;
}

/**
 * Whether the question is written in a script the index cannot contain.
 *
 * Cheap and exact: cross-script cosine similarity on the current embedder is
 * negative, so a Chinese question against Latin-only text is not a weak match,
 * it is no match — and saying so beats reporting "nothing found".
 */
export function findQueryBlindSpot(indexes: VectorIndex[], query: string): QueryBlindSpot | null {
  const script = queryScript(query);
  if (!script) return null;

  const searchable = indexes.filter((index) => index.chunks.length > 0);
  if (searchable.length === 0) return null;

  const census = mergedCensus(searchable);
  if (contentChars(census) < RAG_SCRIPT_PRESENT_MIN_CHARS) return null;

  const blocked = indexes.filter((index) => index.capability?.blocking);
  const present = presentScripts(census, RAG_SCRIPT_PRESENT_MIN_SHARE, RAG_SCRIPT_PRESENT_MIN_CHARS);
  if (present.includes(script)) {
    return null;
  }

  const names = (blocked.length > 0 ? blocked : searchable).map((index) => `"${index.name}"`);
  const where = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

  if (blocked.length > 0) {
    return {
      reason: 'glyph-loss',
      message:
        `${where} could not be read in full: its text is drawn with fonts that carry no character mapping, ` +
        `so ${describeScript(script)} in it was never extracted. This question cannot be answered from that file.`,
    };
  }

  return {
    reason: 'script-missing',
    message:
      `This question is written in ${describeScript(script)}, but ${where} holds none of it, so no passage can ` +
      `match it. Ask in the language the document is written in.`,
  };
}
