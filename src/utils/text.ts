/**
 * Text normalization shared by every extractor.
 *
 * PDF pages and text files arrive with different line endings, runs of spaces
 * and blank-line padding; the model sees one shape regardless of where the text
 * came from. This is the only implementation — a second one drifted inside the
 * PDF processor and silently applied different rules.
 */
export function normalizeExtractedText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .join('\n');
}
