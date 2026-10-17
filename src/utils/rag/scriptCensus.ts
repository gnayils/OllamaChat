/**
 * Script Census
 *
 * Pure character accounting over extracted text. Retrieval quality is a second
 * order concern: an index can only answer in the writing systems it actually
 * contains, and a PDF that draws Chinese glyphs without carrying a CID-to-Unicode
 * mapping extracts as Latin fragments while still clearing any character-count
 * floor. This module is what makes that visible.
 */

import type { ScriptCensus, ScriptTag } from '../../types';

const SCRIPT_TAGS: ScriptTag[] = ['cjk', 'kana', 'hangul', 'latin', 'digits', 'symbols'];

export function emptyCensus(): ScriptCensus {
  return { cjk: 0, kana: 0, hangul: 0, latin: 0, digits: 0, symbols: 0, whitespace: 0 };
}

function classify(code: number): keyof ScriptCensus {
  if (code <= 0x20 || code === 0x3000 || code === 0xa0) return 'whitespace';
  // Hiragana, Katakana, and the CJK punctuation that only appears with them.
  if (code >= 0x3040 && code <= 0x30ff) return 'kana';
  if (code >= 0xac00 && code <= 0xd7af) return 'hangul';
  if (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x20000 && code <= 0x2fdf)
  ) {
    return 'cjk';
  }
  if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) return 'latin';
  // Latin-1 letters that behave like words: accented, plus the extended block.
  if ((code >= 0xc0 && code <= 0xff) || (code >= 0x100 && code <= 0x17f)) return 'latin';
  if (code >= 0x30 && code <= 0x39) return 'digits';
  return 'symbols';
}

export function censusText(text: string): ScriptCensus {
  const census = emptyCensus();
  for (const character of text) {
    census[classify(character.codePointAt(0) ?? 0)]++;
  }
  return census;
}

export function addCensus(target: ScriptCensus, source: ScriptCensus): ScriptCensus {
  for (const tag of SCRIPT_TAGS) target[tag] += source[tag];
  target.whitespace += source.whitespace;
  return target;
}

/** Characters that carry meaning: everything but whitespace. */
export function contentChars(census: ScriptCensus): number {
  return SCRIPT_TAGS.reduce((sum, tag) => sum + census[tag], 0);
}

export function scriptShare(census: ScriptCensus, tag: ScriptTag): number {
  const total = contentChars(census);
  return total === 0 ? 0 : census[tag] / total;
}

/**
 * Writing systems worth querying for: those with enough mass that a question in
 * that script should find something. A document with 40 stray symbols is not
 * "searchable in symbols".
 */
export function presentScripts(census: ScriptCensus, minShare: number, minChars: number): ScriptTag[] {
  return SCRIPT_TAGS.filter((tag) => census[tag] >= minChars && scriptShare(census, tag) >= minShare);
}

/**
 * The dominant script of a question, or null when it carries no writing system.
 *
 * Mixed CJK+Latin questions resolve to whichever carries more mass, which is
 * also whichever the answer is expected to be written in. Digits and symbols
 * are excluded on purpose: they are shared by every language, so "???" has no
 * script and must not be told it cannot match a document.
 */
const QUERY_SCRIPTS: ScriptTag[] = ['cjk', 'kana', 'hangul', 'latin'];

export function queryScript(query: string): ScriptTag | null {
  const census = censusText(query);
  let best: ScriptTag | null = null;
  for (const tag of QUERY_SCRIPTS) {
    if (census[tag] > 0 && (!best || census[tag] > census[best])) best = tag;
  }
  return best;
}

const SCRIPT_LABEL: Record<ScriptTag, string> = {
  cjk: 'Chinese or Japanese characters',
  kana: 'Japanese kana',
  hangul: 'Korean characters',
  latin: 'Latin text',
  digits: 'digits',
  symbols: 'symbols',
};

export function describeScript(tag: ScriptTag): string {
  return SCRIPT_LABEL[tag];
}
