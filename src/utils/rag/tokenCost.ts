/**
 * What a string costs the embedding model
 *
 * `/api/embed` measures inputs in tokens and refuses anything past the model's
 * window, but the chunker cuts text in characters. This is the conversion between
 * the two, so a child's character count is chosen from what the server will accept
 * rather than from what looks reasonable in Latin prose.
 *
 * The weights are measured, not guessed — see `TOKEN_COST_SYMBOL` in
 * src/constants/rag.ts for the per-class numbers behind them. This is deliberately
 * an estimate: the authority stays the refusal, and src/services/rag/embedding.ts
 * is what recovers when the estimate is wrong.
 *
 * Pure.
 */

import { EMBED_TOKEN_BUDGET, TOKEN_COST_CJK, TOKEN_COST_SYMBOL, TOKEN_COST_WORD } from '../../constants/rag';
import { isCjkCodePoint } from './cjk';

/** Characters that the tokenizer carries along with the word it follows. */
const ATTACHED = /[\p{L}\p{N}\s]/u;

/** Where a shortened query may be cut without leaving half a clause. */
const CLAUSE_BREAK = /[\s,;:!?.。，；：！？、]/u;

function costOf(character: string): number {
  const code = character.codePointAt(0) ?? 0;
  if (isCjkCodePoint(code)) return TOKEN_COST_CJK;
  return ATTACHED.test(character) ? TOKEN_COST_WORD : TOKEN_COST_SYMBOL;
}

/** Estimated token cost, rounded up so a comparison against the budget is never optimistic. */
export function estimateEmbedTokens(text: string): number {
  let cost = 0;
  for (const character of text) {
    cost += costOf(character);
  }
  return Math.ceil(cost);
}

/**
 * How many characters of this exact text fit the embedder's window.
 *
 * Density is taken from the text itself, which is what a plain character ceiling
 * cannot do: an ASCII-art diagram — `T1 ----+-----------+---->` — is mostly dashes
 * and is refused at half the length of the Chinese sentence next to it.
 */
export function embedCharCeiling(text: string): number {
  if (text.length === 0) return Number.POSITIVE_INFINITY;
  return Math.floor((text.length * EMBED_TOKEN_BUDGET) / estimateEmbedTokens(text));
}

/**
 * The longest prefix of `text` the embedder will accept, cut at a clause break
 * where one is available near the end.
 *
 * A question is embedded as one input, so unlike a document it has no split-and-
 * retry loop underneath it: pasted a paragraph long, it would otherwise come back
 * as a failed search.
 */
export function clipToEmbedBudget(text: string): string {
  if (estimateEmbedTokens(text) <= EMBED_TOKEN_BUDGET) return text;

  let end = 0;
  let cost = 0;
  for (const character of text) {
    cost += costOf(character);
    if (cost > EMBED_TOKEN_BUDGET) break;
    end += character.length;
  }

  const floor = Math.floor(end / 2);
  for (let offset = end; offset > floor; offset--) {
    if (CLAUSE_BREAK.test(text[offset - 1] ?? '')) {
      return text.slice(0, offset).trim();
    }
  }
  return text.slice(0, end).trim();
}
