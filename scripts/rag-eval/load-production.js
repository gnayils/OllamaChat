/**
 * Loads the extension's real modules into the Node harness.
 *
 * The numbers in this harness only mean something if they come from the code
 * that ships, so the production modules are loaded through Vite's SSR pipeline
 * rather than reimplemented here. Importing `src/` directly would fail on the
 * TypeScript syntax and on the `chrome` globals.
 */

import { createServer } from 'vite';

const ROOT = new URL('../..', import.meta.url).pathname;

/**
 * Modules the harness drives. `logger` and the constants are pure; `pdfText`,
 * `scriptCensus` and `glyphLoss` are the extraction helpers shared with the
 * extension; `chunker` and `vectorStore` are the stages being measured.
 */
const MODULE_PATHS = {
  constants: '/src/constants/rag.ts',
  pdfText: '/src/utils/rag/pdfText.ts',
  scriptCensus: '/src/utils/rag/scriptCensus.ts',
  glyphLoss: '/src/utils/rag/glyphLoss.ts',
  capability: '/src/services/rag/capability.ts',
  chunker: '/src/utils/rag/chunker.ts',
  tokenCost: '/src/utils/rag/tokenCost.ts',
  vectorStore: '/src/utils/rag/vectorStore.ts',
  embed: '/src/api/ollama/client.ts',
  embedding: '/src/services/rag/embedding.ts',
  embedContract: '/src/shared/embedContract.ts',
  retrieve: '/src/services/rag/retrieve.ts',
  selfCheck: '/src/utils/rag/selfCheck.ts',
};

export async function loadProduction() {
  const server = await createServer({
    root: ROOT,
    logLevel: 'error',
    configFile: false,
    server: { middlewareMode: true },
  });

  const load = async () => {
    const entries = await Promise.all(
      Object.entries(MODULE_PATHS).map(async ([key, path]) => [key, await server.ssrLoadModule(path)])
    );
    return Object.fromEntries(entries);
  };

  return { server, modules: await load(), close: () => server.close() };
}
