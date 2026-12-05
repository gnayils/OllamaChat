/**
 * Browser tab shapes.
 *
 * `TabInfo` lives here rather than in the page↔worker protocol because it is a
 * data shape used by the composer, the context processor and the worker alike.
 * Keeping it in `shared/messaging` made `utils/` depend on the protocol module.
 */

export interface TabInfo {
  id: number;
  title: string;
  url: string;
  favIconUrl?: string;
  /** Extracted page text, present only on responses that carry content. */
  content?: string;
}
