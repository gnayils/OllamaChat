/**
 * Bundle pdf.js's CMaps into the extension.
 *
 * A Type0/CID font with no ToUnicode CMap can still be decoded when its
 * `/Registry` is a known collection (Adobe-GB1 and friends), because the CMap
 * files map those CIDs to Unicode. Without them pdf.js logs
 * "Ensure that the `cMapUrl` API parameter is provided" and returns an empty
 * string for every CJK glyph run — which is how a Chinese book extracted as
 * 64,806 characters with zero Chinese in it.
 *
 * They are copied rather than imported because they are 169 data files the
 * bundler has no reason to see, and `public/` is what Vite serves and ships
 * verbatim. The source is the installed `pdfjs-dist`, so the bundle can never
 * drift from the library version that reads it.
 */

import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// scripts/copy-cmaps.mjs -> scripts -> the repository root
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const cmapsDir = () => join(ROOT, 'node_modules', 'pdfjs-dist', 'cmaps');

/** Copy every `.bcmap` into `public/cmaps/`. Returns the file count. */
export function copyCMaps() {
  const source = cmapsDir();
  if (!existsSync(source)) throw new Error(`pdf.js cmaps not found at ${source}`);

  const target = join(ROOT, 'public', 'cmaps');
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true, filter: (src) => !src.endsWith('.map') });

  return readdirSync(target).filter((name) => name.endsWith('.bcmap')).length;
}
