/**
 * Behavior runner: bundles each `tests/*.test.ts` with esbuild (the app's own
 * build tool) and executes the bundles with `node:test`. This keeps tests in
 * TypeScript without adding a second compiler configuration or a test
 * framework, and it runs on the same Node that builds the extension.
 */

import { spawnSync } from 'node:child_process';
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const testsDir = path.join(root, 'tests');
const outDir = path.join(root, 'node_modules/.tmp/tests');

const files = (await readdir(testsDir)).filter((file) => file.endsWith('.test.ts')).sort();
if (files.length === 0) {
  console.error('[test] no tests/*.test.ts files found');
  process.exit(1);
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const bundles = [];
for (const file of files) {
  const outfile = path.join(outDir, file.replace(/\.test\.ts$/, '.test.mjs'));
  bundles.push(outfile);

  await build({
    entryPoints: [path.join(testsDir, file)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    external: ['node:*'],
    logLevel: 'warning',
  });
}

// Bundles live under node_modules, which a worktree may share through a
// symlink; tests that read project files use this root rather than resolving
// paths from their own location.
const result = spawnSync(process.execPath, ['--test', ...bundles], {
  stdio: 'inherit',
  env: { ...process.env, PROJECT_ROOT: root },
});
process.exit(result.status ?? 1);
