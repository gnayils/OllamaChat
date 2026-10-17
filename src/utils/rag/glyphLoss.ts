/**
 * Glyph-Loss Probe (pure)
 *
 * pdf.js drops a glyph run entirely when the font carrying it offers no route to
 * Unicode: the run produces no text items, no empty items and no warning, so
 * getTextContent() returns a page that looks like a short document rather than a
 * truncated one. The operator list is where the drop happens, and a text-showing
 * operator that renders zero glyphs is the only fingerprint it leaves.
 *
 * Kept pure and given the operator codes rather than importing pdfjs so the
 * evaluation harness can run this exact production code over operator lists
 * captured from any build.
 */

/** Operator codes for the four ways a PDF shows a string. */
export const SHOW_OP_NAMES = [
  'showText',
  'showSpacedText',
  'nextLineShowText',
  'nextLineSetSpacingShowText',
] as const;

export interface GlyphLossAccumulator {
  shows: number;
  emptyShows: number;
}

export function emptyAccumulator(): GlyphLossAccumulator {
  return { shows: 0, emptyShows: 0 };
}

/**
 * Glyphs drawn by one text-showing operator, or null when the argument shape is
 * not recognised. An unknown shape is skipped entirely rather than counted as a
 * loss: this measure decides whether a document is searchable at all, so it may
 * only report what it can actually see.
 */
export function drawnGlyphCount(arg: unknown): number | null {
  const first = Array.isArray(arg) ? arg[0] : (arg as { glyphs?: unknown } | null)?.glyphs;
  if (typeof first === 'string') return first.length;
  if (first && typeof first === 'object' && typeof (first as ArrayLike<unknown>).length === 'number') {
    return (first as ArrayLike<unknown>).length;
  }
  return null;
}

/** Add one page's operator list to the running totals. */
export function accumulateGlyphLoss(
  operatorList: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  showOps: Set<number>,
  acc: GlyphLossAccumulator
): void {
  for (let i = 0; i < operatorList.fnArray.length; i++) {
    if (!showOps.has(operatorList.fnArray[i])) continue;
    const glyphs = drawnGlyphCount(operatorList.argsArray[i]);
    if (glyphs === null) continue;
    acc.shows++;
    if (glyphs === 0) acc.emptyShows++;
  }
}

export function finalizeGlyphLoss(acc: GlyphLossAccumulator): { shows: number; emptyShows: number; ratio: number } {
  return {
    shows: acc.shows,
    emptyShows: acc.emptyShows,
    ratio: acc.shows > 0 ? acc.emptyShows / acc.shows : 0,
  };
}
