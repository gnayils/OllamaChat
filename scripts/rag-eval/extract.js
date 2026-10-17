/**
 * PDF extraction through the production helpers.
 *
 * pdf.js is loaded here from the `legacy` build because that is the variant that
 * runs under Node; the extension loads the same library through its own worker
 * setup. Everything that decides the harness's numbers — how items become text,
 * the script census, the glyph-loss probe — is the extension's own code.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * The same CMaps production bundles, read straight from `node_modules` here.
 * Production passes `chrome.runtime.getURL('cmaps/')` because the extension
 * worker resolves it against its own origin; without them pdf.js returns an
 * empty string for every CID-coded CJK glyph run, so measuring extraction
 * quality here meant measuring a broken reader.
 */
const CMAP_URL = fileURLToPath(new URL('../../node_modules/pdfjs-dist/cmaps/', import.meta.url));

export async function extractPages(path, { joinTextItems, censusText, addCensus, emptyCensus, SHOW_OP_NAMES, accumulateGlyphLoss, emptyAccumulator, finalizeGlyphLoss }) {
  // verbosity 0: pdf.js warns about the optional canvas package and about
  // standard font metrics, neither of which a text-layer read uses.
  const pdf = await getDocument({
    data: new Uint8Array(readFileSync(path)),
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    verbosity: 0,
  }).promise;

  const showOps = new Set(
    SHOW_OP_NAMES.map((name) => OPS[name]).filter((code) => typeof code === 'number')
  );

  const pages = [];
  const census = emptyCensus();
  const loss = emptyAccumulator();
  let totalChars = 0;
  let emptyPageCount = 0;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const text = joinTextItems(textContent.items);

    if (showOps.size > 0) {
      try {
        accumulateGlyphLoss(await page.getOperatorList(), showOps, loss);
      } catch {
        // Same posture as production: the probe must not cost a readable page.
      }
    }

    page.cleanup?.();

    if (text.length === 0) {
      emptyPageCount++;
      continue;
    }

    const pageCensus = censusText(text);
    addCensus(census, pageCensus);
    totalChars += text.length;
    pages.push({ page: pageNum, text, census: pageCensus });
  }

  return {
    fileName: path.split('/').pop(),
    pageCount: pdf.numPages,
    pages,
    totalChars,
    emptyPageCount,
    census,
    glyphLoss: finalizeGlyphLoss(loss),
  };
}
