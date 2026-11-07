#!/usr/bin/env node
/**
 * RAG evaluation harness
 *
 * Runs extract -> chunk -> embed -> rank over a labelled document and reports
 * hit@1, hit@4, MRR, chunk shape, duplication, embed-request count and the score
 * separation band. Chunking, vector maths and ranking are the production modules;
 * only the transport differs, because the page-side one talks to the service
 * worker over chrome.runtime.
 *
 * Ranking is meaningless without real vectors, so this needs a local Ollama that
 * already has the embed model:
 *
 *   ollama pull all-minilm
 *   npm run rag:eval
 *
 * Usage:
 *   npm run rag:eval
 *   npm run rag:eval -- --pdf path.pdf --labels labels.json
 *   npm run rag:eval -- --json       # append a machine-readable snapshot
 *   npm run rag:eval -- --two-doc    # scenario 13: one labelled doc split in two
 */

import './domstub.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadProduction } from './load-production.js';
import { extractPages } from './extract.js';
import { chunkStats, evaluate, formatReport } from './metrics.js';
import { FIXTURE_LABELS, writeFixturePdf } from './fixture.js';

const OUT_DIR = fileURLToPath(new URL('./out/', import.meta.url));
/**
 * Snapshots go here, not into `out/`, because acceptance criterion 4 asks for harness
 * output to be committed alongside the threshold change it justifies — and `out/` is
 * where the generated PDF and scratch runs live, which are deliberately not tracked.
 */
const SNAPSHOT_DIR = fileURLToPath(new URL('./', import.meta.url));
const DEFAULT_HOST = process.env.OLLAMA_HOST ?? 'http://localhost:11434';

function writeSnapshot(name, payload) {
  const path = `${SNAPSHOT_DIR}${name}`;
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`\nSnapshot   ${path}`);
}

/**
 * Snapshots are committed, so a path in one is written relative to the repo. An absolute
 * one records whose machine produced the number, and every other checkout shows a diff.
 */
function displayPath(path) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  return path.startsWith(root) ? path.slice(root.length) : path;
}

function parseArgs(argv) {
  const args = { pdf: null, labels: null, host: DEFAULT_HOST, json: false, probe: false, twoDoc: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--pdf') args.pdf = argv[++i];
    else if (flag === '--labels') args.labels = argv[++i];
    else if (flag === '--host') args.host = argv[++i];
    else if (flag === '--json') args.json = true;
    else if (flag === '--probe-contract') args.probe = true;
    else if (flag === '--two-doc') args.twoDoc = true;
    else {
      console.error(`unknown argument: ${flag}`);
      process.exit(2);
    }
  }
  return args;
}

/**
 * Embed through the production client.
 */
function makeEmbed(embedBatch, host, model) {
  return async (texts) => {
    const embeddings = await embedBatch(texts, model, host);
    if (embeddings.length !== texts.length) {
      throw new Error(`server returned ${embeddings.length} vectors for ${texts.length} texts`);
    }
    return embeddings;
  };
}

function progress(message) {
  if (!process.stdout.isTTY) return;
  process.stdout.write(`\r${message}`);
}

/**
 * Ask the real server the question the contract is built on: does an input longer
 * than the model's window get refused, or silently truncated?
 *
 * Then run the shipped recovery against it — one deliberately oversized child
 * through `embedChildren`, which must come back embedded rather than dropped.
 * Nothing here is a substitute for that loop; it is the loop.
 */
