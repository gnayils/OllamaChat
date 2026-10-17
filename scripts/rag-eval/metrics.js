/**
 * Retrieval metrics
 *
 * Pure arithmetic over ranked hits, so the numbers in the report can be argued
 * with. `relevant` means the hit cites the page a label says holds the answer;
 * a chunk on any other page is a distractor however well it reads.
 *
 * Two rankings are measured separately: the raw one, which scores every chunk
 * and so judges the embedder plus the chunker, and the one production search
 * actually returns, which also judges the score floor and the relative window.
 * A regression is much easier to explain when it is already known which of the
 * two moved.
 */

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Duplication is what the old overlap re-embedded: chunks holding more characters
 * than the text they were cut from. With small-to-big the children partition that
 * text instead of restating it, so this is expected to go slightly negative — the
 * fragment floor is the shortfall, not lost content.
 *
 * It is measured against the parents, not the pages: a page's characters include
 * the running heads and table-of-contents leaders the block model throws away on
 * purpose, and counting those as loss made a document read as 17% unsearchable
 * when every word of its body was indexed.
 */
export function duplicationRatio(chunks, parents) {
  const indexedChars = parents.reduce((sum, parent) => sum + parent.text.length, 0);
  const chunkChars = chunks.reduce((sum, chunk) => sum + chunk.text.length, 0);
  if (indexedChars === 0) return 0;
  return chunkChars / indexedChars - 1;
}

function band(values) {
  const sizes = [...values].sort((a, b) => a - b);
  return {
    count: sizes.length,
    medianChars: Math.round(median(sizes)),
    minChars: sizes.length ? sizes[0] : 0,
    maxChars: sizes.length ? sizes[sizes.length - 1] : 0,
  };
}

/**
 * `tokenCost` is the production estimator (`estimateEmbedTokens` plus the budget it
 * is measured against), because "how close was the guess to a refusal" is only an
 * honest number if the guess is the one that ships. The server's refusal stays the
 * authority; `overBudget` above 0 is a refusal waiting to happen.
 */
export function chunkStats(plan, pages, tokenCost) {
  const { children, parents } = plan;
  const childChars = children.reduce((sum, child) => sum + child.text.length, 0);
  const costs = children.map((child) => tokenCost.estimate(child.text));
  return {
    ...band(children.map((child) => child.text.length)),
    pages: pages.length,
    pageChars: pages.reduce((sum, page) => sum + page.text.length, 0),
    childChars,
    parentCount: parents.length,
    parentBand: band(parents.map((parent) => parent.text.length)),
    parentChars: parents.reduce((sum, parent) => sum + parent.text.length, 0),
    maxTokens: costs.length ? Math.max(...costs) : 0,
    tokenBudget: tokenCost.budget,
    /** Children the shipped estimator says will not fit the embedder's window. */
    overBudget: costs.filter((cost) => cost > tokenCost.budget).length,
    duplication: duplicationRatio(children, parents),
    kinds: children.reduce((counts, child) => {
      counts[child.kind] = (counts[child.kind] ?? 0) + 1;
      return counts;
    }, {}),
  };
}

const pct = (value) => `${(value * 100).toFixed(0)}%`;
const num = (value) => (value === null || value === undefined ? '   -  ' : value.toFixed(3));

export function evaluate(labels, rawRanking, returnedRanking) {
  const rows = labels.map((label) => {
    const raw = rawRanking(label);
    const returned = returnedRanking(label);
    const rank = raw.findIndex((hit) => hit.page === label.expect);
    // Sorted best-first, so the first of each group is its strongest member.
    const bestRelevant = rank === -1 ? null : raw[rank].score;
    const bestDistractor = (raw.find((hit) => hit.page !== label.expect) ?? { score: null }).score;

    return {
      id: label.id,
      query: label.query,
      expect: label.expect,
      rank: rank === -1 ? null : rank + 1,
      bestRelevant,
      bestDistractor,
      returnedCount: returned.length,
      returnedChars: returned.reduce((sum, hit) => sum + (hit.text?.length ?? 0), 0),
      returnedTopPage: returned.length > 0 ? returned[0].page : null,
      hitAt1: returned.length > 0 && returned[0].page === label.expect,
      hitAt4: returned.slice(0, 4).some((hit) => hit.page === label.expect),
      dropped: returned.length === 0 && rank !== -1,
    };
  });

  const n = rows.length || 1;
  const relevantScores = rows.map((row) => row.bestRelevant).filter((value) => value !== null);
  const distractorScores = rows.map((row) => row.bestDistractor).filter((value) => value !== null);

  return {
    rows,
    hitAt1: rows.filter((row) => row.hitAt1).length / n,
    hitAt4: rows.filter((row) => row.hitAt4).length / n,
    rawHitAt1: rows.filter((row) => row.rank === 1).length / n,
    rawHitAt4: rows.filter((row) => row.rank !== null && row.rank <= 4).length / n,
    mrr: rows.reduce((sum, row) => sum + (row.rank === null ? 0 : 1 / row.rank), 0) / n,
    droppedByFloor: rows.filter((row) => row.dropped).length,
    /**
     * What the model is handed per answer. Small-to-big moves this without moving
     * the ranking, so a change in answer quality at a constant hit@1 is explained
     * by the reading unit getting bigger, not by the retriever getting smarter.
     */
    medianPassages: median(rows.map((row) => row.returnedCount)),
    medianInjectedChars: median(rows.map((row) => row.returnedChars)),
    /**
     * The band a single absolute score floor would have to fit inside: the floor
     * must sit at or under the weakest best-correct-hit to never lose an answer,
     * and above the strongest best-distractor to never admit one. When the first
     * is below the second, no absolute threshold can do both and the ranking
     * itself, not the floor, is what needs fixing.
     */
    floorCeiling: relevantScores.length ? Math.min(...relevantScores) : null,
    floorLowerBound: distractorScores.length ? Math.max(...distractorScores) : null,
    medianRelevant: median(relevantScores),
    medianDistractor: median(distractorScores),
  };
}

