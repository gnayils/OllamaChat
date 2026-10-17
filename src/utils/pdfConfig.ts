/**
 * PDF.js Configuration for Chrome Extension
 * Configures the worker source and the CMap location for pdfjs-dist
 */

import * as pdfjsLib from 'pdfjs-dist';

// Configure worker source using the bundled worker
// For Chrome extensions, we use the ESM build which handles workers properly
const pdfjsWorkerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

/**
 * Where the worker finds the CMap files that translate CID-coded glyph ids back
 * to Unicode, for fonts that carry no ToUnicode CMap of their own.
 *
 * Absolute because the worker resolves it against its own URL, and
 * `chrome-extension://<id>/cmaps/` is same-origin to it, so no
 * `web_accessible_resources` entry is needed. The files are copied into
 * `public/cmaps/` at build time by scripts/copy-cmaps.mjs.
 */
export const pdfCMapUrl = chrome.runtime.getURL('cmaps/');

export { pdfjsLib };
