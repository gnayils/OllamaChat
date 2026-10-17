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
 *   npm run rag:eval -- --json     # append a machine-readable snapshot
 */

import './domstub.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadProduction } from './load-production.js';
import { extractPages } from './extract.js';
import { chunkStats, evaluate, formatReport } from './metrics.js';
import { FIXTURE_LABELS, writeFixturePdf } from './fixture.js';

const OUT_DIR = fileURLToPath(new URL('./out/', import.meta.url));
const DEFAULT_HOST = process.env.OLLAMA_HOST ?? 'http://localhost:11434';

function parseArgs(argv) {
  const args = { pdf: null, labels: null, host: DEFAULT_HOST, json: false, probe: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--pdf') args.pdf = argv[++i];
    else if (flag === '--labels') args.labels = argv[++i];
    else if (flag === '--host') args.host = argv[++i];
    else if (flag === '--json') args.json = true;
    else if (flag === '--probe-contract') args.probe = true;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { modules, close } = await loadProduction();
  const { constants, chunker, vectorStore, capability, embedding, embed: embedClient } = modules;

  if (args.probe) {
    await probeContract(modules, args);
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
    console.log('\n--- json ---\n' + JSON.stringify({ docPath, model, host: args.host, stats, embedRequests, droppedChildren: dropped, summary, rows }, null, 2));
  }

  await close();
}

main().catch((error) => {
  console.error('\nHarness failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
