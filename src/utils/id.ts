/**
 * One identity format for everything the app creates locally: message ids,
 * attachment chips, retrieval notices and the request ids that correlate a
 * stream with its port.
 *
 * The prefix keeps ids readable wherever they surface (React keys, logs), and
 * the UUID makes two ids minted in the same millisecond distinct — the
 * assistant message used to offset its `Date.now()` id by 1 ms to dodge
 * exactly that collision.
 */

export const createId = (prefix: string): string => `${prefix}-${crypto.randomUUID()}`;
