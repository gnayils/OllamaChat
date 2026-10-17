#!/usr/bin/env node
/**
 * Runs the development self-checks headless.
 *
 * These assert the invariants that break silently — chunk ceilings, unit
 * vectors, the score floor, the glyph-loss probe. The extension runs them on
 * every dev load, but that needs a browser; this runs the same module in CI or
 * on the command line and exits non-zero on failure.
 *
 *   npm run rag:selfcheck
 */

import { loadProduction } from './load-production.js';

const { modules, close } = await loadProduction();

try {
  const failures = modules.selfCheck.runRagSelfCheck();
  console.log(failures === 0 ? 'self-check: all invariants hold' : `self-check: ${failures} invariant(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
} finally {
  await close();
}
