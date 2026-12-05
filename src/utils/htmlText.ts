/**
 * HTML text helpers shared by search parsing, URL normalization and page
 * extraction. Kept separate from `htmlParser.ts` so the parser can import the
 * URL normalizer without a cycle.
 */

/** HTML entity map for common named entities. */
const HTML_ENTITIES: Record<string, string> = {
  // Spacing entities
  '&nbsp;': '\u00A0',
  '&ensp;': '\u2002',
  '&emsp;': '\u2003',
  '&thinsp;': '\u2009',

  // Basic entities
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",

  // Punctuation and symbols
  '&middot;': '\u00B7',
  '&bull;': '\u2022',
  '&hellip;': '\u2026',
  '&ndash;': '\u2013',
  '&mdash;': '\u2014',
  '&lsquo;': '\u2018',
  '&rsquo;': '\u2019',
  '&ldquo;': '\u201C',
  '&rdquo;': '\u201D',
  '&copy;': '\u00A9',
  '&reg;': '\u00AE',
  '&trade;': '\u2122',
  '&deg;': '\u00B0',
  '&times;': '\u00D7',
  '&divide;': '\u00F7',
  '&plusmn;': '\u00B1',
};

/**
 * Strip tags and decode entities from a fragment.
 *
 * Handles named entities, numeric character references and hex references.
 * Newlines are preserved; callers that need a single line must collapse them.
 */
export function cleanHtmlText(text?: string): string {
  if (!text) return '';

  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return num > 0 && num < 0x10FFFF ? String.fromCharCode(num) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const num = Number.parseInt(hex, 16);
      return num > 0 && num < 0x10FFFF ? String.fromCharCode(num) : '';
    })
    .replace(/&([a-zA-Z0-9]+);/g, (_, entity) => {
      const fullEntity = `&${entity};`;
      return HTML_ENTITIES[fullEntity] || fullEntity;
    })
    .trim();
}