async function probeContract(modules, args) {
  const { embedding, embed: embedClient, embedContract } = modules;
  const model = modules.constants.EMBED_MODEL;
  const embed = makeEmbed(embedClient.embedBatch, args.host, model);
  const oversized = 'The quick brown fox jumps over the lazy dog near the riverbank at dawn. '.repeat(200);

  console.log(`\nContract probe against ${args.host} with ${model}`);
  try {
    await embed([oversized]);
    console.log(`  refusal      NOT enforced — a ${oversized.length}-char input was accepted, so the server truncated it`);
  } catch (error) {
    const recognized = embedContract.isOversizeRejection(error);
    console.log(`  refusal      ${recognized ? 'recognized' : 'UNRECOGNIZED'}: ${error.message}`);
    if (!recognized) return;
  }

  const child = {
    chunkId: 'probe::p1::c0',
    docId: 'probe',
    page: 1,
    pageMarker: '--- Page 1 ---',
    text: oversized,
    index: 0,
    parentId: 'probe::p1::s0',
    sectionPath: '',
    kind: 'paragraph',
  };
  const { embedded, dropped, requests } = await embedding.embedChildren([child], embed);
  const kept = embedded.reduce((sum, unit) => sum + unit.chunk.text.length, 0);
  console.log(
    `  recovery     ${embedded.length} children, ${dropped} dropped, ${requests} requests, ` +
      `${kept}/${oversized.length} characters kept`
  );
  console.log(
    embedded.length > 0 && dropped === 0 && kept >= oversized.length * 0.9
      ? '  verdict      the oversize child self-healed into smaller children'
      : '  verdict      FAILED: text was lost rather than split'
  );
}

/**
 * Scenario 13: several documents attached.
 *
 * `searchIndexes` scores one flat pool, so a second document can be pushed out of the
 * child-candidate stage before it ever becomes a parent. Whether that actually costs
 * answers is a measurement, not an argument — this splits one labelled document in
 * two, asks every label against both halves, and compares the shipped global pool
 * against a per-document pool merged the way production merges.
 *
 * The variant reuses `searchIndexes` for child→parent expansion on purpose: only the
 * two selection lines it would otherwise reach first are restated here, and the single
 * document case is asserted to agree with production, or the comparison is meaningless.
 */
