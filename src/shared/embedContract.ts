/**
 * The embedding length contract
 *
 * `/api/embed` is called with `truncate:false`, so an input that will not fit the
 * model's window comes back as an error instead of a vector of its own prefix. That
 * error is a signal the pipeline is built to act on — split the child and re-embed —
 * and both sides of the extension boundary need to recognise it: the background, so
 * it does not report a handled recovery as a failure, and the page, which does the
 * recovering.
 *
 * Kept out of src/api/ollama/client.ts because that module is the background's: the
 * page reaches Ollama only through chrome.runtime.sendMessage.
 */

/**
 * Whether an embedding failure is the server refusing an input that will not fit
 * the model's window.
 *
 * Measured against a local Ollama: `/api/embed` with `truncate:false` answers HTTP
 * 400 and the deprecated `/api/embeddings` HTTP 500, both with
 * `{"error":"the input length exceeds the context length"}`. Only the wording is
 * matchable — an ApiError does not survive chrome.runtime.sendMessage, so what
 * reaches the page is its message string, and the background sees the same one.
 */
export function isOversizeRejection(error: unknown): boolean {
  return error instanceof Error && /exceeds the context length/i.test(error.message);
}
