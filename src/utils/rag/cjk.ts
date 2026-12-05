/**
 * Script tests shared by extraction and chunking.
 *
 * Whether a character is CJK decides how text is rejoined after pdf.js hands back
 * one item per font run, how big an embedding unit may be, and whether a line can
 * be a heading — so it has to be one answer, not three that drift apart.
 */

import { CJK_CONTEXT_WEIGHT } from '../../constants/rag';

const CJK_RANGES: [number, number][] = [
  [0x3040, 0x30ff], // Hiragana, Katakana
  [0x3400, 0x4dbf], // CJK Unified Ideographs Extension A
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0xf900, 0xfaff], // CJK Compatibility Ideographs
  [0xac00, 0xd7af], // Hangul Syllables
  // Punctuation belongs with the script that uses it: 、。「」 are drawn at an
  // ideograph's width and tokenize like one, so leaving them out made a Chinese
  // paragraph read as mostly Latin and hand back the Latin budget.
  [0x3001, 0x303f], // CJK Symbols and Punctuation
  [0xff01, 0xff60], // Fullwidth forms, including ，：；？！ and （）
];

/** Code-point level test, so a surrogate pair is judged as one character. */
export function isCjkCodePoint(code: number): boolean {
  return CJK_RANGES.some(([low, high]) => code >= low && code <= high);
}

export function isCjkChar(character: string | undefined): boolean {
  if (character === undefined) return false;
  return isCjkCodePoint(character.codePointAt(0) ?? 0);
}

/** Share of a string's characters that are CJK, in 0..1. */
export function cjkShare(text: string): number {
  if (text.length === 0) return 0;
  let cjk = 0;
  for (const character of text) {
    if (isCjkCodePoint(character.codePointAt(0) ?? 0)) cjk++;
  }
  return cjk / text.length;
}

/**
 * What a string costs against a character budget written for Latin.
 *
 * Every budget in this pipeline is `tokens * 4` characters, which is the Latin
 * ratio; a Chinese glyph is worth several of those, so counting it as one lets a
 * document that fits the budget on paper overflow the model's window in practice.
 */
export function contextWeight(text: string): number {
  let weight = 0;
  for (const character of text) {
    weight += isCjkCodePoint(character.codePointAt(0) ?? 0) ? CJK_CONTEXT_WEIGHT : 1;
  }
  return weight;
}

/**
 * Cut a string at a CJK-weighted limit without splitting a surrogate pair.
 * The returned slice costs at most `maxWeight` against `contextWeight`.
 */
export function truncateByContextWeight(text: string, maxWeight: number): string {
  if (maxWeight <= 0) return '';

  let weight = 0;
  let end = 0;

  for (const character of text) {
    const cost = isCjkCodePoint(character.codePointAt(0) ?? 0) ? CJK_CONTEXT_WEIGHT : 1;
    if (weight + cost > maxWeight) break;
    weight += cost;
    end += character.length;
  }

  return text.slice(0, end);
}