async function twoDocumentRun(modules, args, docPath, labels) {
  const { constants, chunker, vectorStore, capability, embedding, embed: embedClient } = modules;
  const model = constants.EMBED_MODEL;
  const embed = makeEmbed(embedClient.embedBatch, args.host, model);

  const file = await extractPages(docPath, { ...modules.pdfText, ...modules.scriptCensus, ...modules.glyphLoss });
  const verdict = capability.assessExtraction(file);
  if (verdict?.blocking) {
    console.log(`Two-document run refused: ${verdict.message}`);
    return;
  }

  const midPage = Math.ceil(file.pageCount / 2);
  const halves = [
    { docId: 'half-a', pages: file.pages.filter((page) => page.page <= midPage) },
    { docId: 'half-b', pages: file.pages.filter((page) => page.page > midPage) },
  ];

  let embedRequests = 0;
  for (const half of halves) {
    const plan = chunker.planDocument(half.docId, half.pages);
    const { embedded, requests } = await embedding.embedChildren(plan.children, embed);
    embedRequests += requests;
    vectorStore.putIndex(
      vectorStore.createIndex(
        {
          docId: half.docId,
          name: `${file.fileName} (${half.docId})`,
          pageCount: half.pages.length,
          embedModel: model,
          dimension: embedded[0].vector.length,
          census: file.census,
          glyphLoss: file.glyphLoss,
          parents: plan.parents,
        },
        embedded.map(({ chunk, vector }) => ({
          chunkId: chunk.chunkId,
          page: chunk.page,
          pageMarker: chunk.pageMarker,
          text: chunk.text,
          vector: vectorStore.normalize(vector),
          parentId: chunk.parentId,
          sectionPath: chunk.sectionPath,
          kind: chunk.kind,
        }))
      )
    );
  }

  const docIds = halves.map((half) => half.docId);
  const docOf = (label) => (label.expect <= midPage ? 'half-a' : 'half-b');

  /** Production selection, run once over a pool of documents. */
  const globalSearch = (query) => vectorStore.searchIndexes(docIds, query);

  /**
   * Each document ranks its own children and keeps its own best parents; the merged
   * parents then face the same truncation and window that production applies.
   */
  const perDocumentSearch = (query) => {
    const pooled = docIds
      .flatMap((docId) =>
        vectorStore.searchIndexes([docId], query, {
          childCandidates: constants.RAG_CHILD_CANDIDATES,
          topK: constants.RAG_CHILD_CANDIDATES,
        })
      )
      .sort((a, b) => b.score - a.score);
    const kept = pooled.slice(0, constants.RAG_TOP_K);
    if (kept.length === 0) return kept;
    const floor = kept[0].score - constants.RAG_RELATIVE_WINDOW;
    return kept.filter((match) => match.score >= floor);
  };

  const queryVectors = [];
  for (const label of labels) {
    const [vector] = await embed([label.query]);
    embedRequests++;
    queryVectors.push(vectorStore.normalize(vector));
  }

  const summarise = (search) => {
    const rows = labels.map((label, i) => {
      const returned = search(queryVectors[i]);
      return {
        label,
        returned,
        pageHit: returned.length > 0 && returned[0].page === label.expect,
        docHit: returned.some((result) => result.docId === docOf(label)),
        answerPageReturned: returned.some((result) => result.docId === docOf(label) && result.page === label.expect),
        wrongDocPages: returned.filter((result) => result.docId !== docOf(label)).length,
      };
    });    const n = rows.length || 1;
    return {
      rows,
      hitAt1: rows.filter((row) => row.pageHit).length / n,
      docHit: rows.filter((row) => row.docHit).length / n,
      answerPage: rows.filter((row) => row.answerPageReturned).length / n,
      medianPassages: Math.round(medianOf(rows.map((row) => row.returned.length))),
      injectedChars: Math.round(medianOf(rows.map((row) => row.returned.reduce((sum, r) => sum + r.text.length, 0)))),
      distractorSlots: rows.reduce((sum, row) => sum + row.wrongDocPages, 0),
    };
  };

  const shipped = summarise(globalSearch);
  const variant = summarise(perDocumentSearch);

  // The two selections must be the same function when there is one pool to select from.
  const oneDoc = summarise((query) => vectorStore.searchIndexes(['half-a'], query));
  const singleDocAgreement = summarise((query) => {
    const kept = vectorStore.searchIndexes(['half-a'], query, {
      childCandidates: constants.RAG_CHILD_CANDIDATES,
      topK: constants.RAG_CHILD_CANDIDATES,
    });
    const trimmed = kept.slice(0, constants.RAG_TOP_K);
    if (trimmed.length === 0) return trimmed;
    return trimmed.filter((match) => match.score >= trimmed[0].score - constants.RAG_RELATIVE_WINDOW);
  });
  const agrees =
    singleDocAgreement.rows.every((row, i) => row.returned.length === oneDoc.rows[i].returned.length) &&
    singleDocAgreement.hitAt1 === oneDoc.hitAt1;

  console.log(`\nTwo documents: ${file.fileName} split at page ${midPage}`);
  console.log(`Embed calls  ${embedRequests} requests`);
  console.log(
    `             global-a=${vectorStore.getIndex('half-a').chunks.length} children, ` +
      `global-b=${vectorStore.getIndex('half-b').chunks.length} children`
  );
  console.log('');
  console.log(`                     hit@1  doc-represented  answer-page  passages  chars   slots from the wrong document`);
  for (const [name, run] of [['shipped', shipped], ['per-doc ', variant]]) {
    console.log(
      `  ${name}  ${(run.hitAt1 * 100).toFixed(0).padStart(3)}% ${(run.docHit * 100).toFixed(0).padStart(14)}% ` +
        `${(run.answerPage * 100).toFixed(0).padStart(12)}% ${String(run.medianPassages).padStart(9)} ` +
        `${String(run.injectedChars).padStart(7)} ${String(run.distractorSlots).padStart(29)}`
    );
  }
  console.log(`  single-document equivalence of the two selections: ${agrees ? 'identical' : 'DIVERGED (the comparison is invalid)'}`);
  console.log('');
  console.log('query                        exp  best-in-answer-doc  best-in-other  slots a/b  answer page kept');
  for (let i = 0; i < labels.length; i++) {
    const row = shipped.rows[i];
    const other = variant.rows[i];
    const answerDoc = docOf(row.label);
    const rivalDoc = answerDoc === 'half-a' ? 'half-b' : 'half-a';
    const bestIn = (docId) => vectorStore.bestChildScore([docId], queryVectors[i]).toFixed(2);
    const slots = (list) =>
      `${list.returned.filter((r) => r.docId === 'half-a').length}/${list.returned.filter((r) => r.docId === 'half-b').length}`;
    console.log(
      `  ${row.label.query.slice(0, 28).padEnd(28)} ${answerDoc.replace('half-', '')}        ` +
        `${bestIn(answerDoc).padStart(9)} ${bestIn(rivalDoc).padStart(13)}    ` +
        `${slots(row).padStart(6)} ${slots(other).padStart(6)}     ` +
        `${row.answerPageReturned && other.answerPageReturned ? 'y' : `${row.answerPageReturned ? 'S' : '-'}${other.answerPageReturned ? 'P' : '-'}`}`
    );
  }

  if (args.json) {
    const strip = (run) => {
      const { rows, ...summary } = run;
      return { ...summary, rows: rows.map((row) => ({ label: row.label.id, pageHit: row.pageHit, docHit: row.docHit, answerPageReturned: row.answerPageReturned })) };
    };
    writeSnapshot('two-document.json', {
      docPath: displayPath(docPath),
      model,
      host: args.host,
      splitAtPage: midPage,
      childrenPerDocument: {
        'half-a': vectorStore.getIndex('half-a').chunks.length,
        'half-b': vectorStore.getIndex('half-b').chunks.length,
      },
      embedRequests,
      singleDocumentEquivalence: agrees,
      shipped: strip(shipped),
      perDocumentPool: strip(variant),
      /** The number that decides whether cross-document normalization is warranted. */
      bestScoreByDocument: shipped.rows.map((row, i) => ({
        label: row.label.id,
        answerDocument: docOf(row.label),
        bestInAnswerDocument: vectorStore.bestChildScore([docOf(row.label)], queryVectors[i]),
        bestInOtherDocument: vectorStore.bestChildScore(
          [docOf(row.label) === 'half-a' ? 'half-b' : 'half-a'],
          queryVectors[i]
        ),
      })),
    });
  }
}

