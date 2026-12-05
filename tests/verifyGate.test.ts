import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

/**
 * The runner passes the project root because bundles execute from
 * `node_modules`, which a worktree shares through a symlink: the resolved
 * location is not inside the checkout being tested.
 */
const ROOT = process.env.PROJECT_ROOT ?? process.cwd();
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

const WORKFLOWS = ['.github/workflows/ci.yml', '.github/workflows/release.yml'];

test('verify runs every gate command', () => {
  const { verify } = JSON.parse(read('package.json')).scripts as Record<string, string>;
  for (const command of ['npm run lint', 'npm test', 'npm run build', 'npm run rag:selfcheck']) {
    assert.ok(verify.includes(command), `verify no longer runs ${command}`);
  }
});

test('both workflows call verify instead of restating the gate', () => {
  for (const workflow of WORKFLOWS) {
    const content = read(workflow);
    assert.match(content, /run: npm run verify/, `${workflow} does not run the gate`);
    assert.ok(
      !/run: (npx tsc -b|npm test|npm run lint|npm run build|npm run rag:selfcheck)/.test(content),
      `${workflow} restates a gate step instead of calling verify`
    );
  }
});

test('the release verifies before it packages', () => {
  const release = read(WORKFLOWS[1]);
  assert.ok(
    release.indexOf('npm run verify') < release.indexOf('zip -r'),
    'the release packages before verifying'
  );
});

test('the release publishes only the installable zip', () => {
  const release = read(WORKFLOWS[1]);
  assert.match(
    release,
    /^[ \t]*files:[ \t]*ollama-chat-\$\{\{ github\.ref_name \}\}\.zip[ \t]*$/m,
    'the zip is no longer the only published artifact'
  );
  assert.match(
    release,
    /fail_on_unmatched_files: true/,
    'a missing zip must fail the release instead of publishing without an artifact'
  );
});
