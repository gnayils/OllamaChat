/**
 * PDF transport for the evaluation harness.
 *
 * pdf.js is loaded here from the `legacy` build because that is the variant that
 * runs under Node; the extension loads the same library through its own worker
 * setup. Everything after the document is loaded — how items become text, the
 * page loop, the census, the glyph-loss probe — is the extension's own
 * `utils/rag/pdfPages.readPdfPages`, so the harness cannot drift from it.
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

export async function extractPages(path, { readPdfPages }) {
  // verbosity 0: pdf.js warns about the optional canvas package and about
  // standard font metrics, neither of which a text-layer read uses.
  const pdf = await getDocument({
    data: new Uint8Array(readFileSync(path)),
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    verbosity: 0,
  }).promise;

  return readPdfPages(pdf, path.split('/').pop(), OPS);
}