export function formatReport({ file, capability, stats, embedRequests, droppedChildren = 0, result }) {
  const lines = [];
  lines.push(`Document    ${file.fileName} — ${file.pageCount} pages, ${file.totalChars} chars, ${file.emptyPageCount} empty`);
  lines.push(
    `Census      cjk=${file.census.cjk} kana=${file.census.kana} hangul=${file.census.hangul} ` +
      `latin=${file.census.latin} digits=${file.census.digits} symbols=${file.census.symbols}`
  );
  lines.push(`Glyph loss  shows=${file.glyphLoss.shows} empty=${file.glyphLoss.emptyShows} ratio=${file.glyphLoss.ratio.toFixed(3)}`);
  lines.push(
    capability
      ? `Capability  ${capability.kind}${capability.blocking ? ' (blocking)' : ' (warning)'} — ${capability.message}`
      : 'Capability  clean'
  );
  lines.push('');
  lines.push(
    `Children    ${stats.count} over ${stats.pages} pages, median ${stats.medianChars} chars, min ${stats.minChars}, max ${stats.maxChars}, ` +
      `max ${stats.maxTokens} tokens against a ${stats.tokenBudget} budget (${stats.overBudget} over)`
  );
  lines.push(
    `Parents     ${stats.parentCount}, median ${stats.parentBand.medianChars} chars, min ${stats.parentBand.minChars}, max ${stats.parentBand.maxChars}`
  );
  lines.push(`Block mix   ${Object.entries(stats.kinds).map(([kind, count]) => `${kind}=${count}`).join(' ') || 'none'}`);
  lines.push(
    `Duplication ${pct(stats.duplication)} (${stats.childChars} child chars from ${stats.parentChars} indexed chars)`
  );
  // Parents re-join their blocks with a blank line, so indexed can exceed page text
  // by that much; only a real shortfall is worth naming.
  const unindexed = Math.max(0, stats.pageChars - stats.parentChars);
  lines.push(
    `Coverage    ${pct(Math.min(1, stats.parentChars / Math.max(1, stats.pageChars)))} of the page text indexed` +
      (unindexed > 0 ? `, ${unindexed} chars dropped as furniture` : '')
  );
  lines.push(`Embed calls ${embedRequests} requests`);
  if (droppedChildren > 0) {
    lines.push(`Dropped     ${droppedChildren} child(ren) refused by the embedder even after every split`);
  }
  lines.push('');

  if (result.rows.length > 0) {
    lines.push(`ranker      hit@1 ${pct(result.rawHitAt1)}   hit@4 ${pct(result.rawHitAt4)}   MRR ${result.mrr.toFixed(3)}   (every chunk scored, no floor)`);
    lines.push(`shipped     hit@1 ${pct(result.hitAt1)}   hit@4 ${pct(result.hitAt4)}   answers discarded by the floor: ${result.droppedByFloor}`);
    lines.push(`injected    median ${result.medianPassages} passages, ${result.medianInjectedChars} chars per answer`);
    lines.push(
      `band        weakest best-correct ${num(result.floorCeiling)} (floor must be under this) vs ` +
        `strongest distractor ${num(result.floorLowerBound)} (floor must be over this)`
    );
    lines.push(`medians     relevant ${num(result.medianRelevant)} vs distractor ${num(result.medianDistractor)}`);
    lines.push('');
    lines.push('query                        exp got  rank  correct distractor');
    for (const row of result.rows) {
      const mark = row.hitAt1 ? 'hit1' : row.hitAt4 ? 'hit4' : row.dropped ? 'floor' : ' miss';
      lines.push(
        `${row.query.slice(0, 28).padEnd(29)} ${String(row.expect).padStart(3)} ${String(row.returnedTopPage ?? '-').padStart(3)}  ` +
          `${mark} ${String(row.rank ?? '-').padStart(4)}  ${num(row.bestRelevant)} ${num(row.bestDistractor)}`
      );
    }
  }

  return lines.join('\n');
}
