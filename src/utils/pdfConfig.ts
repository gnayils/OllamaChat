/**
 * PDF.js Configuration for Chrome Extension
 * Configures the worker source for pdfjs-dist
 */

import * as pdfjsLib from 'pdfjs-dist';

// Configure worker source using the bundled worker
// For Chrome extensions, we use the ESM build which handles workers properly
const pdfjsWorkerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export { pdfjsLib };
