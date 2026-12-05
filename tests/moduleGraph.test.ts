import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';

/**
 * Contract test for the module graph. A one-off audit once proved that every
 * module is reachable and the import graph is acyclic; this keeps both true
 * through `npm test` (and therefore `npm run verify`).
 *
 * The entry points mirror the build: `index.html` loads `src/main.tsx`, and
 * the web-extension plugin adds `src/background/index.ts` as a second input.
 */
const ROOT = process.env.PROJECT_ROOT ?? process.cwd();
const SRC = join(ROOT, 'src');
const ENTRY_POINTS = ['main.tsx', 'background/index.ts'];

const TS_FILE = /\.tsx?$/;
// Matches `from '<specifier>'`, side-effect `import '<specifier>'` and
// `import('<specifier>')`; package imports are filtered out during resolution.
const IMPORT = /\b(?:from|import)\s*\(?\s*(['"])([^'"]+)\1/g;

const display = (file: string): string => relative(ROOT, file).split(sep).join('/');

function collectModules(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectModules(path, found);
    } else if (TS_FILE.test(entry.name)) {
      found.push(path);
    }
  }
  return found;
}

/**
 * Resolve a relative import the way the bundler does: an explicit `.ts`/`.tsx`
 * specifier is a file, an extensionless one tries `.ts`, `.tsx` and `index.*`.
 * Other relative assets (today only `globals.css`) are not modules.
 */
function resolveImport(
  modules: Set<string>,
  from: string,
  specifier: string
): string | null {
  if (!specifier.startsWith('.')) return null;
  if (/\.[^./]+$/.test(specifier) && !TS_FILE.test(specifier)) return null;

  const base = resolve(dirname(from), specifier);
  for (const suffix of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    if (modules.has(base + suffix)) return base + suffix;
  }
  throw new Error(`${display(from)} imports "${specifier}", which is not a module`);
}

function buildGraph(modules: string[]): Map<string, string[]> {
  const known = new Set(modules);
  const graph = new Map<string, string[]>();

  for (const file of modules) {
    const targets = new Set<string>();
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const target = resolveImport(known, file, match[2]);
      if (target) targets.add(target);
    }
    graph.set(file, [...targets]);
  }

  return graph;
}

/** Tarjan's strongly connected components; every component over size 1 is a cycle. */
function findCycles(graph: Map<string, string[]>): string[][] {
  let nextIndex = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];

  const visit = (node: string): void => {
    index.set(node, nextIndex);
    low.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const dependency of graph.get(node) ?? []) {
      if (!index.has(dependency)) {
        visit(dependency);
        low.set(node, Math.min(low.get(node)!, low.get(dependency)!));
      } else if (onStack.has(dependency)) {
        low.set(node, Math.min(low.get(node)!, index.get(dependency)!));
      }
    }

    if (low.get(node) === index.get(node)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1) cycles.push(component.map(display).sort());
    }
  };

  for (const node of graph.keys()) {
    if (!index.has(node)) visit(node);
  }
  return cycles;
}

function reachableFrom(entries: string[], graph: Map<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];

  while (queue.length > 0) {
    const node = queue.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);
    queue.push(...(graph.get(node) ?? []));
  }

  return seen;
}

const modules = collectModules(SRC);
const graph = buildGraph(modules);
const entries = ENTRY_POINTS.map((entry) => join(SRC, entry));

test('every module is reachable from an entry point', () => {
  const reachable = reachableFrom(entries, graph);
  const orphans = modules.filter((module) => !reachable.has(module)).map(display).sort();

  assert.deepEqual(orphans, [], `unreachable modules: ${orphans.join(', ')}`);
});

test('the module graph is acyclic', () => {
  const cycles = findCycles(graph)
    .map((cycle) => cycle.join(' -> '))
    .sort();

  assert.deepEqual(cycles, [], `import cycles: ${cycles.join(' | ')}`);
});
