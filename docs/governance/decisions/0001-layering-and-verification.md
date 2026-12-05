# ADR 0001 — Layer direction, single implementations, and verification

- Status: accepted
- Date: 2026-12-05
- Context: the extension grew feature-first; several concepts ended up with more
  than one implementation (text cleaning, NDJSON reading, popover placement,
  default host, message dispatch typing). Nothing prevented the next change from
  adding another.

## Decision

1. **One implementation per concept.** A new helper is only introduced after the
   previous one is deleted and its callers migrated. Compatibility shims survive
   only with a named caller or contract (e.g. `/api/embeddings` legacy embed,
   which supports older Ollama servers).
2. **Layer direction** (enforced by ESLint `no-restricted-imports`, one block
   per layer in `eslint.config.js`):
   `types ← constants ← utils ← api/shared ← services ← hooks ← components`.
   `background/` may depend on `api`/`shared`/`utils`/`constants`/`types` but
   never on `hooks`/`components`. `dev/` is a development-only harness (the RAG
   self-check entry point) with no dependants; it is not a layer and nothing may
   import it except `src/main.tsx` behind a debug flag. `src/App.tsx` and
   `src/main.tsx` are entry points and are exempt. The rules were probe-tested in
   both directions: an illegal `types → utils` import fails lint, a legal
   `background → types` import passes.
3. **Framework-free lower layers.** `no-restricted-syntax` rejects React imports
   below `hooks/`, so `types/`, `constants/`, `utils/`, `api/`, `shared/`,
   `services/` and `background/` stay plain TypeScript. `no-restricted-globals`
   rejects `chrome.*` inside `api/`, which the map describes as plain HTTP.
   `no-console` allows `console.*` only in `utils/logger`, so verbosity remains
   one switch. Each rule was probe-tested with a temporary violating file.
4. **The message protocol is the only page↔worker seam.** `shared/messaging.ts`
   owns request/response shapes; the router must dispatch them through an
   exhaustive, typed handler map (no per-handler casts).
5. **Verification is executable, not editorial.** `tsc -b` (strict), ESLint,
   `npm test`, `npm run build`, and `npm run rag:selfcheck` are the gate. The
   same five commands run in `.github/workflows/ci.yml` on every push to `main`
   and every pull request, so the gate is not optional locally. `npm test` runs
   pure-logic baselines with `node:test` after an esbuild pass, so no new
   dependency was added.
6. **Behavior is preserved by baseline, not by assumption.** Where a batch
   changes control flow (stream transport), the new unit is tested in isolation
   before the old path is deleted.

## Rejected alternatives

- **Add a test framework (vitest/jest).** Rejected for now: it would pull a large
  dependency tree into a Chrome-extension build for pure-function tests. esbuild
  is already a devDependency and Node's test runner is built in.
- **Keep barrels for "clean imports".** Rejected: three of four barrels had zero
  importers, and barrels hide the real dependency direction.
- **Introduce a DI container / event bus to decouple modules.** Rejected:
  modules already communicate through a typed protocol; a bus would add
  indirection without removing a dependency.

## Consequences

- Deleting an export requires a repo-wide grep; that is the point.
- Adding a layer violation fails lint locally and CI, instead of being caught
  in review (or not at all).
- `strict` is on in every tsconfig; the codebase already satisfied it, so the
  cost was zero and the property is now non-negotiable.
- The popover unification is deliberately left to a later batch because it needs
  browser verification, not just a type check.