function medianOf(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { modules, close } = await loadProduction();
  const { constants, chunker, vectorStore, capability, embedding, embed: embedClient } = modules;

  if (args.probe) {
    await probeContract(modules, args);
    await close();
    return;
  }

  if (args.twoDoc) {
    const docPath = args.pdf ?? writeFixturePdf(`${OUT_DIR}fixture.pdf`);
    if (args.labels) {
      await twoDocumentRun(modules, args, docPath, JSON.parse(readFileSync(args.labels, 'utf8')));
    } else {
      await twoDocumentRun(modules, args, docPath, FIXTURE_LABELS);
    }
    await close();
    return;
  }

  const model = constants.EMBED_MODEL;
  const docPath = args.pdf ?? writeFixturePdf(`${OUT_DIR}fixture.pdf`);
  const labels = args.labels
    ? JSON.parse(readFileSync(args.labels, 'utf8'))
    : args.pdf
      ? []
      : FIXTURE_LABELS;

  const extraction = { ...modules.pdfText, ...modules.scriptCensus, ...modules.glyphLoss };
  const file = await extractPages(docPath, extraction);
  const verdict = capability.assessExtraction(file);

  const docId = `${file.fileName}::harness`;
  const plan = chunker.planDocument(docId, file.pages);
  const stats = chunkStats(plan, file.pages, {
    estimate: modules.tokenCost.estimateEmbedTokens,
    budget: constants.EMBED_TOKEN_BUDGET,
  });
  const embed = makeEmbed(embedClient.embedBatch, args.host, model);

  if (labels.length === 0) {
    // Without labels there is no ground truth to rank against, and the
    // extraction and chunk numbers are what a chunking change moves anyway.
    // Costs no embedding requests, so it runs without Ollama.
    console.log(`\nDocument ${docPath}\nNo labels: chunk statistics only. Pass --labels to rank.`);
    console.log('\n' + formatReport({ file, capability: verdict, stats, embedRequests: 0, result: evaluate([], () => [], () => []) }));
    await close();
    return;
  }

  console.log(`\nDocument ${docPath}\nEmbedding via ${args.host} with ${model}`);

  const { embedded, dropped, requests: childRequests } = await embedding.embedChildren(plan.children, embed, {
    onProgress: (completed, total) => progress(`Embedding children ${completed}/${total}`),
  });
  progress('');

  vectorStore.putIndex(
    vectorStore.createIndex(
      {
        docId,
        name: file.fileName,
        pageCount: file.pageCount,
        embedModel: model,
        dimension: embedded[0].vector.length,
        census: file.census,
        glyphLoss: file.glyphLoss,
        capability: verdict ?? undefined,
        parents: plan.parents,
      },
      embedded.map(({ chunk, vector }) => ({
        chunkId: chunk.chunkId,
        page: chunk.page,
        pageMarker: chunk.pageMarker,
        text: chunk.text,
        vector: vectorStore.normalize(vector),
        parentId: chunk.parentId,
        sectionPath: chunk.sectionPath,
        kind: chunk.kind,
      }))
    )
  );

  const index = vectorStore.getIndex(docId);
  const queryVectors = new Map();
  for (const label of labels) {
    const [vector] = await embed([label.query]);
    queryVectors.set(label.id, vectorStore.normalize(vector));
    progress(`Embedding queries ${queryVectors.size}/${labels.length}`);
  }
  progress('');

  const result = evaluate(
    labels,
    (label) => {
      const query = queryVectors.get(label.id);
      return index.chunks
        .map((chunk) => ({ page: chunk.page, score: vectorStore.cosineSimilarity(chunk.vector, query) }))
        .sort((a, b) => b.score - a.score);
    },
    (label) => vectorStore.searchIndexes([docId], queryVectors.get(label.id))
  );

  // How many parents actually get injected, at each window width, through the
  // shipped search. The ranking cannot answer this — hit@4 is satisfied whether the
  // model was shown one section or four — and one section per answer is a different
  // product from four, so the number that picks `RAG_RELATIVE_WINDOW` is this one.
  const sweep = [0.1, 0.15, 0.25, 0.35].map((width) => {
    const counts = labels
      .map((label) => vectorStore.searchIndexes([docId], queryVectors.get(label.id), { relativeWindow: width }).length)
      .sort((a, b) => a - b);
    return `${width}: ${counts[Math.floor(counts.length / 2)]}`;
  });
  console.log(`Parents per answer by window   ${sweep.join('   ')}`);

  // Children split by the recovery loop plus the one request per labelled query.
  const embedRequests = childRequests + labels.length;
  const report = { file, capability: verdict, stats, embedRequests, droppedChildren: dropped, result };

  console.log('\n' + formatReport(report));

  if (args.json) {
    const { rows, ...summary } = result;
    writeSnapshot('baseline.json', {
      docPath: displayPath(docPath),
      model,
      host: args.host,
      constants: {
        RAG_MIN_SCORE: constants.RAG_MIN_SCORE,
        RAG_RELATIVE_WINDOW: constants.RAG_RELATIVE_WINDOW,
        RAG_TOP_K: constants.RAG_TOP_K,
        RAG_CHILD_CANDIDATES: constants.RAG_CHILD_CANDIDATES,
        EMBED_TOKEN_BUDGET: constants.EMBED_TOKEN_BUDGET,
        CHILD_MAX_CHARS_LATIN: constants.CHILD_MAX_CHARS_LATIN,
        CHILD_MAX_CHARS_CJK: constants.CHILD_MAX_CHARS_CJK,
        RAG_THRESHOLD_CHARS: constants.RAG_THRESHOLD_CHARS,
      },
      stats,
      embedRequests,
      droppedChildren: dropped,
      summary,
      rows,
    });
  }

  await close();
}

main().catch((error) => {
  console.error('\nHarness failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
