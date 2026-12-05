# Architecture Governance — Progress

Branch: `refactor/architecture-governance` (isolated git worktree).
Goal: converge the codebase toward one authoritative implementation per business
concept, deep modules with stable interfaces, and machine-enforced boundaries —
without changing user-visible behavior or the Ollama contract.

## Verification baseline

Every batch must keep all of the following green before it is committed:

```
npx tsc -b          # types (strict from batch 7 onward)
npx eslint src      # lint + architectural import boundaries
npm test            # behavior baselines (node:test via esbuild)
npm run build       # production bundle
npm run rag:selfcheck
```

`npm run build` also exercises `scripts/copy-cmaps.mjs` and the web-extension
manifest, so it is the closest thing to a packaging smoke test.

## Architecture map (as built, after this branch)

```
types/        shapes only, no runtime code
constants/    one definition per tunable, no duplicated literals
utils/        pure helpers; may not import services/, hooks/, components/
api/          fetch + parsing; Chrome-agnostic, may not import chrome types
shared/       page↔worker protocol (discriminated unions, typed send helpers)
background/   service worker: routing, streaming fan-out, DNR
services/     page-side domain layer over the protocol
hooks/        React state owners
components/   presentation only
```

Dependency direction is enforced by ESLint (`no-restricted-imports`), not by
convention. See `decisions/0001-layering-and-verification.md`.

## State ownership map

| State | Owner | Notes |
| --- | --- | --- |
| attachments (all types) | `composer/useAttachments` | one chronological list; per-type views derived |
| RAG index statuses | `hooks/useRagIndex` | queue of one-at-a-time ingest jobs |
| vector indexes | `utils/rag/vectorStore` | module-level Map, page-side only |
| embed-model install | `hooks/useEmbedModel` | server identity invalidates progress |
| model capability cache | `hooks/useModelCapabilities` (was App state) | eager fetch per model |
| chat messages / stream | `hooks/useChat` | ephemeral turn context never persisted |
| host + model list | `hooks/useHostConnection` | history in localStorage |

## Batch log

| # | Batch | Outcome | Commit |
| --- | --- | --- | --- |
| 0 | Governance baseline | worktree, docs, verified `tsc`/`lint`/`rag:selfcheck` | 08247fe base |
| 1 | Deletion over accumulation | unused barrels + dead exports removed | dd531c3 |
| 2 | Canonical text/format helpers | one cleaner, one size formatter, one accept list | 5578c16 |
| 3 | Host address SSOT | one default host, one origin-pattern builder | 871d32c |
| 4 | Typed message router | exhaustive handler map, zero `as Extract` casts, tab extraction extracted | 0082441 |
| 5 | One NDJSON reader | chat + pull share `readNdjson`; one chat failure path; timeout reaches `fetch` | in progress |
| 6 | Stream transport | polling queue replaced by an async queue; dedupe hack removed | pending |
| 7 | Outgoing message contract | parameter object replaces 7-positional `sendMessage` | pending |
| 8 | Structured attachment context | string-prefix re-parsing removed | pending |
| 9 | Enforceable architecture | `strict`, import boundaries, `npm test`, CI workflow | pending |
| 10 | Model capability ownership | capability cache moved out of `App` | pending |

### Batch 5 behavior notes

- A failure now reaches the page exactly once, from `handleChatStream`. Before,
  every attempt sent `OLLAMA_STREAM_ERROR` and the router sent another one.
- The 5-minute `CHAT_REQUEST` timeout now aborts the fetch. Previously the
  controller was created and never wired, so a hung request never timed out.
- A retry is only attempted when no chunk was delivered: restarting after part
  of an answer was streamed would append a second answer to the first.
- A non-2xx chat response keeps Ollama's `{"error": "..."}` text instead of
  `404 404 Not Found`.


## Known product decisions pending user confirmation

1. **HTTPS hosts are silently rewritten to `http://`.** `normalizeHostUrl`
   forces `http://` for every host. This is a product constraint for LAN Ollama,
   but it silently downgrades a user who types `https://`. Deferred: requires a
   product decision (support TLS hosts vs. keep the constraint explicit).
2. **`RAG_THRESHOLD_CHARS` vs `STUFFING_CHAR_LIMIT`.** Two ceilings describe the
   same trade-off. They are not merged because the small-document path has an
   explicit compatibility requirement; documented in `constants/rag.ts`.
3. **Search engines**: Bing is default and DuckDuckGo is a fallback, but both are
   implemented as independent parsers with no shared contract test. Needs a
   fixture decision.
